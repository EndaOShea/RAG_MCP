import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { recommendArchitecture, type ArchitectureRecommendationResult } from "../src/core/rules.js";
import {
  architectureBaselineV01,
  type ArchitectureBaselineExpectation
} from "./fixtures/architecture-baseline-v0.1.js";

function projectResult(result: ArchitectureRecommendationResult): ArchitectureBaselineExpectation {
  const candidates = [result.primary, ...result.alternatives]
    .filter((candidate) => candidate !== undefined)
    .map(({ id, score, scaleFit }) => ({ id, score, scaleFit }));

  return {
    candidates,
    excluded: result.excluded.map((candidate) => candidate.id),
    assumptions: result.assumptions,
    suggestedChunking: result.suggestedChunking,
    retrievalPlan: result.retrievalPlan,
    suggestedProcessors: result.suggestedProcessors,
    scaleBand: result.scaleBand ?? null,
    embeddingPlan: result.embeddingPlan,
    vectorDatabasePlan: result.vectorDatabasePlan,
    evaluationPlan: result.evaluationPlan
  };
}

test("v0.1 architecture recommendation baselines remain reproducible", async (t) => {
  const kb = loadKnowledgeBase();

  for (const fixture of architectureBaselineV01) {
    await t.test(fixture.id, () => {
      const actual = projectResult(recommendArchitecture(fixture.input, kb));
      assert.deepEqual(actual, fixture.expected);
    });
  }
});

test("known undesirable v0.1 results are explicitly marked as regression transitions", () => {
  const transitions = architectureBaselineV01.filter(({ disposition }) => disposition === "regression-transition");

  assert.ok(transitions.length > 0);
  for (const fixture of transitions) {
    assert.ok(fixture.transitionReason, `${fixture.id} must explain why its baseline is expected to change`);
  }
});
