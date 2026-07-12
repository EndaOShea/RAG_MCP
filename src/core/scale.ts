import type { ScaleBand } from "../../schemas/knowledge.js";

export type ScaleClassificationInput = {
  documentCount?: number;
  totalPageCount?: number;
  estimatedChunkCount?: number;
  vectorCount?: number;
  peakQps?: number;
  deploymentTargets?: string[];
  localOnly?: boolean;
  offlineRequired?: boolean;
};

export const scaleClassificationPolicy = {
  precedence: ["single-document", "offline-local", "web-scale", "large-enterprise", "mid-market", "small-business", "tiny-local"],
  thresholds: {
    webDocuments: 10000001,
    webVectors: 20000001,
    largeDocuments: 1000001,
    largeVectors: 10000001,
    largePeakQps: 500,
    midDocuments: 100001,
    midVectors: 2000001,
    midPeakQps: 100,
    smallDocuments: 1001,
    smallVectors: 50001
  }
} as const;

export function classifyWorkloadScale(input: ScaleClassificationInput, bands: ScaleBand[]) {
  const documents = input.documentCount;
  const pages = input.totalPageCount;
  const contentUnits = Math.max(documents ?? 0, pages ?? 0);
  const vectors = input.vectorCount ?? input.estimatedChunkCount;
  const peakQps = input.peakQps ?? 0;
  let id: string;
  const reasons: string[] = [];

  if (documents === 1 && (pages === undefined || pages <= 1)) {
    id = "single-document";
    reasons.push("Exactly one document receives explicit single-document handling before numeric bands.");
  } else if (
    (input.offlineRequired || input.localOnly || input.deploymentTargets?.every((target) => ["local", "embedded"].includes(target))) &&
    contentUnits <= 50000 &&
    (vectors === undefined || vectors <= 1000000)
  ) {
    id = "offline-local";
    reasons.push("Local or offline semantics take precedence while the workload remains within the curated local capacity envelope.");
  } else if (contentUnits >= scaleClassificationPolicy.thresholds.webDocuments || (vectors ?? 0) >= scaleClassificationPolicy.thresholds.webVectors) {
    id = "web-scale";
    reasons.push("Document, page, or vector volume reaches the explicit web-scale threshold.");
  } else if (
    contentUnits >= scaleClassificationPolicy.thresholds.largeDocuments ||
    (vectors ?? 0) >= scaleClassificationPolicy.thresholds.largeVectors ||
    peakQps >= scaleClassificationPolicy.thresholds.largePeakQps
  ) {
    id = "large-enterprise";
    reasons.push("Document, page, vector, or traffic scale requires the large-enterprise serving tier.");
  } else if (
    contentUnits >= scaleClassificationPolicy.thresholds.midDocuments ||
    (vectors ?? 0) >= scaleClassificationPolicy.thresholds.midVectors ||
    peakQps >= scaleClassificationPolicy.thresholds.midPeakQps
  ) {
    id = "mid-market";
    reasons.push("Document, page, vector, or traffic scale reaches the mid-market tier.");
  } else if (contentUnits >= scaleClassificationPolicy.thresholds.smallDocuments || (vectors ?? 0) >= scaleClassificationPolicy.thresholds.smallVectors) {
    id = "small-business";
    reasons.push("The workload exceeds the tiny tier but remains below mid-market thresholds.");
  } else {
    id = "tiny-local";
    reasons.push("Known document, page, vector, and traffic signals remain within the tiny tier.");
  }

  const band = bands.find((candidate) => candidate.id === id);
  if (!band) throw new Error(`Missing scale band required by classification policy: ${id}`);
  return { band, reasons, signals: { documentCount: documents, totalPageCount: pages, effectiveContentUnits: contentUnits, vectorCount: vectors, peakQps } };
}

export function assertScaleBandsReachable(bands: ScaleBand[]): void {
  const witnesses: Record<string, ScaleClassificationInput> = {
    "single-document": { documentCount: 1 },
    "offline-local": { documentCount: 100, estimatedChunkCount: 10000, offlineRequired: true },
    "tiny-local": { documentCount: 100, estimatedChunkCount: 10000 },
    "small-business": { documentCount: 5000, estimatedChunkCount: 100000 },
    "mid-market": { documentCount: 200000, estimatedChunkCount: 3000000 },
    "large-enterprise": { documentCount: 2000000, estimatedChunkCount: 15000000 },
    "web-scale": { documentCount: 10000001, estimatedChunkCount: 20000001 }
  };
  const failures = bands
    .map(({ id }) => ({ id, actual: classifyWorkloadScale(witnesses[id] ?? {}, bands).band.id }))
    .filter(({ id, actual }) => id !== actual);
  if (failures.length > 0) {
    throw new Error(`Unreachable scale bands: ${failures.map(({ id, actual }) => `${id} classified as ${actual}`).join("; ")}`);
  }
}
