import assert from "node:assert/strict";
import test from "node:test";
import { RagVisualGuidanceSchema, type RagVisualGuidance, type VisualViewKind } from "../schemas/visualization.js";
import { designImplementationBlueprint } from "../src/core/blueprint/index.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import { designRagVisualGuidance } from "../src/core/visualization/index.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const knowledgeBase = loadKnowledgeBase();

function workload(id: string) {
  const fixture = phase10Workloads.find((candidate) => candidate.id === id);
  if (!fixture) throw new Error(`Missing workload ${id}`);
  return fixture.input;
}

function guidance(id = "secure-fresh-audited-pdfs"): RagVisualGuidance {
  return designRagVisualGuidance(workload(id), knowledgeBase);
}

function recommended(result: RagVisualGuidance) {
  return result.alternatives.find(({ role }) => role === "recommended")!;
}

function view(result: RagVisualGuidance, kind: VisualViewKind) {
  return recommended(result).graph.views.find((candidate) => candidate.kind === kind)!;
}

test("every approved workload produces deterministic schema-valid six-view guidance", () => {
  for (const fixture of phase10Workloads) {
    const first = designRagVisualGuidance(fixture.input, knowledgeBase);
    const second = designRagVisualGuidance(fixture.input, knowledgeBase);
    assert.equal(RagVisualGuidanceSchema.safeParse(first).success, true, fixture.id);
    assert.deepEqual(second, first, fixture.id);
    assert.deepEqual(recommended(first).graph.views.map(({ kind }) => kind), [
      "system", "ingestion", "query", "deployment", "lifecycle", "validation"
    ]);
  }
});

test("system view uses the exact shared planner selection and exposes mandatory controls", () => {
  const input = workload("secure-fresh-audited-pdfs");
  const architecture = composeArchitecture(input, knowledgeBase);
  const result = guidance();
  const option = recommended(result);
  const system = view(result, "system");
  const systemIds = new Set(system.nodeIds);
  const componentIds = option.graph.nodes
    .filter(({ id }) => id.startsWith("component:") && systemIds.has(id))
    .map(({ id }) => id.slice("component:".length))
    .sort();
  assert.deepEqual(componentIds, [...architecture.selectedComponentIds].sort());
  for (const control of architecture.mandatory) assert.ok(systemIds.has(`component:${control.id}`), control.id);
  assert.ok(option.graph.groups.some(({ kind }) => kind === "trust-boundary"));
  assert.ok(option.graph.groups.some(({ kind }) => kind === "service-boundary"));
  assert.ok(option.graph.groups.some(({ kind }) => kind === "index-set"));
});

test("ingestion view derives stages, records, quality gates, indexes, and publication from the blueprint", () => {
  const input = workload("secure-fresh-audited-pdfs");
  const blueprint = designImplementationBlueprint(input, knowledgeBase);
  const result = guidance();
  const option = recommended(result);
  const ingestion = view(result, "ingestion");
  const ids = new Set(ingestion.nodeIds);
  for (const step of blueprint.ingestion.dag) assert.ok(ids.has(`ingestion:${step.id}`), step.id);
  for (const record of blueprint.ingestion.records) assert.ok(ids.has(`record:${record.id}`), record.id);
  for (const index of blueprint.indexes) assert.ok(ids.has(`index:${index.id}`), index.id);
  for (const id of ["ingestion:parse-source", "ingestion:normalize-document", "ingestion:chunk-content", "ingestion:embed-content"]) assert.ok(ids.has(id));
  const qualityGate = option.graph.nodes.find(({ id }) => id === "ingestion:quality-gate")!;
  assert.ok(Array.isArray(qualityGate.configuration.qualityGates));
  assert.equal(ids.has("retrieval:retrieve-candidates"), false);
  assert.ok(ingestion.edgeIds.some((id) => id.includes("publishes-to:ingestion:write-indexes:index:dense-chunks")));
});

test("query view exposes authorization, tuning, generation, citation, and typed outcomes", () => {
  const result = guidance();
  const option = recommended(result);
  const query = view(result, "query");
  const ids = new Set(query.nodeIds);
  for (const id of [
    "retrieval:authorize-query", "retrieval:retrieve-candidates", "retrieval:fuse-candidates",
    "retrieval:rerank", "retrieval:pack-context", "policy:authorization:retriever-filter",
    "policy:generation:grounded-answer", "policy:generation:citations", "policy:authorization:citation-recheck",
    "outcome:answer", "outcome:abstention", "outcome:typed-failure", "outcome:approved-fallback"
  ]) assert.ok(ids.has(id), id);
  const retrieval = option.graph.nodes.find(({ id }) => id === "retrieval:retrieve-candidates")!;
  assert.equal(typeof retrieval.configuration.candidateCount, "number");
  const timed = designRagVisualGuidance({
    ...workload("secure-fresh-audited-pdfs"),
    latency: { timeoutMs: { strength: "required", value: 1_200 } }
  }, knowledgeBase);
  const timedRetrieval = recommended(timed).graph.nodes.find(({ id }) => id === "retrieval:retrieve-candidates")!;
  assert.equal(typeof timedRetrieval.configuration.timeoutMs, "number");
  assert.ok(query.edgeIds.some((id) => id.includes("filters:policy:authorization:retriever-filter:retrieval:retrieve-candidates")));
  assert.ok(query.edgeIds.some((id) => id.includes("fallback-to:retrieval:rerank:outcome:approved-fallback")));
  assert.equal(query.nodeIds.some((id) => id.startsWith("validation:")), false);
});

test("deployment, lifecycle, and validation views cover operations beyond the happy path", () => {
  const result = guidance();
  const option = recommended(result);
  const deployment = view(result, "deployment");
  const lifecycle = view(result, "lifecycle");
  const validation = view(result, "validation");
  for (const id of [
    "service:query-api", "service:policy-enforcer", "service:ingestion-queue",
    "service:ingestion-workers", "service:retrieval-indexes", "service:response-cache"
  ]) assert.ok(deployment.nodeIds.includes(id), id);
  for (const id of [
    "lifecycle:backup-restore", "lifecycle:reindex", "lifecycle:migration",
    "lifecycle:configuration-rollback", "policy:ingestion:deletion-tombstones",
    "policy:freshness:version-publication", "policy:freshness:cache-invalidation"
  ]) assert.ok(lifecycle.nodeIds.includes(id), id);
  assert.ok(lifecycle.edgeIds.some((id) => id.includes("invalidates:policy:ingestion:deletion-tombstones")));
  assert.ok(validation.nodeIds.some((id) => id.startsWith("validation:target:")));
  assert.ok(validation.nodeIds.some((id) => id.startsWith("validation:slice:")));
  assert.ok(validation.nodeIds.some((id) => id.startsWith("validation:experiment:")));
  assert.ok(validation.nodeIds.some((id) => id.startsWith("decision:")));
  assert.ok(option.graph.edges.some(({ from, to }) => from.startsWith("validation:") && to.startsWith("component:")));
});

test("important nodes carry reasons, configuration, disposition, and provenance", () => {
  const option = recommended(guidance());
  for (const node of option.graph.nodes) {
    assert.ok(node.label.length > 0, node.id);
    assert.ok(node.summary.length > 0, node.id);
    assert.ok(node.reason.length > 0, node.id);
    assert.ok(node.configuration && typeof node.configuration === "object", node.id);
    assert.ok(node.provenance.length > 0, node.id);
  }
  assert.equal(option.hardRequirements.status, "satisfied");
});
