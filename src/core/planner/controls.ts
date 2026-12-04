import type { ArchitectureComponent, PlannedComponent } from "../../../schemas/architecture.js";
import type { WorkloadField, WorkloadSpecification } from "../../../schemas/workload.js";

type ControlTrigger = {
  id: string;
  requirement: string;
  reason: string;
};

export function selectMandatoryControls(
  specification: WorkloadSpecification,
  components: ArchitectureComponent[]
): PlannedComponent[] {
  const triggers: ControlTrigger[] = [];
  const aclStrategy = requiredValue<string>(specification.security?.aclStrategy);
  const tenancyModel = requiredValue<string>(specification.security?.tenancyModel);
  const tenantCount = requiredValue<number>(specification.security?.tenantCount);
  const traits = requiredValue<string[]>(specification.corpus?.contentTraits) ?? [];
  const constraints = requiredValue<string[]>(specification.constraints) ?? [];

  if (aclStrategy && aclStrategy !== "none") {
    triggers.push({
      id: "permissioned-rag",
      requirement: "security.aclStrategy",
      reason: `Authorization must use ${aclStrategy}.`
    });
  }
  if ((tenancyModel && tenancyModel !== "single-tenant") || (tenantCount !== undefined && tenantCount > 1)) {
    triggers.push({
      id: "permissioned-rag",
      requirement: tenancyModel && tenancyModel !== "single-tenant" ? "security.tenancyModel" : "security.tenantCount",
      reason: "Tenant isolation must be enforced during retrieval and context assembly."
    });
  }
  if (traits.includes("permissions") && !triggers.some(({ id }) => id === "permissioned-rag")) {
    triggers.push({
      id: "permissioned-rag",
      requirement: "corpus.contentTraits",
      reason: "Permissioned content requires authorization-aware retrieval."
    });
  }

  const freshnessSla = requiredValue<number>(specification.ingestion?.freshnessSlaMs);
  const updates = requiredValue<number>(specification.ingestion?.updatesPerHour);
  const deletions = requiredValue<number>(specification.ingestion?.deletionsPerHour);
  const deletionSla = requiredValue<number>(specification.ingestion?.deletionSlaMs);
  if (freshnessSla !== undefined || (updates !== undefined && updates > 0) || traits.includes("freshness")) {
    triggers.push({
      id: "freshness-aware-rag",
      requirement: freshnessSla !== undefined ? "ingestion.freshnessSlaMs" : updates !== undefined ? "ingestion.updatesPerHour" : "corpus.contentTraits",
      reason: "Fresh content must reach the serving indexes within the required update window."
    });
  }
  if (traits.includes("temporal")) {
    triggers.push({
      id: "freshness-aware-rag",
      requirement: "corpus.contentTraits",
      reason: "Time-dependent answers need source event times, validity windows, and recency-aware filtering."
    });
  }
  if ((deletions !== undefined && deletions > 0) || deletionSla !== undefined) {
    triggers.push({
      id: "freshness-aware-rag",
      requirement: deletionSla !== undefined ? "ingestion.deletionSlaMs" : "ingestion.deletionsPerHour",
      reason: "Deleted content must be removed from indexes, caches, and generated context."
    });
  }

  if (
    requiredValue<boolean>(specification.reliability?.localOnly) === true ||
    requiredValue<boolean>(specification.reliability?.offlineRequired) === true ||
    constraints.includes("offline")
  ) {
    triggers.push({
      id: "local-execution-control",
      requirement: constraints.includes("offline") ? "constraints" : "reliability.localOnly",
      reason: "All runtime dependencies must remain inside the local or offline boundary."
    });
  }
  if ((requiredValue<string[]>(specification.security?.dataResidency) ?? []).length > 0) {
    triggers.push({
      id: "residency-control",
      requirement: "security.dataResidency",
      reason: "Data processing and persistence must remain in approved regions."
    });
  }
  if (requiredValue<boolean>(specification.security?.auditRequired) === true) {
    triggers.push({
      id: "audit-control",
      requirement: "security.auditRequired",
      reason: "Architecture decisions and retrieval events must be auditable."
    });
  }

  const grouped = new Map<string, ControlTrigger[]>();
  for (const trigger of triggers) {
    grouped.set(trigger.id, [...(grouped.get(trigger.id) ?? []), trigger]);
  }

  return [...grouped.entries()].map(([id, componentTriggers]) => {
    const component = requireComponent(components, id);
    return {
      id: component.id,
      name: component.name,
      layer: component.layer,
      classification: component.classification,
      status: "mandatory",
      reasons: componentTriggers.map(({ reason }) => reason),
      triggeringRequirements: [...new Set(componentTriggers.map(({ requirement }) => requirement))],
      implementationConsequences: component.implementationConsequences,
      sourcePatternIds: component.sourcePatternIds
    };
  });
}

function requiredValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field?.strength === "required" ? field.value : undefined;
}

function requireComponent(components: ArchitectureComponent[], id: string): ArchitectureComponent {
  const component = components.find((candidate) => candidate.id === id);
  if (!component) throw new Error(`Missing architecture component: ${id}`);
  return component;
}
