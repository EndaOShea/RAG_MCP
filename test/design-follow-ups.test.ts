import assert from "node:assert/strict";
import test from "node:test";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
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
  const fullText = (full.content?.[0] as { text: string }).text;
  const filteredText = (filtered.content?.[0] as { text: string }).text;
  assert.ok(fullText.length > 0);
  assert.equal(filteredText, fullText);
});
