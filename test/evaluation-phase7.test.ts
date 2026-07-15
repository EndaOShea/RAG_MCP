import assert from "node:assert/strict";
import test from "node:test";
import { EvaluationTargetsInputSchema, RagEvaluationPlanSchema } from "../schemas/evaluation.js";
import { buildRagEvaluationPlan } from "../src/core/evaluation.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

const workload = {
  corpus: {
    documentCount: context(50_000),
    formats: context(["pdf", "scanned_pdf"]),
    modalities: context(["text", "image"]),
    languages: context(["en", "de"]),
    contentTraits: context(["repeated_questions", "query-ambiguity", "citation-sensitive"])
  },
  traffic: { peakQps: required(40) },
  latency: { p95Ms: required(900) },
  ingestion: { freshnessSlaMs: required(300_000), deletionSlaMs: required(600_000) },
  security: { aclStrategy: required("metadata-filter" as const), tenancyModel: required("isolated-index" as const), auditRequired: required(true) },
  quality: { groundedness: required(0.92), citationCoverage: required(0.98), permissionLeakageRate: required(0) }
};

test("Phase 7 plan accepts every explicit target and separates gates from monitors", () => {
  const targets = {
    retrieval: { metric: "recall-at-k" as const, minimum: 0.85, k: 10, gateType: "release-gate" as const },
    answerGroundedness: { minimum: 0.93, gateType: "release-gate" as const },
    citationCoverage: { minimum: 0.99, gateType: "release-gate" as const },
    abstentionAccuracy: { minimum: 0.9, gateType: "release-gate" as const },
    permissionLeakageRate: { maximum: 0, gateType: "release-gate" as const },
    latencyP95Ms: { maximum: 850, gateType: "release-gate" as const },
    throughputQps: { minimum: 40, gateType: "release-gate" as const },
    costPerSuccessfulAnswer: { maximum: 0.02, currency: "EUR", gateType: "monitoring-only" as const },
    freshnessLagMs: { maximum: 240_000, gateType: "release-gate" as const }
  };
  assert.equal(EvaluationTargetsInputSchema.safeParse(targets).success, true);
  const plan = buildRagEvaluationPlan(workload, loadKnowledgeBase(), targets);
  assert.equal(RagEvaluationPlanSchema.safeParse(plan).success, true);
  assert.equal(plan.targets.length, 9);
  assert.equal(plan.releaseGates.length, 8);
  assert.deepEqual(plan.monitoringMetrics.map(({ concern }) => concern), ["cost"]);
  assert.equal(plan.thresholdEstablishment.length, 0);
  assert.equal(plan.targets.find(({ concern }) => concern === "retrieval")?.unit, "ratio at k=10");
});

test("unknown targets receive provisional monitors and deterministic establishment guidance", () => {
  const plan = buildRagEvaluationPlan({
    corpus: { documentCount: context(1000) },
    security: { aclStrategy: required("none" as const) }
  }, loadKnowledgeBase());
  assert.equal(plan.targets.length, 9);
  assert.equal(plan.releaseGates.length, 0);
  assert.equal(plan.monitoringMetrics.length, 9);
  assert.deepEqual(plan.thresholdEstablishment.map(({ concern }) => concern), ["retrieval", "answer", "citation", "abstention", "leakage", "latency", "throughput", "cost", "freshness"]);
  assert.ok(plan.thresholdEstablishment.every(({ process, promotionRule }) => process.length >= 4 && promotionRule.includes("release gate")));
});

test("representative slices cover mandatory controls with positive and negative fixtures", () => {
  const kb = loadKnowledgeBase();
  const architecture = composeArchitecture(workload, kb);
  const plan = buildRagEvaluationPlan(workload, kb);
  const categories = new Set(plan.testSlices.map(({ category }) => category));
  for (const category of ["golden", "adversarial", "unanswerable", "permission", "freshness", "multilingual", "modality", "failure-recovery", "capacity"]) assert.ok(categories.has(category as never));
  for (const control of architecture.mandatory) {
    const fixture = plan.testSlices.find(({ validatesControlIds }) => validatesControlIds.includes(control.id));
    assert.ok(fixture, `missing test slice for ${control.id}`);
    assert.ok(fixture.positiveFixture.length > 0 && fixture.negativeFixture.length > 0);
  }
  const capacity = plan.testSlices.find(({ category }) => category === "capacity");
  assert.equal(capacity?.minimumCases, undefined);
  assert.match(capacity?.productionLikeRequirements.join(" ") ?? "", /traffic.*filter selectivity/i);
});

test("every selected enhancement and chunking choice has a removable experiment", () => {
  const kb = loadKnowledgeBase();
  const architecture = composeArchitecture(workload, kb);
  const plan = buildRagEvaluationPlan(workload, kb);
  assert.ok(plan.experiments.some(({ id }) => id === "experiment-chunking"));
  for (const component of architecture.recommended.filter(({ layer }) => ["query-enhancement", "context-construction"].includes(layer))) {
    const experiment = plan.experiments.find(({ decisionId }) => decisionId === component.id);
    assert.ok(experiment, `missing experiment for ${component.id}`);
    assert.ok(experiment?.baseline && experiment.candidate);
    assert.match(experiment?.removalDecision ?? "", /remove/i);
    assert.match(experiment?.rollbackCondition ?? "", /roll back/i);
  }
});

test("explicit recall and precision targets require k", () => {
  assert.equal(EvaluationTargetsInputSchema.safeParse({ retrieval: { metric: "recall-at-k", minimum: 0.8 } }).success, false);
  assert.equal(EvaluationTargetsInputSchema.safeParse({ retrieval: { metric: "mrr", minimum: 0.8 } }).success, true);
});

test("default advisory gates cover all nine concerns when no required targets are supplied", () => {
  const plan = buildRagEvaluationPlan(
    { corpus: { documentCount: context(1000) }, security: { aclStrategy: required("none" as const) } },
    loadKnowledgeBase()
  );
  assert.equal(plan.releaseGates.length, 0);
  assert.equal(plan.advisoryGates.length, 9);
  assert.deepEqual(
    plan.advisoryGates.map(({ concern }) => concern).sort(),
    ["abstention", "answer", "citation", "cost", "freshness", "latency", "leakage", "retrieval", "throughput"]
  );
  for (const gate of plan.advisoryGates) {
    assert.equal(gate.gateType, "monitoring-only");
    assert.equal(gate.provenance.length, 1);
    assert.equal(gate.provenance[0]?.sourceType, "policy-default");
    assert.equal(gate.provenance[0]?.sourceId, "default-advisory-gates-v0.2");
  }
  const groundedness = plan.advisoryGates.find(({ metric }) => metric === "groundedness");
  assert.equal(groundedness?.threshold, 0.8);
  const latency = plan.advisoryGates.find(({ metric }) => metric === "latency-p95");
  assert.equal(latency?.threshold, 2000);
  assert.equal(plan.monitoringMetrics.length, 9, "monitoringMetrics must be unchanged by advisory gates");
});

test("advisory gates are empty when the workload supplies a required target", () => {
  const plan = buildRagEvaluationPlan(
    { corpus: { documentCount: context(1000) }, quality: { groundedness: required(0.9) }, security: { aclStrategy: required("none" as const) } },
    loadKnowledgeBase()
  );
  assert.ok(plan.releaseGates.length > 0);
  assert.deepEqual(plan.advisoryGates, []);
});

test("advisory gates are empty when explicit targets include a release gate", () => {
  const plan = buildRagEvaluationPlan(
    { corpus: { documentCount: context(1000) }, security: { aclStrategy: required("none" as const) } },
    loadKnowledgeBase(),
    { answerGroundedness: { minimum: 0.85 } }
  );
  assert.ok(plan.releaseGates.length > 0, "explicit targets default to gateType release-gate");
  assert.deepEqual(plan.advisoryGates, []);
});

test("claim-verification emits polarity-specific gates, direction slices, and polarity experiment metrics", () => {
  const plan = buildRagEvaluationPlan(
    {
      task: { description: { strength: "required" as const, value: "Verify whether each retrieved clause is supporting or contradicting the claim." } },
      corpus: {
        documentCount: { strength: "required" as const, value: 20000 },
        languages: { strength: "required" as const, value: ["en", "de", "fr"] }
      },
      security: { aclStrategy: { strength: "required" as const, value: "metadata-filter" } }
    },
    loadKnowledgeBase()
  );
  const metrics = plan.targets.map(({ metric }) => metric);
  assert.ok(metrics.includes("support-recall-at-k"));
  assert.ok(metrics.includes("contradiction-recall-at-k"));

  const directions = plan.testSlices.find(({ id }) => id === "cross-language-directions");
  assert.ok(directions, "cross-language-directions slice missing");
  assert.equal(directions.composition.length, 6); // 3 languages -> 6 ordered pairs
  assert.ok(directions.composition.some((entry) => entry.startsWith("en->de")));

  const reranking = plan.experiments.find(({ id }) => id === "experiment-reranking-enhancement");
  if (reranking) {
    assert.ok(reranking.successMetrics.includes("support-recall@k"));
    assert.ok(reranking.successMetrics.includes("contradiction-recall@k"));
    assert.ok(!reranking.successMetrics.includes("ndcg"));
  }
});

test("non-claim-verification plans carry no polarity gates", () => {
  const plan = buildRagEvaluationPlan(
    {
      task: { description: { strength: "required" as const, value: "Answer questions from our product manuals." } },
      corpus: { documentCount: { strength: "required" as const, value: 5000 } },
      security: { aclStrategy: { strength: "required" as const, value: "none" } }
    },
    loadKnowledgeBase()
  );
  assert.ok(plan.targets.every(({ metric }) => !metric.includes("support-recall") && !metric.includes("contradiction-recall")));
});
