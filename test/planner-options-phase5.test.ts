import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { validateArchitectureComposition } from "../src/core/planner/constraints.js";
import { composeArchitectureOptions } from "../src/core/planner/options.js";
import { buildRagEvaluationPlanFromAnalysis } from "../src/core/evaluation.js";
import { analyzeWorkloadSpecification } from "../src/core/specification.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const knowledgeBase = loadKnowledgeBase();

function workload(id: string) {
  const fixture = phase10Workloads.find((candidate) => candidate.id === id);
  if (!fixture) throw new Error(`Missing workload ${id}`);
  return fixture.input;
}

test("composeArchitectureOptions returns deterministic complete and materially distinct options", () => {
  for (const fixture of phase10Workloads) {
    const first = composeArchitectureOptions(fixture.input, knowledgeBase);
    const second = composeArchitectureOptions(fixture.input, knowledgeBase);
    assert.deepEqual(second, first, fixture.id);
    assert.ok(first.options.length >= 1 && first.options.length <= 4, fixture.id);
    assert.equal(first.options.filter(({ role }) => role === "recommended").length, 1, fixture.id);
    const materialKeys = first.options.map(({ architecture }) => [...architecture.selectedComponentIds].sort().join("|"));
    assert.equal(new Set(materialKeys).size, materialKeys.length, fixture.id);

    for (const option of first.options) {
      const selected = [...option.architecture.mandatory, ...option.architecture.recommended];
      assert.deepEqual(validateArchitectureComposition(selected, option.architecture.mandatory, knowledgeBase.architectureComponents), [], `${fixture.id}:${option.role}`);
      assert.equal(selected.filter(({ layer }) => layer === "retrieval-foundation").length, 1, `${fixture.id}:${option.role}`);
      assert.ok(option.foundationEvaluation.eligible, `${fixture.id}:${option.role}`);
      assert.ok(option.architecture.mandatory.every(({ id }) => option.architecture.selectedComponentIds.includes(id)), `${fixture.id}:${option.role}`);
    }
  }
});

test("baseline, runner-up, and enhanced roles have deterministic meanings", () => {
  const result = composeArchitectureOptions(workload("baseline-business-documents"), knowledgeBase);
  assert.deepEqual(result.options.map(({ role }) => role), ["simpler-baseline", "recommended", "runner-up", "enhanced"]);
  const baseline = result.options.find(({ role }) => role === "simpler-baseline")!;
  const recommended = result.options.find(({ role }) => role === "recommended")!;
  const runnerUp = result.options.find(({ role }) => role === "runner-up")!;
  const enhanced = result.options.find(({ role }) => role === "enhanced")!;
  assert.equal(baseline.foundationId, "naive-rag");
  assert.equal(recommended.foundationId, recommended.architecture.candidateEvaluations.find(({ eligible }) => eligible)!.componentId);
  assert.notEqual(runnerUp.foundationId, baseline.foundationId);
  assert.notEqual(runnerUp.foundationId, recommended.foundationId);
  assert.equal(enhanced.foundationId, recommended.foundationId);
  assert.ok(enhanced.addedComponentIds.length > 0);
  assert.ok(enhanced.addedComponentIds.every((id) => enhanced.architecture.selectedComponentIds.includes(id)));
  const evaluation = buildRagEvaluationPlanFromAnalysis(
    analyzeWorkloadSpecification(workload("baseline-business-documents"), knowledgeBase), enhanced.architecture
  );
  for (const id of enhanced.addedComponentIds) assert.ok(evaluation.experiments.some(({ decisionId }) => decisionId === id), id);
});

test("hard requirements filter foundations before any deployable option is composed", () => {
  const multimodal = composeArchitectureOptions(workload("multimodal-image-corpus"), knowledgeBase);
  assert.ok(multimodal.options.every(({ foundationId }) => foundationId === "multimodal-rag"));
  assert.ok(multimodal.excludedFoundationEvaluations.every(({ eligible }) => !eligible));
  assert.ok(multimodal.excludedFoundationEvaluations.some(({ exclusionReasons }) =>
    exclusionReasons.some((reason) => /multimodal retrieval capability/.test(reason))
  ));

  const secured = composeArchitectureOptions(workload("secure-fresh-audited-pdfs"), knowledgeBase);
  for (const option of secured.options) for (const id of ["permissioned-rag", "freshness-aware-rag", "audit-control"]) {
    assert.ok(option.architecture.mandatory.some((component) => component.id === id), `${option.role}:${id}`);
  }

  const localKnowledge = structuredClone(knowledgeBase) as typeof knowledgeBase;
  const localIncompatiblePattern = localKnowledge.ragPatterns.find(({ id }) => id === "graph-rag");
  assert.ok(localIncompatiblePattern);
  localIncompatiblePattern.localSupport = "no";
  const local = composeArchitectureOptions(workload("offline-local-low-latency"), localKnowledge);
  assert.ok(local.options.every(({ architecture }) =>
    architecture.mandatory.some(({ id }) => id === "local-execution-control")
  ));
  assert.ok(local.excludedFoundationEvaluations.some(({ exclusionReasons }) =>
    exclusionReasons.some((reason) => /local-only|local or embedded/.test(reason))
  ));

  const resident = composeArchitectureOptions({
    corpus: { documentCount: { strength: "required", value: 5000 } },
    security: {
      aclStrategy: { strength: "required", value: "none" },
      dataResidency: { strength: "required", value: ["eu"] }
    }
  }, knowledgeBase);
  assert.ok(resident.options.every(({ architecture }) =>
    architecture.mandatory.some(({ id }) => id === "residency-control")
  ));

  const large = composeArchitectureOptions({
    corpus: { documentCount: { strength: "required", value: 20_000_000 } },
    security: { aclStrategy: { strength: "required", value: "none" } }
  }, knowledgeBase);
  assert.ok(large.excludedFoundationEvaluations.some(({ exclusionReasons }) =>
    exclusionReasons.some((reason) => /supports at most .* documents/.test(reason))
  ));
});

test("the simpler option is omitted when lower complexity cannot satisfy hard requirements", () => {
  const result = composeArchitectureOptions(workload("multimodal-image-corpus"), knowledgeBase);
  assert.equal(result.options.some(({ role }) => role === "simpler-baseline"), false);
  assert.ok(result.options.every(({ foundationId }) => foundationId === "multimodal-rag"));
});

test("option limits retain the recommendation and never exceed the configured maximum", () => {
  for (const maximum of [1, 2, 3, 4]) {
    const result = composeArchitectureOptions(workload("baseline-business-documents"), knowledgeBase, { maxOptions: maximum });
    assert.ok(result.options.length <= maximum);
    assert.ok(result.options.some(({ role }) => role === "recommended"));
  }
  assert.deepEqual(
    composeArchitectureOptions(workload("baseline-business-documents"), knowledgeBase, { maxOptions: 1 }).options.map(({ role }) => role),
    ["recommended"]
  );
});

test("contradictory and incomplete workloads stop before option composition", () => {
  assert.throws(() => composeArchitectureOptions({
    corpus: { documentCount: { strength: "required", value: 10 } },
    security: {
      tenancyModel: { strength: "required", value: "single-tenant" },
      tenantCount: { strength: "required", value: 2 },
      aclStrategy: { strength: "required", value: "none" }
    }
  }, knowledgeBase), /contradictory workload/);
  assert.throws(() => composeArchitectureOptions({}, knowledgeBase), /incomplete workload/);
});
