import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { reviewScenarios } from "./fixtures/review-scenarios.js";
import {
  planScenario,
  renderScenarioReview,
  scenarioOutcome,
  scenarioReviewDocumentPath,
  scenarioReviewsPath,
  type ScenarioReviews
} from "./support/scenario-review.js";

// Human-reviewed recommendation scenarios. The planner's answer for each realistic workload is
// rendered into docs/scenario-review.md; a person records a verdict in
// test/fixtures/scenario-reviews.json. A verdict is tied to the outcome the reviewer saw, so a
// change in the planner's answer cannot keep an old approval.

const reviews = JSON.parse(readFileSync(join(process.cwd(), scenarioReviewsPath), "utf8")) as ScenarioReviews;

test("every review scenario has a unique ID, a description, and a composable design", () => {
  assert.equal(new Set(reviewScenarios.map(({ id }) => id)).size, reviewScenarios.length);
  for (const scenario of reviewScenarios) {
    assert.ok(scenario.description.length >= 80, `${scenario.id} needs a description a reviewer can judge against`);
    const { plan } = planScenario(scenario);
    assert.equal(plan.recommended.filter(({ layer }) => layer === "retrieval-foundation").length, 1, scenario.id);
  }
});

test("recorded verdicts are complete and refer to known scenarios", () => {
  const ids = new Set(reviewScenarios.map(({ id }) => id));
  for (const [id, review] of Object.entries(reviews)) {
    assert.ok(ids.has(id), `verdict for unknown scenario ${id}`);
    assert.ok(["approved", "disputed"].includes(review.status), `${id}: status must be approved or disputed; remove the entry to mark it pending`);
    assert.ok(review.reviewer?.trim(), `${id}: a verdict needs a reviewer`);
    assert.match(review.date ?? "", /^\d{4}-\d{2}-\d{2}$/, `${id}: a verdict needs a date as YYYY-MM-DD`);
    assert.ok(review.outcome?.trim(), `${id}: a verdict needs the outcome line the reviewer saw`);
    if (review.status === "disputed") assert.ok(review.note?.trim(), `${id}: a disputed verdict needs a note saying what is wrong`);
  }
});

test("an approved scenario still produces the outcome that was approved", () => {
  for (const scenario of reviewScenarios) {
    const review = reviews[scenario.id];
    if (review?.status !== "approved") continue;
    assert.equal(
      scenarioOutcome(planScenario(scenario).plan),
      review.outcome,
      `${scenario.id}: the planner's recommendation changed after it was approved. Review it again and update ${scenarioReviewsPath}.`
    );
  }
});

test("the scenario review document matches the planner and the recorded verdicts", () => {
  const document = readFileSync(join(process.cwd(), scenarioReviewDocumentPath), "utf8");
  assert.equal(
    document,
    renderScenarioReview(reviews),
    `${scenarioReviewDocumentPath} is out of date. Run npm run generate:scenario-review and review what changed.`
  );
});

test("a verdict stops counting when the outcome it was given for changes", () => {
  const scenario = reviewScenarios[0];
  const outcome = scenarioOutcome(planScenario(scenario).plan);
  const verdict = { status: "approved" as const, reviewer: "Reviewer", date: "2026-01-01" };
  const current = renderScenarioReview({ [scenario.id]: { ...verdict, outcome } });
  assert.match(current, /\*\*Verdict:\*\* Approved by Reviewer on 2026-01-01\./);
  assert.match(current, /\*\*Status:\*\* 1 approved, 0 disputed/);
  const stale = renderScenarioReview({ [scenario.id]: { ...verdict, outcome: "naive-rag" } });
  assert.match(stale, /An earlier verdict \(approved, Reviewer\) no longer applies because the outcome changed\./);
  assert.match(stale, /\*\*Status:\*\* 0 approved, 0 disputed/);
});
