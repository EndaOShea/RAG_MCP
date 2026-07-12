import type { VisualView } from "../../../schemas/visualization.js";
import { createView, type VisualizationContext, type VisualGraphElements, viewProvenance } from "./shared.js";

export function buildIngestionView(context: VisualizationContext, graph: VisualGraphElements): VisualView {
  const nodeIds = graph.nodes.filter(({ id, lane }) =>
    lane === "ingestion" ||
    id === "policy:freshness:version-publication" ||
    id === "observability:ingestion-freshness" ||
    id === "service:ingestion-queue" ||
    id === "service:ingestion-workers"
  ).map(({ id }) => id);
  return createView(
    "ingestion",
    "Ingestion and publication",
    "Source receipt, parsing, normalization, chunking, embedding, quality gates, records, indexes, and atomic publication.",
    "The view follows the validated ingestion DAG and record contracts; it remains separate from request-time retrieval.",
    nodeIds,
    graph,
    viewProvenance("ingestion-view-v0.1", `The blueprint declares ${context.blueprint.ingestion.dag.length} ordered ingestion stages and ${context.blueprint.indexes.length} indexes.`)
  );
}
