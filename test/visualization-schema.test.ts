import assert from "node:assert/strict";
import test from "node:test";
import {
  RagVisualGuidanceSchema,
  VisualAlternativeSchema,
  VisualAlternativeRoleSchema,
  VisualClaimStatusSchema,
  VisualComparisonChangeSchema,
  VisualComparisonChangeKindSchema,
  VisualComparisonSchema,
  VisualEdgeSchema,
  VisualGraphSchema,
  VisualGroupSchema,
  VisualGroupKindSchema,
  VisualHardRequirementStatusSchema,
  VisualLaneSchema,
  VisualLayoutHintSchema,
  VisualLegendEntrySchema,
  VisualLegendSchema,
  VisualNodeSchema,
  VisualNodeKindSchema,
  VisualPropertySchema,
  VisualTradeOffSchema,
  VisualValidationExperimentSchema,
  VisualViewSchema,
  VisualViewKindSchema,
  VisualWalkthroughBehaviorSchema,
  VisualWalkthroughSchema,
  VisualWalkthroughScenarioSchema,
  VisualWalkthroughStepSchema,
  type RagVisualGuidance
} from "../schemas/visualization.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { designRagVisualGuidance } from "../src/core/visualization/index.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const provenance = [{
  sourceType: "policy-default" as const,
  sourceId: "visual-schema-test",
  rationale: "The fixture exercises the renderer-neutral visual contract."
}];

function graph(summary: string) {
  return {
    views: [
      {
        id: "view:system", kind: "system" as const, label: "System", summary,
        reason: "Show the complete recommendation.", lanes: ["query" as const],
        nodeIds: ["node:retriever"], edgeIds: [], groupIds: [],
        layoutHint: { direction: "left-to-right" as const, importance: "primary" as const }, provenance
      },
      {
        id: "view:query", kind: "query" as const, label: "Query", summary,
        reason: "Focus on request-time behavior.", lanes: ["query" as const],
        nodeIds: ["node:retriever"], edgeIds: [], groupIds: [], provenance
      }
    ],
    nodes: [{
      id: "node:retriever", sourceId: "hybrid-rag", label: "Hybrid retriever",
      kind: "retriever" as const, lane: "query" as const, disposition: "required" as const,
      summary, reason: "The workload needs lexical and semantic recall.",
      configuration: { candidateCount: 50, modes: ["lexical", "dense"] },
      properties: [{
        id: "property:retriever:candidates", label: "Candidates", value: 50,
        summary: "Starting candidate count before reranking.", provenance
      }],
      provenance
    }],
    edges: [],
    groups: []
  };
}

function alternative(id: string, role: "simpler-baseline" | "recommended", summary: string) {
  return {
    id, role, label: role === "recommended" ? "Recommended" : "Simpler baseline",
    summary, reason: "This option is a deployable candidate.", configuration: {},
    hardRequirements: {
      status: "satisfied" as const,
      requirementIds: ["requirement:grounding"],
      explanation: "All mandatory workload requirements are preserved.", provenance
    },
    tradeOffs: [{
      id: `tradeoff:${id}`, label: "Recall and complexity", summary,
      benefit: "Retains a bounded retrieval path.", cost: "Requires retrieval evaluation.", provenance
    }],
    validationExperiments: [{
      id: `experiment:${id}`, label: "Retrieval evaluation",
      hypothesis: "The option meets the retrieval target.",
      method: "Evaluate against representative queries.",
      successCriterion: "Meet the declared release gate.", provenance
    }],
    graph: graph(summary),
    provenance
  };
}

function validGuidance(): RagVisualGuidance {
  return {
    visualizationSchemaVersion: "0.1",
    id: "guidance:fixture",
    label: "RAG visual guidance",
    summary: "Renderer-neutral architecture guidance for a representative workload.",
    claimStatus: {
      status: "architectural-guidance-unvalidated",
      metricBasis: "caller-supplied-targets-and-qualitative-estimates",
      measuredResultsPresent: false,
      confidenceScore: 72,
      confidenceLevel: "medium",
      informationGainQuestions: [{
        question: "What is the representative retrieval target?",
        expectedImpact: "The answer may change component ranking."
      }],
      disclaimer: "This guidance is not a measured workload result and must be validated on representative data."
    },
    recommendedAlternativeId: "alternative:recommended",
    legend: {
      title: "Diagram legend",
      summary: "Text and shape cues remain meaningful without color.",
      entries: [{
        id: "legend:required", category: "disposition", value: "required", label: "Required",
        description: "A mandatory part of the deployable architecture.", textMarker: "[required]", visualCue: "text-badge"
      }]
    },
    alternatives: [
      alternative("alternative:baseline", "simpler-baseline", "A smaller hard-constraint-safe option."),
      alternative("alternative:recommended", "recommended", "The primary workload-specific option.")
    ],
    walkthroughs: [{
      id: "walkthrough:normal-query", alternativeId: "alternative:recommended",
      scenario: "normal-query", label: "Normal query", summary: "Trace a successful request.",
      steps: [{
        id: "step:retrieve", order: 1, label: "Retrieve", summary: "Retrieve authorized evidence.",
        reason: "Evidence is required before grounded generation.", nodeIds: ["node:retriever"], edgeIds: [],
        explanation: "The retriever returns only evidence authorized for this request.",
        inputs: ["authorized query"], outputs: ["bounded candidates"], configuration: { candidateCount: 50 },
        expectedOutcome: "A bounded candidate set is produced.", provenance
      }],
      provenance
    }],
    comparisons: [{
      id: "comparison:baseline-to-recommended",
      fromAlternativeId: "alternative:baseline", toAlternativeId: "alternative:recommended",
      label: "Baseline to recommended", summary: "Compare the retrieval configuration.",
      changes: [{
        id: "change:retriever", change: "changed", subjectKind: "node", subjectId: "node:retriever",
        label: "Retriever configuration", summary: "The recommendation uses workload-specific tuning.",
        reason: "The primary option optimizes soft preferences after hard-fit filtering.", configuration: {}, provenance
      }],
      tradeOffs: [{
        id: "tradeoff:comparison", label: "Tuning effort", summary: "More tuning for stronger fit.",
        benefit: "Improves expected retrieval fit.", cost: "Adds evaluation effort.", provenance
      }],
      validationExperiments: [{
        id: "experiment:comparison", label: "Option comparison",
        hypothesis: "The recommended option improves retrieval without violating guardrails.",
        method: "Run both options against identical representative slices.",
        successCriterion: "The primary metric improves and every guardrail passes.", provenance
      }],
      provenance
    }],
    provenance
  };
}

test("complete visual guidance validates independently of transport or renderer", () => {
  const guidance = validGuidance();
  assert.equal(RagVisualGuidanceSchema.safeParse(guidance).success, true);
  assert.equal(guidance.alternatives[1].graph.nodes.length, 1);
  assert.deepEqual(guidance.alternatives[1].graph.views.map(({ nodeIds }) => nodeIds), [
    ["node:retriever"], ["node:retriever"]
  ]);
});

test("every visual object schema validates independently", () => {
  const input = phase10Workloads.find(({ id }) => id === "baseline-business-documents")!.input;
  const guidance = designRagVisualGuidance(input, loadKnowledgeBase());
  const alternative = guidance.alternatives.find(({ role }) => role === "recommended")!;
  const graph = alternative.graph;
  const property = validGuidance().alternatives[1].graph.nodes[0].properties[0];
  const view = graph.views.find(({ layoutHint }) => layoutHint)!;
  const walkthrough = guidance.walkthroughs[0];
  const comparison = guidance.comparisons[0];

  assert.ok(property);
  assert.ok(view.layoutHint);
  assert.ok(walkthrough);
  assert.ok(comparison);
  for (const [schema, value] of [
    [VisualPropertySchema, property],
    [VisualLayoutHintSchema, view.layoutHint],
    [VisualNodeSchema, graph.nodes[0]],
    [VisualEdgeSchema, graph.edges[0]],
    [VisualGroupSchema, graph.groups[0]],
    [VisualViewSchema, view],
    [VisualLegendEntrySchema, guidance.legend.entries[0]],
    [VisualLegendSchema, guidance.legend],
    [VisualClaimStatusSchema, guidance.claimStatus],
    [VisualGraphSchema, graph],
    [VisualHardRequirementStatusSchema, alternative.hardRequirements],
    [VisualTradeOffSchema, alternative.tradeOffs[0]],
    [VisualValidationExperimentSchema, alternative.validationExperiments[0]],
    [VisualAlternativeSchema, alternative],
    [VisualWalkthroughStepSchema, walkthrough.steps[0]],
    [VisualWalkthroughSchema, walkthrough],
    [VisualComparisonChangeSchema, comparison.changes[0]],
    [VisualComparisonSchema, comparison],
    [RagVisualGuidanceSchema, guidance]
  ] as const) schema.parse(value);
});

test("controlled visual vocabularies expose every Phase 2 value", () => {
  assert.deepEqual(VisualViewKindSchema.options, ["system", "ingestion", "query", "deployment", "lifecycle", "validation"]);
  assert.deepEqual(VisualLaneSchema.options, ["ingestion", "query", "governance", "operations"]);
  assert.deepEqual(VisualGroupKindSchema.options, ["service-boundary", "index-set", "tenant-boundary", "trust-boundary", "cache-boundary", "external-system"]);
  assert.deepEqual(VisualAlternativeRoleSchema.options, ["simpler-baseline", "recommended", "runner-up", "enhanced"]);
  assert.deepEqual(VisualComparisonChangeKindSchema.options, ["added", "removed", "changed", "unchanged"]);
  assert.deepEqual(VisualWalkthroughScenarioSchema.options, [
    "normal-query", "permission-allow", "permission-deny", "freshness-update", "source-deletion",
    "empty-retrieval", "retriever-timeout", "reranker-timeout", "parser-failure", "partial-source-failure"
  ]);
  assert.deepEqual(VisualWalkthroughBehaviorSchema.options, ["fail-open", "fail-closed", "degraded", "retry", "abstain"]);
  assert.ok(VisualNodeKindSchema.options.includes("policy-enforcer"));
});

test("graph and walkthrough references must resolve without duplicating visual nodes", () => {
  const guidance = validGuidance();
  guidance.alternatives[1].graph.views[0].nodeIds.push("node:missing");
  guidance.walkthroughs[0].steps[0].edgeIds.push("edge:missing");
  const result = RagVisualGuidanceSchema.safeParse(guidance);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error.issues.some(({ message }) => /Unknown view node reference/.test(message)));
    assert.ok(result.error.issues.some(({ message }) => /Unknown walkthrough edge reference/.test(message)));
  }
});

test("group membership and preferred-group references must resolve", () => {
  const guidance = validGuidance();
  const recommended = guidance.alternatives[1];
  recommended.graph.groups.push({
    id: "group:query", label: "Query boundary", kind: "service-boundary",
    memberNodeIds: ["node:missing"], disposition: "required",
    summary: "The request-time service boundary.", reason: "Keep query responsibilities together.",
    configuration: {}, properties: [], provenance
  });
  recommended.graph.views[0].layoutHint = {
    direction: "left-to-right", preferredGroupId: "group:missing"
  };
  const result = RagVisualGuidanceSchema.safeParse(guidance);

  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error.issues.some(({ message }) => /Unknown group node reference/.test(message)));
    assert.ok(result.error.issues.some(({ message }) => /Unknown preferred group reference/.test(message)));
  }
});

test("provenance is mandatory throughout the visual contract", () => {
  const guidance = validGuidance() as unknown as Record<string, any>;
  guidance.alternatives[1].graph.nodes[0].provenance = [];
  guidance.walkthroughs[0].steps[0].provenance = [];
  guidance.comparisons[0].changes[0].provenance = [];
  assert.equal(RagVisualGuidanceSchema.safeParse(guidance).success, false);
});

test("alternatives are constraint-safe and comparisons reference real structural subjects", () => {
  const unsafe = validGuidance() as unknown as Record<string, any>;
  unsafe.alternatives[0].hardRequirements.status = "violated";
  assert.equal(RagVisualGuidanceSchema.safeParse(unsafe).success, false);

  const invalidComparison = validGuidance();
  invalidComparison.comparisons[0].changes[0].subjectId = "node:missing";
  const result = RagVisualGuidanceSchema.safeParse(invalidComparison);
  assert.equal(result.success, false);
  if (!result.success) assert.ok(result.error.issues.some(({ message }) => /inconsistent with changed/.test(message)));
});

test("schema bounds content and rejects authoritative pixel positioning", () => {
  const tooMany = validGuidance() as unknown as Record<string, any>;
  tooMany.alternatives = Array.from({ length: 5 }, (_, index) => ({
    ...structuredClone(tooMany.alternatives[1]), id: `alternative:copy-${index}`
  }));
  assert.equal(RagVisualGuidanceSchema.safeParse(tooMany).success, false);

  const pixelPositioned = validGuidance() as unknown as Record<string, any>;
  pixelPositioned.alternatives[1].graph.views[0].layoutHint.x = 120;
  assert.equal(RagVisualGuidanceSchema.safeParse(pixelPositioned).success, false);

  const longLabel = validGuidance();
  longLabel.label = "x".repeat(121);
  assert.equal(RagVisualGuidanceSchema.safeParse(longLabel).success, false);
});
