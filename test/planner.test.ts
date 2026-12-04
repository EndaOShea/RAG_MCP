import assert from "node:assert/strict";
import test from "node:test";
import { CompositionalArchitecturePlanSchema } from "../schemas/architecture.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import { selectMandatoryControls } from "../src/core/planner/controls.js";
import { normalizeWorkloadSpecification } from "../src/core/specification.js";
import type { KnowledgeBase } from "../schemas/knowledge.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

function baselineSpecification() {
  return {
    corpus: { documentCount: context(5000) },
    security: { aclStrategy: required("none" as const) }
  };
}

test("every RAG pattern has exactly one architecture classification", () => {
  const kb = loadKnowledgeBase();
  assert.equal(kb.architecturePatternClassifications.length, kb.ragPatterns.length);
  assert.deepEqual(
    new Set(kb.architecturePatternClassifications.map(({ patternId }) => patternId)),
    new Set(kb.ragPatterns.map(({ id }) => id))
  );
});

test("mandatory controls derive permission, tenancy, freshness, deletion, locality, residency, and audit", () => {
  const kb = loadKnowledgeBase();
  const specification = normalizeWorkloadSpecification({
    corpus: { documentCount: context(10000), contentTraits: required(["permissions", "freshness"]) },
    ingestion: {
      updatesPerHour: required(10),
      freshnessSlaMs: required(60000),
      deletionsPerHour: required(2),
      deletionSlaMs: required(30000)
    },
    security: {
      aclStrategy: required("external-policy-engine"),
      tenancyModel: required("isolated-index"),
      tenantCount: required(20),
      dataResidency: required(["eu-west"]),
      auditRequired: required(true)
    },
    reliability: { localOnly: required(true), offlineRequired: required(true) },
    operational: { deploymentPreference: required(["local"]) }
  }, kb);
  const controls = selectMandatoryControls(specification, kb.architectureComponents);
  const ids = controls.map(({ id }) => id);

  assert.deepEqual(ids, [
    "permissioned-rag",
    "freshness-aware-rag",
    "local-execution-control",
    "residency-control",
    "audit-control"
  ]);
  assert.ok(controls.every(({ status }) => status === "mandatory"));
  assert.ok(controls.every(({ triggeringRequirements, implementationConsequences }) =>
    triggeringRequirements.length > 0 && implementationConsequences.length > 0
  ));

  const selectedCatalog = kb.architectureComponents.filter(({ id }) => ids.includes(id));
  const responsibilities = selectedCatalog.flatMap(({ responsibilities }) => responsibilities);
  for (const responsibility of [
    "authorization-enforcement",
    "tenant-isolation",
    "freshness-enforcement",
    "deletion-propagation",
    "locality-enforcement",
    "residency-enforcement",
    "auditability"
  ]) {
    assert.ok(responsibilities.includes(responsibility), `missing ${responsibility}`);
  }
});

test("permissioned fresh PDF workload produces a coherent layered design", () => {
  const kb = loadKnowledgeBase();
  const plan = composeArchitecture({
    corpus: {
      documentCount: context(25000),
      formats: required(["application/pdf"]),
      contentTraits: required(["permissions", "freshness"])
    },
    ingestion: { updatesPerHour: required(50), freshnessSlaMs: required(300000) },
    security: {
      aclStrategy: required("metadata-filter"),
      tenancyModel: required("isolated-index"),
      tenantCount: context(10),
      auditRequired: required(true)
    },
    operational: { businessCritical: context(true) }
  }, kb);

  assert.deepEqual(plan.mandatory.map(({ id }) => id), ["permissioned-rag", "freshness-aware-rag", "audit-control"]);
  for (const id of ["hybrid-rag", "parent-child-rag", "reranking-enhancement", "citation-policy", "operations-baseline"]) {
    assert.ok(plan.selectedComponentIds.includes(id), `missing ${id}`);
  }
  assert.ok(plan.chunkingPlan.some(({ id, sourceComponentIds }) => id === "parent-child" && sourceComponentIds.includes("parent-child-rag")));
  assert.ok(plan.retrievalPlan.some(({ id, sourceComponentIds }) =>
    id === "metadata-filtered-retrieval" &&
    sourceComponentIds.includes("permissioned-rag") &&
    sourceComponentIds.includes("freshness-aware-rag")
  ));
  assert.doesNotThrow(() => CompositionalArchitecturePlanSchema.parse(plan));
});

test("mandatory controls cannot be displaced by retrieval selection", () => {
  const plan = composeArchitecture({
    corpus: { documentCount: context(10), formats: context(["pdf"]) },
    security: { aclStrategy: required("document-filter") }
  }, loadKnowledgeBase());

  assert.equal(plan.mandatory[0]?.id, "permissioned-rag");
  assert.ok(plan.selectedComponentIds.includes("hybrid-rag"));
  assert.ok(!plan.rejected.some(({ id }) => id === "permissioned-rag"));
});

test("structured and abstention workloads attach required generation policies", () => {
  const plan = composeArchitecture({
    corpus: {
      documentCount: context(5000),
      queryTypes: required(["aggregation"]),
      contentTraits: required(["abstention"])
    },
    security: { aclStrategy: required("none") },
    quality: { abstentionAccuracy: required(0.9) }
  }, loadKnowledgeBase());

  assert.ok(plan.selectedComponentIds.includes("sql-structured-rag"));
  assert.ok(plan.selectedComponentIds.includes("structured-tool-policy"));
  assert.ok(plan.selectedComponentIds.includes("abstention-policy"));
  assert.ok(plan.selectedComponentIds.includes("corrective-rag"));
});

test("composition selects one retrieval foundation and rejects duplicate responsibility", () => {
  const kb = loadKnowledgeBase();
  const plan = composeArchitecture(baselineSpecification(), kb);
  const selectedCatalog = kb.architectureComponents.filter(({ id }) => plan.selectedComponentIds.includes(id));

  assert.equal(selectedCatalog.filter(({ layer }) => layer === "retrieval-foundation").length, 1);
  assert.equal(selectedCatalog.find(({ layer }) => layer === "retrieval-foundation")?.id, "hybrid-rag");
  assert.ok(plan.rejected.some(({ id, reasons }) => id === "naive-rag" && reasons.length > 0));
});

test("unsurfaced candidates cannot change downstream plans", () => {
  const kb = loadKnowledgeBase();
  const changed = structuredClone(kb) as KnowledgeBase;
  const rejectedGraph = changed.architectureComponents.find(({ id }) => id === "graph-rag");
  assert.ok(rejectedGraph);
  rejectedGraph.chunking = ["image-aware"];
  rejectedGraph.retrieval = ["graph-traversal"];

  const originalPlan = composeArchitecture(baselineSpecification(), kb);
  const changedPlan = composeArchitecture(baselineSpecification(), changed);
  assert.deepEqual(changedPlan.chunkingPlan, originalPlan.chunkingPlan);
  assert.deepEqual(changedPlan.retrievalPlan, originalPlan.retrievalPlan);
});

test("incomplete specifications do not silently produce an architecture", () => {
  assert.throws(
    () => composeArchitecture({}, loadKnowledgeBase()),
    /Cannot compose incomplete workload: corpus-scale, authorization-model/
  );
});

test("the refusal for an incomplete workload says what to supply", () => {
  assert.throws(
    () => composeArchitecture({}, loadKnowledgeBase()),
    (error: Error) => /\(set [a-z]+\.[A-Za-z]+/.test(error.message) && /\?/.test(error.message)
  );
});
