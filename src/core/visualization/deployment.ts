import type { VisualView } from "../../../schemas/visualization.js";
import { createView, oneHopNodeIds, type VisualizationContext, type VisualGraphElements, viewProvenance } from "./shared.js";

export function buildDeploymentView(context: VisualizationContext, graph: VisualGraphElements): VisualView {
  const seeds = graph.nodes.filter(({ id, kind }) =>
    id.startsWith("service:") || ["queue", "worker", "index", "cache", "external-dependency"].includes(kind)
  ).map(({ id }) => id);
  const nodeIds = oneHopNodeIds(seeds, graph, (edge, seed) =>
    (seed.has(edge.from) || seed.has(edge.to)) && ["requires", "enforces", "observes", "invalidates", "publishes-to"].includes(edge.relationship)
  );
  return createView(
    "deployment",
    "Deployment topology",
    context.blueprint.deployment.topology,
    "Services, queues, workers, indexes, caches, policy engines, and their direct controls come from one deployment blueprint.",
    nodeIds,
    graph,
    viewProvenance("deployment-view-v0.1", `The topology contains ${context.blueprint.deployment.services.length} explicit service contracts.`),
    "top-to-bottom"
  );
}
