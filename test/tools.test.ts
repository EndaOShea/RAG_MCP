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
    "rag_mcp_info",
    "analyze_rag_specification", "design_rag_implementation", "recommend_retrieval_stack",
    "recommend_ingestion_pipeline", "recommend_chunking_configuration", "recommend_embedding_configuration",
    "recommend_vector_store", "build_rag_evaluation_plan"
  ]) assert.ok(tools.has(name), `missing ${name}`);
});

test("info tool teaches callers the tool workflow and typed question format", async () => {
  const tool = captureTools().get("rag_mcp_info");
  assert.ok(tool);
  assert.match(tool.description, /Call this first/);
  const response = await tool.handler({});
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  assert.match(text, /# RAG Decision MCP usage guide/);
  assert.match(text, /\{ strength: required\|preferred\|context, value: \.\.\. \}/);
  assert.match(text, /analyze_rag_specification/);
  assert.match(text, /design_rag_implementation/);

  const info = structuredResult(response) as {
    schemaVersion: string;
    recommendedWorkflow: Array<{ tool: string }>;
    workloadFields: { corpusScale: string[] };
    examples: Array<{ arguments: unknown }>;
    commonMistakes: string[];
    operationalLimits: { mcpToolCalls: string; analyticsReads: string };
  };
  assert.equal(info.schemaVersion, "0.1");
  assert.equal(info.recommendedWorkflow[0]?.tool, "rag_mcp_info");
  assert.ok(info.workloadFields.corpusScale.includes("totalPageCount"));
  assert.ok(info.workloadFields.corpusScale.includes("p95PagesPerDocument"));
  assert.ok(info.examples.length >= 2);
  assert.ok(info.examples.every(({ arguments: value }) => value));
  assert.ok(info.commonMistakes.some((mistake) => mistake.includes("strength")));
  assert.match(info.operationalLimits.mcpToolCalls, /^30 tools\/call/);
  assert.match(info.operationalLimits.analyticsReads, /^5 GET \/analytics/);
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
  assert.equal(envelope.applicationVersion, "0.3.4");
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

test("design tool text explains the answer, alternatives, and why the winner ranked first", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const response = await tool.handler({
    workload: {
      corpus: {
        documentCount: { strength: "required", value: 25000 },
        formats: { strength: "required", value: ["pdf"] },
        contentTraits: { strength: "required", value: ["permissions", "freshness"] }
      },
      ingestion: {
        updatesPerHour: { strength: "required", value: 50 },
        freshnessSlaMs: { strength: "required", value: 300000 }
      },
      security: {
        aclStrategy: { strength: "required", value: "metadata-filter" },
        auditRequired: { strength: "required", value: true }
      }
    }
  });
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  assert.match(text, /## Recommended implementation/);
  assert.match(text, /Hybrid Retrieval Foundation/);
  assert.match(text, /## Why this is the optimal eligible design/);
  assert.match(text, /Quality fit: 100\/100/);
  assert.match(text, /Authorization and Tenant Control/);
  assert.match(text, /Freshness and Deletion Control/);
  assert.match(text, /## Request-time implementation path/);
  assert.match(text, /## Document processing and chunking/);
  assert.match(text, /### Requirement-to-decision trace/);
  assert.match(text, /\*\*Why:\*\*/);
  assert.match(text, /Why parent-child won/);
  assert.match(text, /How 350\/1,400\/42 is derived/);
  assert.match(text, /Why the alternatives ranked lower/);
  assert.match(text, /## Paragraph, table, image, and page representation/);
  assert.match(text, /## Embedding-family selection/);
  assert.match(text, /Cross-Encoder Reranking/);
  assert.match(text, /Late Interaction Retrieval/);
  assert.match(text, /Listwise LLM Reranking/);
  assert.match(text, /## Vector-store selection/);
  assert.match(text, /Provisional (?:co-)?leader/);
  assert.match(text, /not yet production proof|deterministic tie-breaking/);
  assert.match(text, /final product choice is not justified yet/);
  assert.match(text, /## Storage and record model/);
  assert.match(text, /## Scale fit and growth path/);
  assert.match(text, /## Evaluation and release gates/);
  assert.match(text, /Viable alternatives and why they ranked lower/);
  assert.match(text, /points behind the recommendation/);
  assert.match(text, /Incompatible alternatives/);
  assert.match(text, /architectural guidance, not proof/i);
  assert.ok(text.length > 10_000);
  assert.ok(text.length < 40_000);
  assert.ok(response.structuredContent);
});

test("detailed design remains complete from one document through one million documents", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  for (const [documentCount, expectedScale] of [
    [1, "Single-Document RAG"],
    [1_000_000, "Mid-Market RAG"]
  ] as const) {
    const response = await tool.handler({
      workload: {
        corpus: {
          documentCount: { strength: "required", value: documentCount },
          formats: { strength: "required", value: ["pdf"] }
        },
        security: { aclStrategy: { strength: "required", value: "none" } }
      }
    });
    const text = response.content[0]?.type === "text" ? response.content[0].text : "";
    assert.match(text, new RegExp(`Classified as \\*\\*${expectedScale}\\*\\*`));
    assert.match(text, new RegExp(`${documentCount.toLocaleString("en-US")} vectors based on a conservative floor`));
    assert.match(text, /Chunk size remains driven by semantic boundaries/);
    assert.match(text, /## Vector-store selection/);
    assert.match(text, /## Scale fit and growth path/);
    assert.match(text, /## Evaluation and release gates/);
  }
});

test("page count equalizes capacity sizing while preserving document topology guidance", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const cases = [
    { documentCount: 1, totalPageCount: 1000, minimumPagesPerDocument: 1000, averagePagesPerDocument: 1000, p95PagesPerDocument: 1000, maximumPagesPerDocument: 1000 },
    { documentCount: 1000, totalPageCount: 1000, minimumPagesPerDocument: 1, averagePagesPerDocument: 1, p95PagesPerDocument: 1, maximumPagesPerDocument: 1 }
  ];
  const texts: string[] = [];
  for (const corpus of cases) {
    const response = await tool.handler({
      workload: {
        corpus: {
          documentCount: { strength: "required", value: corpus.documentCount },
          totalPageCount: { strength: "required", value: corpus.totalPageCount },
          minimumPagesPerDocument: { strength: "required", value: corpus.minimumPagesPerDocument },
          averagePagesPerDocument: { strength: "required", value: corpus.averagePagesPerDocument },
          p95PagesPerDocument: { strength: "required", value: corpus.p95PagesPerDocument },
          maximumPagesPerDocument: { strength: "required", value: corpus.maximumPagesPerDocument },
          formats: { strength: "required", value: ["pdf"] }
        },
        security: { aclStrategy: { strength: "required", value: "none" } }
      }
    });
    texts.push(response.content[0]?.type === "text" ? response.content[0].text : "");
  }
  for (const text of texts) {
    assert.match(text, /1,000 vectors based on a conservative floor/);
    assert.match(text, /Classified as \*\*Tiny Local RAG\*\*/);
    assert.match(text, /Page volume drives storage and index capacity/);
  }
  assert.match(texts[0], /minimum 1000, average 1000, p95 1000, and maximum 1000/);
  assert.match(texts[1], /minimum 1, average 1, p95 1, and maximum 1/);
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
