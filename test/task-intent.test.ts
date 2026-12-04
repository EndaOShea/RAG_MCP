import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { inferTaskIntent } from "../src/core/task-intent.js";
import type { WorkloadSpecification } from "../schemas/workload.js";

const kb = loadKnowledgeBase();
const describe = (description: string, examples: string[] = []) => inferTaskIntent({
  task: {
    description: { strength: "context", value: description },
    ...(examples.length > 0 ? { examples: { strength: "context", value: examples } } : {})
  }
} as WorkloadSpecification, kb);

test("ordinary descriptions of a fact lookup are understood", () => {
  for (const description of [
    "Answer customer questions about our 300-page product manual",
    "What is the warranty period?",
    "How do I reset the device?",
    "Help staff look up policy details",
    "Customers ask how to use the product",
    "Look up facts in our documentation",
    "Answer questions about our employee handbook"
  ]) {
    const inference = describe(description);
    assert.equal(inference.status, "inferred", description);
    assert.equal(inference.primaryIntent, "fact-lookup", description);
  }
});

test("one specific signal outranks several generic fact-lookup phrasings", () => {
  const cases: Array<[string, string[], string]> = [
    ["Find counterarguments to claims in our policy documents", ["What evidence contradicts the claim that remote work lowers productivity?"], "counterargument-retrieval"],
    ["Fact-check claims made in our policy documents", ["Is there evidence for the claim in the handbook?"], "claim-verification"],
    ["Look up a part number in the manual", [], "exact-identifier-lookup"],
    ["Summarize what our policies say about remote work", [], "cross-document-synthesis"],
    ["Find similar documents in our knowledge base", [], "semantic-similarity"],
    ["Answer follow-up questions in a conversation about our docs", [], "conversational-followup"]
  ];
  for (const [description, examples, intent] of cases) {
    assert.equal(describe(description, examples).primaryIntent, intent, description);
  }
});
