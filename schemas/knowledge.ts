import { z } from "zod";
import {
  ArchitectureComponentSchema,
  ArchitecturePatternClassificationSchema
} from "./architecture.js";
import { CapabilityComponentSchema, TaskIntentSchema } from "./capabilities.js";

export const EvidenceTypeSchema = z.enum([
  "research",
  "standard",
  "official-documentation",
  "benchmark",
  "operational-judgment"
]);

export const CitationSchema = z.object({
  title: z.string().min(1),
  url: z.string().url().optional(),
  note: z.string().min(1).optional(),
  evidenceType: EvidenceTypeSchema.optional()
}).transform((citation) => ({
  ...citation,
  evidenceType: citation.evidenceType ?? inferEvidenceType(citation.title, citation.url)
}));

function inferEvidenceType(title: string, url?: string): z.infer<typeof EvidenceTypeSchema> {
  const value = `${title} ${url ?? ""}`.toLowerCase();
  if (/benchmark|leaderboard|beir|mteb/.test(value)) return "benchmark";
  if (/nist|iso\.|ietf|rfc\b|w3\.org|owasp/.test(value)) return "standard";
  if (/arxiv|doi\.org|acm\.org|aclweb|proceedings|paper|research/.test(value)) return "research";
  if (url) return "official-documentation";
  return "operational-judgment";
}

export const CostTierSchema = z.enum(["low", "medium", "high"]);

export const CostProfileSchema = z.object({
  indexing: CostTierSchema,
  query: CostTierSchema,
  infra: CostTierSchema,
  notes: z.string().min(1)
});

export const ScaleRangeSchema = z.object({
  minDocuments: z.number().int().nonnegative(),
  maxDocuments: z.number().int().positive().nullable(),
  minChunks: z.number().int().nonnegative(),
  maxChunks: z.number().int().positive().nullable()
}).superRefine((range, context) => {
  if (range.maxDocuments !== null && range.minDocuments > range.maxDocuments) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["maxDocuments"], message: "maxDocuments must be greater than or equal to minDocuments" });
  }
  if (range.maxChunks !== null && range.minChunks > range.maxChunks) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["maxChunks"], message: "maxChunks must be greater than or equal to minChunks" });
  }
});

export const RagPatternSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  decisionGuidance: z.string().min(1),
  complexity: z.enum(["low", "medium", "high", "very_high"]),
  latency: z.enum(["low", "medium", "high"]),
  localSupport: z.enum(["yes", "partial", "no"]),
  businessSupport: z.enum(["yes", "partial", "no"]),
  scaleRange: ScaleRangeSchema,
  requiredComponents: z.array(z.string().min(1)),
  goodFor: z.array(z.string().min(1)),
  badFor: z.array(z.string().min(1)),
  strengths: z.array(z.string().min(1)),
  weaknesses: z.array(z.string().min(1)),
  failureModes: z.array(z.string().min(1)),
  recommendedChunking: z.array(z.string().min(1)),
  retrievalFit: z.array(z.string().min(1)),
  modalityNotes: z.array(z.string().min(1)),
  costProfile: CostProfileSchema,
  citations: z.array(CitationSchema).min(1),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export const ChunkingStrategySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  idealContent: z.array(z.string().min(1)),
  chunkSizeTokens: z.object({
    min: z.number().int().positive(),
    max: z.number().int().positive()
  }),
  overlapTokens: z.object({
    min: z.number().int().nonnegative(),
    max: z.number().int().nonnegative()
  }),
  metadataRequired: z.array(z.string().min(1)),
  advantages: z.array(z.string().min(1)),
  disadvantages: z.array(z.string().min(1)),
  failureModes: z.array(z.string().min(1)),
  costProfile: CostProfileSchema,
  citations: z.array(CitationSchema).min(1),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export const DocumentProcessorSchema = z.object({
  format: z.string().min(1),
  summary: z.string().min(1),
  parserGuidance: z.array(z.string().min(1)),
  metadataToPreserve: z.array(z.string().min(1)),
  tableHandling: z.array(z.string().min(1)),
  imageHandling: z.array(z.string().min(1)),
  commonFailures: z.array(z.string().min(1)),
  localToolingNeeds: z.array(z.string().min(1)),
  citations: z.array(CitationSchema),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export const ProblemGuideSchema = z.object({
  id: z.string().min(1),
  symptom: z.string().min(1),
  likelyCauses: z.array(z.string().min(1)),
  diagnostics: z.array(z.string().min(1)),
  fixes: z.array(z.string().min(1)),
  tradeoffs: z.array(z.string().min(1)),
  metrics: z.array(z.string().min(1)),
  citations: z.array(CitationSchema),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

const CapabilitySupportSchema = z.enum(["yes", "partial", "no", "unknown"]);

export const RetrievalMethodSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  bestFor: z.array(z.string().min(1)),
  poorFitFor: z.array(z.string().min(1)),
  requiredComponents: z.array(z.string().min(1)),
  latencyImpact: z.enum(["low", "medium", "high"]),
  scaleNotes: z.string().min(1),
  tuningKnobs: z.array(z.string().min(1)),
  failureModes: z.array(z.string().min(1)),
  traitTags: z.array(z.string().min(1)).default([]),
  costProfile: CostProfileSchema,
  citations: z.array(CitationSchema),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export const EmbeddingOptionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  modality: z.array(z.enum(["text", "code", "image", "multimodal"])),
  localSupport: CapabilitySupportSchema,
  multilingualSupport: CapabilitySupportSchema,
  licenseNotes: z.string().min(1),
  dimensionNotes: z.string().min(1),
  contextNotes: z.string().min(1),
  hardwareNotes: z.string().min(1),
  bestFor: z.array(z.string().min(1)),
  cautions: z.array(z.string().min(1)),
  costProfile: CostProfileSchema,
  citations: z.array(CitationSchema),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export const VectorDatabaseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  deployment: z.array(z.enum(["local", "embedded", "server", "managed", "distributed"])),
  metadataFiltering: CapabilitySupportSchema,
  hybridSearch: CapabilitySupportSchema,
  quantization: CapabilitySupportSchema,
  hnsw: CapabilitySupportSchema,
  gpuSupport: CapabilitySupportSchema,
  // Optional operational facts. An absent field means "not reviewed", never "no".
  multiVector: CapabilitySupportSchema.optional(),
  builtInInference: CapabilitySupportSchema.optional(),
  filteredSearch: z.enum(["pre-filter", "post-filter", "in-index", "configurable"]).optional(),
  storageTier: z.enum(["memory", "disk", "object-storage", "configurable", "service-managed"]).optional(),
  license: z.enum(["open-source", "source-available", "proprietary", "mixed"]).optional(),
  licenseNotes: z.string().min(1).optional(),
  editionNotes: z.array(z.string().min(1)).optional(),
  bestFor: z.array(z.string().min(1)),
  cautions: z.array(z.string().min(1)),
  operationsNotes: z.array(z.string().min(1)),
  costProfile: CostProfileSchema,
  citations: z.array(CitationSchema),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export const EvaluationMetricSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  measures: z.string().min(1),
  requires: z.array(z.string().min(1)),
  bestFor: z.array(z.string().min(1)),
  misleadingWhen: z.array(z.string().min(1)),
  concernTags: z.array(z.string().min(1)).default([]),
  citations: z.array(CitationSchema),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export const ScaleBandSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  documentRange: ScaleRangeSchema,
  recommendedArchitecture: z.array(z.string().min(1)),
  infrastructure: z.array(z.string().min(1)),
  retrievalDefaults: z.array(z.string().min(1)),
  operationalRisks: z.array(z.string().min(1)),
  upgradeTriggers: z.array(z.string().min(1)),
  citations: z.array(CitationSchema),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

export const ModalityGuideSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  extractionSteps: z.array(z.string().min(1)),
  metadataToPreserve: z.array(z.string().min(1)),
  indexingOptions: z.array(z.string().min(1)),
  retrievalGuidance: z.array(z.string().min(1)),
  commonFailures: z.array(z.string().min(1)),
  citations: z.array(CitationSchema),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

const DecisionRuleListFieldSchema = z.enum(["fileTypes", "contentTraits", "constraints"]);

export const DecisionRuleConditionSchema = z.union([
  z.object({
    field: z.literal("documentCount"),
    operator: z.enum(["gte", "lte"]),
    value: z.number().int().nonnegative()
  }).strict(),
  z.object({
    field: DecisionRuleListFieldSchema,
    operator: z.literal("includes"),
    value: z.string().min(1)
  }).strict()
]);

export const DecisionRuleSchema = z.object({
  id: z.string().min(1),
  when: z.object({
    all: z.array(DecisionRuleConditionSchema).default([]),
    any: z.array(DecisionRuleConditionSchema).default([]),
    none: z.array(DecisionRuleConditionSchema).default([])
  }).strict().refine((when) => when.all.length + when.any.length + when.none.length > 0, {
    message: "Decision rules require at least one condition"
  }),
  recommend: z.array(z.string().min(1)),
  avoid: z.array(z.string().min(1)).default([]),
  score: z.number().int(),
  explanation: z.string().min(1),
  requiredExtras: z.array(z.string().min(1)).default([]),
  warnings: z.array(z.string().min(1)).default([])
});

export const VocabularyNameSchema = z.enum([
  "fileTypes",
  "modalities",
  "contentTraits",
  "queryTypes",
  "constraints",
  "deploymentTargets"
]);

export const VocabularyValueSchema = z.object({
  id: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([])
}).strict();

export const VocabularySchema = z.object({
  id: VocabularyNameSchema,
  description: z.string().min(1),
  values: z.array(VocabularyValueSchema).min(1),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
}).strict();

export const TaskIntentProfileSchema = z.object({
  id: TaskIntentSchema,
  highImpact: z.boolean(),
  plainLanguageSignals: z.array(z.object({
    pattern: z.string().min(1),
    weight: z.number().int().positive().max(100)
  }).strict()).min(1),
  requiredCapabilities: z.partialRecord(CapabilityComponentSchema, z.array(z.string().min(1))).default({}),
  preferredCapabilities: z.partialRecord(CapabilityComponentSchema, z.array(z.string().min(1))).default({}),
  unsuitableFamilies: z.partialRecord(CapabilityComponentSchema, z.array(z.object({
    family: z.string().min(1),
    reason: z.string().min(1)
  }).strict())).default({}),
  citations: z.array(CitationSchema).min(1),
  confidence: z.enum(["low", "medium", "high"]),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
}).strict();

export const KnowledgeBaseSchema = z.object({
  version: z.string().min(1),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ragPatterns: z.array(RagPatternSchema),
  chunkingStrategies: z.array(ChunkingStrategySchema),
  documentProcessors: z.array(DocumentProcessorSchema),
  problemGuides: z.array(ProblemGuideSchema),
  retrievalMethods: z.array(RetrievalMethodSchema).default([]),
  embeddingOptions: z.array(EmbeddingOptionSchema).default([]),
  vectorDatabases: z.array(VectorDatabaseSchema).default([]),
  evaluationMetrics: z.array(EvaluationMetricSchema).default([]),
  scaleBands: z.array(ScaleBandSchema).default([]),
  modalityGuides: z.array(ModalityGuideSchema).default([]),
  vocabularies: z.array(VocabularySchema).default([]),
  architectureComponents: z.array(ArchitectureComponentSchema).default([]),
  architecturePatternClassifications: z.array(ArchitecturePatternClassificationSchema).default([]),
  taskIntentProfiles: z.array(TaskIntentProfileSchema).default([]),
  decisionRules: z.array(DecisionRuleSchema)
});

const KnowledgeSectionFileRefSchema = z.union([
  z.string().min(1),
  z.array(z.string().min(1)).min(1)
]);

export const KnowledgeSectionFilesSchema = z.object({
  ragPatterns: KnowledgeSectionFileRefSchema,
  chunkingStrategies: KnowledgeSectionFileRefSchema,
  documentProcessors: KnowledgeSectionFileRefSchema,
  problemGuides: KnowledgeSectionFileRefSchema,
  retrievalMethods: KnowledgeSectionFileRefSchema,
  embeddingOptions: KnowledgeSectionFileRefSchema,
  vectorDatabases: KnowledgeSectionFileRefSchema,
  evaluationMetrics: KnowledgeSectionFileRefSchema,
  scaleBands: KnowledgeSectionFileRefSchema,
  modalityGuides: KnowledgeSectionFileRefSchema,
  vocabularies: KnowledgeSectionFileRefSchema,
  architectureComponents: KnowledgeSectionFileRefSchema,
  architecturePatternClassifications: KnowledgeSectionFileRefSchema,
  taskIntentProfiles: KnowledgeSectionFileRefSchema.optional(),
  decisionRules: KnowledgeSectionFileRefSchema
});

export const KnowledgeManifestSchema = z.object({
  version: z.string().min(1),
  lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sections: KnowledgeSectionFilesSchema
});

export type RagPattern = z.infer<typeof RagPatternSchema>;
export type ChunkingStrategy = z.infer<typeof ChunkingStrategySchema>;
export type DocumentProcessor = z.infer<typeof DocumentProcessorSchema>;
export type ProblemGuide = z.infer<typeof ProblemGuideSchema>;
export type RetrievalMethod = z.infer<typeof RetrievalMethodSchema>;
export type EmbeddingOption = z.infer<typeof EmbeddingOptionSchema>;
export type VectorDatabase = z.infer<typeof VectorDatabaseSchema>;
export type EvaluationMetric = z.infer<typeof EvaluationMetricSchema>;
export type ScaleBand = z.infer<typeof ScaleBandSchema>;
export type ModalityGuide = z.infer<typeof ModalityGuideSchema>;
export type DecisionRuleCondition = z.infer<typeof DecisionRuleConditionSchema>;
export type DecisionRule = z.infer<typeof DecisionRuleSchema>;
export type VocabularyName = z.infer<typeof VocabularyNameSchema>;
export type VocabularyValue = z.infer<typeof VocabularyValueSchema>;
export type Vocabulary = z.infer<typeof VocabularySchema>;
export type TaskIntentProfile = z.infer<typeof TaskIntentProfileSchema>;
export type KnowledgeBase = z.infer<typeof KnowledgeBaseSchema>;
export type KnowledgeManifest = z.infer<typeof KnowledgeManifestSchema>;
export type CostProfile = z.infer<typeof CostProfileSchema>;
export type ScaleRange = z.infer<typeof ScaleRangeSchema>;
export type EvidenceType = z.infer<typeof EvidenceTypeSchema>;
