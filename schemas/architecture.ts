import { z } from "zod";

export const ArchitectureLayerSchema = z.enum([
  "mandatory-control",
  "retrieval-foundation",
  "context-construction",
  "query-enhancement",
  "generation-policy",
  "operations"
]);

export const ArchitectureClassificationSchema = z.enum([
  "foundation",
  "control",
  "enhancement",
  "orchestration",
  "compatible-combination",
  "policy",
  "operation"
]);

export const ArchitectureComponentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  layer: ArchitectureLayerSchema,
  classification: ArchitectureClassificationSchema,
  sourcePatternIds: z.array(z.string().min(1)),
  responsibilities: z.array(z.string().min(1)).min(1),
  relationships: z.object({
    requires: z.array(z.string().min(1)).default([]),
    allowedWith: z.array(z.string().min(1)).default([]),
    conflictsWith: z.array(z.string().min(1)).default([])
  }).strict(),
  chunking: z.array(z.string().min(1)).default([]),
  retrieval: z.array(z.string().min(1)).default([]),
  implementationConsequences: z.array(z.string().min(1)).default([])
}).strict();

export const ArchitecturePatternClassificationSchema = z.object({
  patternId: z.string().min(1),
  classification: z.enum([
    "foundation",
    "control",
    "enhancement",
    "orchestration-strategy",
    "compatible-combination"
  ]),
  componentId: z.string().min(1),
  rationale: z.string().min(1)
}).strict();

export const ComponentStatusSchema = z.enum(["mandatory", "recommended", "optional", "rejected"]);

export const PlannedComponentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  layer: ArchitectureLayerSchema,
  classification: ArchitectureClassificationSchema,
  status: ComponentStatusSchema,
  reasons: z.array(z.string().min(1)).min(1),
  triggeringRequirements: z.array(z.string().min(1)).default([]),
  implementationConsequences: z.array(z.string().min(1)).default([]),
  sourcePatternIds: z.array(z.string().min(1)).default([])
}).strict();

export const TraceableRecommendationSchema = z.object({
  id: z.string().min(1),
  sourceComponentIds: z.array(z.string().min(1)).min(1)
}).strict();

export const ScoreDimensionSchema = z.object({
  score: z.number().min(0).max(100),
  weight: z.number().min(0).max(1),
  weightedScore: z.number().min(0).max(100),
  explanations: z.array(z.string().min(1)).min(1)
}).strict();

export const FoundationCandidateEvaluationSchema = z.object({
  componentId: z.string().min(1),
  eligible: z.boolean(),
  exclusionReasons: z.array(z.string().min(1)),
  dimensions: z.object({
    qualityFit: ScoreDimensionSchema,
    latency: ScoreDimensionSchema,
    cost: ScoreDimensionSchema,
    operationalBurden: ScoreDimensionSchema,
    migrationEffort: ScoreDimensionSchema,
    teamFamiliarity: ScoreDimensionSchema,
    evidenceConfidence: ScoreDimensionSchema
  }).strict().optional(),
  totalScore: z.number().min(0).max(100).optional(),
  tieBreakerRank: z.number().int().nonnegative()
}).strict();

export const ArchitectureConfidenceSchema = z.object({
  score: z.number().min(0).max(100),
  level: z.enum(["low", "medium", "high"]),
  factors: z.object({
    specificationCompleteness: z.number().min(0).max(100),
    evidenceConfidence: z.number().min(0).max(100),
    capabilityCertainty: z.number().min(0).max(100),
    candidateSeparation: z.number().min(0).max(100)
  }).strict(),
  informationGains: z.array(z.object({
    question: z.string().min(1),
    expectedImpact: z.string().min(1)
  }).strict())
}).strict();

export const CompositionalArchitecturePlanSchema = z.object({
  mandatory: z.array(PlannedComponentSchema),
  recommended: z.array(PlannedComponentSchema),
  optional: z.array(PlannedComponentSchema),
  rejected: z.array(PlannedComponentSchema),
  selectedComponentIds: z.array(z.string().min(1)),
  chunkingPlan: z.array(TraceableRecommendationSchema),
  retrievalPlan: z.array(TraceableRecommendationSchema),
  candidateEvaluations: z.array(FoundationCandidateEvaluationSchema),
  confidence: ArchitectureConfidenceSchema
}).strict();

export type ArchitectureLayer = z.infer<typeof ArchitectureLayerSchema>;
export type ArchitectureClassification = z.infer<typeof ArchitectureClassificationSchema>;
export type ArchitectureComponent = z.infer<typeof ArchitectureComponentSchema>;
export type ArchitecturePatternClassification = z.infer<typeof ArchitecturePatternClassificationSchema>;
export type PlannedComponent = z.infer<typeof PlannedComponentSchema>;
export type TraceableRecommendation = z.infer<typeof TraceableRecommendationSchema>;
export type ScoreDimension = z.infer<typeof ScoreDimensionSchema>;
export type FoundationCandidateEvaluation = z.infer<typeof FoundationCandidateEvaluationSchema>;
export type ArchitectureConfidence = z.infer<typeof ArchitectureConfidenceSchema>;
export type CompositionalArchitecturePlan = z.infer<typeof CompositionalArchitecturePlanSchema>;
