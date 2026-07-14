import { getVersionInfo } from "./knowledge.js";
import {
  implementationResolutionPolicy,
  renderImplementationResolutionPolicy
} from "./implementation-resolution.js";

export function getRagMcpInfo() {
  const version = getVersionInfo();
  return {
    schemaVersion: "0.1" as const,
    server: {
      name: "rag-decision-mcp",
      applicationVersion: version.appVersion,
      knowledgeVersion: version.knowledgeVersion,
      purpose: "Explain, compare, and design constraint-safe RAG implementations from a typed workload specification."
    },
    startHere: {
      instruction: "Call analyze_rag_specification first when requirements may be incomplete; call design_rag_implementation when the minimum workload fields are known.",
      minimumInformation: [
        "At least one corpus-scale signal: documentCount, totalPageCount, estimatedChunkCount, or totalTokens.",
        "security.aclStrategy, explicitly set to none when no document-level authorization is required."
      ],
      requirementSyntax: {
        required: { strength: "required", value: "The architecture must satisfy this value." },
        preferred: { strength: "preferred", value: "Optimize for this value when hard requirements remain satisfied." },
        context: { strength: "context", value: "Use this known value for scoring and configuration." },
        unknown: { strength: "unknown", reason: "State why the value is not yet known." }
      }
    },
    recommendedWorkflow: [
      { step: 1, tool: "rag_mcp_info", purpose: "Learn tool selection and the workload format." },
      { step: 2, tool: "analyze_rag_specification", purpose: "Normalize aliases and identify contradictions, missing inputs, and the highest-value follow-up questions." },
      { step: 3, tool: "design_rag_implementation", purpose: "Receive the complete recommendation: architecture, alternatives, selection reasoning, and configuration selections (chunking sizes, embedding family, vector-store shortlist, evaluation plan) with recorded derivation assumptions." },
      { step: 4, tool: "calling LLM", purpose: "Resolve every provider-neutral selection into a researched, constraint-compliant, pinned concrete implementation and freeze the rationale before evaluation." },
      { step: 5, tool: "visualize_rag_implementation", purpose: "Request system/query/deployment views, walkthroughs, and complete constraint-safe alternative designs." },
      { step: 6, tool: "build_rag_evaluation_plan", purpose: "Turn caller-supplied quality and operational targets into release gates and representative test slices." }
    ],
    toolSelection: [
      { tool: "analyze_rag_specification", useWhen: "You need to discover missing or contradictory requirements before selecting an architecture." },
      { tool: "design_rag_implementation", useWhen: "You want the primary end-to-end answer with concrete selections inline; the focused recommend_* selectors are for direct control or overriding derived inputs." },
      { tool: "visualize_rag_implementation", useWhen: "You want renderer-neutral architecture views, scenarios, Mermaid, or structural comparisons between complete options." },
      { tool: "recommend_chunking_configuration", useWhen: "You need focused chunk sizes, overlaps, boundaries, alternatives, and a validation experiment." },
      { tool: "recommend_embedding_configuration", useWhen: "You need provider-neutral embedding-family ranking by modality, language, locality, context, throughput, privacy, licensing, and storage; the calling LLM then resolves the family to an exact model." },
      { tool: "recommend_vector_store", useWhen: "You need vector-store hard filtering and ranking from actual vectors, dimensions, traffic, filters, deployment, availability, backup, and cost constraints." },
      { tool: "recommend_ingestion_pipeline", useWhen: "You need ingestion DAG, record contracts, versioned indexes, quality gates, and failure behavior." },
      { tool: "recommend_retrieval_stack", useWhen: "You need a compact selected retrieval-method list with traceable source components." },
      { tool: "build_rag_evaluation_plan", useWhen: "You need explicit release gates, monitors, test slices, experiments, and evaluation cadence." },
      { tool: "document_processing_guide", useWhen: "You need format-specific parsing and metadata guidance; canonical file-type IDs and reviewed aliases such as xlsx and .md are accepted." },
      { tool: "retrieval_improvement_plan", useWhen: "You need diagnostics and fixes for canonical symptom IDs or natural-language problem descriptions such as low recall, stale answers, table misses, or permission leakage." },
      { tool: "ingestion_pipeline_guide", useWhen: "You need the legacy combined processor, chunking, retrieval, and evaluation guide for formats supplied as canonical IDs or reviewed aliases." },
      { tool: "search_rag_knowledge", useWhen: "You need to explore curated concepts before supplying a complete workload." }
    ],
    implementationResolution: implementationResolutionPolicy,
    workloadFields: {
      corpusScale: [
        "documentCount", "totalPageCount", "minimumPagesPerDocument", "averagePagesPerDocument",
        "p95PagesPerDocument", "maximumPagesPerDocument", "estimatedChunkCount", "totalTokens",
        "averageDocumentTokens", "maximumDocumentTokens"
      ],
      content: ["formats", "modalities", "languages", "contentTraits", "contentMix", "queryTypes"],
      traffic: ["averageQps", "peakQps", "peakConcurrency", "dailyQueryCount"],
      latency: ["p50Ms", "p95Ms", "p99Ms", "timeoutMs", "streamingFirstTokenMs"],
      ingestion: ["createsPerHour", "updatesPerHour", "deletionsPerHour", "freshnessSlaMs", "deletionSlaMs"],
      security: ["tenancyModel", "tenantCount", "aclStrategy", "dataResidency", "piiClassification", "retentionDays", "auditRequired"],
      reliability: ["availabilityTargetPercent", "rpoMs", "rtoMs", "localOnly", "offlineRequired"],
      quality: ["retrieval", "groundedness", "citationCoverage", "abstentionAccuracy", "permissionLeakageRate"],
      operational: ["existingInfrastructure", "deploymentPreference", "teamCapabilities", "costSensitivity", "businessCritical"]
    },
    questionTemplate: [
      "Describe the corpus scale and page distribution.",
      "List formats, modalities, languages, content traits, and query types.",
      "State authorization, tenancy, residency, PII, retention, and audit requirements.",
      "State update/deletion rates and freshness/deletion SLAs.",
      "State traffic, concurrency, latency, availability, recovery, locality, deployment, and cost constraints.",
      "State measurable retrieval, groundedness, citation, abstention, and leakage targets.",
      "Ask for the recommended implementation, viable alternatives, why the winner was chosen, and how to validate it."
    ],
    examples: [
      {
        name: "minimum-valid-workload",
        tool: "design_rag_implementation",
        arguments: {
          workload: {
            corpus: { documentCount: { strength: "context", value: 5000 } },
            security: { aclStrategy: { strength: "required", value: "none" } }
          }
        }
      },
      {
        name: "page-distribution-and-permissions",
        tool: "design_rag_implementation",
        arguments: {
          workload: {
            corpus: {
              documentCount: { strength: "required", value: 25000 },
              totalPageCount: { strength: "context", value: 500000 },
              minimumPagesPerDocument: { strength: "context", value: 1 },
              averagePagesPerDocument: { strength: "context", value: 20 },
              p95PagesPerDocument: { strength: "context", value: 80 },
              maximumPagesPerDocument: { strength: "context", value: 1200 },
              formats: { strength: "required", value: ["pdf"] },
              modalities: { strength: "context", value: ["text", "table", "image"] },
              queryTypes: { strength: "context", value: ["fact-lookup", "cross-document-synthesis"] }
            },
            ingestion: {
              updatesPerHour: { strength: "required", value: 50 },
              freshnessSlaMs: { strength: "required", value: 300000 }
            },
            security: {
              aclStrategy: { strength: "required", value: "metadata-filter" },
              auditRequired: { strength: "required", value: true }
            },
            quality: {
              retrieval: { strength: "required", value: { metric: "recall-at-k", minimum: 0.9, k: 20 } },
              groundedness: { strength: "required", value: 0.95 },
              permissionLeakageRate: { strength: "required", value: 0 }
            }
          }
        }
      }
    ],
    commonMistakes: [
      "Sending raw values instead of wrapping them in { strength, value }.",
      "Omitting aclStrategy instead of explicitly declaring none.",
      "Using document count alone when page size or chunk volume varies materially.",
      "Calling a focused selector before architecture analysis and then treating it as an end-to-end design.",
      "Treating qualitative defaults as measured proof instead of running the returned validation experiments.",
      "Requesting concrete provider products without supplying deployment, privacy, availability, traffic, and cost constraints.",
      "Treating a provider-neutral family or capability as non-actionable instead of researching and pinning a concrete implementation."
    ],
    operationalLimits: {
      mcpToolCalls: "30 tools/call invocations per client per 60 seconds; initialization and discovery are excluded.",
      analyticsReads: "5 GET /analytics requests per client per 60 seconds.",
      privacy: "The server is public and read-only. Minimize sensitive workload descriptions; aggregate analytics never persist arguments, IPs, sessions, queries, or documents."
    }
  };
}

export function renderRagMcpInfoText(info: ReturnType<typeof getRagMcpInfo>): string {
  return [
    "# RAG Decision MCP usage guide",
    "",
    info.server.purpose,
    "",
    "## Start here",
    "",
    info.startHere.instruction,
    ...info.startHere.minimumInformation.map((item) => `- ${item}`),
    "",
    "Every workload value uses `{ strength: required|preferred|context, value: ... }` or `{ strength: unknown, reason: ... }`.",
    "",
    "## Recommended workflow",
    "",
    ...info.recommendedWorkflow.map(({ step, tool, purpose }) => `${step}. **${tool}** — ${purpose}`),
    "",
    ...renderImplementationResolutionPolicy(),
    "",
    "## Ask a complete question",
    "",
    ...info.questionTemplate.map((item) => `- ${item}`),
    "",
    "## Minimum example",
    "",
    "```json",
    JSON.stringify(info.examples[0], null, 2),
    "```",
    "",
    "The structuredContent contains the complete field reference, tool-selection guide, detailed example, common mistakes, and operational limits."
  ].join("\n");
}
