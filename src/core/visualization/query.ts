import type { VisualView } from "../../../schemas/visualization.js";
import { createView, oneHopNodeIds, type VisualizationContext, type VisualGraphElements, viewProvenance } from "./shared.js";

export function buildQueryView(context: VisualizationContext, graph: VisualGraphElements): VisualView {
  const seeds = graph.nodes.filter(({ lane, id }) =>
    lane === "query" || id === "service:query-api" || id === "service:response-cache"
  ).map(({ id }) => id);
  const nodeIds = oneHopNodeIds(seeds, graph, (edge, seed) =>
    (seed.has(edge.from) || seed.has(edge.to)) &&
    !edge.from.startsWith("validation:") && !edge.to.startsWith("validation:") &&
    ["feeds", "filters", "enforces", "fallback-to", "observes"].includes(edge.relationship)
  );
  return createView(
    "query",
    "Authorized query path",
    "Identity resolution, query transformation, retrieval, filtering, fusion, reranking, context construction, generation, citations, abstention, and typed fallbacks.",
    "The view exposes request-time candidate counts, timeouts, enforcement points, context budgets, and outcomes from the shared blueprint.",
    nodeIds,
    graph,
    viewProvenance("query-view-v0.1", `The request path contains ${context.blueprint.retrieval.stages.length} ordered retrieval stages.`)
  );
}
