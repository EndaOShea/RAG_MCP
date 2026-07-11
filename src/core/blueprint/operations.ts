import type { LifecycleContract, ObservabilityContract, PolicyContract, ServiceContract } from "../../../schemas/blueprint.js";
import type { CompositionalArchitecturePlan } from "../../../schemas/architecture.js";
import type { WorkloadSpecification } from "../../../schemas/workload.js";
import { componentProvenance, knownValue, policy, policyProvenance, requirementProvenance } from "./shared.js";

export interface OperationsBlueprint {
  caching: { policies: PolicyContract[] };
  observability: ObservabilityContract[];
  deployment: { topology: string; services: ServiceContract[] };
  lifecycle: LifecycleContract[];
}

export function generateOperationsBlueprint(specification: WorkloadSpecification, architecture: CompositionalArchitecturePlan): OperationsBlueprint {
  const selected = new Set(architecture.selectedComponentIds);
  const cached = selected.has("cache-aware-rag");
  const local = knownValue(specification.reliability?.localOnly) === true || knownValue(specification.reliability?.offlineRequired) === true;
  const deploymentPreference = knownValue(specification.operational?.deploymentPreference) ?? [];
  const topology = local
    ? "Single security boundary with locally deployed API, policy enforcement, workers, durable queue, object store, and indexes; no runtime network dependency."
    : deploymentPreference.includes("managed")
      ? "Private application boundary with managed durable data services; isolate ingestion workers from query-serving replicas."
      : "Separate query-serving and ingestion worker pools around durable queues, immutable source storage, versioned indexes, and a policy boundary.";
  const services: ServiceContract[] = [
    service("query-api", "service", "Authenticate requests, enforce deadlines, orchestrate retrieval, and return answers with citations.", "Scale independently from ingestion workers."),
    service("policy-enforcer", "policy-engine", "Resolve tenant, identity, ACL snapshots, and citation rechecks.", "Co-locate logically with query authorization while preserving a versioned policy interface."),
    service("ingestion-queue", "queue", "Durably buffer idempotent source-version jobs and deletion tombstones.", "Use dead-letter handling and measurable queue age."),
    service("ingestion-workers", "worker", "Extract, validate, derive, embed, and publish records.", "Scale from queue depth; isolate untrusted parsers."),
    service("source-store", "service", "Retain immutable source versions, manifests, and lineage metadata.", "Back up independently from rebuildable indexes."),
    service("retrieval-indexes", "index", "Serve versioned dense, lexical, metadata, and manifest indexes.", "Keep the previous compatible version available for rollback."),
    service("response-cache", "cache", "Cache only versioned, identity-scoped retrieval or answer artifacts.", "Bypass safely when identity or source versions are unresolved.", cached ? "required" : "optional", cached ? componentProvenance("cache-aware-rag", "The architecture selected cache-aware retrieval.") : policyProvenance("cache-boundary", "Caching should follow measured reuse."))
  ];
  return {
    caching: { policies: [
      policy("cache-key", "Key by normalized query, tenant, principal/policy version, active source manifest, retrieval pipeline version, and model version.", "Bypass cache if any key dimension is unavailable.", cached ? componentProvenance("cache-aware-rag", "Cache correctness depends on identity and freshness scope.") : policyProvenance("cache-key-policy", "A safe key prevents cross-tenant and stale reuse."), cached ? "required" : "optional"),
      policy("cache-boundaries", "Prefer retrieval-artifact caching; cache final answers only when citation access is rechecked at read time.", "Invalidate by manifest/policy version and fall through to live retrieval.", policyProvenance("cache-boundaries", "Retrieval caching has clearer authorization and freshness semantics."), cached ? "required" : "optional")
    ] },
    observability: [
      observe("request-path", ["log", "trace", "metric"], ["request count", "stage latency", "timeouts", "fallbacks", "candidate counts"], "latency"),
      observe("retrieval-quality", ["log", "metric"], ["empty retrieval rate", "reranker lift", "deduplication rate", "citation coverage", "abstention rate"], "quality"),
      observe("authorization", ["log", "trace", "metric"], ["policy version", "denials", "filter failures", "citation recheck failures", "cross-tenant canary results"], "security"),
      observe("ingestion-freshness", ["log", "trace", "metric"], ["queue age", "source-to-publish latency", "failed documents", "tombstone propagation", "index version lag"], "freshness"),
      observe("capacity", ["metric"], ["index size", "QPS", "worker saturation", "queue depth", "cache hit rate"], "capacity"),
      observe("availability", ["log", "metric"], ["error rate", "dependency health", "restore test age", "active manifest health"], "availability")
    ],
    deployment: { topology, services },
    lifecycle: [
      lifecycle("backup-restore", "Back up immutable sources, manifests, ACL metadata, configuration, and evaluation sets; treat vector and lexical indexes as reproducible artifacts. Test restore to an isolated environment on a schedule.", "Keep the last verified backup and previous active index manifest until restore validation passes."),
      lifecycle("reindex", "Build a complete shadow index from an immutable source manifest, validate counts and retrieval gates, then atomically switch readers.", "Switch readers to the previous manifest; retain failed shadow artifacts for diagnosis."),
      lifecycle("migration", "Dual-read or shadow-read the candidate pipeline against representative traffic and compare quality, leakage, latency, and freshness gates before cutover.", "Route all traffic to the prior pipeline and invalidate candidate-only cache entries."),
      lifecycle("configuration-rollback", "Version prompts, policies, chunking, embeddings, index schema, and model configuration as one compatible release manifest.", "Restore the prior release manifest and its compatible indexes atomically.")
    ]
  };
}

function service(id: string, kind: ServiceContract["kind"], responsibility: string, deployment: string, disposition: ServiceContract["disposition"] = "required", provenance = policyProvenance("deployment-topology-v0.2", "The service is part of the minimum operable lifecycle.")): ServiceContract {
  return { id, kind, responsibility, deployment, disposition, provenance };
}

function observe(id: string, signals: ObservabilityContract["signals"], measures: string[], alertCategory: ObservabilityContract["alertCategory"]): ObservabilityContract {
  return { id, signals, measures, alertCategory, disposition: "required", provenance: policyProvenance("observability-baseline-v0.2", "Production behavior must be measurable across the request and ingestion paths.") };
}

function lifecycle(id: string, procedure: string, rollback: string): LifecycleContract {
  return { id, procedure, rollback, disposition: "required", provenance: policyProvenance("lifecycle-baseline-v0.2", "The design must remain recoverable and migratable after launch.") };
}
