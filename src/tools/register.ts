import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  buildEvaluationPlan,
  buildIngestionPipelineGuide,
  compareVectorDatabases,
} from "../core/advisory.js";
import { recommendChunkingConfiguration } from "../core/chunking.js";
import { recommendEmbeddingConfiguration } from "../core/embeddings.js";
import { recommendVectorStore } from "../core/vector-databases.js";
import { loadKnowledgeBase } from "../core/knowledge.js";
import { recommendArchitecture } from "../core/rules.js";
import { searchKnowledge } from "../core/search.js";
import { jsonResult, structuredResult } from "./common.js";
import { getRagMcpInfo, renderRagMcpInfoText } from "../core/info.js";
import { registerV02Tools } from "./register-v02.js";
import { registerV03Tools } from "./register-v03.js";

export function registerTools(server: McpServer): void {
  server.registerTool("rag_mcp_info", {
    description: "INFO: Call this first. Learn which RAG MCP tool to use, the required workload format and strengths, minimum inputs, page distributions, complete field reference, examples, common mistakes, workflows, and limits.",
    inputSchema: {},
    outputSchema: {
      schemaVersion: z.literal("0.1"),
      server: z.record(z.string(), z.unknown()),
      startHere: z.record(z.string(), z.unknown()),
      recommendedWorkflow: z.array(z.record(z.string(), z.unknown())),
      toolSelection: z.array(z.record(z.string(), z.unknown())),
      workloadFields: z.record(z.string(), z.array(z.string())),
      questionTemplate: z.array(z.string()),
      examples: z.array(z.record(z.string(), z.unknown())),
      commonMistakes: z.array(z.string()),
      operationalLimits: z.record(z.string(), z.string())
    }
  }, async () => {
    const info = getRagMcpInfo();
    return structuredResult(renderRagMcpInfoText(info), info);
  });
  registerV02Tools(server);
  registerV03Tools(server);
  const kb = loadKnowledgeBase();
  const contentTraitsVocabulary = buildVocabularyDescription(kb, "contentTraits");
  const constraintsVocabulary = buildVocabularyDescription(kb, "constraints");

  server.tool(
    "recommend_rag_architecture",
    `Recommend an explainable RAG architecture for a workload. ${contentTraitsVocabulary} ${constraintsVocabulary} Output is advisory decision-support (primary + alternatives + excluded-with-reasons), not a verdict.`,
    {
      documentCount: z.number().int().nonnegative().optional(),
      fileTypes: z.array(z.string()).optional(),
      contentTraits: z.array(z.string()).optional(),
      constraints: z.array(z.string()).optional(),
      localOnly: z.boolean().optional(),
      businessCritical: z.boolean().optional(),
      latencyBudgetMs: z.number().int().positive().optional(),
      costSensitivity: z.enum(["low", "medium", "high"]).optional(),
      queryVolume: z.number().int().nonnegative().optional(),
      multilingual: z.boolean().optional(),
      modalities: z.array(z.string()).optional(),
      updateFrequency: z.enum(["static", "periodic", "realtime"]).optional()
    },
    async (input) => jsonResult(recommendArchitecture(input, loadKnowledgeBase()))
  );

  server.tool(
    "compare_rag_patterns",
    "Compare selected RAG patterns or all known RAG patterns.",
    {
      ids: z.array(z.string()).optional()
    },
    async ({ ids }) => {
      const kb = loadKnowledgeBase();
      const selected = ids?.length
        ? kb.ragPatterns.filter((pattern) => ids.includes(pattern.id))
        : kb.ragPatterns;

      return jsonResult({
        patterns: selected.map((pattern) => ({
          id: pattern.id,
          name: pattern.name,
          complexity: pattern.complexity,
          latency: pattern.latency,
          localSupport: pattern.localSupport,
          businessSupport: pattern.businessSupport,
          scaleRange: pattern.scaleRange,
          goodFor: pattern.goodFor,
          badFor: pattern.badFor,
          requiredComponents: pattern.requiredComponents,
          costProfile: pattern.costProfile,
          strengths: pattern.strengths,
          weaknesses: pattern.weaknesses
        }))
      });
    }
  );

  server.tool(
    "get_rag_pattern",
    "Return the full curated entry for one RAG pattern.",
    {
      id: z.string()
    },
    async ({ id }) => {
      const pattern = loadKnowledgeBase().ragPatterns.find((item) => item.id === id);
      return jsonResult(pattern ?? { error: "not_found", id });
    }
  );

  server.tool(
    "recommend_chunking",
    `Recommend chunking strategies for document and content characteristics. ${contentTraitsVocabulary}`,
    {
      fileTypes: z.array(z.string()).optional(),
      formats: z.array(z.string()).optional(),
      contentTraits: z.array(z.string()).optional(),
      modalities: z.array(z.string()).optional(),
      documentStructure: z.enum(["none", "weak", "headings", "pages", "hierarchical"]).optional(),
      averageDocumentTokens: z.number().nonnegative().optional(),
      maximumDocumentTokens: z.number().nonnegative().optional(),
      embeddingContextTokens: z.number().int().positive().optional(),
      generatorContextTokens: z.number().int().positive().optional(),
      modelContextTokens: z.number().int().positive().optional(),
      answerGranularity: z.enum(["fact", "paragraph", "section", "document"]).optional(),
      retrievalStrategy: z.array(z.string()).optional()
    },
    async ({ fileTypes, formats, contentTraits: _contentTraits, ...input }) =>
      jsonResult(recommendChunkingConfiguration({ ...input, formats: formats ?? fileTypes }, loadKnowledgeBase()))
  );

  server.tool(
    "document_processing_guide",
    "Return parsing and metadata guidance for document formats.",
    {
      formats: z.array(z.string()).optional()
    },
    async ({ formats }) => {
      const kb = loadKnowledgeBase();
      const wanted = formats?.map((format) => format.toLowerCase());
      const processors = wanted?.length
        ? kb.documentProcessors.filter((processor) => wanted.includes(processor.format.toLowerCase()))
        : kb.documentProcessors;
      return jsonResult({ processors });
    }
  );

  server.tool(
    "retrieval_improvement_plan",
    "Map retrieval symptoms to diagnostics, fixes, tradeoffs, and metrics.",
    {
      symptoms: z.array(z.string()).optional()
    },
    async ({ symptoms = [] }) => {
      const kb = loadKnowledgeBase();
      const terms = symptoms.map((symptom) => symptom.toLowerCase());
      const guides = terms.length
        ? kb.problemGuides.filter((guide) => {
            const haystack = `${guide.id} ${guide.symptom} ${guide.likelyCauses.join(" ")} ${guide.fixes.join(" ")}`.toLowerCase();
            return terms.some((term) => haystack.includes(term));
          })
        : kb.problemGuides;
      return jsonResult({ guides });
    }
  );

  server.tool(
    "compare_vector_databases",
    "Compare vector databases by deployment, filtering, hybrid search, indexing, and operational fit.",
    {
      ids: z.array(z.string()).optional()
    },
    async ({ ids }) => jsonResult(compareVectorDatabases(loadKnowledgeBase(), ids))
  );

  server.tool(
    "recommend_embedding_model_type",
    `Recommend embedding model types for modality, locality, multilingual, and cost constraints. ${constraintsVocabulary}`,
    {
      modalities: z.array(z.string()).optional(),
      localOnly: z.boolean().optional(),
      multilingual: z.boolean().optional(),
      constraints: z.array(z.string()).optional(),
      costSensitivity: z.enum(["low", "medium", "high"]).optional()
    },
    async (input) => jsonResult(recommendEmbeddingConfiguration({
      modalities: input.modalities,
      localOnly: input.localOnly,
      multilingualRequired: input.multilingual,
      costSensitivity: input.costSensitivity
    }, loadKnowledgeBase()))
  );

  server.tool(
    "recommend_vector_database",
    `Recommend a vector database for scale, deployment, metadata filtering, hybrid search, quantization, and cost sensitivity. ${constraintsVocabulary}`,
    {
      documentCount: z.number().int().nonnegative().optional(),
      vectorCount: z.number().int().nonnegative().optional(),
      dimensions: z.number().int().positive().optional(),
      averageQps: z.number().nonnegative().optional(),
      peakQps: z.number().nonnegative().optional(),
      peakConcurrency: z.number().int().nonnegative().optional(),
      filterSelectivityPercent: z.number().min(0).max(100).optional(),
      tenantCount: z.number().int().nonnegative().optional(),
      replicationFactor: z.number().int().positive().optional(),
      availabilityTargetPercent: z.number().min(0).max(100).optional(),
      backupRequired: z.boolean().optional(),
      migrationRequired: z.boolean().optional(),
      needsMetadataFiltering: z.boolean().optional(),
      needsHybridSearch: z.boolean().optional(),
      needsQuantization: z.boolean().optional(),
      deploymentPreference: z.enum(["local", "embedded", "server", "managed", "distributed"]).optional(),
      costSensitivity: z.enum(["low", "medium", "high"]).optional()
    },
    async (input) => jsonResult(recommendVectorStore({
      vectorCount: input.vectorCount ?? (input.documentCount !== undefined ? input.documentCount * 20 : undefined),
      dimensions: input.dimensions,
      averageQps: input.averageQps,
      peakQps: input.peakQps,
      peakConcurrency: input.peakConcurrency,
      filterSelectivityPercent: input.filterSelectivityPercent,
      tenantCount: input.tenantCount,
      replicationFactor: input.replicationFactor,
      availabilityTargetPercent: input.availabilityTargetPercent,
      backupRequired: input.backupRequired,
      migrationRequired: input.migrationRequired,
      metadataFiltering: input.needsMetadataFiltering ? "required" : "not-needed",
      hybridSearch: input.needsHybridSearch ? "required" : "not-needed",
      quantization: input.needsQuantization ? "required" : "not-needed",
      deploymentRequired: input.deploymentPreference ? [input.deploymentPreference] : undefined,
      costSensitivity: input.costSensitivity
    }, loadKnowledgeBase()))
  );

  server.tool(
    "rag_evaluation_plan",
    "Build a RAG evaluation plan with answer quality, retrieval, latency, cost, freshness, and permission metrics.",
    {
      businessCritical: z.boolean().optional(),
      concerns: z.array(z.string()).optional()
    },
    async (input) => jsonResult(buildEvaluationPlan(input, loadKnowledgeBase()))
  );

  server.tool(
    "ingestion_pipeline_guide",
    `Build an ingestion pipeline guide for formats, metadata propagation, chunking, retrieval, and evaluation. ${contentTraitsVocabulary}`,
    {
      formats: z.array(z.string()).optional(),
      contentTraits: z.array(z.string()).optional()
    },
    async (input) => jsonResult(buildIngestionPipelineGuide(input, loadKnowledgeBase()))
  );

  server.tool(
    "search_rag_knowledge",
    "Search across curated RAG knowledge entries.",
    {
      query: z.string().default(""),
      category: z
        .enum([
          "ragPatterns",
          "chunkingStrategies",
          "documentProcessors",
          "problemGuides",
          "retrievalMethods",
          "embeddingOptions",
          "vectorDatabases",
          "evaluationMetrics",
          "scaleBands",
          "modalityGuides",
          "vocabularies",
          "architectureComponents"
        ])
        .optional(),
      limit: z.number().int().positive().max(25).default(10)
    },
    async ({ query, category, limit }) => jsonResult({ results: searchKnowledge(loadKnowledgeBase(), query, category, limit) })
  );

  server.tool(
    "get_rag_section",
    "Return entries from a top-level RAG knowledge section.",
    {
      section: z.enum([
        "retrievalMethods",
        "embeddingOptions",
        "vectorDatabases",
        "evaluationMetrics",
        "scaleBands",
        "modalityGuides",
        "vocabularies",
        "architectureComponents",
        "architecturePatternClassifications"
      ]),
      ids: z.array(z.string()).optional()
    },
    async ({ section, ids }) => {
      const kb = loadKnowledgeBase();
      const entries = kb[section];
      const selected = ids?.length
        ? entries.filter((entry) => ids.includes("id" in entry ? entry.id : entry.patternId))
        : entries;
      return jsonResult({ section, entries: selected });
    }
  );

  server.tool(
    "list_rag_categories",
    "List available knowledge categories and entry identifiers.",
    {},
    async () => {
      const kb = loadKnowledgeBase();
      return jsonResult({
        version: kb.version,
        lastReviewed: kb.lastReviewed,
        categories: {
          ragPatterns: kb.ragPatterns.map((item) => ({ id: item.id, name: item.name })),
          chunkingStrategies: kb.chunkingStrategies.map((item) => ({ id: item.id, name: item.name })),
          documentProcessors: kb.documentProcessors.map((item) => ({ id: item.format, name: item.format })),
          problemGuides: kb.problemGuides.map((item) => ({ id: item.id, name: item.symptom })),
          retrievalMethods: kb.retrievalMethods.map((item) => ({ id: item.id, name: item.name })),
          embeddingOptions: kb.embeddingOptions.map((item) => ({ id: item.id, name: item.name })),
          vectorDatabases: kb.vectorDatabases.map((item) => ({ id: item.id, name: item.name })),
          evaluationMetrics: kb.evaluationMetrics.map((item) => ({ id: item.id, name: item.name })),
          scaleBands: kb.scaleBands.map((item) => ({ id: item.id, name: item.name })),
          modalityGuides: kb.modalityGuides.map((item) => ({ id: item.id, name: item.name })),
          vocabularies: kb.vocabularies.map((item) => ({ id: item.id, name: item.id })),
          architectureComponents: kb.architectureComponents.map((item) => ({ id: item.id, name: item.name })),
          architecturePatternClassifications: kb.architecturePatternClassifications.map((item) => ({
            id: item.patternId,
            name: item.classification
          }))
        }
      });
    }
  );
}

function buildVocabularyDescription(
  kb: ReturnType<typeof loadKnowledgeBase>,
  vocabularyId: "contentTraits" | "constraints"
): string {
  const vocabulary = kb.vocabularies.find(({ id }) => id === vocabularyId);
  const values = vocabulary?.values.map(({ id }) => id).sort() ?? [];
  return `${vocabularyId} vocabulary: ${values.join(", ")}.`;
}
