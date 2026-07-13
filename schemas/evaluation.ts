import { z } from "zod";
import { BlueprintProvenanceSchema } from "./blueprint.js";

export const EvaluationConcernSchema = z.enum([
  "retrieval", "answer", "citation", "abstention", "leakage", "latency",
  "throughput", "cost", "freshness"
]);

export const EvaluationTargetSchema = z.object({
  concern: EvaluationConcernSchema,
  metric: z.string().min(1),
  operator: z.enum(["gte", "lte", "eq"]),
  threshold: z.number().finite(),
  unit: z.string().min(1),
  gateType: z.enum(["release-gate", "monitoring-only"]),
  provenance: z.array(BlueprintProvenanceSchema).min(1)
}).strict();

export const EvaluationTargetsInputSchema = z.object({
  retrieval: z.object({ metric: z.enum(["recall-at-k", "precision-at-k", "mrr", "ndcg"]), minimum: z.number().min(0).max(1), k: z.number().int().positive().optional(), gateType: z.enum(["release-gate", "monitoring-only"]).default("release-gate") }).strict().optional(),
  answerGroundedness: z.object({ minimum: z.number().min(0).max(1), gateType: z.enum(["release-gate", "monitoring-only"]).default("release-gate") }).strict().optional(),
  citationCoverage: z.object({ minimum: z.number().min(0).max(1), gateType: z.enum(["release-gate", "monitoring-only"]).default("release-gate") }).strict().optional(),
  abstentionAccuracy: z.object({ minimum: z.number().min(0).max(1), gateType: z.enum(["release-gate", "monitoring-only"]).default("release-gate") }).strict().optional(),
  permissionLeakageRate: z.object({ maximum: z.number().min(0).max(1), gateType: z.enum(["release-gate", "monitoring-only"]).default("release-gate") }).strict().optional(),
  latencyP95Ms: z.object({ maximum: z.number().nonnegative(), gateType: z.enum(["release-gate", "monitoring-only"]).default("release-gate") }).strict().optional(),
  throughputQps: z.object({ minimum: z.number().nonnegative(), gateType: z.enum(["release-gate", "monitoring-only"]).default("release-gate") }).strict().optional(),
  costPerSuccessfulAnswer: z.object({ maximum: z.number().nonnegative(), currency: z.string().min(1), gateType: z.enum(["release-gate", "monitoring-only"]).default("monitoring-only") }).strict().optional(),
  freshnessLagMs: z.object({ maximum: z.number().nonnegative(), gateType: z.enum(["release-gate", "monitoring-only"]).default("release-gate") }).strict().optional()
}).strict().superRefine((input, context) => {
  if (input.retrieval && ["recall-at-k", "precision-at-k"].includes(input.retrieval.metric) && input.retrieval.k === undefined) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["retrieval", "k"], message: `${input.retrieval.metric} requires k` });
  }
});

export const ThresholdEstablishmentSchema = z.object({
  concern: EvaluationConcernSchema,
  process: z.array(z.string().min(1)).min(1),
  promotionRule: z.string().min(1),
  provenance: z.array(BlueprintProvenanceSchema).min(1)
}).strict();

export const EvaluationSliceSchema = z.object({
  id: z.string().min(1),
  category: z.enum(["golden", "adversarial", "unanswerable", "permission", "freshness", "multilingual", "modality", "failure-recovery", "capacity"]),
  purpose: z.string().min(1),
  minimumCases: z.number().int().positive().optional(),
  composition: z.array(z.string().min(1)).min(1),
  productionLikeRequirements: z.array(z.string().min(1)),
  positiveFixture: z.string().min(1),
  negativeFixture: z.string().min(1),
  validatesControlIds: z.array(z.string().min(1)),
  provenance: z.array(BlueprintProvenanceSchema).min(1)
}).strict();

export const DecisionExperimentSchema = z.object({
  id: z.string().min(1),
  decisionId: z.string().min(1),
  baseline: z.string().min(1),
  candidate: z.string().min(1),
  successMetrics: z.array(z.string().min(1)).min(1),
  guardrails: z.array(z.string().min(1)).min(1),
  successCriterion: z.string().min(1),
  rollbackCondition: z.string().min(1),
  removalDecision: z.string().min(1),
  provenance: z.array(BlueprintProvenanceSchema).min(1)
}).strict();

export const RagEvaluationPlanSchema = z.object({
  schemaVersion: z.literal("0.2"),
  targets: z.array(EvaluationTargetSchema).min(1),
  releaseGates: z.array(EvaluationTargetSchema),
  advisoryGates: z.array(EvaluationTargetSchema),
  monitoringMetrics: z.array(EvaluationTargetSchema),
  thresholdEstablishment: z.array(ThresholdEstablishmentSchema),
  testSlices: z.array(EvaluationSliceSchema).min(1),
  experiments: z.array(DecisionExperimentSchema),
  cadence: z.object({ preMerge: z.string().min(1), preRelease: z.string().min(1), production: z.string().min(1) }).strict()
}).strict().superRefine((plan, context) => {
  const targetKeys = new Set(plan.targets.map((target) => `${target.concern}:${target.metric}:${target.gateType}`));
  for (const [field, entries] of [["releaseGates", plan.releaseGates], ["monitoringMetrics", plan.monitoringMetrics]] as const) {
    for (const [index, target] of entries.entries()) {
      if (!targetKeys.has(`${target.concern}:${target.metric}:${target.gateType}`)) context.addIssue({ code: z.ZodIssueCode.custom, path: [field, index], message: "Gate or monitor is not present in targets" });
    }
  }
});

export type EvaluationTargetsInput = z.input<typeof EvaluationTargetsInputSchema>;
export type EvaluationTarget = z.infer<typeof EvaluationTargetSchema>;
export type EvaluationSlice = z.infer<typeof EvaluationSliceSchema>;
export type DecisionExperiment = z.infer<typeof DecisionExperimentSchema>;
export type RagEvaluationPlan = z.infer<typeof RagEvaluationPlanSchema>;
