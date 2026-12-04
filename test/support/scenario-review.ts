import type { CompositionalArchitecturePlan } from "../../schemas/architecture.js";
import { loadKnowledgeBase } from "../../src/core/knowledge.js";
import { composeArchitectureOptions } from "../../src/core/planner/options.js";
import { reviewScenarios, type ReviewScenario } from "../fixtures/review-scenarios.js";

// Renders the planner's answer for every review scenario as a document a person can read and
// judge, and reduces each answer to a one-line outcome that a recorded verdict is tied to.

export type ReviewStatus = "pending" | "approved" | "disputed";

export interface ScenarioReview {
  status: ReviewStatus;
  // Required once a verdict is recorded.
  reviewer?: string;
  date?: string;
  note?: string;
  // The outcome the reviewer saw. A verdict stops counting when the planner's outcome changes.
  outcome?: string;
}

export type ScenarioReviews = Record<string, ScenarioReview>;

export const scenarioReviewDocumentPath = "docs/scenario-review.md";
export const scenarioReviewsPath = "test/fixtures/scenario-reviews.json";

export function planScenario(scenario: ReviewScenario) {
  const options = composeArchitectureOptions(scenario.workload, loadKnowledgeBase());
  const recommended = options.options.find(({ role }) => role === "recommended");
  if (!recommended) throw new Error(`Scenario ${scenario.id} has no recommended option`);
  return { options: options.options, plan: recommended.architecture };
}

// Foundation, controls, and supporting components: what a reviewer is agreeing or disagreeing with.
export function scenarioOutcome(plan: CompositionalArchitecturePlan): string {
  return [...plan.mandatory, ...plan.recommended].map(({ id }) => id).join(" + ");
}

export function renderScenarioReview(reviews: ScenarioReviews): string {
  const counts = { pending: 0, approved: 0, disputed: 0 };
  const sections = reviewScenarios.map((scenario) => {
    const section = renderScenario(scenario, reviews[scenario.id]);
    counts[section.status] += 1;
    return section.lines.join("\n");
  });
  const lines = [
    "# Recommendation scenario review",
    "",
    "Each scenario below is a realistic workload and the design the planner recommends for it. A person reviews each one and records whether the recommendation is right.",
    "",
    "This file is generated. Do not edit it by hand:",
    "",
    `1. Change scenarios in \`test/fixtures/review-scenarios.ts\` and verdicts in \`${scenarioReviewsPath}\`.`,
    "2. Run `npm run generate:scenario-review`.",
    "",
    "A verdict has a `status` (`approved` or `disputed`), a `reviewer`, a `date`, an optional `note`, and the `outcome` line the reviewer saw. If the planner's outcome later changes, the test suite fails until the scenario is reviewed again.",
    "",
    `**Status:** ${counts.approved} approved, ${counts.disputed} disputed, ${counts.pending} awaiting review, of ${reviewScenarios.length}.`,
    "",
    ...sections
  ];
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderScenario(scenario: ReviewScenario, review: ScenarioReview | undefined): { status: ReviewStatus; lines: string[] } {
  const { options, plan } = planScenario(scenario);
  const outcome = scenarioOutcome(plan);
  const current = review?.outcome === outcome;
  const status: ReviewStatus = review && current ? review.status : "pending";
  const foundation = plan.recommended.find(({ layer }) => layer === "retrieval-foundation");
  const score = plan.candidateEvaluations.find(({ componentId }) => componentId === foundation?.id)?.totalScore;
  const alternatives = options.filter(({ role }) => role === "simpler-baseline" || role === "runner-up");
  const excluded = plan.candidateEvaluations.filter(({ eligible }) => !eligible);
  const notSelected = plan.rejected.filter(({ layer }) => layer !== "retrieval-foundation");
  const name = (id: string) => plan.rejected.find((component) => component.id === id)?.name ?? id;

  const verdict = status === "pending"
    ? review && !current
      ? `Awaiting review. An earlier verdict (${review.status}, ${review.reviewer ?? "unknown reviewer"}) no longer applies because the outcome changed.`
      : "Awaiting review."
    : `${status === "approved" ? "Approved" : "Disputed"} by ${review?.reviewer} on ${review?.date}.${review?.note ? ` ${review.note}` : ""}`;

  const lines = [
    `## ${scenario.title}`,
    "",
    `\`${scenario.id}\``,
    "",
    scenario.description,
    "",
    `**Verdict:** ${verdict}`,
    "",
    `**Outcome:** \`${outcome}\``,
    "",
    `**Retrieval foundation:** ${foundation?.name ?? "none"}${score !== undefined ? ` (score ${score.toFixed(2)})` : ""}. ${foundation?.reasons.join(" ") ?? ""}`,
    ""
  ];
  if (plan.mandatory.length > 0) {
    lines.push("**Mandatory controls:**", "", ...plan.mandatory.map(({ name: label, reasons }) => `- ${label}: ${reasons.join(" ")}`), "");
  }
  lines.push(
    "**Supporting components:**",
    "",
    ...plan.recommended.filter(({ layer }) => layer !== "retrieval-foundation").map(({ name: label, reasons }) => `- ${label}: ${reasons.join(" ")}`),
    ""
  );
  if (notSelected.length > 0) {
    lines.push("**Considered and not selected:**", "", ...notSelected.map(({ name: label, reasons }) => `- ${label}: ${reasons.join(" ")}`), "");
  }
  lines.push(
    `**Chunking:** ${plan.chunkingPlan.map(({ id }) => id).join(", ") || "none (no chunk index)"}`,
    "",
    `**Retrieval methods:** ${plan.retrievalPlan.map(({ id }) => id).join(", ") || "none"}`,
    "",
    `**Other options offered:** ${alternatives.map(({ role, foundationId }) => `${role} ${foundationId}`).join("; ") || "none"}`,
    "",
    `**Foundations ruled out:** ${excluded.map(({ componentId, exclusionReasons }) => `${name(componentId)} (${exclusionReasons[0]})`).join("; ") || "none"}`,
    "",
    `**Planner confidence:** ${plan.confidence.level} (${plan.confidence.score})`,
    ""
  );
  return { status, lines };
}
