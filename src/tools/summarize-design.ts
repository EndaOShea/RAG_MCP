import type {
  CompositionalArchitecturePlan,
  FoundationCandidateEvaluation,
  PlannedComponent,
  ScoreDimension
} from "../../schemas/architecture.js";
import type { ImplementationBlueprint } from "../../schemas/blueprint.js";
import type { KnowledgeBase } from "../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecificationInput } from "../../schemas/workload.js";
import { recommendChunkingConfiguration } from "../core/chunking.js";
import { recommendEmbeddingConfiguration } from "../core/embeddings.js";
import { buildRagEvaluationPlanFromAnalysis } from "../core/evaluation.js";
import { classifyWorkloadScale } from "../core/scale.js";
import { indexFreeFoundationIds } from "../core/planner/foundations.js";
import { estimateVectorCount, type SystemSelections } from "../core/selections.js";
import type { FeasibilityWarning } from "../core/feasibility.js";
import { analyzeWorkloadSpecification } from "../core/specification.js";
import { recommendVectorStore } from "../core/vector-databases.js";
import { renderImplementationResolutionPolicy } from "../core/implementation-resolution.js";
import type { CapabilitySelection } from "../../schemas/capabilities.js";
import { buildCapabilitySelection, renderCapabilitySelection } from "../core/capability-selection.js";

type DesignResult = {
  architecture: CompositionalArchitecturePlan;
  blueprint: ImplementationBlueprint;
  capabilitySelection?: CapabilitySelection;
  selections?: SystemSelections;
};

const dimensionLabels: Record<string, string> = {
  qualityFit: "Quality fit",
  latency: "Latency fit",
  cost: "Cost fit",
  operationalBurden: "Operational burden",
  migrationEffort: "Migration effort",
  teamFamiliarity: "Team familiarity",
  evidenceConfidence: "Evidence confidence"
};

export function summarizeImplementationDesign(
  result: DesignResult,
  workload: WorkloadSpecificationInput,
  knowledgeBase: KnowledgeBase
): string {
  const { architecture, blueprint, selections } = result;
  const analysis = analyzeWorkloadSpecification(workload, knowledgeBase);
  const capabilitySelection = result.capabilitySelection ?? buildCapabilitySelection(analysis, architecture, blueprint, knowledgeBase);
  const specification = analysis.normalized;
  const formats = knownValue(specification.corpus?.formats) ?? [];
  const providedModalities = knownValue(specification.corpus?.modalities) ?? [];
  const modalities = providedModalities.length > 0 ? providedModalities : (formats.length > 0 ? ["text"] : []);
  const languages = knownValue(specification.corpus?.languages) ?? [];
  const queryTypes = knownValue(specification.corpus?.queryTypes) ?? [];
  const aclStrategy = knownValue(specification.security?.aclStrategy);
  const freshnessSlaMs = knownValue(specification.ingestion?.freshnessSlaMs);
  const updatesPerHour = knownValue(specification.ingestion?.updatesPerHour);
  const retrievalTarget = knownValue(specification.quality?.retrieval);
  const groundednessTarget = knownValue(specification.quality?.groundedness);
  const permissionLeakageTarget = knownValue(specification.quality?.permissionLeakageRate);
  // The handler's selections are the single source of truth for the recommended
  // configuration; a selection is re-derived here only when it was omitted (the
  // selector threw) or when no selections were supplied at all.
  const chunking = selections?.chunking ?? recommendChunkingConfiguration({
    formats,
    modalities: embeddingModalities(providedModalities),
    documentStructure: formats.some((format) => format === "pdf" || format === "scanned_pdf") ? "pages" : undefined,
    averageDocumentTokens: knownValue(specification.corpus?.averageDocumentTokens),
    maximumDocumentTokens: knownValue(specification.corpus?.maximumDocumentTokens),
    retrievalStrategy: architecture.retrievalPlan.map(({ id }) => id)
  }, knowledgeBase);
  const embedding = selections?.embedding ?? recommendEmbeddingConfiguration({
    modalities,
    languages,
    multilingualRequired: languages.length > 1,
    localOnly: knownValue(specification.reliability?.localOnly) === true,
    privacy: knownValue(specification.reliability?.localOnly) === true ? "no-external-processing" : undefined,
    maxInputTokens: chunking.primary.childSizeTokens,
    ingestionDocumentsPerHour: (knownValue(specification.ingestion?.createsPerHour) ?? 0) +
      (knownValue(specification.ingestion?.updatesPerHour) ?? 0),
    costSensitivity: knownValue(specification.operational?.costSensitivity)
  }, knowledgeBase);
  const suppliedVectorCount = knownValue(specification.corpus?.estimatedChunkCount);
  const documentCount = knownValue(specification.corpus?.documentCount);
  const suppliedTotalPages = knownValue(specification.corpus?.totalPageCount);
  const minimumPages = knownValue(specification.corpus?.minimumPagesPerDocument);
  const averagePages = knownValue(specification.corpus?.averagePagesPerDocument);
  const p95Pages = knownValue(specification.corpus?.p95PagesPerDocument);
  const maximumPages = knownValue(specification.corpus?.maximumPagesPerDocument);
  const totalPages = suppliedTotalPages ?? (
    documentCount !== undefined && averagePages !== undefined
      ? Math.ceil(documentCount * averagePages)
      : documentCount !== undefined && p95Pages !== undefined
        ? Math.ceil(documentCount * p95Pages)
        : documentCount !== undefined && maximumPages !== undefined
          ? documentCount * maximumPages
          : undefined
  );
  // The displayed capacity must always reflect the vector count actually fed to the
  // vector-store selector. When selections were supplied, that selector received a
  // child chunk size only if the chunking selector itself succeeded (selections.chunking
  // is undefined otherwise); mirroring that here — rather than always falling back to
  // this summary's own re-derived chunking — keeps the two numbers from diverging.
  const childSizeTokensForCapacity = selections
    ? selections.chunking?.primary.childSizeTokens
    : chunking.primary.childSizeTokens;
  const vectorEstimate = estimateVectorCount({
    estimatedChunkCount: suppliedVectorCount,
    documentCount,
    totalPageCount: suppliedTotalPages,
    averagePagesPerDocument: averagePages,
    p95PagesPerDocument: p95Pages,
    maximumPagesPerDocument: maximumPages,
    totalTokens: knownValue(specification.corpus?.totalTokens),
    childSizeTokens: childSizeTokensForCapacity
  });
  const vectorCount = vectorEstimate?.vectorCount;
  const vectorCountBasis = vectorEstimate?.basis;
  const deployment = (knownValue(specification.operational?.deploymentPreference) ?? [])
    .filter((target) => target !== "hybrid");
  const vectorStores = selections?.vectorStore ?? recommendVectorStore({
    vectorCount,
    averageQps: knownValue(specification.traffic?.averageQps),
    peakQps: knownValue(specification.traffic?.peakQps),
    peakConcurrency: knownValue(specification.traffic?.peakConcurrency),
    tenantCount: knownValue(specification.security?.tenantCount),
    availabilityTargetPercent: knownValue(specification.reliability?.availabilityTargetPercent),
    backupRequired: knownValue(specification.operational?.businessCritical) === true,
    metadataFiltering: knownValue(specification.security?.aclStrategy) !== "none" ? "required" : "preferred",
    hybridSearch: architecture.retrievalPlan.some(({ id }) => id === "bm25") ? "required" : "preferred",
    deploymentRequired: deployment.length > 0 ? deployment : undefined,
    costSensitivity: knownValue(specification.operational?.costSensitivity)
  }, knowledgeBase);
  const evaluation = selections?.evaluation ?? buildRagEvaluationPlanFromAnalysis(analysis, architecture);
  const processors = knowledgeBase.documentProcessors.filter(({ format }) => formats.includes(format));
  const modalityGuideIds = relevantModalityGuideIds(formats, modalities, processors);
  const modalityGuides = knowledgeBase.modalityGuides.filter(({ id }) => modalityGuideIds.has(id));
  const scale = classifyWorkloadScale({
    documentCount,
    totalPageCount: totalPages,
    estimatedChunkCount: knownValue(specification.corpus?.estimatedChunkCount),
    vectorCount,
    peakQps: knownValue(specification.traffic?.peakQps),
    deploymentTargets: knownValue(specification.operational?.deploymentPreference),
    localOnly: knownValue(specification.reliability?.localOnly),
    offlineRequired: knownValue(specification.reliability?.offlineRequired)
  }, knowledgeBase.scaleBands);
  const selectedFoundation = architecture.recommended.find(({ layer }) => layer === "retrieval-foundation");
  const selectedEvaluation = architecture.candidateEvaluations.find(({ componentId }) => componentId === selectedFoundation?.id);
  const indexFree = selectedFoundation && indexFreeFoundationIds.includes(selectedFoundation.id) ? selectedFoundation : undefined;
  const eligibleAlternatives = architecture.candidateEvaluations.filter(({ eligible, componentId }) =>
    eligible && componentId !== selectedFoundation?.id
  );
  const excludedAlternatives = architecture.candidateEvaluations.filter(({ eligible }) => !eligible);
  const names = new Map(
    [...architecture.mandatory, ...architecture.recommended, ...architecture.optional, ...architecture.rejected]
      .map(({ id, name }) => [id, name])
  );
  const lines: string[] = [
    "## Recommended implementation",
    "",
    `Build the system around **${selectedFoundation?.name ?? selectedFoundation?.id ?? "the selected retrieval foundation"}**${score(selectedEvaluation)}. ` +
      `Combine it with ${architecture.selectedComponentIds.length - 1} control, context, policy, enhancement, and operations component(s).`,
    "",
    ...renderImplementationResolutionPolicy(),
    "",
    ...renderCapabilitySelection(capabilitySelection),
    "",
    ...renderFeasibilityWarnings(analysis.feasibilityWarnings),
    "## Why this is the optimal eligible design",
    ""
  ];

  if (selectedEvaluation?.dimensions) {
    lines.push(
      `It ranked first among hard-compatible retrieval foundations with a total score of **${selectedEvaluation.totalScore?.toFixed(2)}**.`
    );
    for (const [name, dimension] of Object.entries(selectedEvaluation.dimensions)) {
      lines.push(dimensionLine(name, dimension));
    }
  } else {
    lines.push("It is the highest-ranked foundation that satisfies every hard requirement.");
  }

  lines.push(
    "",
    "### Requirement-to-decision trace",
    "",
    ...decisionTrace({
      formats,
      modalities,
      queryTypes,
      documentCount,
      totalPages,
      p95Pages,
      maximumPages,
      aclStrategy,
      freshnessSlaMs,
      updatesPerHour,
      retrievalTarget: retrievalTarget ? `${retrievalTarget.metric} ≥ ${retrievalTarget.minimum}${retrievalTarget.k ? ` at k=${retrievalTarget.k}` : ""}` : undefined,
      groundednessTarget,
      permissionLeakageTarget
    })
  );

  lines.push(...renderSelectedConfiguration(selections));

  if (architecture.mandatory.length > 0) {
    lines.push("", "## Mandatory controls", "");
    for (const component of architecture.mandatory) lines.push(componentLine(component));
  }

  lines.push("", "## Selected supporting components", "");
  for (const component of architecture.recommended.filter(({ layer }) => layer !== "retrieval-foundation")) {
    lines.push(componentLine(component));
  }

  const notSelected = architecture.rejected.filter(({ layer }) => layer !== "retrieval-foundation");
  if (notSelected.length > 0) {
    lines.push("", "## Components considered and not selected", "");
    for (const component of notSelected) lines.push(`- **${component.name}** (${component.layer}) — ${component.reasons.join(" ")}`);
  }

  lines.push("", "## Request-time implementation path", "");
  for (const stage of blueprint.retrieval.stages) {
    const tuning = [
      stage.candidateCount !== undefined ? `${stage.candidateCount} candidates` : undefined,
      stage.timeoutMs !== undefined ? `${stage.timeoutMs} ms timeout` : undefined
    ].filter(Boolean).join(", ");
    lines.push(
      `${stage.order}. **${stage.id}** — ${stage.action}${tuning ? ` (${tuning})` : ""} ` +
      `**Why:** ${foundationStageReasons[selectedFoundation?.id ?? ""]?.[stage.id] ?? retrievalStageReason(stage.id, { aclStrategy, retrievalTarget: retrievalTarget?.minimum, groundednessTarget })}`
    );
  }

  lines.push("", "## Document processing and chunking", "");
  for (const processor of processors) {
    lines.push(
      `**${processor.format} processing:** ${processor.summary}`,
      `- Parse: ${processor.parserGuidance.join(" ")}`,
      `- Preserve: ${processor.metadataToPreserve.join(", ")}.`,
      `- Tables: ${processor.tableHandling.join(" ") || "No special table path is required unless detected."}`,
      `- Images: ${processor.imageHandling.join(" ") || "No special image path is required unless detected."}`,
      `- Common failures: ${processor.commonFailures.join("; ")}.`
    );
  }
  for (const step of blueprint.ingestion.dag) {
    lines.push(`${step.order}. **${step.name}** — inputs: ${step.inputs.join(", ")}; outputs: ${step.outputs.join(", ")}. Failure action: ${step.failureAction}`);
  }
  if (indexFree) {
    lines.push("", `Chunking: not applicable. ${indexFree.name} builds no chunk index, so no chunk size, overlap, or chunking experiment is selected. Keep source and section anchors so answers can cite them.`);
  } else {
    lines.push(
      "",
      `Primary chunking: **${chunking.primary.name}** at **${chunking.primary.childSizeTokens} child tokens**` +
        `${chunking.primary.parentSizeTokens ? ` and **${chunking.primary.parentSizeTokens} parent tokens**` : ""}, ` +
        `${chunking.primary.overlapTokens} overlap tokens, tuning range ${chunking.primary.tuningRange.min}–${chunking.primary.tuningRange.max}.`,
      `Boundary policy: ${chunking.primary.boundaryPolicy}`,
      `Required metadata: ${chunking.primary.metadata.join(", ") || "stable source, version, and position metadata"}.`,
      "Chunking alternatives:"
    );
    for (const alternative of chunking.alternatives.slice(0, 4)) {
      lines.push(`- **${alternative.name}** — ${alternative.childSizeTokens} tokens, ${alternative.overlapTokens} overlap. ${alternative.boundaryPolicy}`);
    }
    lines.push(...chunkingRationale(chunking.primary, { p95Pages, maximumPages }));
  }

  lines.push("", "## Paragraph, table, image, and page representation", "");
  for (const guide of modalityGuides) {
    lines.push(
      `**${guide.name}:**`,
      `- Extraction: ${guide.extractionSteps.join(" ")}`,
      `- Metadata: ${guide.metadataToPreserve.join(", ")}.`,
      `- Indexing: ${guide.indexingOptions.join(" ")}`,
      `- Retrieval: ${guide.retrievalGuidance.join(" ")}`,
      `- Failure checks: ${guide.commonFailures.join("; ")}.`
    );
  }
  if (!indexFree) lines.push(
    `Validation: compare ${chunking.validationExperiment.candidates.join(", ")} tokens using ${chunking.validationExperiment.successMetrics.join(", ")}; ` +
      `guardrail ${chunking.validationExperiment.guardrails.join(", ")}. ${chunking.validationExperiment.releaseCriterion}`
  );

  lines.push("", "## Retrieval methods and reranking", "");
  const retrievalMethods = architecture.retrievalPlan.map(({ id }) =>
    knowledgeBase.retrievalMethods.find((method) => method.id === id)
  ).filter((method): method is KnowledgeBase["retrievalMethods"][number] => method !== undefined);
  for (const method of retrievalMethods) {
    lines.push(
      `- **${method.name}** — ${method.summary} Latency impact: ${method.latencyImpact}. ` +
      `**Why selected:** ${retrievalMethodReason(method.id, { aclStrategy, queryTypes, retrievalTarget: retrievalTarget?.minimum })} ` +
      `Tune: ${method.tuningKnobs.slice(0, 3).join("; ")}. Watch for: ${method.failureModes.slice(0, 2).join("; ")}.`
    );
  }
  const rerankingAlternatives = knowledgeBase.retrievalMethods.filter(({ id }) =>
    ["reranker", "late-interaction", "listwise-llm-rerank"].includes(id)
  );
  if (indexFree) {
    lines.push(`Reranking: not applicable. ${indexFree.name} produces no ranked candidate list to reorder.`);
  } else {
    lines.push("Reranking decision:");
    for (const method of rerankingAlternatives) {
      const selected = architecture.retrievalPlan.some(({ id }) => id === method.id);
      lines.push(
        `- ${selected ? "**Selected**" : "Alternative"}: **${method.name}** — ${method.summary} ` +
        `Best for ${method.bestFor.slice(0, 3).join(", ")}; poor fit for ${method.poorFitFor.slice(0, 3).join(", ")}; latency impact ${method.latencyImpact}.`
      );
    }
    const rerankerRequirement = capabilitySelection.requirements.find(({ component }) => component === "reranker");
    lines.push(
      rerankerRequirement?.resolutionStatus === "unresolved-intent"
        ? "Reranker intent is unresolved. Do not select a neutral cross-encoder or generic relevance fallback; clarify the useful-result relationship or return no suitable artifact found."
        : `Reranker selection is gated by the structured task requirement (${rerankerRequirement?.taskIntent ?? "unresolved"}) before latency, hardware, or convenience. A candidate must evidence every required capability and avoid every unsuitable family in capabilitySelection; otherwise reject it or return no suitable artifact found.`
    );
  }

  if (indexFree) {
    lines.push(
      "", "## Embedding and vector store", "",
      `Not applicable. ${indexFree.name} builds no embedding index, so no embedding family or vector store is selected. ` +
        "Run the design again with a retrieval foundation if the corpus outgrows this approach."
    );
  } else {
    lines.push("", "## Embedding-family selection", "");
    for (const [index, candidate] of embedding.recommendations.slice(0, 4).entries()) {
      const option = knowledgeBase.embeddingOptions.find(({ id }) => id === candidate.id);
      lines.push(
        `- ${index === 0 ? "**Primary**" : `Alternative ${index}`}: **${candidate.name}** (score ${candidate.score?.toFixed(2)}/100) — ` +
        `${candidate.reasons.join(" ")} ${embeddingScoreReason(candidate.dimensions)} ${index === 0 ? "It wins because it covers every supplied modality in one eligible family; text-only families cannot satisfy image retrieval without a separate image embedding path." : `It trails the primary by ${((embedding.recommendations[0]?.score ?? 0) - (candidate.score ?? 0)).toFixed(2)} points under the supplied modality, language, locality, throughput, privacy, licensing, and storage evidence.`} ` +
        `${option?.dimensionNotes ?? ""} ${option?.contextNotes ?? ""} ` +
        `Cautions: ${option?.cautions.slice(0, 2).join("; ") ?? "validate on representative retrieval data"}.`
      );
    }
    lines.push(`Index versioning: ${embedding.indexVersioning.join(" ")} Migration: ${embedding.migrationPlan.join(" ")}`);

    lines.push("", "## Vector-store selection", "");
    if (vectorCount === undefined) {
      lines.push("Vector count is unresolved, so capacity ranking is provisional and must be rerun after estimating chunks and dimensions.");
    } else {
      lines.push(
        `Capacity input: ${vectorCount.toLocaleString("en-US")} vectors based on ${vectorCountBasis}. ` +
        `${suppliedVectorCount === undefined ? "Treat this as a lower-bound planning signal and rerun selection after measuring actual chunk and embedding counts." : "Use the measured post-ingestion count for final capacity tests."}`
      );
    }
    for (const [index, candidate] of vectorStores.recommendations.slice(0, 4).entries()) {
      const leaderScore = vectorStores.recommendations[0]?.score;
      const leaderIsTied = vectorStores.recommendations[1]?.score === leaderScore;
      const tiedForFirst = candidate.score !== undefined && leaderScore !== undefined && candidate.score === leaderScore;
      const label = index === 0
        ? (leaderIsTied ? "**Provisional co-leader**" : "**Provisional leader**")
        : tiedForFirst ? "**Provisional co-leader**" : `Alternative ${index}`;
      lines.push(
        `- ${label}: **${candidate.name}** (score ${candidate.score?.toFixed(2)}/100) — ` +
        `deployment ${candidate.deployment.join("/")}; metadata filtering ${candidate.metadataFiltering}; hybrid search ${candidate.hybridSearch}; quantization ${candidate.quantization}. ` +
        `${vectorStoreScoreReason(candidate.scoreBreakdown)} ${index === 0 ? (leaderIsTied ? "It appears first after deterministic tie-breaking by how well established its catalog facts are, not because the supplied workload proves it is operationally superior." : "It has the highest current qualitative score, but missing operational evidence means that lead is not yet production proof.") : `Score gap from the first-listed candidate: ${((leaderScore ?? 0) - (candidate.score ?? 0)).toFixed(2)} points.`} ` +
        `Risks: ${candidate.operationalRisks.slice(0, 2).join("; ")}.`
      );
    }
    lines.push(
      "Selection status: this workload requires metadata filtering and hybrid search, so stores lacking either capability are filtered out. A final product choice is not justified yet because deployment model, peak QPS/concurrency, dimensions, tenant count, availability, backup, filter selectivity, team experience, and cost sensitivity were not supplied. Benchmark the co-leaders with those facts; do not interpret deterministic list order as measured superiority."
    );
    lines.push(`Portability: ${vectorStores.migrationGuidance.join(" ")}`);
  }

  lines.push("", "## Authorization, freshness, generation, and indexes", "");
  for (const policy of [
    ...blueprint.authorization.enforcementPoints,
    ...blueprint.freshness.policies,
    ...blueprint.generation.policies
  ]) {
    lines.push(`- **${policy.id}** — ${policy.policy} Fallback: ${policy.fallback}`);
  }
  for (const index of blueprint.indexes) {
    lines.push(`- **Index ${index.id}** — ${index.purpose} Filtering order: ${index.filteringOrder.join(" → ")}. Partitioning: ${index.partitioning}`);
  }

  lines.push("", "## Storage and record model", "");
  lines.push(
    "Why records are separated: source records control identity and active versions; document records preserve extractor output; chunk records support retrieval-sized evidence; ACL snapshots make authorization reproducible; image records retain assets and coordinates that cannot be represented safely as plain text. This separation allows one source version or ACL snapshot to change without silently rewriting unrelated evidence."
  );
  for (const record of blueprint.ingestion.records) {
    lines.push(
      `- **${record.id}** — stable IDs: ${record.stableIdPolicy} Versioning: ${record.versionPolicy} ` +
      `Fields: ${record.fields.map(({ name, type, nullable }) => `${name}:${type}${nullable ? "?" : ""}`).join(", ")}.`
    );
  }
  lines.push(
    `Deletion: ${blueprint.ingestion.deletionPolicy.policy} Failure behavior: ${blueprint.ingestion.deletionPolicy.fallback}`,
    `Lineage: ${blueprint.ingestion.lineagePolicy.policy}`
  );

  lines.push("", "## Scale fit and growth path", "");
  lines.push(
    `Classified as **${scale.band.name}** from ${scale.signals.documentCount ?? "unknown"} documents, ` +
      `${scale.signals.totalPageCount ?? "unknown"} pages, ${scale.signals.vectorCount ?? "unknown"} vectors, and ` +
      `${scale.signals.peakQps || "unknown"} peak QPS. ${scale.reasons.join(" ")}`,
    `Document topology: minimum ${minimumPages ?? "unknown"}, average ${averagePages ?? "unknown"}, p95 ${p95Pages ?? "unknown"}, and maximum ${maximumPages ?? "unknown"} pages per document. ` +
      "Page volume drives storage and index capacity, while document boundaries still drive ACL/version fan-out, update frequency, parent context, failure isolation, and retrieval diversity.",
    `Infrastructure guidance: ${scale.band.infrastructure.join(" ")}`,
    `Retrieval defaults: ${scale.band.retrievalDefaults.join(" ")}`,
    `Operational risks: ${scale.band.operationalRisks.join("; ")}.`,
    `Upgrade triggers: ${scale.band.upgradeTriggers.join("; ")}.`,
    "Chunk size remains driven by semantic boundaries, answer granularity, and model context at every corpus scale; do not make chunks larger merely because there are more documents. Scale the number of partitions, ingestion workers, replicas, caches, and index capacity instead.",
indexFree
      ? `${indexFree.name} has no index to scale: its limits are the corpus size it can read per question and the model cost of each answer. Move to a retrieval foundation when either limit is reached.`
      : "The selected hybrid foundation scales by separating lexical and dense indexes, applying filters before top-k, bounding fusion/reranking candidates, partitioning by stable source hash, and allowing the indexes and workers to scale independently. Validate actual vector count, filter selectivity, concurrency, and latency before selecting the final deployment topology."
  );

  lines.push("", "## Evaluation and release gates", "");
  for (const target of evaluation.targets) {
    lines.push(
      `- **${target.concern}: ${target.metric}** ${target.operator} ${target.threshold} ${target.unit} (${target.gateType}).`
    );
  }
  if (evaluation.advisoryGates.length > 0) {
    lines.push(
      `No target was supplied at required strength, so ${evaluation.advisoryGates.length} default advisory gates are provided as starting thresholds; promote or replace them through the thresholdEstablishment process before relying on them.`
    );
  }
  lines.push(
    `Representative slices: ${evaluation.testSlices.map(({ category, minimumCases }) => `${category}${minimumCases ? ` (${minimumCases}+)` : ""}`).join(", ")}.`,
    `Cadence: pre-merge — ${evaluation.cadence.preMerge} Pre-release — ${evaluation.cadence.preRelease}`
  );

  lines.push("", "## Viable alternatives and why they ranked lower", "");
  if (eligibleAlternatives.length === 0) {
    lines.push("No other retrieval foundation satisfies all hard requirements.");
  } else {
    for (const alternative of eligibleAlternatives.slice(0, 4)) {
      lines.push(alternativeLine(alternative, selectedEvaluation, names.get(alternative.componentId)));
    }
  }

  if (excludedAlternatives.length > 0) {
    lines.push("", "## Incompatible alternatives", "");
    for (const alternative of excludedAlternatives.slice(0, 4)) {
      lines.push(`- **${names.get(alternative.componentId) ?? alternative.componentId}** — ${alternative.exclusionReasons.join(" ")}`);
    }
  }

  lines.push(
    "",
    "## Confidence and validation",
    "",
    `Planner confidence is **${architecture.confidence.level} (${architecture.confidence.score}/100)**. ` +
      "This is architectural guidance, not proof of production performance; validate retrieval quality, permissions, freshness, latency, and failure behavior on representative data."
  );
  if (blueprint.openDecisions.length > 0) {
    lines.push("", "Highest-impact unresolved decisions:");
    for (const decision of blueprint.openDecisions.slice(0, 5)) {
      lines.push(`- **${decision.impact} impact:** ${decision.question} ${decision.impact === "high" ? "This could change ranking or implementation defaults." : "This affects tuning and release gates."}`);
    }
  }

  return lines.join("\n");
}

function decisionTrace(input: {
  formats: string[];
  modalities: string[];
  queryTypes: string[];
  documentCount?: number;
  totalPages?: number;
  p95Pages?: number;
  maximumPages?: number;
  aclStrategy?: string;
  freshnessSlaMs?: number;
  updatesPerHour?: number;
  retrievalTarget?: string;
  groundednessTarget?: number;
  permissionLeakageTarget?: number;
}): string[] {
  const lines: string[] = [];
  if (input.formats.length > 0 || input.modalities.length > 0) {
    lines.push(
      `- **Content evidence:** ${input.formats.join(", ") || "unspecified formats"}; modalities ${input.modalities.join(", ") || "unspecified"}. ` +
      "**Decision effect:** preserve layout and page anchors, create separate table/image representations, and combine lexical evidence with semantic retrieval instead of flattening everything into undifferentiated text."
    );
  }
  if (input.queryTypes.length > 0) {
    lines.push(
      `- **Query evidence:** ${input.queryTypes.join(", ")}. **Decision effect:** lexical retrieval protects exact names, identifiers, and values; dense retrieval covers paraphrases; parent expansion supports synthesis beyond one isolated passage.`
    );
  }
  if (input.aclStrategy) {
    lines.push(
      `- **Security evidence:** ACL strategy is ${input.aclStrategy}${input.permissionLeakageTarget !== undefined ? ` and maximum leakage is ${input.permissionLeakageTarget}` : ""}. ` +
      "**Decision effect:** authorization-aware pre-filtering is a hard eligibility condition, not a score bonus; any foundation or store without validated filtering is excluded."
    );
  }
  if (input.freshnessSlaMs !== undefined || input.updatesPerHour !== undefined) {
    lines.push(
      `- **Freshness evidence:** ${input.updatesPerHour ?? "unknown"} updates/hour and ${input.freshnessSlaMs ?? "unknown"} ms source-to-queryable SLA. ` +
      "**Decision effect:** incremental ingestion, immutable index versions, tombstones, cache-version keys, and atomic publication are mandatory; periodic full rebuilds alone cannot satisfy the requirement safely."
    );
  }
  if (input.documentCount !== undefined || input.totalPages !== undefined) {
    lines.push(
      `- **Scale evidence:** ${input.documentCount ?? "unknown"} documents and ${input.totalPages ?? "unknown"} pages; p95 ${input.p95Pages ?? "unknown"}, maximum ${input.maximumPages ?? "unknown"} pages/document. ` +
      "**Decision effect:** page volume sizes ingestion/index capacity, while document boundaries control versioning and ACL fan-out; " +
      (input.p95Pages !== undefined || input.maximumPages !== undefined
        ? "the supplied long-document tail supports child retrieval with bounded parent context."
        : "page-distribution-dependent decisions remain provisional until p95 and maximum pages are supplied.")
    );
  }
  if (input.retrievalTarget || input.groundednessTarget !== undefined) {
    lines.push(
      `- **Quality evidence:** ${input.retrievalTarget ?? "no explicit retrieval target"}; groundedness ≥ ${input.groundednessTarget ?? "unspecified"}. ` +
      "**Decision effect:** retrieve a broad lexical+dense pool, fuse it, rerank a bounded subset, preserve citations, and make these thresholds release gates rather than assuming the defaults work."
    );
  }
  return lines.length > 0 ? lines : [
    "- No decision-grade workload evidence beyond the minimum was supplied. The recommendation is therefore provisional; provide content, traffic, latency, reliability, deployment, and quality requirements before treating defaults as an implementation decision."
  ];
}

// Stage reasons for foundations whose request path is not chunk retrieval; any stage not
// listed here keeps the general reason below.
const foundationStageReasons: Record<string, Record<string, string>> = {
  "visual-document-rag": {
    "retrieve-candidates": "page images keep the layout, tables, and figures that text extraction loses, and filtering before top-k keeps inaccessible pages out of the candidate pool"
  },
  "full-context-rag": {
    "retrieve-candidates": "the corpus fits one prompt, so reading all of it removes the chance that retrieval misses the evidence",
    deduplicate: "a repeated source wastes prompt tokens on every question and can make one statement look better supported than it is",
    "pack-context": "an unchanged prefix is what lets the prompt cache absorb the cost of resending the corpus with each question"
  },
  "agentic-search-rag": {
    "retrieve-candidates": "the agent finds evidence by searching and reading the files themselves, so the limits on turns, files, and tokens are what bound latency and cost",
    deduplicate: "an agent often reads the same file range more than once; keeping one copy protects the context budget"
  }
};

function retrievalStageReason(
  stageId: string,
  context: { aclStrategy?: string; retrievalTarget?: number; groundednessTarget?: number }
): string {
  const reasons: Record<string, string> = {
    "authorize-query": `the ${context.aclStrategy ?? "declared"} authorization policy must narrow the searchable scope before any evidence is retrieved`,
    "normalize-query": "classification and normalization improve routing and lexical matching, but occur after authorization so normalization cannot broaden access",
    "retrieve-candidates": `${context.retrievalTarget !== undefined ? `the ${context.retrievalTarget} retrieval target` : "recall"} requires a wider candidate pool than the final context can hold; equal ACL filters keep lexical and dense branches security-equivalent`,
    "fuse-candidates": "RRF rewards evidence that ranks well across retrievers without assuming their raw scores are calibrated to the same scale",
    rerank: `${context.groundednessTarget !== undefined ? `the ${context.groundednessTarget} groundedness target` : "precision"} benefits from joint query-passage scoring, while limiting reranking to a bounded pool controls latency`,
    deduplicate: "overlapping children and two retrieval branches can repeat the same evidence; deduplication protects source diversity and context budget",
    "expand-context": "small child hits are precise retrieval units, but their parent sections restore definitions, qualifiers, table headers, and nearby evidence needed to answer safely",
    "pack-context": "a bounded evidence budget prevents unbounded latency and distraction while retaining rank, source diversity, and stable citation anchors"
  };
  return reasons[stageId] ?? "this stage preserves the selected retrieval policy while bounding quality, latency, and failure behavior";
}

function retrievalMethodReason(
  methodId: string,
  context: { aclStrategy?: string; queryTypes: string[]; retrievalTarget?: number }
): string {
  const reasons: Record<string, string> = {
    bm25: `the ${context.queryTypes.join("/") || "mixed"} workload can contain exact names, identifiers, headings, and table values that semantic similarity alone may miss`,
    "dense-vector": "semantic retrieval covers paraphrases and concept matches that do not share the source wording",
    "reciprocal-rank-fusion": "lexical and dense scores are not directly comparable, so rank fusion combines them without fragile cross-model score calibration",
    "metadata-filtered-retrieval": `the ${context.aclStrategy ?? "declared"} ACL strategy must be enforced before top-k so inaccessible chunks cannot displace permitted evidence or leak through citations`,
    "auto-merging": "precise child hits from long structured documents need bounded section context when multiple related children support the same answer",
    reranker: `${context.retrievalTarget !== undefined ? `meeting a ${context.retrievalTarget} retrieval target` : "high precision"} requires removing plausible-but-wrong candidates before context packing`
  };
  return reasons[methodId] ?? "it contributes a distinct retrieval responsibility selected by the compositional plan";
}

function embeddingScoreReason(dimensions: {
  modalityFit: number;
  languageCoverage: number;
  contextFit: number;
  throughputFit: number;
  privacyFit: number;
  licensingFit: number;
  storageFit: number;
} | undefined): string {
  if (!dimensions) return "No comparative score breakdown is available.";
  return `Score evidence: modality ${dimensions.modalityFit}, language ${dimensions.languageCoverage}, context ${dimensions.contextFit}, throughput ${dimensions.throughputFit}, privacy ${dimensions.privacyFit}, licensing ${dimensions.licensingFit}, storage ${dimensions.storageFit}.`;
}

function vectorStoreScoreReason(scoreBreakdown: {
  workloadFit: number;
  capabilityFit: number;
  operationalFit: number;
  costFit: number;
} | undefined): string {
  if (!scoreBreakdown) return "No comparative score breakdown is available.";
  return `Score evidence: workload ${scoreBreakdown.workloadFit} × 35%, capability ${scoreBreakdown.capabilityFit} × 30%, operations ${scoreBreakdown.operationalFit} × 25%, cost ${scoreBreakdown.costFit} × 10%.`;
}

function chunkingRationale(
  primary: ReturnType<typeof recommendChunkingConfiguration>["primary"],
  pages: { p95Pages?: number; maximumPages?: number }
): string[] {
  const child = primary.childSizeTokens;
  const parent = primary.parentSizeTokens;
  const overlapPercent = Math.round((primary.overlapTokens / Math.max(1, child)) * 100);
  const sizeLabel = parent !== undefined
    ? `${child}/${parent.toLocaleString("en-US")}/${primary.overlapTokens}`
    : `${child}/${primary.overlapTokens}`;
  const isParentChild = primary.id === "parent-child";
  const longDocumentEvidence = pages.p95Pages !== undefined || pages.maximumPages !== undefined
    ? `The supplied long-document tail reaches p95 ${pages.p95Pages ?? "unknown"} and maximum ${pages.maximumPages ?? "unknown"} pages. `
    : "Page-distribution evidence was not supplied, so its long-document benefit remains provisional. ";
  return [
    (isParentChild
      ? "Why parent-child won: the selected retrieval plan expands child hits into parent context and the corpus has stable page/section structure. "
      : `Why ${primary.name} won: it ranked first against the supplied formats, modalities, document structure, retrieval plan, and answer granularity. `) +
      longDocumentEvidence +
      (isParentChild
        ? "Small children improve passage-level recall and citation precision; bounded parents restore the surrounding section without indexing every large section as one imprecise vector."
        : `Its boundary policy matches how this corpus must be split: ${primary.boundaryPolicy}`),
    `How ${sizeLabel} is derived: ${primary.reasons.join(" ")} ` +
      (parent !== undefined ? `The parent is ${Math.round(parent / Math.max(1, child))} × ${child} = ${parent.toLocaleString("en-US")} tokens. ` : "") +
      `Overlap is ${overlapPercent}% × ${child} = ${primary.overlapTokens} tokens. ` +
      `${tuningRangeSentence(primary.tuningRange, child)} These are policy-derived starting values, not measured optima.`,
    "Why the alternatives ranked lower: " +
      (isParentChild
        ? "document-aware and layout-aware chunking preserve document boundaries but do not provide the same small-to-large retrieval path; page-based chunking makes page boundaries primary even when a paragraph or table crosses a page; recursive chunking is the robust fallback but uses less document structure. "
        : "they preserve different boundaries but scored lower against the supplied formats, document structure, retrieval plan, and answer granularity. ") +
      "Table and image records remain modality-specific side paths rather than forcing every text chunk through one modality strategy."
  ];
}

function tuningRangeSentence(tuningRange: { min: number; max: number }, child: number): string {
  const uncappedMin = Math.round(child * 0.75);
  const uncappedMax = Math.round(child * 1.25);
  const isUncapped = tuningRange.min === uncappedMin && tuningRange.max === uncappedMax;
  return isUncapped
    ? `The experiment range is ±25%, rounded to ${tuningRange.min}–${tuningRange.max}.`
    : `The experiment range is capped by policy limits to ${tuningRange.min}–${tuningRange.max}, narrower than an unconstrained ±25% (which would be ${uncappedMin}–${uncappedMax}).`;
}

function renderSelectedConfiguration(selections: SystemSelections | undefined): string[] {
  if (!selections) return [];
  const lines: string[] = ["", "## Selected configuration", ""];
  if (selections.chunking) {
    const primary = selections.chunking.primary;
    const parent = primary.parentSizeTokens ? ` with ${primary.parentSizeTokens}-token parents` : "";
    lines.push(`- Chunking: ${primary.name} at ${primary.childSizeTokens} tokens (overlap ${primary.overlapTokens})${parent}. ${primary.reasons[0] ?? ""}`);
  }
  const topEmbedding = selections.embedding?.recommendations[0];
  if (topEmbedding) {
    lines.push(`- Embedding family: ${topEmbedding.name}. ${topEmbedding.reasons[0] ?? ""}`);
  }
  if (selections.vectorStore && selections.vectorStore.recommendations.length > 0) {
    const names = selections.vectorStore.recommendations.slice(0, 3).map(({ name }) => name).join(", ");
    lines.push(`- Vector store shortlist: ${names}. Capability filtering preceded scoring; benchmark before committing.`);
  }
  if (selections.evaluation) {
    const advisoryCount = selections.evaluation.advisoryGates.length;
    lines.push(
      advisoryCount > 0
        ? `- Evaluation: ${advisoryCount} default advisory gates generated (no required targets supplied); see structuredContent selections.evaluation.`
        : `- Evaluation: release gates and monitors generated; see structuredContent selections.evaluation.`
    );
  }
  if (selections.omissions.length > 0) {
    lines.push(`- Omitted selections: ${selections.omissions.join(" | ")}`);
  }
  lines.push(`- ${selections.derivedInputs.length} derived input(s) recorded in structuredContent selections.derivedInputs — review the assumptions before implementing.`);
  lines.push("");
  return lines;
}

function componentLine(component: PlannedComponent): string {
  const consequences = component.implementationConsequences.slice(0, 2).join(" ");
  return `- **${component.name}** (${component.layer}) — ${component.reasons.join(" ")}${consequences ? ` Implementation consequence: ${consequences}` : ""}`;
}

function dimensionLine(name: string, dimension: ScoreDimension): string {
  return `- **${dimensionLabels[name] ?? name}: ${dimension.score}/100** (weighted ${dimension.weightedScore.toFixed(2)}) — ${dimension.explanations.join(" ")}`;
}

function alternativeLine(
  alternative: FoundationCandidateEvaluation,
  selected: FoundationCandidateEvaluation | undefined,
  name: string | undefined
): string {
  const gap = selected?.totalScore !== undefined && alternative.totalScore !== undefined
    ? selected.totalScore - alternative.totalScore
    : undefined;
  const explanations = alternative.dimensions
    ? [
        ...alternative.dimensions.qualityFit.explanations,
        ...alternative.dimensions.operationalBurden.explanations,
        ...alternative.dimensions.latency.explanations
      ].join(" ")
    : "It passed hard constraints but lacks complete comparative scoring.";
  return `- **${name ?? alternative.componentId}**${score(alternative)}${gap !== undefined ? `, ${gap.toFixed(2)} points behind the recommendation` : ""} — ${explanations}`;
}

function score(evaluation: FoundationCandidateEvaluation | undefined): string {
  return evaluation?.totalScore === undefined ? "" : ` (score ${evaluation.totalScore.toFixed(2)}/100)`;
}

function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

function relevantModalityGuideIds(
  formats: string[],
  modalities: string[],
  processors: KnowledgeBase["documentProcessors"]
): Set<string> {
  const ids = new Set<string>();
  if (formats.length > 0 || modalities.includes("text")) ids.add("pages-paragraphs");
  if (
    modalities.includes("table") || formats.some((format) => ["pdf", "scanned_pdf", "spreadsheet", "csv", "financial_report"].includes(format)) ||
    processors.some(({ tableHandling }) => tableHandling.length > 0)
  ) ids.add("tables");
  if (
    modalities.some((modality) => ["image", "multimodal"].includes(modality)) ||
    formats.some((format) => ["pdf", "scanned_pdf", "image", "slide_deck"].includes(format)) ||
    processors.some(({ imageHandling }) => imageHandling.length > 0)
  ) ids.add("images");
  if (modalities.some((modality) => ["audio", "video"].includes(modality))) ids.add("audio-video");
  if (formats.some((format) => ["api_json", "xml"].includes(format))) ids.add("structured-records");
  if (formats.some((format) => ["code", "jupyter_notebook"].includes(format))) ids.add("code");
  return ids;
}

function embeddingModalities(modalities: string[]): string[] {
  return [...new Set(modalities.map((modality) => {
    if (modality === "code") return "code";
    if (["image", "audio", "video", "multimodal"].includes(modality)) return "multimodal";
    return "text";
  }))];
}

function renderFeasibilityWarnings(warnings: FeasibilityWarning[]): string[] {
  if (warnings.length === 0) return [];
  return [
    "## Feasibility warnings",
    "",
    "These targets are consistent with each other but hard or impossible to meet or to demonstrate. They do not block the design.",
    "",
    ...warnings.map(({ severity, message, suggestion }) => `- **${severity === "high-risk" ? "High risk" : "Caution"}:** ${message} ${suggestion}`),
    ""
  ];
}
