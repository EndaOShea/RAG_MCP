import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  buildEvaluationPlan,
  buildIngestionPipelineGuide,
  compareVectorDatabases,
  recommendEmbeddingModelType,
  recommendVectorDatabase
} from "../core/advisory.js";
import { loadKnowledgeBase } from "../core/knowledge.js";
import { recommendArchitecture } from "../core/rules.js";
import { searchKnowledge } from "../core/search.js";
import { jsonResult } from "./common.js";

const baseContentTraits = [
  "permissions",
  "freshness",
  "temporal",
  "exact_terms",
  "relationships",
  "repeated_questions",
  "logs",
  "multilingual",
  "tables",
  "long_context"
];
const constraintsVocabulary = "constraints vocabulary: low_latency, low_cost, security, offline.";

export function registerTools(server: McpServer): void {
  const kb = loadKnowledgeBase();
  const contentTraitsVocabulary = buildContentTraitsVocabulary(kb);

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
      contentTraits: z.array(z.string()).optional(),
      modelContextTokens: z.number().int().positive().optional()
    },
    async ({ fileTypes = [], contentTraits = [], modelContextTokens }) => {
      const kb = loadKnowledgeBase();
      const terms = [...fileTypes, ...contentTraits].map((term) => term.toLowerCase());
      const strategies = kb.chunkingStrategies
        .map((strategy) => {
          const haystack = `${strategy.name} ${strategy.summary} ${strategy.idealContent.join(" ")}`.toLowerCase();
          const score = terms.reduce((total, term) => total + (haystack.includes(term) ? 1 : 0), 0);
          return { strategy, score };
        })
        .sort((a, b) => b.score - a.score || a.strategy.name.localeCompare(b.strategy.name))
        .slice(0, 5)
        .map(({ strategy }) => ({
          id: strategy.id,
          name: strategy.name,
          summary: strategy.summary,
          chunkSizeTokens: strategy.chunkSizeTokens,
          overlapTokens: strategy.overlapTokens,
          metadataRequired: strategy.metadataRequired,
          advantages: strategy.advantages,
          failureModes: strategy.failureModes
        }));

      return jsonResult({
        modelContextTokens,
        strategies,
        note: "Use smaller chunks for retrieval precision and parent context when answers need surrounding sections or pages."
      });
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
    "recommend_embedding_model_type",
    `Recommend embedding model types for modality, locality, multilingual, and cost constraints. ${constraintsVocabulary}`,
    {
      modalities: z.array(z.string()).optional(),
      localOnly: z.boolean().optional(),
      multilingual: z.boolean().optional(),
      constraints: z.array(z.string()).optional(),
      costSensitivity: z.enum(["low", "medium", "high"]).optional()
    },
    async (input) => jsonResult(recommendEmbeddingModelType(input, loadKnowledgeBase()))
  );

  server.tool(
    "recommend_vector_database",
    `Recommend a vector database for scale, deployment, metadata filtering, hybrid search, quantization, and cost sensitivity. ${constraintsVocabulary}`,
    {
      documentCount: z.number().int().nonnegative().optional(),
      needsMetadataFiltering: z.boolean().optional(),
      needsHybridSearch: z.boolean().optional(),
      needsQuantization: z.boolean().optional(),
      deploymentPreference: z.enum(["local", "embedded", "server", "managed", "distributed"]).optional(),
      costSensitivity: z.enum(["low", "medium", "high"]).optional()
    },
    async (input) => jsonResult(recommendVectorDatabase(input, loadKnowledgeBase()))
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
          "modalityGuides"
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
        "modalityGuides"
      ]),
      ids: z.array(z.string()).optional()
    },
    async ({ section, ids }) => {
      const kb = loadKnowledgeBase();
      const entries = kb[section];
      const selected = ids?.length ? entries.filter((entry) => ids.includes(entry.id)) : entries;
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
          modalityGuides: kb.modalityGuides.map((item) => ({ id: item.id, name: item.name }))
        }
      });
    }
  );
}

function buildContentTraitsVocabulary(kb: ReturnType<typeof loadKnowledgeBase>): string {
  const fromRules = kb.decisionRules.flatMap((rule) => rule.when.contentTraits ?? []);
  const traits = [...new Set([...baseContentTraits, ...fromRules])].sort();
  return `contentTraits vocabulary: ${traits.join(", ")}.`;
}
