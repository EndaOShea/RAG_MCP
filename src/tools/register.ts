import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import {
  buildIngestionPipelineGuide,
  compareVectorDatabases,
  selectDocumentProcessors,
  unmatchedFormats,
} from "../core/advisory.js";
import { loadKnowledgeBase } from "../core/knowledge.js";
import { searchKnowledge } from "../core/search.js";
import { jsonResult, readOnlyTool, structuredResult } from "./common.js";
import { getRagMcpInfo, renderRagMcpInfoText } from "../core/info.js";
import { registerV02Tools } from "./register-v02.js";
import { registerV03Tools } from "./register-v03.js";
import { matchProblemGuides } from "../core/problem-guides.js";
import { implementationResolutionPolicy } from "../core/implementation-resolution.js";
import { designReviewContract } from "../core/design-review.js";

export function registerTools(server: McpServer): void {
  server.registerTool("rag_mcp_info", {
    title: "RAG MCP Info",
    annotations: readOnlyTool("RAG MCP Info"),
    description: "INFO: Call this first. Learn which RAG MCP tool to use, the workload format, workflows, limits, and how the calling LLM must resolve provider-neutral recommendations into pinned concrete implementations.",
    inputSchema: z.object({}),
    outputSchema: z.object({
      schemaVersion: z.literal("0.1"),
      server: z.record(z.string(), z.unknown()),
      startHere: z.record(z.string(), z.unknown()),
      recommendedWorkflow: z.array(z.record(z.string(), z.unknown())),
      toolSelection: z.array(z.record(z.string(), z.unknown())),
      implementationResolution: z.record(z.string(), z.unknown()),
      designReview: z.record(z.string(), z.unknown()),
      capabilityContract: z.record(z.string(), z.unknown()),
      workloadFields: z.record(z.string(), z.array(z.string())),
      questionTemplate: z.array(z.string()),
      examples: z.array(z.record(z.string(), z.unknown())),
      commonMistakes: z.array(z.string()),
      operationalLimits: z.record(z.string(), z.string())
    })
  }, async () => {
    const info = getRagMcpInfo();
    return structuredResult(renderRagMcpInfoText(info), info);
  });
  registerV02Tools(server);
  registerV03Tools(server);
  const kb = loadKnowledgeBase();
  const contentTraitsVocabulary = buildVocabularyDescription(kb, "contentTraits");

  server.registerTool(
    "compare_rag_patterns",
    {
      title: "Compare RAG Patterns",
      description: "Compare selected RAG patterns or all known RAG patterns.",
      inputSchema: z.object({
        ids: z.array(z.string()).optional()
      }),
      annotations: readOnlyTool("Compare RAG Patterns")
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

  server.registerTool(
    "get_rag_pattern",
    {
      title: "Get RAG Pattern",
      description: "Return the full curated entry for one RAG pattern.",
      inputSchema: z.object({
        id: z.string()
      }),
      annotations: readOnlyTool("Get RAG Pattern")
    },
    async ({ id }) => {
      const pattern = loadKnowledgeBase().ragPatterns.find((item) => item.id === id);
      return jsonResult(pattern ?? { error: "not_found", id });
    }
  );

  server.registerTool(
    "document_processing_guide",
    {
      title: "Document Processing Guide",
      description: "Return parsing and metadata guidance for canonical document formats or reviewed aliases such as xlsx and .md. Formats that match no processor are listed in unmatchedFormats, with a suggested file type when one is close.",
      inputSchema: z.object({
        formats: z.array(z.string()).optional()
      }),
      annotations: readOnlyTool("Document Processing Guide")
    },
    async ({ formats }) => {
      const kb = loadKnowledgeBase();
      const unmatched = unmatchedFormats(kb, formats);
      return jsonResult({ processors: selectDocumentProcessors(kb, formats), ...(unmatched.length > 0 ? { unmatchedFormats: unmatched } : {}) });
    }
  );

  server.registerTool(
    "retrieval_improvement_plan",
    {
      title: "Retrieval Improvement Plan",
      description: "Map canonical symptom IDs or natural-language problem descriptions to diagnostics, fixes, tradeoffs, and metrics. Symptoms that match no guide are listed in unmatchedSymptoms.",
      inputSchema: z.object({
        symptoms: z.array(z.string()).optional()
      }),
      annotations: readOnlyTool("Retrieval Improvement Plan")
    },
    async ({ symptoms = [] }) => {
      const kb = loadKnowledgeBase();
      const { guides, unmatchedSymptoms } = matchProblemGuides(kb.problemGuides, symptoms);
      return jsonResult({ guides, ...(unmatchedSymptoms.length > 0 ? { unmatchedSymptoms } : {}) });
    }
  );

  server.registerTool(
    "compare_vector_databases",
    {
      title: "Compare Vector Databases",
      description: "Compare vector databases by deployment, filtering, hybrid search, indexing, and operational fit.",
      inputSchema: z.object({
        ids: z.array(z.string()).optional()
      }),
      annotations: readOnlyTool("Compare Vector Databases")
    },
    async ({ ids }) => jsonResult(compareVectorDatabases(loadKnowledgeBase(), ids))
  );

  server.registerTool(
    "ingestion_pipeline_guide",
    {
      title: "Ingestion Pipeline Guide",
      description: `Build an ingestion pipeline guide for canonical formats or reviewed aliases, metadata propagation, chunking, retrieval, and evaluation. Formats that match no processor are listed in unmatchedFormats. ${contentTraitsVocabulary}`,
      inputSchema: z.object({
        formats: z.array(z.string()).optional(),
        contentTraits: z.array(z.string()).optional()
      }),
      annotations: readOnlyTool("Ingestion Pipeline Guide")
    },
    async (input) => jsonResult(buildIngestionPipelineGuide(input, loadKnowledgeBase()))
  );

  server.registerTool(
    "search_rag_knowledge",
    {
      title: "Search RAG Knowledge",
      description: "Search across curated RAG knowledge entries.",
      inputSchema: z.object({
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
            "architectureComponents",
            "taskIntentProfiles"
          ])
          .optional(),
        limit: z.number().int().positive().max(25).default(10)
      }),
      annotations: readOnlyTool("Search RAG Knowledge")
    },
    async ({ query, category, limit }) => jsonResult({ results: searchKnowledge(loadKnowledgeBase(), query, category, limit) })
  );

  server.registerTool(
    "get_rag_section",
    {
      title: "Get RAG Knowledge Section",
      description: "Return entries from a top-level RAG knowledge section.",
      inputSchema: z.object({
        section: z.enum([
          "retrievalMethods",
          "embeddingOptions",
          "vectorDatabases",
          "evaluationMetrics",
          "scaleBands",
          "modalityGuides",
          "vocabularies",
          "architectureComponents",
          "architecturePatternClassifications",
          "taskIntentProfiles",
          "behavioralContracts"
        ]),
        ids: z.array(z.string()).optional()
      }),
      annotations: readOnlyTool("Get RAG Knowledge Section")
    },
    async ({ section, ids }) => {
      if (section === "behavioralContracts") {
        const contracts = [
          { id: "implementation-resolution", ...implementationResolutionPolicy },
          designReviewContract
        ];
        const selected = ids?.length ? contracts.filter((entry) => ids.includes(entry.id)) : contracts;
        return jsonResult({ section, entries: selected });
      }
      const kb = loadKnowledgeBase();
      const entries = kb[section as Exclude<typeof section, "behavioralContracts">];
      const selected = ids?.length
        ? entries.filter((entry) => ids.includes("id" in entry ? entry.id : entry.patternId))
        : entries;
      return jsonResult({ section, entries: selected });
    }
  );

  server.registerTool(
    "list_rag_categories",
    {
      title: "List RAG Knowledge Categories",
      description: "List available knowledge categories and entry identifiers.",
      inputSchema: z.object({}),
      annotations: readOnlyTool("List RAG Knowledge Categories")
    },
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
          })),
          taskIntentProfiles: kb.taskIntentProfiles.map((item) => ({ id: item.id, name: item.id }))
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
