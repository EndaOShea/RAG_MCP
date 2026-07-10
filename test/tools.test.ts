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
