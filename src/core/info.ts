import { getVersionInfo } from "./knowledge.js";
import {
  implementationResolutionPolicy,
  renderImplementationResolutionPolicy
} from "./implementation-resolution.js";
import { designReviewContract } from "./design-review.js";

export function getRagMcpInfo() {
  const version = getVersionInfo();
  return {
    schemaVersion: "0.1" as const,
    server: {
      name: "rag-decision-mcp",
      applicationVersion: version.appVersion,
      knowledgeVersion: version.knowledgeVersion,
      purpose: "Infer ordinary-language RAG task intent and design constraint-safe implementations with versioned component-capability requirements."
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
      { step: 2, tool: "analyze_rag_specification", purpose: "Normalize aliases and identify contradictions, missing inputs, the highest-value follow-up questions, and feasibilityWarnings for targets that are hard or impossible to meet or demonstrate." },
      { step: 3, tool: "design_rag_implementation", purpose: "Receive the complete recommendation: architecture, alternatives, selection reasoning, and configuration selections (chunking sizes, embedding family, vector-store shortlist, evaluation plan) with recorded derivation assumptions." },
      { step: 4, tool: "calling LLM", purpose: "Resolve every provider-neutral selection into a researched, constraint-compliant, pinned concrete implementation and freeze the rationale before evaluation." },
      { step: 5, tool: "calling LLM", purpose: "Adversarially review the resolved design against the designReview rubric (returned with design_rag_implementation; full contract via get_rag_section section behavioralContracts) and record a finding or explicit pass per item before freezing." },
      { step: 6, tool: "validate_component_artifact", purpose: "Check each researched artifact against its exact component requirement, including task objective and primary-source evidence." },
      { step: 7, tool: "visualize_rag_implementation", purpose: "Request system/query/deployment views, walkthroughs, and complete constraint-safe alternative designs." },
      { step: 8, tool: "build_rag_evaluation_plan", purpose: "Turn caller-supplied quality and operational targets into release gates and representative test slices." }
    ],
    toolSelection: [
      { tool: "analyze_rag_specification", useWhen: "You need to discover missing or contradictory requirements, or targets that are hard to meet or demonstrate (feasibilityWarnings), before selecting an architecture." },
      { tool: "design_rag_implementation", useWhen: "You want the primary end-to-end answer with concrete selections inline; the focused recommend_* selectors are for direct control or overriding derived inputs." },
      { tool: "visualize_rag_implementation", useWhen: "You want renderer-neutral architecture views, scenarios, Mermaid, or structural comparisons between complete options." },
      { tool: "recommend_chunking_configuration", useWhen: "You need focused chunk sizes, overlaps, boundaries, alternatives, and a validation experiment; averageDocumentTokens caps chunks at the typical document length and favours parent-child chunking above 8,000 tokens." },
      { tool: "recommend_embedding_configuration", useWhen: "You need provider-neutral embedding-family ranking by modality, language, locality, context, throughput, privacy, licensing, storage, and cost; the calling LLM then resolves the family to an exact model." },
      { tool: "recommend_vector_store", useWhen: "You need vector-store hard filtering and ranking from actual vectors, dimensions, traffic, filters, deployment, availability, backup, and cost constraints, plus required multi-vector support and preferred deployments; stores sharing the top score are named in tieNote, separatingInputs lists the unstated inputs that would narrow a tie, and further eligible stores are listed in otherEligible." },
      { tool: "recommend_ingestion_pipeline", useWhen: "You need ingestion DAG, record contracts, versioned indexes, quality gates, and failure behavior." },
      { tool: "recommend_retrieval_stack", useWhen: "You need a compact selected retrieval-method list with traceable source components." },
      { tool: "build_rag_evaluation_plan", useWhen: "You need explicit release gates, monitors, test slices, experiments, and evaluation cadence." },
      { tool: "validate_component_artifact", useWhen: "The calling LLM has researched an exact artifact and must validate its capabilities, objective, evidence, constraints, version, and revision—or record no suitable artifact found." },
      { tool: "document_processing_guide", useWhen: "You need format-specific parsing and metadata guidance; canonical file-type IDs and reviewed aliases such as xlsx and .md are accepted, and formats with no guidance are listed in unmatchedFormats." },
      { tool: "retrieval_improvement_plan", useWhen: "You need diagnostics and fixes for canonical symptom IDs or natural-language problem descriptions such as low recall, stale answers, table misses, or permission leakage; symptoms that match no guide are listed in unmatchedSymptoms." },
      { tool: "ingestion_pipeline_guide", useWhen: "You need the legacy combined processor, chunking, retrieval, and evaluation guide for formats supplied as canonical IDs or reviewed aliases." },
      { tool: "search_rag_knowledge", useWhen: "You need to explore curated concepts before supplying a complete workload." }
    ],
    implementationResolution: implementationResolutionPolicy,
    designReview: designReviewContract,
    capabilityContract: {
      schemaVersion: "1.0",
      instruction: "Describe what a useful result should do in task.description and give representative task.examples. Do not choose model families or technical capability labels.",
      clarificationPolicy: "When a high-impact relationship is ambiguous, the MCP asks whether a useful result should answer, support, contradict, oppose, match exactly, or simply discuss the query. It never asks the user to choose a model family.",
      responsePath: "design_rag_implementation.result.capabilitySelection",
      onDemand: "Pass capabilityComponents: [\"reranker\", …] to design_rag_implementation to fetch a subset of full component requirements; the rest return as summaries under capabilitySelection.omittedComponents. Pass include: [\"architecture\", …] to return only the named result sections; dropped sections are listed in omittedSections and fetchable with another call. The response is compact by default (every decision and its reason, with what was left out named in omittedDetail); pass detailLevel: \"full\" for all supporting detail.",
      resolution: "The calling LLM must reject candidates without primary-source evidence for every required capability and may return no suitable artifact found."
    },
    workloadFields: {
      task: ["description", "examples"],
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
      "Describe in ordinary language what a useful retrieved result should accomplish and give representative examples.",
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
        name: "ordinary-language-counterargument",
        tool: "design_rag_implementation",
        arguments: {
          workload: {
            task: {
              description: { strength: "required", value: "Retrieve the best counterargument addressing the same issue from an opposing stance." },
              examples: { strength: "context", value: ["Find the best opposing argument."] }
            },
            corpus: {
              documentCount: { strength: "context", value: 5000 },
              languages: { strength: "required", value: ["en"] }
            },
            security: { aclStrategy: { strength: "required", value: "none" } },
            reliability: { localOnly: { strength: "required", value: true } },
            operational: { existingInfrastructure: { strength: "context", value: ["cpu"] } }
          }
        }
      },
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
      "Asking the user to choose a cross-encoder, NLI model, embedding architecture, or another technical family instead of inferring intent from ordinary language.",
      "Treating language, hardware fit, popularity, or generic benchmark strength as evidence of task compatibility.",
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
    "Describe the task in ordinary language under `task.description`; representative strings may be supplied under `task.examples`. The server infers technical intent labels internally.",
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
