import type { ImplementationBlueprint } from "../../../schemas/blueprint.js";
import { ImplementationBlueprintSchema } from "../../../schemas/blueprint.js";
import type { KnowledgeBase } from "../../../schemas/knowledge.js";
import type { WorkloadSpecificationInput } from "../../../schemas/workload.js";
import { composeArchitecture } from "../planner/compose.js";
import { analyzeWorkloadSpecification } from "../specification.js";
import { generateGenerationBlueprint } from "./generation.js";
import { generateIngestionBlueprint } from "./ingestion.js";
import { generateOperationsBlueprint } from "./operations.js";
import { componentProvenance, policyProvenance } from "./shared.js";
import { generateRetrievalBlueprint } from "./retrieval.js";

export function designImplementationBlueprint(input: WorkloadSpecificationInput, kb: KnowledgeBase): ImplementationBlueprint {
  const analysis = analyzeWorkloadSpecification(input, kb);
  const architecture = composeArchitecture(input, kb);
  const ingestion = generateIngestionBlueprint(analysis.normalized);
  const retrieval = generateRetrievalBlueprint(analysis.normalized, architecture);
  const generation = generateGenerationBlueprint(analysis.normalized, architecture);
  const operations = generateOperationsBlueprint(analysis.normalized, architecture);
  const selected = [...architecture.mandatory, ...architecture.recommended];
  const nodes = selected.map((component) => ({
    id: component.id,
    name: component.name,
    layer: component.layer,
    disposition: component.status === "mandatory" ? "required" as const : "recommended-default" as const,
    provenance: componentProvenance(component.sourcePatternIds[0] ?? component.id, component.reasons.join(" "))
  }));
  const edges = selected.flatMap((component, index) => index === 0 ? [] : [{
    from: selected[index - 1].id,
    to: component.id,
    relationship: "feeds" as const,
    disposition: component.status === "mandatory" ? "required" as const : "recommended-default" as const,
    provenance: componentProvenance(component.id, "The selected layered architecture defines this implementation path.")
  }]);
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
    architecture: { nodes, edges },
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
