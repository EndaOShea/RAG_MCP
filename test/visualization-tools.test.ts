import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { registerTools } from "../src/tools/register.js";
import {
  VisualizeRagImplementationInputSchema,
  VisualizeRagImplementationOutputSchema,
  slimGuidance,
  visualizeRagImplementation
} from "../src/tools/register-v03.js";
import type { RagVisualGuidance } from "../schemas/visualization.js";

const workload = {
  corpus: { documentCount: { strength: "required" as const, value: 5_000 } },
  security: { aclStrategy: { strength: "required" as const, value: "none" as const } }
};

test("registers the additive v0.3 tool with declared input and output schemas", () => {
  let captured: { inputSchema?: Record<string, unknown>; outputSchema?: Record<string, unknown>; handler?: (input: Record<string, unknown>) => Promise<CallToolResult> } | undefined;
  const server = {
    registerTool(name: string, config: Record<string, unknown>, handler: (input: Record<string, unknown>) => Promise<CallToolResult>) {
      if (name === "visualize_rag_implementation") captured = { ...config, handler };
    },
    tool() {}
  };
  registerTools(server as never);
  assert.ok(captured?.inputSchema);
  assert.ok(captured.outputSchema);
  assert.ok(captured.handler);
});

test("v0.3 input rejects unsupported views, scenarios, duplicate selections, and excessive alternatives", () => {
  for (const input of [
    { workload, views: ["unknown"] },
    { workload, scenarios: ["unknown"] },
    { workload, views: ["query", "query"] },
    { workload, alternatives: { max: 5 } }
  ]) assert.equal(VisualizeRagImplementationInputSchema.safeParse(input).success, false);
});

test("compact output uses bounded defaults and reports every omission or truncation", () => {
  const output = visualizeRagImplementation({ workload });
  assert.equal(VisualizeRagImplementationOutputSchema.safeParse(output).success, true);
  assert.equal(output.toolContractVersion, "0.4");
  assert.ok(output.guidance.alternatives.every((alternative) => !("graph" in alternative)));
  assert.equal(output.guidance.comparisons, undefined);
  assert.ok(output.omissions.optionalDetail.includes("Structural graphs omitted; set includeGraphs=true to include them."));
  assert.ok(output.omissions.optionalDetail.includes("Structural comparisons omitted; set includeComparisons=true to include them."));
  assert.equal(output.visualizationSchemaVersion, "0.1");
  assert.equal(output.applicationVersion, "0.6.0");
  assert.equal(output.knowledgeVersion, "2026.07.15-structural-units-1");
  assert.equal(output.detailLevel, "compact");
  assert.ok(output.guidance.alternatives.length <= 2);
  assert.deepEqual(output.guidance.walkthroughs.map(({ scenario }) => scenario), ["normal-query"]);
  assert.deepEqual(output.omissions.views, ["ingestion", "deployment", "lifecycle", "validation"]);
  assert.deepEqual(output.fallbacks.mermaid.map(({ viewKind }) => viewKind), ["system", "query"]);
  assert.ok(output.fallbacks.mermaid.every(({ mermaid }) => mermaid.length <= 12_000));
  assert.ok(output.omissions.compactedMermaidViewIds.length > 0);
  assert.ok(output.omissions.truncatedWalkthroughIds.length > 0);
  assert.ok(output.omissions.optionalDetail.length > 0);
});

test("full and compact controls preserve recommendation semantics", () => {
  const compact = visualizeRagImplementation({
    workload,
    views: ["query"],
    scenarios: [],
    alternatives: { max: 1 },
    detailLevel: "compact"
  });
  const full = visualizeRagImplementation({
    workload,
    alternatives: { max: 1 },
    detailLevel: "full",
    includeGraphs: true,
    includeComparisons: true
  });
  const compactRecommended = compact.guidance.alternatives.find(({ role }) => role === "recommended")!;
  const fullRecommended = full.guidance.alternatives.find(({ role }) => role === "recommended")!;
  assert.deepEqual(compactRecommended.configuration, fullRecommended.configuration);
  assert.equal(compactRecommended.hardRequirements.status, "satisfied");
  assert.equal(fullRecommended.hardRequirements.status, "satisfied");
  assert.ok(fullRecommended.graph);
  assert.deepEqual(fullRecommended.graph.views.map(({ kind }) => kind), [
    "system", "ingestion", "query", "deployment", "lifecycle", "validation"
  ]);
  assert.equal(full.omissions.views.length, 0);
  assert.equal(full.omissions.scenarios.length, 0);
  assert.equal(full.omissions.optionalDetail.length, 0);
});

test("explicit selections are projected and inapplicable scenarios are reported", () => {
  const output = visualizeRagImplementation({
    workload,
    views: ["lifecycle"],
    scenarios: ["permission-deny", "parser-failure"],
    alternatives: { max: 3, roles: ["runner-up"] },
    detailLevel: "full",
    includeGraphs: true
  });
  assert.ok(output.guidance.alternatives.some(({ role }) => role === "recommended"));
  assert.ok(output.guidance.alternatives.some(({ role }) => role === "runner-up"));
  assert.ok(output.guidance.alternatives.every(({ graph }) => graph && graph.views.length === 1 && graph.views[0].kind === "lifecycle"));
  assert.deepEqual(output.guidance.walkthroughs.map(({ scenario }) => scenario), ["parser-failure"]);
  assert.deepEqual(output.omissions.unavailableRequestedScenarios, ["permission-deny"]);
});

test("registered handler returns compact text plus the strict v0.3 structured envelope", async () => {
  let handler: ((input: Record<string, unknown>) => Promise<CallToolResult>) | undefined;
  const server = {
    registerTool(name: string, _config: Record<string, unknown>, candidate: (input: Record<string, unknown>) => Promise<CallToolResult>) {
      if (name === "visualize_rag_implementation") handler = candidate;
    },
    tool() {}
  };
  registerTools(server as never);
  const response = await handler!({ workload, views: ["query"], scenarios: [], alternatives: { max: 1 } });
  assert.equal(response.content[0]?.type, "text");
  assert.doesNotMatch(response.content[0]?.type === "text" ? response.content[0].text : "", /^\s*\{/);
  VisualizeRagImplementationOutputSchema.parse(response.structuredContent);
});

test("representative responses remain byte-bounded and fallback truncation is deterministic", () => {
  const input = {
    workload,
    detailLevel: "full" as const
  };
  const first = visualizeRagImplementation(input);
  const second = visualizeRagImplementation(input);
  const serialized = JSON.stringify(first);

  assert.equal(JSON.stringify(second), serialized);
  assert.ok(Buffer.byteLength(serialized, "utf8") < 1_000_000);
  assert.ok(first.fallbacks.mermaid.every(({ mermaid }) => mermaid.length <= 60_000));
  assert.ok(first.fallbacks.walkthroughs.every(({ text }) => text.length <= 12_000));
  assert.deepEqual(
    first.omissions.truncatedWalkthroughIds,
    first.fallbacks.walkthroughs.filter(({ truncated }) => truncated).map(({ walkthroughId }) => walkthroughId)
  );
});

function decodeViewerFragment(url: string): string {
  const hash = new URL(url).hash.slice(1);
  assert.ok(hash.startsWith("z:"));
  const b64 = hash.slice(2).replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  return inflateRawSync(Buffer.from(padded, "base64")).toString("utf8");
}

test("adds a round-trippable viewerUrl to every mermaid view when the base URL is set", () => {
  const previous = process.env.RAG_MCP_PUBLIC_BASE_URL;
  process.env.RAG_MCP_PUBLIC_BASE_URL = "https://viewer.test/";
  try {
    const output = visualizeRagImplementation({ workload });
    assert.ok(output.fallbacks.mermaid.length > 0);
    for (const view of output.fallbacks.mermaid) {
      assert.ok(view.viewerUrl, `missing viewerUrl on ${view.viewId}`);
      assert.ok(view.viewerUrl.startsWith("https://viewer.test/viewer#z:"));
      assert.equal(decodeViewerFragment(view.viewerUrl), view.mermaid);
    }
  } finally {
    if (previous === undefined) delete process.env.RAG_MCP_PUBLIC_BASE_URL;
    else process.env.RAG_MCP_PUBLIC_BASE_URL = previous;
  }
});

test("omits viewerUrl entirely when no public base URL is configured", () => {
  const previous = process.env.RAG_MCP_PUBLIC_BASE_URL;
  delete process.env.RAG_MCP_PUBLIC_BASE_URL;
  try {
    const output = visualizeRagImplementation({ workload });
    for (const view of output.fallbacks.mermaid) {
      assert.equal(view.viewerUrl, undefined);
    }
  } finally {
    if (previous !== undefined) process.env.RAG_MCP_PUBLIC_BASE_URL = previous;
  }
});

test("omits oversized viewer URLs, reports them in optionalDetail, and keeps the summary truthful", async () => {
  const previous = process.env.RAG_MCP_PUBLIC_BASE_URL;
  process.env.RAG_MCP_PUBLIC_BASE_URL = "https://viewer.test/" + "x".repeat(33_000);
  try {
    let handler: ((input: Record<string, unknown>) => Promise<CallToolResult>) | undefined;
    const server = {
      registerTool(name: string, _config: Record<string, unknown>, candidate: (input: Record<string, unknown>) => Promise<CallToolResult>) {
        if (name === "visualize_rag_implementation") handler = candidate;
      },
      tool() {}
    };
    registerTools(server as never);
    const response = await handler!({ workload });
    const output = VisualizeRagImplementationOutputSchema.parse(response.structuredContent);
    assert.ok(output.fallbacks.mermaid.length > 0);
    for (const view of output.fallbacks.mermaid) {
      assert.equal(view.viewerUrl, undefined, `unexpected viewerUrl on ${view.viewId}`);
    }
    const detail = output.omissions.optionalDetail.find((entry) => entry.startsWith("Viewer URLs were omitted for oversized view(s):"));
    assert.ok(detail, "expected an optionalDetail entry for omitted viewer URLs");
    for (const view of output.fallbacks.mermaid) {
      assert.ok(detail.includes(view.viewId), `optionalDetail does not name ${view.viewId}`);
    }
    const summary = response.content[0]?.type === "text" ? response.content[0].text : "";
    assert.doesNotMatch(summary, /Each visual view includes a viewerUrl/);
  } finally {
    if (previous === undefined) delete process.env.RAG_MCP_PUBLIC_BASE_URL;
    else process.env.RAG_MCP_PUBLIC_BASE_URL = previous;
  }
});

test("includeGraphs returns every alternative's projected graph and drops the graph omission note", () => {
  const output = visualizeRagImplementation({ workload, includeGraphs: true });
  assert.ok(output.guidance.alternatives.length > 0);
  for (const alternative of output.guidance.alternatives) {
    assert.ok(alternative.graph, `missing graph on ${alternative.id}`);
    assert.deepEqual(alternative.graph.views.map(({ kind }) => kind), ["system", "query"]);
  }
  assert.ok(!output.omissions.optionalDetail.some((entry) => entry.includes("includeGraphs")));
  assert.ok(output.omissions.optionalDetail.includes("Structural comparisons omitted; set includeComparisons=true to include them."));
});

test("includeComparisons returns differences-only comparisons with invariant counts", () => {
  const output = visualizeRagImplementation({ workload, detailLevel: "full", includeComparisons: true });
  assert.ok(output.guidance.comparisons, "expected comparisons when opted in");
  assert.ok(output.guidance.comparisons.length > 0);
  for (const comparison of output.guidance.comparisons) {
    assert.ok(comparison.changes.every(({ change }) => (change as string) !== "unchanged"));
    assert.ok(Number.isInteger(comparison.invariantCount) && comparison.invariantCount >= 0);
  }
  assert.ok(output.guidance.comparisons.some(({ invariantCount }) => invariantCount > 0));
  assert.ok(!output.omissions.optionalDetail.some((entry) => entry.includes("includeComparisons")));
});

test("slimGuidance elides unchanged records and conserves the record total", () => {
  const fake = {
    alternatives: [
      { id: "alternative:a", graph: { nodes: [], edges: [], groups: [], views: [] } }
    ],
    comparisons: [
      {
        id: "comparison:x",
        changes: [
          { id: "change:1", change: "added" },
          { id: "change:2", change: "unchanged" },
          { id: "change:3", change: "unchanged" },
          { id: "change:4", change: "changed" }
        ]
      }
    ]
  } as unknown as RagVisualGuidance;
  const slimmed = slimGuidance(fake, false, true);
  assert.ok(!("graph" in slimmed.alternatives[0]));
  assert.ok(slimmed.comparisons);
  assert.deepEqual(slimmed.comparisons[0].changes.map(({ id }) => id), ["change:1", "change:4"]);
  assert.equal(slimmed.comparisons[0].invariantCount, 2);
  assert.equal(slimmed.comparisons[0].changes.length + slimmed.comparisons[0].invariantCount, 4);
  const withoutComparisons = slimGuidance(fake, true, false);
  assert.equal(withoutComparisons.comparisons, undefined);
  assert.ok(withoutComparisons.alternatives[0].graph);
});
