import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { recommendChunkingConfiguration } from "../src/core/chunking.js";
import { deriveSelectorInputs } from "../src/core/selections.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });

test("structural-units trait inverts the primary recommendation to structure-first", () => {
  const kb = loadKnowledgeBase();
  const result = recommendChunkingConfiguration(
    { formats: ["pdf"], contentTraits: ["structural-units"], documentStructure: "hierarchical" },
    kb
  );
  assert.ok(["parent-child", "document-aware"].includes(result.primary.id),
    `expected a structure-native strategy, got ${result.primary.id}`);
  assert.match(result.primary.boundaryPolicy, /native structural unit/i);
  assert.match(result.primary.boundaryPolicy, /cite the structural unit/i);
  assert.match(result.primary.reasons[0], /structure-first/i);
});

test("without the trait the boundary policy and reasons are unchanged", () => {
  const kb = loadKnowledgeBase();
  const result = recommendChunkingConfiguration({ formats: ["pdf"] }, kb);
  assert.doesNotMatch(result.primary.reasons[0], /structure-first/i);
});

test("deriveSelectorInputs threads contentTraits and hierarchical structure to the chunking selector", () => {
  const inputs = deriveSelectorInputs(
    {
      corpus: {
        documentCount: required(1000),
        formats: required(["pdf"]),
        contentTraits: required(["structural-units"])
      },
      security: { aclStrategy: required("none") }
    },
    []
  );
  assert.deepEqual(inputs.chunking.contentTraits, ["structural-units"]);
  assert.equal(inputs.chunking.documentStructure, "hierarchical");
  assert.ok(inputs.derivedInputs.some(
    ({ selector, field, value }) => selector === "chunking" && field === "documentStructure" && value === "hierarchical"
  ));
});
