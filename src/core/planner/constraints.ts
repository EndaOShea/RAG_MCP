import type { ArchitectureComponent, PlannedComponent } from "../../../schemas/architecture.js";
import type { KnowledgeBase, RagPattern } from "../../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecification } from "../../../schemas/workload.js";
import { estimateCorpusTokens, fullContextPolicy } from "./foundations.js";

export const constraintPolicy = {
  strictLatencyP95Ms: 500
} as const;

export type ConstraintEvaluation = {
  eligible: boolean;
  exclusionReasons: string[];
  capabilityCertainty: number;
};

export function validateArchitectureComposition(
  selected: PlannedComponent[],
  mandatoryControls: PlannedComponent[],
  components: ArchitectureComponent[]
): string[] {
  const reasons: string[] = [];
  const selectedIds = new Set<string>();
  for (const component of selected) {
    if (selectedIds.has(component.id)) reasons.push(`Component ${component.id} is selected more than once.`);
    selectedIds.add(component.id);
  }
  const catalog = selected.map(({ id }) => components.find((component) => component.id === id));
  for (const [index, component] of catalog.entries()) {
    if (!component) reasons.push(`Selected component ${selected[index].id} is absent from the architecture catalog.`);
  }
  const known = catalog.filter((component): component is ArchitectureComponent => component !== undefined);
  const foundations = known.filter(({ layer }) => layer === "retrieval-foundation");
  if (foundations.length !== 1) reasons.push(`A deployable option requires exactly one retrieval foundation; found ${foundations.length}.`);
  for (const mandatory of mandatoryControls) {
    if (!selectedIds.has(mandatory.id)) reasons.push(`Mandatory control ${mandatory.id} is missing from the option.`);
  }
  for (const component of known) {
    for (const dependency of component.relationships.requires) {
      if (!selectedIds.has(dependency)) reasons.push(`Component ${component.id} requires missing component ${dependency}.`);
    }
    for (const conflict of component.relationships.conflictsWith) {
      if (selectedIds.has(conflict)) reasons.push(`Component ${component.id} conflicts with selected component ${conflict}.`);
    }
  }
  const responsibilityOwner = new Map<string, string>();
  for (const component of known) for (const responsibility of component.responsibilities) {
    const owner = responsibilityOwner.get(responsibility);
    if (owner && owner !== component.id) reasons.push(`Components ${owner} and ${component.id} duplicate responsibility ${responsibility}.`);
    else responsibilityOwner.set(responsibility, component.id);
  }
  return [...new Set(reasons)].sort();
}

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
  const pageBased = (knownValue<string[]>(specification.corpus?.contentTraits) ?? []).includes("scanned") ||
    (knownValue<string[]>(specification.corpus?.formats) ?? []).some((format) => ["pdf", "scanned_pdf", "slide_deck"].includes(format));
  for (const capability of requiredCapabilities) {
    if (capability === "multimodal" && component.id === "visual-document-rag") {
      if (!pageBased) reasons.push(`${component.name} needs PDF, scanned, or slide pages to provide the required multimodal retrieval capability.`);
      continue;
    }
    if (!supportsCapability(component, capability)) {
      reasons.push(`${component.name} does not provide required ${capability} retrieval capability.`);
    }
  }
  if (component.id === "visual-document-rag" && requiredModalities.some((value) => ["audio", "video"].includes(value))) {
    reasons.push(`${component.name} indexes document pages and cannot retrieve the required audio or video.`);
  }

  const mismatch = declaredContentMismatch(component, specification, requiredCapabilities);
  if (mismatch) reasons.push(mismatch);

  const documentCount = knownValue<number>(specification.corpus?.documentCount);
  const chunkCount = knownValue<number>(specification.corpus?.estimatedChunkCount) ??
    knownValue<number>(specification.corpus?.totalPageCount);
  if (pattern && documentCount !== undefined && pattern.scaleRange.maxDocuments !== null && documentCount > pattern.scaleRange.maxDocuments) {
    reasons.push(`${component.name} supports at most ${pattern.scaleRange.maxDocuments} documents, below the required ${documentCount}.`);
  }
  if (pattern && chunkCount !== undefined && pattern.scaleRange.maxChunks !== null && chunkCount > pattern.scaleRange.maxChunks) {
    reasons.push(`${component.name} supports at most ${pattern.scaleRange.maxChunks} chunks, below the required ${chunkCount}.`);
  }

  if (component.id === "full-context-rag") {
    const corpusTokens = estimateCorpusTokens(specification);
    if (corpusTokens && corpusTokens.tokens > fullContextPolicy.maximumCorpusTokens) {
      reasons.push(`${component.name} cannot load about ${corpusTokens.tokens} corpus tokens (${corpusTokens.basis}) into one prompt; the limit is ${fullContextPolicy.maximumCorpusTokens}.`);
    }
  }

  if (requiresStrictLatency(specification) && pattern?.latency === "high") {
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

const structuredRecordFormats = ["api_json", "csv", "spreadsheet", "xml"];
const visualFormats = ["image", "video", "slide_deck", "scanned_pdf", "pdf", "docx", "financial_report", "academic_paper"];
const textOnlyModalities = ["text", "code", "table", "structured-data"];

// A specialised foundation is excluded only when the workload positively describes content it
// cannot serve: declared formats with no structured records for the SQL foundation, or declared
// formats or modalities with nothing visual or audible for the multimodal foundation. A workload
// that declares neither is left open, because absence of a declaration is not evidence.
function declaredContentMismatch(
  component: ArchitectureComponent,
  specification: WorkloadSpecification,
  requiredCapabilities: Set<string>
): string | undefined {
  const formats = knownValue<string[]>(specification.corpus?.formats) ?? [];
  const modalities = knownValue<string[]>(specification.corpus?.modalities) ?? [];
  const traits = knownValue<string[]>(specification.corpus?.contentTraits) ?? [];
  const queryTypes = knownValue<string[]>(specification.corpus?.queryTypes) ?? [];

  if (component.id === "sql-structured-rag" && !requiredCapabilities.has("structured") && formats.length > 0) {
    const structuredPercent = knownValue<{ structuredPercent: number }>(specification.corpus?.contentMix)?.structuredPercent ?? 0;
    const structured = formats.some((format) => structuredRecordFormats.includes(format)) ||
      traits.includes("sql-structured") || traits.includes("tables") ||
      modalities.some((value) => ["table", "structured-data"].includes(value)) ||
      queryTypes.some((value) => ["structured-lookup", "aggregation"].includes(value)) ||
      structuredPercent > 0;
    if (!structured) return `${component.name} queries structured records, and the declared formats (${formats.join(", ")}) contain none.`;
  }

  if (component.id === "multimodal-rag" && !requiredCapabilities.has("multimodal") && (formats.length > 0 || modalities.length > 0)) {
    const nonText = formats.some((format) => visualFormats.includes(format)) ||
      modalities.some((value) => !textOnlyModalities.includes(value)) ||
      traits.includes("multimodal-content") || traits.includes("scanned") ||
      queryTypes.includes("visual-question-answering");
    if (!nonText) {
      const declared = [...formats, ...modalities].join(", ");
      return `${component.name} retrieves images, audio, or video, and the declared content (${declared}) is text only.`;
    }
  }
  return undefined;
}

export function requiresStrictLatency(specification: WorkloadSpecification): boolean {
  const constraints = requiredValue<string[]>(specification.constraints) ?? [];
  const p95 = requiredValue<number>(specification.latency?.p95Ms);
  return constraints.includes("low_latency") || (p95 !== undefined && p95 <= constraintPolicy.strictLatencyP95Ms);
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
