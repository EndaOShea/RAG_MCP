import assert from "node:assert/strict";
import test from "node:test";
import type { FoundationCandidateEvaluation, PlannedComponent } from "../schemas/architecture.js";
import type { KnowledgeBase } from "../schemas/knowledge.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { calculateArchitectureConfidence } from "../src/core/planner/confidence.js";
import { evaluateFoundationConstraints } from "../src/core/planner/constraints.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import { compareFoundationCandidates, scoringPolicy } from "../src/core/planner/scoring.js";
import { analyzeWorkloadSpecification, normalizeWorkloadSpecification } from "../src/core/specification.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

test("hard constraints return every known exclusion reason", () => {
  const kb = structuredClone(loadKnowledgeBase()) as KnowledgeBase;
  const graphPattern = kb.ragPatterns.find(({ id }) => id === "graph-rag");
  const graphComponent = kb.architectureComponents.find(({ id }) => id === "graph-rag");
  assert.ok(graphPattern && graphComponent);
  graphPattern.localSupport = "no";
  const specification = normalizeWorkloadSpecification({
    constraints: required(["offline", "low_latency", "hybrid"]),
    corpus: { documentCount: required(20000000) },
    security: { aclStrategy: required("none") },
    reliability: { localOnly: required(true) },
    latency: { p95Ms: required(300) },
    operational: { deploymentPreference: required(["local"]) }
  }, kb);
  const evaluation = evaluateFoundationConstraints(graphComponent, specification, [], kb);

  assert.equal(evaluation.eligible, false);
  assert.ok(evaluation.exclusionReasons.length >= 4);
  assert.ok(evaluation.exclusionReasons.some((reason) => reason.includes("local-only")));
  assert.ok(evaluation.exclusionReasons.some((reason) => reason.includes("hybrid")));
  assert.ok(evaluation.exclusionReasons.some((reason) => reason.includes("documents")));
  assert.ok(evaluation.exclusionReasons.some((reason) => reason.includes("latency")));
});

test("authorization requirements exclude foundations without validated filtering", () => {
  const kb = loadKnowledgeBase();
  const specification = normalizeWorkloadSpecification({
    corpus: { documentCount: context(1000) },
    security: { aclStrategy: required("metadata-filter") }
  }, kb);
  const permissionControl: PlannedComponent = {
    id: "permissioned-rag",
    name: "Authorization",
    layer: "mandatory-control",
    classification: "control",
    status: "mandatory",
    reasons: ["Required"],
    triggeringRequirements: ["security.aclStrategy"],
    implementationConsequences: ["Filter before generation"],
    sourcePatternIds: ["permissioned-rag"]
  };
  const naive = kb.architectureComponents.find(({ id }) => id === "naive-rag");
  const hybrid = kb.architectureComponents.find(({ id }) => id === "hybrid-rag");
  assert.ok(naive && hybrid);

  assert.equal(evaluateFoundationConstraints(naive, specification, [permissionControl], kb).eligible, false);
  assert.equal(evaluateFoundationConstraints(hybrid, specification, [permissionControl], kb).eligible, true);
});

test("required retrieval capabilities are hard filters", () => {
  const cases = [
    { constraint: "hybrid", expected: "hybrid-rag" },
    { constraint: "structured", expected: "sql-structured-rag" },
    { constraint: "graph", expected: "graph-rag" },
    { constraint: "multimodal", expected: "multimodal-rag" }
  ];
  for (const { constraint, expected } of cases) {
    const plan = composeArchitecture({
      constraints: required([constraint]),
      corpus: { documentCount: context(5000) },
      security: { aclStrategy: required("none") }
    }, loadKnowledgeBase());
    assert.equal(
      plan.recommended.find(({ layer }) => layer === "retrieval-foundation")?.id,
      expected
    );
    assert.ok(plan.candidateEvaluations.find(({ componentId }) => componentId === expected)?.eligible);
  }
});

test("score totals are reconstructable from named dimensions and weights", () => {
  const plan = composeArchitecture({
    corpus: { documentCount: context(5000), formats: context(["pdf"]) },
    security: { aclStrategy: required("none") },
    operational: { costSensitivity: required("medium") }
  }, loadKnowledgeBase());
  const selected = plan.candidateEvaluations.find(({ componentId }) => componentId === "hybrid-rag");
  assert.ok(selected?.dimensions && selected.totalScore !== undefined);
  const reconstructed = Object.values(selected.dimensions).reduce((sum, dimension) => sum + dimension.weightedScore, 0);

  assert.equal(Math.round(reconstructed * 100) / 100, selected.totalScore);
  assert.equal(Object.values(scoringPolicy.weights).reduce((sum, weight) => sum + weight, 0), 1);
  assert.ok(Object.values(selected.dimensions).every(({ explanations }) => explanations.length > 0));
});

test("equal scores use explicit policy rank rather than input or alphabetical order", () => {
  const lowerPriority: FoundationCandidateEvaluation = {
    componentId: "naive-rag",
    eligible: true,
    exclusionReasons: [],
    totalScore: 75,
    tieBreakerRank: 1
  };
  const higherPriority: FoundationCandidateEvaluation = {
    componentId: "hybrid-rag",
    eligible: true,
    exclusionReasons: [],
    totalScore: 75,
    tieBreakerRank: 0
  };

  assert.deepEqual(
    [lowerPriority, higherPriority].sort(compareFoundationCandidates).map(({ componentId }) => componentId),
    ["hybrid-rag", "naive-rag"]
  );
});

test("confidence rises with specification completeness and reports information gains", () => {
  const kb = loadKnowledgeBase();
  const sparse = composeArchitecture({
    corpus: { documentCount: context(5000) },
    security: { aclStrategy: required("none") }
  }, kb);
  const complete = composeArchitecture({
    constraints: context([]),
    corpus: {
      documentCount: context(5000),
      formats: context(["pdf"]),
      languages: context(["en"]),
      queryTypes: context(["fact-lookup"])
    },
    traffic: { peakQps: context(10) },
    latency: { p95Ms: context(1500) },
    ingestion: { updatesPerHour: context(0) },
    security: { aclStrategy: required("none"), tenancyModel: context("single-tenant") },
    reliability: { localOnly: context(false), availabilityTargetPercent: context(99.5) },
    quality: { groundedness: context(0.9) },
    operational: { existingInfrastructure: context(["postgresql"]), costSensitivity: context("medium") }
  }, kb);

  assert.ok(complete.confidence.factors.specificationCompleteness > sparse.confidence.factors.specificationCompleteness);
  assert.ok(complete.confidence.score > sparse.confidence.score);
  assert.ok(sparse.confidence.informationGains.length > 0);
  assert.equal(complete.confidence.informationGains.length, 0);
});

test("close candidates lower confidence predictably", () => {
  const kb = loadKnowledgeBase();
  const input = {
    corpus: { documentCount: context(5000) },
    security: { aclStrategy: required("none" as const) }
  };
  const analysis = analyzeWorkloadSpecification(input, kb);
  const plan = composeArchitecture(input, kb);
  const selected = [...plan.mandatory, ...plan.recommended];
  const eligible = plan.candidateEvaluations.filter(({ eligible }) => eligible);
  assert.ok(eligible.length >= 2 && eligible[0].totalScore !== undefined);
  const close = structuredClone(plan.candidateEvaluations);
  const separated = structuredClone(plan.candidateEvaluations);
  close[1].totalScore = (close[0].totalScore ?? 0) - 1;
  separated[1].totalScore = (separated[0].totalScore ?? 0) - 25;
  const certainty = new Map(plan.candidateEvaluations.map(({ componentId }) => [componentId, {
    eligible: true,
    exclusionReasons: [],
    capabilityCertainty: 100
  }]));

  const closeConfidence = calculateArchitectureConfidence(analysis, selected, close, certainty, kb);
  const separatedConfidence = calculateArchitectureConfidence(analysis, selected, separated, certainty, kb);
  assert.ok(closeConfidence.factors.candidateSeparation < separatedConfidence.factors.candidateSeparation);
  assert.ok(closeConfidence.score < separatedConfidence.score);
});
