import type { PolicyContract } from "../../../schemas/blueprint.js";
import type { CompositionalArchitecturePlan } from "../../../schemas/architecture.js";
import type { WorkloadSpecification } from "../../../schemas/workload.js";
import { componentProvenance, knownValue, policy, policyProvenance, requirementProvenance } from "./shared.js";

export function generateGenerationBlueprint(specification: WorkloadSpecification, architecture: CompositionalArchitecturePlan): { policies: PolicyContract[] } {
  const selected = new Set(architecture.selectedComponentIds);
  const citationRequired = knownValue(specification.quality?.citationCoverage) !== undefined || selected.has("citation-policy");
  const abstentionRequired = knownValue(specification.quality?.abstentionAccuracy) !== undefined || selected.has("abstention-policy");
  const structured = selected.has("sql-structured-rag");
  return { policies: [
    policy("grounded-answer", "Generate only from packed evidence and distinguish retrieved facts from inference.", "If evidence is insufficient, return the abstention response with a concise reason.", policyProvenance("grounded-generation", "Grounding is the baseline generation contract."), "required"),
    policy("citations", "Attach stable source ID, version, and location anchors to each material factual claim.", "Do not emit an unsupported claim; state which requested facts lacked evidence.", citationRequired ? componentProvenance("citation-policy", "The selected citation policy requires claim-level provenance.") : policyProvenance("citation-default", "Citations make evidence inspectable."), citationRequired ? "required" : "recommended-default"),
    policy("abstention", "Abstain on empty retrieval, inaccessible evidence, contradictory authoritative sources, or calibrated low support.", "Return the bounded clarification or escalation path; never fill gaps from model memory as corpus fact.", abstentionRequired ? componentProvenance("abstention-policy", "The selected abstention policy defines low-support behavior.") : policyProvenance("abstention-default", "Explicit empty and low-confidence handling reduces unsupported answers."), abstentionRequired ? "required" : "recommended-default"),
    policy("source-conflict", "Surface material conflicts with separate citations and prefer only sources whose configured authority or recency policy resolves the conflict.", "If authority is unresolved, abstain from choosing a winner.", policyProvenance("source-conflict-policy", "Retrieval can expose mutually inconsistent evidence."), "required"),
    policy("structured-tools", structured ? "Use allow-listed, parameterized read-only queries; validate schema and row/tenant policy before execution." : "Do not invoke structured tools unless an allow-listed tool contract is added.", "On validation, timeout, or partial source failure, omit tool-derived claims and return a degraded or abstaining response.", structured ? requirementProvenance("constraints.structured", "Structured retrieval requires a governed tool boundary.") : policyProvenance("structured-tool-boundary", "Tool use must be explicit and governed."), structured ? "required" : "optional"),
    policy("request-timeout", "Reserve the request budget across authorization, retrieval, reranking, generation, and citation verification; cancel downstream work at deadline.", "Return a typed timeout response and any fully verified partial result, never an unverified partial answer.", specification.latency?.timeoutMs ? requirementProvenance("latency.timeoutMs", "The workload supplies an end-to-end timeout.") : policyProvenance("request-timeout-default", "Every request path needs bounded execution."), specification.latency?.timeoutMs ? "required" : "recommended-default")
  ] };
}
