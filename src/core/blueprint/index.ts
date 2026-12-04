import type { ImplementationBlueprint, SemanticImplementationGraph } from "../../../schemas/blueprint.js";
import { ImplementationBlueprintSchema } from "../../../schemas/blueprint.js";
import type { KnowledgeBase } from "../../../schemas/knowledge.js";
import type { WorkloadSpecificationInput } from "../../../schemas/workload.js";
import type { CompositionalArchitecturePlan } from "../../../schemas/architecture.js";
import { composeArchitecture, composeArchitectureFromAnalysis } from "../planner/compose.js";
import { analyzeWorkloadSpecification, type SpecificationAnalysis } from "../specification.js";
import { generateGenerationBlueprint } from "./generation.js";
import { generateComponentArchitectureGraph, generateSemanticImplementationGraph } from "./architecture.js";
import { generateIngestionBlueprint } from "./ingestion.js";
import { generateOperationsBlueprint } from "./operations.js";
import { policyProvenance } from "./shared.js";
import { generateRetrievalBlueprint } from "./retrieval.js";

export function designImplementationBlueprint(input: WorkloadSpecificationInput, kb: KnowledgeBase): ImplementationBlueprint {
  const analysis = analyzeWorkloadSpecification(input, kb);
  const architecture = composeArchitectureFromAnalysis(analysis, kb);
  return designImplementationBlueprintFromAnalysis(analysis, architecture, kb);
}

export function designImplementationBlueprintFromAnalysis(
  analysis: SpecificationAnalysis,
  architecture: CompositionalArchitecturePlan,
  kb: KnowledgeBase
): ImplementationBlueprint {
  const foundationId = architecture.recommended.find(({ layer }) => layer === "retrieval-foundation")?.id;
  const ingestion = generateIngestionBlueprint(analysis.normalized, foundationId);
  const retrieval = generateRetrievalBlueprint(analysis.normalized, architecture);
  const generation = generateGenerationBlueprint(analysis.normalized, architecture);
  const operations = generateOperationsBlueprint(analysis.normalized, architecture);
  const componentGraph = generateComponentArchitectureGraph(architecture, kb);
  const openDecisions = analysis.clarificationQuestions.filter(({ blocking }) => !blocking).map((question) => ({
    id: question.id,
    question: question.question,
    impact: question.impact,
    options: ["Supply a measured workload value", "Run a representative benchmark and record the result"],
    disposition: "unresolved" as const,
    provenance: policyProvenance("specification-completeness", "This missing input lowers blueprint confidence or affects tuning.")
  }));

  return ImplementationBlueprintSchema.parse({
    schemaVersion: "0.2",
    architecture: componentGraph,
    ingestion,
    indexes: retrieval.indexes,
    retrieval: retrieval.retrieval,
    authorization: retrieval.authorization,
    freshness: retrieval.freshness,
    generation,
    caching: operations.caching,
    observability: operations.observability,
    deployment: operations.deployment,
    lifecycle: operations.lifecycle,
    openDecisions
  });
}

export function designSemanticImplementationGraph(input: WorkloadSpecificationInput, kb: KnowledgeBase): SemanticImplementationGraph {
  const architecture = composeArchitecture(input, kb);
  const blueprint = designImplementationBlueprint(input, kb);
  return generateSemanticImplementationGraph(architecture, blueprint, kb);
}
