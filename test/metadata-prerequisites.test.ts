import assert from "node:assert/strict";
import test from "node:test";
import { buildMetadataPrerequisites } from "../src/core/metadata-prerequisites.js";

test("claim-verification intent emits the authority/applicability/currency contract", () => {
  const contract = buildMetadataPrerequisites({
    schemaVersion: "1.0",
    status: "inferred",
    primaryIntent: "claim-verification",
    candidateIntents: ["claim-verification"],
    confidence: "high",
    evidence: ["supports or contradicts"]
  });
  assert.ok(contract);
  const fields = contract.prerequisites.map(({ field }) => field);
  assert.deepEqual(fields, ["authority-status", "applicability-window", "party-or-entity-roles", "supersession-links"]);
  assert.match(contract.warning, /acquisition task/i);
  for (const { purpose } of contract.prerequisites) {
    assert.doesNotMatch(purpose, /\blegal\b|\bcontract\b|\bclause\b/i);
  }
});

test("other intents emit no contract", () => {
  assert.equal(buildMetadataPrerequisites({
    schemaVersion: "1.0",
    status: "inferred",
    primaryIntent: "fact-lookup",
    candidateIntents: ["fact-lookup"],
    confidence: "high",
    evidence: []
  }), undefined);
});
