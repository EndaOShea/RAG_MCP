import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEvaluationPlan,
  buildIngestionPipelineGuide,
  compareVectorDatabases,
  recommendEmbeddingModelType,
  recommendVectorDatabase
} from "../src/core/advisory.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";

test("vector database comparison returns selected database capabilities", () => {
  const result = compareVectorDatabases(loadKnowledgeBase(), ["qdrant", "pgvector"]);

  assert.deepEqual(
    result.databases.map((item) => item.id),
    ["pgvector", "qdrant"]
  );
  assert.ok(result.databases.every((item) => item.metadataFiltering));
  assert.ok(result.notes.some((item) => item.includes("metadata filtering")));
});

test("embedding model recommendation accounts for modality and local constraints", () => {
  const result = recommendEmbeddingModelType(
    {
      modalities: ["code"],
      localOnly: true,
      multilingual: false,
      constraints: ["low_cost"]
    },
    loadKnowledgeBase()
  );

  assert.equal(result.recommendations[0]?.id, "code-embedding");
  assert.ok(result.recommendations.some((item) => item.id === "local-small-text"));
});

test("vector database recommendation accounts for scale, filtering, and hybrid search", () => {
  const result = recommendVectorDatabase(
    {
      documentCount: 50000,
      needsMetadataFiltering: true,
      needsHybridSearch: true,
      deploymentPreference: "server"
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.id);
  assert.ok(ids.includes("qdrant") || ids.includes("elasticsearch-opensearch") || ids.includes("weaviate"));
  assert.ok(result.assumptions.length > 0);
});

test("evaluation plan includes quality, latency, cost, freshness, and permissions metrics", () => {
  const result = buildEvaluationPlan(
    {
      businessCritical: true,
      concerns: ["latency", "cost", "freshness", "permissions", "citations"]
    },
    loadKnowledgeBase()
  );

  const ids = result.metrics.map((item) => item.id);
  assert.ok(ids.includes("latency-p95"));
  assert.ok(ids.includes("cost-per-answer"));
  assert.ok(ids.includes("source-freshness"));
  assert.ok(ids.includes("permission-leakage-rate"));
  assert.ok(ids.includes("citation-coverage"));
});

test("ingestion pipeline guide combines processors, chunking, retrieval, and evaluation", () => {
  const result = buildIngestionPipelineGuide(
    {
      formats: ["docx", "chat_transcript"],
      contentTraits: ["permissions", "freshness"]
    },
    loadKnowledgeBase()
  );

  assert.ok(result.processors.some((item) => item.format === "docx"));
  assert.ok(result.processors.some((item) => item.format === "chat_transcript"));
  assert.ok(result.chunking.some((item) => item.id === "document-aware" || item.id === "sentence-window"));
  assert.ok(result.retrieval.some((item) => item.id === "metadata-filtered-retrieval"));
  assert.ok(result.evaluation.some((item) => item.id === "source-freshness"));
});

test("metrics and retrieval methods are tagged for selection", () => {
  const kb = loadKnowledgeBase();
  const untaggedMetrics = kb.evaluationMetrics.filter((m) => m.concernTags.length === 0).map((m) => m.id);
  const untaggedRetrieval = kb.retrievalMethods.filter((r) => r.traitTags.length === 0).map((r) => r.id);
  assert.deepEqual(untaggedMetrics, [], `untagged metrics: ${untaggedMetrics.join(", ")}`);
  assert.deepEqual(untaggedRetrieval, [], `untagged retrieval: ${untaggedRetrieval.join(", ")}`);
});

test("evaluation plan selects by concern tag, not a fixed id list", () => {
  const kb = loadKnowledgeBase();
  const plan = buildEvaluationPlan({ businessCritical: true, concerns: ["latency", "cost"] }, kb);
  const ids = plan.metrics.map((m) => m.id);
  assert.ok(ids.includes("faithfulness"));

  const expected = kb.evaluationMetrics
    .filter((m) => m.concernTags.some((t) => ["latency", "cost", "answer-quality", "retrieval-quality"].includes(t)))
    .map((m) => m.id);
  for (const id of expected) assert.ok(ids.includes(id), `missing ${id}`);
});

test("ingestion retrieval selection uses trait tags", () => {
  const kb = loadKnowledgeBase();
  const result = buildIngestionPipelineGuide({ contentTraits: ["exact_terms"] }, kb);
  const expected = kb.retrievalMethods
    .filter((m) => m.id === "dense-vector" || m.id === "bm25" || m.traitTags.includes("exact_terms"))
    .map((m) => m.id);
  const ids = result.retrieval.map((m) => m.id);
  for (const id of expected) assert.ok(ids.includes(id), `missing ${id}`);
});

test("structural-units workload gives BM25 lexical trait-matching credit", () => {
  const kb = loadKnowledgeBase();
  const bm25 = kb.retrievalMethods.find((m) => m.id === "bm25");
  assert.ok(bm25, "bm25 retrieval method is present");
  assert.ok(
    bm25.traitTags.includes("structural-units"),
    "bm25 declares the structural-units trait tag"
  );

  const result = buildIngestionPipelineGuide({ contentTraits: ["structural-units"] }, kb);
  const ids = result.retrieval.map((m) => m.id);
  const expected = kb.retrievalMethods
    .filter((m) => m.id === "dense-vector" || m.id === "bm25" || m.traitTags.includes("structural-units"))
    .map((m) => m.id);
  for (const id of expected) assert.ok(ids.includes(id), `missing ${id}`);
  assert.ok(ids.includes("bm25"), "structural-units workload selects the lexical BM25 method");
});

test("high cost sensitivity demotes high-infra databases", () => {
  const kb = loadKnowledgeBase();
  const neutral = recommendVectorDatabase({ documentCount: 5000 }, kb).recommendations.map((r) => r.id);
  const costAverse = recommendVectorDatabase(
    { documentCount: 5000, costSensitivity: "high" },
    kb
  ).recommendations.map((r) => r.id);
  assert.ok(costAverse.includes("faiss") || costAverse.includes("lancedb"));
  assert.notDeepEqual(neutral, costAverse);
});

test("vector database comparison includes cost profile", () => {
  const kb = loadKnowledgeBase();
  const out = compareVectorDatabases(kb, ["faiss"]);
  assert.ok(out.databases[0].costProfile);
  assert.equal(out.databases[0].costProfile.infra, "low");
});

test("vector database comparison exposes reviewed optional fields and omits unreviewed ones", () => {
  const kb = loadKnowledgeBase();
  assert.ok(kb.vectorDatabases.every((database) => database.license), "every vector database records a licence class");
  const { databases, notes } = compareVectorDatabases(kb, ["qdrant", "singlestore"]);
  const qdrant = databases.find(({ id }) => id === "qdrant") as Record<string, unknown>;
  const singlestore = databases.find(({ id }) => id === "singlestore") as Record<string, unknown>;
  assert.equal(qdrant.multiVector, "yes");
  assert.equal(qdrant.filteredSearch, "in-index");
  assert.equal(qdrant.license, "open-source");
  assert.equal("multiVector" in singlestore, false);
  assert.ok(notes.some((note) => note.includes("not reviewed")));
});
