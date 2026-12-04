import type { RecommendationInput } from "../../src/core/rules.js";

export type BaselineDisposition = "accepted-v0.1" | "regression-transition";

export type ArchitectureBaselineExpectation = {
  candidates: Array<{ id: string; score: number; scaleFit: string }>;
  excluded: string[];
  assumptions: string[];
  suggestedChunking: string[];
  retrievalPlan: string[];
  suggestedProcessors: string[];
  scaleBand: string | null;
  embeddingPlan: string[];
  vectorDatabasePlan: string[];
  evaluationPlan: string[];
};

export type ArchitectureBaselineFixture = {
  id: string;
  disposition: BaselineDisposition;
  transitionReason?: string;
  input: RecommendationInput;
  expected: ArchitectureBaselineExpectation;
};

const standardEvaluationPlan = [
  "recall-at-k",
  "mrr",
  "ndcg",
  "faithfulness",
  "context-precision",
  "answer-relevance",
  "citation-coverage",
  "precision-at-k",
  "context-recall",
  "hit-rate",
  "map",
  "answer-correctness",
  "groundedness",
  "noise-robustness",
  "negative-rejection",
  "context-relevance",
  "nugget-recall",
  "context-utilization"
];

const businessEvaluationPlan = [
  ...standardEvaluationPlan.slice(0, 7),
  "abstention-accuracy",
  ...standardEvaluationPlan.slice(7, 17),
  "citation-precision",
  "citation-recall",
  "over-refusal-rate",
  ...standardEvaluationPlan.slice(17)
];

const defaultEmbeddingPlan = [
  "binary-quantized",
  "code-embedding",
  "dedicated-multilingual",
  "domain-specialized",
  "hosted-general-text"
];

const defaultVectorDatabasePlan = [
  "pgvector",
  "qdrant",
  "elasticsearch-opensearch",
  "weaviate",
  "milvus"
];

const defaultAssumptions = [
  "No explicit cost sensitivity was supplied, so cost only lightly affects ranking."
];

export const architectureBaselineV01: ArchitectureBaselineFixture[] = [
  {
    id: "empty-input",
    disposition: "regression-transition",
    transitionReason: "v0.1 silently supplies defaults and ranks architectures despite having no workload facts.",
    input: {},
    expected: {
      candidates: [
        { id: "naive-rag", score: 50, scaleFit: "unknown" },
        { id: "full-context-rag", score: 50, scaleFit: "unknown" },
        { id: "hybrid-rag", score: 48, scaleFit: "unknown" },
        { id: "parent-child-rag", score: 48, scaleFit: "unknown" },
        { id: "long-context-rag", score: 48, scaleFit: "unknown" }
      ],
      excluded: [],
      assumptions: [
        "No document count was supplied, so scale-specific rules were only partially applied.",
        "No file types were supplied, so document processing guidance is generic.",
        ...defaultAssumptions
      ],
      suggestedChunking: [
        "recursive",
        "document-aware",
        "sentence-window",
        "parent-child",
        "table-aware",
        "hierarchical-chunking",
        "contextual-headers",
        "late-chunking"
      ],
      retrievalPlan: [
        "dense-vector",
        "bm25",
        "reciprocal-rank-fusion",
        "reranker",
        "small-to-big",
        "auto-merging",
        "contextual-compression",
        "metadata-filtered-retrieval"
      ],
      suggestedProcessors: [],
      scaleBand: null,
      embeddingPlan: defaultEmbeddingPlan,
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: standardEvaluationPlan
    }
  },
  {
    id: "one-document",
    disposition: "regression-transition",
    transitionReason: "Overlapping scale bands classify one document as tiny-local instead of single-document.",
    input: { documentCount: 1, fileTypes: ["pdf"], contentTraits: ["long-context"] },
    expected: {
      candidates: [
        { id: "long-context-rag", score: 83, scaleFit: "within" },
        { id: "full-context-rag", score: 72, scaleFit: "within" },
        { id: "hybrid-rag", score: 70, scaleFit: "below_min" },
        { id: "parent-child-rag", score: 70, scaleFit: "below_min" },
        { id: "contextual-retrieval-rag", score: 65, scaleFit: "below_min" }
      ],
      excluded: [],
      assumptions: defaultAssumptions,
      suggestedChunking: [
        "document-aware",
        "hierarchical-chunking",
        "recursive",
        "parent-child",
        "table-aware",
        "contextual-headers",
        "late-chunking",
        "sentence-window"
      ],
      retrievalPlan: [
        "dense-vector",
        "auto-merging",
        "contextual-compression",
        "bm25",
        "reciprocal-rank-fusion",
        "reranker",
        "small-to-big",
        "hypothetical-question-indexing"
      ],
      suggestedProcessors: ["pdf"],
      scaleBand: "single-document",
      embeddingPlan: defaultEmbeddingPlan,
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: standardEvaluationPlan
    }
  },
  {
    id: "pdf-business-corpus",
    disposition: "accepted-v0.1",
    input: { documentCount: 5000, fileTypes: ["pdf"], businessCritical: true },
    expected: {
      candidates: [
        { id: "hybrid-rag", score: 96, scaleFit: "within" },
        { id: "parent-child-rag", score: 96, scaleFit: "within" },
        { id: "long-context-rag", score: 66, scaleFit: "within" },
        { id: "conversational-rag", score: 66, scaleFit: "within" },
        { id: "freshness-aware-rag", score: 66, scaleFit: "within" }
      ],
      excluded: ["full-context-rag"],
      assumptions: defaultAssumptions,
      suggestedChunking: [
        "recursive",
        "parent-child",
        "document-aware",
        "table-aware",
        "hierarchical-chunking",
        "sentence-window",
        "contextual-headers",
        "late-chunking"
      ],
      retrievalPlan: [
        "bm25",
        "dense-vector",
        "reciprocal-rank-fusion",
        "reranker",
        "small-to-big",
        "auto-merging",
        "contextual-compression",
        "metadata-filtered-retrieval"
      ],
      suggestedProcessors: ["pdf"],
      scaleBand: "small-business",
      embeddingPlan: defaultEmbeddingPlan,
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: businessEvaluationPlan
    }
  },
  {
    id: "local-offline-corpus",
    disposition: "regression-transition",
    transitionReason: "Scale classification ignores offline/local semantics and returns the generic tiny-local band.",
    input: { documentCount: 500, fileTypes: ["markdown"], constraints: ["offline"], localOnly: true },
    expected: {
      candidates: [
        { id: "naive-rag", score: 86, scaleFit: "within" },
        { id: "hybrid-rag", score: 84, scaleFit: "within" },
        { id: "parent-child-rag", score: 84, scaleFit: "within" },
        { id: "conversational-rag", score: 64, scaleFit: "within" },
        { id: "sql-structured-rag", score: 60, scaleFit: "within" }
      ],
      excluded: ["full-context-rag"],
      assumptions: defaultAssumptions,
      suggestedChunking: [
        "recursive",
        "document-aware",
        "sentence-window",
        "parent-child",
        "table-aware",
        "hierarchical-chunking",
        "contextual-headers",
        "late-chunking"
      ],
      retrievalPlan: [
        "dense-vector",
        "bm25",
        "reciprocal-rank-fusion",
        "reranker",
        "small-to-big",
        "metadata-filtered-retrieval",
        "query-decomposition",
        "self-query"
      ],
      suggestedProcessors: ["html_markdown"],
      scaleBand: "offline-local",
      embeddingPlan: [
        "binary-quantized",
        "late-interaction-multi-vector",
        "local-small-text",
        "open-weight-llm-embedding",
        "code-embedding"
      ],
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: standardEvaluationPlan
    }
  },
  {
    id: "permissioned-corpus",
    disposition: "regression-transition",
    transitionReason: "Permission handling is ranked as one pattern instead of composed as a mandatory control.",
    input: {
      documentCount: 25000,
      fileTypes: ["pdf"],
      contentTraits: ["permissions"],
      businessCritical: true
    },
    expected: {
      candidates: [
        { id: "permissioned-rag", score: 97, scaleFit: "within" },
        { id: "hybrid-rag", score: 96, scaleFit: "within" },
        { id: "parent-child-rag", score: 96, scaleFit: "within" },
        { id: "long-context-rag", score: 66, scaleFit: "within" },
        { id: "conversational-rag", score: 66, scaleFit: "within" }
      ],
      excluded: ["naive-rag", "full-context-rag"],
      assumptions: defaultAssumptions,
      suggestedChunking: [
        "parent-child",
        "document-aware",
        "recursive",
        "table-aware",
        "hierarchical-chunking",
        "sentence-window",
        "contextual-headers",
        "late-chunking"
      ],
      retrievalPlan: [
        "metadata-filtered-retrieval",
        "reciprocal-rank-fusion",
        "reranker",
        "bm25",
        "dense-vector",
        "small-to-big",
        "auto-merging",
        "contextual-compression"
      ],
      suggestedProcessors: ["pdf"],
      scaleBand: "small-business",
      embeddingPlan: defaultEmbeddingPlan,
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: [
        ...businessEvaluationPlan.slice(0, 8),
        "permission-leakage-rate",
        ...businessEvaluationPlan.slice(8),
        "deletion-propagation-lag",
        "acl-sync-lag"
      ]
    }
  },
  {
    id: "freshness-sensitive-corpus",
    disposition: "regression-transition",
    transitionReason: "Freshness is ranked as one pattern instead of composed as a mandatory ingestion control.",
    input: {
      documentCount: 50000,
      fileTypes: ["html_markdown"],
      contentTraits: ["freshness"],
      updateFrequency: "realtime"
    },
    expected: {
      candidates: [
        { id: "freshness-aware-rag", score: 96, scaleFit: "within" },
        { id: "hybrid-rag", score: 88, scaleFit: "within" },
        { id: "parent-child-rag", score: 58, scaleFit: "within" },
        { id: "long-context-rag", score: 58, scaleFit: "within" },
        { id: "conversational-rag", score: 58, scaleFit: "within" }
      ],
      excluded: ["naive-rag", "full-context-rag"],
      assumptions: defaultAssumptions,
      suggestedChunking: [
        "document-aware",
        "parent-child",
        "recursive",
        "table-aware",
        "hierarchical-chunking",
        "sentence-window",
        "contextual-headers",
        "late-chunking"
      ],
      retrievalPlan: [
        "metadata-filtered-retrieval",
        "reciprocal-rank-fusion",
        "multi-query",
        "bm25",
        "dense-vector",
        "reranker",
        "small-to-big",
        "auto-merging"
      ],
      suggestedProcessors: ["html_markdown"],
      scaleBand: "small-business",
      embeddingPlan: defaultEmbeddingPlan,
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: [
        ...standardEvaluationPlan.slice(0, 7),
        "source-freshness",
        ...standardEvaluationPlan.slice(7),
        "freshness-lag",
        "deletion-propagation-lag"
      ]
    }
  },
  {
    id: "multimodal-corpus",
    disposition: "regression-transition",
    transitionReason: "The generic hybrid pattern outranks the required multimodal architecture.",
    input: {
      documentCount: 5000,
      fileTypes: ["image"],
      contentTraits: ["multimodal-content"],
      modalities: ["image"]
    },
    expected: {
      candidates: [
        { id: "hybrid-rag", score: 80, scaleFit: "within" },
        { id: "multimodal-rag", score: 76, scaleFit: "within" },
        { id: "visual-document-rag", score: 76, scaleFit: "within" },
        { id: "naive-rag", score: 60, scaleFit: "within" },
        { id: "parent-child-rag", score: 58, scaleFit: "within" }
      ],
      excluded: ["full-context-rag"],
      assumptions: defaultAssumptions,
      suggestedChunking: [
        "recursive",
        "parent-child",
        "document-aware",
        "table-aware",
        "image-aware",
        "layout-aware",
        "page-based",
        "sentence-window"
      ],
      retrievalPlan: [
        "bm25",
        "dense-vector",
        "reciprocal-rank-fusion",
        "reranker",
        "page-image-retrieval",
        "late-interaction",
        "small-to-big",
        "auto-merging"
      ],
      suggestedProcessors: ["image"],
      scaleBand: "small-business",
      embeddingPlan: [
        "image-only",
        "multimodal-embedding",
        "unified-multimodal-embedding",
        "visual-document-embedding",
        "binary-quantized"
      ],
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: standardEvaluationPlan
    }
  },
  {
    id: "structured-sql-workload",
    disposition: "regression-transition",
    transitionReason: "Generic hybrid and router patterns outrank the dedicated structured-query architecture.",
    input: { documentCount: 20000, fileTypes: ["api_json"], contentTraits: ["sql-structured"] },
    expected: {
      candidates: [
        { id: "hybrid-rag", score: 110, scaleFit: "within" },
        { id: "router-rag", score: 106, scaleFit: "within" },
        { id: "sql-structured-rag", score: 81, scaleFit: "within" },
        { id: "parent-child-rag", score: 58, scaleFit: "within" },
        { id: "long-context-rag", score: 58, scaleFit: "within" }
      ],
      excluded: ["naive-rag", "full-context-rag"],
      assumptions: defaultAssumptions,
      suggestedChunking: [
        "recursive",
        "parent-child",
        "document-aware",
        "table-aware",
        "image-aware",
        "hierarchical-chunking",
        "sentence-window",
        "contextual-headers"
      ],
      retrievalPlan: [
        "bm25",
        "dense-vector",
        "reciprocal-rank-fusion",
        "reranker",
        "metadata-filtered-retrieval",
        "query-decomposition",
        "self-query",
        "fielded-search"
      ],
      suggestedProcessors: ["api_json"],
      scaleBand: "small-business",
      embeddingPlan: defaultEmbeddingPlan,
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: standardEvaluationPlan
    }
  },
  {
    id: "multilingual-workload",
    disposition: "accepted-v0.1",
    input: {
      documentCount: 20000,
      fileTypes: ["html_markdown"],
      contentTraits: ["multilingual"],
      multilingual: true
    },
    expected: {
      candidates: [
        { id: "hybrid-rag", score: 79, scaleFit: "within" },
        { id: "rag-fusion", score: 79, scaleFit: "within" },
        { id: "router-rag", score: 75, scaleFit: "within" },
        { id: "parent-child-rag", score: 59, scaleFit: "within" },
        { id: "long-context-rag", score: 59, scaleFit: "within" }
      ],
      excluded: ["naive-rag", "full-context-rag"],
      assumptions: defaultAssumptions,
      suggestedChunking: [
        "recursive",
        "parent-child",
        "document-aware",
        "table-aware",
        "semantic-chunking",
        "image-aware",
        "hierarchical-chunking",
        "sentence-window"
      ],
      retrievalPlan: [
        "bm25",
        "dense-vector",
        "reciprocal-rank-fusion",
        "reranker",
        "multi-query",
        "query-expansion",
        "mmr",
        "metadata-filtered-retrieval"
      ],
      suggestedProcessors: ["html_markdown"],
      scaleBand: "small-business",
      embeddingPlan: [
        "dedicated-multilingual",
        "hosted-general-text",
        "hosted-large-api",
        "open-weight-llm-embedding",
        "binary-quantized"
      ],
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: standardEvaluationPlan
    }
  },
  {
    id: "web-scale-workload",
    disposition: "regression-transition",
    transitionReason: "Hard maximums leave only one pattern, preventing a layered web-scale architecture.",
    input: {
      documentCount: 10000001,
      fileTypes: ["html_markdown"],
      contentTraits: ["federated", "high-throughput"],
      queryVolume: 1000000,
      businessCritical: true
    },
    expected: {
      candidates: [{ id: "federated-rag", score: 84, scaleFit: "within" }],
      excluded: [
        "naive-rag",
        "hybrid-rag",
        "graph-rag",
        "parent-child-rag",
        "raptor",
        "colbert-rag",
        "agentic-rag",
        "multimodal-rag",
        "long-context-rag",
        "conversational-rag",
        "sql-structured-rag",
        "permissioned-rag",
        "freshness-aware-rag",
        "router-rag",
        "corrective-rag",
        "adaptive-rag",
        "self-rag",
        "cache-aware-rag",
        "contextual-retrieval-rag",
        "multi-hop-rag",
        "speculative-rag",
        "rag-fusion",
        "agentic-search-rag",
        "visual-document-rag",
        "full-context-rag",
        "agent-memory-rag",
        "deep-research-rag"
      ],
      assumptions: defaultAssumptions,
      suggestedChunking: ["document-aware", "table-aware", "sentence-window"],
      retrievalPlan: ["fielded-search", "metadata-filtered-retrieval", "reciprocal-rank-fusion", "ensemble-retrieval"],
      suggestedProcessors: ["html_markdown"],
      scaleBand: "web-scale",
      embeddingPlan: defaultEmbeddingPlan,
      vectorDatabasePlan: defaultVectorDatabasePlan,
      evaluationPlan: businessEvaluationPlan
    }
  }
];
