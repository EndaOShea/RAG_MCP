import assert from "node:assert/strict";
import test from "node:test";
import { recommendEmbeddingConfiguration } from "../src/core/embeddings.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";

test("table modality is satisfied by text embedding families", () => {
  const result = recommendEmbeddingConfiguration(
    { modalities: ["text", "table"], languages: ["en", "de"], multilingualRequired: true },
    loadKnowledgeBase()
  );
  const eligibleIds = result.recommendations.filter(({ eligible }) => eligible).map(({ id }) => id);
  assert.ok(eligibleIds.includes("dedicated-multilingual"), `expected dedicated-multilingual among eligible: ${eligibleIds.join(", ")}`);
  assert.ok(
    result.recommendations.some(({ reasons }) => reasons.includes("Table content is embedded as serialized text.")),
    "expected the table-serialization reason on recommendations"
  );
  const excluded = result.excluded ?? [];
  assert.ok(
    !excluded.some(({ exclusionReasons }) => exclusionReasons.some((reason) => reason.includes("table"))),
    "no family may be excluded because of the table modality"
  );
});

test("the table-serialization reason is not attached to multimodal families that could represent tables natively", () => {
  const result = recommendEmbeddingConfiguration(
    { modalities: ["text", "table", "image"] },
    loadKnowledgeBase()
  );
  const multimodalCandidate = result.recommendations.find(({ id }) => id === "multimodal-embedding");
  assert.ok(multimodalCandidate?.eligible, "multimodal-embedding should be eligible for a text+table+image workload");
  assert.ok(
    !multimodalCandidate?.reasons.includes("Table content is embedded as serialized text."),
    "multimodal families should not carry the text-serialization caveat"
  );
});

test("image modality still requires multimodal families", () => {
  const result = recommendEmbeddingConfiguration({ modalities: ["text", "image"] }, loadKnowledgeBase());
  const eligible = result.recommendations.filter(({ eligible }) => eligible);
  assert.ok(eligible.length > 0);
  const multimodalFamilies = ["multimodal-embedding", "image-only", "unified-multimodal-embedding", "visual-document-embedding"];
  assert.ok(eligible.every(({ id }) => multimodalFamilies.includes(id)));
});
