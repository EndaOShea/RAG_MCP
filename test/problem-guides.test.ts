import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { selectProblemGuides } from "../src/core/problem-guides.js";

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
