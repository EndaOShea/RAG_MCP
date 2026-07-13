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

  assert.equal(derived.vectorStore.vectorCount, 120_000 * 12);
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
  assert.equal(derived.vectorStore.vectorCount, 5000);
  assert.equal(derived.vectorStore.hybridSearch, "preferred");
  assert.equal(derived.vectorStore.metadataFiltering, "preferred");
  assert.equal(derived.vectorStore.deploymentRequired, undefined);
});

test("canonical vocabulary spellings derive the same inputs as their aliases", () => {
  const canonical = {
    corpus: {
      formats: { strength: "required" as const, value: ["html_markdown"] },
      queryTypes: { strength: "context" as const, value: ["synthesis"] }
    }
  };
  const derived = deriveSelectorInputs(canonical, []);
  assert.equal(derived.chunking.documentStructure, "headings");
  assert.equal(derived.chunking.answerGranularity, "section");

  const aliased = {
    corpus: {
      formats: { strength: "required" as const, value: ["html"] },
      queryTypes: { strength: "context" as const, value: ["summarization"] }
    }
  };
  const derivedFromAliases = deriveSelectorInputs(aliased, []);
  assert.equal(derivedFromAliases.chunking.documentStructure, "headings");
  assert.equal(derivedFromAliases.chunking.answerGranularity, "section");
});

test("the composed retrieval plan is passed to the chunking selector and recorded", () => {
  const derived = deriveSelectorInputs(fintechWorkload, ["hybrid-rag"], ["bm25", "auto-merging"]);
  assert.deepEqual(derived.chunking.retrievalStrategy, ["bm25", "auto-merging"]);
  assert.ok(derived.derivedInputs.some(({ selector, field }) => selector === "chunking" && field === "retrievalStrategy"));
});

test("hybrid vector-store capability follows the retrieval plan, not only the foundation id", () => {
  const derived = deriveSelectorInputs(
    fintechWorkload,
    ["multimodal-rag", "permissioned-rag"],
    ["dense-vector", "bm25", "reciprocal-rank-fusion", "metadata-filtered-retrieval"]
  );
  assert.equal(derived.vectorStore.hybridSearch, "required");
  const entry = derived.derivedInputs.find(({ selector, field }) => selector === "vectorStore" && field === "hybridSearch");
  assert.match(entry?.rationale ?? "", /combines lexical and dense retrieval/);
});

test("a hybrid deployment preference never empties the vector-store shortlist", () => {
  const workload = {
    ...fintechWorkload,
    operational: {
      ...fintechWorkload.operational,
      deploymentPreference: { strength: "preferred" as const, value: ["hybrid"] }
    }
  };
  const derived = deriveSelectorInputs(workload, []);
  assert.equal(derived.vectorStore.deploymentRequired, undefined, "hybrid alone must not become a deployment requirement");

  const selections = buildSystemSelections(workload, ["hybrid-rag"], loadKnowledgeBase());
  assert.ok(selections.vectorStore, "vector store selection missing");
  assert.ok(selections.vectorStore.recommendations.length > 0, "hybrid preference emptied the shortlist");
});

test("concrete deployment preferences are strengthened to requirements and recorded", () => {
  const workload = {
    ...fintechWorkload,
    operational: {
      ...fintechWorkload.operational,
      deploymentPreference: { strength: "preferred" as const, value: ["managed", "hybrid"] }
    }
  };
  const derived = deriveSelectorInputs(workload, []);
  assert.deepEqual(derived.vectorStore.deploymentRequired, ["managed"]);
  const entry = derived.derivedInputs.find(({ selector, field }) => selector === "vectorStore" && field === "deploymentRequired");
  assert.ok(entry, "deployment strengthening must be recorded as a derived input");
  assert.deepEqual(entry.value, ["managed"]);
  assert.equal(entry.derivedFrom, "operational.deploymentPreference");
});

test("buildSystemSelections normalizes alias spellings before deriving", () => {
  const aliased = {
    corpus: {
      documentCount: { strength: "required" as const, value: 5000 },
      formats: { strength: "required" as const, value: ["markdown"] },
      queryTypes: { strength: "context" as const, value: ["cross-document-synthesis"] }
    },
    operational: {
      deploymentPreference: { strength: "preferred" as const, value: ["saas"] }
    }
  };
  const selections = buildSystemSelections(aliased, [], loadKnowledgeBase());
  const granularity = selections.derivedInputs.find(({ selector, field }) => selector === "chunking" && field === "answerGranularity");
  assert.equal(granularity?.value, "section");
  const deployment = selections.derivedInputs.find(({ selector, field }) => selector === "vectorStore" && field === "deploymentRequired");
  assert.deepEqual(deployment?.value, ["managed"], "alias deployment target must normalize to its canonical id");
  assert.ok(selections.vectorStore && selections.vectorStore.recommendations.length > 0);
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

test("single-tenant tenancy alone does not force metadata filtering", () => {
  const workload = {
    security: {
      tenancyModel: { strength: "context" as const, value: "single-tenant" as const },
      aclStrategy: { strength: "required" as const, value: "none" as const }
    }
  };
  const derived = deriveSelectorInputs(workload, []);
  assert.equal(derived.vectorStore.metadataFiltering, "preferred");
});

test("multi-tenant tenancy still forces metadata filtering", () => {
  const workload = {
    security: {
      tenancyModel: { strength: "context" as const, value: "shared-schema" as const },
      aclStrategy: { strength: "required" as const, value: "none" as const }
    }
  };
  const derived = deriveSelectorInputs(workload, []);
  assert.equal(derived.vectorStore.metadataFiltering, "required");
});

test("default answer granularity is recorded as an assumption when queryTypes is absent", () => {
  const workload = { corpus: { documentCount: { strength: "context" as const, value: 100 } } };
  const derived = deriveSelectorInputs(workload, []);
  assert.equal(derived.chunking.answerGranularity, "paragraph");
  const entry = derived.derivedInputs.find(({ selector, field }) => selector === "chunking" && field === "answerGranularity");
  assert.ok(entry, "answerGranularity must be recorded");
  assert.equal(entry?.derivedFrom, "assumption");
});

test("answer granularity is attributed to corpus.queryTypes when queryTypes are actually supplied", () => {
  const workload = {
    corpus: { queryTypes: { strength: "context" as const, value: ["fact-lookup"] } }
  };
  const derived = deriveSelectorInputs(workload, []);
  assert.equal(derived.chunking.answerGranularity, "paragraph");
  const entry = derived.derivedInputs.find(({ selector, field }) => selector === "chunking" && field === "answerGranularity");
  assert.ok(entry, "answerGranularity must be recorded");
  assert.equal(entry?.derivedFrom, "corpus.queryTypes");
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
