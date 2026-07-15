export const designReviewContract = {
  id: "design-review" as const,
  schemaVersion: "0.1" as const,
  responsibility: "calling-llm" as const,
  rule: "Before freezing a resolved design, adversarially review it against this rubric and record a finding or an explicit pass for every item.",
  rubric: [
    { id: "over-prescription", check: "Is any numeric parameter presented as a recommendation when it is actually a default produced by a missing input? Label such numbers as defaults and name the missing input." },
    { id: "metric-intent-alignment", check: "Does every success gate measure the failure mode that matters for the inferred intent, rather than a convenient aggregate that can improve while intent-critical evidence regresses?" },
    { id: "scope-boundary-failure-behaviour", check: "Is the supported/caution/abstain boundary expressed as runtime-detectable conditions with defined behavior, not as a disclaimer?" },
    { id: "authorization-depth", check: "Does the declared access-control strategy survive one level of policy-complexity probing: rules that depend on specific matters, individuals, time windows, or information barriers rather than stable group membership?" },
    { id: "sizing-rigor", check: "Is every derived number labeled as a benchmark target with its assumptions stated, never presented as a measured fact?" },
    { id: "citation-integrity", check: "Is citation anchoring (a data-model property fixed before the first index) distinguished from citation verification (an iterative evaluation property)?" },
    { id: "evidence-scoped-claims", check: "Is every empirical justification scoped to its tested configuration and paired with an independent capability-based argument?" }
  ],
  prohibitedShortcuts: [
    "Do not generalize a benchmark result beyond its tested configuration.",
    "Do not reject or select a candidate on empirical evidence alone; pair every empirical rejection with a capability-based reason.",
    "Do not present the review as complete while any rubric item lacks a recorded finding or an explicit pass."
  ]
};

export type DesignReviewContract = typeof designReviewContract;
