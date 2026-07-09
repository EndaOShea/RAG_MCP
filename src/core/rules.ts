import type { DecisionRule, KnowledgeBase, RagPattern } from "../../schemas/knowledge.js";
import { recommendEmbeddingModelType, recommendVectorDatabase } from "./advisory.js";

export type RecommendationInput = {
  documentCount?: number;
  fileTypes?: string[];
  contentTraits?: string[];
  constraints?: string[];
  localOnly?: boolean;
  businessCritical?: boolean;
  costSensitivity?: "low" | "medium" | "high";
  multilingual?: boolean;
  modalities?: string[];
};

export type Recommendation = {
  pattern: RagPattern;
  score: number;
  reasons: string[];
  warnings: string[];
  requiredExtras: string[];
  avoidedBecause?: string[];
};

export type RecommendationResult = {
  recommendations: Recommendation[];
  excluded: Array<{ id: string; name: string; reasons: string[] }>;
  suggestedChunking: string[];
  retrievalPlan: string[];
  suggestedProcessors: string[];
  scaleBand?: string;
  embeddingPlan: string[];
  vectorDatabasePlan: string[];
  evaluationPlan: string[];
  assumptions: string[];
};

const complexityPenalty: Record<RagPattern["complexity"], number> = {
  low: 0,
  medium: -2,
  high: -6,
  very_high: -10
};

export function recommendArchitecture(input: RecommendationInput, kb: KnowledgeBase): RecommendationResult {
  const normalized = normalizeInput(input);
  const assumptions = buildAssumptions(normalized);
  const byId = new Map(kb.ragPatterns.map((pattern) => [pattern.id, pattern]));
  const state = new Map<string, Recommendation>();
  const excluded = new Map<string, string[]>();

  for (const pattern of kb.ragPatterns) {
    state.set(pattern.id, {
      pattern,
      score: baseScore(pattern, normalized),
      reasons: [pattern.decisionGuidance],
      warnings: [...pattern.failureModes.slice(0, 1)],
      requiredExtras: [...pattern.requiredComponents],
      avoidedBecause: []
    });
  }

  for (const rule of kb.decisionRules) {
    if (!matchesRule(rule, normalized)) {
      continue;
    }

    for (const id of rule.recommend) {
      const rec = state.get(id);
      if (!rec) continue;
      rec.score += rule.score;
      rec.reasons.push(rule.explanation);
      rec.requiredExtras.push(...rule.requiredExtras);
      rec.warnings.push(...rule.warnings);
    }

    for (const id of rule.avoid) {
      const pattern = byId.get(id);
      if (!pattern) continue;
      excluded.set(id, [...(excluded.get(id) ?? []), rule.explanation]);
      const rec = state.get(id);
      if (rec) {
        rec.score -= Math.abs(rule.score);
        rec.avoidedBecause?.push(rule.explanation);
      }
    }
  }

  const recommendations = [...state.values()]
    .map((rec) => ({
      ...rec,
      requiredExtras: unique(rec.requiredExtras),
      warnings: unique(rec.warnings),
      reasons: unique(rec.reasons)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return {
    recommendations,
    excluded: [...excluded.entries()].map(([id, reasons]) => ({
      id,
      name: byId.get(id)?.name ?? id,
      reasons: unique(reasons)
    })),
    suggestedChunking: unique(recommendations.flatMap((rec) => rec.pattern.recommendedChunking)).slice(0, 8),
    retrievalPlan: unique(recommendations.flatMap((rec) => rec.pattern.retrievalFit)).slice(0, 8),
    suggestedProcessors: suggestProcessors(kb, normalized),
    scaleBand: suggestScaleBand(kb, normalized),
    embeddingPlan: suggestEmbeddings(kb, normalized),
    vectorDatabasePlan: suggestVectorDatabases(kb, normalized),
    evaluationPlan: suggestEvaluationMetrics(kb, normalized),
    assumptions
  };
}

function normalizeInput(input: RecommendationInput): Required<RecommendationInput> {
  return {
    documentCount: input.documentCount ?? 0,
    fileTypes: normalizeList(input.fileTypes),
    contentTraits: normalizeList(input.contentTraits),
    constraints: normalizeList(input.constraints),
    localOnly: input.localOnly ?? false,
    businessCritical: input.businessCritical ?? false,
    costSensitivity: input.costSensitivity ?? "low",
    multilingual: input.multilingual ?? false,
    modalities: normalizeList(input.modalities)
  };
}

function buildAssumptions(input: Required<RecommendationInput>): string[] {
  const assumptions: string[] = [];
  if (input.documentCount === 0) {
    assumptions.push("No document count was supplied, so scale-specific rules were only partially applied.");
  }
  if (input.fileTypes.length === 0) {
    assumptions.push("No file types were supplied, so document processing guidance is generic.");
  }
  return assumptions;
}

function baseScore(pattern: RagPattern, input: Required<RecommendationInput>): number {
  let score = 50 + complexityPenalty[pattern.complexity];

  if (input.documentCount > 0) {
    const withinMin = input.documentCount >= pattern.scaleRange.minDocuments;
    const withinMax = pattern.scaleRange.maxDocuments === null || input.documentCount <= pattern.scaleRange.maxDocuments;
    score += withinMin && withinMax ? 10 : -12;
  }

  if (input.localOnly && pattern.localSupport === "yes") score += 8;
  if (input.localOnly && pattern.localSupport === "partial") score -= 4;
  if (input.localOnly && pattern.localSupport === "no") score -= 18;
  if (input.businessCritical && pattern.businessSupport === "yes") score += 8;
  if (input.constraints.includes("low_latency") && pattern.latency === "low") score += 8;
  if (input.constraints.includes("low_latency") && pattern.latency === "high") score -= 12;
  if (input.constraints.includes("low_cost") && pattern.complexity === "low") score += 6;
  if (input.constraints.includes("low_cost") && pattern.complexity === "very_high") score -= 12;
  if (input.constraints.includes("security") && pattern.id === "permissioned-rag") score += 10;
  if (hasAny(input.contentTraits, pattern.goodFor)) score += 6;
  if (hasAny(input.contentTraits, pattern.badFor)) score -= 8;

  return score;
}

function matchesRule(rule: DecisionRule, input: Required<RecommendationInput>): boolean {
  const { when } = rule;

  if (when.maxDocuments !== undefined && input.documentCount > when.maxDocuments) return false;
  if (when.minDocuments !== undefined && input.documentCount < when.minDocuments) return false;
  if (when.includesFileTypes && !hasAny(input.fileTypes, when.includesFileTypes)) return false;
  if (when.contentTraits && !hasAny(input.contentTraits, when.contentTraits)) return false;
  if (when.constraints && !hasAny(input.constraints, when.constraints)) return false;

  return true;
}

function normalizeList(values: string[] | undefined): string[] {
  return unique((values ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean));
}

function hasAny(actual: string[], expected: string[]): boolean {
  const set = new Set(actual);
  return expected.some((value) => set.has(value.toLowerCase()));
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function suggestProcessors(kb: KnowledgeBase, input: Required<RecommendationInput>): string[] {
  const fileTypes = new Set(input.fileTypes);
  return kb.documentProcessors
    .filter((processor) => fileTypes.has(processor.format.toLowerCase()))
    .map((processor) => processor.format);
}

function suggestScaleBand(kb: KnowledgeBase, input: Required<RecommendationInput>): string | undefined {
  if (input.documentCount === 0) return undefined;
  return kb.scaleBands.find((band) => {
    const range = band.documentRange;
    return input.documentCount >= range.minDocuments && (range.maxDocuments === null || input.documentCount <= range.maxDocuments);
  })?.id;
}

function suggestEmbeddings(kb: KnowledgeBase, input: Required<RecommendationInput>): string[] {
  const modalities = input.modalities.length > 0
    ? input.modalities
    : [
        ...(input.fileTypes.some((type) => ["code", "ts", "js", "python"].includes(type)) ? ["code"] : []),
        ...(input.fileTypes.some((type) => ["image", "scanned_pdf", "slide_deck"].includes(type)) ? ["image"] : [])
      ];

  return recommendEmbeddingModelType(
    {
      modalities,
      localOnly: input.localOnly,
      multilingual: input.multilingual,
      constraints: input.constraints,
      costSensitivity: input.costSensitivity
    },
    kb
  ).recommendations.map((recommendation) => recommendation.id).slice(0, 5);
}

function suggestVectorDatabases(kb: KnowledgeBase, input: Required<RecommendationInput>): string[] {
  return recommendVectorDatabase(
    {
      documentCount: input.documentCount || undefined,
      needsMetadataFiltering: input.contentTraits.includes("permissions") || input.constraints.includes("security"),
      needsHybridSearch: input.contentTraits.includes("exact_terms") || input.contentTraits.includes("logs"),
      deploymentPreference: input.localOnly ? "local" : undefined,
      costSensitivity: input.costSensitivity
    },
    kb
  ).recommendations.map((recommendation) => recommendation.id).slice(0, 5);
}

function suggestEvaluationMetrics(kb: KnowledgeBase, input: Required<RecommendationInput>): string[] {
  const wanted = new Set(["faithfulness", "answer-relevance", "recall-at-k"]);
  if (input.businessCritical) {
    wanted.add("citation-coverage");
    wanted.add("abstention-accuracy");
  }
  if (input.constraints.includes("low_latency")) wanted.add("latency-p95");
  if (input.constraints.includes("low_cost")) wanted.add("cost-per-answer");
  if (input.contentTraits.includes("freshness") || input.contentTraits.includes("temporal")) wanted.add("source-freshness");
  if (input.contentTraits.includes("permissions") || input.constraints.includes("security")) wanted.add("permission-leakage-rate");
  return kb.evaluationMetrics.filter((metric) => wanted.has(metric.id)).map((metric) => metric.id);
}
