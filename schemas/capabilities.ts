import { z } from "zod";

export const TaskIntentSchema = z.enum([
  "fact-lookup",
  "semantic-similarity",
  "counterargument-retrieval",
  "claim-verification",
  "exact-identifier-lookup",
  "multi-hop-relationship",
  "conversational-followup",
  "cross-document-synthesis"
]);

export const InferenceConfidenceSchema = z.enum(["low", "medium", "high"]);

export const TaskIntentInferenceSchema = z.object({
  schemaVersion: z.literal("1.0"),
  status: z.enum(["inferred", "clarification-required", "unresolved"]),
  primaryIntent: TaskIntentSchema.optional(),
  candidateIntents: z.array(TaskIntentSchema),
  confidence: InferenceConfidenceSchema,
  evidence: z.array(z.string().min(1)),
  clarification: z.object({
    question: z.string().min(1),
    reason: z.string().min(1),
    plainLanguageOptions: z.array(z.string().min(1)).min(2)
  }).strict().optional()
}).strict().superRefine((inference, context) => {
  if (inference.status === "inferred" && !inference.primaryIntent) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["primaryIntent"], message: "Inferred intent requires a primary intent" });
  }
  if (inference.status === "clarification-required" && !inference.clarification) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["clarification"], message: "Clarification-required intent needs a question" });
  }
});

export const CapabilityComponentSchema = z.enum([
  "document-processor",
  "ocr",
  "record-store",
  "query-processor",
  "embedding",
  "chunker",
  "sparse-retriever",
  "dense-retriever",
  "vector-search-store",
  "fusion",
  "reranker",
  "context-packer",
  "generator",
  "judge",
  "operations"
]);

export const CapabilityConstraintsSchema = z.object({
  languages: z.array(z.string().min(1)),
  modalities: z.array(z.string().min(1)),
  deployment: z.array(z.string().min(1)),
  devices: z.array(z.string().min(1)),
  offlineRequired: z.boolean(),
  externalServicesAllowed: z.boolean(),
  privacy: z.array(z.string().min(1)),
  licensing: z.array(z.string().min(1))
}).strict();

export const ArtifactResolutionSchema = z.object({
  responsibility: z.literal("calling-llm"),
  exactArtifactRequired: z.boolean(),
  genericFallbackAllowed: z.boolean(),
  noSuitableArtifactIsValid: z.boolean(),
  primarySourceEvidenceRequired: z.boolean(),
  versionAndRevisionRequired: z.boolean()
}).strict();

export const CapabilitySuccessGateSchema = z.object({
  baseline: z.string().min(1),
  metric: z.string().min(1),
  operator: z.enum([">", ">=", "<", "<=", "=", "not-worse-than"]),
  value: z.union([z.number().finite(), z.string().min(1)])
}).strict();

export const UnsuitableFamilySchema = z.object({
  family: z.string().min(1),
  reason: z.string().min(1)
}).strict();

const RequirementBaseSchema = z.object({
  requirementId: z.string().min(1),
  required: z.boolean(),
  resolutionStatus: z.enum(["requirements-defined", "unresolved-intent", "no-suitable-artifact-found"]),
  taskIntent: TaskIntentSchema.nullable(),
  inferenceConfidence: InferenceConfidenceSchema,
  inferenceEvidence: z.array(z.string().min(1)),
  requiredCapabilities: z.array(z.string().min(1)),
  preferredCapabilities: z.array(z.string().min(1)),
  prohibitedCapabilities: z.array(z.string().min(1)),
  unsuitableFamilies: z.array(UnsuitableFamilySchema),
  constraints: CapabilityConstraintsSchema,
  selectedArchitectureComponentIds: z.array(z.string().min(1)),
  artifactResolution: ArtifactResolutionSchema,
  successGate: CapabilitySuccessGateSchema.optional()
});

const DocumentProcessorRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("document-processor"),
  metadata: z.object({
    formats: z.array(z.string().min(1)),
    preserveSemanticBoundaries: z.boolean(),
    layoutHandling: z.enum(["required", "preferred", "not-required"]),
    tableHandling: z.enum(["required", "preferred", "not-required"]),
    stableIdentifiers: z.boolean()
  }).strict()
}).strict();

const OcrRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("ocr"),
  metadata: z.object({
    triggerFormats: z.array(z.string().min(1)),
    preserveCoordinates: z.boolean(),
    preserveReadingOrder: z.boolean(),
    confidenceOutputRequired: z.boolean()
  }).strict()
}).strict();

const RecordStoreRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("record-store"),
  metadata: z.object({
    stableIdentifiers: z.boolean(),
    versionLineage: z.boolean(),
    rawOutputRetention: z.boolean(),
    deletionPropagation: z.boolean(),
    tenantIsolation: z.boolean()
  }).strict()
}).strict();

const QueryProcessorRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("query-processor"),
  metadata: z.object({
    historyAwareness: z.boolean(),
    decomposition: z.boolean(),
    rewriting: z.boolean(),
    meaningPreservation: z.boolean(),
    intentPreservation: z.boolean()
  }).strict()
}).strict();

const EmbeddingRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("embedding"),
  metadata: z.object({
    retrievalObjective: z.string().min(1),
    inputContract: z.enum(["symmetric", "asymmetric", "either", "unresolved"]),
    prefixes: z.array(z.string().min(1)),
    domains: z.array(z.string().min(1)),
    dimensions: z.string().min(1),
    minimumInputLength: z.string().min(1)
  }).strict()
}).strict();

const ChunkerRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("chunker"),
  metadata: z.object({
    formats: z.array(z.string().min(1)),
    semanticBoundaries: z.boolean(),
    layoutAndTables: z.boolean(),
    parentChildContext: z.boolean(),
    stableIdentifiers: z.boolean()
  }).strict()
}).strict();

const RetrieverMetadataSchema = z.object({
  retrievalObjective: z.string().min(1),
  exactTokenPreservation: z.boolean(),
  preRetrievalAuthorization: z.boolean(),
  scoreContract: z.string().min(1),
  updateMode: z.enum(["batch", "incremental", "either"])
}).strict();

const SparseRetrieverRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("sparse-retriever"),
  metadata: RetrieverMetadataSchema
}).strict();

const DenseRetrieverRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("dense-retriever"),
  metadata: RetrieverMetadataSchema
}).strict();

const VectorStoreRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("vector-search-store"),
  metadata: z.object({
    denseSupport: z.boolean(),
    lexicalSupport: z.boolean(),
    filtering: z.boolean(),
    preRetrievalAcls: z.boolean(),
    tenantIsolation: z.boolean(),
    updateMode: z.enum(["batch", "incremental", "either"]),
    supportedFusion: z.array(z.string().min(1))
  }).strict()
}).strict();

const FusionRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("fusion"),
  metadata: z.object({
    inputScoreCalibrationRequired: z.boolean(),
    rankBasedFusion: z.boolean(),
    preserveSourceScores: z.boolean(),
    deterministicTieBreaking: z.boolean()
  }).strict()
}).strict();

const RerankerRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("reranker"),
  metadata: z.object({
    trainingObjective: z.string().min(1),
    supportedIntents: z.array(TaskIntentSchema),
    unsuitableIntents: z.array(TaskIntentSchema),
    domains: z.array(z.string().min(1)),
    inputContract: z.string().min(1),
    resourceRequirements: z.array(z.string().min(1))
  }).strict()
}).strict();

const ContextPackerRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("context-packer"),
  metadata: z.object({
    sourceDiversity: z.boolean(),
    stableCitationAnchors: z.boolean(),
    tokenBudget: z.string().min(1),
    deduplication: z.boolean(),
    orderingPolicy: z.string().min(1)
  }).strict()
}).strict();

const GeneratorRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("generator"),
  metadata: z.object({
    structuredOutput: z.boolean(),
    citationContract: z.boolean(),
    abstentionContract: z.boolean(),
    minimumContextLength: z.string().min(1),
    supportedIntents: z.array(TaskIntentSchema)
  }).strict()
}).strict();

const JudgeRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("judge"),
  metadata: z.object({
    rubricTasks: z.array(z.string().min(1)),
    determinism: z.enum(["required", "preferred", "not-required"]),
    rawOutputRetention: z.boolean(),
    humanValidationStatus: z.enum(["required-before-release", "recommended", "not-required"])
  }).strict()
}).strict();

const OperationsRequirementSchema = RequirementBaseSchema.extend({
  component: z.literal("operations"),
  metadata: z.object({
    observability: z.array(z.string().min(1)),
    failureHandling: z.array(z.string().min(1)),
    rollback: z.boolean(),
    backups: z.boolean(),
    reproducibility: z.boolean(),
    updateBehavior: z.string().min(1)
  }).strict()
}).strict();

export const ComponentCapabilityRequirementSchema = z.discriminatedUnion("component", [
  DocumentProcessorRequirementSchema,
  OcrRequirementSchema,
  RecordStoreRequirementSchema,
  QueryProcessorRequirementSchema,
  EmbeddingRequirementSchema,
  ChunkerRequirementSchema,
  SparseRetrieverRequirementSchema,
  DenseRetrieverRequirementSchema,
  VectorStoreRequirementSchema,
  FusionRequirementSchema,
  RerankerRequirementSchema,
  ContextPackerRequirementSchema,
  GeneratorRequirementSchema,
  JudgeRequirementSchema,
  OperationsRequirementSchema
]);

export const CapabilitySelectionSchema = z.object({
  schemaVersion: z.literal("1.0"),
  knowledgeRepresentationVersion: z.string().min(1),
  intentInference: TaskIntentInferenceSchema,
  requirements: z.array(ComponentCapabilityRequirementSchema).min(1),
  compatibilityPolicy: z.object({
    schemaVersion: z.literal("1.0"),
    rule: z.string().min(1),
    evaluationOrder: z.array(z.string().min(1)).min(1),
    noSuitableArtifactIsValid: z.literal(true)
  }).strict(),
  callerResolutionInstructions: z.array(z.string().min(1)).min(1)
}).strict();

export const ArtifactCandidateSchema = z.object({
  component: CapabilityComponentSchema,
  artifact: z.string().min(1),
  family: z.string().min(1),
  version: z.string().min(1).optional(),
  revision: z.string().min(1).optional(),
  capabilities: z.array(z.string().min(1)),
  languages: z.array(z.string().min(1)),
  modalities: z.array(z.string().min(1)),
  deployment: z.array(z.string().min(1)),
  devices: z.array(z.string().min(1)),
  supportedIntents: z.array(TaskIntentSchema),
  evidence: z.array(z.object({
    source: z.string().min(1),
    primary: z.boolean(),
    supports: z.array(z.string().min(1))
  }).strict()),
  externalOnly: z.boolean().default(false)
}).strict();

export const CompatibilityValidationSchema = z.object({
  compatible: z.boolean(),
  resolution: z.enum(["compatible", "incompatible", "insufficient-evidence", "no-suitable-artifact-found"]),
  reasons: z.array(z.string().min(1)),
  missingCapabilities: z.array(z.string().min(1)),
  prohibitedMatches: z.array(z.string().min(1)),
  evidenceGaps: z.array(z.string().min(1))
}).strict();

export type TaskIntent = z.infer<typeof TaskIntentSchema>;
export type TaskIntentInference = z.infer<typeof TaskIntentInferenceSchema>;
export type CapabilityComponent = z.infer<typeof CapabilityComponentSchema>;
export type ComponentCapabilityRequirement = z.infer<typeof ComponentCapabilityRequirementSchema>;
export type CapabilitySelection = z.infer<typeof CapabilitySelectionSchema>;
export type ArtifactCandidate = z.infer<typeof ArtifactCandidateSchema>;
export type CompatibilityValidation = z.infer<typeof CompatibilityValidationSchema>;
