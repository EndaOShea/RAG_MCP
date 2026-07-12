import assert from "node:assert/strict";
import test from "node:test";
import type { RagVisualGuidance } from "../schemas/visualization.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { designRagVisualGuidance } from "../src/core/visualization/index.js";
import {
  renderAlternativeMermaid,
  renderVisualGuidanceMermaid
} from "../src/core/visualization/mermaid.js";
import { renderVisualGuidanceWalkthroughs } from "../src/core/visualization/text.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const knowledgeBase = loadKnowledgeBase();
const input = phase10Workloads.find(({ id }) => id === "secure-fresh-audited-pdfs")!.input;

function guidance(): RagVisualGuidance {
  return designRagVisualGuidance(input, knowledgeBase);
}

test("all six views render as byte-stable Mermaid with explicit semantic labels", () => {
  const result = guidance();
  const first = renderVisualGuidanceMermaid(result);
  const second = renderVisualGuidanceMermaid(result);
  assert.deepEqual(second, first);
  assert.deepEqual(first.map(({ viewKind }) => viewKind), [
    "system", "ingestion", "query", "deployment", "lifecycle", "validation"
  ]);
  for (const rendered of first) {
    assert.match(rendered.mermaid, /^flowchart (LR|TB)\n/);
    assert.match(rendered.mermaid, /\[(required|default|optional|\?)\]/);
    assert.match(rendered.mermaid, /\[(ingestion|query|governance|operations)\]/);
    assert.match(rendered.mermaid, /(Requires|Feeds|Enforces|Observes|Invalidates|Filters|Publishes To|Fallback To)/);
    assert.equal(rendered.compacted, false);
  }
});

test("Mermaid identifiers derive from stable IDs rather than display labels", () => {
  const result = guidance();
  const option = result.alternatives.find(({ role }) => role === "recommended")!;
  const rendered = renderAlternativeMermaid(option, ["query"])[0].mermaid;
  assert.match(rendered, /n_retrieval_3a_retrieve_2d_candidates/);
  assert.doesNotMatch(rendered, /^\s*RetrieveCandidates(?:\W|$)/m);
});

test("user-derived labels cannot inject Mermaid directives, HTML, links, or statements", () => {
  const result = structuredClone(guidance());
  const option = result.alternatives.find(({ role }) => role === "recommended")!;
  const view = option.graph.views.find(({ kind }) => kind === "query")!;
  const node = option.graph.nodes.find(({ id }) => view.nodeIds.includes(id))!;
  node.label = `unsafe\"]\nclick target href \"javascript:alert(1)\" <script> %%{init: {}}%%`;
  const rendered = renderAlternativeMermaid(option, ["query"])[0].mermaid;
  assert.doesNotMatch(rendered, /<script|javascript:|%%\{|\n\s*click\s|\bhref\b/i);
  assert.match(rendered, /interaction/);
});

test("oversized diagrams compact deterministically and report omitted structure", () => {
  const result = guidance();
  const first = renderVisualGuidanceMermaid(result, ["system"], { maxCharacters: 1_200 })[0];
  const second = renderVisualGuidanceMermaid(result, ["system"], { maxCharacters: 1_200 })[0];
  assert.deepEqual(second, first);
  assert.equal(first.compacted, true);
  assert.ok(first.mermaid.length <= 1_200);
  assert.ok(first.omittedNodeCount > 0);
  assert.match(first.mermaid, /Compact/);
});

test("plain-text fallback preserves ordered steps, configuration, failures, reasons, and provenance", () => {
  const result = guidance();
  const rendered = renderVisualGuidanceWalkthroughs(result, ["retriever-timeout"], { maxCharacters: 100_000 });
  assert.equal(rendered.length, 1);
  assert.equal(rendered[0].truncated, false);
  assert.match(rendered[0].text, /1\. /);
  assert.match(rendered[0].text, /Option configuration:/);
  assert.match(rendered[0].text, /Why:/);
  assert.match(rendered[0].text, /Configuration:/);
  assert.match(rendered[0].text, /Failure behavior: degraded/);
  assert.match(rendered[0].text, /Expected outcome:/);
  assert.match(rendered[0].text, /Provenance:/);
  assert.deepEqual(
    renderVisualGuidanceWalkthroughs(result, ["retriever-timeout"], { maxCharacters: 100_000 }),
    rendered
  );
});

test("plain-text fallback is bounded and makes truncation explicit", () => {
  const rendered = renderVisualGuidanceWalkthroughs(guidance(), ["normal-query"], { maxCharacters: 800 })[0];
  assert.equal(rendered.truncated, true);
  assert.ok(rendered.text.length <= 800);
  assert.match(rendered.text, /complete detail remains in structuredContent/);
});
