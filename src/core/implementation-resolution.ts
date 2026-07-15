import { designReviewContract } from "./design-review.js";

export const implementationResolutionPolicy = {
  schemaVersion: "0.1" as const,
  responsibility: "calling-llm" as const,
  rule: "Treat every selected capability, family, pattern, or strategy as an actionable implementation direction. When the MCP does not name an exact deployable artifact, the calling LLM must resolve one rather than silently retaining an existing component.",
  requiredActions: [
    "Research current models, products, libraries, or services from authoritative primary sources.",
    "Reject candidates whose training objective or primary-source evidence does not establish every required task capability.",
    "Filter candidates against every required workload constraint before comparing preferences.",
    "Choose the best-supported concrete artifact and explain the mapping from the MCP recommendation.",
    "Pin the exact model, version, revision, configuration, preprocessing, and query/document contract needed for reproduction.",
    "Record alternatives considered, evidence, licensing, resource implications, and rejection reasons before evaluation or deployment.",
    "Freeze the concrete selection before observing benchmark or production outcomes; publish losses without post-outcome substitution.",
    "Return no suitable artifact found when every current candidate fails a required capability or constraint; never fill a slot with a generic fallback."
  ],
  prohibitedShortcuts: [
    "Do not keep the current implementation solely because the MCP returned a provider-neutral family instead of a product name.",
    "Do not claim that an abstract recommendation was implemented when its concrete artifact or required behavior was omitted.",
    "Do not let external research weaken a required constraint or change the MCP-selected architecture layer."
  ],
  appliesTo: [
    "embedding models",
    "rerankers",
    "retrieval and fusion implementations",
    "chunking and parsing libraries",
    "vector stores",
    "generation models",
    "caching, orchestration, evaluation, and operational components"
  ],
  resolutionRecord: [
    "abstract recommendation ID and name",
    "selected concrete artifact and immutable version or revision",
    "authoritative sources and retrieval date",
    "hard-constraint checks and preference rationale",
    "runtime configuration and preprocessing contract",
    "alternatives considered and rejection reasons",
    "resource, licensing, privacy, and operational implications"
  ]
};

export type ImplementationResolutionPolicy = typeof implementationResolutionPolicy;

export function withImplementationResolution<T extends object>(result: T): T & {
  implementationResolution: ImplementationResolutionPolicy;
} {
  return { ...result, implementationResolution: implementationResolutionPolicy };
}

const contractFetchInstruction =
  "Fetch the full behavioral contracts once per session with get_rag_section({ section: \"behavioralContracts\" }); they are not repeated in every response.";

export type ContractReferenceOptions = { designReview?: boolean };

export function withContractReferences<T extends object>(
  result: T,
  options: ContractReferenceOptions = {}
): T & {
  implementationResolution: { id: "implementation-resolution"; schemaVersion: string; responsibility: "calling-llm"; rule: string; fetch: string };
  designReview?: { id: "design-review"; schemaVersion: string; responsibility: "calling-llm"; rule: string; rubric: typeof designReviewContract.rubric; fetch: string };
} {
  return {
    ...result,
    implementationResolution: {
      id: "implementation-resolution",
      schemaVersion: implementationResolutionPolicy.schemaVersion,
      responsibility: implementationResolutionPolicy.responsibility,
      rule: implementationResolutionPolicy.rule,
      fetch: contractFetchInstruction
    },
    ...(options.designReview
      ? {
          designReview: {
            id: "design-review",
            schemaVersion: designReviewContract.schemaVersion,
            responsibility: designReviewContract.responsibility,
            rule: designReviewContract.rule,
            rubric: designReviewContract.rubric,
            fetch: contractFetchInstruction
          }
        }
      : {})
  };
}

export function renderImplementationResolutionPolicy(): string[] {
  return [
    "## Resolve recommendations into concrete implementations",
    "",
    implementationResolutionPolicy.rule,
    ...implementationResolutionPolicy.requiredActions.map((action) => `- ${action}`),
    "",
    ...implementationResolutionPolicy.prohibitedShortcuts.map((shortcut) => `- ${shortcut}`)
  ];
}
