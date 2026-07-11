import type { BlueprintDisposition, BlueprintProvenance, PolicyContract } from "../../../schemas/blueprint.js";
import type { WorkloadField } from "../../../schemas/workload.js";

export function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

export function policyProvenance(id: string, rationale: string): BlueprintProvenance[] {
  return [{ sourceType: "policy-default", sourceId: id, rationale }];
}

export function requirementProvenance(id: string, rationale: string): BlueprintProvenance[] {
  return [{ sourceType: "requirement", sourceId: id, rationale }];
}

export function componentProvenance(id: string, rationale: string): BlueprintProvenance[] {
  return [{ sourceType: "knowledge-entry", sourceId: id, rationale }];
}

export function policy(
  id: string,
  value: string,
  fallback: string,
  provenance: BlueprintProvenance[],
  disposition: BlueprintDisposition = "recommended-default"
): PolicyContract {
  return { id, policy: value, fallback, provenance, disposition };
}
