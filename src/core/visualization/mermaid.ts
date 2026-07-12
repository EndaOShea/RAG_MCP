import type {
  RagVisualGuidance,
  VisualAlternative,
  VisualEdge,
  VisualGraph,
  VisualLane,
  VisualNode,
  VisualView,
  VisualViewKind
} from "../../../schemas/visualization.js";

export const DEFAULT_MERMAID_MAX_CHARACTERS = 60_000;

export interface MermaidRenderOptions {
  maxCharacters?: number;
}

export interface MermaidViewResult {
  alternativeId: string;
  viewId: string;
  viewKind: VisualViewKind;
  mermaid: string;
  compacted: boolean;
  omittedNodeCount: number;
  omittedEdgeCount: number;
}

const laneOrder: VisualLane[] = ["ingestion", "query", "governance", "operations"];

/** Render selected views from one validated alternative without recomputing guidance. */
export function renderAlternativeMermaid(
  alternative: VisualAlternative,
  requestedViews: readonly VisualViewKind[] = alternative.graph.views.map(({ kind }) => kind),
  options: MermaidRenderOptions = {}
): MermaidViewResult[] {
  const requested = new Set(requestedViews);
  return alternative.graph.views
    .filter(({ kind }) => requested.has(kind))
    .map((view) => renderMermaidView(alternative.id, alternative.graph, view, options));
}

/** Render views for the recommended option unless the caller explicitly selects another option. */
export function renderVisualGuidanceMermaid(
  guidance: RagVisualGuidance,
  requestedViews?: readonly VisualViewKind[],
  options: MermaidRenderOptions & { alternativeId?: string } = {}
): MermaidViewResult[] {
  const alternativeId = options.alternativeId ?? guidance.recommendedAlternativeId;
  const alternative = guidance.alternatives.find(({ id }) => id === alternativeId);
  if (!alternative) throw new Error(`Unknown visual alternative: ${alternativeId}`);
  return renderAlternativeMermaid(alternative, requestedViews, options);
}

export function renderMermaidView(
  alternativeId: string,
  graph: VisualGraph,
  view: VisualView,
  options: MermaidRenderOptions = {}
): MermaidViewResult {
  const maxCharacters = boundedMaximum(options.maxCharacters);
  const visibleNodeIds = new Set(view.nodeIds);
  const nodes = view.nodeIds.map((id) => graph.nodes.find((node) => node.id === id)).filter(isDefined);
  const edges = view.edgeIds
    .map((id) => graph.edges.find((edge) => edge.id === id))
    .filter(isDefined)
    .filter(({ from, to }) => visibleNodeIds.has(from) && visibleNodeIds.has(to));
  const groupLabels = groupLabelsByNode(graph, view);
  const full = buildDiagram(view, nodes, edges, groupLabels, 0, 0);
  if (full.length <= maxCharacters) return result(alternativeId, view, full, false, 0, 0);

  const prioritized = [...nodes].sort((left, right) =>
    nodePriority(left) - nodePriority(right) || view.nodeIds.indexOf(left.id) - view.nodeIds.indexOf(right.id)
  );
  let selected: VisualNode[] = [];
  let selectedEdges: VisualEdge[] = [];
  let compact = compactSummary(view, nodes.length, edges.length);
  for (const node of prioritized) {
    const candidateNodes = [...selected, node];
    const candidateIds = new Set(candidateNodes.map(({ id }) => id));
    const candidateEdges = edges.filter(({ from, to }) => candidateIds.has(from) && candidateIds.has(to));
    const candidate = buildDiagram(
      view,
      candidateNodes,
      candidateEdges,
      groupLabels,
      nodes.length - candidateNodes.length,
      edges.length - candidateEdges.length
    );
    if (candidate.length > maxCharacters) continue;
    selected = candidateNodes;
    selectedEdges = candidateEdges;
    compact = candidate;
  }
  return result(
    alternativeId,
    view,
    compact,
    true,
    nodes.length - selected.length,
    edges.length - selectedEdges.length
  );
}

function buildDiagram(
  view: VisualView,
  nodes: VisualNode[],
  edges: VisualEdge[],
  groupLabels: Map<string, string[]>,
  omittedNodes: number,
  omittedEdges: number
): string {
  const direction = view.layoutHint?.direction === "top-to-bottom" ? "TB" : "LR";
  const lines = [
    `flowchart ${direction}`,
    `  %% ${safeComment(view.label)} (${view.kind} view)`,
    `  %% ${safeComment(view.summary)}`
  ];
  if (omittedNodes > 0 || omittedEdges > 0) {
    lines.push(`  %% Compact view: omitted ${omittedNodes} nodes and ${omittedEdges} edges.`);
  }

  const selectedIds = new Set(nodes.map(({ id }) => id));
  for (const lane of laneOrder) {
    const laneNodes = nodes.filter((node) => node.lane === lane);
    if (laneNodes.length === 0) continue;
    lines.push(`  subgraph lane_${lane}["${title(lane)} lane"]`);
    for (const node of laneNodes) lines.push(`    ${nodeDeclaration(node, groupLabels.get(node.id) ?? [])}`);
    lines.push("  end");
  }
  for (const edge of edges) {
    if (selectedIds.has(edge.from) && selectedIds.has(edge.to)) lines.push(`  ${edgeDeclaration(edge)}`);
  }
  lines.push(
    "  classDef required stroke:#111827,stroke-width:3px;",
    "  classDef recommended_default stroke:#2563eb,stroke-width:2px;",
    "  classDef optional stroke:#64748b,stroke-width:1px,stroke-dasharray:5 3;",
    "  classDef unresolved stroke:#b45309,stroke-width:2px,stroke-dasharray:2 3;"
  );
  for (const node of nodes) lines.push(`  class ${mermaidId(node.id)} ${dispositionClass(node.disposition)};`);
  return `${lines.join("\n")}\n`;
}

function compactSummary(view: VisualView, nodeCount: number, edgeCount: number): string {
  const label = safeLabel(`[compact] ${view.label}: ${nodeCount} nodes and ${edgeCount} edges; use structuredContent for the complete model.`);
  return `flowchart LR\n  %% Compact ${safeComment(view.kind)} view\n  compact_summary["${label}"]\n`;
}

function nodeDeclaration(node: VisualNode, groups: string[]): string {
  const marker = dispositionMarker(node.disposition);
  const groupText = groups.length > 0 ? ` [groups: ${groups.join(", ")}]` : "";
  const label = safeLabel(`${marker} [${node.lane}] ${title(node.kind)}: ${node.label}${groupText}`);
  const id = mermaidId(node.id);
  if (node.kind === "decision") return `${id}{"${label}"}`;
  if (node.kind === "outcome") return `${id}(["${label}"])`;
  if (["source", "store", "index", "cache"].includes(node.kind)) return `${id}[("${label}")]`;
  if (["policy-enforcer", "quality-gate", "validation-gate"].includes(node.kind)) return `${id}{{"${label}"}}`;
  return `${id}["${label}"]`;
}

function edgeDeclaration(edge: VisualEdge): string {
  const from = mermaidId(edge.from);
  const to = mermaidId(edge.to);
  const label = safeLabel(`${title(edge.relationship)} ${dispositionMarker(edge.disposition)}${edge.condition ? ` when ${edge.condition}` : ""}`);
  const operator = edge.relationship === "observes" || edge.relationship === "fallback-to" ? "-.->"
    : edge.relationship === "invalidates" ? "--x"
      : edge.relationship === "enforces" || edge.relationship === "filters" ? "==>"
        : "-->";
  return `${from} ${operator}|"${label}"| ${to}`;
}

function groupLabelsByNode(graph: VisualGraph, view: VisualView): Map<string, string[]> {
  const labels = new Map<string, string[]>();
  const visibleGroups = new Set(view.groupIds);
  for (const group of graph.groups) {
    if (!visibleGroups.has(group.id)) continue;
    for (const nodeId of group.memberNodeIds) labels.set(nodeId, [...(labels.get(nodeId) ?? []), safeLabel(`${title(group.kind)}: ${group.label}`)]);
  }
  return labels;
}

function mermaidId(stableId: string): string {
  let encoded = "n_";
  for (const character of stableId) {
    encoded += /[a-z0-9]/.test(character) ? character : `_${character.codePointAt(0)!.toString(16)}_`;
  }
  return encoded;
}

function safeLabel(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/javascript\s*:/gi, "script-protocol ")
    .replace(/\bclick\b/gi, "interaction")
    .replace(/\bhref\b/gi, "link-reference")
    .replace(/%/g, "percent")
    .replace(/&/g, " and ")
    .replace(/[<>]/g, (character) => character === "<" ? "‹" : "›")
    .replace(/[{}]/g, (character) => character === "{" ? "(" : ")")
    .replace(/["`|]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function safeComment(value: string): string {
  return safeLabel(value).replace(/%/g, "percent");
}

function nodePriority(node: VisualNode): number {
  if (node.disposition === "required") return 0;
  if (node.kind === "outcome" || node.kind === "decision") return 1;
  if (node.disposition === "recommended-default") return 2;
  if (node.disposition === "unresolved") return 3;
  return 4;
}

function dispositionMarker(disposition: VisualNode["disposition"]): string {
  if (disposition === "required") return "[required]";
  if (disposition === "recommended-default") return "[default]";
  if (disposition === "unresolved") return "[?]";
  return "[optional]";
}

function dispositionClass(disposition: VisualNode["disposition"]): string {
  return disposition.replace(/-/g, "_");
}

function title(value: string): string {
  return value.split(/[-_:]+/).filter(Boolean).map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join(" ");
}

function boundedMaximum(value: number | undefined): number {
  if (value === undefined) return DEFAULT_MERMAID_MAX_CHARACTERS;
  if (!Number.isFinite(value)) throw new Error("Mermaid maxCharacters must be finite.");
  return Math.min(DEFAULT_MERMAID_MAX_CHARACTERS, Math.max(256, Math.floor(value)));
}

function result(
  alternativeId: string,
  view: VisualView,
  mermaid: string,
  compacted: boolean,
  omittedNodeCount: number,
  omittedEdgeCount: number
): MermaidViewResult {
  return { alternativeId, viewId: view.id, viewKind: view.kind, mermaid, compacted, omittedNodeCount, omittedEdgeCount };
}

function isDefined<T>(value: T | undefined): value is T { return value !== undefined; }
