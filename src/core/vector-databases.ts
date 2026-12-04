import type { KnowledgeBase, VectorDatabase } from "../../schemas/knowledge.js";

type Requirement = "required" | "preferred" | "not-needed";

export type VectorStoreRecommendationInput = {
  vectorCount?: number;
  dimensions?: number;
  averageQps?: number;
  peakQps?: number;
  peakConcurrency?: number;
  filterSelectivityPercent?: number;
  tenantCount?: number;
  replicationFactor?: number;
  availabilityTargetPercent?: number;
  backupRequired?: boolean;
  migrationRequired?: boolean;
  metadataFiltering?: Requirement;
  hybridSearch?: Requirement;
  quantization?: Requirement;
  multiVector?: Requirement;
  deploymentRequired?: string[];
  deploymentPreferred?: string[];
  costSensitivity?: "low" | "medium" | "high";
};

export type VectorStoreCandidate = {
  id: string;
  name: string;
  deployment: VectorDatabase["deployment"];
  metadataFiltering: VectorDatabase["metadataFiltering"];
  hybridSearch: VectorDatabase["hybridSearch"];
  quantization: VectorDatabase["quantization"];
  eligible: boolean;
  exclusionReasons: string[];
  score?: number;
  scoreBreakdown?: {
    workloadFit: number;
    capabilityFit: number;
    operationalFit: number;
    costFit: number;
  };
  capacityNotes: string[];
  operationalRisks: string[];
};

export function recommendVectorStore(input: VectorStoreRecommendationInput, kb: KnowledgeBase) {
  const candidates = kb.vectorDatabases.map((database): VectorStoreCandidate => {
    const exclusionReasons = hardExclusions(database, input);
    const capacityNotes = buildCapacityNotes(database, input);
    const operationalRisks = [...database.cautions, ...database.operationsNotes];
    if (exclusionReasons.length > 0) {
      return {
        id: database.id,
        name: database.name,
        deployment: database.deployment,
        metadataFiltering: database.metadataFiltering,
        hybridSearch: database.hybridSearch,
        quantization: database.quantization,
        eligible: false,
        exclusionReasons,
        capacityNotes,
        operationalRisks
      };
    }
    const scoreBreakdown = {
      workloadFit: workloadFit(database, input),
      capabilityFit: capabilityFit(database, input),
      operationalFit: operationalFit(database, input),
      costFit: costFit(database, input.costSensitivity)
    };
    const score = round(
      scoreBreakdown.workloadFit * 0.35 +
      scoreBreakdown.capabilityFit * 0.3 +
      scoreBreakdown.operationalFit * 0.25 +
      scoreBreakdown.costFit * 0.1
    );
    return {
      id: database.id,
      name: database.name,
      deployment: database.deployment,
      metadataFiltering: database.metadataFiltering,
      hybridSearch: database.hybridSearch,
      quantization: database.quantization,
      eligible: true,
      exclusionReasons: [],
      score,
      scoreBreakdown,
      capacityNotes,
      operationalRisks
    };
  });
  const eligible = candidates
    .filter(({ eligible }) => eligible)
    .sort((left, right) => (right.score ?? 0) - (left.score ?? 0) || vectorStorePriority(left.id) - vectorStorePriority(right.id));

  return {
    recommendations: eligible.slice(0, 5),
    excluded: candidates.filter(({ eligible }) => !eligible),
    assumptions: [
      "Capacity guidance is qualitative until production-like vectors, filters, concurrency, and recall targets are benchmarked.",
      "Required capabilities are filtered before cost scoring, so cost sensitivity cannot restore an incompatible store."
    ],
    migrationGuidance: [
      "Keep stable vector IDs and source lineage independent of the store-specific index.",
      "Export canonical vectors and metadata or maintain a reproducible re-embedding path.",
      "Build and validate a parallel target index, shadow queries, then switch through a reversible read alias."
    ]
  };
}

function hardExclusions(database: VectorDatabase, input: VectorStoreRecommendationInput): string[] {
  const reasons: string[] = [];
  if (input.metadataFiltering === "required" && database.metadataFiltering !== "yes") reasons.push("Required metadata filtering is not fully supported.");
  if (input.hybridSearch === "required" && database.hybridSearch !== "yes") reasons.push("Required hybrid search is not fully supported.");
  if (input.quantization === "required" && database.quantization !== "yes") reasons.push("Required quantization is not fully supported.");
  if (input.multiVector === "required" && database.multiVector !== "yes") {
    reasons.push(database.multiVector === undefined
      ? "Required multi-vector support is not established in the curated data."
      : "Required multi-vector support is not fully supported.");
  }
  if (input.deploymentRequired?.length && !input.deploymentRequired.some((target) => database.deployment.includes(target as never))) {
    reasons.push(`Does not support any required deployment target: ${input.deploymentRequired.join(", ")}.`);
  }
  const highAvailabilityRequired = (input.availabilityTargetPercent ?? 0) >= 99.9 || (input.replicationFactor ?? 1) > 1;
  if (highAvailabilityRequired && !database.deployment.some((target) => target === "distributed" || target === "managed")) {
    reasons.push("Required replication or availability needs a distributed or managed deployment capability.");
  }
  if (input.backupRequired && !supportsBackup(database)) reasons.push("Required backup capability is not established in the curated operations guidance.");
  if ((input.vectorCount ?? 0) > 50000000 && !database.deployment.some((target) => target === "distributed" || target === "managed")) {
    reasons.push("Very large vector workloads require a distributed or managed deployment path.");
  }
  return reasons;
}

function workloadFit(database: VectorDatabase, input: VectorStoreRecommendationInput): number {
  let score = 65;
  if ((input.vectorCount ?? 0) > 10000000 && database.deployment.includes("distributed")) score += 25;
  if ((input.vectorCount ?? 0) < 100000 && database.deployment.some((target) => target === "local" || target === "embedded")) score += 15;
  // Sustained load needs a store that runs as a service; an in-process library does not earn this.
  const underLoad = (input.peakConcurrency ?? 0) > 100 || (input.peakQps ?? input.averageQps ?? 0) >= 50;
  if (underLoad && database.deployment.some((target) => target === "server" || target === "managed" || target === "distributed")) score += 15;
  if ((input.filterSelectivityPercent ?? 100) < 5 && database.metadataFiltering === "yes") score += 10;
  if ((input.tenantCount ?? 1) > 100 && database.metadataFiltering === "yes") score += 10;
  if ((input.dimensions ?? 0) > 1536 && database.quantization === "yes") score += 5;
  return clamp(score);
}

function capabilityFit(database: VectorDatabase, input: VectorStoreRecommendationInput): number {
  let score = 60;
  if (input.metadataFiltering === "preferred" && database.metadataFiltering === "yes") score += 12;
  if (input.hybridSearch === "preferred" && database.hybridSearch === "yes") score += 12;
  if (input.quantization === "preferred" && database.quantization === "yes") score += 10;
  if (input.multiVector === "preferred" && database.multiVector === "yes") score += 10;
  if (input.deploymentPreferred?.some((target) => database.deployment.includes(target as never))) score += 12;
  return clamp(score);
}

function operationalFit(database: VectorDatabase, input: VectorStoreRecommendationInput): number {
  let score = 65;
  if (input.backupRequired && supportsBackup(database)) score += 15;
  if (input.migrationRequired && database.operationsNotes.some((note) => /backup|schema|alias|export|migration/i.test(note))) score += 10;
  if ((input.replicationFactor ?? 1) > 1 && database.deployment.includes("distributed")) score += 15;
  return clamp(score);
}

const neutralCostFit = 67.5;

function costFit(database: VectorDatabase, sensitivity: VectorStoreRecommendationInput["costSensitivity"]): number {
  const tier = database.costProfile?.infra ?? "medium";
  const base = tier === "low" ? 90 : tier === "medium" ? 60 : 30;
  // Cost separates candidates only when the workload says cost matters. With no declared
  // sensitivity every store scores the same, so the reviewed priority order breaks the tie
  // and a cheap store is not preferred for a reason nobody gave.
  if (sensitivity === "high") return base;
  if (sensitivity === "medium") return (base + 60) / 2;
  return neutralCostFit;
}

function supportsBackup(database: VectorDatabase): boolean {
  return database.deployment.includes("managed") || database.operationsNotes.some((note) => /backup|snapshot|durability|restore/i.test(note));
}

function buildCapacityNotes(database: VectorDatabase, input: VectorStoreRecommendationInput): string[] {
  return [
    `${input.vectorCount ?? "Unknown"} vectors at ${input.dimensions ?? "unknown"} dimensions must be benchmarked with the selected index and precision.`,
    `Test ${input.peakQps ?? input.averageQps ?? "unknown"} QPS and ${input.peakConcurrency ?? "unknown"} peak concurrency with production-like filter selectivity.`,
    `${database.name} deployment options: ${database.deployment.join(", ")}.`
  ];
}

export function vectorStorePriority(id: string): number {
  const order = ["pgvector", "qdrant", "elasticsearch-opensearch", "weaviate", "milvus", "lancedb", "faiss"];
  const rank = order.indexOf(id);
  return rank === -1 ? order.length : rank;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
