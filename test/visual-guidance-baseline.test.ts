import assert from "node:assert/strict";
import test from "node:test";
import { designImplementationBlueprint } from "../src/core/blueprint/index.js";
import { buildRagEvaluationPlan } from "../src/core/evaluation.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import {
  mandatoryControlCoverageV02,
  projectV02VisualBaseline,
  visualGuidanceBaselinesV02
} from "./fixtures/visual-guidance-baseline-v0.2.js";

test("v0.2 visual-guidance baselines preserve non-graph output across the accepted semantic-edge transition", async (t) => {
  const kb = loadKnowledgeBase();
  for (const fixture of visualGuidanceBaselinesV02) {
    await t.test(fixture.id, () => {
      const architecture = composeArchitecture(fixture.input, kb);
      const blueprint = designImplementationBlueprint(fixture.input, kb);
      const evaluation = buildRagEvaluationPlan(fixture.input, kb);
      const actual = projectV02VisualBaseline(architecture, blueprint, evaluation);
      const { architectureEdges: legacyEdges, ...expectedBlueprint } = fixture.expected.blueprint;
      const { architectureEdges: semanticEdges, ...actualBlueprint } = actual.blueprint;
      assert.deepEqual({ ...actual, blueprint: actualBlueprint }, { ...fixture.expected, blueprint: expectedBlueprint });
      assert.notDeepEqual(semanticEdges, legacyEdges, "Phase 1 must replace source-order feeds edges");
      assert.ok(legacyEdges.every((edge) => edge.includes("|feeds|")), "the frozen transition must retain the known v0.2 limitation");
    });
  }
});

test("baseline fixtures cover every mandatory-control family", () => {
  const kb = loadKnowledgeBase();
  const covered = new Set<string>();
  for (const fixture of mandatoryControlCoverageV02) {
    const plan = composeArchitecture(fixture.input, kb);
    assert.ok(plan.mandatory.some(({ id }) => id === fixture.controlId), `${fixture.id} must select ${fixture.controlId}`);
    covered.add(fixture.controlId);
  }
  assert.deepEqual([...covered].sort(), kb.architectureComponents
    .filter(({ layer }) => layer === "mandatory-control")
    .map(({ id }) => id)
    .sort());
});

test("baseline fixtures exercise every retrieval foundation as an eligible candidate", () => {
  const kb = loadKnowledgeBase();
  const covered = new Set(visualGuidanceBaselinesV02.flatMap(({ expected }) => expected.architecture.eligibleFoundationIds));
  assert.deepEqual([...covered].sort(), kb.architectureComponents
    .filter(({ layer }) => layer === "retrieval-foundation")
    .map(({ id }) => id)
    .sort());
});
