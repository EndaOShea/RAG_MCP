import type { CompositionalArchitecturePlan, FoundationCandidateEvaluation } from "../../../schemas/architecture.js";
import type { KnowledgeBase, RagPattern } from "../../../schemas/knowledge.js";
import type { WorkloadSpecificationInput } from "../../../schemas/workload.js";
import { analyzeWorkloadSpecification, type SpecificationAnalysis } from "../specification.js";
import {
  composeArchitectureCandidate,
  prepareArchitectureComposition
} from "./compose.js";

export type ArchitectureOptionRole = "simpler-baseline" | "recommended" | "runner-up" | "enhanced";

export interface ArchitectureOption {
  id: string;
  role: ArchitectureOptionRole;
  foundationId: string;
  architecture: CompositionalArchitecturePlan;
  foundationEvaluation: FoundationCandidateEvaluation;
  addedComponentIds: string[];
}

export interface ArchitectureOptionsResult {
  options: ArchitectureOption[];
  excludedFoundationEvaluations: FoundationCandidateEvaluation[];
}

export interface ArchitectureOptionsConfig {
  maxOptions?: number;
}

const roleOrder: ArchitectureOptionRole[] = ["simpler-baseline", "recommended", "runner-up", "enhanced"];

export function composeArchitectureOptions(
  input: WorkloadSpecificationInput,
  kb: KnowledgeBase,
  config: ArchitectureOptionsConfig = {}
): ArchitectureOptionsResult {
  return composeArchitectureOptionsFromAnalysis(analyzeWorkloadSpecification(input, kb), kb, config);
}

export function composeArchitectureOptionsFromAnalysis(
  analysis: SpecificationAnalysis,
  kb: KnowledgeBase,
  config: ArchitectureOptionsConfig = {}
): ArchitectureOptionsResult {
  const maximum = Math.max(1, Math.min(4, config.maxOptions ?? 4));
  const context = prepareArchitectureComposition(analysis, kb);
  const eligible = context.candidateEvaluations.filter(({ eligible }) => eligible);
  const primaryEvaluation = eligible[0];
  if (!primaryEvaluation) throw new Error("No retrieval foundation satisfies hard constraints.");

  const composed = new Map<string, CompositionalArchitecturePlan>();
  for (const evaluation of eligible) {
    try {
      composed.set(evaluation.componentId, composeArchitectureCandidate(context, kb, evaluation.componentId));
    } catch {
      // A foundation can pass its isolated hard-fit check but still fail complete option composition.
    }
  }
  const primary = composed.get(primaryEvaluation.componentId);
  if (!primary) throw new Error(`The recommended foundation ${primaryEvaluation.componentId} did not produce a valid complete option.`);

  const candidates = eligible
    .filter(({ componentId }) => componentId !== primaryEvaluation.componentId && composed.has(componentId));
  const simplerEvaluation = candidates
    .filter((evaluation) => isSimpler(composed.get(evaluation.componentId)!, primary, evaluation.componentId, primaryEvaluation.componentId, kb))
    .sort((left, right) => compareSimplicity(
      composed.get(left.componentId)!, composed.get(right.componentId)!, left.componentId, right.componentId, kb
    ))[0];
  const runnerUpEvaluation = candidates.find(({ componentId }) => componentId !== simplerEvaluation?.componentId);

  const proposed: ArchitectureOption[] = [];
  if (simplerEvaluation) proposed.push(option("simpler-baseline", simplerEvaluation, composed.get(simplerEvaluation.componentId)!));
  proposed.push(option("recommended", primaryEvaluation, primary));
  if (runnerUpEvaluation) proposed.push(option("runner-up", runnerUpEvaluation, composed.get(runnerUpEvaluation.componentId)!));

  const enhanced = buildEnhanced(primaryEvaluation, primary, context, kb);
  if (enhanced) proposed.push(enhanced);

  const deduplicated = [...new Map(proposed.map((candidate) => [materialKey(candidate.architecture), candidate])).values()];
  const recommended = deduplicated.find(({ role }) => role === "recommended")!;
  const selected = [recommended];
  if (maximum > 1) for (const role of ["simpler-baseline", "runner-up", "enhanced"] as const) {
    const candidate = deduplicated.find((option) => option.role === role);
    if (candidate && selected.length < maximum) selected.push(candidate);
  }

  return {
    options: selected.sort((left, right) => roleOrder.indexOf(left.role) - roleOrder.indexOf(right.role) || left.id.localeCompare(right.id)),
    excludedFoundationEvaluations: context.candidateEvaluations.filter(({ eligible }) => !eligible)
  };

  function option(
    role: ArchitectureOptionRole,
    evaluation: FoundationCandidateEvaluation,
    architecture: CompositionalArchitecturePlan,
    addedComponentIds: string[] = []
  ): ArchitectureOption {
    return {
      id: `alternative:${role}`,
      role,
      foundationId: evaluation.componentId,
      architecture,
      foundationEvaluation: evaluation,
      addedComponentIds
    };
  }

  function buildEnhanced(
    evaluation: FoundationCandidateEvaluation,
    architecture: CompositionalArchitecturePlan,
    planningContext: ReturnType<typeof prepareArchitectureComposition>,
    knowledgeBase: KnowledgeBase
  ): ArchitectureOption | undefined {
    for (const optional of architecture.optional) {
      try {
        const candidate = composeArchitectureCandidate(planningContext, knowledgeBase, evaluation.componentId, [optional.id]);
        if (materialKey(candidate) !== materialKey(architecture)) return option("enhanced", evaluation, candidate, [optional.id]);
      } catch {
        // Try the next optional component; incompatible educational examples are not deployable options.
      }
    }
    return undefined;
  }
}

function materialKey(architecture: CompositionalArchitecturePlan): string {
  return [...architecture.selectedComponentIds].sort().join("|");
}

function isSimpler(
  candidate: CompositionalArchitecturePlan,
  primary: CompositionalArchitecturePlan,
  candidateFoundationId: string,
  primaryFoundationId: string,
  kb: KnowledgeBase
): boolean {
  return complexity(candidate, candidateFoundationId, kb) < complexity(primary, primaryFoundationId, kb);
}

function compareSimplicity(
  left: CompositionalArchitecturePlan,
  right: CompositionalArchitecturePlan,
  leftFoundationId: string,
  rightFoundationId: string,
  kb: KnowledgeBase
): number {
  return complexity(left, leftFoundationId, kb) - complexity(right, rightFoundationId, kb) ||
    left.selectedComponentIds.length - right.selectedComponentIds.length ||
    leftFoundationId.localeCompare(rightFoundationId);
}

function complexity(architecture: CompositionalArchitecturePlan, foundationId: string, kb: KnowledgeBase): number {
  const pattern = sourcePattern(foundationId, kb);
  const tier = pattern ? { low: 1, medium: 2, high: 3, very_high: 4 }[pattern.complexity] : 3;
  return tier * 100 + architecture.selectedComponentIds.length;
}

function sourcePattern(foundationId: string, kb: KnowledgeBase): RagPattern | undefined {
  const component = kb.architectureComponents.find(({ id }) => id === foundationId);
  return kb.ragPatterns.find(({ id }) => id === component?.sourcePatternIds[0]);
}
