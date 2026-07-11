import assert from "node:assert/strict";
import test from "node:test";
import type { WorkloadSpecificationInput } from "../schemas/workload.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import { analyzeWorkloadSpecification } from "../src/core/specification.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

type Golden = {
  id: string;
  input: WorkloadSpecificationInput;
  mandatory: string[];
  recommended: string[];
};

const approvedGoldens: Golden[] = [
  {
    id: "baseline-business-documents",
    input: { corpus: { documentCount: context(5000) }, security: { aclStrategy: required("none") } },
    mandatory: [],
    recommended: ["hybrid-rag", "reranking-enhancement", "citation-policy", "operations-baseline"]
  },
  {
    id: "secure-fresh-audited-pdfs",
    input: {
      corpus: { documentCount: required(25000), formats: required(["pdf"]), contentTraits: required(["permissions", "freshness"]) },
      ingestion: { updatesPerHour: required(50), freshnessSlaMs: required(300000) },
      security: { aclStrategy: required("metadata-filter"), auditRequired: required(true) }
    },
    mandatory: ["permissioned-rag", "freshness-aware-rag", "audit-control"],
    recommended: ["hybrid-rag", "parent-child-rag", "reranking-enhancement", "citation-policy", "operations-baseline"]
  },
  {
    id: "multimodal-image-corpus",
    input: {
      constraints: required(["multimodal"]),
      corpus: { documentCount: required(10000), modalities: required(["text", "image"]) },
      security: { aclStrategy: required("none") }
    },
    mandatory: [],
    recommended: ["multimodal-rag", "reranking-enhancement", "citation-policy", "operations-baseline"]
  },
  {
    id: "governed-structured-aggregation",
    input: {
      constraints: required(["structured"]),
      corpus: { documentCount: required(10000), queryTypes: required(["aggregation"]) },
      security: { aclStrategy: required("database-row-level-security") }
    },
    mandatory: ["permissioned-rag"],
    recommended: ["sql-structured-rag", "citation-policy", "operations-baseline", "structured-tool-policy"]
  },
  {
    id: "relationship-heavy-multi-hop",
    input: {
      constraints: required(["graph"]),
      corpus: { documentCount: required(10000), contentTraits: required(["relationships", "multi-hop"]) },
      security: { aclStrategy: required("none") }
    },
    mandatory: [],
    recommended: ["graph-rag", "multi-hop-rag", "citation-policy", "operations-baseline", "abstention-policy"]
  },
  {
    id: "federated-routed-authorized-sources",
    input: {
      corpus: { documentCount: required(100000), contentTraits: required(["federated", "routing"]) },
      security: { aclStrategy: required("external-policy-engine") }
    },
    mandatory: ["permissioned-rag"],
    recommended: ["hybrid-rag", "reranking-enhancement", "router-rag", "citation-policy", "operations-baseline"]
  },
  {
    id: "offline-local-low-latency",
    input: {
      constraints: required(["offline", "low_latency"]), corpus: { documentCount: required(3000) },
      latency: { p95Ms: required(300) }, security: { aclStrategy: required("none") },
      reliability: { localOnly: required(true), offlineRequired: required(true) },
      operational: { deploymentPreference: required(["local"]) }
    },
    mandatory: ["local-execution-control"],
    recommended: ["hybrid-rag", "reranking-enhancement", "citation-policy", "operations-baseline"]
  },
  {
    id: "multilingual-corpus",
    input: { corpus: { documentCount: required(20000), languages: required(["en", "fr", "de"]) }, security: { aclStrategy: required("none") } },
    mandatory: [],
    recommended: ["hybrid-rag", "reranking-enhancement", "citation-policy", "operations-baseline"]
  },
  {
    id: "conversational-multi-hop",
    input: {
      corpus: { documentCount: required(8000), queryTypes: required(["conversational", "multi-hop"]), contentTraits: required(["conversational", "multi-hop"]) },
      security: { aclStrategy: required("none") }
    },
    mandatory: [],
    recommended: ["hybrid-rag", "reranking-enhancement", "conversational-rag", "multi-hop-rag", "citation-policy", "operations-baseline", "abstention-policy"]
  },
  {
    id: "high-throughput-repeated-questions",
    input: {
      corpus: { documentCount: required(100000), contentTraits: required(["high-throughput", "repeated_questions"]) },
      traffic: { peakQps: required(100) }, security: { aclStrategy: required("none") }
    },
    mandatory: [],
    recommended: ["hybrid-rag", "reranking-enhancement", "cache-aware-rag", "citation-policy", "operations-baseline"]
  }
];

test("approved Phase 10 workloads preserve complete component composition", async (t) => {
  const kb = loadKnowledgeBase();
  for (const golden of approvedGoldens) {
    await t.test(golden.id, () => {
      const plan = composeArchitecture(golden.input, kb);
      assert.deepEqual(plan.mandatory.map(({ id }) => id), golden.mandatory);
      assert.deepEqual(plan.recommended.map(({ id }) => id), golden.recommended);
      assert.equal(plan.recommended.filter(({ layer }) => layer === "retrieval-foundation").length, 1);
      const selectedFoundation = plan.recommended.find(({ layer }) => layer === "retrieval-foundation")!;
      assert.equal(plan.candidateEvaluations.find(({ componentId }) => componentId === selectedFoundation.id)?.eligible, true);
      assert.ok(plan.mandatory.every(({ triggeringRequirements }) => triggeringRequirements.length > 0));
    });
  }
});

test("incompatible and incomplete specifications stop before composition", () => {
  const kb = loadKnowledgeBase();
  const incompatible = analyzeWorkloadSpecification({
    corpus: { documentCount: required(1000) }, security: { aclStrategy: required("none") },
    reliability: { localOnly: required(true) }, operational: { deploymentPreference: required(["managed"]) }
  }, kb);
  assert.ok(incompatible.contradictions.length > 0);
  assert.equal(incompatible.canSelectArchitecture, false);
  assert.throws(() => composeArchitecture(incompatible.normalized, kb), /contradictory workload/);

  const incomplete = analyzeWorkloadSpecification({}, kb);
  assert.equal(incomplete.canSelectArchitecture, false);
  assert.deepEqual(incomplete.clarificationQuestions.filter(({ blocking }) => blocking).map(({ id }) => id), [
    "corpus-scale", "authorization-model"
  ]);
});

test("semantically equivalent normalized input is deterministic", () => {
  const kb = loadKnowledgeBase();
  const canonical = composeArchitecture({
    constraints: required(["low_latency"]), corpus: { documentCount: required(5000), formats: required(["pdf"]) },
    security: { aclStrategy: required("metadata-filter") }
  }, kb);
  const aliases = composeArchitecture({
    constraints: required(["low-latency"]), corpus: { documentCount: required(5000), formats: required(["application/pdf"]) },
    security: { aclStrategy: required("metadata-filter") }
  }, kb);
  assert.deepEqual(aliases, canonical);
});
