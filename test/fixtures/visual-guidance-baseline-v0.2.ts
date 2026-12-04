import type { CompositionalArchitecturePlan } from "../../schemas/architecture.js";
import type { ImplementationBlueprint } from "../../schemas/blueprint.js";
import type { EvaluationTarget, RagEvaluationPlan } from "../../schemas/evaluation.js";
import type { WorkloadSpecificationInput } from "../../schemas/workload.js";
import { phase10Workloads } from "./phase10-workloads.js";

type VisualGuidanceBaselineProjection = ReturnType<typeof projectV02VisualBaseline>;

export type VisualGuidanceBaselineV02 = {
  id: string;
  input: WorkloadSpecificationInput;
  expected: VisualGuidanceBaselineProjection;
};

const ingestionStepIds = [
  "receive-source", "extract-document", "quality-gate", "derive-content",
  "attach-acl", "write-indexes", "publish-version"
];
const deploymentServiceIds = [
  "query-api", "policy-enforcer", "ingestion-queue", "ingestion-workers",
  "source-store", "retrieval-indexes", "response-cache"
];
const lifecycleIds = ["backup-restore", "reindex", "migration", "configuration-rollback"];
const baseSlices = ["golden-answers", "adversarial-evidence", "unanswerable", "failure-recovery", "capacity"];
const optionalIds = ["cache-aware-rag", "contextual-retrieval-rag", "rag-fusion"];
const denseIndexes = ["dense-chunks", "source-manifest"];
const hybridIndexes = ["dense-chunks", "lexical-chunks", "source-manifest"];

function expected(
  architectureNodeIds: string[],
  options: {
    mandatoryIds?: string[];
    optionalIds?: string[];
    retrievalPlanIds: string[];
    eligibleFoundationIds: string[];
    indexIds?: string[];
    retrievalStageIds?: string[];
    releaseGateConcerns?: Array<EvaluationTarget["concern"]>;
    testSliceIds?: string[];
    experimentDecisionIds: string[];
  }
): VisualGuidanceBaselineProjection {
  const mandatoryIds = options.mandatoryIds ?? [];
  return {
    architecture: {
      mandatoryIds,
      recommendedIds: architectureNodeIds.filter((id) => !mandatoryIds.includes(id)),
      optionalIds: options.optionalIds ?? optionalIds,
      retrievalPlanIds: options.retrievalPlanIds,
      eligibleFoundationIds: options.eligibleFoundationIds
    },
    blueprint: {
      architectureNodeIds,
      // v0.2 connects source-order neighbors with generic `feeds` edges. Phase 1 is
      // expected to replace these exact transition baselines with semantic edges.
      architectureEdges: architectureNodeIds.slice(1).map((to, index) => `${architectureNodeIds[index]}|feeds|${to}`),
      ingestionStepIds,
      indexIds: options.indexIds ?? hybridIndexes,
      retrievalStageIds: options.retrievalStageIds ?? [
        "authorize-query", "normalize-query", "retrieve-candidates", "fuse-candidates",
        "rerank", "deduplicate", "pack-context"
      ],
      deploymentServiceIds,
      lifecycleIds
    },
    evaluation: {
      releaseGateConcerns: options.releaseGateConcerns ?? [],
      testSliceIds: options.testSliceIds ?? baseSlices,
      experimentDecisionIds: options.experimentDecisionIds
    }
  };
}

const required = <T>(value: T) => ({ strength: "required" as const, value });
const inputs = new Map(phase10Workloads.map(({ id, input }) => [id, input]));
const input = (id: string): WorkloadSpecificationInput => {
  const workload = inputs.get(id);
  if (!workload) throw new Error(`Missing Phase 10 workload fixture: ${id}`);
  return workload;
};

export const visualGuidanceBaselinesV02: VisualGuidanceBaselineV02[] = [
  {
    id: "baseline-business-documents",
    input: input("baseline-business-documents"),
    expected: expected(["hybrid-rag", "reranking-enhancement", "citation-policy", "operations-baseline"], {
      retrievalPlanIds: ["bm25", "dense-vector", "reciprocal-rank-fusion", "reranker"],
      eligibleFoundationIds: ["hybrid-rag", "naive-rag", "colbert-rag", "sql-structured-rag", "multimodal-rag", "graph-rag", "visual-document-rag", "agentic-search-rag", "federated-rag"],
      experimentDecisionIds: ["recursive", "reranking-enhancement"]
    })
  },
  {
    id: "secure-fresh-audited-pdfs",
    input: input("secure-fresh-audited-pdfs"),
    expected: expected([
      "permissioned-rag", "freshness-aware-rag", "audit-control", "hybrid-rag",
      "parent-child-rag", "reranking-enhancement", "citation-policy", "operations-baseline"
    ], {
      mandatoryIds: ["permissioned-rag", "freshness-aware-rag", "audit-control"],
      retrievalPlanIds: ["bm25", "dense-vector", "reciprocal-rank-fusion", "metadata-filtered-retrieval", "auto-merging", "reranker"],
      eligibleFoundationIds: ["hybrid-rag", "sql-structured-rag", "multimodal-rag", "graph-rag", "visual-document-rag", "agentic-search-rag", "federated-rag"],
      retrievalStageIds: ["authorize-query", "normalize-query", "retrieve-candidates", "fuse-candidates", "rerank", "deduplicate", "expand-context", "pack-context"],
      releaseGateConcerns: ["freshness"],
      testSliceIds: [...baseSlices, "permission-boundaries", "freshness-deletion", "control-audit-control"],
      experimentDecisionIds: ["recursive", "parent-child-rag", "reranking-enhancement"]
    })
  },
  {
    id: "multimodal-image-corpus",
    input: input("multimodal-image-corpus"),
    expected: expected(["multimodal-rag", "reranking-enhancement", "citation-policy", "operations-baseline"], {
      retrievalPlanIds: ["dense-vector", "bm25", "reciprocal-rank-fusion", "reranker"],
      eligibleFoundationIds: ["multimodal-rag"],
      testSliceIds: [...baseSlices, "modality"],
      experimentDecisionIds: ["image-aware", "reranking-enhancement"]
    })
  },
  {
    id: "governed-structured-aggregation",
    input: input("governed-structured-aggregation"),
    expected: expected(["permissioned-rag", "sql-structured-rag", "citation-policy", "operations-baseline", "structured-tool-policy"], {
      mandatoryIds: ["permissioned-rag"],
      retrievalPlanIds: ["self-query", "fielded-search", "metadata-filtered-retrieval", "bm25"],
      eligibleFoundationIds: ["sql-structured-rag"],
      indexIds: denseIndexes,
      retrievalStageIds: ["authorize-query", "normalize-query", "retrieve-candidates", "deduplicate", "pack-context"],
      testSliceIds: [...baseSlices, "permission-boundaries"],
      experimentDecisionIds: ["table-aware"]
    })
  },
  {
    id: "relationship-heavy-multi-hop",
    input: input("relationship-heavy-multi-hop"),
    expected: expected(["graph-rag", "multi-hop-rag", "citation-policy", "operations-baseline", "abstention-policy"], {
      retrievalPlanIds: ["graph-traversal", "bm25", "dense-vector", "community-summary", "query-decomposition", "auto-merging", "reranker"],
      eligibleFoundationIds: ["graph-rag"],
      indexIds: denseIndexes,
      retrievalStageIds: ["authorize-query", "normalize-query", "retrieve-candidates", "deduplicate", "pack-context"],
      experimentDecisionIds: ["document-aware", "graph-rag", "multi-hop-rag"]
    })
  },
  {
    id: "federated-routed-authorized-sources",
    input: input("federated-routed-authorized-sources"),
    expected: expected(["permissioned-rag", "hybrid-rag", "reranking-enhancement", "router-rag", "citation-policy", "operations-baseline"], {
      mandatoryIds: ["permissioned-rag"],
      retrievalPlanIds: ["bm25", "dense-vector", "reciprocal-rank-fusion", "metadata-filtered-retrieval", "reranker", "fielded-search"],
      eligibleFoundationIds: ["hybrid-rag", "federated-rag", "sql-structured-rag", "multimodal-rag", "graph-rag", "visual-document-rag", "agentic-search-rag"],
      testSliceIds: [...baseSlices, "permission-boundaries"],
      experimentDecisionIds: ["recursive", "reranking-enhancement", "router-rag"]
    })
  },
  {
    id: "offline-local-low-latency",
    input: input("offline-local-low-latency"),
    expected: expected(["local-execution-control", "hybrid-rag", "reranking-enhancement", "citation-policy", "operations-baseline"], {
      mandatoryIds: ["local-execution-control"],
      retrievalPlanIds: ["bm25", "dense-vector", "reciprocal-rank-fusion", "reranker"],
      eligibleFoundationIds: ["hybrid-rag", "naive-rag", "colbert-rag", "sql-structured-rag", "multimodal-rag", "visual-document-rag"],
      releaseGateConcerns: ["latency"],
      testSliceIds: [...baseSlices, "control-local-execution-control"],
      experimentDecisionIds: ["recursive", "reranking-enhancement"]
    })
  },
  {
    id: "multilingual-corpus",
    input: input("multilingual-corpus"),
    expected: expected(["hybrid-rag", "reranking-enhancement", "citation-policy", "operations-baseline"], {
      retrievalPlanIds: ["bm25", "dense-vector", "reciprocal-rank-fusion", "reranker"],
      eligibleFoundationIds: ["hybrid-rag", "colbert-rag", "sql-structured-rag", "multimodal-rag", "graph-rag", "visual-document-rag", "agentic-search-rag", "federated-rag"],
      testSliceIds: [...baseSlices, "multilingual", "cross-language-directions"],
      experimentDecisionIds: ["recursive", "reranking-enhancement"]
    })
  },
  {
    id: "conversational-multi-hop",
    input: input("conversational-multi-hop"),
    expected: expected(["hybrid-rag", "reranking-enhancement", "conversational-rag", "multi-hop-rag", "citation-policy", "operations-baseline", "abstention-policy"], {
      retrievalPlanIds: ["bm25", "dense-vector", "reciprocal-rank-fusion", "reranker", "query-decomposition", "metadata-filtered-retrieval", "graph-traversal", "auto-merging"],
      eligibleFoundationIds: ["hybrid-rag", "naive-rag", "graph-rag", "colbert-rag", "sql-structured-rag", "multimodal-rag", "visual-document-rag", "agentic-search-rag", "federated-rag"],
      experimentDecisionIds: ["recursive", "reranking-enhancement", "conversational-rag", "multi-hop-rag"]
    })
  },
  {
    id: "high-throughput-repeated-questions",
    input: input("high-throughput-repeated-questions"),
    expected: expected(["hybrid-rag", "reranking-enhancement", "cache-aware-rag", "citation-policy", "operations-baseline"], {
      optionalIds: ["contextual-retrieval-rag", "rag-fusion"],
      retrievalPlanIds: ["bm25", "dense-vector", "reciprocal-rank-fusion", "reranker", "semantic-caching", "source-deduplication"],
      eligibleFoundationIds: ["hybrid-rag", "colbert-rag", "sql-structured-rag", "multimodal-rag", "graph-rag", "visual-document-rag", "agentic-search-rag", "federated-rag"],
      releaseGateConcerns: ["throughput"],
      experimentDecisionIds: ["recursive", "reranking-enhancement", "cache-aware-rag"]
    })
  },
  // The two workloads below are not part of the frozen Phase 10 set. They cover the
  // foundations whose primary store is not a chunk index.
  {
    id: "small-stable-corpus",
    input: {
      corpus: { documentCount: required(40), totalTokens: required(120000), formats: required(["html_markdown"]) },
      security: { aclStrategy: required("none") }
    },
    expected: expected(["full-context-rag", "citation-policy", "operations-baseline"], {
      optionalIds: ["cache-aware-rag"],
      retrievalPlanIds: [],
      eligibleFoundationIds: [
        "full-context-rag", "hybrid-rag", "naive-rag", "colbert-rag", "sql-structured-rag", "multimodal-rag",
        "graph-rag", "visual-document-rag", "agentic-search-rag", "federated-rag"
      ],
      indexIds: ["corpus-snapshot", "source-manifest"],
      retrievalStageIds: ["authorize-query", "normalize-query", "retrieve-candidates", "deduplicate", "pack-context"],
      experimentDecisionIds: ["full-context-rag"]
    })
  },
  {
    id: "scanned-visual-pages",
    input: {
      constraints: required(["multimodal"]),
      corpus: {
        documentCount: required(10000), formats: required(["scanned_pdf", "slide_deck"]),
        modalities: required(["text", "image"]), queryTypes: required(["visual-question-answering"])
      },
      security: { aclStrategy: required("none") }
    },
    expected: expected(["visual-document-rag", "citation-policy", "operations-baseline"], {
      optionalIds: ["cache-aware-rag", "rag-fusion"],
      retrievalPlanIds: ["page-image-retrieval", "late-interaction", "reranker"],
      eligibleFoundationIds: ["visual-document-rag", "multimodal-rag"],
      indexIds: ["page-images", "source-manifest"],
      retrievalStageIds: ["authorize-query", "normalize-query", "retrieve-candidates", "deduplicate", "pack-context"],
      testSliceIds: [...baseSlices, "modality"],
      experimentDecisionIds: ["page-based", "visual-document-rag"]
    })
  }
];

export const mandatoryControlCoverageV02: Array<{
  id: string;
  controlId: string;
  input: WorkloadSpecificationInput;
}> = [
  { id: "authorization", controlId: "permissioned-rag", input: { corpus: { documentCount: { strength: "required", value: 1000 } }, security: { aclStrategy: { strength: "required", value: "metadata-filter" } } } },
  { id: "freshness-and-deletion", controlId: "freshness-aware-rag", input: { corpus: { documentCount: { strength: "required", value: 1000 } }, ingestion: { deletionSlaMs: { strength: "required", value: 60000 } }, security: { aclStrategy: { strength: "required", value: "none" } } } },
  { id: "locality", controlId: "local-execution-control", input: { corpus: { documentCount: { strength: "required", value: 1000 } }, reliability: { localOnly: { strength: "required", value: true } }, security: { aclStrategy: { strength: "required", value: "none" } } } },
  { id: "residency", controlId: "residency-control", input: { corpus: { documentCount: { strength: "required", value: 1000 } }, security: { aclStrategy: { strength: "required", value: "none" }, dataResidency: { strength: "required", value: ["eu"] } } } },
  { id: "audit", controlId: "audit-control", input: { corpus: { documentCount: { strength: "required", value: 1000 } }, security: { aclStrategy: { strength: "required", value: "none" }, auditRequired: { strength: "required", value: true } } } }
];

export function projectV02VisualBaseline(
  architecture: CompositionalArchitecturePlan,
  blueprint: ImplementationBlueprint,
  evaluation: RagEvaluationPlan
) {
  return {
    architecture: {
      mandatoryIds: architecture.mandatory.map(({ id }) => id),
      recommendedIds: architecture.recommended.map(({ id }) => id),
      optionalIds: architecture.optional.map(({ id }) => id),
      retrievalPlanIds: architecture.retrievalPlan.map(({ id }) => id),
      eligibleFoundationIds: architecture.candidateEvaluations.filter(({ eligible }) => eligible).map(({ componentId }) => componentId)
    },
    blueprint: {
      architectureNodeIds: blueprint.architecture.nodes.map(({ id }) => id),
      architectureEdges: blueprint.architecture.edges.map(({ from, relationship, to }) => `${from}|${relationship}|${to}`),
      ingestionStepIds: blueprint.ingestion.dag.map(({ id }) => id),
      indexIds: blueprint.indexes.map(({ id }) => id),
      retrievalStageIds: blueprint.retrieval.stages.map(({ id }) => id),
      deploymentServiceIds: blueprint.deployment.services.map(({ id }) => id),
      lifecycleIds: blueprint.lifecycle.map(({ id }) => id)
    },
    evaluation: {
      releaseGateConcerns: evaluation.releaseGates.map(({ concern }) => concern),
      testSliceIds: evaluation.testSlices.map(({ id }) => id),
      experimentDecisionIds: evaluation.experiments.map(({ decisionId }) => decisionId)
    }
  };
}
