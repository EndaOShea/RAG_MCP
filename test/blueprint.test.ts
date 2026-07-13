import assert from "node:assert/strict";
import test from "node:test";
import { ImplementationBlueprintSchema } from "../schemas/blueprint.js";
import { designImplementationBlueprint } from "../src/core/blueprint/index.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

function businessWorkload() {
  return {
    corpus: {
      documentCount: context(25_000),
      maximumDocumentTokens: context(60_000),
      formats: context(["pdf", "spreadsheet"]),
      contentTraits: context(["citation-sensitive"])
    },
    traffic: { peakQps: context(20) },
    latency: { timeoutMs: required(4_000) },
    ingestion: { freshnessSlaMs: required(300_000), deletionSlaMs: required(600_000) },
    security: { aclStrategy: required("metadata-filter" as const), auditRequired: required(true) },
    quality: { citationCoverage: required(0.98), abstentionAccuracy: required(0.95) }
  };
}

test("implementation blueprint validates independently and marks every recommendation with provenance", () => {
  const blueprint = designImplementationBlueprint(businessWorkload(), loadKnowledgeBase());
  assert.equal(ImplementationBlueprintSchema.safeParse(blueprint).success, true);

  const recommendations: Array<{ disposition: string; provenance: unknown[] }> = [];
  function visit(value: unknown): void {
    if (!value || typeof value !== "object") return;
    if ("disposition" in value && "provenance" in value) recommendations.push(value as typeof recommendations[number]);
    for (const child of Object.values(value)) visit(child);
  }
  visit(blueprint);
  assert.ok(recommendations.length > 50);
  assert.ok(recommendations.every(({ provenance }) => provenance.length > 0));
  assert.ok(recommendations.some(({ disposition }) => disposition === "unresolved"));
});

test("ingestion DAG defines traceable records, deterministic ordering, quality gates, and failure handling", () => {
  const blueprint = designImplementationBlueprint(businessWorkload(), loadKnowledgeBase());
  assert.deepEqual(blueprint.ingestion.dag.map(({ order }) => order), [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(blueprint.ingestion.dag.every(({ qualityGates, failureAction }) => qualityGates.length > 0 && failureAction.includes("quarantine")));
  assert.ok(["source-record", "document-record", "chunk-record", "table-record", "image-record", "acl-record"].every((id) => blueprint.ingestion.records.some((record) => record.id === id)));
  assert.match(blueprint.ingestion.deletionPolicy.policy, /tombstone/i);
  assert.match(blueprint.ingestion.lineagePolicy.policy, /sourceId.*documentId.*version/i);
});

test("retrieval and generation form an authorized request path with concrete defaults and fallbacks", () => {
  const blueprint = designImplementationBlueprint(businessWorkload(), loadKnowledgeBase());
  assert.equal(blueprint.retrieval.stages[0].id, "authorize-query");
  assert.deepEqual(blueprint.retrieval.stages.map(({ order }) => order), blueprint.retrieval.stages.map((_, index) => index + 1));
  assert.ok(blueprint.retrieval.stages.some(({ id, candidateCount }) => id === "retrieve-candidates" && candidateCount !== undefined));
  assert.ok(blueprint.retrieval.stages.every(({ timeoutMs }) => timeoutMs !== undefined));
  assert.ok(blueprint.authorization.enforcementPoints.some(({ id, policy }) => id === "retriever-filter" && policy.includes("before top-k")));
  assert.match(blueprint.retrieval.contextBudget.policy, /tokens.*passages/i);
  for (const id of ["citations", "abstention", "source-conflict", "request-timeout"]) {
    const contract = blueprint.generation.policies.find((candidate) => candidate.id === id);
    assert.ok(contract?.fallback.length);
  }
});

test("multimodal foundations expose their lexical and dense fusion path", () => {
  const blueprint = designImplementationBlueprint({
    corpus: {
      documentCount: context(5000),
      formats: required(["pdf"]),
      modalities: required(["text", "image"])
    },
    security: { aclStrategy: required("none" as const) }
  }, loadKnowledgeBase());

  assert.ok(blueprint.retrieval.stages.some(({ id }) => id === "fuse-candidates"));
  assert.deepEqual(blueprint.retrieval.stages.map(({ order }) => order), blueprint.retrieval.stages.map((_, index) => index + 1));
});

test("operations cover topology, telemetry, backup, reindex, migration, and rollback", () => {
  const blueprint = designImplementationBlueprint({
    corpus: { documentCount: context(1000) },
    security: { aclStrategy: required("none" as const) },
    reliability: { localOnly: required(true), offlineRequired: required(true) }
  }, loadKnowledgeBase());
  assert.match(blueprint.deployment.topology, /no runtime network dependency/i);
  assert.ok(["service", "queue", "worker", "index", "cache", "policy-engine"].every((kind) => blueprint.deployment.services.some((service) => service.kind === kind)));
  assert.ok(["log", "trace", "metric"].every((signal) => blueprint.observability.some(({ signals }) => signals.includes(signal as "log"))));
  assert.deepEqual(blueprint.lifecycle.map(({ id }) => id), ["backup-restore", "reindex", "migration", "configuration-rollback"]);
  assert.ok(blueprint.lifecycle.every(({ rollback }) => rollback.length > 0));
});

test("schema rejects broken DAG dependencies and architecture references", () => {
  const blueprint = structuredClone(designImplementationBlueprint(businessWorkload(), loadKnowledgeBase()));
  blueprint.ingestion.dag[0].dependsOn.push("missing-step");
  blueprint.architecture.edges[0].to = "missing-node";
  const result = ImplementationBlueprintSchema.safeParse(blueprint);
  assert.equal(result.success, false);
  if (!result.success) assert.ok(result.error.issues.length >= 2);
});
