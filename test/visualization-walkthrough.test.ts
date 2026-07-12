import assert from "node:assert/strict";
import test from "node:test";
import type { RagVisualGuidance, VisualWalkthroughScenario } from "../schemas/visualization.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { designRagVisualGuidance } from "../src/core/visualization/index.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const knowledgeBase = loadKnowledgeBase();

function workload(id: string) {
  const fixture = phase10Workloads.find((candidate) => candidate.id === id);
  if (!fixture) throw new Error(`Missing workload ${id}`);
  return fixture.input;
}

function walkthrough(result: RagVisualGuidance, scenario: VisualWalkthroughScenario) {
  const value = result.walkthroughs.find((candidate) => candidate.scenario === scenario);
  assert.ok(value, `Missing ${scenario} walkthrough`);
  return value;
}

test("normal query is a deterministic renderer-ready stage rail with explicit outcomes", () => {
  const first = designRagVisualGuidance(workload("secure-fresh-audited-pdfs"), knowledgeBase);
  const second = designRagVisualGuidance(workload("secure-fresh-audited-pdfs"), knowledgeBase);
  const normal = walkthrough(first, "normal-query");
  assert.deepEqual(second.walkthroughs, first.walkthroughs);
  assert.deepEqual(normal.steps.map(({ order }) => order), normal.steps.map((_, index) => index + 1));
  assert.ok(normal.steps[0].nodeIds.includes("outcome:request-received"));
  assert.ok(normal.steps.some(({ nodeIds }) => nodeIds.includes("retrieval:pack-context")));
  assert.ok(normal.steps.some(({ nodeIds }) => nodeIds.includes("policy:generation:grounded-answer")));
  assert.ok(normal.steps.some(({ nodeIds }) => nodeIds.includes("policy:generation:citations")));
  assert.ok(normal.steps.some(({ nodeIds }) => nodeIds.includes("observability:request-path")));
  const final = normal.steps.at(-1)!;
  for (const id of ["outcome:answer", "outcome:abstention", "outcome:typed-failure", "outcome:approved-fallback"]) {
    assert.ok(final.nodeIds.includes(id), id);
  }
  for (const step of normal.steps) {
    assert.ok(step.inputs.length > 0, step.id);
    assert.ok(step.outputs.length > 0, step.id);
    assert.ok(step.explanation.length > 0, step.id);
    assert.equal(typeof step.configuration, "object", step.id);
  }
});

test("permission walkthroughs are conditional and denied paths disclose no protected retrieval artifacts", () => {
  const publicResult = designRagVisualGuidance(workload("baseline-business-documents"), knowledgeBase);
  assert.equal(publicResult.walkthroughs.some(({ scenario }) => scenario.startsWith("permission-")), false);

  const secured = designRagVisualGuidance(workload("secure-fresh-audited-pdfs"), knowledgeBase);
  const allow = walkthrough(secured, "permission-allow");
  assert.ok(allow.steps.some(({ nodeIds }) => nodeIds.includes("policy:authorization:retriever-filter")));
  assert.ok(allow.steps.some(({ nodeIds }) => nodeIds.includes("policy:authorization:citation-recheck")));

  const deny = walkthrough(secured, "permission-deny");
  const deniedIds = deny.steps.flatMap(({ nodeIds }) => nodeIds);
  assert.ok(deniedIds.includes("outcome:typed-failure"));
  assert.equal(deniedIds.some((id) => /index:|cache|retrieve-candidates|citation|generator|grounded-answer/.test(id)), false);
  assert.equal(deny.steps.some(({ inputs, outputs, explanation }) =>
    [...inputs, ...outputs, explanation].some((value) => /snippet|score|cache entr|citation/i.test(value)) &&
    !/no protected|without disclosing/i.test(explanation)
  ), false);
  assert.equal(deny.steps.at(-1)!.behavior, "fail-closed");
});

test("freshness and deletion walkthroughs are emitted only for relevant requirements", () => {
  const baseline = designRagVisualGuidance(workload("baseline-business-documents"), knowledgeBase);
  assert.equal(baseline.walkthroughs.some(({ scenario }) => scenario === "freshness-update" || scenario === "source-deletion"), false);

  const lifecycle = designRagVisualGuidance({
    ...workload("secure-fresh-audited-pdfs"),
    ingestion: {
      updatesPerHour: { strength: "required", value: 50 },
      freshnessSlaMs: { strength: "required", value: 300_000 },
      deletionsPerHour: { strength: "required", value: 5 },
      deletionSlaMs: { strength: "required", value: 600_000 }
    }
  }, knowledgeBase);
  const freshness = walkthrough(lifecycle, "freshness-update");
  for (const id of ["ingestion:publish-version", "artifact:superseded-index-version", "policy:freshness:cache-invalidation", "service:response-cache"]) {
    assert.ok(freshness.steps.some(({ nodeIds }) => nodeIds.includes(id)), id);
  }
  const deletion = walkthrough(lifecycle, "source-deletion");
  for (const id of ["policy:ingestion:deletion-tombstones", "index:source-manifest", "service:response-cache", "ingestion:publish-version"]) {
    assert.ok(deletion.steps.some(({ nodeIds }) => nodeIds.includes(id)), id);
  }
});

test("failure walkthroughs identify the failed dependency, behavior, fallback edge, and terminal outcome", () => {
  const result = designRagVisualGuidance(workload("secure-fresh-audited-pdfs"), knowledgeBase);
  const expectations: Array<[VisualWalkthroughScenario, string, string, string]> = [
    ["empty-retrieval", "retrieval:retrieve-candidates", "outcome:abstention", "abstain"],
    ["retriever-timeout", "retrieval:retrieve-candidates", "outcome:approved-fallback", "degraded"],
    ["reranker-timeout", "retrieval:rerank", "outcome:approved-fallback", "degraded"]
  ];
  for (const [scenario, failedNode, outcomeNode, behavior] of expectations) {
    const failure = walkthrough(result, scenario);
    assert.ok(failure.steps[0].nodeIds.includes(failedNode), scenario);
    const terminal = failure.steps.at(-1)!;
    assert.ok(terminal.nodeIds.includes(outcomeNode), scenario);
    assert.equal(terminal.behavior, behavior, scenario);
    assert.ok(terminal.edgeIds.length > 0, scenario);
  }
  const parser = walkthrough(result, "parser-failure");
  assert.ok(parser.steps[0].nodeIds.includes("ingestion:parse-source"));
  assert.ok(parser.steps.at(-1)!.nodeIds.includes("outcome:typed-failure"));
  assert.equal(parser.steps.at(-1)!.behavior, "fail-closed");

  const partial = walkthrough(result, "partial-source-failure");
  assert.ok(partial.steps[0].nodeIds.includes("retrieval:retrieve-candidates"));
  assert.ok(partial.steps.at(-1)!.nodeIds.includes("outcome:approved-fallback"));
  assert.equal(partial.steps.at(-1)!.behavior, "degraded");
});

test("every highlighted walkthrough edge has both endpoints active in that exact step", () => {
  for (const fixture of phase10Workloads) {
    const result = designRagVisualGuidance(fixture.input, knowledgeBase);
    const graph = result.alternatives.find(({ role }) => role === "recommended")!.graph;
    const edges = new Map(graph.edges.map((edge) => [edge.id, edge]));
    for (const scenario of result.walkthroughs) for (const step of scenario.steps) {
      const active = new Set(step.nodeIds);
      for (const edgeId of step.edgeIds) {
        const edge = edges.get(edgeId)!;
        assert.ok(active.has(edge.from), `${fixture.id}:${step.id}:${edge.from}`);
        assert.ok(active.has(edge.to), `${fixture.id}:${step.id}:${edge.to}`);
      }
    }
  }
});
