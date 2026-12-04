import type { EmbeddingOption, KnowledgeBase } from "../../schemas/knowledge.js";

export type EmbeddingConfigurationInput = {
  modalities?: string[];
  languages?: string[];
  multilingualRequired?: boolean;
  localOnly?: boolean;
  privacy?: "standard" | "no-external-processing";
  maxInputTokens?: number;
  targetDimensions?: number;
  ingestionDocumentsPerHour?: number;
  storageSensitivity?: "low" | "medium" | "high";
  costSensitivity?: "low" | "medium" | "high";
  throughputPriority?: "low" | "medium" | "high";
  commercialUseRequired?: boolean;
  retrievalStrategy?: string[];
};

export type EmbeddingCandidate = {
  id: string;
  name: string;
  eligible: boolean;
  exclusionReasons: string[];
  score?: number;
  dimensions?: {
    modalityFit: number;
    languageCoverage: number;
    contextFit: number;
    throughputFit: number;
    privacyFit: number;
    licensingFit: number;
    storageFit: number;
    costFit: number;
  };
  reasons: string[];
};

export function recommendEmbeddingConfiguration(input: EmbeddingConfigurationInput, kb: KnowledgeBase) {
  const rawModalities = normalize(input.modalities);
  const tableAsText = rawModalities.includes("table");
  const modalities = [...new Set(rawModalities.map((modality) => (modality === "table" ? "text" : modality)))];
  const languageRequired = input.multilingualRequired || (input.languages?.length ?? 0) > 1;
  const candidates = kb.embeddingOptions.map((option): EmbeddingCandidate => {
    const exclusionReasons: string[] = [];
    if ((input.localOnly || input.privacy === "no-external-processing") && option.localSupport === "no") {
      exclusionReasons.push("Hosted-only embedding options cannot satisfy mandatory local or no-external-processing requirements.");
    }
    if (modalities.length > 0 && !modalities.every((modality) => option.modality.includes(modality as never) || option.modality.includes("multimodal"))) {
      exclusionReasons.push(`Does not cover every required modality: ${modalities.join(", ")}.`);
    }
    if (languageRequired && option.multilingualSupport === "no") {
      exclusionReasons.push("Does not support the required multilingual workload.");
    }
    if (exclusionReasons.length > 0) {
      return { id: option.id, name: option.name, eligible: false, exclusionReasons, reasons: [] };
    }

    const dimensions = scoreDimensions(option, input, modalities, languageRequired);
    // Cost takes a tenth of the score. With no stated cost sensitivity every option scores the
    // same on cost, so the order of the other dimensions is unchanged.
    const score = round(
      (dimensions.modalityFit * 0.25 +
      dimensions.languageCoverage * 0.15 +
      dimensions.contextFit * 0.15 +
      dimensions.throughputFit * 0.1 +
      dimensions.privacyFit * 0.15 +
      dimensions.licensingFit * 0.05 +
      dimensions.storageFit * 0.15) * 0.9 +
      dimensions.costFit * 0.1
    );
    const reasons = candidateReasons(option, input, modalities, languageRequired);
    // No embedding family natively declares a "table" modality in the knowledge base
    // (see EmbeddingOptionSchema's modality enum), so multimodal families are the only
    // ones that could plausibly represent tables natively; only text-only families are
    // truly serializing table content into text.
    if (tableAsText && !option.modality.includes("multimodal")) {
      reasons.push("Table content is embedded as serialized text.");
    }
    return {
      id: option.id,
      name: option.name,
      eligible: true,
      exclusionReasons: [],
      score,
      dimensions,
      reasons
    };
  });
  // Multilingual support is a requirement, not a preference: when several languages are required,
  // every family with full support ranks above those with partial support, whatever cost or storage
  // preferences add to a partial family's score.
  const languageRank = (id: string) => {
    const support = kb.embeddingOptions.find((option) => option.id === id)?.multilingualSupport;
    return languageRequired && support !== "yes" ? 1 : 0;
  };
  const eligible = candidates
    .filter((candidate) => candidate.eligible)
    .sort((left, right) =>
      languageRank(left.id) - languageRank(right.id) ||
      (right.score ?? 0) - (left.score ?? 0) ||
      embeddingPriority(left.id) - embeddingPriority(right.id));

  return {
    recommendations: eligible.slice(0, 5),
    excluded: candidates.filter((candidate) => !candidate.eligible),
    assumptions: modalities.length === 0
      ? ["No modality was supplied, so general-purpose text embedding families receive the default quality prior."]
      : [],
    indexVersioning: [
      "Persist embedding family, exact model or catalog ID, output dimensions, normalization, and preprocessing version with every index.",
      "Never mix vectors from different embedding versions in one logical collection without an explicit compatibility evaluation."
    ],
    migrationPlan: [
      "Build a parallel index for the candidate embedding version.",
      "Backfill stable source and chunk IDs, then compare retrieval and answer metrics against the current index.",
      "Shadow or canary queries before switching the read alias; retain rollback until the old index can be safely retired."
    ],
    catalogDecision: "Core results recommend provider-neutral embedding families. Use the optional, separately versioned provider catalog when it supplies an eligible exact model; otherwise the calling LLM must research current models, select and pin one that implements the recommended family, and record its evidence and rationale before evaluation. Do not retain an existing model solely because the MCP did not name a product."
  };
}

function scoreDimensions(
  option: EmbeddingOption,
  input: EmbeddingConfigurationInput,
  modalities: string[],
  languageRequired: boolean
) {
  // General-purpose text families get the default prior; when several languages are required, the
  // family built for multilingual retrieval is a default choice too.
  const priorFamilies = ["hosted-general-text", "local-small-text", "hosted-large-api", ...(languageRequired ? ["dedicated-multilingual"] : [])];
  const defaultTextPrior = modalities.length === 0 && option.modality.includes("text")
    ? priorFamilies.includes(option.id) ? 95 : 72
    : 0;
  // Page-image retrieval needs a family that embeds whole pages as images.
  const pageImageFamily = embedsPageImages(option, input);
  const modalityFit = pageImageFamily ? 100 : modalities.length === 0
    ? defaultTextPrior
    : modalities.every((modality) => option.modality.includes(modality as never) || option.modality.includes("multimodal")) ? 95 : 30;
  // When several languages are required, partial support means only some models in the family
  // cover them, so it scores well below full support.
  const languageCoverage = languageRequired
    ? option.multilingualSupport === "partial" ? 40 : supportScore(option.multilingualSupport)
    : option.multilingualSupport === "yes" ? 80 : 70;
  const contextFit = (input.maxInputTokens ?? 0) > 8000
    ? option.id === "long-context-text" || /longer inputs|long documents/i.test(option.contextNotes) ? 95 : 55
    : 75;
  const throughputFit = (input.ingestionDocumentsPerHour ?? 0) > 10000 || input.throughputPriority === "high"
    ? /small|binary|sparse/i.test(option.id) ? 90 : /large|multimodal|long-context/i.test(option.id) ? 45 : 65
    : 75;
  const privacyFit = input.localOnly || input.privacy === "no-external-processing"
    ? supportScore(option.localSupport)
    // With no privacy requirement, local execution is not an advantage: every option scores the same.
    : 75;
  const licensingFit = input.commercialUseRequired && nonCommercialRisk(option)
    ? 40
    : /provider terms|data retention|data-use/i.test(option.licenseNotes) ? 55 : 75;
  const storageFit = input.storageSensitivity === "high"
    ? /binary|matryoshka|lower dimensional|sparse/i.test(`${option.id} ${option.dimensionNotes}`) ? 95 : 50
    : input.targetDimensions && /configurable|nested dimensions/i.test(option.dimensionNotes) ? 90 : 70;
  const costFit = embeddingCostFit(option, input.costSensitivity);
  return { modalityFit, languageCoverage, contextFit, throughputFit, privacyFit, licensingFit, storageFit, costFit };
}

const costLevelScore = { low: 95, medium: 70, high: 40 } as const;
const neutralCostFit = 75;

function embeddingCostFit(option: EmbeddingOption, sensitivity: EmbeddingConfigurationInput["costSensitivity"]): number {
  const { indexing, query, infra } = option.costProfile;
  const base = (costLevelScore[indexing] + costLevelScore[query] + costLevelScore[infra]) / 3;
  if (sensitivity === "high") return base;
  if (sensitivity === "medium") return (base + neutralCostFit) / 2;
  return neutralCostFit;
}

function nonCommercialRisk(option: EmbeddingOption): boolean {
  return /non-commercial/i.test(option.licenseNotes);
}

function candidateReasons(
  option: EmbeddingOption,
  input: EmbeddingConfigurationInput,
  modalities: string[],
  languageRequired: boolean
): string[] {
  const reasons = [modalities.length === 0 ? "Receives the provider-neutral general-text prior." : `Covers required modalities: ${modalities.join(", ")}.`];
  if (languageRequired) {
    reasons.push(option.multilingualSupport === "partial"
      ? "Multilingual support is partial: confirm the chosen model covers every required language."
      : `Multilingual support is ${option.multilingualSupport}.`);
  }
  if (input.costSensitivity === "high" || input.costSensitivity === "medium") {
    const { indexing, query, infra } = option.costProfile;
    reasons.push(`Cost is scored from indexing ${indexing}, query ${query}, and infrastructure ${infra} cost.`);
  }
  if (input.commercialUseRequired && nonCommercialRisk(option)) {
    reasons.push("Some models in this family are licensed for non-commercial use only; choose a commercially licensed one.");
  }
  if (input.localOnly || input.privacy === "no-external-processing") reasons.push(`Local support is ${option.localSupport}.`);
  if (input.storageSensitivity === "high") reasons.push("Storage impact is scored from dimension and quantization guidance.");
  if (embedsPageImages(option, input)) reasons.push("The design retrieves page images, and this family embeds whole pages as images.");
  return reasons;
}

function embedsPageImages(option: EmbeddingOption, input: EmbeddingConfigurationInput): boolean {
  return option.id === "visual-document-embedding" && normalize(input.retrievalStrategy).includes("page-image-retrieval");
}

function supportScore(value: "yes" | "partial" | "no" | "unknown"): number {
  return value === "yes" ? 95 : value === "partial" ? 65 : value === "unknown" ? 45 : 0;
}

function embeddingPriority(id: string): number {
  const order = ["hosted-general-text", "local-small-text", "hosted-large-api", "dedicated-multilingual", "code-embedding", "multimodal-embedding", "image-only"];
  const rank = order.indexOf(id);
  return rank === -1 ? order.length : rank;
}

function normalize(values: string[] | undefined): string[] {
  return (values ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
