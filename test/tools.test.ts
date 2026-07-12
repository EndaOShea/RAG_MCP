import assert from "node:assert/strict";
import test from "node:test";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { registerTools } from "../src/tools/register.js";

type CapturedTool = {
  description: string;
  schema: Record<string, unknown>;
  handler: (input: Record<string, unknown>) => Promise<CallToolResult>;
};

function captureTools(): Map<string, CapturedTool> {
  const tools = new Map<string, CapturedTool>();
  const fakeServer = {
    registerTool(
      name: string,
      config: { description?: string; inputSchema?: Record<string, unknown>; outputSchema?: Record<string, unknown> },
      handler: (input: Record<string, unknown>) => Promise<CallToolResult>
    ) {
      tools.set(name, { description: config.description ?? "", schema: config.inputSchema ?? {}, handler });
    },
    tool(
      name: string,
      description: string,
      schema: Record<string, unknown>,
      handler: (input: Record<string, unknown>) => Promise<CallToolResult>
    ) {
      tools.set(name, { description, schema, handler });
    }
  };

  registerTools(fakeServer as never);
  return tools;
}

function structuredResult(result: CallToolResult): Record<string, unknown> {
  assert.ok(result.structuredContent);
  return result.structuredContent;
}

const completeWorkload = {
  corpus: { documentCount: { strength: "required", value: 5000 } },
  security: { aclStrategy: { strength: "required", value: "none" } }
};

test("registers the focused v0.2 tool surface", () => {
  const tools = captureTools();
  for (const name of [
    "analyze_rag_specification", "design_rag_implementation", "recommend_retrieval_stack",
    "recommend_ingestion_pipeline", "recommend_chunking_configuration", "recommend_embedding_configuration",
    "recommend_vector_store", "build_rag_evaluation_plan"
  ]) assert.ok(tools.has(name), `missing ${name}`);
});

test("v0.2 tools return compact text and versioned structured content", async () => {
  const tool = captureTools().get("analyze_rag_specification");
  assert.ok(tool);
  const response = await tool.handler({ workload: completeWorkload });
  assert.equal(response.content[0]?.type, "text");
  assert.doesNotMatch(response.content[0]?.type === "text" ? response.content[0].text : "", /^\s*\{/);
  const envelope = structuredResult(response);
  assert.equal(envelope.schemaVersion, "0.2");
  assert.equal(envelope.knowledgeVersion, "2026.07.11-corpus-7");
  assert.equal(envelope.applicationVersion, "0.3.0");
  assert.ok(envelope.result);
});

test("v0.2 design, retrieval, ingestion, and evaluation tools compose over the same workload", async () => {
  const tools = captureTools();
  for (const [name, input] of [
    ["design_rag_implementation", { workload: completeWorkload }],
    ["recommend_retrieval_stack", { workload: completeWorkload }],
    ["recommend_ingestion_pipeline", { workload: completeWorkload }],
    ["build_rag_evaluation_plan", { workload: completeWorkload }]
  ] as const) {
    const tool = tools.get(name);
    assert.ok(tool);
    const envelope = structuredResult(await tool.handler(input));
    assert.ok(envelope.result, `${name} omitted its structured result`);
  }
});

test("legacy tool names remain callable during the v0.2 migration window", async () => {
  const tools = captureTools();
  for (const name of ["recommend_rag_architecture", "recommend_chunking", "recommend_embedding_model_type", "recommend_vector_database", "rag_evaluation_plan", "ingestion_pipeline_guide"]) {
    assert.ok(tools.has(name), `legacy tool removed: ${name}`);
  }
  assert.ok(parseResult(await tools.get("rag_evaluation_plan")!.handler({ concerns: ["latency"] })));
});

function parseResult(result: CallToolResult): unknown {
  const first = result.content[0];
  assert.equal(first.type, "text");
  return JSON.parse(first.text);
}

test("registers richer advisory MCP tools", () => {
  const tools = captureTools();

  assert.ok(tools.has("compare_vector_databases"));
  assert.ok(tools.has("recommend_embedding_model_type"));
  assert.ok(tools.has("recommend_vector_database"));
  assert.ok(tools.has("rag_evaluation_plan"));
  assert.ok(tools.has("ingestion_pipeline_guide"));
});

test("recommend_vector_database tool returns ranked database entries", async () => {
  const tools = captureTools();
  const tool = tools.get("recommend_vector_database");
  assert.ok(tool);

  const result = parseResult(
    await tool.handler({
      documentCount: 50000,
      needsMetadataFiltering: true,
      needsHybridSearch: true,
      deploymentPreference: "server"
    })
  ) as {
    recommendations: Array<{
      id: string;
      deployment: string[];
      metadataFiltering: string;
      hybridSearch: string;
    }>;
  };

  assert.ok(result.recommendations.length > 0);
  assert.ok(result.recommendations.every((item) => item.deployment.includes("server")));
  assert.ok(result.recommendations.every((item) => item.metadataFiltering === "yes"));
  assert.ok(result.recommendations.every((item) => item.hybridSearch === "yes"));
  assert.ok(result.recommendations.some((item) => item.id === "redis"));
});

test("compare_vector_databases tool returns selected capabilities", async () => {
  const tools = captureTools();
  const tool = tools.get("compare_vector_databases");
  assert.ok(tool);

  const result = parseResult(await tool.handler({ ids: ["qdrant", "pgvector"] })) as {
    databases: Array<{ id: string; metadataFiltering: string }>;
  };

  assert.deepEqual(
    result.databases.map((item) => item.id),
    ["pgvector", "qdrant"]
  );
  assert.ok(result.databases.every((item) => item.metadataFiltering === "yes"));
});

test("compare_rag_patterns tool returns cost profile and pros/cons", async () => {
  const tools = captureTools();
  const tool = tools.get("compare_rag_patterns");
  assert.ok(tool);

  const result = parseResult(await tool.handler({ ids: ["naive-rag"] })) as {
    patterns: Array<{ id: string; costProfile?: { infra: string }; strengths?: string[]; weaknesses?: string[] }>;
  };

  assert.equal(result.patterns[0].id, "naive-rag");
  assert.equal(result.patterns[0].costProfile?.infra, "low");
  assert.ok(result.patterns[0].strengths?.length);
  assert.ok(result.patterns[0].weaknesses?.length);
});

test("recommend_rag_architecture honors new spec inputs end to end", async () => {
  const tools = captureTools();
  const tool = tools.get("recommend_rag_architecture");
  assert.ok(tool);

  for (const key of ["latencyBudgetMs", "costSensitivity", "queryVolume", "multilingual", "modalities", "updateFrequency"]) {
    assert.ok(key in tool.schema, `missing schema key ${key}`);
  }
  assert.match(tool.description, /contentTraits vocabulary/i);
  assert.match(tool.description, /advisory decision-support/i);

  const result = parseResult(
    await tool.handler({
      documentCount: 5000,
      latencyBudgetMs: 300,
      costSensitivity: "high",
      multilingual: true,
      modalities: ["text"],
      queryVolume: 10000,
      updateFrequency: "periodic"
    })
  ) as { primary?: { latency: string } };

  assert.ok(result.primary);
  assert.notEqual(result.primary.latency, "high");
});

test("recommend_rag_architecture advertises every decision-rule content trait", () => {
  const tools = captureTools();
  const tool = tools.get("recommend_rag_architecture");
  assert.ok(tool);

  for (const trait of ["scanned", "code", "synthesis", "routing", "abstention", "federated", "dynamic", "self_checking"]) {
    assert.match(tool.description, new RegExp(`\\b${trait}\\b`), `missing ${trait}`);
  }
});

test("recommend_embedding_model_type tool returns modality-aware recommendations", async () => {
  const tools = captureTools();
  const tool = tools.get("recommend_embedding_model_type");
  assert.ok(tool);

  const result = parseResult(
    await tool.handler({
      modalities: ["code"],
      localOnly: true,
      constraints: ["low_cost"]
    })
  ) as { recommendations: Array<{ id: string }> };

  assert.equal(result.recommendations[0]?.id, "code-embedding");
});

test("rag_evaluation_plan tool returns operational metrics", async () => {
  const tools = captureTools();
  const tool = tools.get("rag_evaluation_plan");
  assert.ok(tool);

  const result = parseResult(
    await tool.handler({
      concerns: ["latency", "cost", "freshness", "permissions"]
    })
  ) as { metrics: Array<{ id: string }> };

  const ids = result.metrics.map((item) => item.id);
  assert.ok(ids.includes("latency-p95"));
  assert.ok(ids.includes("cost-per-answer"));
  assert.ok(ids.includes("source-freshness"));
  assert.ok(ids.includes("permission-leakage-rate"));
});

test("ingestion_pipeline_guide tool returns processor and retrieval guidance", async () => {
  const tools = captureTools();
  const tool = tools.get("ingestion_pipeline_guide");
  assert.ok(tool);

  const result = parseResult(
    await tool.handler({
      formats: ["docx", "logs"],
      contentTraits: ["permissions", "freshness"]
    })
  ) as {
    processors: Array<{ format: string }>;
    retrieval: Array<{ id: string }>;
    evaluation: Array<{ id: string }>;
  };

  assert.ok(result.processors.some((item) => item.format === "docx"));
  assert.ok(result.processors.some((item) => item.format === "logs"));
  assert.ok(result.retrieval.some((item) => item.id === "metadata-filtered-retrieval"));
  assert.ok(result.evaluation.some((item) => item.id === "source-freshness"));
});
