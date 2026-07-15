import { z } from "zod";

export const KnownRequirementStrengthSchema = z.enum(["required", "preferred", "context"]);
export const RequirementStrengthSchema = z.enum(["required", "preferred", "context", "unknown"]);

export type KnownRequirementStrength = z.infer<typeof KnownRequirementStrengthSchema>;
export type RequirementStrength = z.infer<typeof RequirementStrengthSchema>;

export type WorkloadField<T> =
  | { strength: KnownRequirementStrength; value: T }
  | { strength: "unknown"; reason?: string };

function workloadFieldSchema<T extends z.ZodTypeAny>(valueSchema: T) {
  return z.union([
    z.object({
      strength: KnownRequirementStrengthSchema,
      value: valueSchema
    }).strict(),
    z.object({
      strength: z.literal("unknown"),
      reason: z.string().min(1).optional()
    }).strict()
  ]);
}

const NonBlankStringSchema = z.string().refine((value) => value.trim().length > 0, {
  message: "String values must not be blank"
});
const NonNegativeIntegerSchema = z.number().int().nonnegative();
const NonNegativeNumberSchema = z.number().finite().nonnegative();
const PositiveIntegerSchema = z.number().int().positive();
const FractionSchema = z.number().finite().min(0).max(1);
const PercentageSchema = z.number().finite().min(0).max(100);
const StringListSchema = z.array(NonBlankStringSchema);

export const DeploymentTargetSchema = z.enum([
  "local",
  "embedded",
  "server",
  "managed",
  "distributed",
  "hybrid"
]);

export const TenancyModelSchema = z.enum([
  "single-tenant",
  "shared-database",
  "shared-schema",
  "isolated-index",
  "isolated-deployment"
]);

export const AclStrategySchema = z.enum([
  "none",
  "metadata-filter",
  "document-filter",
  "external-policy-engine",
  "database-row-level-security"
]);

export const PiiClassificationSchema = z.enum(["none", "possible", "confirmed"]);
export const CostSensitivitySchema = z.enum(["low", "medium", "high"]);

export const StructuredContentMixSchema = z.object({
  structuredPercent: PercentageSchema,
  unstructuredPercent: PercentageSchema
}).strict();

export const RetrievalQualityTargetSchema = z.object({
  metric: z.enum(["recall-at-k", "precision-at-k", "mrr", "ndcg"]),
  minimum: FractionSchema,
  k: PositiveIntegerSchema.optional()
}).strict().superRefine((target, context) => {
  if ((target.metric === "recall-at-k" || target.metric === "precision-at-k") && target.k === undefined) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["k"],
      message: `${target.metric} targets require k`
    });
  }
});

export const WorkloadSpecificationSchema = z.object({
  id: NonBlankStringSchema.optional(),
  task: z.object({
    description: workloadFieldSchema(NonBlankStringSchema).optional(),
    examples: workloadFieldSchema(StringListSchema).optional()
  }).strict().optional(),
  constraints: workloadFieldSchema(StringListSchema).optional(),
  corpus: z.object({
    documentCount: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    estimatedChunkCount: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    totalPageCount: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    minimumPagesPerDocument: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    averagePagesPerDocument: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    p95PagesPerDocument: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    maximumPagesPerDocument: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    totalTokens: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    averageDocumentTokens: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    maximumDocumentTokens: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    formats: workloadFieldSchema(StringListSchema).optional(),
    modalities: workloadFieldSchema(StringListSchema).optional(),
    languages: workloadFieldSchema(StringListSchema).optional(),
    contentTraits: workloadFieldSchema(StringListSchema).optional(),
    contentMix: workloadFieldSchema(StructuredContentMixSchema).optional(),
    queryTypes: workloadFieldSchema(StringListSchema).optional()
  }).strict().optional(),
  traffic: z.object({
    averageQps: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    peakQps: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    peakConcurrency: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    dailyQueryCount: workloadFieldSchema(NonNegativeIntegerSchema).optional()
  }).strict().optional(),
  latency: z.object({
    p50Ms: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    p95Ms: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    p99Ms: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    timeoutMs: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    streamingFirstTokenMs: workloadFieldSchema(NonNegativeNumberSchema).optional()
  }).strict().optional(),
  ingestion: z.object({
    createsPerHour: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    updatesPerHour: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    deletionsPerHour: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    freshnessSlaMs: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    deletionSlaMs: workloadFieldSchema(NonNegativeNumberSchema).optional()
  }).strict().optional(),
  security: z.object({
    tenancyModel: workloadFieldSchema(TenancyModelSchema).optional(),
    tenantCount: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    aclStrategy: workloadFieldSchema(AclStrategySchema).optional(),
    dataResidency: workloadFieldSchema(StringListSchema).optional(),
    piiClassification: workloadFieldSchema(PiiClassificationSchema).optional(),
    retentionDays: workloadFieldSchema(NonNegativeIntegerSchema).optional(),
    auditRequired: workloadFieldSchema(z.boolean()).optional()
  }).strict().optional(),
  reliability: z.object({
    availabilityTargetPercent: workloadFieldSchema(PercentageSchema).optional(),
    rpoMs: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    rtoMs: workloadFieldSchema(NonNegativeNumberSchema).optional(),
    localOnly: workloadFieldSchema(z.boolean()).optional(),
    offlineRequired: workloadFieldSchema(z.boolean()).optional()
  }).strict().optional(),
  quality: z.object({
    retrieval: workloadFieldSchema(RetrievalQualityTargetSchema).optional(),
    groundedness: workloadFieldSchema(FractionSchema).optional(),
    citationCoverage: workloadFieldSchema(FractionSchema).optional(),
    abstentionAccuracy: workloadFieldSchema(FractionSchema).optional(),
    permissionLeakageRate: workloadFieldSchema(FractionSchema).optional()
  }).strict().optional(),
  operational: z.object({
    existingInfrastructure: workloadFieldSchema(StringListSchema).optional(),
    deploymentPreference: workloadFieldSchema(StringListSchema).optional(),
    teamCapabilities: workloadFieldSchema(StringListSchema).optional(),
    costSensitivity: workloadFieldSchema(CostSensitivitySchema).optional(),
    businessCritical: workloadFieldSchema(z.boolean()).optional()
  }).strict().optional()
}).strict();

export type DeploymentTarget = z.infer<typeof DeploymentTargetSchema>;
export type TenancyModel = z.infer<typeof TenancyModelSchema>;
export type AclStrategy = z.infer<typeof AclStrategySchema>;
export type StructuredContentMix = z.infer<typeof StructuredContentMixSchema>;
export type RetrievalQualityTarget = z.infer<typeof RetrievalQualityTargetSchema>;
export type WorkloadSpecification = z.infer<typeof WorkloadSpecificationSchema>;
export type WorkloadSpecificationInput = z.input<typeof WorkloadSpecificationSchema>;
