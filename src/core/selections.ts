import type { KnowledgeBase } from "../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecificationInput } from "../../schemas/workload.js";
import { recommendChunkingConfiguration, type ChunkingRecommendationInput } from "./chunking.js";
import { recommendEmbeddingConfiguration, type EmbeddingConfigurationInput } from "./embeddings.js";
import { recommendVectorStore, type VectorStoreRecommendationInput } from "./vector-databases.js";
import { buildRagEvaluationPlan } from "./evaluation.js";
import { indexFreeFoundation } from "./planner/foundations.js";
import { normalizeWorkloadSpecification } from "./specification.js";

const TOKENS_PER_PAGE = 500;
const DEFAULT_DIMENSIONS = 1024;
// Canonical vocabulary ids first; the trailing spellings are accepted aliases so direct
// (un-normalized) callers of deriveSelectorInputs still derive the same inputs.
const STRUCTURED_FORMATS = new Set([
  "pdf", "docx", "html_markdown",
  "html", "markdown", "md"
]);
const SYNTHESIS_QUERY_TYPES = new Set([
  "synthesis", "multi-hop",
  "cross-document-synthesis", "summarization", "multi_hop"
]);
// "hybrid" expresses a mixed deployment strategy, not a single store deployment target;
// no database advertises it, so passing it verbatim would empty the shortlist.
const NON_STORE_DEPLOYMENT_TARGETS = new Set(["hybrid"]);

export type DerivedInput = {
  selector: "chunking" | "embedding" | "vectorStore";
  field: string;
  value: unknown;
  derivedFrom: string;
  rationale: string;
};

export type VectorCountEstimateInput = {
  estimatedChunkCount?: number;
  documentCount?: number;
  totalPageCount?: number;
  averagePagesPerDocument?: number;
  p95PagesPerDocument?: number;
  maximumPagesPerDocument?: number;
  totalTokens?: number;
  childSizeTokens?: number;
};

export type VectorCountEstimate = {
  vectorCount: number;
  derivedFrom: string;
  basis: string;
};

// The single conservative-floor chain for estimating vector count from corpus signals.
// Both the selections derivation and the design summary must use this exact chain so
// one design response never carries two different vector counts. Priority: a caller-
// supplied chunk count wins outright; otherwise, once a child chunk size is known,
// total tokens divided by that child size beats the page-based floor; otherwise fall
// back to the conservative floor of one vector per document or supplied/derived page.
export function estimateVectorCount(input: VectorCountEstimateInput): VectorCountEstimate | undefined {
  if (input.estimatedChunkCount !== undefined) {
    return {
      vectorCount: input.estimatedChunkCount,
      derivedFrom: "corpus.estimatedChunkCount",
      basis: "caller-supplied estimated chunk count"
    };
  }
  if (input.totalTokens !== undefined && input.childSizeTokens !== undefined) {
    return {
      vectorCount: Math.ceil(input.totalTokens / Math.max(1, input.childSizeTokens)),
      derivedFrom: "corpus.totalTokens ÷ chunking.primary.childSizeTokens",
      basis: "total tokens divided by the proposed child chunk size"
    };
  }
  const totalPages = input.totalPageCount ?? (
    input.documentCount !== undefined && input.averagePagesPerDocument !== undefined
      ? Math.ceil(input.documentCount * input.averagePagesPerDocument)
      : input.documentCount !== undefined && input.p95PagesPerDocument !== undefined
        ? Math.ceil(input.documentCount * input.p95PagesPerDocument)
        : input.documentCount !== undefined && input.maximumPagesPerDocument !== undefined
          ? input.documentCount * input.maximumPagesPerDocument
          : undefined
  );
  if (input.documentCount === undefined && totalPages === undefined) return undefined;
  const vectorCount = Math.max(input.documentCount ?? 0, totalPages ?? 0);
  const [derivedFrom, basis] = input.totalPageCount !== undefined
    ? ["corpus.documentCount / corpus.totalPageCount", "a conservative floor of one vector per document or supplied page, whichever is larger"]
    : input.averagePagesPerDocument !== undefined
      ? ["corpus.documentCount × corpus.averagePagesPerDocument", "average pages per document multiplied by document count"]
      : input.p95PagesPerDocument !== undefined
        ? ["corpus.documentCount × corpus.p95PagesPerDocument", "p95 pages per document multiplied by document count as a conservative planning estimate"]
        : input.maximumPagesPerDocument !== undefined
          ? ["corpus.documentCount × corpus.maximumPagesPerDocument", "maximum pages per document multiplied by document count as a worst-case planning bound"]
          : ["corpus.documentCount", "a conservative floor of one vector per document"];
  return { vectorCount, derivedFrom, basis };
}

export type SystemSelections = {
  chunking?: ReturnType<typeof recommendChunkingConfiguration>;
  embedding?: ReturnType<typeof recommendEmbeddingConfiguration>;
  vectorStore?: ReturnType<typeof recommendVectorStore>;
  evaluation?: ReturnType<typeof buildRagEvaluationPlan>;
  derivedInputs: DerivedInput[];
  omissions: string[];
};

export function deriveSelectorInputs(
  workload: WorkloadSpecificationInput,
  selectedComponentIds: readonly string[],
  retrievalPlanIds: readonly string[] = []
): {
  chunking: ChunkingRecommendationInput;
  embedding: EmbeddingConfigurationInput;
  vectorStore: VectorStoreRecommendationInput;
  derivedInputs: DerivedInput[];
} {
  const derivedInputs: DerivedInput[] = [];
  const record = (selector: DerivedInput["selector"], field: string, value: unknown, derivedFrom: string, rationale: string): void => {
    derivedInputs.push({ selector, field, value, derivedFrom, rationale });
  };

  const formats = known<string[]>(workload.corpus?.formats) ?? [];
  const modalities = known<string[]>(workload.corpus?.modalities);
  const contentTraits = known<string[]>(workload.corpus?.contentTraits) ?? [];
  const languages = known<string[]>(workload.corpus?.languages);
  const suppliedQueryTypes = known<string[]>(workload.corpus?.queryTypes);
  const queryTypes = suppliedQueryTypes ?? [];
  const documentCount = known<number>(workload.corpus?.documentCount);
  const averagePages = known<number>(workload.corpus?.averagePagesPerDocument);
  const totalPageCount = known<number>(workload.corpus?.totalPageCount);
  const p95Pages = known<number>(workload.corpus?.p95PagesPerDocument);
  const estimatedChunkCount = known<number>(workload.corpus?.estimatedChunkCount);
  const averageDocumentTokens = known<number>(workload.corpus?.averageDocumentTokens);
  const maximumDocumentTokens = known<number>(workload.corpus?.maximumDocumentTokens);
  const maximumPages = known<number>(workload.corpus?.maximumPagesPerDocument);
  const piiClassification = known<string>(workload.security?.piiClassification);
  const aclStrategy = known<string>(workload.security?.aclStrategy);
  const tenancyModel = known<string>(workload.security?.tenancyModel);
  const businessCritical = known<boolean>(workload.operational?.businessCritical);
  const costSensitivity = known<"low" | "medium" | "high">(workload.operational?.costSensitivity);
  const deploymentPreference = known<string[]>(workload.operational?.deploymentPreference);
  const localOnly = known<boolean>(workload.reliability?.localOnly);
  const createsPerHour = known<number>(workload.ingestion?.createsPerHour) ?? 0;
  const updatesPerHour = known<number>(workload.ingestion?.updatesPerHour) ?? 0;

  // Chunking
  const chunking: ChunkingRecommendationInput = {};
  if (formats.length > 0) chunking.formats = formats;
  if (modalities) chunking.modalities = modalities;
  if (retrievalPlanIds.length > 0) {
    chunking.retrievalStrategy = [...retrievalPlanIds];
    record("chunking", "retrievalStrategy", chunking.retrievalStrategy, "composed architecture", "The composed retrieval plan constrains which chunking strategies fit the request-time path.");
  }
  if (formats.some((format) => STRUCTURED_FORMATS.has(format.toLowerCase()))) {
    chunking.documentStructure = "headings";
    record("chunking", "documentStructure", "headings", "corpus.formats", "Structured document formats carry heading or section boundaries.");
  } else if (formats.length > 0) {
    chunking.documentStructure = "weak";
    record("chunking", "documentStructure", "weak", "corpus.formats", "No declared format guarantees stable structural boundaries.");
  }
  if (contentTraits.length > 0) {
    chunking.contentTraits = contentTraits;
    record("chunking", "contentTraits", contentTraits, "corpus.contentTraits", "Declared content traits steer strategy scoring toward trait-native chunking.");
  }
  if (contentTraits.includes("structural-units")) {
    chunking.documentStructure = "hierarchical";
    record("chunking", "documentStructure", "hierarchical", "corpus.contentTraits", "Structural-unit corpora carry native hierarchical boundaries that outrank format-derived structure.");
  }
  chunking.answerGranularity = queryTypes.some((type) => SYNTHESIS_QUERY_TYPES.has(type)) ? "section" : "paragraph";
  if (suppliedQueryTypes !== undefined) {
    record(
      "chunking", "answerGranularity", chunking.answerGranularity, "corpus.queryTypes",
      chunking.answerGranularity === "section"
        ? "Synthesis-style query types benefit from section-level evidence."
        : "Fact and procedural lookups resolve at paragraph granularity."
    );
  } else {
    record(
      "chunking", "answerGranularity", chunking.answerGranularity, "assumption",
      "No query types were supplied; paragraph granularity is assumed as the safer default for fact and procedural lookups."
    );
  }
  if (averageDocumentTokens !== undefined) {
    chunking.averageDocumentTokens = averageDocumentTokens;
  } else if (averagePages !== undefined) {
    chunking.averageDocumentTokens = averagePages * TOKENS_PER_PAGE;
    record("chunking", "averageDocumentTokens", chunking.averageDocumentTokens, "corpus.averagePagesPerDocument", `Estimated at ${TOKENS_PER_PAGE} tokens per page.`);
  }
  if (maximumDocumentTokens !== undefined) {
    chunking.maximumDocumentTokens = maximumDocumentTokens;
  } else if (maximumPages !== undefined) {
    chunking.maximumDocumentTokens = maximumPages * TOKENS_PER_PAGE;
    record("chunking", "maximumDocumentTokens", chunking.maximumDocumentTokens, "corpus.maximumPagesPerDocument", `Estimated at ${TOKENS_PER_PAGE} tokens per page.`);
  }

  // Embedding
  const embedding: EmbeddingConfigurationInput = {};
  if (modalities) embedding.modalities = modalities;
  if (languages) embedding.languages = languages;
  if ((languages?.length ?? 0) > 1) {
    embedding.multilingualRequired = true;
    record("embedding", "multilingualRequired", true, "corpus.languages", "More than one corpus language is declared.");
  }
  if (localOnly !== undefined) embedding.localOnly = localOnly;
  if (piiClassification === "confirmed") {
    embedding.privacy = "no-external-processing";
    record("embedding", "privacy", "no-external-processing", "security.piiClassification", "Confirmed PII should not leave the processing boundary by default.");
  }
  if (createsPerHour + updatesPerHour > 0) {
    embedding.ingestionDocumentsPerHour = createsPerHour + updatesPerHour;
    record("embedding", "ingestionDocumentsPerHour", embedding.ingestionDocumentsPerHour, "ingestion.createsPerHour + ingestion.updatesPerHour", "Combined ingestion rate drives embedding throughput needs.");
  }
  if (costSensitivity) embedding.costSensitivity = costSensitivity;
  const pageImageRetrieval = retrievalPlanIds.includes("page-image-retrieval");
  if (pageImageRetrieval) {
    embedding.retrievalStrategy = [...retrievalPlanIds];
    record("embedding", "retrievalStrategy", embedding.retrievalStrategy, "composed architecture", "Page-image retrieval needs an embedding family that embeds whole pages as images.");
  }

  // Vector store. The capacity estimate uses the shared conservative-floor chain so one
  // design response never carries two different vector counts.
  const vectorStore: VectorStoreRecommendationInput = {};
  const initialEstimate = estimateVectorCount({
    estimatedChunkCount, documentCount, totalPageCount,
    averagePagesPerDocument: averagePages, p95PagesPerDocument: p95Pages, maximumPagesPerDocument: maximumPages
  });
  if (initialEstimate) {
    vectorStore.vectorCount = initialEstimate.vectorCount;
    if (estimatedChunkCount === undefined) {
      record("vectorStore", "vectorCount", initialEstimate.vectorCount, initialEstimate.derivedFrom, `Estimated as ${initialEstimate.basis}.`);
    }
  }
  vectorStore.dimensions = DEFAULT_DIMENSIONS;
  record("vectorStore", "dimensions", DEFAULT_DIMENSIONS, "assumption", "Typical mid-size embedding dimension; refine after embedding selection.");
  vectorStore.metadataFiltering = (aclStrategy && aclStrategy !== "none") || (tenancyModel && tenancyModel !== "single-tenant") ? "required" : "preferred";
  record("vectorStore", "metadataFiltering", vectorStore.metadataFiltering, "security.aclStrategy / security.tenancyModel", vectorStore.metadataFiltering === "required" ? "Authorization or tenancy demands filterable metadata." : "No authorization requirement; filtering remains preferred for versioning.");
  const retrievalMethods = new Set(retrievalPlanIds);
  const hybridRetrievalSelected = selectedComponentIds.includes("hybrid-rag") ||
    (retrievalMethods.has("bm25") && retrievalMethods.has("dense-vector") && retrievalMethods.has("reciprocal-rank-fusion"));
  vectorStore.hybridSearch = hybridRetrievalSelected ? "required" : "preferred";
  record(
    "vectorStore", "hybridSearch", vectorStore.hybridSearch, "composed architecture",
    vectorStore.hybridSearch === "required"
      ? "The composed retrieval plan combines lexical and dense retrieval, so hybrid-search support is required."
      : "The retrieval plan does not require combined lexical and dense search; capability remains preferred."
  );
  if (pageImageRetrieval) {
    vectorStore.multiVector = "required";
    record("vectorStore", "multiVector", "required", "composed architecture", "Page-image retrieval stores many vectors per page and scores them by late interaction, so multi-vector support is required.");
  }
  if (businessCritical) {
    vectorStore.backupRequired = true;
    record("vectorStore", "backupRequired", true, "operational.businessCritical", "Business-critical workloads require restorable backups.");
  }
  if (localOnly) {
    vectorStore.deploymentRequired = ["local", "embedded", "server"];
    record("vectorStore", "deploymentRequired", vectorStore.deploymentRequired, "reliability.localOnly", "Local-only workloads exclude managed deployment targets.");
  } else if (deploymentPreference && deploymentPreference.length > 0) {
    const storeTargets = deploymentPreference.filter((target) => !NON_STORE_DEPLOYMENT_TARGETS.has(target));
    if (storeTargets.length > 0) {
      vectorStore.deploymentRequired = storeTargets;
      record(
        "vectorStore", "deploymentRequired", storeTargets, "operational.deploymentPreference",
        storeTargets.length < deploymentPreference.length
          ? "Deployment preference strengthened to a hard store requirement; \"hybrid\" describes a mixed deployment strategy, not a store deployment target, so it does not exclude stores."
          : "Deployment preference strengthened to a hard requirement so incompatible stores are excluded rather than merely down-ranked."
      );
    }
  }
  const averageQps = known<number>(workload.traffic?.averageQps);
  const peakQps = known<number>(workload.traffic?.peakQps);
  const peakConcurrency = known<number>(workload.traffic?.peakConcurrency);
  const tenantCount = known<number>(workload.security?.tenantCount);
  const availabilityTargetPercent = known<number>(workload.reliability?.availabilityTargetPercent);
  if (averageQps !== undefined) vectorStore.averageQps = averageQps;
  if (peakQps !== undefined) vectorStore.peakQps = peakQps;
  if (peakConcurrency !== undefined) vectorStore.peakConcurrency = peakConcurrency;
  if (tenantCount !== undefined) vectorStore.tenantCount = tenantCount;
  if (availabilityTargetPercent !== undefined) vectorStore.availabilityTargetPercent = availabilityTargetPercent;
  if (costSensitivity) vectorStore.costSensitivity = costSensitivity;

  return { chunking, embedding, vectorStore, derivedInputs };
}

export function buildSystemSelections(
  workload: WorkloadSpecificationInput,
  selectedComponentIds: readonly string[],
  kb: KnowledgeBase,
  retrievalPlanIds: readonly string[] = []
): SystemSelections {
  // Alias spellings ("summarization", "html", "saas") must derive the same inputs as
  // canonical vocabulary ids, so normalize before deriving. Derivation never throws:
  // if normalization fails, derive from the raw workload instead.
  let specification = workload;
  try {
    specification = normalizeWorkloadSpecification(workload, kb);
  } catch {
    specification = workload;
  }
  const { chunking, embedding, vectorStore, derivedInputs } = deriveSelectorInputs(specification, selectedComponentIds, retrievalPlanIds);
  const omissions: string[] = [];
  const attempt = <T>(name: string, run: () => T): T | undefined => {
    try {
      return run();
    } catch (error) {
      omissions.push(`${name} selection omitted: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  };
  // A foundation that builds no chunk or embedding index has nothing for these selectors
  // to size. Say so rather than recommend a chunk size, embedding, or store it will not use.
  const indexFree = indexFreeFoundation(selectedComponentIds);
  if (indexFree) {
    const name = kb.architectureComponents.find(({ id }) => id === indexFree)?.name ?? indexFree;
    for (const selector of ["chunking", "embedding", "vectorStore"]) {
      omissions.push(`${selector} selection omitted: ${name} builds no chunk or embedding index.`);
    }
    return {
      evaluation: attempt("evaluation", () => buildRagEvaluationPlan(workload, kb)),
      derivedInputs: derivedInputs.filter(({ selector }) => !["chunking", "embedding", "vectorStore"].includes(selector)),
      omissions
    };
  }
  const chunkingSelection = attempt("chunking", () => recommendChunkingConfiguration(chunking, kb));
  // With a selected child chunk size the supplied token volume beats the page-based
  // floor. The displayed capacity (design summary) reads this same recorded value, so
  // it always matches what was actually fed to the vector-store selector below.
  const totalTokens = known<number>(specification.corpus?.totalTokens);
  const estimatedChunkCount = known<number>(specification.corpus?.estimatedChunkCount);
  if (chunkingSelection && estimatedChunkCount === undefined && totalTokens !== undefined) {
    const refined = estimateVectorCount({
      estimatedChunkCount, totalTokens, childSizeTokens: chunkingSelection.primary.childSizeTokens
    });
    if (refined) {
      vectorStore.vectorCount = refined.vectorCount;
      const entry: DerivedInput = {
        selector: "vectorStore", field: "vectorCount", value: refined.vectorCount,
        derivedFrom: refined.derivedFrom,
        rationale: `Estimated as ${refined.basis}.`
      };
      const index = derivedInputs.findIndex(({ selector, field }) => selector === "vectorStore" && field === "vectorCount");
      if (index >= 0) derivedInputs[index] = entry; else derivedInputs.push(entry);
    }
  }
  return {
    chunking: chunkingSelection,
    embedding: attempt("embedding", () => recommendEmbeddingConfiguration(embedding, kb)),
    vectorStore: attempt("vectorStore", () => recommendVectorStore(vectorStore, kb)),
    evaluation: attempt("evaluation", () => buildRagEvaluationPlan(workload, kb)),
    derivedInputs,
    omissions
  };
}

function known<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}
