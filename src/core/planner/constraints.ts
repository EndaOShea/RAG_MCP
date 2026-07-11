import type { ArchitectureComponent, PlannedComponent } from "../../../schemas/architecture.js";
import type { KnowledgeBase, RagPattern } from "../../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecification } from "../../../schemas/workload.js";

export const constraintPolicy = {
  strictLatencyP95Ms: 500
} as const;

export type ConstraintEvaluation = {
  eligible: boolean;
  exclusionReasons: string[];
  capabilityCertainty: number;
};

export function evaluateFoundationConstraints(
  component: ArchitectureComponent,
  specification: WorkloadSpecification,
  mandatoryControls: PlannedComponent[],
  kb: KnowledgeBase
): ConstraintEvaluation {
  const reasons: string[] = [];
  let capabilityCertainty = 100;
  const pattern = sourcePattern(component, kb);
  const constraints = requiredValue<string[]>(specification.constraints) ?? [];
  const localOnly = requiredValue<boolean>(specification.reliability?.localOnly) === true;
  const offline = requiredValue<boolean>(specification.reliability?.offlineRequired) === true || constraints.includes("offline");

  if ((localOnly || offline) && pattern?.localSupport === "no") {
    reasons.push(`${component.name} is declared incompatible with local-only execution.`);
  } else if ((localOnly || offline) && pattern?.localSupport === "partial") {
    capabilityCertainty -= 20;
  }

  const permissionControl = mandatoryControls.some(({ id }) => id === "permissioned-rag");
  if (permissionControl) {
    const permissionComponent = kb.architectureComponents.find(({ id }) => id === "permissioned-rag");
    const supportsAuthorization =
      component.retrieval.includes("metadata-filtered-retrieval") ||
      permissionComponent?.relationships.allowedWith.includes(component.id) === true;
    if (!supportsAuthorization) {
      reasons.push(`${component.name} lacks a validated authorization-aware filtering relationship.`);
    }
  }

  const requiredCapabilities = new Set(constraints.filter((constraint) =>
    ["hybrid", "structured", "graph", "multimodal"].includes(constraint)
  ));
  const requiredTraits = requiredValue<string[]>(specification.corpus?.contentTraits) ?? [];
  const requiredModalities = requiredValue<string[]>(specification.corpus?.modalities) ?? [];
  const requiredQueryTypes = requiredValue<string[]>(specification.corpus?.queryTypes) ?? [];
  if (requiredTraits.includes("sql-structured") || requiredQueryTypes.some((value) => ["structured-lookup", "aggregation"].includes(value))) requiredCapabilities.add("structured");
  if (requiredTraits.includes("relationships")) requiredCapabilities.add("graph");
  if (requiredTraits.includes("multimodal-content") || requiredModalities.some((value) => ["image", "audio", "video", "multimodal"].includes(value))) requiredCapabilities.add("multimodal");
  for (const capability of requiredCapabilities) {
    if (!supportsCapability(component, capability)) {
      reasons.push(`${component.name} does not provide required ${capability} retrieval capability.`);
    }
  }

  const documentCount = knownValue<number>(specification.corpus?.documentCount);
  const chunkCount = knownValue<number>(specification.corpus?.estimatedChunkCount);
  if (pattern && documentCount !== undefined && pattern.scaleRange.maxDocuments !== null && documentCount > pattern.scaleRange.maxDocuments) {
    reasons.push(`${component.name} supports at most ${pattern.scaleRange.maxDocuments} documents, below the required ${documentCount}.`);
  }
  if (pattern && chunkCount !== undefined && pattern.scaleRange.maxChunks !== null && chunkCount > pattern.scaleRange.maxChunks) {
    reasons.push(`${component.name} supports at most ${pattern.scaleRange.maxChunks} chunks, below the required ${chunkCount}.`);
  }

  const p95 = requiredValue<number>(specification.latency?.p95Ms);
  if ((constraints.includes("low_latency") || (p95 !== undefined && p95 <= constraintPolicy.strictLatencyP95Ms)) && pattern?.latency === "high") {
    reasons.push(`${component.name} has high declared latency and cannot satisfy the strict latency requirement.`);
  }

  const deploymentTargets = requiredValue<string[]>(specification.operational?.deploymentPreference) ?? [];
  if (deploymentTargets.length > 0 && deploymentTargets.every((target) => target === "local" || target === "embedded") && pattern?.localSupport === "no") {
    reasons.push(`${component.name} cannot satisfy the required local or embedded deployment targets.`);
  }

  return {
    eligible: reasons.length === 0,
    exclusionReasons: [...new Set(reasons)],
    capabilityCertainty: Math.max(0, capabilityCertainty)
  };
}

function supportsCapability(component: ArchitectureComponent, capability: string): boolean {
  if (capability === "hybrid") {
    return component.retrieval.includes("bm25") &&
      component.retrieval.includes("dense-vector") &&
      component.retrieval.includes("reciprocal-rank-fusion");
  }
  if (capability === "structured") return component.id === "sql-structured-rag";
  if (capability === "graph") return component.id === "graph-rag";
  if (capability === "multimodal") return component.id === "multimodal-rag";
  return false;
}

function sourcePattern(component: ArchitectureComponent, kb: KnowledgeBase): RagPattern | undefined {
  const id = component.sourcePatternIds[0];
  return id ? kb.ragPatterns.find((pattern) => pattern.id === id) : undefined;
}

function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

function requiredValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field?.strength === "required" ? field.value : undefined;
}
