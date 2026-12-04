import type { KnowledgeBase } from "../../schemas/knowledge.js";

export type SearchResult = {
  category: string;
  id: string;
  name: string;
  score: number;
  summary: string;
};

// Matching is by word after light stemming, so "rank" does not match inside "frank" and "fine-tune"
// matches "fine-tuning". A term found in an entry's ID or name counts three times, in its summary
// twice, and in the rest of its text once, so an entry about the query ranks above one that merely
// mentions its words. Each term is also weighted by how rare it is across the knowledge base, so a
// common word such as "vector" counts for less than a distinctive one such as "postgres". An entry
// whose ID or name holds every query term gets a further bonus.
const nameWeight = 3;
const summaryWeight = 2;
const allTermsBonus = 5;

type Entry = {
  category: string;
  id: string;
  name: string;
  summary: string;
  title: Map<string, number>;
  lead: Map<string, number>;
  body: Map<string, number>;
};

export function searchKnowledge(kb: KnowledgeBase, query: string, category?: string, limit = 10): SearchResult[] {
  const terms = [...new Set(words(query).filter((term) => !stopWords.has(term)).map(stem))];

  const entries: Entry[] = [];

  const add = (rowCategory: string, id: string, name: string, summary: string, text: string) => {
    if (category && category !== rowCategory) return;
    entries.push({
      category: rowCategory, id, name, summary, title: counts(`${id} ${name}`), lead: counts(summary), body: counts(text)
    });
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

  const weight = new Map(terms.map((term) => {
    const documents = entries.filter(({ title, lead, body }) => hits(title, term) + hits(lead, term) + hits(body, term) > 0).length;
    return [term, Math.log(1 + entries.length / Math.max(documents, 1))];
  }));
  const rows: SearchResult[] = [];
  for (const { category: rowCategory, id, name, summary, title, lead, body } of entries) {
    const raw = terms.length === 0
      ? 1
      : terms.reduce((total, term) =>
        total + (hits(title, term) * nameWeight + hits(lead, term) * summaryWeight + hits(body, term)) * (weight.get(term) ?? 1), 0) +
        (terms.length > 1 && terms.every((term) => hits(title, term) > 0) ? allTermsBonus : 0);
    const score = Math.round(raw * 10) / 10;
    if (score > 0) rows.push({ category: rowCategory, id, name, score, summary });
  }

  // Some IDs appear in more than one section (a RAG pattern and the architecture component built
  // from it); list each ID once, under its highest-scoring section.
  const seen = new Set<string>();
  return rows
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .filter(({ id }) => !seen.has(id) && Boolean(seen.add(id)))
    .slice(0, limit);
}

const stopWords = new Set(["a", "an", "and", "for", "in", "of", "on", "or", "the", "to", "with"]);

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9@.]+|\.(?![a-z0-9])/).filter(Boolean);
}

// Light suffix stripping so that plural and verb forms of a word match each other.
function stem(word: string): string {
  if (word.length <= 4) return word;
  return word.replace(/(ings|ing|ies|ied|es|ed|s|e)$/, "");
}

// A term matches a word with the same stem, or a longer word that starts with it ("postgres" matches
// "postgresql"). Prefix matching needs at least five characters, so "late" does not match "latency".
function hits(wordCounts: Map<string, number>, term: string): number {
  if (term.length < 5) return wordCounts.get(term) ?? 0;
  let total = 0;
  for (const [word, count] of wordCounts) if (word.startsWith(term)) total += count;
  return total;
}

function counts(text: string): Map<string, number> {
  const result = new Map<string, number>();
  for (const word of words(text)) {
    const key = stem(word);
    result.set(key, (result.get(key) ?? 0) + 1);
  }
  return result;
}
