import assert from "node:assert/strict";
import test from "node:test";
import {
  CapabilitySelectionSchema,
  ComponentCapabilityRequirementSchema,
  type ArtifactCandidate,
  type ComponentCapabilityRequirement
} from "../schemas/capabilities.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { analyzeWorkloadSpecification } from "../src/core/specification.js";
import { composeArchitectureFromAnalysis } from "../src/core/planner/compose.js";
import { designImplementationBlueprintFromAnalysis } from "../src/core/blueprint/index.js";
import {
  buildCapabilitySelection,
  renderCapabilitySelection,
  validateArtifactCompatibility
} from "../src/core/capability-selection.js";
import { queryTypeIntent } from "../src/core/task-intent.js";
import { capabilityWorkloads } from "./fixtures/capability-workloads.js";
import type { WorkloadSpecificationInput } from "../schemas/workload.js";

const kb = loadKnowledgeBase();
const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

function selection(workload: WorkloadSpecificationInput) {
  const analysis = analyzeWorkloadSpecification(workload, kb);
  const architecture = composeArchitectureFromAnalysis(analysis, kb);
  const blueprint = designImplementationBlueprintFromAnalysis(analysis, architecture, kb);
  return buildCapabilitySelection(analysis, architecture, blueprint, kb);
}

function requirement(workload: WorkloadSpecificationInput, component: ComponentCapabilityRequirement["component"]) {
  const found = selection(workload).requirements.find((candidate) => candidate.component === component);
  assert.ok(found, `missing ${component}`);
  return found;
}

function evidencedCandidate(
  requirement: ComponentCapabilityRequirement,
  overrides: Partial<ArtifactCandidate> = {}
): ArtifactCandidate {
  const capabilities = overrides.capabilities ?? requirement.requiredCapabilities;
  return {
    component: requirement.component,
    artifact: "example/artifact",
    family: "task-compatible-family",
    version: "1.0.0",
    revision: "0123456789abcdef",
    capabilities,
    languages: requirement.constraints.languages,
    modalities: requirement.constraints.modalities,
    deployment: requirement.constraints.deployment.length > 0 ? requirement.constraints.deployment : ["server"],
    devices: requirement.constraints.devices,
    supportedIntents: requirement.taskIntent ? [requirement.taskIntent] : [],
    evidence: capabilities.map((capability) => ({ source: `primary:${capability}`, primary: true, supports: [capability] })),
    externalOnly: false,
    ...overrides
  };
}

test("counterargument retrieval infers topic alignment and opposing stance awareness", () => {
  const result = selection(capabilityWorkloads.counterargument);
  assert.equal(result.schemaVersion, "1.0");
  assert.equal(result.intentInference.primaryIntent, "counterargument-retrieval");
  assert.equal(result.intentInference.confidence, "high");
  const reranker = result.requirements.find(({ component }) => component === "reranker");
  assert.ok(reranker);
  assert.equal(reranker.required, true);
  assert.ok(reranker.requiredCapabilities.includes("topic-alignment"));
  assert.ok(reranker.requiredCapabilities.includes("opposing-stance-awareness"));
  assert.ok(reranker.inferenceEvidence.some((value) => value.includes("counterargument")));
  assert.equal(reranker.artifactResolution.genericFallbackAllowed, false);
  assert.equal(reranker.successGate?.metric, "ndcg@10-uplift");
});

test("generic MS MARCO-style question-passage reranking is incompatible with counterargument retrieval without additional evidence", () => {
  const reranker = requirement(capabilityWorkloads.counterargument, "reranker");
  const candidate = evidencedCandidate(reranker, {
    artifact: "generic/ms-marco-cross-encoder",
    family: "ms-marco-style-question-passage",
    capabilities: ["topic-alignment", "documented-training-objective", "question-passage-relevance"],
    supportedIntents: ["fact-lookup"],
    evidence: [
      { source: "model card", primary: true, supports: ["topic-alignment", "documented-training-objective", "question-passage-relevance"] }
    ]
  });
  const compatibility = validateArtifactCompatibility(reranker, candidate);
  assert.equal(compatibility.compatible, false);
  assert.equal(compatibility.resolution, "incompatible");
  assert.ok(compatibility.missingCapabilities.includes("opposing-stance-awareness"));
  assert.ok(compatibility.reasons.some((reason) => /opposing.stance|counterargument/i.test(reason)));
});

test("fact lookup accepts an evidenced question-passage relevance reranker", () => {
  const reranker = requirement(capabilityWorkloads.factLookup, "reranker");
  assert.equal(reranker.taskIntent, "fact-lookup");
  assert.ok(reranker.requiredCapabilities.includes("question-passage-relevance"));
  const candidate = evidencedCandidate(reranker, { family: "question-passage-relevance" });
  const compatibility = validateArtifactCompatibility(reranker, candidate);
  assert.equal(compatibility.compatible, true);
  assert.equal(compatibility.resolution, "compatible");
});

test("claim verification requires entailment and contradiction awareness", () => {
  const reranker = requirement(capabilityWorkloads.claimVerification, "reranker");
  assert.equal(reranker.taskIntent, "claim-verification");
  assert.ok(reranker.requiredCapabilities.includes("entailment-awareness"));
  assert.ok(reranker.requiredCapabilities.includes("contradiction-awareness"));
});

test("exact identifiers require lexical and exact-token-preserving retrieval", () => {
  const result = selection(capabilityWorkloads.exactIdentifier);
  assert.equal(result.intentInference.primaryIntent, "exact-identifier-lookup");
  const sparse = result.requirements.find(({ component }) => component === "sparse-retriever");
  assert.ok(sparse && sparse.component === "sparse-retriever");
  assert.equal(sparse.required, true);
  assert.ok(sparse.requiredCapabilities.includes("lexical-retrieval"));
  assert.ok(sparse.requiredCapabilities.includes("exact-token-preservation"));
  assert.equal(sparse.metadata.exactTokenPreservation, true);
});

test("multilingual requirements propagate to embeddings, rerankers, generators, and judges", () => {
  const workload: WorkloadSpecificationInput = {
    task: { description: required("Search English and German legal documents to answer questions.") },
    corpus: {
      documentCount: context(5000),
      formats: required(["legal_contract"]),
      languages: required(["en", "de"])
    },
    security: { aclStrategy: required("none") }
  };
  const result = selection(workload);
  for (const component of ["embedding", "reranker", "generator", "judge"] as const) {
    const item = result.requirements.find((candidate) => candidate.component === component);
    assert.ok(item);
    assert.deepEqual(item.constraints.languages, ["en", "de"]);
    assert.ok(item.requiredCapabilities.includes("multilingual-support"));
  }
});

test("local and offline constraints reject external-only services", () => {
  const reranker = requirement(capabilityWorkloads.counterargument, "reranker");
  const candidate = evidencedCandidate(reranker, {
    deployment: ["managed"],
    devices: [],
    externalOnly: true
  });
  const compatibility = validateArtifactCompatibility(reranker, candidate);
  assert.equal(compatibility.compatible, false);
  assert.ok(compatibility.reasons.some((reason) => /external-only/i.test(reason)));
  assert.ok(compatibility.reasons.some((reason) => /deployment/i.test(reason)));
});

test("permissioned corpora require filtering and authorization before retrieval", () => {
  const workload: WorkloadSpecificationInput = {
    task: { description: required("Answer questions from our permissioned manuals.") },
    corpus: { documentCount: context(5000) },
    security: { aclStrategy: required("metadata-filter") }
  };
  const result = selection(workload);
  for (const component of ["sparse-retriever", "dense-retriever", "vector-search-store"] as const) {
    const item = result.requirements.find((candidate) => candidate.component === component);
    assert.ok(item);
    assert.ok(item.requiredCapabilities.includes("pre-retrieval-authorization"));
  }
  const store = result.requirements.find((candidate) => candidate.component === "vector-search-store");
  assert.ok(store && store.component === "vector-search-store");
  assert.equal(store.metadata.filtering, true);
  assert.equal(store.metadata.preRetrievalAcls, true);
});

test("ambiguous high-impact workloads produce a short plain-language clarification", () => {
  const analysis = analyzeWorkloadSpecification(capabilityWorkloads.ambiguous, kb);
  assert.equal(analysis.taskIntentInference.status, "clarification-required");
  assert.equal(analysis.canSelectArchitecture, false);
  const question = analysis.clarificationQuestions.find(({ id }) => id === "task-intent");
  assert.ok(question);
  assert.match(question.question, /answer, support, contradict, oppose, match exactly, or simply discuss/i);
  assert.doesNotMatch(question.question, /cross-encoder|NLI|embedding architecture/i);
});

test("low-confidence inference remains unresolved and cannot silently choose a neutral component", () => {
  const workload: WorkloadSpecificationInput = {
    corpus: { documentCount: context(5000) },
    security: { aclStrategy: required("none") }
  };
  const result = selection(workload);
  assert.equal(result.intentInference.status, "unresolved");
  const reranker = result.requirements.find(({ component }) => component === "reranker");
  assert.ok(reranker && reranker.component === "reranker");
  assert.equal(reranker.taskIntent, null);
  assert.equal(reranker.resolutionStatus, "unresolved-intent");
  assert.equal(reranker.artifactResolution.genericFallbackAllowed, false);
  assert.match(reranker.metadata.trainingObjective, /unresolved/);
});

test("no suitable artifact found is accepted as a valid resolution", () => {
  const reranker = requirement(capabilityWorkloads.counterargument, "reranker");
  const resolution = validateArtifactCompatibility(reranker, "no-suitable-artifact-found");
  assert.equal(resolution.compatible, true);
  assert.equal(resolution.resolution, "no-suitable-artifact-found");
});

test("claim-verification reranker success gate is polarity-specific, not nDCG", () => {
  const workload = {
    task: { description: required("For each claim, find evidence supporting or contradicting it.") },
    corpus: { documentCount: context(10000) },
    security: { aclStrategy: required("none" as const) }
  };
  const result = selection(workload);
  const reranker = result.requirements.find(({ component }) => component === "reranker");
  assert.ok(reranker?.successGate);
  assert.match(reranker.successGate.metric, /support-recall/);
  assert.match(reranker.successGate.metric, /contradiction-recall/);
  assert.doesNotMatch(reranker.successGate.metric, /ndcg/i);
});

test("all structured requirements validate after serialization and are represented in human-readable output", () => {
  const result = selection(capabilityWorkloads.counterargument);
  const serialized = JSON.parse(JSON.stringify(result)) as unknown;
  CapabilitySelectionSchema.parse(serialized);
  for (const item of result.requirements) ComponentCapabilityRequirementSchema.parse(item);
  const text = renderCapabilitySelection(result).join("\n");
  for (const item of result.requirements) {
    assert.match(text, new RegExp(item.component));
    for (const capability of [...item.requiredCapabilities, ...item.preferredCapabilities, ...item.prohibitedCapabilities]) {
      assert.ok(text.includes(capability), `${item.component} omitted ${capability}`);
    }
    for (const unsuitable of item.unsuitableFamilies) {
      assert.ok(text.includes(unsuitable.family));
      assert.ok(text.includes(unsuitable.reason));
    }
    assert.ok(text.includes(item.artifactResolution.responsibility));
    if (item.successGate) {
      assert.ok(text.includes(item.successGate.baseline));
      assert.ok(text.includes(item.successGate.metric));
    }
  }
});

test("every query type is mapped to a task intent or marked intent-neutral", () => {
  const queryTypes = kb.vocabularies.find(({ id }) => id === "queryTypes");
  assert.ok(queryTypes);
  const intents = new Set<string>(kb.taskIntentProfiles.map(({ id }) => id));
  for (const { id } of queryTypes.values) {
    assert.ok(id in queryTypeIntent, `query type "${id}" has no task-intent decision`);
    const intent = queryTypeIntent[id];
    if (intent !== null) assert.ok(intent && intents.has(intent), `query type "${id}" maps to unknown intent "${intent}"`);
  }
  assert.deepEqual(Object.keys(queryTypeIntent).sort(), queryTypes.values.map(({ id }) => id).sort());
});

test("synthesis is inferred from ordinary language and from the query type", () => {
  const base = {
    corpus: { documentCount: context(5000), languages: required(["en"]) },
    security: { aclStrategy: required("none" as const) }
  };
  const described = selection({
    ...base,
    task: { description: required("Summarize what our quarterly reports say across multiple documents.") }
  });
  assert.equal(described.intentInference.primaryIntent, "cross-document-synthesis");
  const packer = described.requirements.find(({ component }) => component === "context-packer");
  assert.ok(packer?.requiredCapabilities.includes("multi-source-evidence-ordering"));

  const typed = selection({ ...base, corpus: { ...base.corpus, queryTypes: context(["synthesis"]) } });
  assert.equal(typed.intentInference.status, "inferred");
  assert.equal(typed.intentInference.primaryIntent, "cross-document-synthesis");

  const code = selection({ ...base, corpus: { ...base.corpus, queryTypes: context(["code-search"]) } });
  assert.equal(code.intentInference.primaryIntent, "exact-identifier-lookup");
});
