import type { IndexContract, PolicyContract, RetrievalStage } from "../../../schemas/blueprint.js";
import type { CompositionalArchitecturePlan } from "../../../schemas/architecture.js";
import type { WorkloadSpecification } from "../../../schemas/workload.js";
import { componentProvenance, knownValue, policy, policyProvenance, requirementProvenance } from "./shared.js";

export interface RetrievalBlueprint {
  indexes: IndexContract[];
  retrieval: { stages: RetrievalStage[]; fusionMethod: PolicyContract; deduplication: PolicyContract; contextBudget: PolicyContract };
  authorization: { enforcementPoints: PolicyContract[] };
  freshness: { policies: PolicyContract[] };
}

export function generateRetrievalBlueprint(specification: WorkloadSpecification, architecture: CompositionalArchitecturePlan): RetrievalBlueprint {
  const ids = new Set(architecture.selectedComponentIds);
  const retrievalIds = new Set(architecture.retrievalPlan.map(({ id }) => id));
  const hybrid = ids.has("hybrid-rag") ||
    (retrievalIds.has("bm25") && retrievalIds.has("dense-vector") && retrievalIds.has("reciprocal-rank-fusion"));
  const rerank = ids.has("reranking-enhancement");
  const parentChild = ids.has("parent-child-rag");
  const permissioned = ids.has("permissioned-rag");
  const timeout = knownValue(specification.latency?.timeoutMs);
  const contextTokens = Math.max(2048, Math.min(16000, Math.floor((knownValue(specification.corpus?.maximumDocumentTokens) ?? 12000) / 2)));
  const foundationId = selectedFoundation(architecture);
  const fusionSourceIds = architecture.retrievalPlan.find(({ id }) => id === "reciprocal-rank-fusion")?.sourceComponentIds ?? [];
  const retrievalSourceId = fusionSourceIds.includes(foundationId) ? foundationId : fusionSourceIds[0] ?? foundationId;
  const provenance = componentProvenance(retrievalSourceId, "The selected retrieval foundation determines the request path.");
  const stages: RetrievalStage[] = [
    stage("authorize-query", 1, "Resolve tenant, principal groups, policy version, and permitted source scope.", undefined, provenance),
    stage("normalize-query", 2, "Normalize and classify the query without removing security scope.", undefined, policyProvenance("query-normalization", "Stable normalization makes retrieval behavior reproducible.")),
    stage("retrieve-candidates", 3, hybrid ? "Retrieve 60 dense and 60 lexical candidates with identical ACL filters." : "Retrieve 80 candidates from the selected foundation with ACL filters.", hybrid ? 120 : 80, provenance),
    ...(hybrid ? [stage("fuse-candidates", 4, "Fuse dense and lexical ranks with reciprocal rank fusion (RRF k=60).", 80, provenance)] : []),
    ...(rerank ? [stage("rerank", hybrid ? 5 : 4, "Rerank the best 50 fused candidates and retain 12.", 50, componentProvenance("reranking-enhancement", "The selected reranking component requires a bounded precision stage."))] : []),
    stage("deduplicate", rerank ? 6 : hybrid ? 5 : 4, "Deduplicate by source version and overlapping normalized offsets; retain the highest score.", 12, policyProvenance("retrieval-deduplication", "Duplicate evidence wastes context and can distort confidence.")),
    ...(parentChild ? [stage("expand-context", rerank ? 7 : hybrid ? 6 : 5, "Replace selected child hits with bounded parent sections while preserving child citations.", 8, componentProvenance("parent-child-rag", "The selected context component expands evidence after ranking."))] : []),
    stage("pack-context", parentChild ? (rerank ? 8 : hybrid ? 7 : 6) : (rerank ? 7 : hybrid ? 6 : 5), `Pack evidence up to ${contextTokens} tokens, preserving rank, source diversity, and citation anchors.`, 8, policyProvenance("context-budget-v0.2", "A bounded default leaves room for instructions, query, and answer."))
  ];
  stages.forEach((item, index) => {
    item.order = index + 1;
  });
  if (timeout !== undefined) for (const item of stages) item.timeoutMs = Math.max(25, Math.floor(timeout * 0.7 / stages.length));

  const indexes: IndexContract[] = [index("dense-chunks", "Semantic chunk retrieval", ["embedding", "tenantId", "aclSnapshotId", "sourceId", "version"], permissioned), index("source-manifest", "Active source versions, lineage, freshness, and tombstones", ["sourceId", "activeVersion", "contentHash", "deletedAt"], permissioned)];
  if (hybrid) indexes.splice(1, 0, index("lexical-chunks", "Exact term and identifier retrieval", ["text", "tenantId", "aclSnapshotId", "sourceId", "version"], permissioned));

  return {
    indexes,
    retrieval: {
      stages,
      fusionMethod: policy("fusion", hybrid ? "Reciprocal rank fusion with k=60 over independently ranked dense and lexical lists." : "No cross-retriever fusion; retain calibrated foundation scores.", "If one retriever fails, continue only when authorization filters were applied and label the response degraded.", provenance, hybrid ? "required" : "recommended-default"),
      deduplication: policy("deduplication", "Collapse identical source-version offsets, then suppress highly overlapping spans while preserving source diversity.", "Prefer the higher-ranked candidate and preserve all contributing citation anchors.", policyProvenance("retrieval-deduplication", "Deterministic deduplication avoids duplicate context.")),
      contextBudget: policy("context-budget", `${contextTokens} evidence tokens; begin with at most 8 packed passages and tune against groundedness and latency.`, "Reduce lowest-ranked redundant passages before truncating an individual cited passage.", policyProvenance("context-budget-v0.2", "This is a bounded starting default, not a universal optimum."))
    },
    authorization: { enforcementPoints: [
      policy("query-scope", "Resolve identity and deny by default before routing or retrieval.", "Return an authorization error; never broaden scope.", permissioned ? requirementProvenance("security.aclStrategy", "Authorization is a workload requirement.") : policyProvenance("deny-by-default", "A safe baseline keeps security scope explicit."), "required"),
      policy("retriever-filter", "Apply tenant and ACL predicates inside every retriever before top-k selection.", "Fail closed if a retriever cannot enforce the predicate.", permissioned ? componentProvenance("permissioned-rag", "The mandatory permission control requires pre-retrieval filtering.") : policyProvenance("retrieval-authorization", "Post-filtering can leak rankings and reduce recall."), "required"),
      policy("citation-recheck", "Revalidate source access before returning each citation or cached answer.", "Remove inaccessible evidence and abstain if support becomes insufficient.", policyProvenance("citation-authorization", "Authorization can change after indexing or cache creation."), "required")
    ] },
    freshness: { policies: [
      policy("version-publication", "Query only the active immutable index manifest and publish new versions atomically.", "Continue on the previous manifest and alert when publication fails.", specification.ingestion?.freshnessSlaMs ? requirementProvenance("ingestion.freshnessSlaMs", "Freshness must be measurable at publication.") : policyProvenance("atomic-index-publication", "Atomic manifests prevent mixed source versions."), "required"),
      policy("cache-invalidation", "Include tenant, ACL policy version, source manifest version, and pipeline version in cache keys.", "Bypass cache when a version cannot be resolved.", policyProvenance("freshness-cache-boundary", "Versioned keys prevent stale or cross-policy reuse."), "required")
    ] }
  };
}

function stage(id: string, order: number, action: string, candidateCount: number | undefined, provenance: ReturnType<typeof policyProvenance>): RetrievalStage {
  return { id, order, action, ...(candidateCount ? { candidateCount } : {}), disposition: "required", provenance };
}

function index(id: string, purpose: string, fields: string[], permissioned: boolean): IndexContract {
  return { id, purpose, recordType: id === "source-manifest" ? "source-record" : "chunk-record", fields, partitioning: permissioned ? "Partition by tenant boundary; shard within tenant by stable source hash." : "Shard by stable source hash and isolate environments.", filteringOrder: ["tenant boundary", "ACL policy/version", "active source version", "content filters", "similarity/rank"], disposition: "required", provenance: policyProvenance("index-layout-v0.2", "The layout supports authorization, versioning, and deterministic retrieval.") };
}

function selectedFoundation(plan: CompositionalArchitecturePlan): string {
  return plan.recommended.find(({ layer }) => layer === "retrieval-foundation")?.id ?? "retrieval-foundation";
}
