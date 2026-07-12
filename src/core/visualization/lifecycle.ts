import type { VisualView } from "../../../schemas/visualization.js";
import { createView, type VisualizationContext, type VisualGraphElements, viewProvenance } from "./shared.js";

export function buildLifecycleView(context: VisualizationContext, graph: VisualGraphElements): VisualView {
  const lifecycleEdges = graph.edges.filter(({ relationship, from, to }) =>
    ["invalidates", "publishes-to"].includes(relationship) ||
    from.startsWith("lifecycle:") || to.startsWith("lifecycle:") ||
    from === "policy:ingestion:deletion-tombstones" || from.startsWith("policy:freshness:")
  );
  const nodeIds = new Set<string>();
  for (const edge of lifecycleEdges) { nodeIds.add(edge.from); nodeIds.add(edge.to); }
  for (const node of graph.nodes) {
    if (node.id.startsWith("lifecycle:") || node.id === "policy:ingestion:deletion-tombstones" || node.id.startsWith("policy:freshness:")) nodeIds.add(node.id);
  }
  return createView(
    "lifecycle",
    "Lifecycle and recovery",
    "Backup, restore, reindex, migration, rollback, freshness publication, source deletion, tombstones, supersession, and cache invalidation.",
    "The lifecycle view makes state transitions and rollback effects explicit instead of treating indexes and caches as permanent state.",
    nodeIds,
    graph,
    viewProvenance("lifecycle-view-v0.1", `The blueprint declares ${context.blueprint.lifecycle.length} recovery and migration procedures.`),
    "top-to-bottom"
  );
}
