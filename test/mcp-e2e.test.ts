import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";
import { createRagHttpServer } from "../src/server.js";
import { VisualizeRagImplementationOutputSchema } from "../src/tools/register-v03.js";

const VersionedOutputSchema = z.object({
  schemaVersion: z.literal("0.2"),
  knowledgeVersion: z.string().min(1),
  applicationVersion: z.literal("0.7.0"),
  result: z.unknown()
}).strict();

test("Streamable HTTP supports initialization, discovery, invocation, and cleanup", async (t) => {
  const server = createRagHttpServer({ mcpToolCallRateLimitPerMinute: 100 });
  const address = await server.listen(0, "127.0.0.1");
  const endpoint = new URL(`http://127.0.0.1:${address.port}/mcp`);
  const transport = new StreamableHTTPClientTransport(endpoint);
  const client = new Client({ name: "phase-10-e2e", version: "1.0.0" });
  t.after(async () => {
    await client.close().catch(() => undefined);
    await server.close();
  });

  const health = await fetch(new URL("/healthz", endpoint));
  assert.deepEqual(await health.json(), { ok: true });
  const version = await fetch(new URL("/version", endpoint));
  assert.deepEqual(await version.json(), {
    appVersion: "0.7.0",
    knowledgeVersion: "2026.12.04-catalog-additions-2",
    knowledgeLastReviewed: "2026-12-04",
    buildHash: "dev"
  });
  const infoResponse = await fetch(new URL("/info", endpoint));
  assert.equal(infoResponse.status, 200);
  assert.equal(infoResponse.headers.get("cache-control"), "public, max-age=300");
  const info = await infoResponse.json() as {
    schemaVersion: string;
    server: { applicationVersion: string };
    implementationResolution: { responsibility: string };
    workloadFields: { corpusScale: string[] };
  };
  assert.equal(info.schemaVersion, "0.1");
  assert.equal(info.server.applicationVersion, "0.7.0");
  assert.equal(info.implementationResolution.responsibility, "calling-llm");
  assert.ok(info.workloadFields.corpusScale.includes("totalPageCount"));

  await client.connect(transport);
  assert.ok(transport.sessionId);
  assert.equal(server.activeSessionCount(), 1);

  const discovery = await client.listTools();
  assert.ok(discovery.tools.some(({ name }) => name === "analyze_rag_specification"));
  assert.ok(discovery.tools.some(({ name }) => name === "design_rag_implementation"));
  const infoTool = discovery.tools.find(({ name }) => name === "rag_mcp_info");
  assert.ok(infoTool);
  assert.equal(infoTool.inputSchema.type, "object");
  assert.deepEqual(infoTool.inputSchema.properties, {});
  assert.ok(infoTool.outputSchema);
  const visualTool = discovery.tools.find(({ name }) => name === "visualize_rag_implementation");
  assert.ok(visualTool);
  assert.ok(visualTool.outputSchema);

  const response = await client.callTool({
    name: "analyze_rag_specification",
    arguments: {
      workload: {
        corpus: { documentCount: { strength: "required", value: 5000 } },
        security: { aclStrategy: { strength: "required", value: "none" } }
      }
    }
  });
  assert.equal(response.isError, undefined);
  VersionedOutputSchema.parse(response.structuredContent);

  const workload = {
    corpus: { documentCount: { strength: "required", value: 5000 } },
    security: { aclStrategy: { strength: "required", value: "none" } }
  };
  const representativeCalls: Record<string, Record<string, unknown>> = {
    rag_mcp_info: {},
    analyze_rag_specification: { workload }, design_rag_implementation: { workload },
    recommend_retrieval_stack: { workload }, recommend_ingestion_pipeline: { workload },
    recommend_chunking_configuration: { formats: ["pdf"] },
    recommend_embedding_configuration: { modalities: ["text"] },
    recommend_vector_store: { vectorCount: 100000, metadataFiltering: "required" },
    build_rag_evaluation_plan: { workload },
    visualize_rag_implementation: { workload, views: ["query"], scenarios: [], alternatives: { max: 1 } },
    compare_rag_patterns: { ids: ["hybrid-rag"] }, get_rag_pattern: { id: "hybrid-rag" },
    document_processing_guide: { formats: ["pdf"] },
    retrieval_improvement_plan: { symptoms: ["low recall"] }, compare_vector_databases: { ids: ["pgvector"] },
    ingestion_pipeline_guide: { formats: ["pdf"] },
    search_rag_knowledge: { query: "hybrid", limit: 3 },
    get_rag_section: { section: "retrievalMethods", ids: ["dense-vector"] },
    list_rag_categories: {}
  };
  assert.deepEqual(
    new Set(discovery.tools.map(({ name }) => name)),
    new Set([...Object.keys(representativeCalls), "validate_component_artifact"])
  );
  for (const tool of discovery.tools) {
    assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} must be annotated read-only`);
    assert.equal(tool.annotations?.destructiveHint, false, `${tool.name} must not be marked destructive`);
    assert.ok(tool.annotations?.title, `${tool.name} needs a display title`);
  }
  for (const [name, arguments_] of Object.entries(representativeCalls)) {
    const result = await client.callTool({ name, arguments: arguments_ });
    assert.notEqual(result.isError, true, `${name} returned an MCP error`);
    if (name === "visualize_rag_implementation") VisualizeRagImplementationOutputSchema.parse(result.structuredContent);
  }

  const contracts = await client.callTool({
    name: "get_rag_section",
    arguments: { section: "behavioralContracts" }
  });
  assert.notEqual(contracts.isError, true, "behavioralContracts section returned an MCP error");
  const contractsPayload = JSON.parse((contracts.content as Array<{ text: string }>)[0].text) as {
    entries: Array<{ id: string; rubric?: unknown[] }>;
  };
  assert.deepEqual(contractsPayload.entries.map(({ id }) => id), ["implementation-resolution", "design-review"]);
  assert.equal(contractsPayload.entries.find(({ id }) => id === "design-review")?.rubric?.length, 7);

  const invalidVisual = await client.callTool({
    name: "visualize_rag_implementation",
    arguments: { workload, views: ["unsupported"] }
  });
  assert.equal(invalidVisual.isError, true);

  const sessionId = transport.sessionId;
  await transport.terminateSession();
  assert.equal(server.activeSessionCount(), 0);

  const closed = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", "mcp-session-id": sessionId! },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
  });
  assert.equal(closed.status, 404);
});

test("Streamable HTTP rejects invalid and missing sessions", async (t) => {
  const server = createRagHttpServer();
  const address = await server.listen(0, "127.0.0.1");
  const endpoint = `http://127.0.0.1:${address.port}/mcp`;
  t.after(() => server.close());

  const missing = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
  });
  assert.equal(missing.status, 400);

  const invalid = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", "mcp-session-id": "not-a-session" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
  });
  assert.equal(invalid.status, 404);

  const missingGet = await fetch(endpoint);
  assert.equal(missingGet.status, 400);
  const missingDelete = await fetch(endpoint, { method: "DELETE" });
  assert.equal(missingDelete.status, 400);
});

test("server shutdown closes active MCP transports", async () => {
  const server = createRagHttpServer();
  const address = await server.listen(0, "127.0.0.1");
  const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`));
  const client = new Client({ name: "phase-10-shutdown", version: "1.0.0" });
  await client.connect(transport);
  assert.equal(server.activeSessionCount(), 1);

  await server.close();
  assert.equal(server.activeSessionCount(), 0);
  await client.close().catch(() => undefined);
});

test("server shutdown settles a visual-tool call and cleans its session", async () => {
  const server = createRagHttpServer();
  const address = await server.listen(0, "127.0.0.1");
  const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`));
  const client = new Client({ name: "phase-10-visual-shutdown", version: "1.0.0" });
  await client.connect(transport);

  const call = client.callTool({
    name: "visualize_rag_implementation",
    arguments: {
      workload: {
        corpus: { documentCount: { strength: "required", value: 5000 } },
        security: { aclStrategy: { strength: "required", value: "none" } }
      },
      detailLevel: "full"
    }
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  await server.close();
  const settled = await Promise.allSettled([call]);

  assert.equal(server.activeSessionCount(), 0);
  if (settled[0].status === "fulfilled") {
    VisualizeRagImplementationOutputSchema.parse(settled[0].value.structuredContent);
  } else {
    assert.ok(settled[0].reason instanceof Error);
  }
  await client.close().catch(() => undefined);
});

test("analytics counts tool calls, persists no request data, and is rate limited", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "rag-mcp-e2e-analytics-"));
  const analyticsPath = join(directory, "usage.json");
  const server = createRagHttpServer({
    analyticsPath,
    analyticsRateLimitPerMinute: 2,
    now: () => new Date("2026-07-12T12:00:00.000Z")
  });
  const address = await server.listen(0, "127.0.0.1");
  const base = new URL(`http://127.0.0.1:${address.port}`);
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", base));
  const client = new Client({ name: "analytics-e2e", version: "1.0.0" });
  t.after(async () => {
    await client.close().catch(() => undefined);
    await server.close();
    await rm(directory, { recursive: true, force: true });
  });

  await client.connect(transport);
  await client.listTools();
  await client.callTool({ name: "search_rag_knowledge", arguments: { query: "private workload phrase" } });

  const first = await fetch(new URL("/analytics", base));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.equal(first.headers.get("x-ratelimit-remaining"), "1");
  assert.deepEqual(await first.json(), {
    schemaVersion: "0.1",
    metric: "mcp_tool_calls",
    timezone: "UTC",
    daily: { date: "2026-07-12", count: 1 },
    weekly: { startDate: "2026-07-06", endDate: "2026-07-12", count: 1 },
    total: 1,
    lastUpdatedAt: "2026-07-12T12:00:00.000Z"
  });
  const second = await fetch(new URL("/analytics", base));
  assert.equal(second.status, 200);
  const limited = await fetch(new URL("/analytics", base));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.deepEqual(await limited.json(), { error: "rate_limit_exceeded", retryAfterSeconds: 60 });
});

test("MCP rate limiting counts tool invocations but not initialization or discovery", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "rag-mcp-e2e-rate-limit-"));
  const server = createRagHttpServer({
    analyticsPath: join(directory, "usage.json"),
    mcpToolCallRateLimitPerMinute: 2,
    now: () => new Date("2026-07-12T12:00:00.000Z")
  });
  const address = await server.listen(0, "127.0.0.1");
  const base = new URL(`http://127.0.0.1:${address.port}`);
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", base));
  const client = new Client({ name: "rate-limit-e2e", version: "1.0.0" });
  t.after(async () => {
    await client.close().catch(() => undefined);
    await server.close();
    await rm(directory, { recursive: true, force: true });
  });

  await client.connect(transport);
  await client.listTools();
  await client.listTools();
  for (let index = 0; index < 2; index += 1) {
    const result = await client.callTool({ name: "list_rag_categories", arguments: {} });
    assert.notEqual(result.isError, true);
  }
  await assert.rejects(
    client.callTool({ name: "list_rag_categories", arguments: {} }),
    /429|rate limit/i
  );

  const analytics = await fetch(new URL("/analytics", base));
  assert.equal(analytics.status, 200);
  const body = await analytics.json() as { total: number };
  assert.equal(body.total, 2);
});
