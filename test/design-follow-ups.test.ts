import assert from "node:assert/strict";
import test from "node:test";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { registerTools } from "../src/tools/register.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import { buildRagEvaluationPlan } from "../src/core/evaluation.js";

type CapturedTool = {
  handler: (input: Record<string, unknown>) => Promise<CallToolResult>;
};

function captureTools(): Map<string, CapturedTool> {
  const tools = new Map<string, CapturedTool>();
  const fakeServer = {
    registerTool(name: string, _config: unknown, handler: CapturedTool["handler"]) {
      tools.set(name, { handler });
    },
    tool(name: string, _description: string, _schema: unknown, handler: CapturedTool["handler"]) {
      tools.set(name, { handler });
    }
  };
  registerTools(fakeServer as never);
  return tools;
}

const required = <T>(value: T) => ({ strength: "required" as const, value });

const structuralWorkload = {
  corpus: {
    documentCount: required(20000),
    formats: required(["pdf", "docx"]),
    contentTraits: required(["structural-units", "citation-sensitive"])
  },
  security: { aclStrategy: required("none" as const) }
};

test("structural-units workloads put a structure-native strategy first in the chunking plan", () => {
  const kb = loadKnowledgeBase();
  const architecture = composeArchitecture(structuralWorkload, kb);
  const first = architecture.chunkingPlan[0];
  assert.ok(first, "chunkingPlan is empty");
  assert.ok(
    ["parent-child", "document-aware"].includes(first.id),
    `expected a structure-native strategy first, got ${first.id}`
  );

  const baseline = composeArchitecture(
    { corpus: { documentCount: required(20000), formats: required(["pdf", "docx"]) }, security: { aclStrategy: required("none" as const) } },
    kb
  );
  assert.equal(baseline.chunkingPlan[0]?.id, "recursive", "non-trait ordering must be unchanged");
});

test("the chunking experiment references the structure-native strategy for structural-units workloads", () => {
  const plan = buildRagEvaluationPlan(structuralWorkload, loadKnowledgeBase());
  const experiment = plan.experiments.find(({ id }) => id === "experiment-chunking");
  assert.ok(experiment, "chunking experiment missing");
  assert.ok(
    ["parent-child", "document-aware"].includes(experiment.decisionId),
    `expected a structure-native decisionId, got ${experiment.decisionId}`
  );
});

test("include filters the design response to the requested sections and lists omissions", async () => {
  const tools = captureTools();
  const design = tools.get("design_rag_implementation");
  assert.ok(design);
  const filtered = (await design.handler({
    workload: structuralWorkload,
    include: ["architecture", "capabilitySelection"]
  })).structuredContent as { result: Record<string, unknown> };
  assert.ok(filtered.result.architecture, "architecture missing");
  assert.ok(filtered.result.capabilitySelection, "capabilitySelection missing");
  assert.equal("blueprint" in filtered.result, false, "blueprint should be omitted");
  assert.equal("selections" in filtered.result, false, "selections should be omitted");
  assert.deepEqual(filtered.result.omittedSections, ["blueprint", "selections"]);
  assert.ok(filtered.result.implementationResolution, "contracts must always be present");
  assert.ok(filtered.result.designReview, "designReview must always be present");

  const full = (await design.handler({ workload: structuralWorkload })).structuredContent as {
    result: Record<string, unknown>;
  };
  for (const key of ["architecture", "blueprint", "capabilitySelection", "selections"]) {
    assert.ok(full.result[key], `${key} missing from unfiltered response`);
  }
  assert.equal("omittedSections" in full.result, false, "no omissions note when nothing is omitted");
});

test("section filtering leaves the human summary text unchanged", async () => {
  const tools = captureTools();
  const design = tools.get("design_rag_implementation");
  assert.ok(design);
  const full = await design.handler({ workload: structuralWorkload });
  const filtered = await design.handler({ workload: structuralWorkload, include: ["architecture"] });
  const fullText = (full.content as Array<{ text: string }>)[0].text;
  const filteredText = (filtered.content as Array<{ text: string }>)[0].text;
  assert.ok(fullText.length > 0);
  assert.equal(filteredText, fullText);
});

test("compact detail keeps every decision and its reason in a fraction of the size", async () => {
  const tools = captureTools();
  const design = tools.get("design_rag_implementation");
  assert.ok(design);
  const size = (result: { content?: unknown; structuredContent?: unknown }) =>
    (result.content as Array<{ text: string }>)[0].text.length + JSON.stringify(result.structuredContent).length;
  const full = await design.handler({ detailLevel: "full", workload: structuralWorkload });
  const compact = await design.handler({ workload: structuralWorkload, detailLevel: "compact" });
  const byDefault = await design.handler({ workload: structuralWorkload });
  assert.deepEqual(byDefault.structuredContent, compact.structuredContent, "compact is the default");
  assert.deepEqual(byDefault.content, compact.content);
  assert.ok(size(compact) < size(full) * 0.25, `compact ${size(compact)} should be under a quarter of full ${size(full)}`);

  type Component = { id: string; reasons: string[] };
  type Architecture = Record<"mandatory" | "recommended" | "optional" | "rejected", Component[]> & { selectedComponentIds: string[] };
  const fullResult = (full.structuredContent as { result: { architecture: Architecture } }).result;
  const result = (compact.structuredContent as { result: Record<string, unknown> & { architecture: Architecture } }).result;
  assert.equal(result.detailLevel, "compact");
  assert.equal("detailLevel" in fullResult, false);
  assert.deepEqual(result.architecture.selectedComponentIds, fullResult.architecture.selectedComponentIds);
  for (const status of ["mandatory", "recommended", "optional", "rejected"] as const) {
    assert.deepEqual(
      result.architecture[status].map(({ id, reasons }) => ({ id, reasons })),
      fullResult.architecture[status].map(({ id, reasons }) => ({ id, reasons })),
      status
    );
  }
  for (const key of ["blueprint", "capabilitySelection", "selections", "implementationResolution", "designReview"]) {
    assert.ok(result[key], `${key} missing from compact response`);
  }
  const omitted = result.omittedDetail as { howToFetch: string; bySection: Record<string, string> };
  assert.match(omitted.howToFetch, /detailLevel "full"/);
  assert.deepEqual(Object.keys(omitted.bySection), ["architecture", "blueprint", "capabilitySelection", "selections"]);
  assert.doesNotMatch(JSON.stringify(result.architecture), /"provenance"|"dimensions"/);

  const text = (compact.content as Array<{ text: string }>)[0].text;
  const fullText = (full.content as Array<{ text: string }>)[0].text;
  for (const heading of ["## Recommended implementation", "## Selected supporting components", "## Request-time implementation path", "## Confidence and validation"]) {
    assert.ok(text.includes(heading), heading);
  }
  assert.ok(!text.includes("## Component capability requirements"));
  assert.match(text, /## Omitted at compact detail\n\nRequest detailLevel "full" for: .*Component capability requirements/);
  const recommended = fullText.slice(fullText.indexOf("## Selected supporting components"), fullText.indexOf("## Request-time implementation path")).trim();
  assert.ok(text.includes(recommended), "kept sections must be unchanged");
});

test("compact detail combines with the section filter", async () => {
  const tools = captureTools();
  const design = tools.get("design_rag_implementation");
  assert.ok(design);
  const result = ((await design.handler({ workload: structuralWorkload, detailLevel: "compact", include: ["architecture"] }))
    .structuredContent as { result: Record<string, unknown> }).result;
  assert.ok(result.architecture);
  assert.equal("blueprint" in result, false);
  assert.deepEqual(result.omittedSections, ["blueprint", "capabilitySelection", "selections"]);
  assert.deepEqual(Object.keys((result.omittedDetail as { bySection: object }).bySection), ["architecture"]);
});
