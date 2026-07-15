import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { recommendArchitecture } from "../src/core/rules.js";
import { analyzeWorkloadSpecification, normalizeWorkloadSpecification } from "../src/core/specification.js";
import { normalizeVocabularyValues } from "../src/core/vocabulary.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

test("canonical vocabularies cover every Phase 2 input category", () => {
  const kb = loadKnowledgeBase();
  assert.deepEqual(
    kb.vocabularies.map(({ id }) => id),
    ["fileTypes", "modalities", "contentTraits", "queryTypes", "constraints", "deploymentTargets"]
  );
  assert.ok(kb.vocabularies.every(({ values }) => values.length > 0));
});

test("MIME types, extensions, synonyms, and underscore variants normalize to canonical values", () => {
  const normalized = normalizeWorkloadSpecification({
    constraints: required(["low-latency"]),
    corpus: {
      documentCount: context(1000),
      formats: context(["application/pdf", ".pdf", "markdown", "typescript", ".png"]),
      modalities: context(["images", "structured_data"]),
      contentTraits: context(["long_context", "self-checking"]),
      queryTypes: context(["fact_lookup", "sql"])
    },
    security: { aclStrategy: required("none") },
    operational: { deploymentPreference: context(["self-hosted"]) }
  });

  assert.deepEqual(normalized.constraints, required(["low_latency"]));
  assert.deepEqual(
    normalized.corpus?.formats,
    context(["pdf", "html_markdown", "code", "image"])
  );
  assert.deepEqual(normalized.corpus?.modalities, context(["image", "structured-data"]));
  assert.deepEqual(normalized.corpus?.contentTraits, context(["long-context", "self_checking"]));
  assert.deepEqual(normalized.corpus?.queryTypes, context(["fact-lookup", "structured-lookup"]));
  assert.deepEqual(normalized.operational?.deploymentPreference, context(["server"]));
});

test("normalization diagnostics preserve every original value", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: {
      documentCount: context(10),
      formats: context(["application/pdf", "pdf"])
    },
    security: { aclStrategy: required("none") }
  });

  assert.deepEqual(
    analysis.normalizationDiagnostics.filter(({ vocabulary }) => vocabulary === "fileTypes"),
    [
      {
        vocabulary: "fileTypes",
        originalValue: "application/pdf",
        status: "alias",
        canonicalValue: "pdf"
      },
      {
        vocabulary: "fileTypes",
        originalValue: "pdf",
        status: "canonical",
        canonicalValue: "pdf"
      }
    ]
  );
});

test("unknown vocabulary values are reported, suggested when safe, and excluded from normalized inputs", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: {
      documentCount: context(100),
      formats: context(["application/x-custom-format", "pdff"])
    },
    security: { aclStrategy: required("none") }
  });

  assert.deepEqual(analysis.normalized.corpus?.formats, context([]));
  assert.deepEqual(
    analysis.unknownValues
      .filter(({ source, path }) => source === "unrecognized" && path === "corpus.formats")
      .map(({ originalValue, suggestion }) => ({ originalValue, suggestion })),
    [
      { originalValue: "application/x-custom-format", suggestion: undefined },
      { originalValue: "pdff", suggestion: "pdf" }
    ]
  );
  assert.ok(analysis.clarificationQuestions.some(({ id }) => id === "content-shape"));
});

test("alias and canonical architecture inputs produce identical recommendations", () => {
  const kb = loadKnowledgeBase();
  const canonical = recommendArchitecture(
    {
      documentCount: 1,
      fileTypes: ["pdf"],
      contentTraits: ["long-context"],
      constraints: ["low_latency"]
    },
    kb
  );
  const aliases = recommendArchitecture(
    {
      documentCount: 1,
      fileTypes: ["application/pdf"],
      contentTraits: ["long_context"],
      constraints: ["low-latency"]
    },
    kb
  );
  const project = (result: ReturnType<typeof recommendArchitecture>) => ({
    candidates: [result.primary, ...result.alternatives].map((candidate) => candidate?.id),
    scores: [result.primary, ...result.alternatives].map((candidate) => candidate?.score),
    suggestedChunking: result.suggestedChunking,
    retrievalPlan: result.retrievalPlan
  });

  assert.deepEqual(project(aliases), project(canonical));
  assert.ok(aliases.inputDiagnostics.every(({ status }) => status === "alias"));
});

test("unknown legacy inputs are diagnosed and cannot silently affect recommendations", () => {
  const kb = loadKnowledgeBase();
  const unknown = recommendArchitecture({ documentCount: 500, fileTypes: ["application/x-custom-format"] }, kb);
  const omitted = recommendArchitecture({ documentCount: 500 }, kb);

  assert.equal(unknown.primary?.id, omitted.primary?.id);
  assert.deepEqual(
    unknown.alternatives.map(({ id, score }) => ({ id, score })),
    omitted.alternatives.map(({ id, score }) => ({ id, score }))
  );
  assert.deepEqual(unknown.inputDiagnostics, [
    {
      vocabulary: "fileTypes",
      originalValue: "application/x-custom-format",
      status: "unknown"
    }
  ]);
});

test("Office spreadsheet MIME types normalize to the spreadsheet format", () => {
  const kb = loadKnowledgeBase();
  const result = normalizeVocabularyValues(kb, "fileTypes", [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel"
  ]);

  assert.deepEqual(result.values, ["spreadsheet"]);
  assert.ok(result.diagnostics.every(({ status }) => status === "alias"));
});

test("close-value suggestions are conservative and deterministic", () => {
  const kb = loadKnowledgeBase();
  const result = normalizeVocabularyValues(kb, "constraints", ["low_latenxy", "completely-unrelated"]);

  assert.equal(result.diagnostics[0].suggestion, "low_latency");
  assert.equal(result.diagnostics[1].suggestion, undefined);
});

test("structural-units trait and on-premises deployment aliases normalize to canonical values", () => {
  const kb = loadKnowledgeBase();
  const traits = normalizeVocabularyValues(kb, "contentTraits", [
    "structural-units", "structural_units", "clause-structured", "statute", "regulation"
  ]);
  assert.deepEqual(traits.values, ["structural-units"]);
  assert.ok(traits.diagnostics.every(({ status }) => status !== "unknown"));

  const targets = normalizeVocabularyValues(kb, "deploymentTargets", ["on-premises", "on-prem", "on_premises"]);
  assert.deepEqual(targets.values, ["server"]);
  assert.ok(targets.diagnostics.every(({ status }) => status === "alias"));
});
