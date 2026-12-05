import {
  WorkloadSpecificationSchema,
  type WorkloadField,
  type WorkloadSpecification,
  type WorkloadSpecificationInput
} from "../../schemas/workload.js";
import type { KnowledgeBase, VocabularyName } from "../../schemas/knowledge.js";
import { loadKnowledgeBase } from "./knowledge.js";
import {
  normalizeVocabularyValues,
  type VocabularyDiagnostic
} from "./vocabulary.js";
import type { TaskIntentInference } from "../../schemas/capabilities.js";
import { inferTaskIntent } from "./task-intent.js";
import { type FeasibilityWarning, findFeasibilityWarnings } from "./feasibility.js";

export type DecisionImpact = "critical" | "high" | "medium" | "low";

export type SpecificationUnknown = {
  path: string;
  source: "missing" | "declared" | "unrecognized";
  impact: DecisionImpact;
  blocking: boolean;
  reason?: string;
  originalValue?: string;
  suggestion?: string;
};

export type SpecificationAssumption = {
  id: string;
  summary: string;
  fields: string[];
};

export type SpecificationContradiction = {
  code: string;
  message: string;
  fields: string[];
};

export type ClarificationQuestion = {
  id: string;
  question: string;
  reason: string;
  fields: string[];
  impact: DecisionImpact;
  priority: number;
  blocking: boolean;
};

export type SpecificationAnalysis = {
  normalized: WorkloadSpecification;
  taskIntentInference: TaskIntentInference;
  assumptions: SpecificationAssumption[];
  unknownValues: SpecificationUnknown[];
  contradictions: SpecificationContradiction[];
  // Targets that are consistent but hard or impossible to meet or demonstrate. Never blocking.
  feasibilityWarnings: FeasibilityWarning[];
  clarificationQuestions: ClarificationQuestion[];
  normalizationDiagnostics: VocabularyDiagnostic[];
  canSelectArchitecture: boolean;
};

type AnyWorkloadField = WorkloadField<unknown>;
type KnownAnyWorkloadField = {
  strength: "required" | "preferred" | "context";
  value: unknown;
};

type FieldDefinition = {
  path: string;
  impact: DecisionImpact;
};

type QuestionDefinition = Omit<ClarificationQuestion, "fields"> & {
  fields: string[];
};

type VocabularyFieldDefinition = {
  path: string;
  vocabulary: VocabularyName;
};

const vocabularyFieldDefinitions: VocabularyFieldDefinition[] = [
  { path: "constraints", vocabulary: "constraints" },
  { path: "corpus.formats", vocabulary: "fileTypes" },
  { path: "corpus.modalities", vocabulary: "modalities" },
  { path: "corpus.contentTraits", vocabulary: "contentTraits" },
  { path: "corpus.queryTypes", vocabulary: "queryTypes" },
  { path: "operational.deploymentPreference", vocabulary: "deploymentTargets" }
];

const fieldDefinitions: FieldDefinition[] = [
  { path: "constraints", impact: "high" },
  { path: "corpus.documentCount", impact: "critical" },
  { path: "corpus.estimatedChunkCount", impact: "critical" },
  { path: "corpus.totalPageCount", impact: "critical" },
  { path: "corpus.minimumPagesPerDocument", impact: "medium" },
  { path: "corpus.averagePagesPerDocument", impact: "high" },
  { path: "corpus.p95PagesPerDocument", impact: "high" },
  { path: "corpus.maximumPagesPerDocument", impact: "high" },
  { path: "corpus.totalTokens", impact: "critical" },
  { path: "corpus.averageDocumentTokens", impact: "medium" },
  { path: "corpus.maximumDocumentTokens", impact: "high" },
  { path: "corpus.formats", impact: "high" },
  { path: "corpus.modalities", impact: "high" },
  { path: "corpus.languages", impact: "medium" },
  { path: "corpus.contentTraits", impact: "high" },
  { path: "corpus.contentMix", impact: "high" },
  { path: "corpus.queryTypes", impact: "high" },
  { path: "traffic.averageQps", impact: "medium" },
  { path: "traffic.peakQps", impact: "high" },
  { path: "traffic.peakConcurrency", impact: "high" },
  { path: "traffic.dailyQueryCount", impact: "medium" },
  { path: "latency.p50Ms", impact: "low" },
  { path: "latency.p95Ms", impact: "high" },
  { path: "latency.p99Ms", impact: "medium" },
  { path: "latency.timeoutMs", impact: "high" },
  { path: "latency.streamingFirstTokenMs", impact: "medium" },
  { path: "ingestion.createsPerHour", impact: "medium" },
  { path: "ingestion.updatesPerHour", impact: "high" },
  { path: "ingestion.deletionsPerHour", impact: "high" },
  { path: "ingestion.freshnessSlaMs", impact: "high" },
  { path: "ingestion.deletionSlaMs", impact: "high" },
  { path: "security.tenancyModel", impact: "high" },
  { path: "security.tenantCount", impact: "medium" },
  { path: "security.aclStrategy", impact: "critical" },
  { path: "security.dataResidency", impact: "high" },
  { path: "security.piiClassification", impact: "high" },
  { path: "security.retentionDays", impact: "medium" },
  { path: "security.auditRequired", impact: "high" },
  { path: "reliability.availabilityTargetPercent", impact: "medium" },
  { path: "reliability.rpoMs", impact: "medium" },
  { path: "reliability.rtoMs", impact: "medium" },
  { path: "reliability.localOnly", impact: "high" },
  { path: "reliability.offlineRequired", impact: "high" },
  { path: "quality.retrieval", impact: "medium" },
  { path: "quality.groundedness", impact: "medium" },
  { path: "quality.citationCoverage", impact: "medium" },
  { path: "quality.abstentionAccuracy", impact: "medium" },
  { path: "quality.permissionLeakageRate", impact: "high" },
  { path: "operational.existingInfrastructure", impact: "low" },
  { path: "operational.deploymentPreference", impact: "high" },
  { path: "operational.teamCapabilities", impact: "medium" },
  { path: "operational.costSensitivity", impact: "medium" },
  { path: "operational.businessCritical", impact: "medium" }
];

const questionDefinitions: QuestionDefinition[] = [
  {
    id: "corpus-scale",
    question: "What is the corpus scale in documents, pages, estimated chunks, or total tokens?",
    reason: "At least one scale signal is required to exclude architectures with known capacity limits.",
    fields: ["corpus.documentCount", "corpus.totalPageCount", "corpus.estimatedChunkCount", "corpus.totalTokens"],
    impact: "critical",
    priority: 100,
    blocking: true
  },
  {
    id: "authorization-model",
    question: "How must retrieval enforce document access: no ACLs, metadata filters, document filters, an external policy engine, or database row-level security?",
    reason: "Authorization behavior is a mandatory control and cannot be safely inferred.",
    fields: ["security.aclStrategy"],
    impact: "critical",
    priority: 95,
    blocking: true
  },
  {
    id: "locality-and-deployment",
    question: "Must the system run locally or offline, and which deployment targets are acceptable?",
    reason: "Locality and deployment requirements can exclude hosted or managed components.",
    fields: [
      "reliability.localOnly",
      "reliability.offlineRequired",
      "operational.deploymentPreference"
    ],
    impact: "high",
    priority: 90,
    blocking: false
  },
  {
    id: "content-shape",
    question: "Which formats and modalities are present, and what is the structured versus unstructured mix?",
    reason: "Content shape determines parsing, indexing, chunking, and multimodal requirements.",
    fields: ["corpus.formats", "corpus.modalities", "corpus.contentTraits", "corpus.contentMix"],
    impact: "high",
    priority: 85,
    blocking: false
  },
  {
    id: "query-shape",
    question: "Which query types and languages must the system support?",
    reason: "Query shape and language coverage materially affect retrieval and embedding choices.",
    fields: ["corpus.queryTypes", "corpus.languages"],
    impact: "high",
    priority: 80,
    blocking: false
  },
  {
    id: "freshness-and-deletion",
    question: "What are the create, update, and deletion rates and their freshness or deletion SLAs?",
    reason: "Change rates and SLAs determine ingestion topology and index update controls.",
    fields: [
      "ingestion.createsPerHour",
      "ingestion.updatesPerHour",
      "ingestion.deletionsPerHour",
      "ingestion.freshnessSlaMs",
      "ingestion.deletionSlaMs"
    ],
    impact: "high",
    priority: 75,
    blocking: false
  },
  {
    id: "security-and-governance",
    question: "What tenancy, residency, PII, retention, and audit requirements apply?",
    reason: "Governance requirements introduce controls that cannot be displaced by retrieval scoring.",
    fields: [
      "security.tenancyModel",
      "security.tenantCount",
      "security.dataResidency",
      "security.piiClassification",
      "security.retentionDays",
      "security.auditRequired"
    ],
    impact: "high",
    priority: 70,
    blocking: false
  },
  {
    id: "traffic",
    question: "What average and peak traffic, concurrency, or daily query volume should the design support?",
    reason: "Traffic determines serving capacity, caching, and operational topology.",
    fields: ["traffic.averageQps", "traffic.peakQps", "traffic.peakConcurrency", "traffic.dailyQueryCount"],
    impact: "high",
    priority: 65,
    blocking: false
  },
  {
    id: "latency",
    question: "What p95, p99, timeout, or streaming first-token latency budgets apply?",
    reason: "Latency budgets determine whether expensive retrieval and generation stages are viable.",
    fields: ["latency.p95Ms", "latency.p99Ms", "latency.timeoutMs", "latency.streamingFirstTokenMs"],
    impact: "high",
    priority: 60,
    blocking: false
  },
  {
    id: "quality-targets",
    question: "Which retrieval, groundedness, citation, abstention, and permission-leakage targets are release gates?",
    reason: "Explicit targets are needed to connect design choices to validation experiments.",
    fields: [
      "quality.retrieval",
      "quality.groundedness",
      "quality.citationCoverage",
      "quality.abstentionAccuracy",
      "quality.permissionLeakageRate"
    ],
    impact: "medium",
    priority: 50,
    blocking: false
  },
  {
    id: "reliability",
    question: "What availability, recovery point, and recovery time targets apply?",
    reason: "Reliability targets affect replication, backup, and recovery design.",
    fields: ["reliability.availabilityTargetPercent", "reliability.rpoMs", "reliability.rtoMs"],
    impact: "medium",
    priority: 45,
    blocking: false
  },
  {
    id: "operational-context",
    question: "Which existing infrastructure, team capabilities, and cost sensitivity should influence the design?",
    reason: "Operational fit affects implementation burden and migration risk among valid candidates.",
    fields: [
      "operational.existingInfrastructure",
      "operational.teamCapabilities",
      "operational.costSensitivity",
      "operational.businessCritical",
      "constraints"
    ],
    impact: "medium",
    priority: 40,
    blocking: false
  }
];

export function normalizeWorkloadSpecification(
  input: WorkloadSpecificationInput,
  kb: KnowledgeBase = loadKnowledgeBase()
): WorkloadSpecification {
  return normalizeWithDiagnostics(input, kb).normalized;
}

export function analyzeWorkloadSpecification(
  input: WorkloadSpecificationInput,
  kb: KnowledgeBase = loadKnowledgeBase()
): SpecificationAnalysis {
  const { normalized, diagnostics: normalizationDiagnostics } = normalizeWithDiagnostics(input, kb);
  const taskIntentInference = inferTaskIntent(normalized, kb);
  const clarificationQuestions = buildClarificationQuestions(normalized);
  if (taskIntentInference.status === "clarification-required" && taskIntentInference.clarification) {
    clarificationQuestions.push({
      id: "task-intent",
      question: taskIntentInference.clarification.question,
      reason: taskIntentInference.clarification.reason,
      fields: ["task.description", "task.examples"],
      impact: "high",
      priority: 92,
      blocking: true
    });
    clarificationQuestions.sort((left, right) => right.priority - left.priority || left.id.localeCompare(right.id));
  }
  const aclStrategy = getKnownValue<string>(normalized, "security.aclStrategy");
  const auditRequired = getKnownValue<boolean>(normalized, "security.auditRequired");
  const piiClassification = getKnownValue<string>(normalized, "security.piiClassification");
  const declaredConstraints = getKnownValue<string[]>(normalized, "constraints") ?? [];
  const complianceSignals = auditRequired === true ||
    piiClassification !== undefined ||
    declaredConstraints.some((value) => ["audit", "pii", "security", "residency"].includes(value));
  if (aclStrategy === "metadata-filter" && complianceSignals) {
    clarificationQuestions.push({
      id: "acl-complexity",
      question: "Do access rules ever depend on specific matters, clients, patients, or deals, on named individuals, on time windows, or on information barriers, rather than on stable group membership?",
      reason: "Policy-dependent access rules cannot be expressed as a stable metadata field; a yes escalates the enforcement strategy to a document filter or an external policy engine rather than adding an index field.",
      fields: ["security.aclStrategy"],
      impact: "critical",
      priority: 94,
      blocking: false
    });
    clarificationQuestions.sort((left, right) => right.priority - left.priority || left.id.localeCompare(right.id));
  }
  const blockingFields = new Set(
    clarificationQuestions.filter((question) => question.blocking).flatMap((question) => question.fields)
  );
  const contradictions = findContradictions(normalized);

  return {
    normalized,
    taskIntentInference,
    assumptions: [],
    unknownValues: [
      ...fieldDefinitions
      .map((definition): SpecificationUnknown | undefined => {
        const field = getField(normalized, definition.path);
        if (!field) {
          return {
            path: definition.path,
            source: "missing",
            impact: definition.impact,
            blocking: blockingFields.has(definition.path)
          };
        }
        if (field.strength === "unknown") {
          return {
            path: definition.path,
            source: "declared",
            impact: definition.impact,
            blocking: blockingFields.has(definition.path),
            ...(field.reason ? { reason: field.reason } : {})
          };
        }
        return undefined;
      })
      .filter((unknown): unknown is SpecificationUnknown => unknown !== undefined),
      ...normalizationDiagnostics
        .filter((diagnostic) => diagnostic.status === "unknown")
        .map((diagnostic): SpecificationUnknown => {
          const path = vocabularyFieldDefinitions.find(
            (definition) => definition.vocabulary === diagnostic.vocabulary
          )?.path ?? diagnostic.vocabulary;
          const impact = fieldDefinitions.find((definition) => definition.path === path)?.impact ?? "medium";
          return {
            path,
            source: "unrecognized",
            impact,
            blocking: blockingFields.has(path),
            originalValue: diagnostic.originalValue,
            ...(diagnostic.suggestion ? { suggestion: diagnostic.suggestion } : {}),
            reason: `Unknown ${diagnostic.vocabulary} value "${diagnostic.originalValue}" was excluded from normalized decision inputs.`
          };
        })
    ],
    contradictions,
    feasibilityWarnings: findFeasibilityWarnings(normalized),
    clarificationQuestions,
    normalizationDiagnostics,
    canSelectArchitecture:
      contradictions.length === 0 && clarificationQuestions.every((question) => !question.blocking)
  };
}

function normalizeWithDiagnostics(
  input: WorkloadSpecificationInput,
  kb: KnowledgeBase
): { normalized: WorkloadSpecification; diagnostics: VocabularyDiagnostic[] } {
  const normalized = WorkloadSpecificationSchema.parse(input);
  const diagnostics: VocabularyDiagnostic[] = [];

  for (const definition of vocabularyFieldDefinitions) {
    const field = getField(normalized, definition.path);
    if (!field || field.strength === "unknown" || !Array.isArray(field.value)) continue;
    const result = normalizeVocabularyValues(kb, definition.vocabulary, field.value as string[]);
    setField(normalized, definition.path, { strength: field.strength, value: result.values });
    diagnostics.push(...result.diagnostics);
  }

  return { normalized, diagnostics };
}

function buildClarificationQuestions(specification: WorkloadSpecification): ClarificationQuestion[] {
  return questionDefinitions
    .filter((definition) => definition.fields.every((path) => !hasUsableKnownField(specification, path)))
    .map((definition) => ({ ...definition }))
    .sort((left, right) => right.priority - left.priority || left.id.localeCompare(right.id));
}

function findContradictions(specification: WorkloadSpecification): SpecificationContradiction[] {
  const contradictions: SpecificationContradiction[] = [];
  const requiredLocalOnly = getRequiredValue<boolean>(specification, "reliability.localOnly");
  const requiredOffline = getRequiredValue<boolean>(specification, "reliability.offlineRequired");
  const requiredDeployments = getRequiredValue<string[]>(specification, "operational.deploymentPreference");

  if (
    requiredLocalOnly === true &&
    requiredDeployments?.length &&
    requiredDeployments.every((target) => target === "managed")
  ) {
    contradictions.push({
      code: "LOCAL_ONLY_MANAGED_DEPLOYMENT",
      message: "A local-only workload cannot require a managed-only deployment.",
      fields: ["reliability.localOnly", "operational.deploymentPreference"]
    });
  }

  if (
    requiredOffline === true &&
    requiredDeployments?.length &&
    requiredDeployments.every((target) => target === "managed")
  ) {
    contradictions.push({
      code: "OFFLINE_MANAGED_DEPLOYMENT",
      message: "An offline workload cannot require a managed-only deployment.",
      fields: ["reliability.offlineRequired", "operational.deploymentPreference"]
    });
  }

  const requiredTenancy = getRequiredValue<string>(specification, "security.tenancyModel");
  const requiredTenantCount = getRequiredValue<number>(specification, "security.tenantCount");
  if (requiredTenancy === "single-tenant" && requiredTenantCount !== undefined && requiredTenantCount > 1) {
    contradictions.push({
      code: "SINGLE_TENANT_COUNT_MISMATCH",
      message: "A single-tenant requirement cannot declare more than one tenant.",
      fields: ["security.tenancyModel", "security.tenantCount"]
    });
  }

  const contentMix = getKnownValue<{ structuredPercent: number; unstructuredPercent: number }>(
    specification,
    "corpus.contentMix"
  );
  if (contentMix && contentMix.structuredPercent + contentMix.unstructuredPercent !== 100) {
    contradictions.push({
      code: "CONTENT_MIX_TOTAL",
      message: "Structured and unstructured content percentages must total 100.",
      fields: ["corpus.contentMix"]
    });
  }

  const averageDocumentTokens = getKnownValue<number>(specification, "corpus.averageDocumentTokens");
  const maximumDocumentTokens = getKnownValue<number>(specification, "corpus.maximumDocumentTokens");
  if (
    averageDocumentTokens !== undefined &&
    maximumDocumentTokens !== undefined &&
    maximumDocumentTokens < averageDocumentTokens
  ) {
    contradictions.push({
      code: "MAX_DOCUMENT_BELOW_AVERAGE",
      message: "Maximum document tokens cannot be lower than average document tokens.",
      fields: ["corpus.averageDocumentTokens", "corpus.maximumDocumentTokens"]
    });
  }

  const pageDistribution = [
    { path: "corpus.minimumPagesPerDocument", label: "minimum" },
    { path: "corpus.averagePagesPerDocument", label: "average" },
    { path: "corpus.p95PagesPerDocument", label: "p95" },
    { path: "corpus.maximumPagesPerDocument", label: "maximum" }
  ]
    .map(({ path, label }) => ({ path, label, value: getKnownValue<number>(specification, path) }))
    .filter((item): item is { path: string; label: string; value: number } => item.value !== undefined);
  for (let index = 1; index < pageDistribution.length; index += 1) {
    const previous = pageDistribution[index - 1];
    const current = pageDistribution[index];
    if (current.value < previous.value) {
      contradictions.push({
        code: "PAGE_DISTRIBUTION_ORDER",
        message: `${current.label} pages per document cannot be lower than ${previous.label} pages per document.`,
        fields: [previous.path, current.path]
      });
    }
  }
  const documentCount = getKnownValue<number>(specification, "corpus.documentCount");
  const totalPageCount = getKnownValue<number>(specification, "corpus.totalPageCount");
  const minimumPages = getKnownValue<number>(specification, "corpus.minimumPagesPerDocument");
  const maximumPages = getKnownValue<number>(specification, "corpus.maximumPagesPerDocument");
  if (documentCount !== undefined && totalPageCount !== undefined && minimumPages !== undefined && totalPageCount < documentCount * minimumPages) {
    contradictions.push({
      code: "TOTAL_PAGES_BELOW_MINIMUM_RANGE",
      message: "Total page count cannot be below document count multiplied by minimum pages per document.",
      fields: ["corpus.documentCount", "corpus.totalPageCount", "corpus.minimumPagesPerDocument"]
    });
  }
  if (documentCount !== undefined && totalPageCount !== undefined && maximumPages !== undefined && totalPageCount > documentCount * maximumPages) {
    contradictions.push({
      code: "TOTAL_PAGES_ABOVE_MAXIMUM_RANGE",
      message: "Total page count cannot exceed document count multiplied by maximum pages per document.",
      fields: ["corpus.documentCount", "corpus.totalPageCount", "corpus.maximumPagesPerDocument"]
    });
  }

  const averageQps = getKnownValue<number>(specification, "traffic.averageQps");
  const peakQps = getKnownValue<number>(specification, "traffic.peakQps");
  if (averageQps !== undefined && peakQps !== undefined && peakQps < averageQps) {
    contradictions.push({
      code: "PEAK_QPS_BELOW_AVERAGE",
      message: "Peak QPS cannot be lower than average QPS.",
      fields: ["traffic.averageQps", "traffic.peakQps"]
    });
  }

  // A day's queries spread evenly give the lowest possible peak; a stated peak below that is impossible.
  const dailyQueryCount = getKnownValue<number>(specification, "traffic.dailyQueryCount");
  if (dailyQueryCount !== undefined && peakQps !== undefined && dailyQueryCount / 86400 > peakQps) {
    contradictions.push({
      code: "DAILY_QUERIES_EXCEED_PEAK",
      message: `${dailyQueryCount} queries a day average ${Math.round(dailyQueryCount / 86400 * 100) / 100} a second, which is above the stated peak of ${peakQps} QPS; the peak cannot be lower than the daily average.`,
      fields: ["traffic.dailyQueryCount", "traffic.peakQps"]
    });
  }

  const latencyValues = [
    { path: "latency.p50Ms", percentile: 50 },
    { path: "latency.p95Ms", percentile: 95 },
    { path: "latency.p99Ms", percentile: 99 }
  ]
    .map(({ path, percentile }) => ({ path, percentile, value: getKnownValue<number>(specification, path) }))
    .filter((item): item is { path: string; percentile: number; value: number } => item.value !== undefined);

  for (let index = 1; index < latencyValues.length; index += 1) {
    const previous = latencyValues[index - 1];
    const current = latencyValues[index];
    if (current.value < previous.value) {
      contradictions.push({
        code: "LATENCY_PERCENTILE_ORDER",
        message: `p${current.percentile} latency cannot be lower than p${previous.percentile} latency.`,
        fields: [previous.path, current.path]
      });
    }
  }

  const timeoutMs = getKnownValue<number>(specification, "latency.timeoutMs");
  const highestLatency = latencyValues.at(-1);
  if (timeoutMs !== undefined && highestLatency && timeoutMs < highestLatency.value) {
    contradictions.push({
      code: "TIMEOUT_BELOW_LATENCY_BUDGET",
      message: `Timeout cannot be lower than the supplied p${highestLatency.percentile} latency budget.`,
      fields: [highestLatency.path, "latency.timeoutMs"]
    });
  }

  return contradictions;
}

function getField(specification: WorkloadSpecification, path: string): AnyWorkloadField | undefined {
  let current: unknown = specification;
  for (const segment of path.split(".")) {
    if (typeof current !== "object" || current === null || !(segment in current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  if (typeof current !== "object" || current === null || !("strength" in current)) return undefined;
  return current as AnyWorkloadField;
}

function setField(specification: WorkloadSpecification, path: string, field: AnyWorkloadField): void {
  const segments = path.split(".");
  const leaf = segments.pop();
  let current: Record<string, unknown> = specification as Record<string, unknown>;
  for (const segment of segments) {
    const next = current[segment];
    if (typeof next !== "object" || next === null) return;
    current = next as Record<string, unknown>;
  }
  if (leaf) current[leaf] = field;
}

function getKnownField(specification: WorkloadSpecification, path: string): KnownAnyWorkloadField | undefined {
  const field = getField(specification, path);
  return field && field.strength !== "unknown" ? field as KnownAnyWorkloadField : undefined;
}

function hasUsableKnownField(specification: WorkloadSpecification, path: string): boolean {
  const field = getKnownField(specification, path);
  if (!field) return false;
  return !Array.isArray(field.value) || field.value.length > 0;
}

function getKnownValue<T>(specification: WorkloadSpecification, path: string): T | undefined {
  const field = getKnownField(specification, path);
  return field ? field.value as T : undefined;
}

function getRequiredValue<T>(specification: WorkloadSpecification, path: string): T | undefined {
  const field = getKnownField(specification, path);
  return field?.strength === "required" ? field.value as T : undefined;
}
