import assert from "node:assert/strict";
import test from "node:test";
import { RagVisualGuidanceSchema } from "../schemas/visualization.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { designRagVisualGuidance } from "../src/core/visualization/index.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const knowledgeBase = loadKnowledgeBase();

function workload(id: string) {
  const fixture = phase10Workloads.find((candidate) => candidate.id === id);
  if (!fixture) throw new Error(`Missing workload ${id}`);
  return fixture.input;
}

test("visual guidance exposes only complete hard-compatible alternatives", () => {
  for (const fixture of phase10Workloads) {
    const result = designRagVisualGuidance(fixture.input, knowledgeBase);
    assert.equal(RagVisualGuidanceSchema.safeParse(result).success, true, fixture.id);
    assert.ok(result.alternatives.length >= 1 && result.alternatives.length <= 4, fixture.id);
    assert.equal(new Set(result.alternatives.map(({ role }) => role)).size, result.alternatives.length, fixture.id);
    for (const alternative of result.alternatives) {
      assert.equal(alternative.hardRequirements.status, "satisfied", `${fixture.id}:${alternative.role}`);
      const selected = alternative.configuration.selectedComponentIds;
      assert.ok(Array.isArray(selected), `${fixture.id}:${alternative.role}`);
      const foundationId = alternative.configuration.foundationId;
      assert.equal(typeof foundationId, "string");
      assert.ok(alternative.graph.nodes.some(({ id }) => id === `component:${foundationId}`));
      assert.equal(alternative.graph.views.length, 6);
    }
  }
});

test("structural comparisons cover graph changes, invariant controls, and all planner dimensions", () => {
  const result = designRagVisualGuidance(workload("secure-fresh-audited-pdfs"), knowledgeBase);
  assert.equal(result.comparisons.length, result.alternatives.length - 1);
  const dimensions = [
    "Quality fit", "Latency", "Cost", "Operational burden", "Migration effort", "Team familiarity", "Evidence confidence"
  ];
  for (const comparison of result.comparisons) {
    assert.deepEqual(comparison.tradeOffs.map(({ label }) => label), dimensions);
    assert.ok(comparison.changes.some(({ subjectKind }) => subjectKind === "node"));
    assert.ok(comparison.changes.some(({ subjectKind }) => subjectKind === "edge"));
    assert.ok(comparison.changes.some(({ subjectKind }) => subjectKind === "group"));
    assert.ok(comparison.changes.some(({ change }) => change === "unchanged"));
    assert.ok(comparison.changes.some(({ label }) => label.startsWith("Invariant mandatory control:")));
    assert.ok(comparison.changes.every(({ configuration }) => typeof configuration.before === "string" && typeof configuration.after === "string"));
  }
});

test("complexity-increasing comparisons carry baseline, metrics, guardrails, rollback, and removal decisions", () => {
  const result = designRagVisualGuidance(workload("baseline-business-documents"), knowledgeBase);
  const enhanced = result.alternatives.find(({ role }) => role === "enhanced");
  assert.ok(enhanced);
  const comparison = result.comparisons.find(({ toAlternativeId }) => toAlternativeId === enhanced.id);
  assert.ok(comparison);
  assert.ok(comparison.validationExperiments.length > 0);
  for (const experiment of comparison.validationExperiments) {
    assert.match(experiment.method, /Baseline:/);
    assert.match(experiment.method, /Success metrics:/);
    assert.match(experiment.method, /Guardrails:/);
    assert.match(experiment.method, /Rollback:/);
    assert.match(experiment.successCriterion, /Removal decision:/);
  }
  assert.ok(comparison.changes.some(({ change, subjectId }) => change === "added" && subjectId.startsWith("component:")));
});

test("mandatory controls remain structurally present in every secure alternative", () => {
  const result = designRagVisualGuidance(workload("secure-fresh-audited-pdfs"), knowledgeBase);
  for (const alternative of result.alternatives) {
    const nodeIds = new Set(alternative.graph.nodes.map(({ id }) => id));
    for (const id of ["component:permissioned-rag", "component:freshness-aware-rag", "component:audit-control"]) {
      assert.ok(nodeIds.has(id), `${alternative.role}:${id}`);
    }
  }
});
