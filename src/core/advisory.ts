import type {
  ChunkingStrategy,
  CostProfile,
  DocumentProcessor,
  EmbeddingOption,
  KnowledgeBase,
  RetrievalMethod,
  VectorDatabase
} from "../../schemas/knowledge.js";
import { vectorStorePriority } from "./vector-databases.js";
import { normalizeVocabularyValues } from "./vocabulary.js";

type Scored<T> = T & {
  score: number;
  reasons: string[];
};

export type EmbeddingRecommendationInput = {
  modalities?: string[];
  localOnly?: boolean;
  multilingual?: boolean;
  constraints?: string[];
  costSensitivity?: "low" | "medium" | "high";
};

export type VectorDatabaseRecommendationInput = {
  documentCount?: number;
  needsMetadataFiltering?: boolean;
  needsHybridSearch?: boolean;
  needsQuantization?: boolean;
  deploymentPreference?: "local" | "embedded" | "server" | "managed" | "distributed";
  costSensitivity?: "low" | "medium" | "high";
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
        ...(database.multiVector ? { multiVector: database.multiVector } : {}),
        ...(database.builtInInference ? { builtInInference: database.builtInInference } : {}),
        ...(database.filteredSearch ? { filteredSearch: database.filteredSearch } : {}),
        ...(database.storageTier ? { storageTier: database.storageTier } : {}),
        ...(database.license ? { license: database.license } : {}),
        ...(database.licenseNotes ? { licenseNotes: database.licenseNotes } : {}),
        ...(database.editionNotes ? { editionNotes: database.editionNotes } : {}),
        bestFor: database.bestFor,
        cautions: database.cautions,
        operationsNotes: database.operationsNotes,
        costProfile: database.costProfile
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    notes: [
      "Prefer databases with metadata filtering for permissioned, tenant-aware, or freshness-sensitive RAG.",
      "Prefer hybrid search support when exact identifiers, acronyms, logs, or product names matter.",
      "Operational fit usually matters more than benchmark-only ANN performance.",
      "Optional fields (multiVector, builtInInference, filteredSearch, storageTier, license, editionNotes) appear only where reviewed; an absent field means not reviewed, not unsupported."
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

      const costScore = costPenalty(option.costProfile, input.costSensitivity);
      score += costScore;
      if (costScore < 0) {
        reasons.push("Higher cost profile under cost sensitivity.");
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

      const costScore = costPenalty(database.costProfile, input.costSensitivity);
      score += costScore;
      if (costScore < 0) {
        reasons.push("Higher cost profile under cost sensitivity.");
      }

      return { ...database, score, reasons };
    })
    .sort((a, b) => b.score - a.score || vectorStorePriority(a.id) - vectorStorePriority(b.id) || a.name.localeCompare(b.name))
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
  const wantedTags = new Set<string>(["answer-quality", "retrieval-quality"]);
  if (input.businessCritical) {
    wantedTags.add("citations");
    wantedTags.add("abstention");
  }
  for (const concern of concerns) wantedTags.add(concern);

  const selected = kb.evaluationMetrics.filter((metric) =>
    metric.concernTags.some((tag) => wantedTags.has(tag))
  );

  return {
    metrics: selected,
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
  const suppliedFormats = normalize(input.formats);
  const formats = normalizeFileTypes(suppliedFormats, kb);
  const traits = normalize(input.contentTraits);
  const processors = suppliedFormats.length === 0
    ? kb.documentProcessors.slice(0, 5)
    : selectProcessors(kb.documentProcessors, formats);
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

  const unmatched = unmatchedFormats(kb, input.formats);
  return {
    processors,
    ...(unmatched.length > 0 ? { unmatchedFormats: unmatched } : {}),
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

export function selectDocumentProcessors(kb: KnowledgeBase, formats?: string[]): DocumentProcessor[] {
  const suppliedFormats = normalize(formats);
  if (suppliedFormats.length === 0) return kb.documentProcessors;
  return selectProcessors(kb.documentProcessors, normalizeFileTypes(suppliedFormats, kb));
}

export type UnmatchedFormat = { format: string; reason: string; suggestion?: string };

// Formats that produced no processor guidance, so a caller is told rather than left to notice a
// missing entry: a value outside the file-type vocabulary, or a known type with no processor.
export function unmatchedFormats(kb: KnowledgeBase, formats?: string[]): UnmatchedFormat[] {
  const { diagnostics } = normalizeVocabularyValues(kb, "fileTypes", normalize(formats));
  const known = new Set(kb.documentProcessors.map(({ format }) => format.toLowerCase()));
  return diagnostics.flatMap((diagnostic): UnmatchedFormat[] => {
    if (diagnostic.status === "unknown") {
      return [{
        format: diagnostic.originalValue,
        reason: "Not a known file type or reviewed alias.",
        ...(diagnostic.suggestion ? { suggestion: diagnostic.suggestion } : {})
      }];
    }
    const canonical = diagnostic.canonicalValue ?? diagnostic.originalValue;
    return known.has(canonical.toLowerCase())
      ? []
      : [{ format: diagnostic.originalValue, reason: `Recognized as ${canonical}, but no processor guidance exists for it yet.` }];
  });
}

function selectProcessors(processors: DocumentProcessor[], formats: string[]): DocumentProcessor[] {
  return processors.filter((processor) => formats.includes(processor.format.toLowerCase()));
}

function normalizeFileTypes(formats: string[], kb: KnowledgeBase): string[] {
  return normalizeVocabularyValues(kb, "fileTypes", formats).values;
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
  const traitSet = new Set(traits);
  return methods.filter((method) => {
    if (method.id === "dense-vector" || method.id === "bm25") return true;
    return method.traitTags.some((tag) => traitSet.has(tag));
  });
}

function supportScore(value: "yes" | "partial" | "no" | "unknown"): number {
  if (value === "yes") return 2;
  if (value === "partial") return 1;
  return 0;
}

function costPenalty(profile: CostProfile | undefined, sensitivity?: "low" | "medium" | "high"): number {
  if (!profile || !sensitivity || sensitivity === "low") return 0;
  const weight = sensitivity === "high" ? 1 : 0.5;
  const tierCost = (tier: "low" | "medium" | "high") => (tier === "high" ? -6 : tier === "medium" ? -2 : 2);
  return Math.round(weight * (tierCost(profile.indexing) + tierCost(profile.query) + tierCost(profile.infra)));
}

function normalize(values: string[] | undefined): string[] {
  return [...new Set((values ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean))];
}
