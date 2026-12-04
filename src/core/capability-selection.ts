import {
  ArtifactCandidateSchema,
  CapabilitySelectionSchema,
  CompatibilityValidationSchema,
  type ArtifactCandidate,
  type CapabilityComponent,
  type CapabilitySelection,
  type CompatibilityValidation,
  type ComponentCapabilityRequirement,
  type TaskIntent
} from "../../schemas/capabilities.js";
import type { CompositionalArchitecturePlan } from "../../schemas/architecture.js";
import type { ImplementationBlueprint } from "../../schemas/blueprint.js";
import type { KnowledgeBase, TaskIntentProfile } from "../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecification } from "../../schemas/workload.js";
import { indexFreeFoundation } from "./planner/foundations.js";
import type { SpecificationAnalysis } from "./specification.js";

const callerResolutionInstructions = [
  "Search authoritative primary sources for current concrete artifacts.",
  "Reject every candidate lacking a required capability or carrying a prohibited capability.",
  "Apply deployment, privacy, licensing, language, modality, and resource constraints before performance comparisons.",
  "Pin the artifact, version, immutable revision, preprocessing, prefixes, and runtime configuration.",
  "Record alternatives, primary-source evidence, and explicit rejection reasons.",
  "Freeze the selection before evaluation so outcomes cannot influence candidate substitution.",
  "Return no suitable artifact found when no evidenced candidate satisfies the complete requirement."
];

const componentDefaults: Record<CapabilityComponent, string[]> = {
  "document-processor": ["content-extraction", "source-provenance", "stable-identifiers"],
  ocr: ["text-recognition", "reading-order-preservation", "coordinate-preservation"],
  "record-store": ["stable-record-identifiers", "version-lineage", "deletion-propagation"],
  "query-processor": ["meaning-preservation", "intent-preservation"],
  embedding: ["query-document-retrieval-representation", "documented-input-contract"],
  chunker: ["semantic-boundary-preservation", "stable-chunk-identifiers"],
  "sparse-retriever": ["lexical-retrieval", "exact-token-preservation"],
  "dense-retriever": ["semantic-retrieval", "documented-score-contract"],
  "vector-search-store": ["dense-index-support", "metadata-filtering", "versioned-indexes"],
  fusion: ["multi-retriever-fusion", "deterministic-ranking"],
  reranker: ["topic-alignment", "documented-training-objective"],
  "context-packer": ["bounded-context", "deduplication", "stable-citation-anchors"],
  generator: ["grounded-generation", "citation-contract", "abstention-contract"],
  judge: ["task-aligned-rubric", "raw-output-retention", "human-validation-record"],
  operations: ["observability", "failure-handling", "rollback", "reproducibility"]
};

export function buildCapabilitySelection(
  analysis: SpecificationAnalysis,
  architecture: CompositionalArchitecturePlan,
  blueprint: ImplementationBlueprint,
  kb: KnowledgeBase
): CapabilitySelection {
  const specification = analysis.normalized;
  const intent = analysis.taskIntentInference.primaryIntent ?? null;
  const profile = intent ? kb.taskIntentProfiles.find(({ id }) => id === intent) : undefined;
  const constraints = capabilityConstraints(specification);
  const formats = knownValue(specification.corpus?.formats) ?? [];
  const modalities = normalizedModalities(knownValue(specification.corpus?.modalities) ?? []);
  const retrievalIds = new Set(architecture.retrievalPlan.map(({ id }) => id));
  const selectedIds = architecture.selectedComponentIds;
  const permissioned = knownValue(specification.security?.aclStrategy) !== undefined && knownValue(specification.security?.aclStrategy) !== "none";
  const incremental = (knownValue(specification.ingestion?.createsPerHour) ?? 0) +
    (knownValue(specification.ingestion?.updatesPerHour) ?? 0) +
    (knownValue(specification.ingestion?.deletionsPerHour) ?? 0) > 0;
  const multilingual = constraints.languages.length > 1;
  const unresolved = analysis.taskIntentInference.status !== "inferred";
  const common = (component: CapabilityComponent, required: boolean) => ({
    requirementId: `capability:${component}`,
    component,
    required,
    resolutionStatus: unresolved ? "unresolved-intent" as const : "requirements-defined" as const,
    taskIntent: intent,
    inferenceConfidence: analysis.taskIntentInference.confidence,
    inferenceEvidence: analysis.taskIntentInference.evidence,
    requiredCapabilities: unique([
      ...componentDefaults[component],
      ...profileCapabilities(profile, "requiredCapabilities", component),
      ...(permissioned && ["sparse-retriever", "dense-retriever", "vector-search-store"].includes(component)
        ? ["pre-retrieval-authorization"] : []),
      ...(multilingual && ["embedding", "reranker", "generator", "judge"].includes(component)
        ? ["multilingual-support"] : [])
    ]),
    preferredCapabilities: unique(profileCapabilities(profile, "preferredCapabilities", component)),
    prohibitedCapabilities: unique([
      ...(!constraints.externalServicesAllowed ? ["external-only-service"] : []),
      ...(intent === "exact-identifier-lookup" && component === "sparse-retriever" ? ["identifier-normalization-that-loses-tokens"] : [])
    ]),
    unsuitableFamilies: profile?.unsuitableFamilies[component] ?? [],
    constraints,
    selectedArchitectureComponentIds: relevantArchitectureIds(component, selectedIds),
    artifactResolution: {
      responsibility: "calling-llm" as const,
      exactArtifactRequired: true,
      genericFallbackAllowed: false,
      noSuitableArtifactIsValid: true,
      primarySourceEvidenceRequired: true,
      versionAndRevisionRequired: true
    }
  });

  const requirements: ComponentCapabilityRequirement[] = [
    {
      ...common("document-processor", formats.length > 0),
      component: "document-processor",
      metadata: {
        formats,
        preserveSemanticBoundaries: true,
        layoutHandling: needsLayout(formats, modalities) ? "required" : "preferred",
        tableHandling: modalities.includes("table") ? "required" : "preferred",
        stableIdentifiers: true
      },
      successGate: gate("same documents processed by the current parser", "extraction-fidelity", ">=", "accepted baseline")
    },
    {
      ...common("ocr", formats.includes("scanned_pdf") || modalities.includes("image")),
      component: "ocr",
      metadata: {
        triggerFormats: formats.filter((format) => ["scanned_pdf", "image", "pdf"].includes(format)),
        preserveCoordinates: true,
        preserveReadingOrder: true,
        confidenceOutputRequired: true
      },
      successGate: gate("same pages without the candidate OCR configuration", "task-relevant-ocr-accuracy-uplift", ">", 0)
    },
    {
      ...common("record-store", true),
      component: "record-store",
      metadata: {
        stableIdentifiers: true,
        versionLineage: true,
        rawOutputRetention: true,
        deletionPropagation: true,
        tenantIsolation: permissioned
      },
      successGate: gate("record lifecycle contract", "lineage-and-deletion-contract-pass-rate", "=", 1)
    },
    {
      ...common("query-processor", true),
      component: "query-processor",
      metadata: {
        historyAwareness: intent === "conversational-followup",
        decomposition: intent === "multi-hop-relationship",
        rewriting: intent === "conversational-followup" || intent === "multi-hop-relationship",
        meaningPreservation: true,
        intentPreservation: true
      },
      successGate: gate("unmodified user query", "intent-preservation-rate", ">=", "accepted baseline")
    },
    {
      ...common("embedding", retrievalIds.has("dense-vector") || retrievalIds.has("page-image-retrieval")),
      component: "embedding",
      metadata: {
        retrievalObjective: intent ?? "unresolved—do not select a neutral objective",
        inputContract: intent === "semantic-similarity" ? "symmetric" : intent ? "asymmetric" : "unresolved",
        prefixes: ["record exact query and document prefixes required by the selected artifact"],
        domains: inferDomains(formats),
        dimensions: "record exact output dimensions and normalization",
        minimumInputLength: "must cover the selected child chunk size"
      },
      successGate: gate("same retrieval stack with the current embedding", "ndcg@10-uplift", ">", 0)
    },
    {
      ...common("chunker", indexFreeFoundation(selectedIds) === undefined),
      component: "chunker",
      metadata: {
        formats,
        semanticBoundaries: true,
        layoutAndTables: needsLayout(formats, modalities) || modalities.includes("table"),
        parentChildContext: selectedIds.includes("parent-child-rag"),
        stableIdentifiers: true
      },
      successGate: gate("current chunking configuration", "retrieval-and-groundedness-uplift", ">", 0)
    },
    {
      ...common("sparse-retriever", retrievalIds.has("bm25") || intent === "exact-identifier-lookup"),
      component: "sparse-retriever",
      metadata: {
        retrievalObjective: intent === "exact-identifier-lookup" ? "exact identifier and token retrieval" : "lexical evidence retrieval",
        exactTokenPreservation: true,
        preRetrievalAuthorization: permissioned,
        scoreContract: "record tokenizer, fields, boosts, k1, b, and top-k",
        updateMode: incremental ? "incremental" : "either"
      },
      successGate: gate("same architecture without the sparse branch", intent === "exact-identifier-lookup" ? "exact-identifier-recall@10-uplift" : "recall@20-uplift", ">", 0)
    },
    {
      ...common("dense-retriever", retrievalIds.has("dense-vector")),
      component: "dense-retriever",
      metadata: {
        retrievalObjective: intent ?? "unresolved—do not assume generic topical similarity",
        exactTokenPreservation: false,
        preRetrievalAuthorization: permissioned,
        scoreContract: "record metric, normalization, index parameters, filters, and top-k",
        updateMode: incremental ? "incremental" : "either"
      },
      successGate: gate("same architecture without the dense branch", "semantic-recall@20-uplift", ">", 0)
    },
    {
      ...common("vector-search-store", retrievalIds.has("dense-vector") || retrievalIds.has("page-image-retrieval")),
      component: "vector-search-store",
      metadata: {
        denseSupport: retrievalIds.has("dense-vector"),
        lexicalSupport: retrievalIds.has("bm25") || intent === "exact-identifier-lookup",
        filtering: true,
        preRetrievalAcls: permissioned,
        tenantIsolation: permissioned,
        updateMode: incremental ? "incremental" : "either",
        supportedFusion: retrievalIds.has("reciprocal-rank-fusion") ? ["reciprocal-rank-fusion"] : []
      },
      successGate: gate("required store contract", "capability-and-recovery-test-pass-rate", "=", 1)
    },
    {
      ...common("fusion", retrievalIds.has("reciprocal-rank-fusion")),
      component: "fusion",
      metadata: {
        inputScoreCalibrationRequired: false,
        rankBasedFusion: retrievalIds.has("reciprocal-rank-fusion"),
        preserveSourceScores: true,
        deterministicTieBreaking: true
      },
      successGate: gate("best single retrieval branch", "ndcg@10-uplift", ">", 0)
    },
    {
      ...common("reranker", retrievalIds.has("reranker")),
      component: "reranker",
      metadata: {
        trainingObjective: rerankerObjective(intent),
        supportedIntents: intent ? [intent] : [],
        unsuitableIntents: unsuitableIntents(intent),
        domains: inferDomains(formats),
        inputContract: "query plus bounded candidate passage; preserve task intent and candidate provenance",
        resourceRequirements: constraints.devices.length > 0 ? constraints.devices : ["measure CPU/GPU memory, throughput, and p95 latency"]
      },
      successGate: intent === "claim-verification"
        ? gate("same architecture without reranking", "support-recall@k and contradiction-recall@k, each measured separately", "not-worse-than", "the no-reranker baseline for each polarity")
        : gate("same architecture without reranking", "ndcg@10-uplift", ">", 0)
    },
    {
      ...common("context-packer", true),
      component: "context-packer",
      metadata: {
        sourceDiversity: true,
        stableCitationAnchors: true,
        tokenBudget: blueprint.retrieval.contextBudget.policy,
        deduplication: true,
        orderingPolicy: "ranked evidence with source diversity and lost-in-the-middle checks"
      },
      successGate: gate("unpacked top-k evidence", "groundedness-and-citation-uplift", ">", 0)
    },
    {
      ...common("generator", true),
      component: "generator",
      metadata: {
        structuredOutput: selectedIds.includes("structured-tool-policy"),
        citationContract: true,
        abstentionContract: true,
        minimumContextLength: "must cover the frozen context-packer budget plus response budget",
        supportedIntents: intent ? [intent] : []
      },
      successGate: gate("current grounded generator", "task-success-with-groundedness", ">=", "accepted baseline")
    },
    {
      ...common("judge", true),
      component: "judge",
      metadata: {
        rubricTasks: judgeTasks(intent),
        determinism: "preferred",
        rawOutputRetention: true,
        humanValidationStatus: "required-before-release"
      },
      successGate: gate("human-labeled validation set", "judge-human-agreement", ">=", "documented acceptance threshold")
    },
    {
      ...common("operations", true),
      component: "operations",
      metadata: {
        observability: ["logs", "traces", "metrics", "quality slices", "security events"],
        failureHandling: ["fail closed for authorization", "bounded retries", "explicit degradation", "abstain when evidence is insufficient"],
        rollback: true,
        backups: true,
        reproducibility: true,
        updateBehavior: incremental ? "versioned incremental updates with atomic publication and rollback" : "versioned batch publication with rollback"
      },
      successGate: gate("documented operational contract", "failure-recovery-and-rollback-pass-rate", "=", 1)
    }
  ];

  return CapabilitySelectionSchema.parse({
    schemaVersion: "1.0",
    knowledgeRepresentationVersion: kb.version,
    intentInference: analysis.taskIntentInference,
    requirements,
    compatibilityPolicy: {
      schemaVersion: "1.0",
      rule: "Training objective and task compatibility are hard gates before language, hardware, popularity, benchmark performance, or convenience.",
      evaluationOrder: [
        "task intent and required capability evidence",
        "prohibitions and unsuitable families",
        "language, modality, deployment, privacy, licensing, and resource constraints",
        "version and reproducibility evidence",
        "task-specific performance and operational convenience"
      ],
      noSuitableArtifactIsValid: true
    },
    callerResolutionInstructions
  });
}

export function validateArtifactCompatibility(
  requirement: ComponentCapabilityRequirement,
  rawCandidate: ArtifactCandidate | "no-suitable-artifact-found"
): CompatibilityValidation {
  if (rawCandidate === "no-suitable-artifact-found") {
    return CompatibilityValidationSchema.parse({
      compatible: true,
      resolution: "no-suitable-artifact-found",
      reasons: ["The requirement explicitly permits no suitable artifact found instead of a generic fallback."],
      missingCapabilities: [],
      prohibitedMatches: [],
      evidenceGaps: []
    });
  }
  const candidate = ArtifactCandidateSchema.parse(rawCandidate);
  const reasons: string[] = [];
  const missingCapabilities = requirement.requiredCapabilities.filter((capability) => !candidate.capabilities.includes(capability));
  const prohibitedMatches = requirement.prohibitedCapabilities.filter((capability) => candidate.capabilities.includes(capability));
  const evidenceGaps: string[] = [];
  if (candidate.component !== requirement.component) reasons.push(`Candidate component ${candidate.component} does not match ${requirement.component}.`);
  for (const unsuitable of requirement.unsuitableFamilies) {
    const candidateFamily = normalized(candidate.family);
    const unsuitableFamily = normalized(unsuitable.family);
    if (candidateFamily === unsuitableFamily || candidateFamily.includes(unsuitableFamily) || unsuitableFamily.includes(candidateFamily)) {
      reasons.push(unsuitable.reason);
    }
  }
  if (requirement.taskIntent && !candidate.supportedIntents.includes(requirement.taskIntent)) {
    reasons.push(`Candidate does not document support for ${requirement.taskIntent}.`);
  }
  checkCoverage("language", requirement.constraints.languages, candidate.languages, reasons);
  checkCoverage("modality", requirement.constraints.modalities, candidate.modalities, reasons);
  if (requirement.constraints.deployment.length > 0 && !candidate.deployment.some((value) => requirement.constraints.deployment.includes(value))) {
    reasons.push(`Candidate deployment ${candidate.deployment.join(", ") || "unspecified"} does not satisfy ${requirement.constraints.deployment.join(", ")}.`);
  }
  if (requirement.constraints.devices.length > 0 && !candidate.devices.some((value) => requirement.constraints.devices.includes(value))) {
    reasons.push(`Candidate devices ${candidate.devices.join(", ") || "unspecified"} do not satisfy ${requirement.constraints.devices.join(", ")}.`);
  }
  if (!requirement.constraints.externalServicesAllowed && candidate.externalOnly) reasons.push("External-only services are prohibited by the workload.");
  if (!candidate.version || !candidate.revision) evidenceGaps.push("Exact version and immutable revision are required.");
  for (const capability of requirement.requiredCapabilities) {
    if (!candidate.evidence.some(({ primary, supports }) => primary && supports.includes(capability))) {
      evidenceGaps.push(`No primary-source evidence supports required capability ${capability}.`);
    }
  }
  const hardFailure = reasons.length > 0 || missingCapabilities.length > 0 || prohibitedMatches.length > 0;
  const compatible = !hardFailure && evidenceGaps.length === 0;
  return CompatibilityValidationSchema.parse({
    compatible,
    resolution: compatible ? "compatible" : hardFailure ? "incompatible" : "insufficient-evidence",
    reasons,
    missingCapabilities,
    prohibitedMatches,
    evidenceGaps
  });
}

export function renderCapabilitySelection(selection: CapabilitySelection): string[] {
  const intent = selection.intentInference.primaryIntent ?? "unresolved";
  const first = selection.requirements[0];
  const lines = [
    "## Component capability requirements",
    "",
    `Capability schema **${selection.schemaVersion}**; knowledge representation **${selection.knowledgeRepresentationVersion}**.`,
    `Task intent: **${intent}** (${selection.intentInference.status}, ${selection.intentInference.confidence} confidence).`,
    `Inference evidence inherited by every requirement: ${selection.intentInference.evidence.join(" | ")}.`,
    first
      ? `Shared constraints: languages=${list(first.constraints.languages)}; modalities=${list(first.constraints.modalities)}; deployment=${list(first.constraints.deployment)}; devices=${list(first.constraints.devices)}; offlineRequired=${first.constraints.offlineRequired}; externalServicesAllowed=${first.constraints.externalServicesAllowed}; privacy=${list(first.constraints.privacy)}; licensing=${list(first.constraints.licensing)}.`
      : "Shared constraints: none.",
    first
      ? `Artifact resolution on every requirement: responsibility=${first.artifactResolution.responsibility}; exactArtifactRequired=${first.artifactResolution.exactArtifactRequired}; genericFallbackAllowed=${first.artifactResolution.genericFallbackAllowed}; noSuitableArtifactIsValid=${first.artifactResolution.noSuitableArtifactIsValid}; primarySourceEvidenceRequired=${first.artifactResolution.primarySourceEvidenceRequired}; versionAndRevisionRequired=${first.artifactResolution.versionAndRevisionRequired}.`
      : "Artifact resolution: none."
  ];
  if (selection.intentInference.clarification) lines.push(`Clarification: **${selection.intentInference.clarification.question}**`);
  for (const requirement of selection.requirements) {
    lines.push(
      "",
      `### ${requirement.component} — ${requirement.required ? "required" : "not required"}; ${requirement.requirementId}; resolution=${requirement.resolutionStatus}; intent=${requirement.taskIntent ?? "unresolved"}; confidence=${requirement.inferenceConfidence}`,
      `Capabilities — required: ${requirement.requiredCapabilities.join(",") || "none"}; preferred: ${requirement.preferredCapabilities.join(",") || "none"}; prohibited: ${requirement.prohibitedCapabilities.join(",") || "none"}.`,
      `Unsuitable: ${requirement.unsuitableFamilies.map(({ family, reason }) => `${family} — ${reason}`).join(" | ") || "none"}; sources: ${list(requirement.selectedArchitectureComponentIds)}.`,
      `Metadata: ${Object.entries(requirement.metadata).map(([key, value]) => `${key}=${Array.isArray(value) ? list(value) : String(value)}`).join("; ")}.`,
      requirement.successGate
        ? `Gate: baseline=${requirement.successGate.baseline}; metric=${requirement.successGate.metric}; ${requirement.successGate.operator} ${requirement.successGate.value}.`
        : "Success gate: none."
    );
  }
  lines.push("", "Caller resolution sequence:", ...selection.callerResolutionInstructions.map((instruction) => `- ${instruction}`));
  return lines;
}

function capabilityConstraints(specification: WorkloadSpecification) {
  const languages = knownValue(specification.corpus?.languages) ?? [];
  const modalities = normalizedModalities(knownValue(specification.corpus?.modalities) ?? []);
  const localOnly = knownValue(specification.reliability?.localOnly) === true;
  const offlineRequired = knownValue(specification.reliability?.offlineRequired) === true;
  const deploymentPreference = knownValue(specification.operational?.deploymentPreference) ?? [];
  const deployment = localOnly
    ? ["local"]
    : deploymentPreference.filter((target) => target !== "hybrid");
  const infrastructure = (knownValue(specification.operational?.existingInfrastructure) ?? []).map(normalized);
  const devices = ["cpu", "gpu"].filter((device) => infrastructure.some((entry) => entry.includes(device)));
  const pii = knownValue(specification.security?.piiClassification);
  return {
    languages,
    modalities,
    deployment,
    devices,
    offlineRequired,
    externalServicesAllowed: !localOnly && !offlineRequired && pii !== "confirmed",
    privacy: [
      ...(localOnly || offlineRequired ? ["no-external-processing"] : []),
      ...(pii === "confirmed" ? ["pii-safe-processing"] : [])
    ],
    licensing: ["record license identifier and commercial-use constraints"]
  };
}

function profileCapabilities(
  profile: TaskIntentProfile | undefined,
  field: "requiredCapabilities" | "preferredCapabilities",
  component: CapabilityComponent
): string[] {
  return profile?.[field][component] ?? [];
}

function relevantArchitectureIds(component: CapabilityComponent, selected: string[]): string[] {
  const matches: Partial<Record<CapabilityComponent, string[]>> = {
    "document-processor": ["parent-child-rag", "multimodal-rag", "visual-document-rag", "contextual-retrieval-rag"],
    ocr: ["multimodal-rag"],
    "record-store": ["operations-baseline", "freshness-aware-rag", "permissioned-rag", "agent-memory-rag"],
    "query-processor": ["conversational-rag", "multi-hop-rag", "rag-fusion", "agentic-search-rag", "agent-memory-rag", "deep-research-rag", "agentic-rag"],
    embedding: ["hybrid-rag", "multimodal-rag", "colbert-rag", "visual-document-rag"],
    chunker: ["parent-child-rag", "contextual-retrieval-rag", "long-context-rag", "raptor"],
    "sparse-retriever": ["hybrid-rag"],
    "dense-retriever": ["hybrid-rag", "multimodal-rag", "federated-rag"],
    "vector-search-store": ["hybrid-rag", "multimodal-rag", "visual-document-rag"],
    fusion: ["hybrid-rag", "federated-rag", "rag-fusion"],
    reranker: ["reranking-enhancement"],
    "context-packer": ["parent-child-rag", "long-context-rag", "full-context-rag"],
    generator: ["citation-policy", "abstention-policy", "structured-tool-policy"],
    judge: ["operations-baseline", "self-rag", "corrective-rag", "speculative-rag"],
    operations: ["operations-baseline"]
  };
  const relevant = selected.filter((id) => matches[component]?.includes(id));
  return relevant.length > 0 ? relevant : selected.filter((id) => id === "operations-baseline");
}

function rerankerObjective(intent: TaskIntent | null): string {
  if (intent === "counterargument-retrieval") return "topic-aligned opposing-stance relevance";
  if (intent === "claim-verification") return "claim-evidence entailment and contradiction relevance";
  if (intent === "fact-lookup") return "question-passage answer relevance";
  if (intent === "exact-identifier-lookup") return "exact-token relevance with no identifier loss";
  return intent ? `${intent} task relevance` : "unresolved—do not select a generic relevance objective";
}

function unsuitableIntents(intent: TaskIntent | null): TaskIntent[] {
  if (intent === "counterargument-retrieval" || intent === "claim-verification") return ["fact-lookup"];
  return [];
}

function judgeTasks(intent: TaskIntent | null): string[] {
  if (intent === "counterargument-retrieval") return ["topic alignment", "opposing stance", "graded retrieval quality"];
  if (intent === "claim-verification") return ["entailment", "contradiction", "insufficient evidence", "citation correctness"];
  if (intent === "exact-identifier-lookup") return ["exact identifier match", "token preservation", "retrieval recall"];
  return [intent ?? "unresolved task intent", "retrieval quality", "groundedness", "citation correctness"];
}

function normalizedModalities(modalities: string[]): string[] {
  return modalities.length > 0 ? unique(modalities) : ["text"];
}

function inferDomains(formats: string[]): string[] {
  return unique(formats.flatMap((format) => {
    if (format === "legal_contract") return ["legal"];
    if (format === "academic_paper") return ["academic"];
    if (format === "financial_report") return ["financial"];
    if (["code", "jupyter_notebook"].includes(format)) return ["software"];
    return [];
  }));
}

function needsLayout(formats: string[], modalities: string[]): boolean {
  return modalities.some((modality) => ["table", "image", "multimodal"].includes(modality)) ||
    formats.some((format) => ["pdf", "scanned_pdf", "slide_deck", "financial_report"].includes(format));
}

function gate(baseline: string, metric: string, operator: ">" | ">=" | "<" | "<=" | "=" | "not-worse-than", value: number | string) {
  return { baseline, metric, operator, value };
}

function checkCoverage(kind: string, required: string[], supplied: string[], reasons: string[]): void {
  const missing = required.filter((value) => !supplied.includes(value));
  if (missing.length > 0) reasons.push(`Candidate lacks required ${kind} coverage: ${missing.join(", ")}.`);
}

function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

function unique(values: string[]): string[] { return [...new Set(values)]; }
function normalized(value: string): string { return value.trim().toLowerCase(); }
function list(values: readonly unknown[]): string { return values.length > 0 ? values.join(", ") : "none"; }
