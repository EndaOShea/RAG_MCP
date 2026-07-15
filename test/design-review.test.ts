import assert from "node:assert/strict";
import test from "node:test";
import { designReviewContract } from "../src/core/design-review.js";
import { withContractReferences } from "../src/core/implementation-resolution.js";

test("design review rubric covers the seven converged findings, domain-neutrally", () => {
  assert.equal(designReviewContract.rubric.length, 7);
  assert.deepEqual(designReviewContract.rubric.map(({ id }) => id), [
    "over-prescription",
    "metric-intent-alignment",
    "scope-boundary-failure-behaviour",
    "authorization-depth",
    "sizing-rigor",
    "citation-integrity",
    "evidence-scoped-claims"
  ]);
  for (const { check } of designReviewContract.rubric) {
    assert.doesNotMatch(check, /\blegal\b|\bcontract law\b|\bclause\b/i);
  }
  assert.ok(designReviewContract.prohibitedShortcuts.some((entry) => entry.includes("tested configuration")));
});

test("withContractReferences emits compact references, not the full contracts", () => {
  const result = withContractReferences({ answer: 1 }, { designReview: true });
  assert.equal(result.implementationResolution.responsibility, "calling-llm");
  assert.match(result.implementationResolution.fetch, /behavioralContracts/);
  assert.ok(!("requiredActions" in result.implementationResolution));
  assert.ok(result.designReview);
  assert.equal(result.designReview.rubric.length, 7);
  const bare = withContractReferences({ answer: 1 });
  assert.ok(!("designReview" in bare));
});
