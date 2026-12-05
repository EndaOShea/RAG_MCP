import assert from "node:assert/strict";
import test from "node:test";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { registerTools } from "../src/tools/register.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import { designImplementationBlueprint } from "../src/core/blueprint/index.js";
import { buildSystemSelections } from "../src/core/selections.js";
import { summarizeImplementationDesign } from "../src/tools/summarize-design.js";
import { CapabilitySelectionSchema, type ComponentCapabilityRequirement } from "../schemas/capabilities.js";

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
  return result.structuredContent as Record<string, unknown>;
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
    "recommend_vector_store", "build_rag_evaluation_plan", "validate_component_artifact"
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
  assert.match(text, /## Resolve recommendations into concrete implementations/);
  assert.match(text, /must resolve one rather than silently retaining an existing component/);

  const info = structuredResult(response) as {
    schemaVersion: string;
    recommendedWorkflow: Array<{ tool: string }>;
    implementationResolution: {
      responsibility: string;
      requiredActions: string[];
      prohibitedShortcuts: string[];
      appliesTo: string[];
    };
    workloadFields: { corpusScale: string[] };
    examples: Array<{ arguments: unknown }>;
    commonMistakes: string[];
    operationalLimits: { mcpToolCalls: string; analyticsReads: string };
  };
  assert.equal(info.schemaVersion, "0.1");
  assert.equal(info.recommendedWorkflow[0]?.tool, "rag_mcp_info");
  assert.ok(info.recommendedWorkflow.some(({ tool: name }) => name === "calling LLM"));
  assert.equal(info.implementationResolution.responsibility, "calling-llm");
  assert.ok(info.implementationResolution.requiredActions.some((action) => action.includes("authoritative primary sources")));
  assert.ok(info.implementationResolution.prohibitedShortcuts.some((shortcut) => shortcut.includes("current implementation")));
  assert.ok(info.implementationResolution.appliesTo.includes("embedding models"));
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
  assert.equal(envelope.knowledgeVersion, "2026.12.04-catalog-additions-3");
  assert.equal(envelope.applicationVersion, "0.7.0");
  const result = envelope.result as { implementationResolution?: { responsibility: string } };
  assert.equal(result.implementationResolution?.responsibility, "calling-llm");
});

test("every v0.2 tool result carries the implementation-resolution contract", async () => {
  const tools = captureTools();
  const calls: Array<[string, Record<string, unknown>]> = [
    ["analyze_rag_specification", { workload: completeWorkload }],
    ["design_rag_implementation", { workload: completeWorkload }],
    ["recommend_retrieval_stack", { workload: completeWorkload }],
    ["recommend_ingestion_pipeline", { workload: completeWorkload }],
    ["recommend_chunking_configuration", { formats: ["pdf"] }],
    ["recommend_embedding_configuration", { modalities: ["text"], languages: ["en", "de"] }],
    ["recommend_vector_store", { vectorCount: 1000 }],
    ["build_rag_evaluation_plan", { workload: completeWorkload }]
  ];

  for (const [name, input] of calls) {
    const tool = tools.get(name);
    assert.ok(tool);
    assert.match(tool.description, /calling LLM must research current candidates/);
    const envelope = structuredResult(await tool.handler(input)) as {
      result: {
        implementationResolution?: { responsibility: string; fetch: string };
        designReview?: { rubric: unknown[] };
      };
    };
    assert.equal(envelope.result.implementationResolution?.responsibility, "calling-llm", name);
    assert.match(envelope.result.implementationResolution?.fetch ?? "", /behavioralContracts/, name);
    assert.ok(!("requiredActions" in (envelope.result.implementationResolution ?? {})), name);
    if (name === "design_rag_implementation") {
      assert.equal(envelope.result.designReview?.rubric.length, 7, name);
    } else {
      assert.ok(!("designReview" in envelope.result), name);
    }
  }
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

test("design serializes capability schema 1.0 and the validation tool accepts an evidenced artifact", async () => {
  const tools = captureTools();
  const design = tools.get("design_rag_implementation");
  const validate = tools.get("validate_component_artifact");
  assert.ok(design && validate);
  const designEnvelope = structuredResult(await design.handler({ detailLevel: "full",
    workload: {
      task: { description: { strength: "required", value: "Answer questions from our manuals." } },
      corpus: {
        documentCount: { strength: "context", value: 5000 },
        languages: { strength: "required", value: ["en"] }
      },
      security: { aclStrategy: { strength: "required", value: "none" } }
    }
  })) as { result: { capabilitySelection: unknown } };
  const capabilitySelection = CapabilitySelectionSchema.parse(designEnvelope.result.capabilitySelection);
  const reranker = capabilitySelection.requirements.find(({ component }) => component === "reranker") as ComponentCapabilityRequirement;
  assert.ok(reranker);
  const response = await validate.handler({
    requirement: reranker,
    candidate: {
      component: "reranker",
      artifact: "example/question-passage-reranker",
      family: "question-passage-relevance",
      version: "1.0.0",
      revision: "0123456789abcdef",
      capabilities: reranker.requiredCapabilities,
      languages: ["en"],
      modalities: ["text"],
      deployment: ["server"],
      devices: [],
      supportedIntents: ["fact-lookup"],
      evidence: reranker.requiredCapabilities.map((capability) => ({
        source: `primary:${capability}`,
        primary: true,
        supports: [capability]
      })),
      externalOnly: false
    }
  });
  const envelope = structuredResult(response) as { result: { compatible: boolean; resolution: string } };
  assert.equal(envelope.result.compatible, true);
  assert.equal(envelope.result.resolution, "compatible");
});

test("analysis and design tools return feasibility warnings without blocking the design", async () => {
  const tools = captureTools();
  const workload = {
    corpus: { documentCount: { strength: "required", value: 5000 }, formats: { strength: "required", value: ["pdf"] } },
    security: { aclStrategy: { strength: "required", value: "none" } },
    latency: { p95Ms: { strength: "required", value: 50 } },
    quality: { abstentionAccuracy: { strength: "required", value: 0.99 } }
  };
  const analysis = await tools.get("analyze_rag_specification")!.handler({ workload });
  const analysisText = analysis.content[0]?.type === "text" ? analysis.content[0].text : "";
  assert.match(analysisText, /2 feasibility warning\(s\)/);
  for (const detailLevel of ["compact", "full"]) {
    const design = await tools.get("design_rag_implementation")!.handler({ workload, detailLevel, include: ["selections"] });
    assert.notEqual(design.isError, true);
    const result = (structuredResult(design) as { result: { feasibilityWarnings?: Array<{ code: string }> } }).result;
    assert.deepEqual(result.feasibilityWarnings?.map(({ code }) => code), ["LATENCY_LEAVES_NO_GENERATION_TIME", "QUALITY_TARGET_NEEDS_LARGE_EVALUATION_SET"], detailLevel);
    const text = design.content[0]?.type === "text" ? design.content[0].text : "";
    assert.match(text, /## Feasibility warnings/, detailLevel);
    assert.match(text, /\*\*High risk:\*\* A p95 budget of 50 ms/, detailLevel);
  }
  const plain = await tools.get("design_rag_implementation")!.handler({ workload: { ...workload, latency: undefined, quality: undefined } });
  assert.equal("feasibilityWarnings" in (structuredResult(plain) as { result: object }).result, false);
});

test("design tool text explains the answer, alternatives, and why the winner ranked first", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const response = await tool.handler({ detailLevel: "full",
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
  assert.match(text, /## Resolve recommendations into concrete implementations/);
  assert.match(text, /Do not keep the current implementation solely because/);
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
  // Capability schema 1.0 deliberately renders every component requirement in the
  // human-readable explanation as well as structuredContent.
  assert.ok(text.length < 60_000);
  assert.ok(response.structuredContent);
});

test("detailed design remains complete from one document through one million documents", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  for (const [documentCount, expectedScale] of [
    [1, "Single-Document RAG"],
    [1_000_000, "Mid-Market RAG"]
  ] as const) {
    const response = await tool.handler({ detailLevel: "full",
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
    const response = await tool.handler({ detailLevel: "full",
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

test("superseded v0.1 recommenders are no longer registered", () => {
  const tools = captureTools();
  for (const name of ["recommend_rag_architecture", "recommend_chunking", "recommend_embedding_model_type", "recommend_vector_database", "rag_evaluation_plan"]) {
    assert.ok(!tools.has(name), `superseded tool still registered: ${name}`);
  }
});

function parseResult(result: CallToolResult): unknown {
  const first = result.content[0];
  assert.equal(first.type, "text");
  return JSON.parse(first.text);
}

test("registers richer advisory MCP tools", () => {
  const tools = captureTools();

  assert.ok(tools.has("compare_vector_databases"));
  assert.ok(tools.has("ingestion_pipeline_guide"));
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

test("legacy format guides normalize reviewed file-type aliases", async () => {
  const tools = captureTools();
  const processingTool = tools.get("document_processing_guide");
  const pipelineTool = tools.get("ingestion_pipeline_guide");
  assert.ok(processingTool);
  assert.ok(pipelineTool);

  const processing = parseResult(await processingTool.handler({ formats: ["pdf", "xlsx", ".md"] })) as {
    processors: Array<{ format: string }>;
  };
  assert.deepEqual(processing.processors.map(({ format }) => format), ["pdf", "html_markdown", "spreadsheet"]);

  const pipeline = parseResult(await pipelineTool.handler({ formats: ["xlsx"] })) as {
    processors: Array<{ format: string }>;
  };
  assert.deepEqual(pipeline.processors.map(({ format }) => format), ["spreadsheet"]);
});

test("format guides list formats that match no processor", async () => {
  const tools = captureTools();
  const processing = parseResult(await tools.get("document_processing_guide")!.handler({ formats: ["eml", "dwg", "pdff"] })) as {
    processors: Array<{ format: string }>;
    unmatchedFormats?: Array<{ format: string; suggestion?: string }>;
  };
  assert.deepEqual(processing.processors.map(({ format }) => format), ["email_ticket"]);
  assert.deepEqual(processing.unmatchedFormats?.map(({ format }) => format), ["dwg", "pdff"]);
  assert.equal(processing.unmatchedFormats?.find(({ format }) => format === "pdff")?.suggestion, "pdf");

  const pipeline = parseResult(await tools.get("ingestion_pipeline_guide")!.handler({ formats: ["xlsx", "dwg"] })) as {
    unmatchedFormats?: Array<{ format: string }>;
  };
  assert.deepEqual(pipeline.unmatchedFormats?.map(({ format }) => format), ["dwg"]);
  const clean = parseResult(await tools.get("document_processing_guide")!.handler({ formats: ["pdf"] })) as Record<string, unknown>;
  assert.equal("unmatchedFormats" in clean, false);
});

test("the embedding tool applies its privacy and input-length fields", async () => {
  const tool = captureTools().get("recommend_embedding_configuration");
  assert.ok(tool);
  const result = (structuredResult(await tool.handler({ privacyRequired: true, maximumInputTokens: 16000 })) as {
    result: { recommendations: Array<{ id: string; dimensions: { contextFit: number } }>; excluded: Array<{ id: string }> };
  }).result;
  assert.ok(result.excluded.some(({ id }) => id === "hosted-general-text"), "privacyRequired must exclude hosted-only options");
  assert.ok(result.recommendations.some(({ dimensions }) => dimensions.contextFit !== 75), "maximumInputTokens must reach context scoring");
});

test("the vector-store tool accepts multi-vector and preferred-deployment inputs", async () => {
  const tool = captureTools().get("recommend_vector_store");
  assert.ok(tool);
  const shape = (tool.schema as unknown as { shape: Record<string, unknown> }).shape;
  assert.ok("multiVector" in shape && "deploymentPreferred" in shape);
  const multi = (structuredResult(await tool.handler({ vectorCount: 1000000, multiVector: "required" })) as {
    result: { excluded: Array<{ id: string; exclusionReasons: string[] }> };
  }).result;
  assert.ok(multi.excluded.some(({ exclusionReasons }) => exclusionReasons.some((reason) => reason.includes("multi-vector"))));
  const preferred = (structuredResult(await tool.handler({ vectorCount: 1000000, deploymentPreferred: ["managed"] })) as {
    result: { recommendations: Array<{ deployment: string[] }> };
  }).result;
  assert.ok(preferred.recommendations[0]?.deployment.includes("managed"));
});

test("retrieval improvement tool accepts natural-language symptom descriptions", async () => {
  const tool = captureTools().get("retrieval_improvement_plan");
  assert.ok(tool);
  const result = parseResult(await tool.handler({
    symptoms: [
      "answers hallucinate despite relevant sources",
      "table cells and units are missed",
      "stale documents are cited after updates",
      "results occasionally cross tenant boundaries"
    ]
  })) as { guides: Array<{ id: string }> };

  assert.deepEqual(result.guides.map(({ id }) => id), [
    "hallucinations",
    "tables-not-retrieved",
    "stale-answers",
    "permission-leakage"
  ]);
});

test("design tool returns complete system selections with recorded derivations", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const envelope = structuredResult(await tool.handler({ detailLevel: "full", workload: completeWorkload })) as {
    result: {
      selections: {
        chunking?: { primary: { childSizeTokens: number; overlapTokens: number } };
        embedding?: { recommendations: Array<{ eligible: boolean }> };
        vectorStore?: { recommendations: unknown[] };
        evaluation?: unknown;
        derivedInputs: Array<{ selector: string; field: string; derivedFrom: string; rationale: string }>;
        omissions: string[];
      };
    };
  };
  const selections = envelope.result.selections;
  assert.ok(selections, "missing result.selections");
  assert.ok(selections.chunking && selections.chunking.primary.childSizeTokens > 0);
  assert.ok(selections.embedding?.recommendations.some(({ eligible }) => eligible));
  assert.ok(selections.vectorStore && selections.vectorStore.recommendations.length > 0);
  assert.ok(selections.evaluation);
  assert.deepEqual(selections.omissions, []);
  assert.ok(selections.derivedInputs.every(({ rationale }) => rationale.length > 0));
});

test("design tool summary presents one configuration: selections and detail sections agree", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const response = await tool.handler({ detailLevel: "full",
    workload: {
      corpus: {
        documentCount: { strength: "required", value: 120000 },
        averagePagesPerDocument: { strength: "context", value: 12 },
        formats: { strength: "required", value: ["pdf", "html"] },
        modalities: { strength: "context", value: ["text", "table"] },
        languages: { strength: "required", value: ["en", "de"] },
        queryTypes: { strength: "context", value: ["fact-lookup", "cross-document-synthesis"] }
      },
      ingestion: { updatesPerHour: { strength: "context", value: 200 } },
      security: {
        aclStrategy: { strength: "required", value: "document-filter" },
        piiClassification: { strength: "required", value: "confirmed" }
      },
      traffic: { averageQps: { strength: "context", value: 20 }, peakQps: { strength: "context", value: 60 } },
      operational: {
        costSensitivity: { strength: "context", value: "high" },
        businessCritical: { strength: "context", value: true }
      }
    }
  });
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";

  const selectedChunking = text.match(/- Chunking: (.+?) at (\d+) tokens \(overlap (\d+)\)/);
  assert.ok(selectedChunking, "Selected configuration must name the chunking choice");
  const [, chunkingName, childTokens, overlapTokens] = selectedChunking;
  assert.match(
    text,
    new RegExp(`Primary chunking: \\*\\*${chunkingName}\\*\\* at \\*\\*${childTokens} child tokens\\*\\*`),
    "document-processing section must present the same chunking strategy and size as Selected configuration"
  );
  assert.match(text, new RegExp(`${overlapTokens} overlap tokens`));

  const selectedEmbedding = text.match(/- Embedding family: (.+?)\./);
  assert.ok(selectedEmbedding, "Selected configuration must name the embedding family");
  assert.match(
    text,
    new RegExp(`- \\*\\*Primary\\*\\*: \\*\\*${selectedEmbedding[1]}\\*\\*`),
    "embedding section must rank the same family first as Selected configuration"
  );

  const shortlist = text.match(/- Vector store shortlist: (.+?)\. Capability filtering/);
  assert.ok(shortlist, "Selected configuration must name the vector-store shortlist");
  const firstStore = shortlist[1].split(", ")[0];
  assert.match(
    text,
    new RegExp(`- \\*\\*Provisional (?:co-)?leader\\*\\*: \\*\\*${firstStore}\\*\\*`),
    "vector-store section must list the same first candidate as Selected configuration"
  );

  const capacity = text.match(/Capacity input: ([\d,]+) vectors/);
  assert.ok(capacity, "capacity input must be stated");
  assert.equal(capacity[1], (120000 * 12).toLocaleString("en-US"), "displayed capacity must match the selections-derived vector count");
  const structured = structuredResult(response) as {
    result: { selections: { derivedInputs: Array<{ selector: string; field: string; value: unknown }> } };
  };
  const recordedCount = structured.result.selections.derivedInputs
    .find(({ selector, field }) => selector === "vectorStore" && field === "vectorCount");
  assert.equal(recordedCount?.value, 120000 * 12, "recorded derivation must match the displayed capacity");
});

test("design tool text names the selected chunking size and vector stores", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const response = await tool.handler({ workload: completeWorkload });
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  assert.match(text, /## Selected configuration/);
  assert.match(text, /\d+ tokens? \(overlap \d+\)/);
  assert.match(text, /Embedding family:/);
  assert.match(text, /Vector store shortlist:/);
  assert.match(text, /derived input\(s\) recorded in structuredContent/i);
});

test("displayed capacity matches the recorded vectorStore.vectorCount even when the chunking selector fails", () => {
  const workload = {
    corpus: {
      documentCount: { strength: "required" as const, value: 1000 },
      totalTokens: { strength: "context" as const, value: 5_000_000 },
      formats: { strength: "required" as const, value: ["pdf"] }
    },
    security: { aclStrategy: { strength: "required" as const, value: "none" as const } }
  };
  const kb = loadKnowledgeBase();
  const brokenChunkingKb = { ...kb, chunkingStrategies: [] };
  const architecture = composeArchitecture(workload, kb);
  const blueprint = designImplementationBlueprint(workload, kb);
  const selections = buildSystemSelections(
    workload, architecture.selectedComponentIds, brokenChunkingKb, architecture.retrievalPlan.map(({ id }) => id)
  );
  assert.equal(selections.chunking, undefined, "chunking selection must be omitted for this test to be meaningful");
  assert.ok(selections.omissions.some((entry) => entry.includes("chunking")));

  const text = summarizeImplementationDesign({ architecture, blueprint, selections }, workload, kb);
  const capacity = text.match(/Capacity input: ([\d,]+) vectors/);
  assert.ok(capacity, "capacity input must be stated");
  const displayedVectorCount = Number(capacity[1].replace(/,/g, ""));

  const recordedCount = selections.derivedInputs.find(({ selector, field }) => selector === "vectorStore" && field === "vectorCount");
  assert.ok(recordedCount, "vectorStore.vectorCount must be recorded even when chunking fails");
  assert.equal(displayedVectorCount, recordedCount?.value, "the displayed capacity must match what was actually fed to the vector-store selector");
  // With chunking unavailable, the token-derived refinement cannot run, so the recorded
  // value must be the page/document floor (1000), not a totalTokens-derived count.
  assert.equal(recordedCount?.value, 1000);
});

test("design tool reports default advisory gates when no required targets are supplied", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const envelope = structuredResult(await tool.handler({ detailLevel: "full", workload: completeWorkload })) as {
    result: { selections: { evaluation?: { releaseGates: unknown[]; advisoryGates: Array<{ provenance: Array<{ sourceId: string }> }> } } };
  };
  const evaluation = envelope.result.selections.evaluation;
  assert.ok(evaluation, "missing selections.evaluation");
  assert.equal(evaluation.releaseGates.length, 0);
  assert.equal(evaluation.advisoryGates.length, 9);
  assert.ok(evaluation.advisoryGates.every(({ provenance }) => provenance[0]?.sourceId === "default-advisory-gates-v0.2"));

  const response = await tool.handler({ detailLevel: "full", workload: completeWorkload });
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  assert.match(text, /9 default advisory gates generated \(no required targets supplied\)/);
  assert.match(text, /promote or replace them through the thresholdEstablishment process/i);
});

test("evaluation tool text names advisory gates when present", async () => {
  const tool = captureTools().get("build_rag_evaluation_plan");
  assert.ok(tool);
  const response = await tool.handler({ workload: completeWorkload });
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  assert.match(text, /9 default advisory gates supplied — no required targets/);
});

test("capabilityComponents filters requirements and summarizes the rest", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const envelope = structuredResult(await tool.handler({
    workload: completeWorkload,
    capabilityComponents: ["reranker", "generator"]
  })) as {
    result: {
      capabilitySelection: {
        requirements: Array<{ component: string }>;
        omittedComponents?: Array<{ component: string; required: boolean; requiredCapabilities: string[] }>;
      };
    };
  };
  const result = envelope.result;
  assert.deepEqual(
    result.capabilitySelection.requirements.map(({ component }) => component).sort(),
    ["generator", "reranker"]
  );
  assert.ok((result.capabilitySelection.omittedComponents ?? []).length > 0);
  assert.ok(result.capabilitySelection.omittedComponents!.every(({ component }) => !["reranker", "generator"].includes(component)));
  assert.ok(result.capabilitySelection.omittedComponents!.every(({ requiredCapabilities }) => Array.isArray(requiredCapabilities)));
});

test("capabilityComponents filtering leaves the human summary text unfiltered", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const unfiltered = await tool.handler({ detailLevel: "full", workload: completeWorkload });
  const filtered = await tool.handler({ detailLevel: "full",
    workload: completeWorkload,
    capabilityComponents: ["reranker", "generator"]
  });
  const unfilteredText = unfiltered.content[0]?.type === "text" ? unfiltered.content[0].text : "";
  const filteredText = filtered.content[0]?.type === "text" ? filtered.content[0].text : "";
  assert.ok(unfilteredText.length > 0);
  assert.equal(filteredText, unfilteredText, "filtering the structured response must not change the summary text");
  // The reranker-gating sentence depends on the full selection being visible to the summarizer.
  assert.match(filteredText, /Reranker selection is gated by the structured task requirement|Reranker intent is unresolved/);
});

test("capabilityComponents that matches nothing falls back to the full selection", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const envelope = structuredResult(await tool.handler({
    workload: completeWorkload,
    capabilityComponents: ["not-a-real-component"]
  })) as {
    result: {
      capabilitySelection: {
        requirements: Array<{ component: string }>;
        omittedComponents?: unknown;
      };
    };
  };
  assert.ok(envelope.result.capabilitySelection.requirements.length > 2);
  assert.equal(envelope.result.capabilitySelection.omittedComponents, undefined);
});

test("claim-verification design carries metadataPrerequisites while other workloads omit them", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);

  const claimEnvelope = structuredResult(await tool.handler({
    workload: {
      task: {
        description: {
          strength: "required",
          value: "Decide whether each retrieved passage is supporting or contradicting the claim."
        }
      },
      corpus: { documentCount: { strength: "required", value: 5000 } },
      security: { aclStrategy: { strength: "required", value: "none" } }
    }
  })) as {
    result: {
      metadataPrerequisites?: {
        appliesToIntent: string;
        prerequisites: Array<{ field: string }>;
      };
    };
  };
  const prerequisites = claimEnvelope.result.metadataPrerequisites;
  assert.ok(prerequisites, "claim-verification workload must carry metadataPrerequisites");
  assert.equal(prerequisites.appliesToIntent, "claim-verification");
  assert.deepEqual(
    prerequisites.prerequisites.map(({ field }) => field).sort(),
    ["applicability-window", "authority-status", "party-or-entity-roles", "supersession-links"]
  );

  const plainEnvelope = structuredResult(await tool.handler({ workload: completeWorkload })) as {
    result: Record<string, unknown>;
  };
  assert.ok(!("metadataPrerequisites" in plainEnvelope.result), "non-claim workload must omit metadataPrerequisites");
});
