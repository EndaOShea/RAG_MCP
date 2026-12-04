import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { searchKnowledge } from "../src/core/search.js";

test("search finds table guidance", () => {
  const results = searchKnowledge(loadKnowledgeBase(), "table headers row", undefined, 5);
  assert.ok(results.some((item) => item.id === "table-aware" || item.id === "tables-not-retrieved"));
});

test("search can filter categories", () => {
  const results = searchKnowledge(loadKnowledgeBase(), "pdf", "documentProcessors", 10);
  assert.ok(results.length > 0);
  assert.ok(results.every((item) => item.category === "documentProcessors"));
});

test("search covers newly added knowledge sections", () => {
  const results = searchKnowledge(loadKnowledgeBase(), "HNSW metadata filtering", undefined, 10);
  assert.ok(results.some((item) => item.category === "vectorDatabases"));
});

test("search covers expanded RAG section entries", () => {
  const kb = loadKnowledgeBase();

  assert.ok(searchKnowledge(kb, "query rewrites fusion", undefined, 10).some((item) => item.id === "multi-query"));
  assert.ok(searchKnowledge(kb, "timestamped transcript speaker", undefined, 10).some((item) => item.id === "audio-video"));
  assert.ok(searchKnowledge(kb, "answer addresses question intent", undefined, 10).some((item) => item.id === "answer-relevance"));
  assert.ok(searchKnowledge(kb, "ACL tenant authorization", undefined, 10).some((item) => item.id === "permissioned-rag"));
  assert.ok(searchKnowledge(kb, "deleted documents stale citations", undefined, 10).some((item) => item.id === "stale-answers"));
  assert.ok(searchKnowledge(kb, "retriever registry route classifier", undefined, 10).some((item) => item.id === "router-rag"));
  assert.ok(searchKnowledge(kb, "retrieval quality grader abstention", undefined, 10).some((item) => item.id === "corrective-rag"));
  assert.ok(searchKnowledge(kb, "rank fusion BM25 dense", undefined, 10).some((item) => item.id === "reciprocal-rank-fusion"));
  assert.ok(searchKnowledge(kb, "schema field path records", undefined, 10).some((item) => item.id === "structured-records"));
  assert.ok(searchKnowledge(kb, "sparse vectors acronyms exact terms", undefined, 10).some((item) => item.id === "sparse-embedding"));
  assert.ok(searchKnowledge(kb, "slide speaker notes chart", undefined, 10).some((item) => item.id === "slide_deck"));
  assert.ok(searchKnowledge(kb, "metadata filter query parser", undefined, 10).some((item) => item.id === "self-query"));
});

test("search finds expanded RAG patterns", () => {
  const kb = loadKnowledgeBase();

  assert.ok(searchKnowledge(kb, "images figures visual evidence", "ragPatterns", 10).some((item) => item.id === "multimodal-rag"));
  assert.ok(searchKnowledge(kb, "chat history follow-up questions", "ragPatterns", 10).some((item) => item.id === "conversational-rag"));
  assert.ok(searchKnowledge(kb, "SQL database structured records", "ragPatterns", 10).some((item) => item.id === "sql-structured-rag"));
  assert.ok(searchKnowledge(kb, "parallel query variants rank fusion", "ragPatterns", 10).some((item) => item.id === "rag-fusion"));
});

test("search finds expanded modality guides", () => {
  const kb = loadKnowledgeBase();

  assert.ok(searchKnowledge(kb, "function signature import dependency", "modalityGuides", 10).some((item) => item.id === "code"));
  assert.ok(searchKnowledge(kb, "equation latex symbols units", "modalityGuides", 10).some((item) => item.id === "math-formulas"));
  assert.ok(searchKnowledge(kb, "chart legend axis data series", "modalityGuides", 10).some((item) => item.id === "charts-diagrams"));
});

test("search exposes canonical vocabularies and aliases", () => {
  const results = searchKnowledge(loadKnowledgeBase(), "application/pdf", "vocabularies", 10);
  assert.ok(results.some((result) => result.id === "fileTypes"));
});

test("search exposes compositional architecture components", () => {
  const results = searchKnowledge(loadKnowledgeBase(), "authorization tenant", "architectureComponents", 10);
  assert.ok(results.some((result) => result.id === "permissioned-rag"));
});

test("search exposes task-intent capability profiles and unsuitable families", () => {
  const results = searchKnowledge(loadKnowledgeBase(), "opposing stance", "taskIntentProfiles", 10);
  assert.ok(results.some(({ id }) => id === "counterargument-retrieval"));
});

test("search ranks the entry a query names above entries that only mention its words", () => {
  const kb = loadKnowledgeBase();
  assert.equal(searchKnowledge(kb, "prompt injection", undefined, 5)[0].id, "prompt-injection-via-docs");
  assert.equal(searchKnowledge(kb, "fine-tune embeddings", undefined, 5)[0].id, "retrieval-fine-tuning");
  assert.ok(searchKnowledge(kb, "postgres vector extension", undefined, 5).some(({ id }) => id === "pgvector"));
  // "late" must not match "latency".
  assert.ok(!searchKnowledge(kb, "late interaction colbert", undefined, 5).some(({ id }) => id.startsWith("latency")));
});

test("search lists each entry once even when its ID appears in two sections", () => {
  const ids = searchKnowledge(loadKnowledgeBase(), "full context cache", undefined, 20).map(({ id }) => id);
  assert.equal(ids.length, new Set(ids).size);
});
