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

test("average document length caps short documents and favours parent-child for long ones", () => {
  const kb = loadKnowledgeBase();
  const unstated = recommendChunkingConfiguration({ formats: ["html_markdown"] }, kb);
  const short = recommendChunkingConfiguration({ formats: ["html_markdown"], averageDocumentTokens: 300 }, kb);
  const long = recommendChunkingConfiguration({ formats: ["html_markdown"], averageDocumentTokens: 12000 }, kb);

  assert.equal(unstated.primary.id, "recursive");
  assert.equal(short.primary.childSizeTokens, 300);
  assert.ok(short.primary.childSizeTokens < unstated.primary.childSizeTokens);
  assert.ok(short.primary.reasons.some((reason) => reason.includes("fit in one chunk")));
  assert.equal(long.primary.id, "parent-child");
  assert.ok(long.primary.reasons.some((reason) => reason.includes("chunks per document")));
  assert.ok(!unstated.primary.reasons.some((reason) => reason.includes("average document")));
});

test("a parent chunk never exceeds the average document", () => {
  const result = recommendChunkingConfiguration({
    formats: ["pdf"],
    documentStructure: "hierarchical",
    maximumDocumentTokens: 50000,
    averageDocumentTokens: 600,
    answerGranularity: "section"
  }, loadKnowledgeBase());

  assert.equal(result.primary.id, "parent-child");
  assert.ok(result.primary.parentSizeTokens !== undefined && result.primary.parentSizeTokens <= 600);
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
    "storageFit",
    "costFit"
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

const kb = loadKnowledgeBase();

test("cost separates vector stores only when the workload declares cost sensitivity", () => {
  const base = { vectorCount: 3000000, dimensions: 1024, hybridSearch: "required" as const, metadataFiltering: "required" as const };
  const undeclared = recommendVectorStore(base, kb).recommendations;
  assert.equal(new Set(undeclared.map(({ scoreBreakdown }) => scoreBreakdown?.costFit)).size, 1);
  // With nothing to separate them, the reviewed priority order decides, not the cheapest store.
  assert.equal(undeclared[0].id, "qdrant");

  const costSensitive = recommendVectorStore({ ...base, costSensitivity: "high" }, kb).recommendations;
  assert.equal(costSensitive[0].id, "lancedb");
  assert.ok((costSensitive[0].scoreBreakdown?.costFit ?? 0) > (costSensitive.find(({ id }) => id === "qdrant")?.scoreBreakdown?.costFit ?? 100));
});

test("a sustained query rate favours stores that run as a service", () => {
  const quiet = recommendVectorStore({ vectorCount: 500000 }, kb).recommendations;
  const busy = recommendVectorStore({ vectorCount: 500000, peakQps: 200 }, kb).recommendations;
  const workloadFit = (list: typeof quiet, id: string) => list.find((candidate) => candidate.id === id)?.scoreBreakdown?.workloadFit;
  assert.equal(workloadFit(busy, "qdrant"), (workloadFit(quiet, "qdrant") ?? 0) + 15);
  assert.ok(busy.every(({ deployment }) => deployment.some((target) => target !== "local" && target !== "embedded")));
});

test("local execution is an embedding advantage only when privacy or local-only is required", () => {
  const open = recommendEmbeddingConfiguration({}, kb).recommendations;
  assert.equal(new Set(open.map(({ dimensions }) => dimensions?.privacyFit)).size, 1);
  assert.equal(open[0].id, "hosted-general-text");

  const local = recommendEmbeddingConfiguration({ localOnly: true }, kb).recommendations;
  assert.equal(local[0].id, "local-small-text");
});

test("fully managed services earn the large-scale bonus and ties at the top are named", () => {
  const result = recommendVectorStore({
    vectorCount: 50000000, tenantCount: 5000, hybridSearch: "required", metadataFiltering: "required",
    deploymentRequired: ["managed"], peakQps: 300
  }, kb);
  const all = [...result.recommendations, ...result.otherEligible];
  const score = (id: string) => all.find((candidate) => candidate.id === id)?.score;
  assert.equal(score("pinecone"), score("qdrant"));
  assert.ok(result.recommendations[0].capacityNotes.length > 0);
  assert.match(result.tieNote ?? "", /share the top score/);
  assert.ok(result.otherEligible.length > 0, "eligible stores beyond the first five must be listed, not dropped");
  assert.equal(result.recommendations.length + result.otherEligible.length + result.excluded.length, kb.vectorDatabases.length);
});

test("a selective filter lowers stores that filter after the vector search", () => {
  const base = { vectorCount: 2000000, metadataFiltering: "required" as const };
  const fit = (input: Parameters<typeof recommendVectorStore>[0], id: string) => {
    const result = recommendVectorStore(input, kb);
    return [...result.recommendations, ...result.otherEligible].find((candidate) => candidate.id === id)?.score ?? 0;
  };
  assert.ok(fit({ ...base, tenantCount: 1000 }, "pgvector") < fit({ ...base, tenantCount: 1000 }, "qdrant"));
  assert.equal(fit(base, "pgvector"), fit(base, "qdrant"));
});

test("a single clear winner carries no tie note", () => {
  const result = recommendVectorStore({ vectorCount: 20000000, costSensitivity: "high", tenantCount: 500, metadataFiltering: "required" }, kb);
  assert.ok(result.recommendations[0].score !== result.recommendations[1].score);
  assert.equal(result.tieNote, undefined);
  assert.equal(result.separatingInputs, undefined);
});

test("a tie names the unstated inputs that would separate the tied stores, and each one does", () => {
  const base = { vectorCount: 5000, deploymentRequired: ["embedded"] };
  const tied = recommendVectorStore(base, kb);
  const inputs = (tied.separatingInputs ?? []).map(({ input }) => input);
  assert.ok(inputs.includes("hybridSearch") && inputs.includes("costSensitivity"));
  assert.match(tied.tieNote ?? "", /narrow the tie/);
  const topCount = (result: ReturnType<typeof recommendVectorStore>) => {
    const all = [...result.recommendations, ...result.otherEligible];
    return all.filter(({ score }) => score === all[0]?.score).length;
  };
  for (const extra of [{ hybridSearch: "preferred" as const }, { costSensitivity: "high" as const }, { quantization: "preferred" as const }]) {
    assert.ok(topCount(recommendVectorStore({ ...base, ...extra }, kb)) < topCount(tied), JSON.stringify(extra));
  }
  assert.ok(!inputs.includes("vectorCount"), "a stated input is never suggested");
});

test("tied stores are ordered by how well established their catalog facts are", () => {
  const confidence = new Map(kb.vectorDatabases.map(({ id, confidence: level }) => [id, level]));
  const result = recommendVectorStore({ vectorCount: 5000, deploymentRequired: ["embedded"] }, kb);
  const levels = result.recommendations.map(({ id }) => confidence.get(id));
  assert.deepEqual(levels, [...levels].sort((left, right) => (left === "high" ? 0 : 1) - (right === "high" ? 0 : 1)));
});

test("a preferred capability gives half credit for partial support", () => {
  const result = recommendVectorStore({ hybridSearch: "preferred" }, kb);
  const all = [...result.recommendations, ...result.otherEligible];
  const score = (id: string) => all.find((candidate) => candidate.id === id)?.score ?? 0;
  // Capability fit carries a 0.3 weight: full support adds 12 points to it (3.6), partial adds 6 (1.8).
  assert.equal(Math.round((score("qdrant") - score("faiss")) * 100) / 100, 3.6);
  assert.equal(Math.round((score("pgvector") - score("faiss")) * 100) / 100, 1.8);
});

test("embedding cost sensitivity changes the ranking only when declared", () => {
  const open = recommendEmbeddingConfiguration({}, kb).recommendations;
  assert.equal(new Set(open.map(({ dimensions }) => dimensions?.costFit)).size, 1);
  const cheap = recommendEmbeddingConfiguration({ costSensitivity: "high" }, kb).recommendations;
  assert.equal(cheap[0].id, "local-small-text");
  assert.ok(cheap[0].reasons.some((reason) => /Cost is scored/.test(reason)));
});

test("required multilingual support outranks cost and storage preferences", () => {
  const result = recommendEmbeddingConfiguration({ multilingualRequired: true, costSensitivity: "high", storageSensitivity: "high" }, kb);
  const support = (id: string) => kb.embeddingOptions.find((option) => option.id === id)?.multilingualSupport;
  const firstPartial = result.recommendations.findIndex(({ id }) => support(id) !== "yes");
  assert.equal(support(result.recommendations[0].id), "yes");
  if (firstPartial !== -1) assert.ok(result.recommendations.slice(firstPartial).every(({ id }) => support(id) !== "yes"));
  assert.ok(recommendEmbeddingConfiguration({ multilingualRequired: true }, kb).recommendations.some(({ id }) => id === "dedicated-multilingual"));
});

test("throughput priority and commercial use change embedding scores", () => {
  const busy = recommendEmbeddingConfiguration({ throughputPriority: "high" }, kb).recommendations;
  assert.equal(busy.find(({ id }) => id === "local-small-text")?.dimensions?.throughputFit, 90);
  const commercial = recommendEmbeddingConfiguration({ commercialUseRequired: true, localOnly: true }, kb).recommendations;
  const openWeight = commercial.find(({ id }) => id === "open-weight-llm-embedding");
  assert.equal(openWeight?.dimensions?.licensingFit, 40);
  assert.ok(openWeight?.reasons.some((reason) => /non-commercial/.test(reason)));
});
