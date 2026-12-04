import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { assertKnowledgeReferences, loadKnowledgeBase, loadKnowledgeBaseFromPath } from "../src/core/knowledge.js";
import { TaskIntentProfileSchema, type KnowledgeBase } from "../schemas/knowledge.js";

const sectionKeys = [
  "ragPatterns",
  "chunkingStrategies",
  "documentProcessors",
  "problemGuides",
  "retrievalMethods",
  "embeddingOptions",
  "vectorDatabases",
  "evaluationMetrics",
  "scaleBands",
  "modalityGuides",
  "vocabularies",
  "architectureComponents",
  "architecturePatternClassifications",
  "taskIntentProfiles",
  "decisionRules"
];

test("loads and validates the curated knowledge base", () => {
  const kb = loadKnowledgeBase();

  assert.equal(kb.version, "2026.12.04-catalog-additions-1");
  assert.ok(kb.ragPatterns.length >= 6);
  assert.ok(kb.ragPatterns.some((item) => item.id === "permissioned-rag"));
  assert.ok(kb.ragPatterns.some((item) => item.id === "freshness-aware-rag"));
  assert.ok(kb.ragPatterns.some((item) => item.id === "router-rag"));
  assert.ok(kb.ragPatterns.some((item) => item.id === "corrective-rag"));
  assert.ok(kb.ragPatterns.some((item) => item.id === "adaptive-rag"));
  assert.ok(kb.ragPatterns.some((item) => item.id === "federated-rag"));
  assert.ok(kb.ragPatterns.some((item) => item.id === "self-rag"));
  assert.ok(kb.ragPatterns.some((item) => item.id === "cache-aware-rag"));
  assert.ok(kb.chunkingStrategies.some((item) => item.id === "table-aware"));
  assert.ok(kb.chunkingStrategies.some((item) => item.id === "sentence-window"));
  assert.ok(kb.chunkingStrategies.some((item) => item.id === "document-aware"));
  assert.ok(kb.documentProcessors.some((item) => item.format === "scanned_pdf"));
  assert.ok(kb.documentProcessors.some((item) => item.format === "email_ticket"));
  assert.ok(kb.documentProcessors.some((item) => item.format === "api_json"));
  assert.ok(kb.documentProcessors.some((item) => item.format === "slide_deck"));
  assert.ok(kb.documentProcessors.some((item) => item.format === "docx"));
  assert.ok(kb.documentProcessors.some((item) => item.format === "confluence_notion_wiki"));
  assert.ok(kb.documentProcessors.some((item) => item.format === "logs"));
  assert.ok(kb.documentProcessors.some((item) => item.format === "chat_transcript"));
  assert.ok(kb.problemGuides.some((item) => item.id === "stale-answers"));
  assert.ok(kb.problemGuides.some((item) => item.id === "permission-leakage"));
  assert.ok(kb.problemGuides.some((item) => item.id === "duplicate-context"));
  assert.ok(kb.problemGuides.some((item) => item.id === "missing-abstention"));
  assert.ok(kb.problemGuides.some((item) => item.id === "latency-too-high"));
  assert.ok(kb.problemGuides.some((item) => item.id === "cost-too-high"));
  assert.ok(kb.problemGuides.some((item) => item.id === "bad-citations"));
  assert.ok(kb.problemGuides.some((item) => item.id === "permissions-reducing-recall"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "bm25"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "multi-query"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "metadata-filtered-retrieval"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "reciprocal-rank-fusion"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "source-deduplication"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "semantic-caching"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "fielded-search"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "temporal-retrieval"));
  assert.ok(kb.retrievalMethods.some((item) => item.id === "graph-traversal"));
  assert.ok(kb.embeddingOptions.some((item) => item.id === "multimodal-embedding"));
  assert.ok(kb.embeddingOptions.some((item) => item.id === "long-context-text"));
  assert.ok(kb.embeddingOptions.some((item) => item.id === "sparse-embedding"));
  assert.ok(kb.vectorDatabases.some((item) => item.id === "pgvector"));
  assert.ok(kb.vectorDatabases.some((item) => item.id === "elasticsearch-opensearch"));
  assert.ok(kb.vectorDatabases.some((item) => item.id === "weaviate"));
  assert.ok(kb.evaluationMetrics.some((item) => item.id === "faithfulness"));
  assert.ok(kb.evaluationMetrics.some((item) => item.id === "answer-relevance"));
  assert.ok(kb.evaluationMetrics.some((item) => item.id === "citation-coverage"));
  assert.ok(kb.evaluationMetrics.some((item) => item.id === "abstention-accuracy"));
  assert.ok(kb.evaluationMetrics.some((item) => item.id === "latency-p95"));
  assert.ok(kb.evaluationMetrics.some((item) => item.id === "cost-per-answer"));
  assert.ok(kb.evaluationMetrics.some((item) => item.id === "source-freshness"));
  assert.ok(kb.evaluationMetrics.some((item) => item.id === "permission-leakage-rate"));
  assert.ok(kb.scaleBands.some((item) => item.id === "small-business"));
  assert.ok(kb.scaleBands.some((item) => item.id === "mid-market"));
  assert.ok(kb.scaleBands.some((item) => item.id === "offline-local"));
  assert.ok(kb.modalityGuides.some((item) => item.id === "tables"));
  assert.ok(kb.modalityGuides.some((item) => item.id === "audio-video"));
  assert.ok(kb.modalityGuides.some((item) => item.id === "structured-records"));
  assert.deepEqual(
    kb.vocabularies.map(({ id }) => id),
    ["fileTypes", "modalities", "contentTraits", "queryTypes", "constraints", "deploymentTargets"]
  );
  assert.deepEqual(
    kb.taskIntentProfiles.map(({ id }) => id).sort(),
    [
      "claim-verification", "conversational-followup", "counterargument-retrieval", "cross-document-synthesis",
      "exact-identifier-lookup", "fact-lookup", "multi-hop-relationship", "semantic-similarity"
    ]
  );
});

test("knowledge base is stored as a manifest with separate section files", () => {
  const manifest = JSON.parse(readFileSync("data/knowledge.json", "utf8")) as {
    sections?: Record<string, string | string[]>;
  };

  assert.ok(manifest.sections);
  for (const key of sectionKeys) {
    assert.equal(Array.isArray((manifest as Record<string, unknown>)[key]), false);
    const sectionFiles = manifest.sections[key];
    assert.ok(sectionFiles);
    for (const sectionFile of Array.isArray(sectionFiles) ? sectionFiles : [sectionFiles]) {
      assert.ok(existsSync(join("data", sectionFile)));
    }
  }
});

test("chunking strategies cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["semantic-chunking", "late-chunking", "contextual-headers", "layout-aware"]) {
    assert.ok(kb.chunkingStrategies.some((c) => c.id === id), `missing ${id}`);
  }
});

test("retrieval methods cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["self-query", "auto-merging", "contextual-compression", "step-back"]) {
    assert.ok(kb.retrievalMethods.some((r) => r.id === id), `missing ${id}`);
  }
});

test("embedding options cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["matryoshka", "dedicated-multilingual", "hosted-large-api"]) {
    assert.ok(kb.embeddingOptions.some((e) => e.id === id), `missing ${id}`);
  }
});

test("vector databases cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["pinecone", "redis", "vespa", "sqlite-vec"]) {
    assert.ok(kb.vectorDatabases.some((database) => database.id === id), `missing ${id}`);
  }
});

test("RAG patterns cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["multimodal-rag", "long-context-rag", "conversational-rag", "sql-structured-rag"]) {
    assert.ok(kb.ragPatterns.some((pattern) => pattern.id === id), `missing ${id}`);
  }
});

test("document processors cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const format of ["csv", "audio_transcript", "academic_paper", "legal_contract"]) {
    assert.ok(kb.documentProcessors.some((item) => item.format === format), `missing ${format}`);
  }
});

test("problem guides cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["lost-in-the-middle", "conflicting-sources", "prompt-injection-via-docs", "multi-hop-fail"]) {
    assert.ok(kb.problemGuides.some((guide) => guide.id === id), `missing ${id}`);
  }
});

test("evaluation metrics cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["precision-at-k", "context-recall", "groundedness", "throughput-qps"]) {
    assert.ok(kb.evaluationMetrics.some((metric) => metric.id === id), `missing ${id}`);
  }
});

test("scale bands cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["single-document", "web-scale"]) {
    assert.ok(kb.scaleBands.some((band) => band.id === id), `missing ${id}`);
  }
});

test("modality guides cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["code", "math-formulas", "charts-diagrams"]) {
    assert.ok(kb.modalityGuides.some((guide) => guide.id === id), `missing ${id}`);
  }
});

test("large knowledge sections are split into ordered section files", () => {
  const manifest = JSON.parse(readFileSync("data/knowledge.json", "utf8")) as {
    sections?: Record<string, string | string[]>;
  };

  assert.deepEqual(manifest.sections?.ragPatterns, [
    "knowledge/rag-patterns/basic.json",
    "knowledge/rag-patterns/advanced.json"
  ]);
  assert.deepEqual(manifest.sections?.documentProcessors, [
    "knowledge/processors/documents.json",
    "knowledge/processors/structured.json"
  ]);
});

test("knowledge reference validation catches missing linked IDs", () => {
  const kb = structuredClone(loadKnowledgeBase()) as KnowledgeBase;
  kb.ragPatterns[0].recommendedChunking = ["missing-chunking-strategy"];
  kb.ragPatterns[0].retrievalFit = ["missing-retrieval-method"];
  kb.decisionRules[0].recommend = ["missing-rag-pattern"];
  kb.decisionRules[0].avoid = ["missing-avoid-pattern"];

  assert.throws(
    () => assertKnowledgeReferences(kb),
    /Unknown knowledge references: ragPatterns\[0\]\.recommendedChunking references missing chunking strategy "missing-chunking-strategy"; ragPatterns\[0\]\.retrievalFit references missing retrieval method "missing-retrieval-method"; decisionRules\[0\]\.recommend references missing RAG pattern "missing-rag-pattern"; decisionRules\[0\]\.avoid references missing RAG pattern "missing-avoid-pattern"/
  );
});

test("knowledge reference validation checks rule vocabulary values", () => {
  const kb = structuredClone(loadKnowledgeBase()) as KnowledgeBase;
  const condition = kb.decisionRules[0].when.all.find((candidate) => candidate.field !== "documentCount");
  assert.ok(condition);
  condition.value = "unknown-constraint";

  assert.throws(
    () => assertKnowledgeReferences(kb),
    /decisionRules\[0\]\.when\.all\[1\] references unknown constraints value "unknown-constraint"/
  );
});

test("knowledge reference validation rejects ambiguous aliases", () => {
  const kb = structuredClone(loadKnowledgeBase()) as KnowledgeBase;
  const fileTypes = kb.vocabularies.find(({ id }) => id === "fileTypes");
  assert.ok(fileTypes);
  fileTypes.values[1].aliases.push("pdf");

  assert.throws(
    () => assertKnowledgeReferences(kb),
    /duplicates normalized token "pdf" already owned by "api_json"/
  );
});

test("knowledge validation checks architecture relationships and complete pattern classification", () => {
  const missingRelationship = structuredClone(loadKnowledgeBase()) as KnowledgeBase;
  missingRelationship.architectureComponents[0].relationships.requires.push("missing-component");
  assert.throws(
    () => assertKnowledgeReferences(missingRelationship),
    /relationships\.requires\[0\] references missing component "missing-component"/
  );

  const missingClassification = structuredClone(loadKnowledgeBase()) as KnowledgeBase;
  const removed = missingClassification.architecturePatternClassifications.pop();
  assert.ok(removed);
  assert.throws(
    () => assertKnowledgeReferences(missingClassification),
    new RegExp(`does not classify RAG pattern "${removed.patternId}"`)
  );
});

test("loads legacy monolithic knowledge fixtures", () => {
  const kb = loadKnowledgeBase();
  const dir = mkdtempSync(join(tmpdir(), "rag-mcp-monolithic-"));
  const fixturePath = join(dir, "knowledge.json");
  writeFileSync(fixturePath, JSON.stringify(kb, null, 2));

  const loaded = loadKnowledgeBaseFromPath(fixturePath);

  assert.equal(loaded.version, kb.version);
  assert.equal(loaded.ragPatterns.length, kb.ragPatterns.length);
  assert.ok(loaded.retrievalMethods.some((item) => item.id === "semantic-caching"));
});

test("loads sectioned knowledge fixtures", () => {
  const kb = loadKnowledgeBase();
  const dir = mkdtempSync(join(tmpdir(), "rag-mcp-sectioned-"));
  const sectionDir = join(dir, "knowledge");
  mkdirSync(sectionDir);

  const manifest = {
    version: kb.version,
    lastReviewed: kb.lastReviewed,
    sections: Object.fromEntries(sectionKeys.map((key) => [key, `knowledge/${key}.json`]))
  };

  writeFileSync(join(dir, "knowledge.json"), JSON.stringify(manifest, null, 2));
  for (const key of sectionKeys) {
    writeFileSync(join(sectionDir, `${key}.json`), JSON.stringify(kb[key as keyof KnowledgeBase], null, 2));
  }

  const loaded = loadKnowledgeBaseFromPath(join(dir, "knowledge.json"));

  assert.equal(loaded.version, kb.version);
  assert.equal(loaded.documentProcessors.length, kb.documentProcessors.length);
  assert.ok(loaded.documentProcessors.some((item) => item.format === "confluence_notion_wiki"));
});

test("loads sectioned knowledge fixtures with split section file lists", () => {
  const kb = loadKnowledgeBase();
  const dir = mkdtempSync(join(tmpdir(), "rag-mcp-split-sectioned-"));
  const sectionDir = join(dir, "knowledge");
  mkdirSync(sectionDir);
  mkdirSync(join(sectionDir, "rag-patterns"));
  mkdirSync(join(sectionDir, "processors"));

  const ragBasic = kb.ragPatterns.slice(0, 3);
  const ragAdvanced = kb.ragPatterns.slice(3);
  const processorDocuments = kb.documentProcessors.slice(0, 6);
  const processorStructured = kb.documentProcessors.slice(6);
  const manifest = {
    version: kb.version,
    lastReviewed: kb.lastReviewed,
    sections: Object.fromEntries(sectionKeys.map((key) => [key, `knowledge/${key}.json`])) as Record<string, string | string[]>
  };
  manifest.sections.ragPatterns = ["knowledge/rag-patterns/basic.json", "knowledge/rag-patterns/advanced.json"];
  manifest.sections.documentProcessors = ["knowledge/processors/documents.json", "knowledge/processors/structured.json"];

  writeFileSync(join(dir, "knowledge.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(join(sectionDir, "rag-patterns", "basic.json"), JSON.stringify(ragBasic, null, 2));
  writeFileSync(join(sectionDir, "rag-patterns", "advanced.json"), JSON.stringify(ragAdvanced, null, 2));
  writeFileSync(join(sectionDir, "processors", "documents.json"), JSON.stringify(processorDocuments, null, 2));
  writeFileSync(join(sectionDir, "processors", "structured.json"), JSON.stringify(processorStructured, null, 2));
  for (const key of sectionKeys.filter((key) => key !== "ragPatterns" && key !== "documentProcessors")) {
    writeFileSync(join(sectionDir, `${key}.json`), JSON.stringify(kb[key as keyof KnowledgeBase], null, 2));
  }

  const loaded = loadKnowledgeBaseFromPath(join(dir, "knowledge.json"));

  assert.deepEqual(loaded.ragPatterns.map((item) => item.id), kb.ragPatterns.map((item) => item.id));
  assert.deepEqual(loaded.documentProcessors.map((item) => item.format), kb.documentProcessors.map((item) => item.format));
});

test("task-intent capability maps accept any subset of components and reject unknown components", () => {
  const [profile] = JSON.parse(readFileSync("data/knowledge/task-intent-profiles.json", "utf8")) as Record<string, unknown>[];

  const subset = TaskIntentProfileSchema.safeParse({
    ...profile,
    requiredCapabilities: { generator: ["grounded-answering"] },
    preferredCapabilities: {},
    unsuitableFamilies: { reranker: [{ family: "none", reason: "Single-stage retrieval is enough." }] }
  });
  assert.equal(subset.success, true, subset.success ? undefined : JSON.stringify(subset.error.issues));

  const omitted = TaskIntentProfileSchema.parse({
    ...profile,
    requiredCapabilities: undefined,
    preferredCapabilities: undefined,
    unsuitableFamilies: undefined
  });
  assert.deepEqual(omitted.requiredCapabilities, {});
  assert.deepEqual(omitted.preferredCapabilities, {});
  assert.deepEqual(omitted.unsuitableFamilies, {});

  const unknown = TaskIntentProfileSchema.safeParse({
    ...profile,
    requiredCapabilities: { "not-a-component": ["anything"] }
  });
  assert.equal(unknown.success, false);
});
