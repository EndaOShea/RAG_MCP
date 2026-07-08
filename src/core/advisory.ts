import type {
  ChunkingStrategy,
  DocumentProcessor,
  EmbeddingOption,
  EvaluationMetric,
  KnowledgeBase,
  RetrievalMethod,
  VectorDatabase
} from "../../schemas/knowledge.js";

type Scored<T> = T & {
  score: number;
  reasons: string[];
};

export type EmbeddingRecommendationInput = {
  modalities?: string[];
  localOnly?: boolean;
  multilingual?: boolean;
  constraints?: string[];
};

export type VectorDatabaseRecommendationInput = {
  documentCount?: number;
  needsMetadataFiltering?: boolean;
  needsHybridSearch?: boolean;
  needsQuantization?: boolean;
  deploymentPreference?: "local" | "embedded" | "server" | "managed" | "distributed";
};

export type EvaluationPlanInput = {
  businessCritical?: boolean;
  concerns?: string[];
};

export type IngestionPipelineInput = {
  formats?: string[];
  contentTraits?: string[];
};

export function compareVectorDatabases(kb: KnowledgeBase, ids?: string[]) {
  const wanted = new Set((ids ?? []).map((id) => id.toLowerCase()));
  const selected = wanted.size > 0
    ? kb.vectorDatabases.filter((database) => wanted.has(database.id.toLowerCase()))
    : kb.vectorDatabases;

  return {
    databases: selected
      .map((database) => ({
        id: database.id,
        name: database.name,
        deployment: database.deployment,
        metadataFiltering: database.metadataFiltering,
        hybridSearch: database.hybridSearch,
        quantization: database.quantization,
        hnsw: database.hnsw,
        gpuSupport: database.gpuSupport,
        bestFor: database.bestFor,
        cautions: database.cautions,
        operationsNotes: database.operationsNotes
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    notes: [
      "Prefer databases with metadata filtering for permissioned, tenant-aware, or freshness-sensitive RAG.",
      "Prefer hybrid search support when exact identifiers, acronyms, logs, or product names matter.",
      "Operational fit usually matters more than benchmark-only ANN performance."
    ]
  };
}

export function recommendEmbeddingModelType(input: EmbeddingRecommendationInput, kb: KnowledgeBase) {
  const modalities = normalize(input.modalities);
  const constraints = normalize(input.constraints);

  const recommendations = kb.embeddingOptions
    .map((option): Scored<EmbeddingOption> => {
      const reasons: string[] = [];
      let score = 0;
      let matchedModality = modalities.length === 0;

      for (const modality of modalities) {
        if (option.modality.includes(modality as EmbeddingOption["modality"][number])) {
          score += 12;
          matchedModality = true;
          reasons.push(`Supports ${modality} content.`);
        }
      }
      if (!matchedModality) {
        score -= 8;
      }

      if (input.localOnly && option.localSupport === "yes") {
        score += 8;
        reasons.push("Can run locally.");
      } else if (input.localOnly && option.localSupport === "partial") {
        score += 2;
        reasons.push("Has partial local support.");
      } else if (input.localOnly && option.localSupport === "no") {
        score -= 10;
      }

      if (input.multilingual && option.multilingualSupport === "yes") {
        score += 6;
        reasons.push("Supports multilingual retrieval.");
      }

      if (constraints.includes("low_cost") && /local|small|sparse/i.test(`${option.id} ${option.name}`)) {
        score += 4;
        reasons.push("Fits low-cost constraints.");
      }

      return { ...option, score, reasons };
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 5);

  return {
    recommendations,
    assumptions: modalities.length > 0 ? [] : ["No modality was supplied, so general text embeddings are favored."]
  };
}

export function recommendVectorDatabase(input: VectorDatabaseRecommendationInput, kb: KnowledgeBase) {
  const recommendations = kb.vectorDatabases
    .map((database): Scored<VectorDatabase> => {
      const reasons: string[] = [];
      let score = 0;

      if (input.deploymentPreference && database.deployment.includes(input.deploymentPreference)) {
        score += 8;
        reasons.push(`Supports ${input.deploymentPreference} deployment.`);
      }
      if (input.needsMetadataFiltering && supportScore(database.metadataFiltering) > 0) {
        score += supportScore(database.metadataFiltering) * 4;
        reasons.push("Supports metadata filtering.");
      }
      if (input.needsHybridSearch && supportScore(database.hybridSearch) > 0) {
        score += supportScore(database.hybridSearch) * 4;
        reasons.push("Supports hybrid search.");
      }
      if (input.needsQuantization && supportScore(database.quantization) > 0) {
        score += supportScore(database.quantization) * 3;
        reasons.push("Supports quantization.");
      }
      if ((input.documentCount ?? 0) > 100000 && database.deployment.some((item) => item === "distributed" || item === "managed")) {
        score += 5;
        reasons.push("Fits larger operational scale.");
      }
      if ((input.documentCount ?? 0) < 10000 && database.deployment.some((item) => item === "local" || item === "embedded")) {
        score += 4;
        reasons.push("Fits small local deployments.");
      }

      return { ...database, score, reasons };
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 5);

  return {
    recommendations,
    assumptions: [
      "Treat vector database selection as an operations decision: backups, filtering semantics, migration path, and team familiarity matter."
    ]
  };
}

export function buildEvaluationPlan(input: EvaluationPlanInput, kb: KnowledgeBase) {
  const concerns = normalize(input.concerns);
  const selected = new Map<string, EvaluationMetric>();

  const include = (id: string) => {
    const metric = kb.evaluationMetrics.find((item) => item.id === id);
    if (metric) selected.set(metric.id, metric);
  };

  include("faithfulness");
  include("answer-relevance");
  include("recall-at-k");

  if (input.businessCritical) {
    include("citation-coverage");
    include("abstention-accuracy");
  }
  if (concerns.includes("latency")) include("latency-p95");
  if (concerns.includes("cost")) include("cost-per-answer");
  if (concerns.includes("freshness")) include("source-freshness");
  if (concerns.includes("permissions")) include("permission-leakage-rate");
  if (concerns.includes("citations")) include("citation-coverage");

  return {
    metrics: [...selected.values()],
    testSets: [
      "Golden questions with expected supporting source IDs.",
      "Adversarial questions that should abstain or ask for clarification.",
      "Permission fixtures covering allowed, denied, and recently revoked documents.",
      "Freshness fixtures covering current, stale, deleted, and superseded sources."
    ],
    cadence: "Run lightweight retrieval checks on every knowledge update and full answer-quality evaluation before release."
  };
}

export function buildIngestionPipelineGuide(input: IngestionPipelineInput, kb: KnowledgeBase) {
  const formats = normalize(input.formats);
  const traits = normalize(input.contentTraits);
  const processors = selectProcessors(kb.documentProcessors, formats);
  const chunking = selectChunking(kb.chunkingStrategies, [...formats, ...traits]);
  const retrieval = selectRetrieval(kb.retrievalMethods, traits);
  const evaluation = buildEvaluationPlan(
    {
      businessCritical: traits.includes("permissions"),
      concerns: [
        ...(traits.includes("freshness") ? ["freshness"] : []),
        ...(traits.includes("permissions") ? ["permissions"] : [])
      ]
    },
    kb
  ).metrics;

  return {
    processors,
    chunking,
    retrieval,
    evaluation,
    steps: [
      "Extract source text and modality-specific artifacts with stable source IDs.",
      "Normalize metadata before chunking so ACLs, dates, fields, and page references propagate to derived chunks.",
      "Chunk by document structure first, then add specialized table, image, log, or transcript records where needed.",
      "Index dense, lexical, and metadata fields according to retrieval requirements.",
      "Run validation fixtures before publishing the index."
    ]
  };
}

function selectProcessors(processors: DocumentProcessor[], formats: string[]): DocumentProcessor[] {
  if (formats.length === 0) return processors.slice(0, 5);
  return processors.filter((processor) => formats.includes(processor.format.toLowerCase()));
}

function selectChunking(strategies: ChunkingStrategy[], terms: string[]): ChunkingStrategy[] {
  return strategies
    .map((strategy): Scored<ChunkingStrategy> => {
      const haystack = `${strategy.id} ${strategy.name} ${strategy.summary} ${strategy.idealContent.join(" ")}`.toLowerCase();
      const score = terms.reduce((total, term) => total + (haystack.includes(term) ? 1 : 0), 0);
      return { ...strategy, score, reasons: [] };
    })
    .filter((strategy) => strategy.score > 0 || ["document-aware", "recursive", "parent-child"].includes(strategy.id))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 5);
}

function selectRetrieval(methods: RetrievalMethod[], traits: string[]): RetrievalMethod[] {
  const always = new Set(["dense-vector", "bm25"]);
  if (traits.includes("permissions") || traits.includes("freshness")) always.add("metadata-filtered-retrieval");
  if (traits.includes("repeated_questions")) always.add("semantic-caching");
  if (traits.includes("logs")) always.add("fielded-search");
  if (traits.includes("relationships")) always.add("graph-traversal");
  return methods.filter((method) => always.has(method.id));
}

function supportScore(value: "yes" | "partial" | "no" | "unknown"): number {
  if (value === "yes") return 2;
  if (value === "partial") return 1;
  return 0;
}

function normalize(values: string[] | undefined): string[] {
  return [...new Set((values ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean))];
}
