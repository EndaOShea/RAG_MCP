import assert from "node:assert/strict";
import test from "node:test";
import { designImplementationBlueprintFromAnalysis } from "../src/core/blueprint/index.js";
import { buildCapabilitySelection } from "../src/core/capability-selection.js";
import { buildRagEvaluationPlanFromAnalysis } from "../src/core/evaluation.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import {
  composeArchitecture,
  composeArchitectureCandidate,
  prepareArchitectureComposition
} from "../src/core/planner/compose.js";
import { estimateCorpusTokens, fullContextPolicy, indexFreeFoundationIds } from "../src/core/planner/foundations.js";
import { composeArchitectureOptions } from "../src/core/planner/options.js";
import { buildSystemSelections } from "../src/core/selections.js";
import { analyzeWorkloadSpecification } from "../src/core/specification.js";
import { summarizeImplementationDesign } from "../src/tools/summarize-design.js";
import type { WorkloadSpecificationInput } from "../schemas/workload.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });
const kb = loadKnowledgeBase();
const open = { security: { aclStrategy: required("none" as const) } };

const extendedPatternIds = [
  "agentic-search-rag", "visual-document-rag", "full-context-rag", "agent-memory-rag", "deep-research-rag"
];

const smallStableCorpus: WorkloadSpecificationInput = {
  corpus: { documentCount: context(40), totalTokens: context(120000), formats: required(["pdf"]) },
  ...open
};
const scannedVisualPages: WorkloadSpecificationInput = {
  constraints: required(["multimodal"]),
  corpus: {
    documentCount: context(5000), formats: required(["scanned_pdf", "slide_deck"]),
    modalities: required(["text", "image"]), queryTypes: required(["visual-question-answering"])
  },
  ...open
};
const codeRepository: WorkloadSpecificationInput = {
  corpus: {
    documentCount: context(20000), formats: required(["code"]),
    contentTraits: required(["code", "exact_terms"]), queryTypes: required(["code-search"])
  },
  ...open
};

function foundationOf(workload: WorkloadSpecificationInput): string | undefined {
  return composeArchitecture(workload, kb).recommended.find(({ layer }) => layer === "retrieval-foundation")?.id;
}

function evaluationFor(workload: WorkloadSpecificationInput, componentId: string) {
  const evaluation = composeArchitecture(workload, kb).candidateEvaluations.find((candidate) => candidate.componentId === componentId);
  assert.ok(evaluation, `missing evaluation for ${componentId}`);
  return evaluation;
}

function design(workload: WorkloadSpecificationInput, foundationId?: string) {
  const analysis = analyzeWorkloadSpecification(workload, kb);
  const architecture = foundationId
    ? composeArchitectureCandidate(prepareArchitectureComposition(analysis, kb), kb, foundationId)
    : composeArchitecture(workload, kb);
  const blueprint = designImplementationBlueprintFromAnalysis(analysis, architecture, kb);
  return { analysis, architecture, blueprint };
}

test("each extended pattern has its own architecture component", () => {
  for (const id of extendedPatternIds) {
    const component = kb.architectureComponents.find((candidate) => candidate.id === id);
    assert.ok(component, `missing component ${id}`);
    assert.deepEqual(component.sourcePatternIds, [id]);
    assert.equal(kb.architecturePatternClassifications.find(({ patternId }) => patternId === id)?.componentId, id);
  }
  const foundationIds = kb.architectureComponents.filter(({ layer }) => layer === "retrieval-foundation").map(({ id }) => id);
  for (const id of ["agentic-search-rag", "visual-document-rag", "full-context-rag"]) assert.ok(foundationIds.includes(id), id);
  for (const id of indexFreeFoundationIds) assert.ok(foundationIds.includes(id), id);
});

test("page-image retrieval is recommended for scanned pages whose visual content carries the answer", () => {
  const plan = composeArchitecture(scannedVisualPages, kb);
  assert.equal(foundationOf(scannedVisualPages), "visual-document-rag");
  assert.deepEqual(plan.chunkingPlan.map(({ id }) => id), ["page-based", "image-aware"]);
  assert.ok(plan.retrievalPlan.some(({ id }) => id === "page-image-retrieval"));
  assert.ok(plan.rejected.some(({ id, reasons }) => id === "parent-child-rag" && /Conflicts with selected component visual-document-rag/.test(reasons[0])));

  const options = composeArchitectureOptions(scannedVisualPages, kb);
  assert.equal(options.options.find(({ role }) => role === "runner-up")?.foundationId, "multimodal-rag");
});

test("page-image retrieval is excluded where it cannot serve the required modality", () => {
  const imageCorpus: WorkloadSpecificationInput = {
    constraints: required(["multimodal"]),
    corpus: { documentCount: context(5000), modalities: required(["text", "image"]) },
    ...open
  };
  assert.equal(foundationOf(imageCorpus), "multimodal-rag");
  assert.match(evaluationFor(imageCorpus, "visual-document-rag").exclusionReasons.join(" "), /needs PDF, scanned, or slide pages/);

  const video: WorkloadSpecificationInput = {
    corpus: { documentCount: context(5000), formats: required(["scanned_pdf"]), modalities: required(["image", "video"]) },
    ...open
  };
  assert.equal(foundationOf(video), "multimodal-rag");
  assert.match(evaluationFor(video, "visual-document-rag").exclusionReasons.join(" "), /cannot retrieve the required audio or video/);
});

test("scanned pages without a visual requirement keep hybrid retrieval and offer page images as the runner-up", () => {
  const scanned: WorkloadSpecificationInput = {
    corpus: { documentCount: context(50000), formats: required(["scanned_pdf"]), contentTraits: required(["scanned"]) },
    ...open
  };
  assert.equal(foundationOf(scanned), "hybrid-rag");
  const options = composeArchitectureOptions(scanned, kb);
  assert.equal(options.options.find(({ role }) => role === "runner-up")?.foundationId, "visual-document-rag");
});

test("full-context prompting is recommended only for a small stable corpus that is shown to fit", () => {
  const plan = composeArchitecture(smallStableCorpus, kb);
  assert.equal(foundationOf(smallStableCorpus), "full-context-rag");
  assert.deepEqual(plan.chunkingPlan, []);
  assert.deepEqual(plan.retrievalPlan, []);
  assert.deepEqual(plan.optional.map(({ id }) => id), ["cache-aware-rag"]);
  assert.ok(plan.rejected.some(({ id, reasons }) => id === "parent-child-rag" && /Conflicts with selected component full-context-rag/.test(reasons[0])));
  assert.match(evaluationFor(smallStableCorpus, "full-context-rag").dimensions?.qualityFit.explanations.join(" ") ?? "", /120000 tokens/);

  const sizeUnknown: WorkloadSpecificationInput = { corpus: { documentCount: context(40), formats: required(["pdf"]) }, ...open };
  assert.equal(foundationOf(sizeUnknown), "hybrid-rag");
  assert.equal(evaluationFor(sizeUnknown, "full-context-rag").eligible, true);
  assert.match(evaluationFor(sizeUnknown, "full-context-rag").dimensions?.qualityFit.explanations.join(" ") ?? "", /unproven/);

  const changing: WorkloadSpecificationInput = {
    corpus: { documentCount: context(40), totalTokens: context(120000) },
    ingestion: { updatesPerHour: required(20) },
    ...open
  };
  assert.equal(foundationOf(changing), "hybrid-rag");
  assert.match(evaluationFor(changing, "full-context-rag").dimensions?.qualityFit.explanations.join(" ") ?? "", /every change rebuilds the cached prompt/);
});

test("full-context prompting is excluded by corpus size and by authorization requirements", () => {
  const manyDocuments: WorkloadSpecificationInput = { corpus: { documentCount: context(5000) }, ...open };
  assert.match(evaluationFor(manyDocuments, "full-context-rag").exclusionReasons.join(" "), /supports at most 200 documents/);

  const tooManyTokens: WorkloadSpecificationInput = {
    corpus: { documentCount: context(100), totalTokens: context(fullContextPolicy.maximumCorpusTokens + 1) },
    ...open
  };
  assert.match(evaluationFor(tooManyTokens, "full-context-rag").exclusionReasons.join(" "), /into one prompt/);

  const permissioned: WorkloadSpecificationInput = {
    corpus: { documentCount: context(40), totalTokens: context(120000) },
    security: { aclStrategy: required("metadata-filter") }
  };
  assert.equal(foundationOf(permissioned), "hybrid-rag");
  assert.match(evaluationFor(permissioned, "full-context-rag").exclusionReasons.join(" "), /authorization-aware filtering/);
});

test("corpus token estimates prefer measured tokens and fall back to documented page arithmetic", () => {
  const estimate = (corpus: NonNullable<WorkloadSpecificationInput["corpus"]>) =>
    estimateCorpusTokens(analyzeWorkloadSpecification({ corpus: { documentCount: context(10), ...corpus }, ...open }, kb).normalized);
  assert.deepEqual(estimate({ totalTokens: context(9000), totalPageCount: context(500) }), { tokens: 9000, basis: "corpus.totalTokens" });
  assert.equal(estimate({ averageDocumentTokens: context(1500) })?.tokens, 15000);
  assert.equal(estimate({ totalPageCount: context(30) })?.tokens, 30 * fullContextPolicy.tokensPerPage);
  assert.equal(estimate({ averagePagesPerDocument: context(4) })?.tokens, 10 * 4 * fullContextPolicy.tokensPerPage);
  assert.match(estimate({ maximumDocumentTokens: context(2000) })?.basis ?? "", /upper bound/);
  assert.equal(estimate({}), undefined);
});

test("agentic search is an eligible runner-up for code search and is excluded under strict latency", () => {
  assert.equal(foundationOf(codeRepository), "hybrid-rag");
  const options = composeArchitectureOptions(codeRepository, kb);
  assert.equal(options.options.find(({ role }) => role === "runner-up")?.foundationId, "agentic-search-rag");
  assert.match(evaluationFor(codeRepository, "agentic-search-rag").dimensions?.qualityFit.explanations.join(" ") ?? "", /searches and reads the source files directly/);

  const fast: WorkloadSpecificationInput = { ...codeRepository, latency: { p95Ms: required(300) } };
  assert.match(evaluationFor(fast, "agentic-search-rag").exclusionReasons.join(" "), /strict latency requirement/);

  const tooLarge: WorkloadSpecificationInput = { corpus: { ...codeRepository.corpus, documentCount: context(500000) }, ...open };
  assert.match(evaluationFor(tooLarge, "agentic-search-rag").exclusionReasons.join(" "), /supports at most 100000 documents/);
});

test("an agentic search design carries its abstention dependency and builds no index-time context", () => {
  const withPdf: WorkloadSpecificationInput = {
    corpus: { ...codeRepository.corpus, formats: required(["code", "pdf"]), contentTraits: required(["code", "query-ambiguity"]) },
    ...open
  };
  const { architecture } = design(withPdf, "agentic-search-rag");
  assert.ok(architecture.selectedComponentIds.includes("abstention-policy"));
  assert.deepEqual(architecture.retrievalPlan.map(({ id }) => id), ["agentic-file-search"]);
  for (const id of ["parent-child-rag", "rag-fusion"]) {
    assert.ok(architecture.rejected.some((component) => component.id === id && /Conflicts with selected component agentic-search-rag/.test(component.reasons[0])), id);
  }
});

test("agent memory and deep research attach to the selected foundation when their traits are declared", () => {
  const memory = composeArchitecture({
    corpus: { documentCount: context(5000), contentTraits: required(["agent-memory", "conversational"]) },
    ...open
  }, kb);
  assert.ok(memory.selectedComponentIds.includes("agent-memory-rag"));
  assert.ok(memory.selectedComponentIds.includes("conversational-rag"));
  assert.ok(memory.retrievalPlan.some(({ id, sourceComponentIds }) => id === "temporal-retrieval" && sourceComponentIds.includes("agent-memory-rag")));

  const research = composeArchitecture({
    corpus: { documentCount: context(50000), contentTraits: required(["deep-research"]) },
    ...open
  }, kb);
  assert.ok(research.selectedComponentIds.includes("deep-research-rag"));
  assert.ok(research.selectedComponentIds.includes("abstention-policy"));
  assert.ok(research.retrievalPlan.some(({ id }) => id === "active-retrieval"));

  const analysis = analyzeWorkloadSpecification({
    corpus: { documentCount: context(50000), contentTraits: required(["deep-research", "agent-memory"]) },
    ...open
  }, kb);
  const experiments = buildRagEvaluationPlanFromAnalysis(analysis, composeArchitecture(analysis.normalized, kb)).experiments;
  for (const id of ["agent-memory-rag", "deep-research-rag"]) assert.ok(experiments.some(({ decisionId }) => decisionId === id), id);
});

test("deep research is rejected with a reason when latency is strict", () => {
  const plan = composeArchitecture({
    corpus: { documentCount: context(50000), contentTraits: required(["deep-research"]) },
    latency: { p95Ms: required(400) },
    ...open
  }, kb);
  assert.ok(!plan.selectedComponentIds.includes("deep-research-rag"));
  assert.ok(plan.rejected.some(({ id, reasons }) => id === "deep-research-rag" && /strict latency requirement/.test(reasons[0])));
});

const traited = (traits: string[], documentCount = 50000): WorkloadSpecificationInput => ({
  corpus: { documentCount: context(documentCount), contentTraits: required(traits) },
  ...open
});
const rejection = (plan: ReturnType<typeof composeArchitecture>, id: string) =>
  plan.rejected.find((component) => component.id === id)?.reasons[0] ?? "";

test("the synthesis trait adds a summary hierarchy inside its reviewed document range", () => {
  const plan = composeArchitecture(traited(["synthesis"]), kb);
  assert.equal(plan.selectedComponentIds[0], "hybrid-rag");
  assert.ok(plan.selectedComponentIds.includes("raptor"));
  assert.ok(plan.retrievalPlan.some(({ id, sourceComponentIds }) => id === "hierarchical-retrieval" && sourceComponentIds.includes("raptor")));

  const unknownCount = composeArchitecture({
    corpus: { totalPageCount: context(400000), contentTraits: required(["cross-document-synthesis"]) },
    ...open
  }, kb);
  assert.ok(unknownCount.selectedComponentIds.includes("raptor"));

  const small = composeArchitecture(traited(["synthesis"], 500), kb);
  assert.ok(!small.selectedComponentIds.includes("raptor"));
  assert.match(rejection(small, "raptor"), /below 1000 documents; the corpus has 500/);

  const huge = composeArchitecture(traited(["synthesis"], 2000000), kb);
  assert.ok(!huge.selectedComponentIds.includes("raptor"));
  assert.match(rejection(huge, "raptor"), /at most 1000000 documents; the corpus has 2000000/);
});

test("a synthesis query type alone offers the summary hierarchy as optional", () => {
  const queryOnly: WorkloadSpecificationInput = {
    corpus: { documentCount: context(50000), queryTypes: context(["fact-lookup", "cross-document-synthesis"]) },
    ...open
  };
  const plan = composeArchitecture(queryOnly, kb);
  assert.ok(!plan.selectedComponentIds.includes("raptor"));
  assert.ok(plan.optional.some(({ id, reasons }) => id === "raptor" && /synthesis questions/.test(reasons[0])));

  const small = composeArchitecture({ ...queryOnly, corpus: { ...queryOnly.corpus, documentCount: context(500) } }, kb);
  assert.ok(!small.optional.some(({ id }) => id === "raptor"));

  const declared = composeArchitecture({ ...queryOnly, corpus: { ...queryOnly.corpus, contentTraits: required(["synthesis"]) } }, kb);
  assert.ok(declared.selectedComponentIds.includes("raptor"));
  assert.ok(!declared.optional.some(({ id }) => id === "raptor"));
});

test("the summary hierarchy is rejected under a foundation that builds no chunk index", () => {
  const workload: WorkloadSpecificationInput = {
    ...codeRepository,
    corpus: { ...codeRepository.corpus, contentTraits: required(["code", "exact_terms", "synthesis"]) }
  };
  assert.ok(composeArchitecture(workload, kb).selectedComponentIds.includes("raptor"));
  const plan = design(workload, "agentic-search-rag").architecture;
  assert.ok(!plan.selectedComponentIds.includes("raptor"));
  assert.match(rejection(plan, "raptor"), /Conflicts with selected component agentic-search-rag/);
});

test("self-checking, parallel-evidence, and agentic-workflow traits add their components and an abstention policy", () => {
  const cases: Array<[string, string, string]> = [
    ["self_checking", "self-rag", "multi-query"],
    ["parallel-evidence", "speculative-rag", "semantic-caching"],
    ["agentic-workflow", "agentic-rag", "query-decomposition"]
  ];
  for (const [trait, componentId, method] of cases) {
    const plan = composeArchitecture(traited([trait]), kb);
    assert.equal(plan.selectedComponentIds[0], "hybrid-rag", trait);
    assert.ok(plan.selectedComponentIds.includes(componentId), trait);
    assert.ok(plan.selectedComponentIds.includes("abstention-policy"), trait);
    assert.ok(plan.retrievalPlan.some(({ id, sourceComponentIds }) => id === method && sourceComponentIds.includes(componentId)), trait);
  }
  for (const [alias, canonical] of [["self-checking", "self_checking"], ["parallel_evidence", "parallel-evidence"], ["tool-use", "agentic-workflow"]]) {
    const normalized = analyzeWorkloadSpecification(traited([alias]), kb).normalized.corpus?.contentTraits;
    assert.deepEqual(normalized, required([canonical]), alias);
  }
});

test("high-latency enhancements are rejected with a reason when latency is strict", () => {
  const strict = (traits: string[]): WorkloadSpecificationInput => ({ ...traited(traits), latency: { p95Ms: required(400) } });
  const highLatency = [
    ["self_checking", "self-rag"], ["agentic-workflow", "agentic-rag"],
    ["abstention", "corrective-rag"], ["multi-hop", "multi-hop-rag"]
  ];
  for (const [trait, componentId] of highLatency) {
    assert.ok(composeArchitecture(traited([trait]), kb).selectedComponentIds.includes(componentId), componentId);
    const plan = composeArchitecture(strict([trait]), kb);
    assert.ok(!plan.selectedComponentIds.includes(componentId), componentId);
    assert.match(rejection(plan, componentId), /high declared latency and cannot satisfy the strict latency requirement/);
  }
  const lowLatency = composeArchitecture({ ...traited(["abstention", "multi-hop"]), constraints: required(["low_latency"]) }, kb);
  for (const id of ["corrective-rag", "multi-hop-rag"]) assert.ok(!lowLatency.selectedComponentIds.includes(id), id);
  assert.ok(lowLatency.selectedComponentIds.includes("abstention-policy"));

  // Every enhancement the planner selects under strict latency has a source pattern below high latency.
  const enhancementTraits = [
    "abstention", "multi-hop", "self_checking", "parallel-evidence", "agentic-workflow", "deep-research",
    "conversational", "query-ambiguity", "repeated_questions", "agent-memory", "dynamic"
  ];
  const selectedUnderStrict = composeArchitecture(strict(enhancementTraits), kb).recommended.filter(({ layer }) => layer === "query-enhancement");
  assert.ok(selectedUnderStrict.length > 0);
  for (const { id } of selectedUnderStrict) {
    const sourceId = kb.architectureComponents.find((component) => component.id === id)?.sourcePatternIds[0];
    assert.notEqual(kb.ragPatterns.find((pattern) => pattern.id === sourceId)?.latency, "high", id);
  }
  const speculative = composeArchitecture(strict(["parallel-evidence"]), kb);
  assert.ok(speculative.selectedComponentIds.includes("speculative-rag"));

  const workload = strict(["self_checking", "agentic-workflow"]);
  const { architecture, blueprint } = design(workload);
  const selections = buildSystemSelections(workload, architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id));
  const summary = summarizeImplementationDesign({ architecture, blueprint, selections }, workload, kb);
  assert.match(summary, /## Components considered and not selected/);
  for (const name of ["Evidence Critique Enhancement", "Agentic Orchestration"]) {
    assert.ok(summary.includes(`- **${name}** (query-enhancement) — ${name} has high declared latency`), name);
  }
  const baseline: WorkloadSpecificationInput = { corpus: { documentCount: context(5000) }, ...open };
  const plain = design(baseline);
  const plainSelections = buildSystemSelections(baseline, plain.architecture.selectedComponentIds, kb, plain.architecture.retrievalPlan.map(({ id }) => id));
  assert.doesNotMatch(summarizeImplementationDesign({ ...plain, selections: plainSelections }, baseline, kb), /Components considered and not selected/);
});

test("agentic orchestration yields to routing, adaptive retrieval, and deep research", () => {
  const blockers: Array<[string, string, RegExp]> = [
    ["routing", "router-rag", /Conflicts with selected component router-rag/],
    ["federated", "router-rag", /Conflicts with selected component router-rag/],
    ["dynamic", "adaptive-rag", /Conflicts with selected component adaptive-rag/],
    ["deep-research", "deep-research-rag", /Duplicates responsibility owned by deep-research-rag/]
  ];
  for (const [trait, winner, reason] of blockers) {
    const plan = composeArchitecture(traited(["agentic-workflow", trait]), kb);
    assert.ok(plan.selectedComponentIds.includes(winner), trait);
    assert.ok(!plan.selectedComponentIds.includes("agentic-rag"), trait);
    assert.match(rejection(plan, "agentic-rag"), reason);
  }
  for (const { architecture } of composeArchitectureOptions(traited(["agentic-workflow", "federated"]), kb).options) {
    assert.ok(!architecture.selectedComponentIds.includes("agentic-rag"));
  }
});

test("the four wired components get their own experiments and can be combined", () => {
  const traits = ["synthesis", "self_checking", "parallel-evidence", "agentic-workflow"];
  const analysis = analyzeWorkloadSpecification(traited(traits), kb);
  const architecture = composeArchitecture(analysis.normalized, kb);
  const ids = ["raptor", "self-rag", "speculative-rag", "agentic-rag"];
  for (const id of ids) assert.ok(architecture.selectedComponentIds.includes(id), id);
  const experiments = buildRagEvaluationPlanFromAnalysis(analysis, architecture).experiments;
  for (const id of ids) {
    const experiment = experiments.find(({ decisionId }) => decisionId === id);
    assert.ok(experiment, id);
    assert.doesNotMatch(experiment.baseline, /disabled\.$/, id);
  }
  const { blueprint } = design(traited(traits));
  const capabilities = buildCapabilitySelection(analysis, architecture, blueprint, kb);
  const pointers = (component: string) =>
    capabilities.requirements.find((requirement) => requirement.component === component)?.selectedArchitectureComponentIds ?? [];
  assert.ok(pointers("chunker").includes("raptor"));
  assert.ok(pointers("query-processor").includes("agentic-rag"));
  for (const id of ["self-rag", "speculative-rag"]) assert.ok(pointers("judge").includes(id), id);
  const selections = buildSystemSelections(traited(traits), architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id));
  const summary = summarizeImplementationDesign({ architecture, blueprint, selections }, traited(traits), kb);
  for (const name of ["Hierarchical Context Construction", "Agentic Orchestration", "Evidence Critique Enhancement", "Speculative Answer Enhancement"]) {
    assert.ok(summary.includes(name), name);
  }
});

test("the temporal trait makes freshness control mandatory and the api_json format adds routing", () => {
  const temporal = composeArchitecture(traited(["temporal"]), kb);
  const control = temporal.mandatory.find(({ id }) => id === "freshness-aware-rag");
  assert.ok(control);
  assert.match(control.reasons[0], /source event times, validity windows/);
  assert.deepEqual(control.triggeringRequirements, ["corpus.contentTraits"]);
  const advisory = composeArchitecture({ corpus: { documentCount: context(50000), contentTraits: context(["temporal"]) }, ...open }, kb);
  assert.ok(!advisory.selectedComponentIds.includes("freshness-aware-rag"));

  const records = (traits: string[]): WorkloadSpecificationInput => ({
    corpus: { documentCount: context(50000), formats: required(["api_json"]), contentTraits: required(traits) },
    ...open
  });
  const routed = composeArchitecture(records([]), kb);
  assert.ok(routed.recommended.some(({ id, reasons }) => id === "router-rag" && /structured lookup/.test(reasons[0])));
  assert.ok(!composeArchitecture(traited([]), kb).selectedComponentIds.includes("router-rag"));
  const withAgent = composeArchitecture(records(["agentic-workflow"]), kb);
  assert.ok(withAgent.selectedComponentIds.includes("router-rag"));
  assert.match(rejection(withAgent, "agentic-rag"), /Conflicts with selected component router-rag/);
});

test("blueprints for the extended foundations describe their own store and request path", () => {
  const fullContext = design(smallStableCorpus).blueprint;
  assert.deepEqual(fullContext.indexes.map(({ id }) => id), ["corpus-snapshot", "source-manifest"]);
  assert.match(fullContext.retrieval.stages.find(({ id }) => id === "retrieve-candidates")?.action ?? "", /cached prompt prefix/);
  assert.equal(fullContext.retrieval.stages.find(({ id }) => id === "retrieve-candidates")?.candidateCount, undefined);
  assert.match(fullContext.retrieval.contextBudget.policy, /whole corpus is the context/);

  const agentic = design(codeRepository, "agentic-search-rag").blueprint;
  assert.deepEqual(agentic.indexes.map(({ id }) => id), ["source-files", "source-manifest"]);
  assert.match(agentic.retrieval.stages.find(({ id }) => id === "retrieve-candidates")?.action ?? "", /search and read tool calls/);

  const pageImages = design(scannedVisualPages).blueprint;
  assert.deepEqual(pageImages.indexes.map(({ id }) => id), ["page-images", "source-manifest"]);
  assert.equal(pageImages.retrieval.stages.find(({ id }) => id === "retrieve-candidates")?.candidateCount, 40);
});

test("index-free designs omit chunking, embedding, and vector-store selections and say why", () => {
  const { analysis, architecture, blueprint } = design(smallStableCorpus);
  const selections = buildSystemSelections(smallStableCorpus, architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id));
  assert.equal(selections.chunking, undefined);
  assert.equal(selections.embedding, undefined);
  assert.equal(selections.vectorStore, undefined);
  assert.ok(selections.evaluation);
  assert.equal(selections.omissions.length, 3);
  assert.ok(selections.omissions.every((omission) => /Full-Context Prompting Foundation builds no chunk or embedding index/.test(omission)));
  assert.deepEqual(selections.derivedInputs, []);

  const capabilities = buildCapabilitySelection(analysis, architecture, blueprint, kb);
  const requiredFlag = (component: string) => capabilities.requirements.find((requirement) => requirement.component === component)?.required;
  for (const component of ["chunker", "embedding", "dense-retriever", "vector-search-store"]) assert.equal(requiredFlag(component), false, component);

  const summary = summarizeImplementationDesign({ architecture, blueprint, selections }, smallStableCorpus, kb);
  assert.match(summary, /Build the system around \*\*Full-Context Prompting Foundation\*\*/);
  assert.match(summary, /## Embedding and vector store\n\nNot applicable\./);
  assert.match(summary, /Chunking: not applicable\./);
  assert.match(summary, /has no index to scale/);
  assert.doesNotMatch(summary, /## Vector-store selection/);
  assert.doesNotMatch(summary, /## Embedding-family selection/);
  assert.doesNotMatch(summary, /Primary chunking/);
});

test("an indexed design still receives every selection and the page-image design requires an embedding", () => {
  const baseline: WorkloadSpecificationInput = { corpus: { documentCount: context(5000) }, ...open };
  const { architecture } = design(baseline);
  const selections = buildSystemSelections(baseline, architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id));
  assert.ok(selections.chunking && selections.embedding && selections.vectorStore);
  assert.deepEqual(selections.omissions, []);

  const visual = design(scannedVisualPages);
  const capabilities = buildCapabilitySelection(visual.analysis, visual.architecture, visual.blueprint, kb);
  for (const component of ["embedding", "vector-search-store", "chunker"]) {
    assert.equal(capabilities.requirements.find((requirement) => requirement.component === component)?.required, true, component);
  }
});

test("a page-image design selects page chunks, a page-image embedding family, and multi-vector stores", () => {
  const { architecture } = design(scannedVisualPages);
  const selections = buildSystemSelections(scannedVisualPages, architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id));
  assert.equal(selections.chunking?.primary.id, "page-based");
  assert.equal(selections.embedding?.recommendations[0]?.id, "visual-document-embedding");
  assert.ok(selections.embedding?.recommendations[0]?.reasons.some((reason) => /embeds whole pages as images/.test(reason)));

  const stores = selections.vectorStore;
  assert.ok(stores && stores.recommendations.length > 0);
  for (const { id } of stores.recommendations) {
    assert.equal(kb.vectorDatabases.find((database) => database.id === id)?.multiVector, "yes", id);
  }
  assert.ok(stores.excluded.some(({ exclusionReasons }) => exclusionReasons.includes("Required multi-vector support is not fully supported.")));
  assert.ok(stores.excluded.some(({ exclusionReasons }) => exclusionReasons.includes("Required multi-vector support is not established in the curated data.")));
  assert.ok(selections.derivedInputs.some(({ selector, field, value }) => selector === "vectorStore" && field === "multiVector" && value === "required"));
});

test("specialised foundations are excluded when the declared content gives them nothing to retrieve", () => {
  const textOnly: WorkloadSpecificationInput = {
    corpus: { documentCount: context(2000000), formats: required(["html_markdown"]) }, ...open
  };
  assert.match(evaluationFor(textOnly, "sql-structured-rag").exclusionReasons.join(" "), /queries structured records/);
  assert.match(evaluationFor(textOnly, "multimodal-rag").exclusionReasons.join(" "), /is text only/);
  // The general-purpose foundation serves a corpus of this size and is recommended for it.
  assert.equal(evaluationFor(textOnly, "hybrid-rag").eligible, true);
  assert.ok(composeArchitecture(textOnly, kb).selectedComponentIds.includes("hybrid-rag"));

  // PDFs may carry figures, so they keep the multimodal foundation open but not the structured one.
  const pdfs: WorkloadSpecificationInput = { corpus: { documentCount: context(5000), formats: required(["pdf"]) }, ...open };
  assert.equal(evaluationFor(pdfs, "multimodal-rag").eligible, true);
  assert.equal(evaluationFor(pdfs, "sql-structured-rag").eligible, false);
});

test("specialised foundations stay eligible when content is undeclared or evidence supports them", () => {
  const undeclared: WorkloadSpecificationInput = { corpus: { documentCount: context(5000) }, ...open };
  assert.equal(evaluationFor(undeclared, "sql-structured-rag").eligible, true);
  assert.equal(evaluationFor(undeclared, "multimodal-rag").eligible, true);

  const tables: WorkloadSpecificationInput = {
    corpus: { documentCount: context(5000), formats: required(["html_markdown"]), queryTypes: context(["aggregation"]) }, ...open
  };
  assert.equal(evaluationFor(tables, "sql-structured-rag").eligible, true);

  const spreadsheets: WorkloadSpecificationInput = { corpus: { documentCount: context(5000), formats: required(["csv"]) }, ...open };
  assert.equal(evaluationFor(spreadsheets, "sql-structured-rag").eligible, true);

  const images: WorkloadSpecificationInput = {
    corpus: { documentCount: context(5000), formats: required(["html_markdown"]), modalities: context(["text", "image"]) }, ...open
  };
  assert.equal(evaluationFor(images, "multimodal-rag").eligible, true);
});
