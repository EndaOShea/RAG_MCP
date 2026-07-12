import type { BlueprintProvenance } from "../../../schemas/blueprint.js";
import type {
  VisualEdge,
  VisualGraph,
  VisualWalkthroughBehavior,
  VisualWalkthrough,
  VisualWalkthroughScenario,
  VisualWalkthroughStep
} from "../../../schemas/visualization.js";
import { type VisualizationContext, viewProvenance } from "./shared.js";

type StepDraft = Omit<VisualWalkthroughStep, "id" | "order" | "provenance"> & {
  provenance?: BlueprintProvenance[];
};

const scenarioOrder: VisualWalkthroughScenario[] = [
  "normal-query", "permission-allow", "permission-deny", "freshness-update", "source-deletion",
  "empty-retrieval", "retriever-timeout", "reranker-timeout", "parser-failure", "partial-source-failure"
];

export function buildWalkthroughs(context: VisualizationContext, graph: VisualGraph): VisualWalkthrough[] {
  const builder = new WalkthroughBuilder(context, graph);
  const walkthroughs: VisualWalkthrough[] = [
    builder.normalQuery(),
    ...(hasPermissionControl(context) ? [builder.permissionAllow(), builder.permissionDeny()] : []),
    ...(hasFreshnessControl(context) ? [builder.freshnessUpdate()] : []),
    ...(hasDeletionRequirement(context) ? [builder.sourceDeletion()] : []),
    builder.emptyRetrieval(),
    builder.retrieverTimeout(),
    ...(hasNode(graph, "retrieval:rerank") ? [builder.rerankerTimeout()] : []),
    builder.parserFailure(),
    ...(hasPartialSourceContract(context) ? [builder.partialSourceFailure()] : [])
  ];
  return walkthroughs.sort((left, right) =>
    scenarioOrder.indexOf(left.scenario) - scenarioOrder.indexOf(right.scenario) || left.id.localeCompare(right.id)
  );
}

class WalkthroughBuilder {
  private readonly nodeIds: Set<string>;
  private readonly edges: VisualEdge[];

  constructor(private readonly context: VisualizationContext, private readonly graph: VisualGraph) {
    this.nodeIds = new Set(graph.nodes.map(({ id }) => id));
    this.edges = graph.edges;
  }

  normalQuery(): VisualWalkthrough {
    const drafts: StepDraft[] = [
      this.step("Receive query", "Accept a bounded request and start its deadline.",
        ["outcome:request-received", "retrieval:authorize-query"],
        ["caller query", "request identity", "tenant context"], ["scoped authorization request"],
        "The request enters the deny-by-default authorization stage.", "A request ID and deadline are established."),
      this.step("Resolve identity and scope", "Resolve the principal, tenant, groups, and policy version before retrieval.",
        ["policy:authorization:query-scope", "retrieval:authorize-query"],
        ["request identity", "tenant context"], ["authorized source scope"],
        "No routing, cache lookup, or retrieval happens before identity scope is known.", "The request has an explicit permitted source scope."),
      ...this.context.blueprint.retrieval.stages.slice(1).sort((a, b) => a.order - b.order).map((stage) => {
        const current = `retrieval:${stage.id}`;
        const previous = `retrieval:${this.context.blueprint.retrieval.stages.find(({ order }) => order === stage.order - 1)?.id ?? "authorize-query"}`;
        return this.step(
          stage.id === "pack-context" ? "Construct bounded context" : title(stage.id), stage.action,
          [previous, current], [stage.order === 2 ? "authorized query" : "prior stage output"],
          [stage.id === "pack-context" ? "citation-anchored evidence context" : "bounded authorized candidates"],
          "The shared retrieval contract fixes ordering, authorization scope, and bounded candidate flow.", stage.action,
          { ...(stage.candidateCount !== undefined ? { candidateCount: stage.candidateCount } : {}), ...(stage.timeoutMs !== undefined ? { timeoutMs: stage.timeoutMs } : {}) }
        );
      }),
      this.step("Generate from evidence", "Generate only from the packed evidence and route insufficient support to abstention.",
        ["retrieval:pack-context", "policy:generation:grounded-answer", "outcome:abstention"],
        ["citation-anchored evidence context"], ["grounded draft or abstention"],
        "The generator cannot treat model memory as corpus evidence.", "A supported draft continues; insufficient evidence terminates as an abstention."),
      this.step("Attach and recheck citations", "Attach stable anchors, then revalidate access before returning any cited material.",
        ["policy:generation:grounded-answer", "policy:generation:citations", "policy:authorization:citation-recheck", "outcome:answer"],
        ["grounded draft", "source IDs and versions"], ["verified answer with accessible citations"],
        "Citation authorization is checked at response time so stale permissions cannot leak evidence.", "Every returned factual claim is supported by an accessible citation."),
      this.step("Record telemetry and resolve", "Record bounded request-path telemetry and retain an explicit terminal outcome.",
        ["observability:request-path", "retrieval:retrieve-candidates", "outcome:answer", "outcome:abstention", "outcome:typed-failure", "outcome:approved-fallback"],
        ["stage timings", "candidate counts", "fallback decisions", "terminal status"], ["sanitized telemetry", "explicit request outcome"],
        "Telemetry carries operational measurements, not protected snippets or unauthorized identifiers.",
        "The request ends as a verified answer, abstention, typed failure, or approved degraded fallback.")
    ];
    return this.walkthrough("normal-query", "Normal authorized query", "Trace identity, retrieval, grounded generation, citations, telemetry, and every permitted terminal outcome.", drafts);
  }

  permissionAllow(): VisualWalkthrough {
    return this.walkthrough("permission-allow", "Permission allow", "Trace an authorized request through pre-ranking filters and response-time citation checks.", [
      this.step("Resolve permission scope", "Resolve identity, tenant, groups, and policy version before retrieval.",
        ["policy:authorization:query-scope", "retrieval:authorize-query"], ["principal", "tenant", "policy version"], ["allowed source scope"],
        "The request remains deny-by-default until scope resolution succeeds.", "An explicit allowed scope is produced."),
      this.step("Filter before ranking", "Apply tenant and ACL predicates inside every retriever before top-k selection.",
        ["policy:authorization:retriever-filter", "retrieval:retrieve-candidates"], ["allowed source scope", "normalized query"], ["authorized candidates only"],
        "Unauthorized candidates cannot influence snippets, scores, fusion, reranking, or context.", "Only authorized candidates enter ranking."),
      this.step("Recheck before response", "Revalidate source access for every citation and cached response at return time.",
        ["policy:authorization:citation-recheck", "outcome:answer"], ["grounded draft", "citation anchors", "current policy version"], ["verified answer"],
        "Permissions may change after indexing, so access is checked again at the response boundary.", "The answer contains only currently accessible citations.")
    ]);
  }

  permissionDeny(): VisualWalkthrough {
    return this.walkthrough("permission-deny", "Permission deny", "Fail closed before retrieval and return a typed authorization outcome.", [
      this.step("Resolve permission scope", "Attempt to resolve identity and the permitted tenant and source scope.",
        ["outcome:request-received", "retrieval:authorize-query"], ["principal", "tenant", "policy version"], ["authorization decision"],
        "The system does not read indexes or caches while authorization is unresolved.", "The request reaches an explicit authorization decision."),
      this.step("Deny without disclosure", "Terminate the denied path before retrieval, ranking, context, cache access, or citation construction.",
        ["retrieval:authorize-query", "outcome:typed-failure"], ["denial decision"], ["typed authorization failure"],
        "The denied path carries no protected IDs, snippets, scores, cache entries, or citations.", "A typed authorization failure is returned without disclosing protected content.",
        { behavior: "fail-closed" })
    ]);
  }

  freshnessUpdate(): VisualWalkthrough {
    const ordered = [...this.context.blueprint.ingestion.dag].sort((a, b) => a.order - b.order);
    const stages = ordered.map((stage, index) => this.step(
      stage.id === "publish-version" ? "Publish new version" : title(stage.id), stage.name,
      index === 0 ? [`ingestion:${stage.id}`] : [`ingestion:${ordered[index - 1].id}`, `ingestion:${stage.id}`],
      stage.inputs, stage.outputs, "A new source version follows the same ordered, quality-gated ingestion path as initial publication.",
      stage.id === "publish-version" ? "The complete version becomes active atomically; the previous version remains rollback-safe." : stage.failureAction,
      { qualityGates: stage.qualityGates }
    ));
    stages.push(
      this.step("Supersede old index version", "Mark the prior immutable manifest as superseded after atomic publication.",
        ["policy:freshness:version-publication", "artifact:superseded-index-version"], ["new active manifest", "previous active manifest"], ["superseded manifest marker"],
        "Readers never observe a partially published mixture of index versions.", "The new manifest is active and the prior version remains available for rollback."),
      this.step("Invalidate stale cache entries", "Invalidate or bypass entries scoped to the prior source and policy versions.",
        ["policy:freshness:cache-invalidation", "service:response-cache"], ["new source manifest version"], ["invalidated or bypassed cache entries"],
        "Version-scoped cache keys prevent stale evidence from surviving publication.", "Subsequent reads use the new active version.")
    );
    return this.walkthrough("freshness-update", "Freshness update", "Trace an updated source through validation, atomic publication, supersession, and cache invalidation.", stages);
  }

  sourceDeletion(): VisualWalkthrough {
    return this.walkthrough("source-deletion", "Source deletion", "Trace a tombstone through descendant removal, cache invalidation, and manifest publication.", [
      this.step("Write deletion tombstone", "Persist a source-version tombstone before removing derived retrieval artifacts.",
        ["policy:ingestion:deletion-tombstones", "index:source-manifest"], ["source ID", "source version", "deletion time"], ["durable tombstone"],
        "The tombstone makes retries idempotent and prevents deleted versions from becoming active again.", "The deletion intent is durable and query-visible."),
      this.step("Invalidate derived indexes", "Remove every lineage descendant from each retrieval index.",
        ["policy:ingestion:deletion-tombstones", ...this.context.blueprint.indexes.filter(({ id }) => id !== "source-manifest").map(({ id }) => `index:${id}`)],
        ["durable tombstone", "source lineage"], ["invalidated derived records"],
        "Stable lineage IDs allow deletion to reach chunks, embeddings, lexical records, and modality records.", "Deleted evidence cannot be retrieved."),
      this.step("Invalidate caches", "Invalidate identity- and version-scoped retrieval and response cache entries.",
        ["policy:ingestion:deletion-tombstones", "service:response-cache"], ["source ID", "deleted source version"], ["invalidated cache entries"],
        "A cached answer cannot preserve evidence after its source is deleted.", "Deleted evidence cannot be returned from cache."),
      this.step("Publish deletion manifest", "Atomically publish a manifest that excludes the deleted source version.",
        ["policy:ingestion:deletion-tombstones", "ingestion:publish-version"], ["tombstone acknowledgements", "updated indexes"], ["active deletion-aware manifest"],
        "Publication occurs only after derived stores acknowledge the tombstone.", "Readers switch atomically to the deletion-aware manifest.")
    ]);
  }

  emptyRetrieval(): VisualWalkthrough {
    return this.failureWalkthrough("empty-retrieval", "Empty retrieval", "Authorized retrieval returns no usable evidence.",
      "retrieval:retrieve-candidates", "outcome:abstention", "empty authorized candidate set", "explicit abstention", "abstain");
  }

  retrieverTimeout(): VisualWalkthrough {
    return this.failureWalkthrough("retriever-timeout", "Retriever timeout", "A retriever exceeds its bounded dependency budget.",
      "retrieval:retrieve-candidates", "outcome:approved-fallback", "retriever timeout", "approved degraded result or typed timeout", "degraded");
  }

  rerankerTimeout(): VisualWalkthrough {
    return this.failureWalkthrough("reranker-timeout", "Reranker timeout", "The reranker exceeds its bounded stage budget.",
      "retrieval:rerank", "outcome:approved-fallback", "reranker timeout", "approved pre-rerank evidence or typed timeout", "degraded");
  }

  parserFailure(): VisualWalkthrough {
    return this.walkthrough("parser-failure", "Parser failure", "Quarantine partial parser output and terminate through the failed-document contract.", [
      this.step("Detect parser failure", "Reject incomplete or invalid parser output before any derived record is published.",
        ["ingestion:parse-source", "policy:ingestion:failed-documents"], ["immutable source version"], ["classified parser failure", "quarantined partial output"],
        "Partial parser output cannot pass the ingestion quality gate.", "The source version is quarantined for bounded, idempotent retry.", { behavior: "retry" }),
      this.step("Exhaust bounded retry", "Route exhausted retries to the dead-letter path and expose a typed failure.",
        ["policy:ingestion:failed-documents", "outcome:typed-failure"], ["failed stage", "error class", "attempt count"], ["dead-letter record", "typed ingestion failure"],
        "No partial record or index version is published after retry exhaustion.", "The path terminates explicitly as a typed failure.", { behavior: "fail-closed" })
    ]);
  }

  partialSourceFailure(): VisualWalkthrough {
    return this.walkthrough("partial-source-failure", "Partial source failure", "Continue only with authorized healthy sources under the declared degraded policy.", [
      this.step("Isolate failed source", "Mark the failed retriever or governed source dependency unavailable without widening authorization scope.",
        ["policy:retrieval:fusion", "retrieval:retrieve-candidates"], ["authorized routed query", "dependency health"], ["healthy authorized result sets", "failed source marker"],
        "A failed source never causes the system to query a broader tenant or ACL scope.", "The failed dependency is explicit and excluded from fusion."),
      this.step("Apply approved degraded fallback", "Continue only when remaining evidence is authorized and the degraded path is explicitly approved.",
        ["retrieval:retrieve-candidates", "outcome:approved-fallback"], ["healthy authorized candidates", "failed source marker"], ["labeled degraded outcome"],
        "If remaining evidence is insufficient, the caller receives abstention or a typed failure instead of an unsupported answer.",
        "The request terminates as an approved degraded fallback, abstention, or typed failure.", { behavior: "degraded" })
    ]);
  }

  private failureWalkthrough(
    scenario: VisualWalkthroughScenario, label: string, summary: string,
    failedNode: string, outcomeNode: string, failure: string, output: string, behavior: string
  ): VisualWalkthrough {
    return this.walkthrough(scenario, label, summary, [
      this.step(`Detect ${failure}`, `Detect and classify the ${failure} at the bounded dependency stage.`,
        [failedNode], ["authorized stage input", "deadline and health state"], [failure],
        "The failed dependency remains visible in the walkthrough rather than silently ending the path.", `The ${failure} is recorded with a typed reason.`),
      this.step("Apply declared fallback", "Follow the semantic fallback edge to an explicit terminal outcome.",
        [failedNode, outcomeNode], [failure], [output],
        "Fallback behavior comes from the shared blueprint and semantic graph, not renderer logic.", `The path terminates as ${output}.`, { behavior })
    ]);
  }

  private walkthrough(scenario: VisualWalkthroughScenario, label: string, summary: string, drafts: StepDraft[]): VisualWalkthrough {
    const provenance = viewProvenance(`walkthrough-${scenario}-v0.1`, `The ${scenario} walkthrough is derived from the shared semantic graph and blueprint contracts.`);
    return {
      id: `walkthrough:${scenario}`, alternativeId: "alternative:recommended", scenario, label, summary,
      steps: drafts.map((draft, index) => ({ ...draft, id: `step:${scenario}:${index + 1}`, order: index + 1, provenance: draft.provenance ?? provenance })),
      provenance
    };
  }

  private step(
    label: string, summary: string, requestedNodeIds: string[], inputs: string[], outputs: string[],
    explanation: string, expectedOutcome: string, configuration: VisualWalkthroughStep["configuration"] = {}
  ): StepDraft {
    const nodeIds = [...new Set(requestedNodeIds)].filter((id) => this.nodeIds.has(id));
    const active = new Set(nodeIds);
    const edgeIds = this.edges.filter(({ from, to }) => active.has(from) && active.has(to)).map(({ id }) => id);
    const provenance = uniqueProvenance([
      ...nodeIds.flatMap((id) => this.graph.nodes.find((node) => node.id === id)?.provenance ?? []),
      ...edgeIds.flatMap((id) => this.edges.find((edge) => edge.id === id)?.provenance ?? [])
    ]);
    const behavior = typeof configuration.behavior === "string" && isWalkthroughBehavior(configuration.behavior)
      ? configuration.behavior : undefined;
    const stepConfiguration = Object.fromEntries(Object.entries(configuration).filter(([key]) => key !== "behavior"));
    return {
      label, summary, reason: provenance.map(({ rationale }) => rationale).join(" ").slice(0, 1_500) || explanation,
      explanation, nodeIds, edgeIds, inputs, outputs, configuration: stepConfiguration, expectedOutcome,
      ...(behavior ? { behavior } : {}),
      ...(provenance.length > 0 ? { provenance } : {})
    };
  }
}

function hasPermissionControl(context: VisualizationContext): boolean {
  return context.architecture.selectedComponentIds.includes("permissioned-rag");
}

function hasFreshnessControl(context: VisualizationContext): boolean {
  return context.architecture.selectedComponentIds.includes("freshness-aware-rag") ||
    context.analysis.normalized.ingestion?.freshnessSlaMs !== undefined ||
    context.analysis.normalized.ingestion?.updatesPerHour !== undefined ||
    context.analysis.normalized.ingestion?.createsPerHour !== undefined;
}

function hasDeletionRequirement(context: VisualizationContext): boolean {
  return context.analysis.normalized.ingestion?.deletionsPerHour !== undefined ||
    context.analysis.normalized.ingestion?.deletionSlaMs !== undefined;
}

function hasPartialSourceContract(context: VisualizationContext): boolean {
  return context.architecture.selectedComponentIds.some((id) => ["hybrid-rag", "router-rag", "sql-structured-rag"].includes(id));
}

function hasNode(graph: VisualGraph, id: string): boolean { return graph.nodes.some((node) => node.id === id); }

function isWalkthroughBehavior(value: string): value is VisualWalkthroughBehavior {
  return ["fail-open", "fail-closed", "degraded", "retry", "abstain"].includes(value);
}

function uniqueProvenance(values: BlueprintProvenance[]): BlueprintProvenance[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = `${value.sourceType}:${value.sourceId}:${value.rationale}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 20);
}

function title(value: string): string {
  return value.split(/[-_:]+/).filter(Boolean).map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join(" ");
}
