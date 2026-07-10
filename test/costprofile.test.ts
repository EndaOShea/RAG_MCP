import assert from "node:assert/strict";
import { test } from "node:test";
import { CostProfileSchema, RagPatternSchema } from "../schemas/knowledge.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";

test("CostProfileSchema accepts qualitative tiers with notes", () => {
  const parsed = CostProfileSchema.parse({
    indexing: "low",
    query: "medium",
    infra: "high",
    notes: "Managed service; query cost dominated by reranking calls."
  });
  assert.equal(parsed.query, "medium");
});

test("CostProfileSchema rejects dollar-style values", () => {
  assert.throws(() =>
    CostProfileSchema.parse({ indexing: "$5", query: "medium", infra: "high", notes: "x" })
  );
});

test("costProfile is optional on rag patterns", () => {
  const base = loadKnowledgeBase().ragPatterns[0];
  assert.doesNotThrow(() => RagPatternSchema.parse(base));
});

test("evaluation metrics and retrieval methods expose tag arrays", () => {
  const kb = loadKnowledgeBase();
  assert.ok(Array.isArray(kb.evaluationMetrics[0].concernTags));
  assert.ok(Array.isArray(kb.retrievalMethods[0].traitTags));
});

test("all costed sections are fully backfilled", () => {
  const kb = loadKnowledgeBase();
  const costed = [
    ...kb.ragPatterns,
    ...kb.chunkingStrategies,
    ...kb.retrievalMethods,
    ...kb.embeddingOptions,
    ...kb.vectorDatabases
  ];
  const missing = costed.filter((e) => !e.costProfile).map((e) => e.id);
  assert.deepEqual(missing, [], `entries missing costProfile: ${missing.join(", ")}`);
});
