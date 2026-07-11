import { z } from "zod";

export const BlueprintDispositionSchema = z.enum([
  "required",
  "recommended-default",
  "optional",
  "unresolved"
]);

export const BlueprintProvenanceSchema = z.object({
  sourceType: z.enum(["requirement", "rule", "knowledge-entry", "policy-default"]),
  sourceId: z.string().min(1),
  rationale: z.string().min(1)
}).strict();

const ProvenancedSchema = z.object({
  disposition: BlueprintDispositionSchema,
  provenance: z.array(BlueprintProvenanceSchema).min(1)
});

export const BlueprintGraphNodeSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  name: z.string().min(1),
  layer: z.string().min(1)
}).strict();

export const BlueprintGraphEdgeSchema = ProvenancedSchema.extend({
  from: z.string().min(1),
  to: z.string().min(1),
  relationship: z.enum(["requires", "feeds", "enforces", "observes", "invalidates"])
}).strict();

export const IngestionStepSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  order: z.number().int().positive(),
  name: z.string().min(1),
  dependsOn: z.array(z.string().min(1)),
  inputs: z.array(z.string().min(1)).min(1),
  outputs: z.array(z.string().min(1)).min(1),
  qualityGates: z.array(z.string().min(1)),
  failureAction: z.string().min(1)
}).strict();

export const RecordFieldSchema = ProvenancedSchema.extend({
  name: z.string().min(1),
  type: z.string().min(1),
  nullable: z.boolean(),
  description: z.string().min(1)
}).strict();

export const RecordContractSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  stableIdPolicy: z.string().min(1),
  versionPolicy: z.string().min(1),
  fields: z.array(RecordFieldSchema).min(1)
}).strict();

export const IndexContractSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  purpose: z.string().min(1),
  recordType: z.string().min(1),
  fields: z.array(z.string().min(1)).min(1),
  partitioning: z.string().min(1),
  filteringOrder: z.array(z.string().min(1)).min(1)
}).strict();

export const RetrievalStageSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  order: z.number().int().positive(),
  action: z.string().min(1),
  candidateCount: z.number().int().positive().optional(),
  timeoutMs: z.number().positive().optional()
}).strict();

export const PolicyContractSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  policy: z.string().min(1),
  fallback: z.string().min(1)
}).strict();

export const ServiceContractSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  kind: z.enum(["service", "queue", "worker", "index", "cache", "policy-engine"]),
  responsibility: z.string().min(1),
  deployment: z.string().min(1)
}).strict();

export const ObservabilityContractSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  signals: z.array(z.enum(["log", "trace", "metric"])).min(1),
  measures: z.array(z.string().min(1)).min(1),
  alertCategory: z.enum(["availability", "latency", "quality", "security", "freshness", "capacity", "cost"])
}).strict();

export const LifecycleContractSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  procedure: z.string().min(1),
  rollback: z.string().min(1)
}).strict();

export const OpenDecisionSchema = ProvenancedSchema.extend({
  id: z.string().min(1),
  question: z.string().min(1),
  impact: z.string().min(1),
  options: z.array(z.string().min(1)).min(1)
}).strict();

export const ImplementationBlueprintSchema = z.object({
  schemaVersion: z.literal("0.2"),
  architecture: z.object({
    nodes: z.array(BlueprintGraphNodeSchema).min(1),
    edges: z.array(BlueprintGraphEdgeSchema)
  }).strict(),
  ingestion: z.object({
    dag: z.array(IngestionStepSchema).min(1),
    records: z.array(RecordContractSchema).min(1),
    lineagePolicy: PolicyContractSchema,
    deletionPolicy: PolicyContractSchema,
    failedDocumentPolicy: PolicyContractSchema
  }).strict(),
  indexes: z.array(IndexContractSchema).min(1),
  retrieval: z.object({
    stages: z.array(RetrievalStageSchema).min(1),
    fusionMethod: PolicyContractSchema,
    deduplication: PolicyContractSchema,
    contextBudget: PolicyContractSchema
  }).strict(),
  authorization: z.object({ enforcementPoints: z.array(PolicyContractSchema).min(1) }).strict(),
  freshness: z.object({ policies: z.array(PolicyContractSchema).min(1) }).strict(),
  generation: z.object({ policies: z.array(PolicyContractSchema).min(1) }).strict(),
  caching: z.object({ policies: z.array(PolicyContractSchema).min(1) }).strict(),
  observability: z.array(ObservabilityContractSchema).min(1),
  deployment: z.object({
    topology: z.string().min(1),
    services: z.array(ServiceContractSchema).min(1)
  }).strict(),
  lifecycle: z.array(LifecycleContractSchema).min(1),
  openDecisions: z.array(OpenDecisionSchema)
}).strict().superRefine((blueprint, context) => {
  const stepIds = new Set(blueprint.ingestion.dag.map(({ id }) => id));
  for (const [index, step] of blueprint.ingestion.dag.entries()) {
    for (const dependency of step.dependsOn) {
      if (!stepIds.has(dependency)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["ingestion", "dag", index, "dependsOn"], message: `Unknown ingestion dependency: ${dependency}` });
    }
  }
  const nodeIds = new Set(blueprint.architecture.nodes.map(({ id }) => id));
  for (const [index, edge] of blueprint.architecture.edges.entries()) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["architecture", "edges", index], message: "Architecture edge references an unknown node" });
  }
});

export type BlueprintDisposition = z.infer<typeof BlueprintDispositionSchema>;
export type BlueprintProvenance = z.infer<typeof BlueprintProvenanceSchema>;
export type IngestionStep = z.infer<typeof IngestionStepSchema>;
export type RecordContract = z.infer<typeof RecordContractSchema>;
export type IndexContract = z.infer<typeof IndexContractSchema>;
export type RetrievalStage = z.infer<typeof RetrievalStageSchema>;
export type PolicyContract = z.infer<typeof PolicyContractSchema>;
export type ServiceContract = z.infer<typeof ServiceContractSchema>;
export type ObservabilityContract = z.infer<typeof ObservabilityContractSchema>;
export type LifecycleContract = z.infer<typeof LifecycleContractSchema>;
export type ImplementationBlueprint = z.infer<typeof ImplementationBlueprintSchema>;
