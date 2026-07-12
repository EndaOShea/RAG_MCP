import type { CompositionalArchitecturePlan } from "../../../schemas/architecture.js";
import type {
  BlueprintDisposition,
  BlueprintProvenance,
  ImplementationBlueprint,
  SemanticGraphNode,
  SemanticImplementationGraph
} from "../../../schemas/blueprint.js";
import type { RagEvaluationPlan } from "../../../schemas/evaluation.js";
import type { KnowledgeBase } from "../../../schemas/knowledge.js";
import type {
  VisualEdge,
  VisualGraph,
  VisualGroup,
  VisualGroupKind,
  VisualLane,
  VisualNode,
  VisualNodeKind,
  VisualView,
  VisualViewKind
} from "../../../schemas/visualization.js";
import type { SpecificationAnalysis } from "../specification.js";

export interface VisualizationContext {
  analysis: SpecificationAnalysis;
  architecture: CompositionalArchitecturePlan;
  blueprint: ImplementationBlueprint;
  semanticGraph: SemanticImplementationGraph;
  evaluation: RagEvaluationPlan;
  knowledgeBase: KnowledgeBase;
}

export type VisualGraphElements = Pick<VisualGraph, "nodes" | "edges" | "groups">;

const laneOrder: VisualLane[] = ["ingestion", "query", "governance", "operations"];
const nodeKindOrder: VisualNodeKind[] = [
  "source", "record", "store", "index", "cache", "external-dependency",
  "receiver", "parser", "normalizer", "chunker", "embedder", "quality-gate", "publisher",
  "api", "query-transformer", "retriever", "fusion", "reranker", "deduplicator",
  "context-builder", "generator", "citation-checker", "identity-provider", "policy-enforcer",
  "audit-sink", "trust-boundary", "tenant-boundary", "queue", "worker", "observer",
  "lifecycle-controller", "validation-gate", "decision", "outcome"
];
const relationshipOrder: VisualEdge["relationship"][] = [
  "requires", "feeds", "enforces", "observes", "invalidates", "filters", "publishes-to", "fallback-to"
];
const groupKindOrder: VisualGroupKind[] = [
  "service-boundary", "index-set", "tenant-boundary", "trust-boundary", "cache-boundary", "external-system"
];

export function buildVisualGraphElements(context: VisualizationContext): VisualGraphElements {
  const nodes = context.semanticGraph.nodes.map((node) => visualNode(node, context));
  nodes.push(...validationNodes(context));
  const nodeIds = new Set(nodes.map(({ id }) => id));
  const edges = context.semanticGraph.edges.map((edge): VisualEdge => ({
    id: visualEdgeId(edge.relationship, edge.from, edge.to),
    from: edge.from,
    to: edge.to,
    relationship: edge.relationship,
    label: relationLabel(edge.relationship),
    disposition: edge.disposition,
    summary: clip(`${labelForNode(edge.from, nodes)} ${relationLabel(edge.relationship).toLowerCase()} ${labelForNode(edge.to, nodes)}.`, 500),
    reason: rationale(edge.provenance),
    configuration: edge.condition ? { condition: clip(edge.condition, 500) } : {},
    properties: [],
    ...(edge.condition ? { condition: clip(edge.condition, 500) } : {}),
    provenance: edge.provenance
  }));
  edges.push(...validationEdges(context, nodeIds));
  const groups = buildGroups(context, nodes);
  return normalizeElements({ nodes, edges, groups });
}

export function createView(
  kind: VisualViewKind,
  label: string,
  summary: string,
  reason: string,
  requestedNodeIds: Iterable<string>,
  graph: VisualGraphElements,
  provenance: BlueprintProvenance[],
  layoutDirection: "left-to-right" | "top-to-bottom" = "left-to-right"
): VisualView {
  const knownNodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const nodeIds = [...new Set(requestedNodeIds)].filter((id) => knownNodes.has(id));
  const visible = new Set(nodeIds);
  const edgeIds = graph.edges
    .filter(({ from, to }) => visible.has(from) && visible.has(to))
    .map(({ id }) => id);
  const groupIds = graph.groups
    .filter(({ memberNodeIds }) => memberNodeIds.every((id) => visible.has(id)))
    .map(({ id }) => id);
  const lanes = laneOrder.filter((lane) => nodeIds.some((id) => knownNodes.get(id)?.lane === lane));
  return {
    id: `view:${kind}`,
    kind,
    label,
    summary,
    reason,
    lanes,
    nodeIds: sortNodeIds(nodeIds, knownNodes),
    edgeIds,
    groupIds,
    layoutHint: { direction: layoutDirection, importance: kind === "system" ? "primary" : "supporting" },
    provenance
  };
}

export function oneHopNodeIds(
  seedIds: Iterable<string>,
  graph: VisualGraphElements,
  includeEdge: (edge: VisualEdge, seed: Set<string>) => boolean
): string[] {
  const selected = new Set(seedIds);
  const seed = new Set(selected);
  for (const edge of graph.edges) {
    if (!includeEdge(edge, seed)) continue;
    if (seed.has(edge.from) || seed.has(edge.to)) {
      selected.add(edge.from);
      selected.add(edge.to);
    }
  }
  return [...selected];
}

export function viewProvenance(id: string, rationaleText: string): BlueprintProvenance[] {
  return [{ sourceType: "policy-default", sourceId: id, rationale: rationaleText }];
}

export function normalizeViews(views: VisualView[]): VisualView[] {
  const order: VisualViewKind[] = ["system", "ingestion", "query", "deployment", "lifecycle", "validation"];
  return [...views].sort((left, right) => order.indexOf(left.kind) - order.indexOf(right.kind) || left.id.localeCompare(right.id));
}

function visualNode(node: SemanticGraphNode, context: VisualizationContext): VisualNode {
  const configuration = configurationForNode(node, context);
  return {
    id: node.id,
    sourceId: stableSourceId(node.sourceId),
    label: humanLabel(node),
    kind: visualNodeKind(node, context),
    lane: visualLane(node),
    disposition: node.disposition,
    summary: clip(node.name, 500),
    reason: rationale(node.provenance),
    configuration,
    properties: [],
    provenance: node.provenance
  };
}

function visualNodeKind(node: SemanticGraphNode, context: VisualizationContext): VisualNodeKind {
  const direct: Partial<Record<SemanticGraphNode["kind"], VisualNodeKind>> = {
    parser: "parser", normalizer: "normalizer", chunker: "chunker", embedder: "embedder",
    "quality-gate": "quality-gate", publisher: "publisher", record: "record", index: "index",
    observability: "observer", lifecycle: "lifecycle-controller", outcome: "outcome"
  };
  if (direct[node.kind]) return direct[node.kind]!;
  if (node.kind === "artifact") return node.id === "artifact:source" ? "source" : "store";
  if (node.kind === "ingestion-step") return node.sourceId === "receive-source" ? "receiver" : "worker";
  if (node.kind === "retrieval-stage") return retrievalKind(node.sourceId);
  if (node.kind === "policy") return policyKind(node.id);
  if (node.kind === "service") {
    const service = context.blueprint.deployment.services.find(({ id }) => id === node.sourceId);
    if (service?.kind === "queue") return "queue";
    if (service?.kind === "worker") return "worker";
    if (service?.kind === "index") return "index";
    if (service?.kind === "cache") return "cache";
    if (service?.kind === "policy-engine") return "policy-enforcer";
    return node.sourceId === "query-api" ? "api" : "store";
  }
  if (node.kind === "component") return componentKind(node.sourceId, node.layer);
  return "decision";
}

function retrievalKind(id: string): VisualNodeKind {
  if (id === "authorize-query") return "identity-provider";
  if (id === "normalize-query") return "query-transformer";
  if (id === "retrieve-candidates") return "retriever";
  if (id === "fuse-candidates") return "fusion";
  if (id === "rerank") return "reranker";
  if (id === "deduplicate") return "deduplicator";
  return "context-builder";
}

function policyKind(id: string): VisualNodeKind {
  if (id.includes(":grounded-answer")) return "generator";
  if (id.includes(":citations")) return "citation-checker";
  if (id.includes(":abstention") || id.includes(":source-conflict")) return "decision";
  return "policy-enforcer";
}

function componentKind(id: string, layer: string): VisualNodeKind {
  if (layer === "mandatory-control") return id === "audit-control" ? "audit-sink" : "policy-enforcer";
  if (layer === "retrieval-foundation") return "retriever";
  if (layer === "context-construction") return "context-builder";
  if (layer === "query-enhancement") return id === "reranking-enhancement" ? "reranker" : "query-transformer";
  if (layer === "generation-policy") return id === "citation-policy" ? "citation-checker" : "policy-enforcer";
  return "observer";
}

function visualLane(node: SemanticGraphNode): VisualLane {
  if (node.layer === "ingestion") return "ingestion";
  if (node.layer === "governance" || node.layer === "mandatory-control") return "governance";
  if (["operations", "deployment", "lifecycle"].includes(node.layer)) return "operations";
  return "query";
}

function configurationForNode(node: SemanticGraphNode, context: VisualizationContext): VisualNode["configuration"] {
  const configuration: VisualNode["configuration"] = { ...(node.configuration ?? {}) };
  const sourceId = node.sourceId;
  if (node.kind === "component") {
    const component = [...context.architecture.mandatory, ...context.architecture.recommended].find(({ id }) => id === sourceId);
    if (component) {
      configuration.layer = component.layer;
      configuration.classification = component.classification;
      configuration.implementationConsequences = strings(component.implementationConsequences);
    }
  }
  const ingestion = context.blueprint.ingestion.dag.find(({ id }) => id === sourceId);
  if (ingestion) Object.assign(configuration, {
    order: ingestion.order, inputs: strings(ingestion.inputs), outputs: strings(ingestion.outputs),
    qualityGates: strings(ingestion.qualityGates), failureAction: clip(ingestion.failureAction, 500)
  });
  const record = context.blueprint.ingestion.records.find(({ id }) => id === sourceId);
  if (record) Object.assign(configuration, {
    fields: strings(record.fields.map(({ name }) => name)), stableIdPolicy: clip(record.stableIdPolicy, 500),
    versionPolicy: clip(record.versionPolicy, 500)
  });
  const service = context.blueprint.deployment.services.find(({ id }) => id === sourceId);
  if (service) Object.assign(configuration, { serviceKind: service.kind, deployment: clip(service.deployment, 500) });
  const observability = context.blueprint.observability.find(({ id }) => id === sourceId);
  if (observability) Object.assign(configuration, {
    signals: strings(observability.signals), measures: strings(observability.measures), alertCategory: observability.alertCategory
  });
  const lifecycle = context.blueprint.lifecycle.find(({ id }) => id === sourceId);
  if (lifecycle) Object.assign(configuration, { procedure: clip(lifecycle.procedure, 500), rollback: clip(lifecycle.rollback, 500) });
  const policy = allPolicies(context.blueprint).find(({ id }) => id === sourceId);
  if (policy) Object.assign(configuration, { policy: clip(policy.policy, 500), fallback: clip(policy.fallback, 500) });
  return boundedConfiguration(configuration);
}

function validationNodes(context: VisualizationContext): VisualNode[] {
  const nodes: VisualNode[] = [];
  for (const target of context.evaluation.targets) nodes.push({
    id: targetNodeId(target.concern, target.metric), sourceId: stableSourceId(`${target.concern}-${target.metric}`),
    label: `${title(target.concern)}: ${title(target.metric)}`, kind: "validation-gate", lane: "operations",
    disposition: target.gateType === "release-gate" ? "required" : "recommended-default",
    summary: `Validate ${target.metric} ${target.operator} ${target.threshold} ${target.unit}.`,
    reason: rationale(target.provenance), configuration: {
      concern: target.concern, metric: target.metric, operator: target.operator,
      threshold: target.threshold, unit: target.unit, gateType: target.gateType
    }, properties: [], provenance: target.provenance
  });
  for (const slice of context.evaluation.testSlices) nodes.push({
    id: `validation:slice:${slice.id}`, sourceId: stableSourceId(slice.id), label: title(slice.id),
    kind: "validation-gate", lane: "operations", disposition: "required", summary: clip(slice.purpose, 500),
    reason: rationale(slice.provenance), configuration: boundedConfiguration({
      category: slice.category, ...(slice.minimumCases !== undefined ? { minimumCases: slice.minimumCases } : {}),
      composition: strings(slice.composition), positiveFixture: clip(slice.positiveFixture, 500),
      negativeFixture: clip(slice.negativeFixture, 500)
    }), properties: [], provenance: slice.provenance
  });
  for (const experiment of context.evaluation.experiments) nodes.push({
    id: `validation:experiment:${experiment.id}`, sourceId: stableSourceId(experiment.id), label: title(experiment.decisionId),
    kind: "validation-gate", lane: "operations", disposition: "recommended-default",
    summary: clip(experiment.successCriterion, 500), reason: rationale(experiment.provenance),
    configuration: boundedConfiguration({
      baseline: clip(experiment.baseline, 500), candidate: clip(experiment.candidate, 500),
      successMetrics: strings(experiment.successMetrics), guardrails: strings(experiment.guardrails),
      rollbackCondition: clip(experiment.rollbackCondition, 500), removalDecision: clip(experiment.removalDecision, 500)
    }), properties: [], provenance: experiment.provenance
  });
  for (const decision of context.blueprint.openDecisions) nodes.push({
    id: `decision:${decision.id}`, sourceId: stableSourceId(decision.id), label: title(decision.id),
    kind: "decision", lane: "operations", disposition: "unresolved", summary: clip(decision.question, 500),
    reason: clip(decision.impact, 1_500), configuration: { options: strings(decision.options) },
    properties: [], provenance: decision.provenance
  });
  return nodes;
}

function validationEdges(context: VisualizationContext, nodeIds: Set<string>): VisualEdge[] {
  const edges: VisualEdge[] = [];
  const add = (from: string, to: string, provenance: BlueprintProvenance[], summary: string, disposition: BlueprintDisposition = "recommended-default") => {
    if (!nodeIds.has(from) || !nodeIds.has(to)) return;
    edges.push({
      id: visualEdgeId("observes", from, to), from, to, relationship: "observes", label: "Observes",
      disposition, summary: clip(summary, 500), reason: rationale(provenance),
      configuration: {}, properties: [], provenance
    });
  };
  const observerByConcern: Record<string, string> = {
    retrieval: "observability:retrieval-quality", answer: "observability:retrieval-quality",
    citation: "observability:retrieval-quality", abstention: "observability:retrieval-quality",
    leakage: "observability:authorization", latency: "observability:request-path",
    throughput: "observability:capacity", cost: "observability:capacity",
    freshness: "observability:ingestion-freshness"
  };
  for (const target of context.evaluation.targets) {
    add(
      targetNodeId(target.concern, target.metric), observerByConcern[target.concern], target.provenance,
      `The ${target.metric} ${target.gateType} is measured by the ${target.concern} observability contract.`,
      target.gateType === "release-gate" ? "required" : "recommended-default"
    );
  }
  for (const experiment of context.evaluation.experiments) {
    add(`validation:experiment:${experiment.id}`, `component:${experiment.decisionId}`, experiment.provenance, `The experiment validates the ${experiment.decisionId} decision.`);
  }
  for (const slice of context.evaluation.testSlices) {
    for (const controlId of slice.validatesControlIds) {
      add(`validation:slice:${slice.id}`, `component:${controlId}`, slice.provenance, `The ${slice.id} slice validates ${controlId}.`);
    }
  }
  return edges;
}

function buildGroups(context: VisualizationContext, nodes: VisualNode[]): VisualGroup[] {
  const provenance = viewProvenance("visual-group-boundaries-v0.1", "Groups expose deployment and policy boundaries without changing graph semantics.");
  const groups: VisualGroup[] = [];
  const add = (id: string, kind: VisualGroupKind, label: string, summary: string, members: string[], disposition: BlueprintDisposition = "required") => {
    if (members.length === 0) return;
    groups.push({ id, kind, label, memberNodeIds: [...new Set(members)].sort(), disposition, summary, reason: rationale(provenance), configuration: {}, properties: [], provenance });
  };
  const serviceIds = nodes.filter(({ id }) => id.startsWith("service:")).map(({ id }) => id);
  const indexIds = nodes.filter(({ kind }) => kind === "index").map(({ id }) => id);
  const cacheIds = nodes.filter(({ kind }) => kind === "cache").map(({ id }) => id);
  add("group:services", "service-boundary", "Application services", context.blueprint.deployment.topology, serviceIds);
  add("group:indexes", "index-set", "Versioned indexes", "Indexes are published and rolled back as compatible versions.", indexIds);
  add("group:caches", "cache-boundary", "Versioned caches", "Cache entries remain identity-, policy-, and source-version scoped.", cacheIds, cacheIds.some((id) => nodes.find((node) => node.id === id)?.disposition === "required") ? "required" : "optional");
  const securityMembers = nodes.filter(({ id }) => id.startsWith("policy:authorization:") || id === "service:policy-enforcer" || id.startsWith("index:") || id === "service:response-cache").map(({ id }) => id);
  if (context.analysis.normalized.security?.tenancyModel) add("group:tenant-boundary", "tenant-boundary", "Tenant boundary", "Tenant identity and policy scope every retriever, index, cache, and citation.", securityMembers);
  if (context.architecture.mandatory.some(({ id }) => ["permissioned-rag", "local-execution-control", "residency-control"].includes(id))) {
    add("group:trust-boundary", "trust-boundary", "Trust boundary", "Required security and locality controls are enforced inside this boundary.", securityMembers);
  }
  const sourceIds = nodes.filter(({ kind }) => kind === "source" || kind === "external-dependency").map(({ id }) => id);
  add("group:external-sources", "external-system", "External sources", "Caller-governed source systems provide versioned ingestion inputs.", sourceIds);
  return groups;
}

function allPolicies(blueprint: ImplementationBlueprint) {
  return [
    blueprint.ingestion.lineagePolicy, blueprint.ingestion.deletionPolicy, blueprint.ingestion.failedDocumentPolicy,
    blueprint.retrieval.fusionMethod, blueprint.retrieval.deduplication, blueprint.retrieval.contextBudget,
    ...blueprint.authorization.enforcementPoints, ...blueprint.freshness.policies, ...blueprint.generation.policies,
    ...blueprint.caching.policies
  ];
}

function normalizeElements(elements: VisualGraphElements): VisualGraphElements {
  const nodes = [...new Map(elements.nodes.map((node) => [node.id, node])).values()].sort((left, right) =>
    laneOrder.indexOf(left.lane) - laneOrder.indexOf(right.lane) ||
    nodeKindOrder.indexOf(left.kind) - nodeKindOrder.indexOf(right.kind) || left.id.localeCompare(right.id)
  );
  const nodeIndex = new Map(nodes.map((node, index) => [node.id, index]));
  const edges = [...new Map(elements.edges.map((edge) => [edge.id, edge])).values()].sort((left, right) =>
    (nodeIndex.get(left.from) ?? Number.MAX_SAFE_INTEGER) - (nodeIndex.get(right.from) ?? Number.MAX_SAFE_INTEGER) ||
    (nodeIndex.get(left.to) ?? Number.MAX_SAFE_INTEGER) - (nodeIndex.get(right.to) ?? Number.MAX_SAFE_INTEGER) ||
    relationshipOrder.indexOf(left.relationship) - relationshipOrder.indexOf(right.relationship) || left.id.localeCompare(right.id)
  );
  const groups = [...new Map(elements.groups.map((group) => [group.id, group])).values()].sort((left, right) =>
    groupKindOrder.indexOf(left.kind) - groupKindOrder.indexOf(right.kind) || left.id.localeCompare(right.id)
  );
  return { nodes, edges, groups };
}

function sortNodeIds(ids: string[], nodes: Map<string, VisualNode>): string[] {
  return [...ids].sort((leftId, rightId) => {
    const left = nodes.get(leftId)!;
    const right = nodes.get(rightId)!;
    return laneOrder.indexOf(left.lane) - laneOrder.indexOf(right.lane) ||
      nodeKindOrder.indexOf(left.kind) - nodeKindOrder.indexOf(right.kind) || left.id.localeCompare(right.id);
  });
}

function visualEdgeId(relationship: VisualEdge["relationship"], from: string, to: string): string {
  return `edge:${relationship}:${from}:${to}`;
}

function targetNodeId(concern: string, metric: string): string { return `validation:target:${stableSourceId(`${concern}-${metric}`)}`; }
function stableSourceId(value: string): string { return value.toLowerCase().replace(/[^a-z0-9._:/-]+/g, "-").replace(/^-+|-+$/g, "") || "unknown"; }
function relationLabel(value: string): string { return title(value); }
function title(value: string): string { return value.split(/[-_:]+/).filter(Boolean).map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join(" "); }
function humanLabel(node: SemanticGraphNode): string { return node.name.length <= 120 && node.name.split(/\s+/).length <= 14 ? node.name : title(node.sourceId); }
function labelForNode(id: string, nodes: VisualNode[]): string { return nodes.find((node) => node.id === id)?.label ?? title(id); }
function rationale(provenance: BlueprintProvenance[]): string { return clip(provenance.map(({ rationale: text }) => text).join(" "), 1_500); }
function clip(value: string, maximum: number): string { return value.length <= maximum ? value : `${value.slice(0, maximum - 1).trimEnd()}…`; }
function strings(values: readonly string[]): string[] { return values.slice(0, 50).map((value) => clip(value, 200)); }

function boundedConfiguration(configuration: VisualNode["configuration"]): VisualNode["configuration"] {
  return Object.fromEntries(Object.entries(configuration).slice(0, 50).map(([key, value]) => [key,
    typeof value === "string" ? clip(value, 500) : Array.isArray(value) ? strings(value) : value
  ]));
}
