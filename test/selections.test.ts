import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { buildSystemSelections, deriveSelectorInputs } from "../src/core/selections.js";

const fintechWorkload = {
  corpus: {
    documentCount: { strength: "required" as const, value: 120_000 },
    averagePagesPerDocument: { strength: "context" as const, value: 12 },
    formats: { strength: "required" as const, value: ["pdf", "html"] },
    modalities: { strength: "context" as const, value: ["text", "table"] },
    languages: { strength: "required" as const, value: ["en", "de"] },
    queryTypes: { strength: "context" as const, value: ["fact-lookup", "cross-document-synthesis"] }
  },
  ingestion: {
    updatesPerHour: { strength: "context" as const, value: 200 }
  },
  security: {
    aclStrategy: { strength: "required" as const, value: "document-filter" as const },
    piiClassification: { strength: "required" as const, value: "confirmed" as const }
  },
  traffic: {
    averageQps: { strength: "context" as const, value: 20 },
    peakQps: { strength: "context" as const, value: 60 }
  },
  operational: {
    costSensitivity: { strength: "context" as const, value: "high" as const },
    businessCritical: { strength: "context" as const, value: true }
  }
};

test("deriveSelectorInputs derives structure, granularity, counts, and capability requirements", () => {
  const derived = deriveSelectorInputs(fintechWorkload, ["hybrid-rag", "permissioned-rag"]);

  assert.equal(derived.chunking.documentStructure, "headings");
  assert.equal(derived.chunking.answerGranularity, "section");
  assert.deepEqual(derived.chunking.formats, ["pdf", "html"]);
  assert.equal(derived.chunking.averageDocumentTokens, 6000);

  assert.deepEqual(derived.embedding.languages, ["en", "de"]);
  assert.equal(derived.embedding.multilingualRequired, true);
  assert.equal(derived.embedding.privacy, "no-external-processing");
  assert.equal(derived.embedding.ingestionDocumentsPerHour, 200);
  assert.equal(derived.embedding.costSensitivity, "high");

  assert.equal(derived.vectorStore.vectorCount, 120_000 * 12 * 2);
  assert.equal(derived.vectorStore.dimensions, 1024);
  assert.equal(derived.vectorStore.metadataFiltering, "required");
  assert.equal(derived.vectorStore.hybridSearch, "required");
  assert.equal(derived.vectorStore.backupRequired, true);
  assert.equal(derived.vectorStore.averageQps, 20);

  for (const entry of derived.derivedInputs) {
    assert.ok(entry.selector && entry.field && entry.derivedFrom && entry.rationale, `incomplete derivation record: ${JSON.stringify(entry)}`);
  }
  const derivedFields = derived.derivedInputs.map(({ selector, field }) => `${selector}.${field}`);
  for (const expected of [
    "chunking.documentStructure", "chunking.answerGranularity", "chunking.averageDocumentTokens",
    "embedding.multilingualRequired", "embedding.privacy",
    "vectorStore.vectorCount", "vectorStore.dimensions", "vectorStore.metadataFiltering",
    "vectorStore.hybridSearch", "vectorStore.backupRequired"
  ]) {
    assert.ok(derivedFields.includes(expected), `missing derivation record for ${expected}`);
  }
  assert.ok(!derivedFields.includes("chunking.formats"), "pass-through values must not be recorded as derived");
});

test("deriveSelectorInputs omits what it cannot derive and stays quiet about it", () => {
  const minimal = {
    corpus: { documentCount: { strength: "context" as const, value: 5000 } },
    security: { aclStrategy: { strength: "required" as const, value: "none" as const } }
  };
  const derived = deriveSelectorInputs(minimal, []);
  assert.equal(derived.chunking.averageDocumentTokens, undefined);
  assert.equal(derived.embedding.privacy, undefined);
  assert.equal(derived.vectorStore.vectorCount, 5000 * 20);
  assert.equal(derived.vectorStore.hybridSearch, "preferred");
  assert.equal(derived.vectorStore.metadataFiltering, "preferred");
  assert.equal(derived.vectorStore.deploymentRequired, undefined);
});

test("buildSystemSelections returns all four selections with reasoning for a complete workload", () => {
  const selections = buildSystemSelections(fintechWorkload, ["hybrid-rag", "permissioned-rag"], loadKnowledgeBase());
  assert.ok(selections.chunking, "missing chunking selection");
  assert.ok(selections.chunking.primary.childSizeTokens > 0);
  assert.ok(selections.chunking.primary.overlapTokens > 0);
  assert.ok(selections.embedding, "missing embedding selection");
  assert.ok(selections.embedding.recommendations.some(({ eligible }) => eligible));
  assert.ok(selections.vectorStore, "missing vector store selection");
  assert.ok(selections.vectorStore.recommendations.length > 0);
  assert.ok(selections.evaluation, "missing evaluation selection");
  assert.deepEqual(selections.omissions, []);
  assert.ok(selections.derivedInputs.length > 0);
});

test("a selector failure degrades to an omission, never an exception", () => {
  const kb = loadKnowledgeBase();
  const broken = structuredClone(kb);
  (broken as { vectorDatabases: unknown }).vectorDatabases = null; // forces recommendVectorStore to throw
  const selections = buildSystemSelections(fintechWorkload, ["hybrid-rag"], broken);
  assert.equal(selections.vectorStore, undefined);
  assert.ok(selections.omissions.some((entry) => entry.includes("vectorStore")));
  assert.ok(selections.chunking, "unaffected selectors still run");
});
