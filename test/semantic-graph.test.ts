import assert from "node:assert/strict";
import test from "node:test";
import { SemanticImplementationGraphSchema } from "../schemas/blueprint.js";
import {
  designImplementationBlueprint,
  designSemanticImplementationGraph
} from "../src/core/blueprint/index.js";
import { assertSemanticImplementationGraphIntegrity } from "../src/core/integrity.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const workload = (id: string) => {
  const fixture = phase10Workloads.find((candidate) => candidate.id === id);
  if (!fixture) throw new Error(`Missing workload ${id}`);
  return fixture.input;
};

test("component architecture uses curated semantic relationships instead of source-order chains", () => {
  const kb = loadKnowledgeBase();
  const blueprint = designImplementationBlueprint(workload("secure-fresh-audited-pdfs"), kb);
  const edges = new Set(blueprint.architecture.edges.map(({ from, relationship, to }) => `${from}|${relationship}|${to}`));
  assert.ok(edges.has("permissioned-rag|enforces|hybrid-rag"));
  assert.ok(edges.has("freshness-aware-rag|enforces|hybrid-rag"));
  assert.ok(edges.has("audit-control|observes|hybrid-rag"));
  assert.ok(edges.has("hybrid-rag|feeds|parent-child-rag"));
  assert.ok(edges.has("hybrid-rag|feeds|reranking-enhancement"));
  assert.ok(!edges.has("permissioned-rag|feeds|freshness-aware-rag"));
  assert.ok(blueprint.architecture.edges.every(({ provenance }) => provenance.length > 0));
});

test("semantic graph traces ingestion, authorization, answer, deletion, observability, and fallbacks", () => {
  const kb = loadKnowledgeBase();
  const graph = designSemanticImplementationGraph(workload("secure-fresh-audited-pdfs"), kb);
  assert.equal(SemanticImplementationGraphSchema.safeParse(graph).success, true);
  const edges = new Set(graph.edges.map(({ from, relationship, to }) => `${from}|${relationship}|${to}`));

  for (const edge of [
    "artifact:source|feeds|ingestion:receive-source",
    "record:source-record|feeds|ingestion:parse-source",
    "ingestion:parse-source|feeds|ingestion:normalize-document",
    "artifact:validated-document|feeds|ingestion:chunk-content",
    "record:chunk-record|feeds|ingestion:embed-content",
    "ingestion:write-indexes|publishes-to|index:dense-chunks",
    "index:dense-chunks|feeds|retrieval:retrieve-candidates",
    "outcome:request-received|feeds|retrieval:authorize-query",
    "policy:authorization:retriever-filter|filters|retrieval:retrieve-candidates",
    "retrieval:pack-context|feeds|policy:generation:grounded-answer",
    "policy:authorization:citation-recheck|feeds|outcome:answer",
    "policy:ingestion:deletion-tombstones|invalidates|index:dense-chunks",
    "policy:ingestion:deletion-tombstones|invalidates|service:response-cache",
    "policy:freshness:version-publication|invalidates|artifact:superseded-index-version",
    "observability:authorization|observes|retrieval:authorize-query",
    "retrieval:retrieve-candidates|fallback-to|outcome:abstention",
    "retrieval:rerank|fallback-to|outcome:approved-fallback"
  ]) assert.ok(edges.has(edge), `missing semantic edge ${edge}`);

  assert.ok(graph.edges.every(({ provenance }) => provenance.length > 0));
  const rerank = graph.nodes.find(({ id }) => id === "retrieval:rerank");
  assert.deepEqual(rerank?.configuration, { order: 5, candidateCount: 50 });
  assert.equal(new Set(graph.nodes.map(({ id }) => id)).size, graph.nodes.length);
  assert.equal(new Set(graph.edges.map(({ id }) => id)).size, graph.edges.length);
});

test("every approved workload produces a deterministic valid semantic graph", () => {
  const kb = loadKnowledgeBase();
  for (const fixture of phase10Workloads) {
    const first = designSemanticImplementationGraph(fixture.input, kb);
    const second = designSemanticImplementationGraph(fixture.input, kb);
    assert.deepEqual(second, first, fixture.id);
    assert.deepEqual(first.nodes.map(({ id }) => id), [...first.nodes.map(({ id }) => id)].sort());
    assert.deepEqual(first.edges.map(({ id }) => id), [...first.edges.map(({ id }) => id)].sort());
  }
});

test("semantic schema rejects duplicate IDs and unknown references", () => {
  const graph = structuredClone(designSemanticImplementationGraph(workload("baseline-business-documents"), loadKnowledgeBase()));
  graph.nodes.push(structuredClone(graph.nodes[0]));
  graph.edges.push(structuredClone(graph.edges[1]));
  graph.edges[0].to = "missing-node";
  const result = SemanticImplementationGraphSchema.safeParse(graph);
  assert.equal(result.success, false);
  if (!result.success) assert.ok(result.error.issues.some(({ message }) => /Duplicate semantic node ID/.test(message)));
  if (!result.success) assert.ok(result.error.issues.some(({ message }) => /Duplicate semantic edge ID/.test(message)));
  if (!result.success) assert.ok(result.error.issues.some(({ message }) => /unknown node/.test(message)));
});

test("semantic integrity rejects cycles, missing controls, and unterminated request paths", () => {
  const kb = loadKnowledgeBase();
  const input = workload("secure-fresh-audited-pdfs");
  const architecture = composeArchitecture(input, kb);
  const blueprint = designImplementationBlueprint(input, kb);

  const cyclic = structuredClone(designSemanticImplementationGraph(input, kb));
  cyclic.edges.push({
    id: "feeds:retrieval:pack-context->retrieval:authorize-query",
    from: "retrieval:pack-context", to: "retrieval:authorize-query", relationship: "feeds",
    disposition: "required", provenance: [{ sourceType: "policy-default", sourceId: "bad-cycle", rationale: "Test mutation." }]
  });
  assert.throws(() => assertSemanticImplementationGraphIntegrity(cyclic, architecture, blueprint), /unmarked cycle/);

  const missingControl = structuredClone(designSemanticImplementationGraph(input, kb));
  missingControl.edges = missingControl.edges.filter(({ from }) => from !== "component:permissioned-rag");
  assert.throws(() => assertSemanticImplementationGraphIntegrity(missingControl, architecture, blueprint), /permissioned-rag.*no semantic enforcement point/);

  const unterminated = structuredClone(designSemanticImplementationGraph(input, kb));
  unterminated.edges = unterminated.edges.filter(({ to }) => to !== "outcome:answer");
  assert.throws(() => assertSemanticImplementationGraphIntegrity(unterminated, architecture, blueprint), /terminates at unapproved node|cannot reach terminal/);
});

test("bounded retry or feedback edges may explicitly mark an allowed loop", () => {
  const kb = loadKnowledgeBase();
  const input = workload("baseline-business-documents");
  const architecture = composeArchitecture(input, kb);
  const blueprint = designImplementationBlueprint(input, kb);
  const graph = structuredClone(designSemanticImplementationGraph(input, kb));
  graph.edges.push({
    id: "feeds:retrieval:normalize-query->retrieval:authorize-query:bounded-feedback",
    from: "retrieval:normalize-query", to: "retrieval:authorize-query", relationship: "feeds",
    disposition: "recommended-default",
    provenance: [{ sourceType: "policy-default", sourceId: "bounded-feedback-test", rationale: "Test an explicitly bounded loop." }],
    loop: { kind: "feedback", condition: "Normalization detects an identity-scoped rewrite", boundedBy: "At most one rewrite" }
  });
  assert.doesNotThrow(() => assertSemanticImplementationGraphIntegrity(graph, architecture, blueprint));
});
