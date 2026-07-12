import type { VisualView } from "../../../schemas/visualization.js";
import { createView, type VisualizationContext, type VisualGraphElements, viewProvenance } from "./shared.js";

export function buildSystemView(context: VisualizationContext, graph: VisualGraphElements): VisualView {
  const nodeIds = graph.nodes
    .filter(({ id }) => !id.startsWith("validation:") && !id.startsWith("decision:"))
    .map(({ id }) => id);
  return createView(
    "system",
    "Recommended system",
    "Selected architecture components, implementation services, controls, stores, request paths, and operational dependencies.",
    "The overview is derived from the shared planner, blueprint, and semantic implementation graph without imposing a cosmetic sequence.",
    nodeIds,
    graph,
    viewProvenance("system-view-v0.1", `The system view represents ${context.architecture.selectedComponentIds.length} selected architecture components.`)
  );
}
