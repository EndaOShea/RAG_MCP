import type {
  ArchitectureComponent,
  CompositionalArchitecturePlan,
  FoundationCandidateEvaluation,
  PlannedComponent,
  TraceableRecommendation
} from "../../../schemas/architecture.js";
import type { KnowledgeBase } from "../../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecification, WorkloadSpecificationInput } from "../../../schemas/workload.js";
import { analyzeWorkloadSpecification, type SpecificationAnalysis } from "../specification.js";
import { calculateArchitectureConfidence } from "./confidence.js";
import { evaluateFoundationConstraints, validateArchitectureComposition, type ConstraintEvaluation } from "./constraints.js";
import { selectMandatoryControls } from "./controls.js";
import { scoreFoundationCandidates } from "./scoring.js";

export function composeArchitecture(
  input: WorkloadSpecificationInput,
  kb: KnowledgeBase
): CompositionalArchitecturePlan {
  const analysis = analyzeWorkloadSpecification(input, kb);
  return composeArchitectureFromAnalysis(analysis, kb);
}

export function composeArchitectureFromAnalysis(
  analysis: SpecificationAnalysis,
  kb: KnowledgeBase
): CompositionalArchitecturePlan {
  const context = prepareArchitectureComposition(analysis, kb);
  const foundationId = context.candidateEvaluations.find(({ eligible }) => eligible)?.componentId;
  if (!foundationId) {
    throw new Error(`No retrieval foundation satisfies hard constraints: ${context.candidateEvaluations.flatMap(({ exclusionReasons }) => exclusionReasons).join("; ")}`);
  }
  return composeArchitectureCandidate(context, kb, foundationId);
}

export interface ArchitectureCompositionContext {
  analysis: SpecificationAnalysis;
  specification: WorkloadSpecification;
  mandatory: PlannedComponent[];
  constraintEvaluations: Map<string, ConstraintEvaluation>;
  candidateEvaluations: FoundationCandidateEvaluation[];
}

export function prepareArchitectureComposition(
  analysis: SpecificationAnalysis,
  kb: KnowledgeBase
): ArchitectureCompositionContext {
  if (analysis.contradictions.length > 0) {
    throw new Error(`Cannot compose contradictory workload: ${analysis.contradictions.map(({ code }) => code).join(", ")}`);
  }
  if (!analysis.canSelectArchitecture) {
    const blocking = analysis.clarificationQuestions.filter(({ blocking }) => blocking).map(({ id }) => id);
    throw new Error(`Cannot compose incomplete workload: ${blocking.join(", ")}`);
  }

  const specification = analysis.normalized;
  const mandatory = selectMandatoryControls(specification, kb.architectureComponents);
  const foundations = kb.architectureComponents.filter(({ layer }) => layer === "retrieval-foundation");
  const constraintEvaluations = new Map(
    foundations.map((component) => [
      component.id,
      evaluateFoundationConstraints(component, specification, mandatory, kb)
    ])
  );
  const candidateEvaluations = scoreFoundationCandidates(
    kb.architectureComponents,
    specification,
    constraintEvaluations,
    kb
  );
  return { analysis, specification, mandatory, constraintEvaluations, candidateEvaluations };
}

export function composeArchitectureCandidate(
  context: ArchitectureCompositionContext,
  kb: KnowledgeBase,
  foundationId: string,
  additionalComponentIds: string[] = []
): CompositionalArchitecturePlan {
  const { analysis, specification, mandatory, constraintEvaluations, candidateEvaluations } = context;
  const evaluation = candidateEvaluations.find(({ componentId }) => componentId === foundationId);
  if (!evaluation?.eligible) {
    throw new Error(`Cannot compose ineligible retrieval foundation ${foundationId}: ${evaluation?.exclusionReasons.join("; ") ?? "missing constraint evaluation"}`);
  }
  const selected = new Map<string, PlannedComponent>(mandatory.map((component) => [component.id, component]));
  const rejected: PlannedComponent[] = [];
  addRecommended(selected, rejected, kb.architectureComponents, foundationId, foundationReason(foundationId));

  for (const selection of selectContextComponents(specification)) {
    addRecommended(selected, rejected, kb.architectureComponents, selection.id, selection.reason);
  }
  for (const selection of selectEnhancements(specification, foundationId)) {
    addRecommended(selected, rejected, kb.architectureComponents, selection.id, selection.reason);
  }

  addRecommended(selected, rejected, kb.architectureComponents, "citation-policy", "Answers should preserve stable claim-to-source citations.");
  if (needsAbstention(specification)) {
    addRecommended(selected, rejected, kb.architectureComponents, "abstention-policy", "Quality requirements need explicit empty, conflicting, and low-confidence behavior.");
  }
  addRecommended(selected, rejected, kb.architectureComponents, "operations-baseline", "Every selected design needs ingestion, evaluation, recovery, and migration operations.");

  for (const id of additionalComponentIds) {
    addRecommended(selected, rejected, kb.architectureComponents, id, `Added as a bounded enhanced-option candidate requiring explicit evaluation.`);
  }

  addDependencies(selected, rejected, kb.architectureComponents);
  rejectOtherFoundations(rejected, kb.architectureComponents, foundationId, candidateEvaluations);

  const optional = selectOptionalComponents(selected, kb.architectureComponents);
  const selectedComponents = [...selected.values()];
  const compositionErrors = validateArchitectureComposition(selectedComponents, mandatory, kb.architectureComponents);
  if (compositionErrors.length > 0) {
    throw new Error(`Invalid architecture composition for ${foundationId}: ${compositionErrors.join("; ")}`);
  }
  const selectedIds = new Set(selectedComponents.map(({ id }) => id));
  const sourceComponents = kb.architectureComponents.filter(({ id }) => selectedIds.has(id));
  const confidence = calculateArchitectureConfidence(
    analysis,
    selectedComponents,
    candidateEvaluations,
    constraintEvaluations,
    kb
  );

  return {
    mandatory: selectedComponents.filter(({ status }) => status === "mandatory"),
    recommended: selectedComponents.filter(({ status }) => status === "recommended"),
    optional,
    rejected: uniqueComponents(rejected),
    selectedComponentIds: selectedComponents.map(({ id }) => id),
    chunkingPlan: orderChunkingPlan(
      traceRecommendations(sourceComponents, "chunking"),
      knownValue<string[]>(specification.corpus?.contentTraits) ?? []
    ),
    retrievalPlan: traceRecommendations(sourceComponents, "retrieval"),
    candidateEvaluations,
    confidence
  };
}

function foundationReason(id: string): string {
  const reasons: Record<string, string> = {
    "federated-rag": "Federated sources require routing and result fusion across independently governed retrievers.",
    "multimodal-rag": "Required non-text modalities need cross-modal extraction, indexing, and retrieval.",
    "sql-structured-rag": "Structured lookup or aggregation requires a governed structured retrieval path.",
    "graph-rag": "Relationship-heavy questions require graph-backed retrieval.",
    "hybrid-rag": "Hybrid dense and lexical retrieval is the general foundation for mixed business documents."
  };
  return reasons[id] ?? `${id} is the selected eligible retrieval foundation under the explicit scoring policy.`;
}

function selectContextComponents(specification: WorkloadSpecification): Array<{ id: string; reason: string }> {
  const formats = knownValue<string[]>(specification.corpus?.formats) ?? [];
  const traits = knownValue<string[]>(specification.corpus?.contentTraits) ?? [];
  const maximumTokens = knownValue<number>(specification.corpus?.maximumDocumentTokens);
  const maximumPages = knownValue<number>(specification.corpus?.maximumPagesPerDocument);
  const p95Pages = knownValue<number>(specification.corpus?.p95PagesPerDocument);
  const businessCritical = knownValue<boolean>(specification.operational?.businessCritical);
  const selected: Array<{ id: string; reason: string }> = [];
  if (formats.includes("pdf") || formats.includes("scanned_pdf") || (p95Pages ?? maximumPages ?? 0) > 10 || businessCritical === true) {
    selected.push({ id: "parent-child-rag", reason: "Document structure and answer provenance benefit from retrieval-sized children with parent context." });
  }
  if (traits.includes("long-context") || (maximumTokens !== undefined && maximumTokens > 32000)) {
    selected.push({ id: "long-context-rag", reason: "Long documents require explicit context packing and position-aware evaluation." });
  }
  if (traits.includes("ambiguous-chunks") || traits.includes("citation-sensitive")) {
    selected.push({ id: "contextual-retrieval-rag", reason: "Chunks require stable document and section context before indexing." });
  }
  return selected;
}

function selectEnhancements(specification: WorkloadSpecification, foundationId: string): Array<{ id: string; reason: string }> {
  const traits = knownValue<string[]>(specification.corpus?.contentTraits) ?? [];
  const queryTypes = knownValue<string[]>(specification.corpus?.queryTypes) ?? [];
  const peakQps = knownValue<number>(specification.traffic?.peakQps);
  const selected: Array<{ id: string; reason: string }> = [];
  if (["hybrid-rag", "multimodal-rag", "federated-rag"].includes(foundationId)) {
    selected.push({ id: "reranking-enhancement", reason: "A bounded reranker improves precision over fused retrieval candidates." });
  }
  if (traits.includes("repeated_questions") || traits.includes("high-throughput") || (peakQps !== undefined && peakQps >= 50)) {
    selected.push({ id: "cache-aware-rag", reason: "Repeated or high-throughput queries justify tenant- and freshness-aware caching." });
  }
  if (traits.includes("routing") || traits.includes("federated")) selected.push({ id: "router-rag", reason: "Distinct retrieval paths require observable routing and fallback behavior." });
  if (traits.includes("abstention")) selected.push({ id: "corrective-rag", reason: "Abstention-sensitive workflows need retrieval grading and bounded recovery." });
  if (traits.includes("dynamic")) selected.push({ id: "adaptive-rag", reason: "Dynamic queries benefit from policy-based retrieval depth." });
  if (traits.includes("conversational") || queryTypes.includes("conversational")) selected.push({ id: "conversational-rag", reason: "Follow-up queries require session-scoped history-aware rewriting." });
  if (traits.includes("multi-hop") || queryTypes.includes("multi-hop")) selected.push({ id: "multi-hop-rag", reason: "Multi-hop questions require traceable intermediate evidence." });
  if (traits.includes("query-ambiguity")) selected.push({ id: "rag-fusion", reason: "Ambiguous wording benefits from bounded query variants and rank fusion." });
  return selected;
}

function needsAbstention(specification: WorkloadSpecification): boolean {
  const traits = knownValue<string[]>(specification.corpus?.contentTraits) ?? [];
  return traits.includes("abstention") || knownValue<number>(specification.quality?.abstentionAccuracy) !== undefined;
}

function addRecommended(
  selected: Map<string, PlannedComponent>,
  rejected: PlannedComponent[],
  components: ArchitectureComponent[],
  id: string,
  reason: string
): void {
  if (selected.has(id)) return;
  const component = requireComponent(components, id);
  const selectedCatalog = [...selected.keys()].map((selectedId) => requireComponent(components, selectedId));
  const conflict = selectedCatalog.find((candidate) =>
    component.relationships.conflictsWith.includes(candidate.id) || candidate.relationships.conflictsWith.includes(component.id)
  );
  const duplicate = selectedCatalog.find((candidate) =>
    component.responsibilities.some((responsibility) => candidate.responsibilities.includes(responsibility))
  );
  if (conflict || duplicate) {
    rejected.push(toPlanned(component, "rejected", [
      conflict ? `Conflicts with selected component ${conflict.id}.` : `Duplicates responsibility owned by ${duplicate?.id}.`
    ]));
    return;
  }
  selected.set(id, toPlanned(component, "recommended", [reason]));
}

function addDependencies(
  selected: Map<string, PlannedComponent>,
  rejected: PlannedComponent[],
  components: ArchitectureComponent[]
): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...selected.keys()]) {
      const component = requireComponent(components, id);
      for (const dependency of component.relationships.requires) {
        if (selected.has(dependency)) continue;
        const sizeBefore = selected.size;
        addRecommended(selected, rejected, components, dependency, `Required by selected component ${id}.`);
        if (selected.size > sizeBefore) changed = true;
      }
    }
  }
}

function rejectOtherFoundations(
  rejected: PlannedComponent[],
  components: ArchitectureComponent[],
  foundationId: string,
  evaluations: FoundationCandidateEvaluation[]
): void {
  for (const component of components.filter(({ layer, id }) => layer === "retrieval-foundation" && id !== foundationId)) {
    const evaluation = evaluations.find(({ componentId }) => componentId === component.id);
    const reasons = evaluation?.eligible
      ? [`${foundationId} scored higher under the explicit foundation scoring policy.`]
      : evaluation?.exclusionReasons ?? [`${foundationId} owns the retrieval-foundation responsibility for this design.`];
    rejected.push(toPlanned(component, "rejected", reasons));
  }
}

function selectOptionalComponents(
  selected: Map<string, PlannedComponent>,
  components: ArchitectureComponent[]
): PlannedComponent[] {
  const candidates = [
    { id: "cache-aware-rag", reason: "Optional after measuring repeat-query rate and invalidation correctness." },
    { id: "contextual-retrieval-rag", reason: "Optional if evaluation shows chunks lose essential document context." },
    { id: "rag-fusion", reason: "Optional if bounded query variants improve recall on ambiguous questions." }
  ];
  return candidates
    .filter(({ id }) => !selected.has(id))
    .map(({ id, reason }) => toPlanned(requireComponent(components, id), "optional", [reason]));
}

// Structure-native strategies must lead the plan for structural-unit corpora so the
// architecture-level plan, the chunking selector, and the derived chunking experiment
// all name the same primary strategy.
const structureNativeChunking = ["parent-child", "document-aware"];

function orderChunkingPlan(
  plan: TraceableRecommendation[],
  contentTraits: string[]
): TraceableRecommendation[] {
  if (!contentTraits.includes("structural-units")) return plan;
  const rank = (id: string): number => {
    const index = structureNativeChunking.indexOf(id);
    return index === -1 ? structureNativeChunking.length : index;
  };
  return [...plan].sort((left, right) => rank(left.id) - rank(right.id));
}

function traceRecommendations(
  components: ArchitectureComponent[],
  field: "chunking" | "retrieval"
): TraceableRecommendation[] {
  const sources = new Map<string, string[]>();
  for (const component of components) {
    for (const id of component[field]) {
      sources.set(id, [...new Set([...(sources.get(id) ?? []), component.id])]);
    }
  }
  return [...sources.entries()].map(([id, sourceComponentIds]) => ({ id, sourceComponentIds }));
}

function toPlanned(
  component: ArchitectureComponent,
  status: PlannedComponent["status"],
  reasons: string[]
): PlannedComponent {
  return {
    id: component.id,
    name: component.name,
    layer: component.layer,
    classification: component.classification,
    status,
    reasons,
    triggeringRequirements: [],
    implementationConsequences: component.implementationConsequences,
    sourcePatternIds: component.sourcePatternIds
  };
}

function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

function requireComponent(components: ArchitectureComponent[], id: string): ArchitectureComponent {
  const component = components.find((candidate) => candidate.id === id);
  if (!component) throw new Error(`Missing architecture component: ${id}`);
  return component;
}

function uniqueComponents(components: PlannedComponent[]): PlannedComponent[] {
  return [...new Map(components.map((component) => [component.id, component])).values()];
}
