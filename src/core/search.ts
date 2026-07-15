import type { KnowledgeBase } from "../../schemas/knowledge.js";

export type SearchResult = {
  category: string;
  id: string;
  name: string;
  score: number;
  summary: string;
};

export function searchKnowledge(kb: KnowledgeBase, query: string, category?: string, limit = 10): SearchResult[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter(Boolean);

  const rows: SearchResult[] = [];

  const add = (rowCategory: string, id: string, name: string, summary: string, text: string) => {
    if (category && category !== rowCategory) return;
    const haystack = `${name} ${summary} ${text}`.toLowerCase();
    const score = terms.length === 0 ? 1 : terms.reduce((total, term) => total + occurrences(haystack, term), 0);
    if (score > 0) {
      rows.push({ category: rowCategory, id, name, score, summary });
    }
  };

  for (const item of kb.ragPatterns) {
    add("ragPatterns", item.id, item.name, item.summary, [
      item.decisionGuidance,
      ...item.goodFor,
      ...item.badFor,
      ...item.strengths,
      ...item.weaknesses,
      ...item.failureModes
    ].join(" "));
  }

  for (const item of kb.chunkingStrategies) {
    add("chunkingStrategies", item.id, item.name, item.summary, [
      ...item.idealContent,
      ...item.advantages,
      ...item.disadvantages,
      ...item.failureModes
    ].join(" "));
  }

  for (const item of kb.documentProcessors) {
    add("documentProcessors", item.format, item.format, item.summary, [
      ...item.parserGuidance,
      ...item.metadataToPreserve,
      ...item.commonFailures
    ].join(" "));
  }

  for (const item of kb.problemGuides) {
    add("problemGuides", item.id, item.symptom, item.symptom, [
      ...item.likelyCauses,
      ...item.diagnostics,
      ...item.fixes,
      ...item.metrics
    ].join(" "));
  }

  for (const item of kb.retrievalMethods) {
    add("retrievalMethods", item.id, item.name, item.summary, [
      ...item.bestFor,
      ...item.poorFitFor,
      ...item.requiredComponents,
      ...item.tuningKnobs,
      ...item.failureModes
    ].join(" "));
  }

  for (const item of kb.embeddingOptions) {
    add("embeddingOptions", item.id, item.name, item.summary, [
      ...item.modality,
      item.licenseNotes,
      item.dimensionNotes,
      item.contextNotes,
      item.hardwareNotes,
      ...item.bestFor,
      ...item.cautions
    ].join(" "));
  }

  for (const item of kb.vectorDatabases) {
    add("vectorDatabases", item.id, item.name, item.summary, [
      ...item.deployment,
      ...item.bestFor,
      ...item.cautions,
      ...item.operationsNotes
    ].join(" "));
  }

  for (const item of kb.evaluationMetrics) {
    add("evaluationMetrics", item.id, item.name, item.summary, [
      item.measures,
      ...item.requires,
      ...item.bestFor,
      ...item.misleadingWhen
    ].join(" "));
  }

  for (const item of kb.scaleBands) {
    add("scaleBands", item.id, item.name, item.name, [
      ...item.recommendedArchitecture,
      ...item.infrastructure,
      ...item.retrievalDefaults,
      ...item.operationalRisks,
      ...item.upgradeTriggers
    ].join(" "));
  }

  for (const item of kb.modalityGuides) {
    add("modalityGuides", item.id, item.name, item.summary, [
      ...item.extractionSteps,
      ...item.metadataToPreserve,
      ...item.indexingOptions,
      ...item.retrievalGuidance,
      ...item.commonFailures
    ].join(" "));
  }

  for (const item of kb.vocabularies) {
    add("vocabularies", item.id, item.id, item.description, item.values.flatMap((value) => [value.id, ...value.aliases]).join(" "));
  }

  for (const item of kb.architectureComponents) {
    add("architectureComponents", item.id, item.name, item.name, [
      item.layer,
      item.classification,
      ...item.responsibilities,
      ...item.sourcePatternIds,
      ...item.implementationConsequences
    ].join(" "));
  }

  for (const item of kb.taskIntentProfiles) {
    add("taskIntentProfiles", item.id, item.id, `Task capability profile for ${item.id}.`, [
      ...item.plainLanguageSignals.map(({ pattern }) => pattern),
      ...Object.values(item.requiredCapabilities).flat(),
      ...Object.values(item.preferredCapabilities).flat(),
      ...Object.values(item.unsuitableFamilies).flatMap((families) => families.flatMap(({ family, reason }) => [family, reason]))
    ].join(" "));
  }

  return rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}

function occurrences(text: string, term: string): number {
  let count = 0;
  let index = text.indexOf(term);
  while (index !== -1) {
    count += 1;
    index = text.indexOf(term, index + term.length);
  }
  return count;
}
