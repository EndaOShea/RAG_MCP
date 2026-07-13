import assert from "node:assert/strict";
import test from "node:test";
import { VisualNodeSchema } from "../schemas/visualization.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { designRagVisualGuidance } from "../src/core/visualization/index.js";
import { DEFAULT_MERMAID_MAX_CHARACTERS, renderAlternativeMermaid } from "../src/core/visualization/mermaid.js";
import { VisualizeRagImplementationOutputSchema, visualizeRagImplementation } from "../src/tools/register-v03.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

const knowledgeBase = loadKnowledgeBase();
const workload = phase10Workloads.find(({ id }) => id === "secure-fresh-audited-pdfs")!.input;
const provenance = [{
  sourceType: "policy-default" as const,
  sourceId: "security-test",
  rationale: "Exercise visual content validation."
}];

test("visual schemas reject unsafe IDs, control characters, and bidirectional overrides", () => {
  const base = {
    id: "node:safe", sourceId: "source:safe", label: "Safe label", kind: "retriever" as const,
    lane: "query" as const, disposition: "recommended-default" as const, summary: "Safe summary.",
    reason: "Safe reason.", configuration: {}, properties: [], provenance
  };
  assert.equal(VisualNodeSchema.safeParse({ ...base, id: "node; click attacker" }).success, false);
  assert.equal(VisualNodeSchema.safeParse({ ...base, label: "Unsafe\nclick attacker" }).success, false);
  assert.equal(VisualNodeSchema.safeParse({ ...base, summary: "spoof\u202eexe" }).success, false);
});

test("Mermaid rendering neutralizes active content and Unicode statement separators", () => {
  const guidance = structuredClone(designRagVisualGuidance(workload, knowledgeBase));
  const option = guidance.alternatives.find(({ role }) => role === "recommended")!;
  const view = option.graph.views.find(({ kind }) => kind === "query")!;
  const node = option.graph.nodes.find(({ id }) => view.nodeIds.includes(id))!;
  node.label = `"]\u2028click attacker href javascript:alert(1) <script> %%{init:{securityLevel:'loose'}}%%`;
  const output = renderAlternativeMermaid(option, ["query"])[0].mermaid;
  assert.doesNotMatch(output, /<script|javascript:|%%\{|\n\s*(?:click|href|style|linkStyle)\b/i);
  assert.doesNotMatch(output, /[\u2028\u2029\u202a-\u202e\u2066-\u2069]/u);
  assert.match(output, /interaction/);
});

test("Mermaid output remains globally bounded even when a larger override is requested", () => {
  const guidance = designRagVisualGuidance(workload, knowledgeBase);
  const option = guidance.alternatives.find(({ role }) => role === "recommended")!;
  for (const rendered of renderAlternativeMermaid(option, undefined, { maxCharacters: 10_000_000 })) {
    assert.ok(rendered.mermaid.length <= DEFAULT_MERMAID_MAX_CHARACTERS);
  }
});

test("visual guidance labels claims as unvalidated and exposes confidence and information gains", () => {
  const sparse = visualizeRagImplementation({
    workload: phase10Workloads.find(({ id }) => id === "baseline-business-documents")!.input,
    detailLevel: "compact"
  }).guidance;
  assert.equal(sparse.claimStatus.status, "architectural-guidance-unvalidated");
  assert.equal(sparse.claimStatus.metricBasis, "caller-supplied-targets-and-qualitative-estimates");
  assert.equal(sparse.claimStatus.measuredResultsPresent, false);
  assert.ok(sparse.claimStatus.confidenceScore >= 0 && sparse.claimStatus.confidenceScore <= 100);
  assert.ok(sparse.claimStatus.informationGainQuestions.length > 0);
  assert.match(sparse.claimStatus.disclaimer, /not (?:a )?measured workload result/i);
  assert.equal(VisualizeRagImplementationOutputSchema.shape.guidance.safeParse(sparse).success, true);
});

test("every deployable option and comparison carries a removal-oriented validation experiment", () => {
  const guidance = designRagVisualGuidance(
    phase10Workloads.find(({ id }) => id === "baseline-business-documents")!.input,
    knowledgeBase
  );
  assert.ok(guidance.alternatives.every(({ validationExperiments }) => validationExperiments.length > 0));
  assert.ok(guidance.comparisons.every(({ validationExperiments }) => validationExperiments.length > 0));
  const serialized = JSON.stringify(guidance).toLowerCase();
  assert.doesNotMatch(serialized, /embedding scatter|ranked result visualization|measured quality outcome/);
});
