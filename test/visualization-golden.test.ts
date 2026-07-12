import assert from "node:assert/strict";
import test from "node:test";
import type { KnowledgeBase } from "../schemas/knowledge.js";
import type { RagVisualGuidance, VisualViewKind } from "../schemas/visualization.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { designRagVisualGuidance } from "../src/core/visualization/index.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const knowledgeBase = loadKnowledgeBase();
const required = <T>(value: T) => ({ strength: "required" as const, value });

function workload(id: string) {
  const fixture = phase10Workloads.find((candidate) => candidate.id === id);
  if (!fixture) throw new Error(`Missing workload ${id}`);
  return fixture.input;
}

function recommended(guidance: RagVisualGuidance) {
  return guidance.alternatives.find(({ role }) => role === "recommended")!;
}

function assertVisible(guidance: RagVisualGuidance, kind: VisualViewKind, ...nodeIds: string[]) {
  const visible = new Set(recommended(guidance).graph.views.find((view) => view.kind === kind)!.nodeIds);
  for (const nodeId of nodeIds) assert.ok(visible.has(nodeId), `${kind}:${nodeId}`);
}

test("all ten approved workloads serialize to byte-stable visual guidance", () => {
  assert.equal(phase10Workloads.length, 10);
  for (const fixture of phase10Workloads) {
    const first = JSON.stringify(designRagVisualGuidance(fixture.input, knowledgeBase));
    const second = JSON.stringify(designRagVisualGuidance(fixture.input, knowledgeBase));
    assert.equal(second, first, fixture.id);
  }
});

test("representative workload differences appear in their focused views", () => {
  assertVisible(designRagVisualGuidance(workload("baseline-business-documents"), knowledgeBase), "system", "component:hybrid-rag");
  const secure = designRagVisualGuidance(workload("secure-fresh-audited-pdfs"), knowledgeBase);
  assertVisible(secure, "system", "component:permissioned-rag", "component:audit-control");
  assertVisible(secure, "lifecycle", "policy:freshness:version-publication", "policy:freshness:cache-invalidation");
  assertVisible(designRagVisualGuidance(workload("multimodal-image-corpus"), knowledgeBase), "query", "component:multimodal-rag");
  assertVisible(designRagVisualGuidance(workload("governed-structured-aggregation"), knowledgeBase), "query", "component:sql-structured-rag", "component:structured-tool-policy");
  assertVisible(designRagVisualGuidance(workload("relationship-heavy-multi-hop"), knowledgeBase), "query", "component:graph-rag");
  const federated = designRagVisualGuidance(workload("federated-routed-authorized-sources"), knowledgeBase);
  assertVisible(federated, "system", "component:permissioned-rag");
  assertVisible(federated, "query", "component:router-rag");
  assertVisible(designRagVisualGuidance(workload("offline-local-low-latency"), knowledgeBase), "deployment", "component:local-execution-control");
  assertVisible(designRagVisualGuidance(workload("multilingual-corpus"), knowledgeBase), "validation", "validation:slice:multilingual");
  assertVisible(designRagVisualGuidance(workload("conversational-multi-hop"), knowledgeBase), "query", "component:conversational-rag", "component:multi-hop-rag");
  assertVisible(designRagVisualGuidance(workload("high-throughput-repeated-questions"), knowledgeBase), "query", "component:cache-aware-rag");
});

test("equivalent normalized workloads produce identical visual guidance", () => {
  const canonical = designRagVisualGuidance({
    constraints: required(["low_latency"]),
    corpus: { documentCount: required(5000), formats: required(["pdf"]) },
    security: { aclStrategy: required("metadata-filter") }
  }, knowledgeBase);
  const aliases = designRagVisualGuidance({
    constraints: required(["low-latency"]),
    corpus: { documentCount: required(5000), formats: required(["application/pdf"]) },
    security: { aclStrategy: required("metadata-filter") }
  }, knowledgeBase);
  assert.deepEqual(aliases, canonical);
});

test("changing an unsurfaced candidate cannot change the primary visual plan", () => {
  const changed = structuredClone(knowledgeBase) as KnowledgeBase;
  const graph = changed.architectureComponents.find(({ id }) => id === "graph-rag");
  assert.ok(graph);
  graph.chunking = ["image-aware"];
  graph.retrieval = ["graph-traversal"];

  const original = recommended(designRagVisualGuidance(workload("baseline-business-documents"), knowledgeBase));
  const mutated = recommended(designRagVisualGuidance(workload("baseline-business-documents"), changed));
  assert.deepEqual(mutated, original);
});

test("query paths terminate and mandatory controls appear in every deployable option", () => {
  for (const fixture of phase10Workloads) {
    const guidance = designRagVisualGuidance(fixture.input, knowledgeBase);
    for (const alternative of guidance.alternatives) {
      const nodes = new Set(alternative.graph.nodes.map(({ id }) => id));
      const query = alternative.graph.views.find(({ kind }) => kind === "query")!;
      assert.ok(query.nodeIds.some((id) => [
        "outcome:answer", "outcome:abstention", "outcome:typed-failure", "outcome:approved-fallback"
      ].includes(id)), `${fixture.id}:${alternative.role}:termination`);
      for (const mandatoryId of fixture.mandatory) {
        assert.ok(nodes.has(`component:${mandatoryId}`), `${fixture.id}:${alternative.role}:${mandatoryId}`);
      }
    }
  }
});
