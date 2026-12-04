import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { matchProblemGuides, selectProblemGuides } from "../src/core/problem-guides.js";

test("natural-language symptoms select the relevant diagnostic guides", () => {
  const guides = selectProblemGuides(loadKnowledgeBase().problemGuides, [
    "answers hallucinate despite relevant sources",
    "table cells and units are missed",
    "stale documents are cited after updates",
    "results occasionally cross tenant boundaries"
  ]);

  assert.deepEqual(guides.map(({ id }) => id), [
    "hallucinations",
    "tables-not-retrieved",
    "stale-answers",
    "permission-leakage"
  ]);
});

test("common shorthand and canonical ids remain deterministic", () => {
  const problemGuides = loadKnowledgeBase().problemGuides;
  assert.deepEqual(selectProblemGuides(problemGuides, ["low recall"]).map(({ id }) => id), ["poor-retrieval"]);
  assert.deepEqual(selectProblemGuides(problemGuides, ["prompt-injection-via-docs"]).map(({ id }) => id), ["prompt-injection-via-docs"]);
  assert.deepEqual(selectProblemGuides(problemGuides, ["the interface color is wrong"]), []);
});

test("plural and tense variants of alias phrasings match without spurious guides", () => {
  const problemGuides = loadKnowledgeBase().problemGuides;
  const guides = selectProblemGuides(problemGuides, [
    "the assistant makes up answers that are not in the documents",
    "values from spreadsheets are missing from responses",
    "answers cite outdated documents even though we uploaded new versions"
  ]);

  assert.deepEqual(guides.map(({ id }) => id), [
    "hallucinations",
    "tables-not-retrieved",
    "stale-answers"
  ]);
});

test("omitting symptoms still returns the complete diagnostic catalog", () => {
  const problemGuides = loadKnowledgeBase().problemGuides;
  assert.deepEqual(selectProblemGuides(problemGuides, []), problemGuides);
});

test("everyday phrasings reach the guide a practitioner would expect", () => {
  const problemGuides = loadKnowledgeBase().problemGuides;
  const expected: Record<string, string[]> = {
    "answers cite the wrong document": ["bad-citations"],
    "domain vocabulary is ranked badly": ["poor-retrieval"],
    "our acronyms are never found": ["poor-retrieval"],
    "the bot is slow": ["latency-too-high"],
    "costs are exploding": ["cost-too-high"],
    "it refuses to answer questions it should": ["over-refusal"],
    "numbers in totals are wrong": ["numeric-aggregation-fail"],
    "users see other customers data": ["permission-leakage"],
    "pdf tables come out garbled": ["parsing-ocr-errors"],
    "chunks cut sentences in half": ["chunk-boundary-loss"],
    "two documents contradict each other": ["conflicting-sources"],
    "it cannot link facts across documents": ["multi-hop-fail"],
    "the same paragraph shows up five times": ["duplicate-context"],
    "we have no way to measure quality": ["missing-evaluation-set"],
    "deleted customer data still shows up": ["sensitive-data-leakage"],
    "it makes things up": ["hallucinations"],
    "users see other customers' documents": ["permission-leakage"],
    "the same chunk appears three times": ["duplicate-context"],
    "we don't know if it's getting better": ["missing-evaluation-set"]
  };
  for (const [symptom, ids] of Object.entries(expected)) {
    assert.deepEqual(selectProblemGuides(problemGuides, [symptom]).map(({ id }) => id), ids, symptom);
  }
});

test("a symptom that shares only generic words with a guide is reported as unmatched", () => {
  const problemGuides = loadKnowledgeBase().problemGuides;
  const result = matchProblemGuides(problemGuides, ["stale answers", "the logo is blurry", "the interface color is wrong"]);
  assert.deepEqual(result.guides.map(({ id }) => id), ["stale-answers"]);
  assert.deepEqual(result.unmatchedSymptoms, ["the logo is blurry", "the interface color is wrong"]);
  assert.deepEqual(matchProblemGuides(problemGuides, []).unmatchedSymptoms, []);
});

test("the vocabulary-mismatch guide points to fine-tuning as a fix", () => {
  const guide = loadKnowledgeBase().problemGuides.find(({ id }) => id === "poor-retrieval");
  assert.ok(guide?.fixes.some((fix) => /fine-tune/.test(fix)));
});
