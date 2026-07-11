import type {
  ArchitectureConfidence,
  FoundationCandidateEvaluation,
  PlannedComponent
} from "../../../schemas/architecture.js";
import type { KnowledgeBase } from "../../../schemas/knowledge.js";
import type { SpecificationAnalysis } from "../specification.js";
import type { ConstraintEvaluation } from "./constraints.js";

export const confidencePolicy = {
  weights: {
    specificationCompleteness: 0.35,
    evidenceConfidence: 0.25,
    capabilityCertainty: 0.2,
    candidateSeparation: 0.2
  },
  highThreshold: 80,
  mediumThreshold: 60
} as const;

export function calculateArchitectureConfidence(
  analysis: SpecificationAnalysis,
  selected: PlannedComponent[],
  candidates: FoundationCandidateEvaluation[],
  constraints: Map<string, ConstraintEvaluation>,
  kb: KnowledgeBase
): ArchitectureConfidence {
  const specificationCompleteness = completenessScore(analysis);
  const evidenceConfidence = evidenceScore(selected, kb);
  const topCandidate = candidates.find(({ eligible }) => eligible);
  const capabilityCertainty = topCandidate
    ? constraints.get(topCandidate.componentId)?.capabilityCertainty ?? 70
    : 0;
  const candidateSeparation = separationScore(candidates);
  const factors = {
    specificationCompleteness,
    evidenceConfidence,
    capabilityCertainty,
    candidateSeparation
  };
  const score = round(
    factors.specificationCompleteness * confidencePolicy.weights.specificationCompleteness +
    factors.evidenceConfidence * confidencePolicy.weights.evidenceConfidence +
    factors.capabilityCertainty * confidencePolicy.weights.capabilityCertainty +
    factors.candidateSeparation * confidencePolicy.weights.candidateSeparation
  );

  return {
    score,
    level: score >= confidencePolicy.highThreshold ? "high" : score >= confidencePolicy.mediumThreshold ? "medium" : "low",
    factors,
    informationGains: analysis.clarificationQuestions
      .filter(({ blocking }) => !blocking)
      .slice(0, 3)
      .map(({ question, impact }) => ({
        question,
        expectedImpact: `Resolving this ${impact}-impact unknown would improve fit certainty and may change component ranking.`
      }))
  };
}

function completenessScore(analysis: SpecificationAnalysis): number {
  const penalties = { critical: 25, high: 8, medium: 4, low: 2 } as const;
  const penalty = analysis.clarificationQuestions.reduce((sum, question) => sum + penalties[question.impact], 0);
  return Math.max(0, 100 - penalty);
}

function evidenceScore(selected: PlannedComponent[], kb: KnowledgeBase): number {
  const patternIds = [...new Set(selected.flatMap(({ sourcePatternIds }) => sourcePatternIds))];
  if (patternIds.length === 0) return 70;
  const scores = patternIds.map((id) => {
    const confidence = kb.ragPatterns.find((pattern) => pattern.id === id)?.confidence;
    return confidence === "high" ? 90 : confidence === "medium" ? 65 : 40;
  });
  return round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

function separationScore(candidates: FoundationCandidateEvaluation[]): number {
  const eligible = candidates.filter(({ eligible, totalScore }) => eligible && totalScore !== undefined);
  if (eligible.length < 2) return 90;
  const separation = (eligible[0].totalScore ?? 0) - (eligible[1].totalScore ?? 0);
  if (separation >= 20) return 100;
  if (separation >= 10) return 80;
  if (separation >= 5) return 60;
  return 40;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
