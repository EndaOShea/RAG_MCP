import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import { analyzeWorkloadSpecification } from "../src/core/specification.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
test("approved Phase 10 workloads preserve complete component composition", async (t) => {
  const kb = loadKnowledgeBase();
  for (const golden of phase10Workloads) {
    await t.test(golden.id, () => {
      const plan = composeArchitecture(golden.input, kb);
      assert.deepEqual(plan.mandatory.map(({ id }) => id), golden.mandatory);
      assert.deepEqual(plan.recommended.map(({ id }) => id), golden.recommended);
      assert.equal(plan.recommended.filter(({ layer }) => layer === "retrieval-foundation").length, 1);
      const selectedFoundation = plan.recommended.find(({ layer }) => layer === "retrieval-foundation")!;
      assert.equal(plan.candidateEvaluations.find(({ componentId }) => componentId === selectedFoundation.id)?.eligible, true);
      assert.ok(plan.mandatory.every(({ triggeringRequirements }) => triggeringRequirements.length > 0));
    });
  }
});

test("incompatible and incomplete specifications stop before composition", () => {
  const kb = loadKnowledgeBase();
  const incompatible = analyzeWorkloadSpecification({
    corpus: { documentCount: required(1000) }, security: { aclStrategy: required("none") },
    reliability: { localOnly: required(true) }, operational: { deploymentPreference: required(["managed"]) }
  }, kb);
  assert.ok(incompatible.contradictions.length > 0);
  assert.equal(incompatible.canSelectArchitecture, false);
  assert.throws(() => composeArchitecture(incompatible.normalized, kb), /contradictory workload/);

  const incomplete = analyzeWorkloadSpecification({}, kb);
  assert.equal(incomplete.canSelectArchitecture, false);
  assert.deepEqual(incomplete.clarificationQuestions.filter(({ blocking }) => blocking).map(({ id }) => id), [
    "corpus-scale", "authorization-model"
  ]);
});

test("semantically equivalent normalized input is deterministic", () => {
  const kb = loadKnowledgeBase();
  const canonical = composeArchitecture({
    constraints: required(["low_latency"]), corpus: { documentCount: required(5000), formats: required(["pdf"]) },
    security: { aclStrategy: required("metadata-filter") }
  }, kb);
  const aliases = composeArchitecture({
    constraints: required(["low-latency"]), corpus: { documentCount: required(5000), formats: required(["application/pdf"]) },
    security: { aclStrategy: required("metadata-filter") }
  }, kb);
  assert.deepEqual(aliases, canonical);
});
