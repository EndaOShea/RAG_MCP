import type {
  ArchitectureComponent,
  FoundationCandidateEvaluation,
  ScoreDimension
} from "../../../schemas/architecture.js";
import type { KnowledgeBase, RagPattern } from "../../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecification } from "../../../schemas/workload.js";
import type { ConstraintEvaluation } from "./constraints.js";
import { estimateCorpusTokens, fullContextPolicy } from "./foundations.js";

type DimensionName = keyof NonNullable<FoundationCandidateEvaluation["dimensions"]>;

export const scoringPolicy = {
  weights: {
    qualityFit: 0.3,
    latency: 0.15,
    cost: 0.15,
    operationalBurden: 0.15,
    migrationEffort: 0.1,
    teamFamiliarity: 0.05,
    evidenceConfidence: 0.1
  } satisfies Record<DimensionName, number>,
  tieBreakerPriority: [
    "hybrid-rag",
    "naive-rag",
    "multimodal-rag",
    "sql-structured-rag",
    "graph-rag",
    "colbert-rag",
    "federated-rag",
    "visual-document-rag",
    "full-context-rag",
    "agentic-search-rag"
  ]
} as const;

export function scoreFoundationCandidates(
  components: ArchitectureComponent[],
  specification: WorkloadSpecification,
  constraints: Map<string, ConstraintEvaluation>,
  kb: KnowledgeBase
): FoundationCandidateEvaluation[] {
  const evaluations = components
    .filter(({ layer }) => layer === "retrieval-foundation")
    .map((component): FoundationCandidateEvaluation => {
      const constraint = constraints.get(component.id) ?? {
        eligible: true,
        exclusionReasons: [],
        capabilityCertainty: 100
      };
      const tieBreakerRank = policyRank(component.id);
      if (!constraint.eligible) {
        return {
          componentId: component.id,
          eligible: false,
          exclusionReasons: constraint.exclusionReasons,
          tieBreakerRank
        };
      }

      const pattern = sourcePattern(component, kb);
      const raw = {
        qualityFit: qualityFit(component, specification),
        latency: latencyFit(pattern, specification),
        cost: costFit(pattern, specification),
        operationalBurden: operationalFit(pattern),
        migrationEffort: migrationFit(component, specification),
        teamFamiliarity: teamFit(component, specification),
        evidenceConfidence: evidenceFit(pattern)
      };
      const dimensions = Object.fromEntries(
        (Object.entries(raw) as Array<[DimensionName, { score: number; explanation: string }]>).map(
          ([name, value]) => [name, dimension(value.score, scoringPolicy.weights[name], value.explanation)]
        )
      ) as NonNullable<FoundationCandidateEvaluation["dimensions"]>;
      const totalScore = round(Object.values(dimensions).reduce((sum, value) => sum + value.weightedScore, 0));
      return {
        componentId: component.id,
        eligible: true,
        exclusionReasons: [],
        dimensions,
        totalScore,
        tieBreakerRank
      };
    });

  return evaluations.sort(compareFoundationCandidates);
}

export function compareFoundationCandidates(
  left: FoundationCandidateEvaluation,
  right: FoundationCandidateEvaluation
): number {
  if (left.eligible !== right.eligible) return left.eligible ? -1 : 1;
  const scoreDifference = (right.totalScore ?? 0) - (left.totalScore ?? 0);
  if (scoreDifference !== 0) return scoreDifference;
  return left.tieBreakerRank - right.tieBreakerRank;
}

function qualityFit(
  component: ArchitectureComponent,
  specification: WorkloadSpecification
): { score: number; explanation: string } {
  const traits = knownValue<string[]>(specification.corpus?.contentTraits) ?? [];
  const modalities = knownValue<string[]>(specification.corpus?.modalities) ?? [];
  const formats = knownValue<string[]>(specification.corpus?.formats) ?? [];
  const queryTypes = knownValue<string[]>(specification.corpus?.queryTypes) ?? [];
  let score = 55;
  const reasons: string[] = [];

  if (component.id === "hybrid-rag") {
    score += formats.some((format) => ["pdf", "scanned_pdf", "html_markdown", "logs"].includes(format)) ? 45 : 40;
    if (traits.includes("exact_terms")) score += 15;
    reasons.push("Hybrid retrieval is a strong general fit for mixed text and exact terms.");
  } else if (component.id === "multimodal-rag") {
    const matched = traits.includes("multimodal-content") || modalities.some((value) => ["image", "audio", "video", "multimodal"].includes(value));
    score += matched ? 40 : -20;
    reasons.push(matched ? "Required modalities match the multimodal foundation." : "No non-text modality requirement was supplied.");
  } else if (component.id === "sql-structured-rag") {
    const matched = traits.includes("sql-structured") || queryTypes.some((value) => ["structured-lookup", "aggregation"].includes(value));
    score += matched ? 40 : -20;
    reasons.push(matched ? "Structured queries match the governed SQL foundation." : "No structured query requirement was supplied.");
  } else if (component.id === "graph-rag") {
    const matched = traits.includes("relationships") || traits.includes("multi-hop");
    score += matched ? 40 : -15;
    reasons.push(matched ? "Relationship-heavy questions match graph retrieval." : "No relationship-heavy requirement was supplied.");
  } else if (component.id === "federated-rag") {
    const matched = traits.includes("federated");
    score += matched ? 40 : -25;
    reasons.push(matched ? "Federated sources require per-source retrieval and fusion." : "No federated-source requirement was supplied.");
  } else if (component.id === "visual-document-rag") {
    const pageLike = traits.includes("scanned") || formats.some((format) => ["scanned_pdf", "slide_deck"].includes(format));
    const visualAnswers = queryTypes.includes("visual-question-answering") ||
      traits.includes("multimodal-content") || traits.includes("tables") ||
      modalities.some((value) => ["image", "multimodal"].includes(value));
    score += pageLike && visualAnswers ? 45 : pageLike ? 25 : -20;
    reasons.push(pageLike && visualAnswers
      ? "Scanned or slide pages whose layout, tables, or figures carry the answer match page-image retrieval."
      : pageLike
        ? "Scanned or slide pages suit page-image retrieval, but no requirement says the visual content carries the answer."
        : "No scanned or slide-style page corpus was supplied.");
  } else if (component.id === "full-context-rag") {
    const corpusTokens = estimateCorpusTokens(specification);
    const changing = traits.includes("freshness") ||
      (knownValue<number>(specification.ingestion?.updatesPerHour) ?? 0) > 0 ||
      (knownValue<number>(specification.ingestion?.createsPerHour) ?? 0) > 0 ||
      knownValue<number>(specification.ingestion?.freshnessSlaMs) !== undefined;
    if (corpusTokens === undefined) {
      reasons.push("Corpus token volume was not supplied, so whether the corpus fits one prompt is unproven.");
    } else if (corpusTokens.tokens > fullContextPolicy.comfortableCorpusTokens) {
      score -= 10;
      reasons.push(`The corpus is about ${corpusTokens.tokens} tokens (${corpusTokens.basis}), above the ${fullContextPolicy.comfortableCorpusTokens}-token size that fits one prompt comfortably.`);
    } else if (changing) {
      score += 10;
      reasons.push(`The corpus is about ${corpusTokens.tokens} tokens (${corpusTokens.basis}) and fits one prompt, but it changes, and every change rebuilds the cached prompt.`);
    } else {
      score += 45;
      reasons.push(`The corpus is about ${corpusTokens.tokens} tokens (${corpusTokens.basis}), fits one cached prompt, and is stable, so no retrieval step can miss evidence.`);
    }
  } else if (component.id === "agentic-search-rag") {
    const code = traits.includes("code") || formats.includes("code") || modalities.includes("code") || queryTypes.includes("code-search");
    const lexical = traits.includes("exact_terms") || traits.includes("logs") || formats.includes("logs") || queryTypes.includes("exact-lookup");
    score += code ? 45 : lexical ? 15 : -20;
    reasons.push(code
      ? "Code search matches an agent that searches and reads the source files directly."
      : lexical
        ? "Exact-term lookup suits direct file search, but no code corpus was supplied."
        : "No code or exact-term search requirement was supplied.");
  } else if (component.id === "naive-rag") {
    score += 5;
    reasons.push("Dense retrieval is simple but provides limited exact-term and routing coverage.");
  } else {
    reasons.push("Specialized retrieval has no direct high-impact workload match.");
  }
  return { score: clamp(score), explanation: reasons.join(" ") };
}

function latencyFit(pattern: RagPattern | undefined, specification: WorkloadSpecification) {
  const base = pattern?.latency === "low" ? 90 : pattern?.latency === "medium" ? 65 : 35;
  const p95 = knownValue<number>(specification.latency?.p95Ms);
  const adjusted = p95 !== undefined && p95 <= 1000 && pattern?.latency === "medium" ? base - 10 : base;
  return { score: clamp(adjusted), explanation: `Declared latency tier is ${pattern?.latency ?? "unknown"}${p95 !== undefined ? ` against a ${p95} ms p95 target` : ""}.` };
}

function costFit(pattern: RagPattern | undefined, specification: WorkloadSpecification) {
  const sensitivity = knownValue<string>(specification.operational?.costSensitivity);
  const tiers = pattern?.costProfile
    ? [pattern.costProfile.indexing, pattern.costProfile.query, pattern.costProfile.infra]
    : [];
  const tierScore = (tier: string) => tier === "low" ? 90 : tier === "medium" ? 60 : 30;
  const average = tiers.length ? tiers.reduce((sum, tier) => sum + tierScore(tier), 0) / tiers.length : 50;
  const adjusted = sensitivity === "high" ? average : sensitivity === "medium" ? (average + 50) / 2 : (average + 65) / 2;
  return { score: clamp(adjusted), explanation: `Qualitative indexing, query, and infrastructure costs were evaluated with ${sensitivity ?? "unspecified"} cost sensitivity.` };
}

function operationalFit(pattern: RagPattern | undefined) {
  const scores = { low: 90, medium: 70, high: 45, very_high: 25 } as const;
  return { score: pattern ? scores[pattern.complexity] : 50, explanation: `Operational complexity is ${pattern?.complexity ?? "unknown"}.` };
}

function migrationFit(component: ArchitectureComponent, specification: WorkloadSpecification) {
  const infrastructure = (knownValue<string[]>(specification.operational?.existingInfrastructure) ?? []).join(" ").toLowerCase();
  const tokens = `${component.id} ${component.retrieval.join(" ")}`.toLowerCase().split(/[-\s]+/).filter((token) => token.length > 3);
  const matches = tokens.filter((token) => infrastructure.includes(token)).length;
  return { score: matches > 0 ? 80 : infrastructure ? 50 : 60, explanation: matches > 0 ? "Existing infrastructure overlaps with required retrieval components." : "No strong infrastructure overlap was established." };
}

function teamFit(component: ArchitectureComponent, specification: WorkloadSpecification) {
  const capabilities = (knownValue<string[]>(specification.operational?.teamCapabilities) ?? []).join(" ").toLowerCase();
  const specialized = component.id.replace(/-rag$/, "").replaceAll("-", " ");
  const matched = capabilities.includes(specialized);
  return { score: matched ? 85 : capabilities ? 50 : 60, explanation: matched ? "Team capabilities explicitly match this foundation." : "Team familiarity is not established for this foundation." };
}

function evidenceFit(pattern: RagPattern | undefined) {
  const score = pattern?.confidence === "high" ? 90 : pattern?.confidence === "medium" ? 65 : 40;
  return { score, explanation: `Knowledge evidence confidence is ${pattern?.confidence ?? "unknown"}.` };
}

function dimension(score: number, weight: number, explanation: string): ScoreDimension {
  return { score: round(score), weight, weightedScore: round(score * weight), explanations: [explanation] };
}

function sourcePattern(component: ArchitectureComponent, kb: KnowledgeBase): RagPattern | undefined {
  return kb.ragPatterns.find(({ id }) => id === component.sourcePatternIds[0]);
}

function policyRank(id: string): number {
  const rank = scoringPolicy.tieBreakerPriority.findIndex((candidate) => candidate === id);
  return rank === -1 ? scoringPolicy.tieBreakerPriority.length : rank;
}

function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
