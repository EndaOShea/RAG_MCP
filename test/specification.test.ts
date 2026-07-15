import assert from "node:assert/strict";
import test from "node:test";
import {
  WorkloadSpecificationSchema,
  type WorkloadField,
  type WorkloadSpecificationInput
} from "../schemas/workload.js";
import { analyzeWorkloadSpecification, normalizeWorkloadSpecification } from "../src/core/specification.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const preferred = <T>(value: T) => ({ strength: "preferred" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

function fieldValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

test("workload schema represents the complete Phase 1 contract", () => {
  const specification = WorkloadSpecificationSchema.parse({
    id: "complete-business-workload",
    task: {
      description: required("Answer questions from English and German business documents."),
      examples: context(["What does the returns policy say?"])
    },
    constraints: required(["security", "low-latency"]),
    corpus: {
      documentCount: context(125000),
      estimatedChunkCount: context(2500000),
      totalPageCount: context(500000),
      minimumPagesPerDocument: context(1),
      averagePagesPerDocument: context(4),
      p95PagesPerDocument: context(20),
      maximumPagesPerDocument: context(1200),
      totalTokens: context(850000000),
      averageDocumentTokens: context(6800),
      maximumDocumentTokens: context(180000),
      formats: context(["pdf", "html"]),
      modalities: required(["text", "table", "image"]),
      languages: required(["en", "de"]),
      contentTraits: context(["permissions", "freshness"]),
      contentMix: context({ structuredPercent: 20, unstructuredPercent: 80 }),
      queryTypes: required(["fact-lookup", "cross-document-synthesis"])
    },
    traffic: {
      averageQps: context(12.5),
      peakQps: required(80),
      peakConcurrency: required(160),
      dailyQueryCount: context(450000)
    },
    latency: {
      p50Ms: preferred(800),
      p95Ms: required(2200),
      p99Ms: context(3500),
      timeoutMs: required(5000),
      streamingFirstTokenMs: preferred(500)
    },
    ingestion: {
      createsPerHour: context(200),
      updatesPerHour: required(500),
      deletionsPerHour: required(50),
      freshnessSlaMs: required(300000),
      deletionSlaMs: required(60000)
    },
    security: {
      tenancyModel: required("isolated-index"),
      tenantCount: context(40),
      aclStrategy: required("external-policy-engine"),
      dataResidency: required(["eu-west", "eu-central"]),
      piiClassification: required("confirmed"),
      retentionDays: required(365),
      auditRequired: required(true)
    },
    reliability: {
      availabilityTargetPercent: required(99.9),
      rpoMs: required(300000),
      rtoMs: required(1800000),
      localOnly: required(false),
      offlineRequired: required(false)
    },
    quality: {
      retrieval: required({ metric: "recall-at-k", minimum: 0.9, k: 20 }),
      groundedness: required(0.95),
      citationCoverage: required(0.98),
      abstentionAccuracy: required(0.9),
      permissionLeakageRate: required(0)
    },
    operational: {
      existingInfrastructure: context(["postgresql", "kubernetes"]),
      deploymentPreference: preferred(["server", "managed"]),
      teamCapabilities: context(["typescript", "postgresql", "kubernetes"]),
      costSensitivity: preferred("medium"),
      businessCritical: context(true)
    }
  });

  assert.equal(fieldValue(specification.corpus?.documentCount), 125000);
  assert.equal(fieldValue(specification.task?.description), "Answer questions from English and German business documents.");
  assert.equal(fieldValue(specification.corpus?.totalPageCount), 500000);
  assert.equal(fieldValue(specification.traffic?.peakConcurrency), 160);
  assert.equal(fieldValue(specification.latency?.streamingFirstTokenMs), 500);
  assert.equal(fieldValue(specification.ingestion?.freshnessSlaMs), 300000);
  assert.equal(fieldValue(specification.security?.retentionDays), 365);
  assert.equal(fieldValue(specification.reliability?.availabilityTargetPercent), 99.9);
  assert.equal(fieldValue(specification.quality?.permissionLeakageRate), 0);
  assert.deepEqual(fieldValue(specification.operational?.deploymentPreference), ["server", "managed"]);
});

test("workload schema represents every reviewed golden workload", () => {
  const workloads: Array<{ id: string; input: WorkloadSpecificationInput }> = [
    { id: "empty-input", input: {} },
    {
      id: "one-document",
      input: {
        corpus: {
          documentCount: context(1),
          formats: context(["pdf"]),
          contentTraits: context(["long-context"])
        }
      }
    },
    {
      id: "pdf-business-corpus",
      input: {
        corpus: { documentCount: context(5000), formats: context(["pdf"]) },
        operational: { businessCritical: context(true) }
      }
    },
    {
      id: "local-offline-corpus",
      input: {
        constraints: required(["offline"]),
        corpus: { documentCount: context(500), formats: context(["markdown"]) },
        reliability: { localOnly: required(true), offlineRequired: required(true) },
        operational: { deploymentPreference: required(["local"]) }
      }
    },
    {
      id: "permissioned-corpus",
      input: {
        corpus: {
          documentCount: context(25000),
          formats: context(["pdf"]),
          contentTraits: required(["permissions"])
        },
        security: { aclStrategy: required("metadata-filter") },
        operational: { businessCritical: context(true) }
      }
    },
    {
      id: "freshness-sensitive-corpus",
      input: {
        corpus: {
          documentCount: context(50000),
          formats: context(["html_markdown"]),
          contentTraits: required(["freshness"])
        },
        ingestion: { updatesPerHour: context(1), freshnessSlaMs: required(60000) }
      }
    },
    {
      id: "multimodal-corpus",
      input: {
        corpus: {
          documentCount: context(5000),
          formats: context(["image"]),
          modalities: required(["image"]),
          contentTraits: required(["multimodal-content"])
        }
      }
    },
    {
      id: "structured-sql-workload",
      input: {
        corpus: {
          documentCount: context(20000),
          formats: context(["api_json"]),
          contentTraits: required(["sql-structured"]),
          queryTypes: required(["structured-lookup", "aggregation"])
        }
      }
    },
    {
      id: "multilingual-workload",
      input: {
        corpus: {
          documentCount: context(20000),
          formats: context(["html_markdown"]),
          languages: required(["multiple"]),
          contentTraits: required(["multilingual"])
        }
      }
    },
    {
      id: "web-scale-workload",
      input: {
        corpus: {
          documentCount: context(10000001),
          formats: context(["html_markdown"]),
          contentTraits: required(["federated", "high-throughput"])
        },
        traffic: { dailyQueryCount: context(1000000) },
        operational: {
          deploymentPreference: required(["distributed"]),
          businessCritical: context(true)
        }
      }
    }
  ];

  for (const workload of workloads) {
    assert.doesNotThrow(() => WorkloadSpecificationSchema.parse({ id: workload.id, ...workload.input }));
  }
});

test("normalization preserves missing, explicit zero, explicit false, and declared unknown values", () => {
  const normalized = normalizeWorkloadSpecification({
    corpus: {
      documentCount: context(0),
      estimatedChunkCount: { strength: "unknown", reason: "Ingestion has not been sampled" }
    },
    security: { aclStrategy: required("none") },
    reliability: { localOnly: required(false), offlineRequired: context(false) },
    quality: { permissionLeakageRate: required(0) }
  });

  assert.equal(fieldValue(normalized.corpus?.documentCount), 0);
  assert.equal(fieldValue(normalized.reliability?.localOnly), false);
  assert.equal(fieldValue(normalized.quality?.permissionLeakageRate), 0);
  assert.equal("totalTokens" in (normalized.corpus ?? {}), false);
  assert.deepEqual(normalized.corpus?.estimatedChunkCount, {
    strength: "unknown",
    reason: "Ingestion has not been sampled"
  });

  const analysis = analyzeWorkloadSpecification(normalized);
  assert.equal(analysis.unknownValues.some(({ path }) => path === "corpus.documentCount"), false);
  assert.deepEqual(
    analysis.unknownValues.find(({ path }) => path === "corpus.estimatedChunkCount"),
    {
      path: "corpus.estimatedChunkCount",
      source: "declared",
      impact: "critical",
      blocking: false,
      reason: "Ingestion has not been sampled"
    }
  );
  assert.equal(analysis.canSelectArchitecture, true);
});

test("incomplete specifications return deterministic questions ordered by decision impact", () => {
  const analysis = analyzeWorkloadSpecification({});
  const questionIds = analysis.clarificationQuestions.map(({ id }) => id);

  assert.deepEqual(questionIds.slice(0, 4), [
    "corpus-scale",
    "authorization-model",
    "locality-and-deployment",
    "content-shape"
  ]);
  assert.ok(
    analysis.clarificationQuestions.every((question, index, questions) =>
      index === 0 || questions[index - 1].priority >= question.priority
    )
  );
  assert.deepEqual(analysis.assumptions, []);
  assert.equal(analysis.canSelectArchitecture, false);
  assert.equal(
    analysis.unknownValues.find(({ path }) => path === "corpus.documentCount")?.blocking,
    true
  );
  assert.equal(
    analysis.unknownValues.find(({ path }) => path === "operational.costSensitivity")?.blocking,
    false
  );
});

test("contradictory hard requirements prevent architecture selection", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: { documentCount: context(1000) },
    security: { aclStrategy: required("none") },
    reliability: { localOnly: required(true) },
    operational: { deploymentPreference: required(["managed"]) }
  });

  assert.deepEqual(analysis.contradictions, [
    {
      code: "LOCAL_ONLY_MANAGED_DEPLOYMENT",
      message: "A local-only workload cannot require a managed-only deployment.",
      fields: ["reliability.localOnly", "operational.deploymentPreference"]
    }
  ]);
  assert.equal(analysis.canSelectArchitecture, false);
});

test("analyzer reports all deterministic numeric contradictions", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: {
      documentCount: context(100),
      averageDocumentTokens: context(5000),
      maximumDocumentTokens: context(4000),
      contentMix: context({ structuredPercent: 25, unstructuredPercent: 50 })
    },
    traffic: { averageQps: context(20), peakQps: context(10) },
    latency: {
      p50Ms: preferred(1000),
      p95Ms: required(800),
      p99Ms: context(1200),
      timeoutMs: required(1000)
    },
    security: { aclStrategy: required("none") }
  });

  assert.deepEqual(
    analysis.contradictions.map(({ code }) => code),
    [
      "CONTENT_MIX_TOTAL",
      "MAX_DOCUMENT_BELOW_AVERAGE",
      "PEAK_QPS_BELOW_AVERAGE",
      "LATENCY_PERCENTILE_ORDER",
      "TIMEOUT_BELOW_LATENCY_BUDGET"
    ]
  );
});

test("workload schema rejects invalid ranges and incomplete retrieval targets", () => {
  assert.throws(() => WorkloadSpecificationSchema.parse({ corpus: { documentCount: context(-1) } }));
  assert.throws(() =>
    WorkloadSpecificationSchema.parse({ quality: { groundedness: required(1.01) } })
  );
  assert.throws(() =>
    WorkloadSpecificationSchema.parse({
      quality: { retrieval: required({ metric: "recall-at-k", minimum: 0.9 }) }
    })
  );
});

test("page distribution ordering and total bounds are validated", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: {
      documentCount: required(10),
      totalPageCount: required(20),
      minimumPagesPerDocument: required(3),
      averagePagesPerDocument: required(2),
      p95PagesPerDocument: required(8),
      maximumPagesPerDocument: required(7)
    },
    security: { aclStrategy: required("none") }
  });
  assert.deepEqual(analysis.contradictions.map(({ code }) => code), [
    "PAGE_DISTRIBUTION_ORDER",
    "PAGE_DISTRIBUTION_ORDER",
    "TOTAL_PAGES_BELOW_MINIMUM_RANGE"
  ]);
  assert.equal(analysis.canSelectArchitecture, false);
});

test("metadata-filter with compliance signals asks the ACL-complexity question", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: { documentCount: required(10000) },
    security: { aclStrategy: required("metadata-filter"), auditRequired: required(true) }
  });
  const question = analysis.clarificationQuestions.find(({ id }) => id === "acl-complexity");
  assert.ok(question, "acl-complexity question missing");
  assert.equal(question.blocking, false);
  assert.match(question.question, /group membership/);
  assert.ok(analysis.canSelectArchitecture, "the question must not block architecture selection");
});

test("metadata-filter without compliance signals does not ask the ACL-complexity question", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: { documentCount: required(10000) },
    security: { aclStrategy: required("metadata-filter") }
  });
  assert.ok(!analysis.clarificationQuestions.some(({ id }) => id === "acl-complexity"));
});
