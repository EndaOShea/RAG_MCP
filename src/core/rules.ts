import type { CostProfile, DecisionRule, KnowledgeBase, RagPattern } from "../../schemas/knowledge.js";
import { buildEvaluationPlan, recommendEmbeddingModelType, recommendVectorDatabase } from "./advisory.js";

export type Tier = "low" | "medium" | "high";

export type RecommendationInput = {
  documentCount?: number;
  fileTypes?: string[];
  contentTraits?: string[];
  constraints?: string[];
  localOnly?: boolean;
  businessCritical?: boolean;
  latencyBudgetMs?: number;
  costSensitivity?: Tier;
  queryVolume?: number;
  multilingual?: boolean;
  modalities?: string[];
  updateFrequency?: "static" | "periodic" | "realtime";
};

export type ArchitectureCandidate = {
  id: string;
  name: string;
  fitStatus: "fits" | "excluded";
  fitSummary: string;
  excludedBecause: string[];
  score: number;
  latency: RagPattern["latency"];
  scaleFit: "within" | "below_min" | "above_max" | "unknown";
  costProfile?: CostProfile;
  pros: string[];
  cons: string[];
  requiredExtras: string[];
  warnings: string[];
};

export type ArchitectureRecommendationResult = {
  advisory: string;
  primary?: ArchitectureCandidate;
  alternatives: ArchitectureCandidate[];
  excluded: ArchitectureCandidate[];
  assumptions: string[];
  suggestedChunking: string[];
  retrievalPlan: string[];
  suggestedProcessors: string[];
  scaleBand?: string;
  embeddingPlan: string[];
  vectorDatabasePlan: string[];
  evaluationPlan: string[];
};

type NormalizedRecommendationInput = Required<RecommendationInput>;

type RuleEffect = {
  scoreDelta: number;
  explanations: string[];
  requiredExtras: string[];
  warnings: string[];
  avoidedBecause: string[];
};

const complexityPenalty: Record<RagPattern["complexity"], number> = {
  low: 0,
  medium: -2,
  high: -6,
  very_high: -10
};

export function recommendArchitecture(input: RecommendationInput, kb: KnowledgeBase): ArchitectureRecommendationResult {
  const spec = normalizeInput(input);
  const assumptions = buildAssumptions(spec);
  const ruleEffects = buildRuleEffects(kb, spec);
  const candidates = kb.ragPatterns.map((pattern) => buildCandidate(pattern, spec, ruleEffects.get(pattern.id)));

  const fits = candidates.filter((candidate) => candidate.fitStatus === "fits").sort((a, b) => b.score - a.score);
  const excluded = candidates.filter((candidate) => candidate.fitStatus === "excluded");
  const [primary, ...alternatives] = fits;
  const surfaced = primary ? [primary, ...alternatives] : [];
  const patternById = new Map(kb.ragPatterns.map((pattern) => [pattern.id, pattern]));

  return {
    advisory:
      "Ordering is an advisory default, not a verdict. Override with domain context the tool cannot see, and re-call with adjusted constraints for another version.",
    primary,
    alternatives: alternatives.slice(0, 4),
    excluded,
    assumptions,
    suggestedChunking: unique(
      surfaced.flatMap((candidate) => patternById.get(candidate.id)?.recommendedChunking ?? [])
    ).slice(0, 8),
    retrievalPlan: unique(
      surfaced.flatMap((candidate) => patternById.get(candidate.id)?.retrievalFit ?? [])
    ).slice(0, 8),
    suggestedProcessors: suggestProcessors(kb, spec),
    scaleBand: suggestScaleBand(kb, spec),
    embeddingPlan: suggestEmbeddings(kb, spec),
    vectorDatabasePlan: suggestVectorDatabases(kb, spec),
    evaluationPlan: suggestEvaluationMetrics(kb, spec)
  };
}

function normalizeInput(input: RecommendationInput): NormalizedRecommendationInput {
  return {
    documentCount: input.documentCount ?? 0,
    fileTypes: normalizeList(input.fileTypes),
    contentTraits: normalizeList(input.contentTraits),
    constraints: normalizeList(input.constraints),
    localOnly: input.localOnly ?? false,
    businessCritical: input.businessCritical ?? false,
    latencyBudgetMs: input.latencyBudgetMs ?? 0,
    costSensitivity: input.costSensitivity ?? "low",
    queryVolume: input.queryVolume ?? 0,
    multilingual: input.multilingual ?? false,
    modalities: normalizeList(input.modalities),
    updateFrequency: input.updateFrequency ?? "static"
  };
}

function buildAssumptions(input: NormalizedRecommendationInput): string[] {
  const assumptions: string[] = [];
  if (input.documentCount === 0) {
    assumptions.push("No document count was supplied, so scale-specific rules were only partially applied.");
  }
  if (input.fileTypes.length === 0) {
    assumptions.push("No file types were supplied, so document processing guidance is generic.");
  }
  if (input.costSensitivity === "low" && !input.constraints.includes("low_cost")) {
    assumptions.push("No explicit cost sensitivity was supplied, so cost only lightly affects ranking.");
  }
  return assumptions;
}

function buildRuleEffects(kb: KnowledgeBase, input: NormalizedRecommendationInput): Map<string, RuleEffect> {
  const effects = new Map<string, RuleEffect>();
  const getEffect = (id: string) => {
    const existing = effects.get(id);
    if (existing) return existing;
    const created: RuleEffect = {
      scoreDelta: 0,
      explanations: [],
      requiredExtras: [],
      warnings: [],
      avoidedBecause: []
    };
    effects.set(id, created);
    return created;
  };

  for (const rule of kb.decisionRules) {
    if (!matchesRule(rule, input)) continue;

    for (const id of rule.recommend) {
      const effect = getEffect(id);
      effect.scoreDelta += rule.score;
      effect.explanations.push(rule.explanation);
      effect.requiredExtras.push(...rule.requiredExtras);
      effect.warnings.push(...rule.warnings);
    }

    for (const id of rule.avoid) {
      const effect = getEffect(id);
      effect.scoreDelta -= Math.abs(rule.score);
      effect.avoidedBecause.push(rule.explanation);
    }
  }

  return effects;
}

function buildCandidate(
  pattern: RagPattern,
  spec: NormalizedRecommendationInput,
  effect: RuleEffect | undefined
): ArchitectureCandidate {
  const hard = hardFit(pattern, spec);
  const scaleFit = classifyScale(pattern, spec);
  const score = hard.fits ? softScore(pattern, spec) + (effect?.scoreDelta ?? 0) : 0;
  const cons = unique([
    ...pattern.weaknesses,
    ...pattern.failureModes,
    ...pattern.badFor,
    ...(effect?.avoidedBecause ?? [])
  ]);

  return {
    id: pattern.id,
    name: pattern.name,
    fitStatus: hard.fits ? "fits" : "excluded",
    fitSummary: hard.fits ? pattern.decisionGuidance : hard.reasons[0],
    excludedBecause: hard.reasons,
    score,
    latency: pattern.latency,
    scaleFit,
    costProfile: pattern.costProfile,
    pros: unique([...pattern.strengths, ...pattern.goodFor, ...(effect?.explanations ?? [])]).slice(0, 6),
    cons: cons.slice(0, 6),
    requiredExtras: unique([...pattern.requiredComponents, ...(effect?.requiredExtras ?? [])]),
    warnings: unique([...pattern.failureModes.slice(0, 1), ...(effect?.warnings ?? [])])
  };
}

function hardFit(pattern: RagPattern, spec: NormalizedRecommendationInput): { fits: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (spec.localOnly && pattern.localSupport === "no") {
    reasons.push(`${pattern.name} cannot run local-only, which this workload requires.`);
  }
  if (spec.documentCount > 0) {
    if (spec.documentCount < pattern.scaleRange.minDocuments) {
      reasons.push(`${pattern.name} targets larger corpora than ${spec.documentCount} documents.`);
    }
    if (pattern.scaleRange.maxDocuments !== null && spec.documentCount > pattern.scaleRange.maxDocuments) {
      reasons.push(`${pattern.name} does not scale to ${spec.documentCount} documents.`);
    }
  }
  return { fits: reasons.length === 0, reasons };
}

function classifyScale(
  pattern: RagPattern,
  spec: NormalizedRecommendationInput
): ArchitectureCandidate["scaleFit"] {
  if (spec.documentCount === 0) return "unknown";
  if (spec.documentCount < pattern.scaleRange.minDocuments) return "below_min";
  if (pattern.scaleRange.maxDocuments !== null && spec.documentCount > pattern.scaleRange.maxDocuments) return "above_max";
  return "within";
}

function softScore(pattern: RagPattern, spec: NormalizedRecommendationInput): number {
  let score = 50 + complexityPenalty[pattern.complexity];

  if (spec.businessCritical && pattern.businessSupport === "yes") score += 8;
  if (spec.localOnly && pattern.localSupport === "yes") score += 6;
  if (spec.documentCount > 0 && classifyScale(pattern, spec) === "within") score += 10;

  if (spec.latencyBudgetMs > 0 && spec.latencyBudgetMs < 500) {
    if (pattern.latency === "low") score += 6;
    if (pattern.latency === "medium") score -= 6;
    if (pattern.latency === "high") score -= 14;
  }

  score += patternCostPenalty(pattern, spec.costSensitivity);
  if (spec.constraints.includes("low_latency") && pattern.latency === "low") score += 6;
  if (spec.constraints.includes("low_latency") && pattern.latency === "high") score -= 12;
  if (spec.constraints.includes("security") && pattern.id === "permissioned-rag") score += 10;
  if (spec.constraints.includes("low_cost") && pattern.costProfile?.infra === "low") score += 4;
  if (hasAny(spec.contentTraits, pattern.goodFor)) score += 6;
  if (hasAny(spec.contentTraits, pattern.badFor)) score -= 8;
  if (spec.multilingual) score += 1;
  if (spec.updateFrequency === "realtime" && pattern.id === "freshness-aware-rag") score += 8;
  if (spec.queryVolume > 100000 && pattern.id === "cache-aware-rag") score += 4;

  return score;
}

function patternCostPenalty(pattern: RagPattern, sensitivity: Tier): number {
  if (sensitivity === "low") return 0;
  const weight = sensitivity === "high" ? 1 : 0.5;
  if (pattern.costProfile) {
    const tierCost = (tier: Tier) => (tier === "high" ? -6 : tier === "medium" ? -2 : 2);
    return Math.round(weight * (
      tierCost(pattern.costProfile.indexing) +
      tierCost(pattern.costProfile.query) +
      tierCost(pattern.costProfile.infra)
    ));
  }
  if (pattern.complexity === "very_high") return Math.round(weight * -12);
  if (pattern.complexity === "high") return Math.round(weight * -6);
  return 0;
}

function matchesRule(rule: DecisionRule, input: NormalizedRecommendationInput): boolean {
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

function suggestProcessors(kb: KnowledgeBase, input: NormalizedRecommendationInput): string[] {
  const fileTypes = new Set(input.fileTypes);
  return kb.documentProcessors
    .filter((processor) => fileTypes.has(processor.format.toLowerCase()))
    .map((processor) => processor.format);
}

function suggestScaleBand(kb: KnowledgeBase, input: NormalizedRecommendationInput): string | undefined {
  if (input.documentCount === 0) return undefined;
  return kb.scaleBands.find((band) => {
    const range = band.documentRange;
    return input.documentCount >= range.minDocuments && (range.maxDocuments === null || input.documentCount <= range.maxDocuments);
  })?.id;
}

function suggestEmbeddings(kb: KnowledgeBase, input: NormalizedRecommendationInput): string[] {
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

function suggestVectorDatabases(kb: KnowledgeBase, input: NormalizedRecommendationInput): string[] {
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

function suggestEvaluationMetrics(kb: KnowledgeBase, input: NormalizedRecommendationInput): string[] {
  const concerns: string[] = [];
  if (input.constraints.includes("low_latency") || input.latencyBudgetMs > 0) concerns.push("latency");
  if (input.constraints.includes("low_cost") || input.costSensitivity === "high") concerns.push("cost");
  if (input.contentTraits.includes("freshness") || input.contentTraits.includes("temporal")) concerns.push("freshness");
  if (input.contentTraits.includes("permissions") || input.constraints.includes("security")) concerns.push("permissions");
  return buildEvaluationPlan({ businessCritical: input.businessCritical, concerns }, kb).metrics.map((metric) => metric.id);
}
