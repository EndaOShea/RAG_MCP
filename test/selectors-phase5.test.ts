import assert from "node:assert/strict";
import test from "node:test";
import { recommendChunkingConfiguration } from "../src/core/chunking.js";
import { recommendEmbeddingConfiguration } from "../src/core/embeddings.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { assertScaleBandsReachable, classifyWorkloadScale } from "../src/core/scale.js";
import { recommendVectorStore } from "../src/core/vector-databases.js";

test("generator and embedding context limits change chunk sizing", () => {
  const kb = loadKnowledgeBase();
  const constrained = recommendChunkingConfiguration({
    formats: ["html_markdown"],
    answerGranularity: "document",
    embeddingContextTokens: 512,
    generatorContextTokens: 2048
  }, kb);
  const roomy = recommendChunkingConfiguration({
    formats: ["html_markdown"],
    answerGranularity: "document",
    embeddingContextTokens: 8192,
    generatorContextTokens: 16384
  }, kb);

  assert.ok(constrained.primary.childSizeTokens < roomy.primary.childSizeTokens);
  assert.ok(constrained.primary.reasons.some((reason) => reason.includes("512-token embedding")));
});

test("parent-child recommendations include complete starting configuration", () => {
  const result = recommendChunkingConfiguration({
    formats: ["pdf"],
    documentStructure: "hierarchical",
    maximumDocumentTokens: 50000,
    answerGranularity: "section",
    retrievalStrategy: ["auto-merging"],
    generatorContextTokens: 8192
  }, loadKnowledgeBase());

  assert.equal(result.primary.id, "parent-child");
  assert.ok(result.primary.parentSizeTokens && result.primary.parentSizeTokens > result.primary.childSizeTokens);
  assert.ok(result.primary.overlapTokens >= 0);
  assert.ok(result.primary.metadata.includes("parent_id"));
  assert.ok(result.primary.boundaryPolicy.length > 0);
  assert.ok(result.primary.tuningRange.min <= result.primary.childSizeTokens);
  assert.ok(result.validationExperiment.candidates.length >= 2);
  assert.ok(result.validationExperiment.releaseCriterion.includes("retrieval"));
});

test("chunking has specialized table, image, code, transcript, and structured-record branches", () => {
  const kb = loadKnowledgeBase();
  const cases = [
    { input: { formats: ["spreadsheet"] }, expected: "table-aware" },
    { input: { formats: ["image"], modalities: ["image"] }, expected: "image-aware" },
    { input: { formats: ["code"] }, expected: "ast-code" },
    { input: { formats: ["chat_transcript"] }, expected: "sliding-window" },
    { input: { formats: ["api_json"] }, expected: "table-aware" }
  ];
  for (const { input, expected } of cases) {
    assert.equal(recommendChunkingConfiguration(input, kb).primary.id, expected);
  }
});

test("empty embedding input deliberately favors general text families", () => {
  const result = recommendEmbeddingConfiguration({}, loadKnowledgeBase());
  const top = result.recommendations.slice(0, 3).map(({ id }) => id);

  assert.ok(top.includes("hosted-general-text"));
  assert.ok(top.includes("local-small-text"));
  assert.ok(!top.includes("image-only"));
  assert.ok(result.assumptions[0].includes("general-purpose text"));
});

test("mandatory embedding locality hard-filters hosted-only options", () => {
  const result = recommendEmbeddingConfiguration({
    modalities: ["text"],
    localOnly: true,
    privacy: "no-external-processing"
  }, loadKnowledgeBase());

  assert.ok(result.recommendations.length > 0);
  assert.ok(!result.recommendations.some(({ id }) => ["hosted-general-text", "hosted-large-api"].includes(id)));
  assert.ok(result.excluded.some(({ id, exclusionReasons }) => id === "hosted-general-text" && exclusionReasons.length > 0));
});

test("embedding output scores language, context, throughput, privacy, licensing, and storage", () => {
  const result = recommendEmbeddingConfiguration({
    modalities: ["text"],
    languages: ["en", "de"],
    multilingualRequired: true,
    maxInputTokens: 16000,
    ingestionDocumentsPerHour: 20000,
    storageSensitivity: "high",
    targetDimensions: 768
  }, loadKnowledgeBase());
  const candidate = result.recommendations[0];

  assert.ok(candidate?.dimensions);
  assert.deepEqual(Object.keys(candidate.dimensions), [
    "modalityFit",
    "languageCoverage",
    "contextFit",
    "throughputFit",
    "privacyFit",
    "licensingFit",
    "storageFit"
  ]);
  assert.ok(result.indexVersioning.length > 0 && result.migrationPlan.length > 0);
  assert.ok(result.catalogDecision.includes("optional"));
  assert.match(result.catalogDecision, /calling LLM must research current models/);
  assert.match(result.catalogDecision, /Do not retain an existing model solely because/);
});

test("vector-store hard requirements are satisfied by every recommendation", () => {
  const result = recommendVectorStore({
    vectorCount: 25000000,
    dimensions: 1536,
    peakQps: 200,
    peakConcurrency: 300,
    filterSelectivityPercent: 1,
    tenantCount: 500,
    replicationFactor: 3,
    availabilityTargetPercent: 99.9,
    metadataFiltering: "required",
    hybridSearch: "required",
    quantization: "required",
    deploymentRequired: ["distributed"]
  }, loadKnowledgeBase());

  assert.ok(result.recommendations.length > 0);
  for (const candidate of result.recommendations) {
    assert.equal(candidate.metadataFiltering, "yes");
    assert.equal(candidate.hybridSearch, "yes");
    assert.equal(candidate.quantization, "yes");
    assert.ok(candidate.deployment.includes("distributed"));
    assert.ok(candidate.capacityNotes.some((note) => note.includes("25000000")));
  }
});

test("large-scale and operational requirements cannot be overridden by cost sensitivity", () => {
  const result = recommendVectorStore({
    vectorCount: 100000000,
    replicationFactor: 2,
    backupRequired: true,
    metadataFiltering: "required",
    costSensitivity: "high"
  }, loadKnowledgeBase());

  assert.ok(!result.recommendations.some(({ id }) => ["faiss", "sqlite-vec", "chroma"].includes(id)));
  assert.ok(result.excluded.some(({ id }) => id === "faiss"));
  assert.ok(result.migrationGuidance.length > 0);
});

test("scale classification gives semantic cases explicit precedence", () => {
  const bands = loadKnowledgeBase().scaleBands;
  assert.equal(classifyWorkloadScale({ documentCount: 1 }, bands).band.id, "single-document");
  assert.equal(classifyWorkloadScale({ documentCount: 500, offlineRequired: true }, bands).band.id, "offline-local");
  assert.equal(classifyWorkloadScale({ documentCount: 500 }, bands).band.id, "tiny-local");
});

test("scale classification uses documents, vectors, traffic, and deployment constraints", () => {
  const bands = loadKnowledgeBase().scaleBands;
  assert.equal(classifyWorkloadScale({ documentCount: 5000, vectorCount: 100000 }, bands).band.id, "small-business");
  assert.equal(classifyWorkloadScale({ documentCount: 5000, vectorCount: 3000000 }, bands).band.id, "mid-market");
  assert.equal(classifyWorkloadScale({ documentCount: 5000, peakQps: 600 }, bands).band.id, "large-enterprise");
  assert.equal(classifyWorkloadScale({ documentCount: 10000001 }, bands).band.id, "web-scale");
  assert.equal(classifyWorkloadScale({ documentCount: 100, deploymentTargets: ["local"] }, bands).band.id, "offline-local");
});

test("page volume contributes to capacity without erasing document-boundary semantics", () => {
  const bands = loadKnowledgeBase().scaleBands;
  assert.equal(classifyWorkloadScale({ documentCount: 1, totalPageCount: 1 }, bands).band.id, "single-document");
  const oneLargeDocument = classifyWorkloadScale({ documentCount: 1, totalPageCount: 1000 }, bands);
  const manySmallDocuments = classifyWorkloadScale({ documentCount: 1000, totalPageCount: 1000 }, bands);
  assert.equal(oneLargeDocument.band.id, manySmallDocuments.band.id);
  assert.equal(oneLargeDocument.signals.effectiveContentUnits, 1000);
  assert.equal(manySmallDocuments.signals.effectiveContentUnits, 1000);
});

test("every curated scale band is reachable under explicit precedence", () => {
  assert.doesNotThrow(() => assertScaleBandsReachable(loadKnowledgeBase().scaleBands));
});
