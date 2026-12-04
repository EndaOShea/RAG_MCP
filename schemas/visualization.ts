import { z } from "zod";
import {
  BlueprintDispositionSchema,
  BlueprintProvenanceSchema,
  SemanticGraphRelationshipSchema
} from "./blueprint.js";

const StableIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9]+(?:[._:/-][a-z0-9]+)*$/, "Use a stable machine ID, not a display label");
const UnsafeVisualControlPattern = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
const SafeVisualTextSchema = (maximum: number) => z.string()
  .min(1)
  .max(maximum)
  .refine((value) => !UnsafeVisualControlPattern.test(value), "Visual text must not contain control or bidirectional override characters");
const HumanLabelSchema = SafeVisualTextSchema(120);
const SummarySchema = SafeVisualTextSchema(500);
const ExplanationSchema = SafeVisualTextSchema(1_500);
const ConfigurationValueSchema = z.union([
  SafeVisualTextSchema(500),
  z.number().finite(),
  z.boolean(),
  z.array(SafeVisualTextSchema(200)).max(50)
]);
const ConfigurationSchema = z.record(z.string(), ConfigurationValueSchema).refine(
  (configuration) => Object.keys(configuration).length <= 50,
  "Configuration may contain at most 50 entries"
);
const ProvenanceListSchema = z.array(BlueprintProvenanceSchema).min(1).max(20);

export const VisualViewKindSchema = z.enum([
  "system", "ingestion", "query", "deployment", "lifecycle", "validation"
]);

export const VisualLaneSchema = z.enum([
  "ingestion", "query", "governance", "operations"
]);

export const VisualNodeKindSchema = z.enum([
  "source", "record", "store", "index", "cache", "external-dependency",
  "receiver", "parser", "normalizer", "chunker", "embedder", "quality-gate", "publisher",
  "api", "query-transformer", "retriever", "fusion", "reranker", "deduplicator",
  "context-builder", "generator", "citation-checker",
  "identity-provider", "policy-enforcer", "audit-sink", "trust-boundary", "tenant-boundary",
  "queue", "worker", "observer", "lifecycle-controller", "validation-gate",
  "decision", "outcome"
]);

export const VisualGroupKindSchema = z.enum([
  "service-boundary", "index-set", "tenant-boundary", "trust-boundary",
  "cache-boundary", "external-system"
]);

export const VisualWalkthroughScenarioSchema = z.enum([
  "normal-query", "permission-allow", "permission-deny", "freshness-update",
  "source-deletion", "empty-retrieval", "retriever-timeout", "reranker-timeout",
  "parser-failure", "partial-source-failure"
]);

export const VisualWalkthroughBehaviorSchema = z.enum([
  "fail-open", "fail-closed", "degraded", "retry", "abstain"
]);

export const VisualAlternativeRoleSchema = z.enum([
  "simpler-baseline", "recommended", "runner-up", "enhanced"
]);

export const VisualComparisonChangeKindSchema = z.enum([
  "added", "removed", "changed", "unchanged"
]);

export const VisualPropertySchema = z.object({
  id: StableIdSchema,
  label: HumanLabelSchema,
  value: z.union([z.string().max(500), z.number().finite(), z.boolean()]),
  summary: SummarySchema,
  provenance: ProvenanceListSchema
}).strict();

export const VisualLayoutHintSchema = z.object({
  direction: z.enum(["left-to-right", "top-to-bottom"]).optional(),
  rank: z.number().int().min(0).max(1_000).optional(),
  importance: z.enum(["primary", "supporting", "detail"]).optional(),
  preferredGroupId: StableIdSchema.optional()
}).strict().refine((hint) => Object.keys(hint).length > 0, "A layout hint must contain a semantic hint");

export const VisualNodeSchema = z.object({
  id: StableIdSchema,
  sourceId: StableIdSchema,
  label: HumanLabelSchema,
  kind: VisualNodeKindSchema,
  lane: VisualLaneSchema,
  disposition: BlueprintDispositionSchema,
  summary: SummarySchema,
  reason: ExplanationSchema,
  configuration: ConfigurationSchema,
  properties: z.array(VisualPropertySchema).max(30),
  provenance: ProvenanceListSchema
}).strict();

export const VisualEdgeSchema = z.object({
  id: StableIdSchema,
  from: StableIdSchema,
  to: StableIdSchema,
  relationship: SemanticGraphRelationshipSchema,
  label: HumanLabelSchema,
  disposition: BlueprintDispositionSchema,
  summary: SummarySchema,
  reason: ExplanationSchema,
  configuration: ConfigurationSchema,
  properties: z.array(VisualPropertySchema).max(20),
  condition: z.string().min(1).max(500).optional(),
  provenance: ProvenanceListSchema
}).strict().superRefine((edge, context) => {
  if (edge.relationship === "fallback-to" && edge.condition === undefined) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["condition"], message: "fallback-to edges require a condition" });
  }
});

export const VisualGroupSchema = z.object({
  id: StableIdSchema,
  label: HumanLabelSchema,
  kind: VisualGroupKindSchema,
  memberNodeIds: z.array(StableIdSchema).min(1).max(100),
  disposition: BlueprintDispositionSchema,
  summary: SummarySchema,
  reason: ExplanationSchema,
  configuration: ConfigurationSchema,
  properties: z.array(VisualPropertySchema).max(20),
  provenance: ProvenanceListSchema
}).strict();

export const VisualViewSchema = z.object({
  id: StableIdSchema,
  kind: VisualViewKindSchema,
  label: HumanLabelSchema,
  summary: SummarySchema,
  reason: ExplanationSchema,
  lanes: z.array(VisualLaneSchema).min(1).max(4),
  nodeIds: z.array(StableIdSchema).min(1).max(250),
  edgeIds: z.array(StableIdSchema).max(600),
  groupIds: z.array(StableIdSchema).max(50),
  layoutHint: VisualLayoutHintSchema.optional(),
  provenance: ProvenanceListSchema
}).strict();

export const VisualLegendEntrySchema = z.object({
  id: StableIdSchema,
  category: z.enum(["node-kind", "relationship", "disposition", "group-kind", "lane"]),
  value: z.string().min(1).max(80),
  label: HumanLabelSchema,
  description: ExplanationSchema,
  textMarker: z.string().min(1).max(20),
  visualCue: z.enum(["shape", "icon", "line-style", "border-style", "text-badge"])
}).strict();

export const VisualLegendSchema = z.object({
  title: HumanLabelSchema,
  summary: SummarySchema,
  entries: z.array(VisualLegendEntrySchema).min(1).max(100)
}).strict();

export const VisualClaimStatusSchema = z.object({
  status: z.literal("architectural-guidance-unvalidated"),
  metricBasis: z.literal("caller-supplied-targets-and-qualitative-estimates"),
  measuredResultsPresent: z.literal(false),
  confidenceScore: z.number().min(0).max(100),
  confidenceLevel: z.enum(["low", "medium", "high"]),
  informationGainQuestions: z.array(z.object({
    question: ExplanationSchema,
    expectedImpact: ExplanationSchema
  }).strict()).max(3),
  disclaimer: ExplanationSchema
}).strict();

export const VisualGraphSchema = z.object({
  views: z.array(VisualViewSchema).min(1).max(6),
  nodes: z.array(VisualNodeSchema).min(1).max(250),
  edges: z.array(VisualEdgeSchema).max(600),
  groups: z.array(VisualGroupSchema).max(50)
}).strict().superRefine((graph, context) => validateVisualGraph(graph, context));

export const VisualHardRequirementStatusSchema = z.object({
  status: z.literal("satisfied"),
  requirementIds: z.array(StableIdSchema).min(1).max(100),
  explanation: ExplanationSchema,
  provenance: ProvenanceListSchema
}).strict();

export const VisualTradeOffSchema = z.object({
  id: StableIdSchema,
  label: HumanLabelSchema,
  summary: SummarySchema,
  benefit: ExplanationSchema,
  cost: ExplanationSchema,
  provenance: ProvenanceListSchema
}).strict();

export const VisualValidationExperimentSchema = z.object({
  id: StableIdSchema,
  label: HumanLabelSchema,
  hypothesis: ExplanationSchema,
  method: ExplanationSchema,
  successCriterion: ExplanationSchema,
  provenance: ProvenanceListSchema
}).strict();

export const VisualAlternativeSchema = z.object({
  id: StableIdSchema,
  role: VisualAlternativeRoleSchema,
  label: HumanLabelSchema,
  summary: SummarySchema,
  reason: ExplanationSchema,
  configuration: ConfigurationSchema,
  hardRequirements: VisualHardRequirementStatusSchema,
  tradeOffs: z.array(VisualTradeOffSchema).min(1).max(20),
  validationExperiments: z.array(VisualValidationExperimentSchema).min(1).max(20),
  graph: VisualGraphSchema,
  provenance: ProvenanceListSchema
}).strict();

export const VisualWalkthroughStepSchema = z.object({
  id: StableIdSchema,
  order: z.number().int().positive().max(100),
  label: HumanLabelSchema,
  summary: SummarySchema,
  reason: ExplanationSchema,
  explanation: ExplanationSchema,
  nodeIds: z.array(StableIdSchema).min(1).max(20),
  edgeIds: z.array(StableIdSchema).max(20),
  inputs: z.array(z.string().min(1).max(200)).max(30),
  outputs: z.array(z.string().min(1).max(200)).max(30),
  configuration: ConfigurationSchema,
  behavior: VisualWalkthroughBehaviorSchema.optional(),
  expectedOutcome: ExplanationSchema,
  provenance: ProvenanceListSchema
}).strict();

export const VisualWalkthroughSchema = z.object({
  id: StableIdSchema,
  alternativeId: StableIdSchema,
  scenario: VisualWalkthroughScenarioSchema,
  label: HumanLabelSchema,
  summary: SummarySchema,
  steps: z.array(VisualWalkthroughStepSchema).min(1).max(100),
  provenance: ProvenanceListSchema
}).strict();

export const VisualComparisonChangeSchema = z.object({
  id: StableIdSchema,
  change: VisualComparisonChangeKindSchema,
  subjectKind: z.enum(["node", "edge", "group", "property"]),
  subjectId: StableIdSchema,
  label: HumanLabelSchema,
  summary: SummarySchema,
  reason: ExplanationSchema,
  configuration: ConfigurationSchema,
  provenance: ProvenanceListSchema
}).strict();

// Unrefined object shapes, exported so tool response schemas can extend them.
// Zod 4 refuses `.extend()` on objects that carry refinements.
export const VisualComparisonObjectSchema = z.object({
  id: StableIdSchema,
  fromAlternativeId: StableIdSchema,
  toAlternativeId: StableIdSchema,
  label: HumanLabelSchema,
  summary: SummarySchema,
  changes: z.array(VisualComparisonChangeSchema).min(1).max(500),
  tradeOffs: z.array(VisualTradeOffSchema).min(1).max(20),
  validationExperiments: z.array(VisualValidationExperimentSchema).min(1).max(20),
  provenance: ProvenanceListSchema
}).strict();

export const VisualComparisonSchema = VisualComparisonObjectSchema.refine(
  ({ fromAlternativeId, toAlternativeId }) => fromAlternativeId !== toAlternativeId,
  { path: ["toAlternativeId"], message: "A comparison must reference two different alternatives" }
);

export const RagVisualGuidanceObjectSchema = z.object({
  visualizationSchemaVersion: z.literal("0.1"),
  id: StableIdSchema,
  label: HumanLabelSchema,
  summary: SummarySchema,
  claimStatus: VisualClaimStatusSchema,
  recommendedAlternativeId: StableIdSchema,
  legend: VisualLegendSchema,
  alternatives: z.array(VisualAlternativeSchema).min(1).max(4),
  walkthroughs: z.array(VisualWalkthroughSchema).max(20),
  comparisons: z.array(VisualComparisonSchema).max(12),
  provenance: ProvenanceListSchema
}).strict();

export const RagVisualGuidanceSchema = RagVisualGuidanceObjectSchema.superRefine(
  (guidance, context) => validateVisualGuidance(guidance, context)
);

function validateVisualGraph(graph: z.infer<typeof VisualGraphBaseSchema>, context: z.RefinementCtx): void {
  const nodeIds = uniqueIds(graph.nodes, "nodes", context);
  const edgeIds = uniqueIds(graph.edges, "edges", context);
  const groupIds = uniqueIds(graph.groups, "groups", context);
  uniqueIds(
    [
      ...graph.nodes.flatMap(({ properties }) => properties),
      ...graph.edges.flatMap(({ properties }) => properties),
      ...graph.groups.flatMap(({ properties }) => properties)
    ],
    "properties",
    context
  );
  uniqueIds(graph.views, "views", context);
  uniqueValues(graph.views, "kind", "views", context);

  for (const [index, edge] of graph.edges.entries()) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) issue(context, ["edges", index], "Visual edge references an unknown node");
  }
  for (const [index, group] of graph.groups.entries()) {
    validateReferences(group.memberNodeIds, nodeIds, context, ["groups", index, "memberNodeIds"], "group node");
  }
  for (const [index, view] of graph.views.entries()) {
    uniqueList(view.lanes, context, ["views", index, "lanes"]);
    uniqueList(view.nodeIds, context, ["views", index, "nodeIds"]);
    uniqueList(view.edgeIds, context, ["views", index, "edgeIds"]);
    uniqueList(view.groupIds, context, ["views", index, "groupIds"]);
    validateReferences(view.nodeIds, nodeIds, context, ["views", index, "nodeIds"], "view node");
    validateReferences(view.edgeIds, edgeIds, context, ["views", index, "edgeIds"], "view edge");
    validateReferences(view.groupIds, groupIds, context, ["views", index, "groupIds"], "view group");
    if (view.layoutHint?.preferredGroupId && !groupIds.has(view.layoutHint.preferredGroupId)) {
      issue(context, ["views", index, "layoutHint", "preferredGroupId"], `Unknown preferred group reference: ${view.layoutHint.preferredGroupId}`);
    }
    const visibleNodes = new Set(view.nodeIds);
    const visibleLanes = new Set(view.lanes);
    for (const nodeId of view.nodeIds) {
      const node = graph.nodes.find(({ id }) => id === nodeId);
      if (node && !visibleLanes.has(node.lane)) {
        issue(context, ["views", index, "lanes"], `View omits the lane for node ${nodeId}`);
      }
    }
    for (const edgeId of view.edgeIds) {
      const edge = graph.edges.find(({ id }) => id === edgeId);
      if (edge && (!visibleNodes.has(edge.from) || !visibleNodes.has(edge.to))) {
        issue(context, ["views", index, "edgeIds"], `View edge ${edgeId} has an endpoint absent from the view`);
      }
    }
  }
}

const VisualGraphBaseSchema = z.object({
  views: z.array(VisualViewSchema), nodes: z.array(VisualNodeSchema),
  edges: z.array(VisualEdgeSchema), groups: z.array(VisualGroupSchema)
});

function validateVisualGuidance(guidance: z.infer<typeof RagVisualGuidanceBaseSchema>, context: z.RefinementCtx): void {
  const alternativeIds = uniqueIds(guidance.alternatives, "alternatives", context);
  uniqueValues(guidance.alternatives, "role", "alternatives", context);
  uniqueIds(guidance.walkthroughs, "walkthroughs", context);
  uniqueValues(guidance.walkthroughs, "scenario", "walkthroughs", context);
  uniqueIds(guidance.comparisons, "comparisons", context);
  uniqueIds(guidance.legend.entries, "legend.entries", context);

  const recommended = guidance.alternatives.find(({ id }) => id === guidance.recommendedAlternativeId);
  if (!recommended) issue(context, ["recommendedAlternativeId"], "Recommended alternative ID is unknown");
  else if (recommended.role !== "recommended") issue(context, ["recommendedAlternativeId"], "Recommended alternative must have the recommended role");
  if (guidance.alternatives.filter(({ role }) => role === "recommended").length !== 1) {
    issue(context, ["alternatives"], "Visual guidance requires exactly one recommended alternative");
  }

  const graphByAlternative = new Map(guidance.alternatives.map((alternative) => [alternative.id, alternative.graph]));
  for (const [index, walkthrough] of guidance.walkthroughs.entries()) {
    const graph = graphByAlternative.get(walkthrough.alternativeId);
    if (!graph) {
      issue(context, ["walkthroughs", index, "alternativeId"], "Walkthrough references an unknown alternative");
      continue;
    }
    const nodeIds = new Set(graph.nodes.map(({ id }) => id));
    const edgeIds = new Set(graph.edges.map(({ id }) => id));
    uniqueIds(walkthrough.steps, `walkthroughs.${index}.steps`, context);
    uniqueValues(walkthrough.steps, "order", `walkthroughs.${index}.steps`, context);
    const orders = walkthrough.steps.map(({ order }) => order).sort((left, right) => left - right);
    if (orders.some((order, orderIndex) => order !== orderIndex + 1)) {
      issue(context, ["walkthroughs", index, "steps"], "Walkthrough step order must be contiguous and start at 1");
    }
    for (const [stepIndex, step] of walkthrough.steps.entries()) {
      validateReferences(step.nodeIds, nodeIds, context, ["walkthroughs", index, "steps", stepIndex, "nodeIds"], "walkthrough node");
      validateReferences(step.edgeIds, edgeIds, context, ["walkthroughs", index, "steps", stepIndex, "edgeIds"], "walkthrough edge");
      const activeNodes = new Set(step.nodeIds);
      for (const edgeId of step.edgeIds) {
        const edge = graph.edges.find(({ id }) => id === edgeId);
        if (edge && (!activeNodes.has(edge.from) || !activeNodes.has(edge.to))) {
          issue(context, ["walkthroughs", index, "steps", stepIndex, "edgeIds"], `Walkthrough edge ${edgeId} has an endpoint absent from the step`);
        }
      }
    }
  }
  for (const [index, comparison] of guidance.comparisons.entries()) {
    if (!alternativeIds.has(comparison.fromAlternativeId)) issue(context, ["comparisons", index, "fromAlternativeId"], "Comparison references an unknown alternative");
    if (!alternativeIds.has(comparison.toAlternativeId)) issue(context, ["comparisons", index, "toAlternativeId"], "Comparison references an unknown alternative");
    uniqueIds(comparison.changes, `comparisons.${index}.changes`, context);
    const fromGraph = graphByAlternative.get(comparison.fromAlternativeId);
    const toGraph = graphByAlternative.get(comparison.toAlternativeId);
    if (fromGraph && toGraph) {
      for (const [changeIndex, change] of comparison.changes.entries()) {
        const inFrom = graphSubjectIds(fromGraph, change.subjectKind).has(change.subjectId);
        const inTo = graphSubjectIds(toGraph, change.subjectKind).has(change.subjectId);
        const valid = change.change === "added" ? inTo
          : change.change === "removed" ? inFrom
            : inFrom && inTo;
        if (!valid) issue(context, ["comparisons", index, "changes", changeIndex, "subjectId"], `Comparison subject is inconsistent with ${change.change}`);
      }
    }
  }
}

const RagVisualGuidanceBaseSchema = z.object({
  recommendedAlternativeId: StableIdSchema,
  legend: VisualLegendSchema,
  alternatives: z.array(VisualAlternativeSchema),
  walkthroughs: z.array(VisualWalkthroughSchema),
  comparisons: z.array(VisualComparisonSchema)
});

function uniqueIds<T extends { id: string }>(items: T[], path: string, context: z.RefinementCtx): Set<string> {
  const ids = new Set<string>();
  for (const [index, item] of items.entries()) {
    if (ids.has(item.id)) issue(context, [...path.split("."), index, "id"], `Duplicate stable ID: ${item.id}`);
    ids.add(item.id);
  }
  return ids;
}

function uniqueValues<T, K extends keyof T>(items: T[], key: K, path: string, context: z.RefinementCtx): void {
  const values = new Set<T[K]>();
  for (const [index, item] of items.entries()) {
    if (values.has(item[key])) issue(context, [...path.split("."), index, String(key)], `Duplicate ${String(key)}: ${String(item[key])}`);
    values.add(item[key]);
  }
}

function uniqueList(values: string[], context: z.RefinementCtx, path: (string | number)[]): void {
  if (new Set(values).size !== values.length) issue(context, path, "List values must be unique");
}

function validateReferences(values: string[], known: Set<string>, context: z.RefinementCtx, path: (string | number)[], kind: string): void {
  for (const value of values) if (!known.has(value)) issue(context, path, `Unknown ${kind} reference: ${value}`);
}

function graphSubjectIds(
  graph: z.infer<typeof VisualGraphBaseSchema>,
  subjectKind: z.infer<typeof VisualComparisonChangeSchema>["subjectKind"]
): Set<string> {
  if (subjectKind === "node") return new Set(graph.nodes.map(({ id }) => id));
  if (subjectKind === "edge") return new Set(graph.edges.map(({ id }) => id));
  if (subjectKind === "group") return new Set(graph.groups.map(({ id }) => id));
  return new Set([
    ...graph.nodes.flatMap(({ properties }) => properties.map(({ id }) => id)),
    ...graph.edges.flatMap(({ properties }) => properties.map(({ id }) => id)),
    ...graph.groups.flatMap(({ properties }) => properties.map(({ id }) => id))
  ]);
}

function issue(context: z.RefinementCtx, path: (string | number)[], message: string): void {
  context.addIssue({ code: z.ZodIssueCode.custom, path, message });
}

export type VisualViewKind = z.infer<typeof VisualViewKindSchema>;
export type VisualLane = z.infer<typeof VisualLaneSchema>;
export type VisualNodeKind = z.infer<typeof VisualNodeKindSchema>;
export type VisualGroupKind = z.infer<typeof VisualGroupKindSchema>;
export type VisualWalkthroughScenario = z.infer<typeof VisualWalkthroughScenarioSchema>;
export type VisualWalkthroughBehavior = z.infer<typeof VisualWalkthroughBehaviorSchema>;
export type VisualAlternativeRole = z.infer<typeof VisualAlternativeRoleSchema>;
export type VisualComparisonChangeKind = z.infer<typeof VisualComparisonChangeKindSchema>;
export type VisualProperty = z.infer<typeof VisualPropertySchema>;
export type VisualLayoutHint = z.infer<typeof VisualLayoutHintSchema>;
export type VisualNode = z.infer<typeof VisualNodeSchema>;
export type VisualEdge = z.infer<typeof VisualEdgeSchema>;
export type VisualGroup = z.infer<typeof VisualGroupSchema>;
export type VisualView = z.infer<typeof VisualViewSchema>;
export type VisualLegendEntry = z.infer<typeof VisualLegendEntrySchema>;
export type VisualLegend = z.infer<typeof VisualLegendSchema>;
export type VisualClaimStatus = z.infer<typeof VisualClaimStatusSchema>;
export type VisualGraph = z.infer<typeof VisualGraphSchema>;
export type VisualHardRequirementStatus = z.infer<typeof VisualHardRequirementStatusSchema>;
export type VisualTradeOff = z.infer<typeof VisualTradeOffSchema>;
export type VisualValidationExperiment = z.infer<typeof VisualValidationExperimentSchema>;
export type VisualAlternative = z.infer<typeof VisualAlternativeSchema>;
export type VisualWalkthroughStep = z.infer<typeof VisualWalkthroughStepSchema>;
export type VisualWalkthrough = z.infer<typeof VisualWalkthroughSchema>;
export type VisualComparisonChange = z.infer<typeof VisualComparisonChangeSchema>;
export type VisualComparison = z.infer<typeof VisualComparisonSchema>;
export type RagVisualGuidance = z.infer<typeof RagVisualGuidanceSchema>;
