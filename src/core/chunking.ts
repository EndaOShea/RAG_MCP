import type { ChunkingStrategy, KnowledgeBase } from "../../schemas/knowledge.js";

export type ChunkingRecommendationInput = {
  formats?: string[];
  modalities?: string[];
  documentStructure?: "none" | "weak" | "headings" | "pages" | "hierarchical";
  averageDocumentTokens?: number;
  maximumDocumentTokens?: number;
  embeddingContextTokens?: number;
  generatorContextTokens?: number;
  modelContextTokens?: number;
  answerGranularity?: "fact" | "paragraph" | "section" | "document";
  retrievalStrategy?: string[];
  contentTraits?: string[];
};

export type ChunkingConfiguration = {
  id: string;
  name: string;
  childSizeTokens: number;
  parentSizeTokens?: number;
  overlapTokens: number;
  metadata: string[];
  boundaryPolicy: string;
  tuningRange: { min: number; max: number };
  reasons: string[];
};

export type ChunkingRecommendationResult = {
  primary: ChunkingConfiguration;
  alternatives: ChunkingConfiguration[];
  validationExperiment: {
    baseline: string;
    candidates: number[];
    successMetrics: string[];
    guardrails: string[];
    releaseCriterion: string;
  };
};

const strategyPriority = [
  "table-aware",
  "image-aware",
  "ast-code",
  "sliding-window",
  "parent-child",
  "document-aware",
  "sentence-window",
  "recursive",
  "semantic-chunking",
  "contextual-headers"
];

export function recommendChunkingConfiguration(
  input: ChunkingRecommendationInput,
  kb: KnowledgeBase
): ChunkingRecommendationResult {
  const formats = normalize(input.formats);
  const modalities = normalize(input.modalities);
  const retrieval = normalize(input.retrievalStrategy);
  const traits = normalize(input.contentTraits);
  const ranked = kb.chunkingStrategies
    .map((strategy) => ({ strategy, score: scoreStrategy(strategy, input, formats, modalities, retrieval, traits) }))
    .sort((left, right) =>
      right.score - left.score || policyRank(left.strategy.id) - policyRank(right.strategy.id)
    );
  const configurations = ranked.slice(0, 5).map(({ strategy }) => configure(strategy, input, traits));
  const primary = configurations[0];
  if (!primary) throw new Error("No chunking strategies are available");

  return {
    primary,
    alternatives: configurations.slice(1),
    validationExperiment: {
      baseline: `${primary.id} at ${primary.childSizeTokens} tokens`,
      candidates: [...new Set([primary.tuningRange.min, primary.childSizeTokens, primary.tuningRange.max])],
      successMetrics: ["Recall@K", "nDCG", "answer groundedness", "citation correctness"],
      guardrails: ["p95 retrieval latency", "index size", "context token use", "duplicate evidence rate"],
      releaseCriterion: "Choose the smallest candidate that meets retrieval and groundedness targets without violating latency or context-budget guardrails."
    }
  };
}

function scoreStrategy(
  strategy: ChunkingStrategy,
  input: ChunkingRecommendationInput,
  formats: string[],
  modalities: string[],
  retrieval: string[],
  traits: string[]
): number {
  let score = strategy.id === "recursive" ? 15 : 0;
  const terms = [...formats, ...modalities];
  const ideal = `${strategy.id} ${strategy.idealContent.join(" ")}`.toLowerCase();
  score += terms.reduce((sum, term) => sum + (ideal.includes(term.replaceAll("_", " ")) || ideal.includes(term) ? 8 : 0), 0);
  if (formats.some((format) => ["csv", "spreadsheet", "financial_report", "api_json"].includes(format)) && strategy.id === "table-aware") score += 80;
  if ((modalities.includes("table") || formats.includes("csv") || formats.includes("spreadsheet")) && strategy.id === "table-aware") score += 60;
  if ((modalities.includes("image") || formats.some((format) => ["image", "scanned_pdf", "slide_deck"].includes(format))) && strategy.id === "image-aware") score += 80;
  if (formats.some((format) => ["code", "jupyter_notebook"].includes(format)) && strategy.id === "ast-code") score += 90;
  if (formats.some((format) => ["chat_transcript", "audio_transcript", "logs"].includes(format)) && strategy.id === "sliding-window") score += 70;
  if (input.documentStructure === "hierarchical" && ["parent-child", "hierarchical-chunking"].includes(strategy.id)) score += 50;
  if (input.documentStructure === "headings" && ["document-aware", "contextual-headers"].includes(strategy.id)) score += 45;
  if (input.documentStructure === "pages" && ["page-based", "layout-aware", "document-aware"].includes(strategy.id)) score += 45;
  if (isLongDocument(input) && strategy.id === "parent-child") score += 45;
  if (retrieval.some((value) => ["auto-merging", "parent-child"].includes(value)) && strategy.id === "parent-child") score += 50;
  if (retrieval.includes("page-image-retrieval") && strategy.id === "page-based") score += 100;
  if (input.answerGranularity === "fact" && ["sentence-window", "propositional"].includes(strategy.id)) score += 35;
  if (input.answerGranularity === "section" && ["document-aware", "parent-child"].includes(strategy.id)) score += 30;
  if (traits.includes("structural-units") && ["parent-child", "document-aware"].includes(strategy.id)) score += 60;
  return score;
}

function configure(strategy: ChunkingStrategy, input: ChunkingRecommendationInput, traits: string[]): ChunkingConfiguration {
  const structureFirst = traits.includes("structural-units");
  const context = input.generatorContextTokens ?? input.modelContextTokens;
  const granularityTarget = {
    fact: 160,
    paragraph: 350,
    section: 700,
    document: 1100
  }[input.answerGranularity ?? "paragraph"];
  const embeddingCap = input.embeddingContextTokens ? Math.floor(input.embeddingContextTokens * 0.6) : Number.POSITIVE_INFINITY;
  const generatorCap = context ? Math.floor(context * 0.15) : Number.POSITIVE_INFINITY;
  const averageDocument = input.averageDocumentTokens && input.averageDocumentTokens > 0 ? input.averageDocumentTokens : undefined;
  // A chunk larger than the typical document only pads the index with whole documents of mixed size,
  // so short documents cap the child size at their average length.
  const documentCap = averageDocument ?? Number.POSITIVE_INFINITY;
  const childSizeTokens = clamp(
    Math.min(granularityTarget, embeddingCap, generatorCap, documentCap),
    strategy.chunkSizeTokens.min,
    strategy.chunkSizeTokens.max
  );
  const overlapTokens = clamp(
    Math.round(childSizeTokens * (strategy.id === "sliding-window" ? 0.3 : 0.12)),
    strategy.overlapTokens.min,
    strategy.overlapTokens.max
  );
  const parentSizeTokens = strategy.id === "parent-child"
    ? Math.max(childSizeTokens, Math.min(childSizeTokens * 4, context ? Math.floor(context * 0.35) : childSizeTokens * 4, documentCap))
    : undefined;
  const tuningRange = {
    min: clamp(Math.round(childSizeTokens * 0.75), strategy.chunkSizeTokens.min, strategy.chunkSizeTokens.max),
    max: clamp(Math.round(childSizeTokens * 1.25), strategy.chunkSizeTokens.min, strategy.chunkSizeTokens.max)
  };

  return {
    id: strategy.id,
    name: strategy.name,
    childSizeTokens,
    ...(parentSizeTokens ? { parentSizeTokens } : {}),
    overlapTokens,
    metadata: strategy.metadataRequired,
    boundaryPolicy: structureFirst
      ? "Index native structural units (clause, section, item, or numbered element) as the retrieval unit; apply token windows only to units exceeding the child size; retain parent links; cite the structural unit, never the raw chunk."
      : boundaryPolicy(strategy.id),
    tuningRange,
    reasons: [
      ...(structureFirst
        ? ["Structure-first: the corpus declares native structural units as the retrieval and citation unit; the token sizes below are fallback caps for oversized units, not the unit definition."]
        : []),
      `Sized for ${input.answerGranularity ?? "paragraph"}-level answers.`,
      input.embeddingContextTokens ? `Capped against a ${input.embeddingContextTokens}-token embedding context.` : "No embedding context limit was supplied; the token sizes are defaults, not measurements.",
      context ? `Capped against a ${context}-token generator context.` : "No generator context limit was supplied; the token sizes are defaults, not measurements.",
      ...(averageDocument ? [documentSizeReason(averageDocument, childSizeTokens, granularityTarget)] : [])
    ]
  };
}

// Long documents need a small unit to match on and a larger parent to answer from. The maximum is the
// stronger signal; a long average implies many long documents even when the maximum is not stated.
function isLongDocument(input: ChunkingRecommendationInput): boolean {
  return (input.maximumDocumentTokens ?? 0) > 20000 || (input.averageDocumentTokens ?? 0) > 8000;
}

function documentSizeReason(averageDocument: number, childSizeTokens: number, granularityTarget: number): string {
  if (averageDocument <= granularityTarget) {
    return `The average document is ${averageDocument} tokens, no longer than the ${granularityTarget}-token target, so most documents fit in one chunk: index short documents whole and split only longer ones.`;
  }
  const perDocument = Math.ceil(averageDocument / childSizeTokens);
  return `The average document is ${averageDocument} tokens, about ${perDocument} chunks per document at this size.`;
}

function boundaryPolicy(id: string): string {
  if (id === "ast-code") return "Preserve complete symbols and syntax-tree boundaries; attach file and symbol ancestry.";
  if (id === "table-aware") return "Preserve headers, units, captions, and row groups; do not split a row across chunks.";
  if (id === "image-aware") return "Keep image, caption, OCR text, coordinates, and page anchor in one derived record.";
  if (id === "sliding-window") return "Use speaker, timestamp, event, or sentence boundaries and retain ordered window offsets.";
  if (id === "parent-child") return "Split children at semantic paragraph boundaries and parents at stable section boundaries.";
  return "Prefer headings, paragraphs, sentences, or pages over arbitrary token boundaries.";
}

function policyRank(id: string): number {
  const rank = strategyPriority.indexOf(id);
  return rank === -1 ? strategyPriority.length : rank;
}

function normalize(values: string[] | undefined): string[] {
  return (values ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
