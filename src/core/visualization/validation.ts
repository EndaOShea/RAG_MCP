import type { VisualView } from "../../../schemas/visualization.js";
import { createView, type VisualizationContext, type VisualGraphElements, viewProvenance } from "./shared.js";

export function buildValidationView(context: VisualizationContext, graph: VisualGraphElements): VisualView {
  const validationIds = new Set(graph.nodes.filter(({ id }) => id.startsWith("validation:") || id.startsWith("decision:")).map(({ id }) => id));
  for (const edge of graph.edges) {
    if (validationIds.has(edge.from)) validationIds.add(edge.to);
    if (validationIds.has(edge.to)) validationIds.add(edge.from);
  }
  return createView(
    "validation",
    "Validation and open decisions",
    "Release gates, monitoring targets, representative slices, removable experiments, and unresolved specification decisions.",
    "Every selected complexity increase is linked to evidence collection, while unresolved decisions state what must be learned before tuning.",
    validationIds,
    graph,
    viewProvenance("validation-view-v0.1", `The evaluation plan contains ${context.evaluation.targets.length} targets, ${context.evaluation.testSlices.length} slices, and ${context.evaluation.experiments.length} experiments.`),
    "top-to-bottom"
  );
}
