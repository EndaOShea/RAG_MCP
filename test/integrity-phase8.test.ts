import assert from "node:assert/strict";
import test from "node:test";
import type { KnowledgeBase } from "../schemas/knowledge.js";
import { assertKnowledgeIntegrity } from "../src/core/integrity.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";

function copy(): KnowledgeBase { return structuredClone(loadKnowledgeBase()) as KnowledgeBase; }

test("phase 8 integrity accepts the curated corpus", () => {
  assert.doesNotThrow(() => assertKnowledgeIntegrity(copy()));
});

test("phase 8 integrity rejects overlapping scale classifications", () => {
  const kb = copy();
  const small = kb.scaleBands.find(({ id }) => id === "small-business");
  assert.ok(small);
  small.documentRange.minDocuments = 1000;
  assert.throws(() => assertKnowledgeIntegrity(kb), /overlap on documents/);
});

test("phase 8 integrity rejects contradictory component relationships", () => {
  const kb = copy();
  const component = kb.architectureComponents[0];
  const conflict = component.relationships.conflictsWith[0];
  component.relationships.requires.push(conflict);
  assert.throws(() => assertKnowledgeIntegrity(kb), /both requires and conflicts/);
});

test("phase 8 integrity rejects impossible and self-contradictory rules", () => {
  const kb = copy();
  kb.decisionRules[0].when.all.push({ field: "documentCount", operator: "gte", value: 20 });
  kb.decisionRules[0].when.all.push({ field: "documentCount", operator: "lte", value: 10 });
  kb.decisionRules[0].avoid.push(kb.decisionRules[0].recommend[0]);
  assert.throws(() => assertKnowledgeIntegrity(kb), /unreachable.*both recommends and avoids/);
});

test("phase 8 integrity validates diagnostic metric references", () => {
  const kb = copy();
  kb.problemGuides[0].metrics.push("invented metric");
  assert.throws(() => assertKnowledgeIntegrity(kb), /unknown diagnostic metric "invented metric"/);
});

test("citations expose classified evidence", () => {
  const kb = loadKnowledgeBase();
  assert.ok(kb.ragPatterns.every((entry) => entry.citations.every((citation) => citation.evidenceType)));
  assert.ok(kb.ragPatterns.flatMap((entry) => entry.citations).some((citation) => citation.evidenceType === "research"));
});
