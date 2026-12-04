import type { CompositionalArchitecturePlan } from "../../schemas/architecture.js";
import type { ImplementationBlueprint, SemanticImplementationGraph } from "../../schemas/blueprint.js";
import type { KnowledgeBase, ScaleRange } from "../../schemas/knowledge.js";
import { indexFreeFoundationIds } from "./planner/foundations.js";

const generalScaleBands = ["tiny-local", "small-business", "mid-market", "large-enterprise", "web-scale"];

export function assertKnowledgeIntegrity(kb: KnowledgeBase): void {
  const failures: string[] = [];
  checkScaleBands(kb, failures);
  checkComponentRelationships(kb, failures);
  checkCapabilities(kb, failures);
  checkRules(kb, failures);
  checkEvidence(kb, failures);
  checkDiagnosticMetrics(kb, failures);
  checkBlueprintDefaults(kb, failures);
  checkUsage(kb, failures);
  checkIndexFreeFoundations(kb, failures);
  if (failures.length) throw new Error(`Knowledge integrity failures: ${failures.join("; ")}`);
}

const semanticFlowRelationships = new Set(["feeds", "filters", "publishes-to", "fallback-to"]);

export function assertSemanticImplementationGraphIntegrity(
  graph: SemanticImplementationGraph,
  architecture: CompositionalArchitecturePlan,
  blueprint: ImplementationBlueprint
): void {
  const failures: string[] = [];
  const nodeIds = new Set(graph.nodes.map(({ id }) => id));
  const incident = new Set(graph.edges.flatMap(({ from, to }) => [from, to]));
  for (const node of graph.nodes) if (!incident.has(node.id)) failures.push(`semantic node "${node.id}" is isolated`);

  const requiredNodes = [
    ...architecture.selectedComponentIds.map((id) => `component:${id}`),
    ...blueprint.ingestion.dag.map(({ id }) => `ingestion:${id}`),
    ...blueprint.indexes.map(({ id }) => `index:${id}`),
    ...blueprint.retrieval.stages.map(({ id }) => `retrieval:${id}`),
    ...blueprint.deployment.services.map(({ id }) => `service:${id}`),
    ...blueprint.observability.map(({ id }) => `observability:${id}`),
    ...blueprint.lifecycle.map(({ id }) => `lifecycle:${id}`)
  ];
  for (const id of requiredNodes) if (!nodeIds.has(id)) failures.push(`semantic graph omits required blueprint node "${id}"`);

  for (const control of architecture.mandatory) {
    const id = `component:${control.id}`;
    const enforcement = graph.edges.some((edge) => edge.from === id && ["enforces", "observes"].includes(edge.relationship));
    if (!enforcement) failures.push(`mandatory control "${control.id}" has no semantic enforcement point`);
  }

  const flowEdges = graph.edges.filter(({ relationship }) => semanticFlowRelationships.has(relationship));
  const outgoing = new Map<string, typeof flowEdges>();
  for (const edge of flowEdges) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (nodeId: string): void => {
    if (visiting.has(nodeId)) {
      failures.push(`semantic flow contains an unmarked cycle at "${nodeId}"`);
      return;
    }
    if (visited.has(nodeId)) return;
    visiting.add(nodeId);
    for (const edge of outgoing.get(nodeId) ?? []) {
      if (!edge.loop) visit(edge.to);
    }
    visiting.delete(nodeId);
    visited.add(nodeId);
  };
  for (const node of graph.nodes) visit(node.id);

  for (const path of graph.requestPaths) {
    const terminals = new Set(path.terminalNodeIds);
    const reachable = new Set<string>();
    const pending = [path.entryNodeId];
    while (pending.length > 0) {
      const current = pending.pop()!;
      if (reachable.has(current)) continue;
      reachable.add(current);
      for (const edge of outgoing.get(current) ?? []) pending.push(edge.to);
    }
    for (const nodeId of reachable) {
      const next = outgoing.get(nodeId) ?? [];
      if (next.length === 0 && !terminals.has(nodeId)) failures.push(`request path "${path.id}" terminates at unapproved node "${nodeId}"`);
    }
    for (const terminal of terminals) if (!reachable.has(terminal)) failures.push(`request path "${path.id}" cannot reach terminal "${terminal}"`);
  }

  if (failures.length) throw new Error(`Semantic graph integrity failures: ${[...new Set(failures)].join("; ")}`);
}

// Problem guides reference evaluation metrics by catalog ID. A qualified variant of a catalog metric maps to its ID here.
const diagnosticMetricAliases: Record<string, string> = {
  "recall-k-on-current-source-test-set": "recall-at-k"
};

// Operational diagnostics that guides may name but that have no evaluation-metric catalog entry.
const operationalDiagnosticMetrics = new Set([
  "answer-exact-match-for-table-qa", "stale-citation-rate", "permission-filter-recall", "permission-filtered-recall",
  "audit-coverage", "unique-source-count-in-top-k", "duplicate-chunk-rate", "unsupported-answer-rate",
  "reranker-candidate-count", "empty-result-rate"
]);

function checkDiagnosticMetrics(kb: KnowledgeBase, failures: string[]): void {
  const metricIds = new Set(kb.evaluationMetrics.map(({ id }) => id));
  for (const guide of kb.problemGuides) {
    for (const metric of guide.metrics) {
      const normalized = metric.trim().toLowerCase().replace(/@/g, "-").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const canonical = diagnosticMetricAliases[normalized] ?? normalized;
      if (!metricIds.has(canonical) && !operationalDiagnosticMetrics.has(canonical)) failures.push(`problem guide "${guide.id}" references unknown diagnostic metric "${metric}"`);
    }
  }
}

function checkBlueprintDefaults(kb: KnowledgeBase, failures: string[]): void {
  const componentIds = new Set(kb.architectureComponents.map(({ id }) => id));
  for (const id of ["citation-policy", "abstention-policy", "operations-baseline"]) {
    if (!componentIds.has(id)) failures.push(`blueprint default references missing component "${id}"`);
  }
}

function checkRules(kb: KnowledgeBase, failures: string[]): void {
  for (const rule of kb.decisionRules) {
    const bounds = { minimum: 0, maximum: Number.POSITIVE_INFINITY };
    for (const condition of rule.when.all) {
      if (condition.field !== "documentCount") continue;
      if (condition.operator === "gte") bounds.minimum = Math.max(bounds.minimum, condition.value);
      if (condition.operator === "lte") bounds.maximum = Math.min(bounds.maximum, condition.value);
    }
    if (bounds.minimum > bounds.maximum) failures.push(`decision rule "${rule.id}" is unreachable because its document-count requirements are impossible`);
    const recommendations = new Set(rule.recommend);
    for (const id of rule.avoid) if (recommendations.has(id)) failures.push(`decision rule "${rule.id}" both recommends and avoids "${id}"`);
  }
}

function checkEvidence(kb: KnowledgeBase, failures: string[]): void {
  const highImpact = kb.ragPatterns.filter((pattern) =>
    pattern.complexity === "very_high" || /security|permission|scale|federat|graph/i.test(`${pattern.name} ${pattern.summary} ${pattern.decisionGuidance}`)
  );
  for (const pattern of highImpact) {
    if (!pattern.citations.some((citation) => citation.evidenceType !== "operational-judgment")) {
      failures.push(`high-impact RAG pattern "${pattern.id}" requires evidence beyond operational judgment`);
    }
  }
}

function checkScaleBands(kb: KnowledgeBase, failures: string[]): void {
  const ordered = generalScaleBands
    .map((id) => kb.scaleBands.find((band) => band.id === id))
    .filter((band): band is KnowledgeBase["scaleBands"][number] => Boolean(band));
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    checkBoundary(previous.id, current.id, "documents", previous.documentRange.maxDocuments, current.documentRange.minDocuments, failures);
    checkBoundary(previous.id, current.id, "chunks", previous.documentRange.maxChunks, current.documentRange.minChunks, failures);
  }
  for (const pattern of kb.ragPatterns) checkRange(`ragPatterns.${pattern.id}.scaleRange`, pattern.scaleRange, failures);
  for (const band of kb.scaleBands) checkRange(`scaleBands.${band.id}.documentRange`, band.documentRange, failures);
}

function checkBoundary(left: string, right: string, dimension: string, maximum: number | null, minimum: number, failures: string[]): void {
  if (maximum === null || minimum <= maximum) failures.push(`scale bands "${left}" and "${right}" overlap on ${dimension}`);
  else if (minimum !== maximum + 1) failures.push(`scale bands "${left}" and "${right}" leave an unreachable ${dimension} gap`);
}

function checkRange(path: string, range: ScaleRange, failures: string[]): void {
  if (range.maxDocuments !== null && range.minDocuments > range.maxDocuments) failures.push(`${path} has an invalid document range`);
  if (range.maxChunks !== null && range.minChunks > range.maxChunks) failures.push(`${path} has an invalid chunk range`);
}

function checkComponentRelationships(kb: KnowledgeBase, failures: string[]): void {
  const components = new Map(kb.architectureComponents.map((component) => [component.id, component]));
  for (const component of kb.architectureComponents) {
    const requires = new Set(component.relationships.requires);
    const conflicts = new Set(component.relationships.conflictsWith);
    for (const id of requires) if (conflicts.has(id)) failures.push(`component "${component.id}" both requires and conflicts with "${id}"`);
    for (const id of component.relationships.conflictsWith) {
      const peer = components.get(id);
      if (peer && !peer.relationships.conflictsWith.includes(component.id)) failures.push(`component conflict "${component.id}" -> "${id}" is not reciprocal`);
    }
  }
}

// The planner, selectors, and summary treat these foundations as having no chunk or
// embedding index, so their catalog entries must not declare one.
function checkIndexFreeFoundations(kb: KnowledgeBase, failures: string[]): void {
  for (const id of indexFreeFoundationIds) {
    const component = kb.architectureComponents.find((candidate) => candidate.id === id);
    if (!component || component.layer !== "retrieval-foundation") {
      failures.push(`index-free foundation "${id}" is not a retrieval-foundation component`);
      continue;
    }
    if (component.chunking.length > 0) failures.push(`index-free foundation "${id}" must not declare chunking strategies`);
    for (const method of ["dense-vector", "bm25"]) {
      if (component.retrieval.includes(method)) failures.push(`index-free foundation "${id}" must not declare ${method} retrieval`);
    }
  }
}

function checkCapabilities(kb: KnowledgeBase, failures: string[]): void {
  for (const pattern of kb.ragPatterns) {
    if (pattern.localSupport === "no" && pattern.goodFor.some((value) => /offline|local-only|air.?gapped/i.test(value))) {
      failures.push(`RAG pattern "${pattern.id}" declares no local support but recommends local or offline use`);
    }
  }
  for (const database of kb.vectorDatabases) {
    const local = database.deployment.some((value) => value === "local" || value === "embedded" || value === "server");
    if (!local && database.bestFor.some((value) => /offline|local-only|air.?gapped/i.test(value))) {
      failures.push(`vector database "${database.id}" has no local deployment but recommends local or offline use`);
    }
  }
}

function checkUsage(kb: KnowledgeBase, failures: string[]): void {
  const rulePatternIds = new Set(kb.decisionRules.flatMap((rule) => [...rule.recommend, ...rule.avoid]));
  const componentPatternIds = new Set(kb.architectureComponents.flatMap((component) => component.sourcePatternIds));
  for (const pattern of kb.ragPatterns) {
    if (!rulePatternIds.has(pattern.id) && !componentPatternIds.has(pattern.id)) failures.push(`RAG pattern "${pattern.id}" is unused by rules and architecture components`);
  }
  const ruleTraits = new Set(kb.decisionRules.flatMap((rule) => [...rule.when.all, ...rule.when.any, ...rule.when.none])
    .filter((condition) => condition.field === "contentTraits").map((condition) => condition.value));
  const retrievalTraits = new Set(kb.retrievalMethods.flatMap((method) => method.traitTags));
  const traits = kb.vocabularies.find(({ id }) => id === "contentTraits")?.values ?? [];
  for (const trait of traits) if (!ruleTraits.has(trait.id) && !retrievalTraits.has(trait.id)) failures.push(`content trait "${trait.id}" is unused`);
}
