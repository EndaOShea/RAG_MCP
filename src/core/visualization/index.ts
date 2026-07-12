import type { BlueprintProvenance } from "../../../schemas/blueprint.js";
import type { KnowledgeBase } from "../../../schemas/knowledge.js";
import {
  RagVisualGuidanceSchema,
  type RagVisualGuidance,
  type VisualLegend,
  type VisualAlternative,
  type VisualValidationExperiment
} from "../../../schemas/visualization.js";
import type { WorkloadSpecificationInput } from "../../../schemas/workload.js";
import { designImplementationBlueprintFromAnalysis } from "../blueprint/index.js";
import { generateSemanticImplementationGraph } from "../blueprint/architecture.js";
import { buildRagEvaluationPlanFromAnalysis } from "../evaluation.js";
import { composeArchitectureOptionsFromAnalysis } from "../planner/options.js";
import { analyzeWorkloadSpecification } from "../specification.js";
import { buildDeploymentView } from "./deployment.js";
import { buildIngestionView } from "./ingestion.js";
import { buildLifecycleView } from "./lifecycle.js";
import { buildQueryView } from "./query.js";
import {
  buildVisualGraphElements,
  normalizeViews,
  type VisualizationContext,
  viewProvenance
} from "./shared.js";
import { buildSystemView } from "./system.js";
import { buildValidationView } from "./validation.js";
import { buildWalkthroughs } from "./walkthrough.js";
import {
  buildVisualComparisons,
  optionTradeOffs,
  visualExperiments,
  type VisualizedArchitectureOption
} from "./comparison.js";

export function designRagVisualGuidance(
  input: WorkloadSpecificationInput,
  knowledgeBase: KnowledgeBase
): RagVisualGuidance {
  const analysis = analyzeWorkloadSpecification(input, knowledgeBase);
  const optionResult = composeArchitectureOptionsFromAnalysis(analysis, knowledgeBase);
  const visualized = optionResult.options.map((option): VisualizedArchitectureOption => {
    const architecture = option.architecture;
    const blueprint = designImplementationBlueprintFromAnalysis(analysis, architecture, knowledgeBase);
    const semanticGraph = generateSemanticImplementationGraph(architecture, blueprint, knowledgeBase);
    const evaluation = buildRagEvaluationPlanFromAnalysis(analysis, architecture);
    const context: VisualizationContext = { analysis, architecture, blueprint, semanticGraph, evaluation, knowledgeBase };
    const elements = buildVisualGraphElements(context);
    const views = normalizeViews([
      buildSystemView(context, elements), buildIngestionView(context, elements), buildQueryView(context, elements),
      buildDeploymentView(context, elements), buildLifecycleView(context, elements), buildValidationView(context, elements)
    ]);
    return { option, context, graph: { ...elements, views } };
  });
  const recommended = visualized.find(({ option }) => option.role === "recommended");
  if (!recommended) throw new Error("Visual guidance requires a recommended architecture option.");
  const provenance = guidanceProvenance(recommended.context);
  const alternatives = visualized.map((item) => visualAlternative(item, recommended, provenance));
  const selected = recommended.option.architecture.selectedComponentIds;

  return RagVisualGuidanceSchema.parse({
    visualizationSchemaVersion: "0.1",
    id: "guidance:recommended-system",
    label: "Recommended RAG system",
    summary: `A deterministic six-view implementation model for ${selected.length} selected architecture components.`,
    claimStatus: {
      status: "architectural-guidance-unvalidated",
      metricBasis: "caller-supplied-targets-and-qualitative-estimates",
      measuredResultsPresent: false,
      confidenceScore: recommended.context.architecture.confidence.score,
      confidenceLevel: recommended.context.architecture.confidence.level,
      informationGainQuestions: recommended.context.architecture.confidence.informationGains,
      disclaimer: "This is unvalidated architectural guidance. Targets and qualitative estimates are not measured workload results; validate the design on representative data before production use."
    },
    recommendedAlternativeId: "alternative:recommended",
    legend: legend(),
    alternatives,
    walkthroughs: buildWalkthroughs(recommended.context, recommended.graph),
    comparisons: buildVisualComparisons(visualized),
    provenance
  });
}

function visualAlternative(
  item: VisualizedArchitectureOption,
  recommended: VisualizedArchitectureOption,
  fallbackProvenance: BlueprintProvenance[]
): VisualAlternative {
  const { option, context, graph } = item;
  const architecture = option.architecture;
  const provenance = guidanceProvenance(context);
  const experiments = visualExperiments(context.evaluation.experiments);
  const roleText = option.role.split("-").map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join(" ");
  const reasons: Record<typeof option.role, string> = {
    "simpler-baseline": "This lower-complexity complete composition remains eligible under the same hard constraints.",
    recommended: "This complete composition uses the highest-scoring eligible foundation under the existing planner policy.",
    "runner-up": "This is the next highest-scoring materially different complete composition not already used as the simpler baseline.",
    enhanced: `This composition adds ${option.addedComponentIds.join(", ")} to the recommended option and requires a removal-oriented experiment.`
  };
  return {
    id: option.id,
    role: option.role,
    label: roleText,
    summary: `${roleText} uses ${option.foundationId} with ${architecture.selectedComponentIds.length} selected components.`,
    reason: `${reasons[option.role]} Planner confidence is ${architecture.confidence.level}.`,
    configuration: {
      foundationId: option.foundationId,
      selectedComponentIds: architecture.selectedComponentIds.slice(0, 50),
      addedComponentIds: option.addedComponentIds,
      foundationScore: option.foundationEvaluation.totalScore ?? 0,
      confidenceScore: architecture.confidence.score,
      confidenceLevel: architecture.confidence.level
    },
    hardRequirements: {
      status: "satisfied",
      requirementIds: (architecture.mandatory.length > 0
        ? architecture.mandatory.map(({ id }) => `requirement:${id}`)
        : ["requirement:grounded-generation"]).slice(0, 100),
      explanation: "Contradictions and hard constraints were applied before full composition; mandatory controls, dependencies, conflicts, and duplicate responsibilities were revalidated afterward.",
      provenance
    },
    tradeOffs: optionTradeOffs(item, recommended),
    validationExperiments: experiments.length > 0 ? experiments : [fallbackExperiment(option.id, fallbackProvenance)],
    graph,
    provenance
  };
}

function guidanceProvenance(context: VisualizationContext): BlueprintProvenance[] {
  const selected = [...context.architecture.mandatory, ...context.architecture.recommended];
  const first = selected[0];
  if (first) return [{
    sourceType: "knowledge-entry",
    sourceId: first.sourcePatternIds[0] ?? first.id,
    rationale: "The visual guidance is generated from the shared selected architecture, blueprint, semantic graph, and evaluation plan."
  }];
  return viewProvenance("visual-guidance-v0.1", "The visual guidance is generated from shared decision-engine results.");
}

function fallbackExperiment(optionId: string, provenance: BlueprintProvenance[]): VisualValidationExperiment {
  return {
    id: `experiment:${optionId}:release-gates`,
    label: "Validate release gates",
    hypothesis: "The complete option satisfies every declared hard requirement and quality gate.",
    method: "Compare the option with its simpler baseline on identical representative slices, success metrics, and guardrails; roll back on any release-gate failure.",
    successCriterion: "Every release gate passes; remove optional complexity that does not produce the predeclared improvement.",
    provenance
  };
}

function legend(): VisualLegend {
  return {
    title: "Visual guidance legend",
    summary: "Text markers and structural cues communicate meaning without relying on color.",
    entries: [
      { id: "legend:required", category: "disposition", value: "required", label: "Required", description: "Mandatory for this deployable option.", textMarker: "[required]", visualCue: "text-badge" },
      { id: "legend:recommended", category: "disposition", value: "recommended-default", label: "Recommended default", description: "A starting default that must be validated against representative data.", textMarker: "[default]", visualCue: "text-badge" },
      { id: "legend:optional", category: "disposition", value: "optional", label: "Optional", description: "Non-mandatory complexity that should be retained only when its validation experiment passes.", textMarker: "[optional]", visualCue: "border-style" },
      { id: "legend:unresolved", category: "disposition", value: "unresolved", label: "Unresolved", description: "A decision that needs workload evidence or caller input.", textMarker: "[?]", visualCue: "border-style" },
      { id: "legend:feeds", category: "relationship", value: "feeds", label: "Feeds", description: "Output from the source becomes input to the target.", textMarker: "-->", visualCue: "line-style" },
      { id: "legend:enforces", category: "relationship", value: "enforces", label: "Enforces", description: "The source applies a policy or mandatory control to the target.", textMarker: "[gate]", visualCue: "line-style" },
      { id: "legend:fallback", category: "relationship", value: "fallback-to", label: "Fallback", description: "A declared condition transfers execution to a bounded outcome.", textMarker: "[fallback]", visualCue: "line-style" }
    ]
  };
}
