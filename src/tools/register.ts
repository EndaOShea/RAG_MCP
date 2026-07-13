import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  buildIngestionPipelineGuide,
  compareVectorDatabases,
} from "../core/advisory.js";
import { loadKnowledgeBase } from "../core/knowledge.js";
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
