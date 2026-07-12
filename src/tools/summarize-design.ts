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
import { analyzeWorkloadSpecification } from "../core/specification.js";
import { recommendVectorStore } from "../core/vector-databases.js";

type DesignResult = {
  architecture: CompositionalArchitecturePlan;
  blueprint: ImplementationBlueprint;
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
  const { architecture, blueprint } = result;
  const analysis = analyzeWorkloadSpecification(workload, knowledgeBase);
  const specification = analysis.normalized;
  const formats = knownValue(specification.corpus?.formats) ?? [];
  const providedModalities = knownValue(specification.corpus?.modalities) ?? [];
  const modalities = providedModalities.length > 0 ? providedModalities : (formats.length > 0 ? ["text"] : []);
  const languages = knownValue(specification.corpus?.languages) ?? [];
  const chunking = recommendChunkingConfiguration({
    formats,
    modalities: embeddingModalities(providedModalities),
    documentStructure: formats.some((format) => format === "pdf" || format === "scanned_pdf") ? "pages" : undefined,
    averageDocumentTokens: knownValue(specification.corpus?.averageDocumentTokens),
    maximumDocumentTokens: knownValue(specification.corpus?.maximumDocumentTokens),
    retrievalStrategy: architecture.retrievalPlan.map(({ id }) => id)
  }, knowledgeBase);
  const embedding = recommendEmbeddingConfiguration({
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
  const tokenDerivedVectorCount = derivedVectorCount(
    knownValue(specification.corpus?.totalTokens), chunking.primary.childSizeTokens
  );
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
  const capacityFloor = documentCount === undefined && totalPages === undefined
    ? undefined
    : Math.max(documentCount ?? 0, totalPages ?? 0);
  const vectorCount = suppliedVectorCount ?? tokenDerivedVectorCount ?? capacityFloor;
  const vectorCountBasis = suppliedVectorCount !== undefined
    ? "caller-supplied estimated chunk count"
    : tokenDerivedVectorCount !== undefined
      ? "total tokens divided by the proposed child chunk size"
      : suppliedTotalPages !== undefined
        ? "a conservative floor of one vector per document or supplied page, whichever is larger"
        : averagePages !== undefined
          ? "average pages per document multiplied by document count"
          : p95Pages !== undefined
            ? "p95 pages per document multiplied by document count as a conservative planning estimate"
            : maximumPages !== undefined
              ? "maximum pages per document multiplied by document count as a worst-case planning bound"
              : capacityFloor !== undefined
                ? "a conservative floor of one vector per document"
        : undefined;
  const deployment = (knownValue(specification.operational?.deploymentPreference) ?? [])
    .filter((target) => target !== "hybrid");
  const vectorStores = recommendVectorStore({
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
  const evaluation = buildRagEvaluationPlanFromAnalysis(analysis, architecture);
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

  if (architecture.mandatory.length > 0) {
    lines.push("", "## Mandatory controls", "");
    for (const component of architecture.mandatory) lines.push(componentLine(component));
  }

  lines.push("", "## Selected supporting components", "");
  for (const component of architecture.recommended.filter(({ layer }) => layer !== "retrieval-foundation")) {
    lines.push(componentLine(component));
  }

  lines.push("", "## Request-time implementation path", "");
  for (const stage of blueprint.retrieval.stages) {
    const tuning = [
      stage.candidateCount !== undefined ? `${stage.candidateCount} candidates` : undefined,
      stage.timeoutMs !== undefined ? `${stage.timeoutMs} ms timeout` : undefined
    ].filter(Boolean).join(", ");
    lines.push(`${stage.order}. **${stage.id}** — ${stage.action}${tuning ? ` (${tuning})` : ""}`);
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
  lines.push(
    "How the size is chosen: start from the answer granularity, cap it against embedding and generator context limits when supplied, clamp it to the curated strategy range, preserve semantic/layout boundaries, then benchmark the tuning candidates. The numerical default is a starting point, not an unmeasured optimum."
  );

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
  lines.push(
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
      `Tune: ${method.tuningKnobs.slice(0, 3).join("; ")}. Watch for: ${method.failureModes.slice(0, 2).join("; ")}.`
    );
  }
  const rerankingAlternatives = knowledgeBase.retrievalMethods.filter(({ id }) =>
    ["reranker", "late-interaction", "listwise-llm-rerank"].includes(id)
  );
  lines.push("Reranking decision:");
  for (const method of rerankingAlternatives) {
    const selected = architecture.retrievalPlan.some(({ id }) => id === method.id);
    lines.push(
      `- ${selected ? "**Selected**" : "Alternative"}: **${method.name}** — ${method.summary} ` +
      `Best for ${method.bestFor.slice(0, 3).join(", ")}; poor fit for ${method.poorFitFor.slice(0, 3).join(", ")}; latency impact ${method.latencyImpact}.`
    );
  }
  lines.push(
    "Cross-encoder reranking is the default here because it improves precision over a bounded fused candidate set without adopting the index/storage overhead of late interaction or the high latency and data-governance burden of LLM listwise reranking. Promote an alternative only if representative evaluation shows a material quality gain within latency, privacy, and cost guardrails."
  );

  lines.push("", "## Embedding-family selection", "");
  for (const [index, candidate] of embedding.recommendations.slice(0, 4).entries()) {
    const option = knowledgeBase.embeddingOptions.find(({ id }) => id === candidate.id);
    lines.push(
      `- ${index === 0 ? "**Primary**" : `Alternative ${index}`}: **${candidate.name}** (score ${candidate.score?.toFixed(2)}/100) — ` +
      `${candidate.reasons.join(" ")} ${option?.dimensionNotes ?? ""} ${option?.contextNotes ?? ""} ` +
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
    lines.push(
      `- ${index === 0 ? "**Primary**" : `Alternative ${index}`}: **${candidate.name}** (score ${candidate.score?.toFixed(2)}/100) — ` +
      `deployment ${candidate.deployment.join("/")}; metadata filtering ${candidate.metadataFiltering}; hybrid search ${candidate.hybridSearch}; quantization ${candidate.quantization}. ` +
      `Risks: ${candidate.operationalRisks.slice(0, 2).join("; ")}.`
    );
  }
  lines.push(`Portability: ${vectorStores.migrationGuidance.join(" ")}`);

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
    "The selected hybrid foundation scales by separating lexical and dense indexes, applying filters before top-k, bounding fusion/reranking candidates, partitioning by stable source hash, and allowing the indexes and workers to scale independently. Validate actual vector count, filter selectivity, concurrency, and latency before selecting the final deployment topology."
  );

  lines.push("", "## Evaluation and release gates", "");
  for (const target of evaluation.targets) {
    lines.push(
      `- **${target.concern}: ${target.metric}** ${target.operator} ${target.threshold} ${target.unit} (${target.gateType}).`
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

function derivedVectorCount(totalTokens: number | undefined, chunkTokens: number): number | undefined {
  return totalTokens === undefined ? undefined : Math.ceil(totalTokens / Math.max(1, chunkTokens));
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
