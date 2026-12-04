import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { WorkloadSpecificationSchema } from "../../schemas/workload.js";
import {
  RagVisualGuidanceObjectSchema,
  RagVisualGuidanceSchema,
  VisualAlternativeRoleSchema,
  VisualAlternativeSchema,
  VisualComparisonChangeSchema,
  VisualComparisonObjectSchema,
  VisualGraphSchema,
  VisualViewKindSchema,
  VisualWalkthroughScenarioSchema,
  type RagVisualGuidance,
  type VisualAlternativeRole,
  type VisualGraph,
  type VisualViewKind,
  type VisualWalkthroughScenario
} from "../../schemas/visualization.js";
import { getVersionInfo, loadKnowledgeBase } from "../core/knowledge.js";
import { buildViewerUrl, resolvePublicBaseUrl } from "../core/viewer-url.js";
import { designRagVisualGuidance } from "../core/visualization/index.js";
import {
  renderVisualGuidanceMermaid,
  type MermaidViewResult
} from "../core/visualization/mermaid.js";
import {
  renderVisualGuidanceWalkthroughs,
  type PlainTextWalkthroughResult
} from "../core/visualization/text.js";
import { structuredResult } from "./common.js";

const supportedViews = VisualViewKindSchema.options;
const supportedScenarios = VisualWalkthroughScenarioSchema.options;
const rolePreference: VisualAlternativeRole[] = ["recommended", "simpler-baseline", "runner-up", "enhanced"];

const UniqueViewListSchema = z.array(VisualViewKindSchema).min(1).max(6).refine(unique, "View values must be unique");
const UniqueScenarioListSchema = z.array(VisualWalkthroughScenarioSchema).max(10).refine(unique, "Scenario values must be unique");
const UniqueRoleListSchema = z.array(VisualAlternativeRoleSchema).min(1).max(4).refine(unique, "Alternative roles must be unique");

export const VisualizeRagImplementationInputSchema = z.object({
  workload: WorkloadSpecificationSchema,
  views: UniqueViewListSchema.optional(),
  scenarios: UniqueScenarioListSchema.optional(),
  alternatives: z.object({
    max: z.number().int().min(1).max(4).optional(),
    roles: UniqueRoleListSchema.optional()
  }).strict().optional(),
  detailLevel: z.enum(["compact", "full"]).optional(),
  includeGraphs: z.boolean().optional()
    .describe("Include the full structural graph on every alternative (large). Default false."),
  includeComparisons: z.boolean().optional()
    .describe("Include differences-only structural comparisons with invariantCount (large). Default false.")
}).strict();

const ResponseAlternativeSchema = VisualAlternativeSchema.extend({
  graph: VisualGraphSchema.optional()
});

const ResponseComparisonChangeSchema = VisualComparisonChangeSchema.extend({
  change: z.enum(["added", "removed", "changed"])
});

const ResponseComparisonSchema = VisualComparisonObjectSchema.extend({
  changes: z.array(ResponseComparisonChangeSchema).max(500),
  invariantCount: z.number().int().nonnegative()
});

const ResponseGuidanceSchema = RagVisualGuidanceObjectSchema.extend({
  alternatives: z.array(ResponseAlternativeSchema).min(1).max(4),
  comparisons: z.array(ResponseComparisonSchema).max(12).optional()
});

const MermaidViewResultSchema = z.object({
  alternativeId: z.string().min(1),
  viewId: z.string().min(1),
  viewKind: VisualViewKindSchema,
  mermaid: z.string().min(1).max(60_000),
  viewerUrl: z.string().url().optional(),
  compacted: z.boolean(),
  omittedNodeCount: z.number().int().nonnegative(),
  omittedEdgeCount: z.number().int().nonnegative()
}).strict();

const PlainTextWalkthroughResultSchema = z.object({
  walkthroughId: z.string().min(1),
  scenario: VisualWalkthroughScenarioSchema,
  text: z.string().min(1).max(12_000),
  truncated: z.boolean()
}).strict();

const OmissionsSchema = z.object({
  views: z.array(VisualViewKindSchema).max(6),
  scenarios: z.array(VisualWalkthroughScenarioSchema).max(10),
  alternativeRoles: z.array(VisualAlternativeRoleSchema).max(4),
  unavailableRequestedScenarios: z.array(VisualWalkthroughScenarioSchema).max(10),
  unavailableRequestedAlternativeRoles: z.array(VisualAlternativeRoleSchema).max(4),
  compactedMermaidViewIds: z.array(z.string().min(1).max(128)).max(6),
  truncatedWalkthroughIds: z.array(z.string().min(1).max(128)).max(10),
  optionalDetail: z.array(z.string().min(1).max(500)).max(10)
}).strict();

export const VisualizeRagImplementationOutputSchema = z.object({
  toolContractVersion: z.literal("0.4"),
  visualizationSchemaVersion: z.literal("0.1"),
  knowledgeVersion: z.string().min(1),
  applicationVersion: z.string().min(1),
  detailLevel: z.enum(["compact", "full"]),
  guidance: ResponseGuidanceSchema,
  fallbacks: z.object({
    mermaid: z.array(MermaidViewResultSchema).max(6),
    walkthroughs: z.array(PlainTextWalkthroughResultSchema).max(10)
  }).strict(),
  omissions: OmissionsSchema
}).strict();

type VisualizeInput = z.infer<typeof VisualizeRagImplementationInputSchema>;
export type VisualizeRagImplementationOutput = z.infer<typeof VisualizeRagImplementationOutputSchema>;

export function registerV03Tools(server: McpServer): void {
  const registerTool = server.registerTool.bind(server) as unknown as (
    toolName: string,
    config: Record<string, unknown>,
    callback: (input: Record<string, unknown>) => Promise<CallToolResult>
  ) => unknown;
  registerTool("visualize_rag_implementation", {
    description: "Generate constraint-safe RAG visual guidance with selected structured views, deployable alternatives, walkthrough scenarios, deterministic Mermaid, and plain-text fallbacks. Provider-neutral nodes remain actionable and must be resolved by the calling LLM into pinned concrete implementations before evaluation or deployment.",
    inputSchema: VisualizeRagImplementationInputSchema.shape,
    outputSchema: VisualizeRagImplementationOutputSchema.shape
  }, async (rawInput) => {
    const input = VisualizeRagImplementationInputSchema.parse(rawInput);
    const output = visualizeRagImplementation(input);
    const summary = visualSummary(output);
    return structuredResult(summary, output);
  });
}

export function visualizeRagImplementation(input: VisualizeInput): VisualizeRagImplementationOutput {
  const detailLevel = input.detailLevel ?? "compact";
  const includeGraphs = input.includeGraphs ?? false;
  const includeComparisons = input.includeComparisons ?? false;
  const complete = designRagVisualGuidance(input.workload, loadKnowledgeBase());
  const viewSelection = input.views ?? (detailLevel === "full" ? [...supportedViews] : ["system", "query"]);
  const scenarioSelection = input.scenarios ?? (detailLevel === "full"
    ? complete.walkthroughs.map(({ scenario }) => scenario)
    : ["normal-query"]);
  const maximumAlternatives = input.alternatives?.max ?? 2;
  const selectedAlternativeIds = selectAlternativeIds(complete, maximumAlternatives, input.alternatives?.roles);
  const selectedAlternativeIdSet = new Set(selectedAlternativeIds);
  const selectedScenarioSet = new Set(scenarioSelection);
  const projected = projectGuidance(complete, new Set(viewSelection), selectedScenarioSet, selectedAlternativeIdSet);
  const mermaid = renderVisualGuidanceMermaid(projected, viewSelection, {
    maxCharacters: detailLevel === "full" ? 60_000 : 12_000
  });
  const walkthroughs = renderVisualGuidanceWalkthroughs(projected, scenarioSelection, {
    maxCharacters: detailLevel === "full" ? 12_000 : 4_000
  });
  const publicBaseUrl = resolvePublicBaseUrl();
  const oversizedViewIds: string[] = [];
  const mermaidWithUrls = mermaid.map((view) => {
    if (!publicBaseUrl) return view;
    const viewerUrl = buildViewerUrl(publicBaseUrl, view.mermaid);
    if (!viewerUrl) {
      oversizedViewIds.push(view.viewId);
      return view;
    }
    return { ...view, viewerUrl };
  });
  const selectedRoles = new Set(projected.alternatives.map(({ role }) => role));
  const availableRoles = new Set(complete.alternatives.map(({ role }) => role));
  const availableScenarios = new Set(complete.walkthroughs.map(({ scenario }) => scenario));
  const version = getVersionInfo();

  return VisualizeRagImplementationOutputSchema.parse({
    toolContractVersion: "0.4",
    visualizationSchemaVersion: projected.visualizationSchemaVersion,
    knowledgeVersion: version.knowledgeVersion,
    applicationVersion: version.appVersion,
    detailLevel,
    guidance: slimGuidance(projected, includeGraphs, includeComparisons),
    fallbacks: { mermaid: mermaidWithUrls, walkthroughs },
    omissions: {
      views: supportedViews.filter((view) => !viewSelection.includes(view)),
      scenarios: supportedScenarios.filter((scenario) => availableScenarios.has(scenario) && !selectedScenarioSet.has(scenario)),
      alternativeRoles: VisualAlternativeRoleSchema.options.filter((role) => availableRoles.has(role) && !selectedRoles.has(role)),
      unavailableRequestedScenarios: scenarioSelection.filter((scenario) => !availableScenarios.has(scenario)),
      unavailableRequestedAlternativeRoles: (input.alternatives?.roles ?? []).filter((role) => !availableRoles.has(role)),
      compactedMermaidViewIds: mermaid.filter(({ compacted }) => compacted).map(({ viewId }) => viewId),
      truncatedWalkthroughIds: walkthroughs.filter(({ truncated }) => truncated).map(({ walkthroughId }) => walkthroughId),
      optionalDetail: [
        ...(detailLevel === "compact"
          ? ["Mermaid and plain-text fallbacks use compact character budgets; request detailLevel=full for larger fallbacks."]
          : []),
        ...(oversizedViewIds.length > 0
          ? [`Viewer URLs were omitted for oversized view(s): ${oversizedViewIds.join(", ")}.`]
          : []),
        ...(includeGraphs ? [] : ["Structural graphs omitted; set includeGraphs=true to include them."]),
        ...(includeComparisons ? [] : ["Structural comparisons omitted; set includeComparisons=true to include them."])
      ]
    }
  });
}

function selectAlternativeIds(
  guidance: RagVisualGuidance,
  maximum: number,
  requestedRoles?: readonly VisualAlternativeRole[]
): string[] {
  const byRole = new Map(guidance.alternatives.map((alternative) => [alternative.role, alternative]));
  const roles = requestedRoles ? ["recommended" as const, ...requestedRoles] : rolePreference;
  const ids: string[] = [];
  for (const role of roles) {
    const id = byRole.get(role)?.id;
    if (id && !ids.includes(id) && ids.length < maximum) ids.push(id);
  }
  return ids;
}

function projectGuidance(
  guidance: RagVisualGuidance,
  selectedViews: Set<VisualViewKind>,
  selectedScenarios: Set<VisualWalkthroughScenario>,
  selectedAlternativeIds: Set<string>
): RagVisualGuidance {
  const walkthroughs = guidance.walkthroughs.filter(({ alternativeId, scenario }) =>
    selectedAlternativeIds.has(alternativeId) && selectedScenarios.has(scenario)
  );
  const alternatives = guidance.alternatives
    .filter(({ id }) => selectedAlternativeIds.has(id))
    .map((alternative) => ({
      ...alternative,
      graph: projectGraph(
        alternative.graph,
        selectedViews,
        walkthroughs.filter(({ alternativeId }) => alternativeId === alternative.id)
      )
    }));
  const graphByAlternative = new Map(alternatives.map(({ id, graph }) => [id, graph]));
  const comparisons = guidance.comparisons
    .filter(({ fromAlternativeId, toAlternativeId }) => selectedAlternativeIds.has(fromAlternativeId) && selectedAlternativeIds.has(toAlternativeId))
    .map((comparison) => ({
      ...comparison,
      changes: comparison.changes.filter((change) => comparisonSubjectExists(
        change.change,
        change.subjectKind,
        change.subjectId,
        graphByAlternative.get(comparison.fromAlternativeId)!,
        graphByAlternative.get(comparison.toAlternativeId)!
      ))
    }))
    .filter(({ changes }) => changes.length > 0);
  return RagVisualGuidanceSchema.parse({
    ...guidance,
    summary: `${selectedViews.size}-view projection with ${alternatives.length} deployable option${alternatives.length === 1 ? "" : "s"} and ${walkthroughs.length} selected walkthrough${walkthroughs.length === 1 ? "" : "s"}.`,
    alternatives,
    walkthroughs,
    comparisons
  });
}

type ResponseGuidance = z.infer<typeof ResponseGuidanceSchema>;

export function slimGuidance(
  guidance: RagVisualGuidance,
  includeGraphs: boolean,
  includeComparisons: boolean
): ResponseGuidance {
  const alternatives = guidance.alternatives.map((alternative) => {
    if (includeGraphs) return alternative;
    const { graph: _graph, ...withoutGraph } = alternative;
    return withoutGraph;
  });
  const { comparisons: fullComparisons, ...base } = guidance;
  if (!includeComparisons) return { ...base, alternatives };
  return {
    ...base,
    alternatives,
    comparisons: fullComparisons.map((comparison) => {
      const changes = comparison.changes.filter(
        (change): change is typeof change & { change: "added" | "removed" | "changed" } =>
          change.change !== "unchanged"
      );
      return { ...comparison, changes, invariantCount: comparison.changes.length - changes.length };
    })
  };
}

function projectGraph(
  graph: VisualGraph,
  selectedViews: Set<VisualViewKind>,
  walkthroughs: RagVisualGuidance["walkthroughs"]
): VisualGraph {
  const views = graph.views.filter(({ kind }) => selectedViews.has(kind));
  const nodeIds = new Set([
    ...views.flatMap(({ nodeIds: ids }) => ids),
    ...walkthroughs.flatMap(({ steps }) => steps.flatMap(({ nodeIds: ids }) => ids))
  ]);
  const edgeIds = new Set([
    ...views.flatMap(({ edgeIds: ids }) => ids),
    ...walkthroughs.flatMap(({ steps }) => steps.flatMap(({ edgeIds: ids }) => ids))
  ]);
  const groupIds = new Set(views.flatMap(({ groupIds: ids }) => ids));
  return {
    views,
    nodes: graph.nodes.filter(({ id }) => nodeIds.has(id)),
    edges: graph.edges.filter(({ id, from, to }) => edgeIds.has(id) && nodeIds.has(from) && nodeIds.has(to)),
    groups: graph.groups.filter(({ id }) => groupIds.has(id))
  };
}

function comparisonSubjectExists(
  change: "added" | "removed" | "changed" | "unchanged",
  kind: "node" | "edge" | "group" | "property",
  id: string,
  from: VisualGraph,
  to: VisualGraph
): boolean {
  const inFrom = graphSubjectIds(from, kind).has(id);
  const inTo = graphSubjectIds(to, kind).has(id);
  return change === "added" ? inTo : change === "removed" ? inFrom : inFrom && inTo;
}

function graphSubjectIds(graph: VisualGraph, kind: "node" | "edge" | "group" | "property"): Set<string> {
  if (kind === "node") return new Set(graph.nodes.map(({ id }) => id));
  if (kind === "edge") return new Set(graph.edges.map(({ id }) => id));
  if (kind === "group") return new Set(graph.groups.map(({ id }) => id));
  return new Set([
    ...graph.nodes.flatMap(({ properties }) => properties.map(({ id }) => id)),
    ...graph.edges.flatMap(({ properties }) => properties.map(({ id }) => id)),
    ...graph.groups.flatMap(({ properties }) => properties.map(({ id }) => id))
  ]);
}

function visualSummary(output: VisualizeRagImplementationOutput): string {
  const omitted = output.omissions.views.length + output.omissions.scenarios.length + output.omissions.alternativeRoles.length;
  const viewerUrlCount = output.fallbacks.mermaid.filter(({ viewerUrl }) => viewerUrl).length;
  const viewerUrlSentence = viewerUrlCount === 0
    ? ""
    : viewerUrlCount === output.fallbacks.mermaid.length
      ? " Each visual view includes a viewerUrl that opens an interactive hosted diagram viewer; share these links with the user."
      : " Some visual views include a viewerUrl that opens an interactive hosted diagram viewer; share these links with the user. Views without one exceeded the URL size limit — see omissions.optionalDetail.";
  return `Generated ${output.guidance.alternatives.length} deployable option(s), ${output.fallbacks.mermaid.length} visual view(s), and ${output.guidance.walkthroughs.length} walkthrough(s) at ${output.detailLevel} detail.${omitted > 0 ? ` ${omitted} optional selection(s) were omitted and are reported in structuredContent.` : ""}${viewerUrlSentence}`;
}

function unique(values: readonly string[]): boolean { return new Set(values).size === values.length; }
