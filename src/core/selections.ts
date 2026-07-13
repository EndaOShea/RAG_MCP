import type { KnowledgeBase } from "../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecificationInput } from "../../schemas/workload.js";
import { recommendChunkingConfiguration, type ChunkingRecommendationInput } from "./chunking.js";
import { recommendEmbeddingConfiguration, type EmbeddingConfigurationInput } from "./embeddings.js";
import { recommendVectorStore, type VectorStoreRecommendationInput } from "./vector-databases.js";
import { buildRagEvaluationPlan } from "./evaluation.js";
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
  const languages = known<string[]>(workload.corpus?.languages);
  const queryTypes = known<string[]>(workload.corpus?.queryTypes) ?? [];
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
  chunking.answerGranularity = queryTypes.some((type) => SYNTHESIS_QUERY_TYPES.has(type)) ? "section" : "paragraph";
  record(
    "chunking", "answerGranularity", chunking.answerGranularity, "corpus.queryTypes",
    chunking.answerGranularity === "section"
      ? "Synthesis-style query types benefit from section-level evidence."
      : "Fact and procedural lookups resolve at paragraph granularity."
  );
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

  // Vector store. The capacity estimate mirrors the design summary's conservative floor
  // exactly so one design response never carries two different vector counts.
  const vectorStore: VectorStoreRecommendationInput = {};
  const totalPages = totalPageCount ?? (
    documentCount !== undefined && averagePages !== undefined
      ? Math.ceil(documentCount * averagePages)
      : documentCount !== undefined && p95Pages !== undefined
        ? Math.ceil(documentCount * p95Pages)
        : documentCount !== undefined && maximumPages !== undefined
          ? documentCount * maximumPages
          : undefined
  );
  if (estimatedChunkCount !== undefined) {
    vectorStore.vectorCount = estimatedChunkCount;
  } else if (documentCount !== undefined || totalPages !== undefined) {
    vectorStore.vectorCount = Math.max(documentCount ?? 0, totalPages ?? 0);
    const [derivedFrom, basis] = totalPageCount !== undefined
      ? ["corpus.documentCount / corpus.totalPageCount", "a conservative floor of one vector per document or supplied page, whichever is larger"]
      : averagePages !== undefined
        ? ["corpus.documentCount × corpus.averagePagesPerDocument", "average pages per document multiplied by document count"]
        : p95Pages !== undefined
          ? ["corpus.documentCount × corpus.p95PagesPerDocument", "p95 pages per document multiplied by document count as a conservative planning estimate"]
          : maximumPages !== undefined
            ? ["corpus.documentCount × corpus.maximumPagesPerDocument", "maximum pages per document multiplied by document count as a worst-case planning bound"]
            : ["corpus.documentCount", "a conservative floor of one vector per document"];
    record("vectorStore", "vectorCount", vectorStore.vectorCount, derivedFrom, `Estimated as ${basis}.`);
  }
  vectorStore.dimensions = DEFAULT_DIMENSIONS;
  record("vectorStore", "dimensions", DEFAULT_DIMENSIONS, "assumption", "Typical mid-size embedding dimension; refine after embedding selection.");
  vectorStore.metadataFiltering = (aclStrategy && aclStrategy !== "none") || tenancyModel ? "required" : "preferred";
  record("vectorStore", "metadataFiltering", vectorStore.metadataFiltering, "security.aclStrategy / security.tenancyModel", vectorStore.metadataFiltering === "required" ? "Authorization or tenancy demands filterable metadata." : "No authorization requirement; filtering remains preferred for versioning.");
  vectorStore.hybridSearch = selectedComponentIds.includes("hybrid-rag") ? "required" : "preferred";
  record("vectorStore", "hybridSearch", vectorStore.hybridSearch, "composed architecture", vectorStore.hybridSearch === "required" ? "The composed architecture selected the hybrid retrieval foundation." : "Hybrid retrieval was not selected; capability remains preferred.");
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
  const chunkingSelection = attempt("chunking", () => recommendChunkingConfiguration(chunking, kb));
  // With a selected child chunk size the supplied token volume beats the page-based
  // floor, matching the design summary's capacity chain exactly.
  const totalTokens = known<number>(specification.corpus?.totalTokens);
  const estimatedChunkCount = known<number>(specification.corpus?.estimatedChunkCount);
  if (chunkingSelection && estimatedChunkCount === undefined && totalTokens !== undefined) {
    vectorStore.vectorCount = Math.ceil(totalTokens / Math.max(1, chunkingSelection.primary.childSizeTokens));
    const entry: DerivedInput = {
      selector: "vectorStore", field: "vectorCount", value: vectorStore.vectorCount,
      derivedFrom: "corpus.totalTokens ÷ chunking.primary.childSizeTokens",
      rationale: "Estimated as total tokens divided by the proposed child chunk size."
    };
    const index = derivedInputs.findIndex(({ selector, field }) => selector === "vectorStore" && field === "vectorCount");
    if (index >= 0) derivedInputs[index] = entry; else derivedInputs.push(entry);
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
