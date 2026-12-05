import { z } from "zod";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { WorkloadSpecificationSchema } from "../../schemas/workload.js";
import { EvaluationTargetsInputSchema } from "../../schemas/evaluation.js";
import { loadKnowledgeBase, getVersionInfo } from "../core/knowledge.js";
import { analyzeWorkloadSpecification } from "../core/specification.js";
import { composeArchitecture, composeArchitectureFromAnalysis } from "../core/planner/compose.js";
import { designImplementationBlueprint, designImplementationBlueprintFromAnalysis } from "../core/blueprint/index.js";
import { recommendChunkingConfiguration } from "../core/chunking.js";
import { recommendEmbeddingConfiguration } from "../core/embeddings.js";
import { recommendVectorStore } from "../core/vector-databases.js";
import { buildRagEvaluationPlan } from "../core/evaluation.js";
import { buildSystemSelections } from "../core/selections.js";
import { withContractReferences } from "../core/implementation-resolution.js";
import { readOnlyTool, structuredResult, toolTitle } from "./common.js";
import { summarizeImplementationDesign } from "./summarize-design.js";
import { compactDesignSections, compactDesignSummary, compactOmittedDetail } from "./compact-design.js";
import { buildCapabilitySelection, validateArtifactCompatibility } from "../core/capability-selection.js";
import { buildMetadataPrerequisites } from "../core/metadata-prerequisites.js";
import { ArtifactCandidateSchema, ComponentCapabilityRequirementSchema, } from "../../schemas/capabilities.js";

const VersionedOutputSchema = z.object({
  schemaVersion: z.literal("0.2"),
  knowledgeVersion: z.string(),
  applicationVersion: z.string(),
  result: z.unknown()
}).strict();

const workloadInput = { workload: WorkloadSpecificationSchema };
const resolutionDescription = "When the result identifies a family, capability, or strategy without an exact artifact, the calling LLM must research current candidates, select and pin a compliant implementation, and record the rationale before evaluation.";

export function registerV02Tools(server: McpServer): void {
  register(server, "analyze_rag_specification", "Normalize a RAG workload, infer task intent from ordinary-language descriptions and examples, and return contradictions, unknowns, or short plain-language clarification questions. feasibilityWarnings flags targets that are consistent but hard or impossible to meet or to demonstrate (latency left for generation, requests in flight, evaluation-set size for quality targets, recovery time against the downtime budget, sub-minute index updates), each with its basis, a suggestion and a citation; they never block a design.", workloadInput,
    ({ workload }) => analyzeWorkloadSpecification(workload, loadKnowledgeBase()),
    (result) => [
      result.canSelectArchitecture ? "Specification is complete enough for architecture selection." : `Specification needs ${result.clarificationQuestions.length} clarification(s).`,
      ...(result.feasibilityWarnings.length > 0
        ? [`${result.feasibilityWarnings.length} feasibility warning(s): ${result.feasibilityWarnings.map(({ message }) => message).join(" ")}`]
        : [])
    ].join(" "));

  // The human summary must describe the complete design even when the structured
  // response is filtered (capabilityComponents or include), so the full unfiltered
  // result is kept per response for the summarize step.
  const designSections = ["architecture", "blueprint", "capabilitySelection", "selections"] as const;
  const summarySources = new WeakMap<object, Parameters<typeof summarizeImplementationDesign>[0]>();
  register(server, "design_rag_implementation", "Compose a constraint-safe architecture and return a versioned component-capability selection contract plus an extensive LLM-readable rationale, blueprint, alternatives, processing, retrieval, generation, operations, and evaluation guidance. Targets that are hard or impossible to meet or demonstrate are returned in feasibilityWarnings and listed in the summary; they do not block the design.", {
    workload: WorkloadSpecificationSchema,
    capabilityComponents: z.array(z.string().min(1)).max(20).optional()
      .describe("Return full capability requirements only for these components; the rest are summarized in capabilitySelection.omittedComponents. Omit for all components inline."),
    include: z.array(z.enum(["architecture", "blueprint", "capabilitySelection", "selections"])).min(1).max(4).optional()
      .describe("Return only these result sections; dropped sections are listed in omittedSections and can be fetched with another call. Contracts and metadataPrerequisites are always included. Omit for the full response."),
    detailLevel: z.enum(["compact", "full"]).optional()
      .describe("compact (the default) returns every decision and its reason, and names what was left out in omittedDetail; full returns all supporting detail and is roughly seven times larger.")
  },
    ({ workload, capabilityComponents, include, detailLevel }) => {
      const kb = loadKnowledgeBase();
      const analysis = analyzeWorkloadSpecification(workload, kb);
      const architecture = composeArchitectureFromAnalysis(analysis, kb);
      const blueprint = designImplementationBlueprintFromAnalysis(analysis, architecture, kb);
      const capabilitySelection = buildCapabilitySelection(analysis, architecture, blueprint, kb);
      const requested = new Set(capabilityComponents ?? []);
      const kept = requested.size > 0
        ? capabilitySelection.requirements.filter(({ component }) => requested.has(component))
        : capabilitySelection.requirements;
      const filteredSelection = requested.size > 0 && kept.length > 0
        ? {
            ...capabilitySelection,
            requirements: kept,
            omittedComponents: capabilitySelection.requirements
              .filter(({ component }) => !requested.has(component))
              .map(({ component, required, requiredCapabilities }) => ({ component, required, requiredCapabilities }))
          }
        : capabilitySelection;
      const metadataPrerequisites = buildMetadataPrerequisites(analysis.taskIntentInference);
      // Like metadataPrerequisites, warnings are always returned, whatever sections or detail are requested.
      const feasibility = analysis.feasibilityWarnings.length > 0 ? { feasibilityWarnings: analysis.feasibilityWarnings } : {};
      const fullResponse = {
        architecture,
        blueprint,
        capabilitySelection: filteredSelection,
        selections: buildSystemSelections(workload, architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id)),
        ...(metadataPrerequisites ? { metadataPrerequisites } : {}),
        ...feasibility
      };
      const included = new Set(include ?? designSections);
      const compact = detailLevel !== "full";
      // Components named in capabilityComponents keep their full requirements at compact detail.
      const compactSections = compactDesignSections({ ...fullResponse, capabilitySelection });
      const sections = !compact
        ? fullResponse
        : requested.size > 0 && kept.length > 0
          ? { ...compactSections, capabilitySelection: filteredSelection }
          : compactSections;
      const detail = compact
        ? { detailLevel: "compact" as const, omittedDetail: compactOmittedDetail(designSections.filter((section) => included.has(section))) }
        : {};
      const response = include
        ? {
            ...detail,
            ...Object.fromEntries(designSections.filter((section) => included.has(section)).map((section) => [section, sections[section]])),
            omittedSections: designSections.filter((section) => !included.has(section)),
            ...(metadataPrerequisites ? { metadataPrerequisites } : {}),
            ...feasibility
          }
        : compact
          ? { ...detail, ...sections, ...(metadataPrerequisites ? { metadataPrerequisites } : {}), ...feasibility }
          : fullResponse;
      summarySources.set(response, { ...fullResponse, capabilitySelection });
      return response;
    },
    (result, { workload, detailLevel }) => {
      const summary = summarizeImplementationDesign(
        summarySources.get(result) ?? (result as Parameters<typeof summarizeImplementationDesign>[0]),
        workload,
        loadKnowledgeBase()
      );
      return detailLevel === "full" ? summary : compactDesignSummary(summary);
    });

  register(server, "recommend_retrieval_stack", "Recommend a compact retrieval stack from the compositional architecture planner.", workloadInput,
    ({ workload }) => {
      const kb = loadKnowledgeBase();
      const architecture = composeArchitecture(workload, kb);
      const ids = new Set(architecture.retrievalPlan.map(({ id }) => id));
      return {
        retrieval: architecture.retrievalPlan,
        methods: kb.retrievalMethods.filter(({ id }) => ids.has(id)).map(({ id, name, summary, confidence, citations }) => ({ id, name, summary, confidence, evidence: citations.slice(0, 2) })),
        sourceComponentIds: architecture.selectedComponentIds,
        confidence: architecture.confidence
      };
    }, (result) => `Recommended ${result.methods.length} retrieval method(s) with traceable source components.`);

  register(server, "recommend_ingestion_pipeline", "Generate the ingestion DAG, records, quality gates, and failure handling for a typed workload.", workloadInput,
    ({ workload }) => {
      const blueprint = designImplementationBlueprint(workload, loadKnowledgeBase());
      return { ingestion: blueprint.ingestion, indexes: blueprint.indexes, openDecisions: blueprint.openDecisions };
    }, (result) => `Generated an ingestion DAG with ${result.ingestion.dag.length} ordered steps.`);

  register(server, "recommend_chunking_configuration", "Recommend concrete chunk sizes, overlap, boundaries, metadata, alternatives, and a tuning experiment. averageDocumentTokens caps chunks at the typical document length and, above 8,000 tokens, favours parent-child chunking.", {
    formats: z.array(z.string()).optional(), modalities: z.array(z.string()).optional(),
    documentStructure: z.enum(["none", "weak", "headings", "pages", "hierarchical"]).optional(),
    averageDocumentTokens: z.number().nonnegative().optional(), maximumDocumentTokens: z.number().nonnegative().optional(),
    embeddingContextTokens: z.number().int().positive().optional(), generatorContextTokens: z.number().int().positive().optional(),
    modelContextTokens: z.number().int().positive().optional(), answerGranularity: z.enum(["fact", "paragraph", "section", "document"]).optional(),
    retrievalStrategy: z.array(z.string()).optional(), contentTraits: z.array(z.string()).optional()
  }, (input) => recommendChunkingConfiguration(input, loadKnowledgeBase()),
  (result) => `Recommended ${result.primary.id} at ${result.primary.childSizeTokens} tokens.`);

  register(server, "recommend_embedding_configuration", "Recommend an embedding family using modality, language, locality, throughput, licensing, storage, and cost requirements.", {
    modalities: z.array(z.string()).optional(), localOnly: z.boolean().optional(), multilingualRequired: z.boolean().optional(),
    languages: z.array(z.string()).optional(), maximumInputTokens: z.number().int().positive().optional(),
    throughputPriority: z.enum(["low", "medium", "high"]).optional(), privacyRequired: z.boolean().optional(),
    commercialUseRequired: z.boolean().optional(), storageSensitivity: z.enum(["low", "medium", "high"]).optional(),
    costSensitivity: z.enum(["low", "medium", "high"]).optional()
  }, ({ privacyRequired, maximumInputTokens, ...input }) => recommendEmbeddingConfiguration({
    ...input,
    // The tool's field names differ from the selector's; map them so none is silently ignored.
    ...(privacyRequired ? { privacy: "no-external-processing" as const } : {}),
    ...(maximumInputTokens !== undefined ? { maxInputTokens: maximumInputTokens } : {})
  }, loadKnowledgeBase()),
  (result) => `Recommended ${result.recommendations[0]?.id ?? "no embedding option"}.`);

  register(server, "recommend_vector_store", "Recommend vector stores using hard deployment and capability requirements before scored preferences. multiVector set to required excludes stores without reviewed multi-vector support; deploymentPreferred raises stores offering a preferred deployment without excluding others. A preferred capability earns half credit for partial support. Stores that share the top score are named in tieNote, ordered by how well established their catalog facts are, and separatingInputs lists the unstated inputs that would narrow the tie; eligible stores beyond the first five are listed in otherEligible.", {
    vectorCount: z.number().int().nonnegative().optional(), dimensions: z.number().int().positive().optional(),
    averageQps: z.number().nonnegative().optional(), peakQps: z.number().nonnegative().optional(), peakConcurrency: z.number().int().nonnegative().optional(),
    filterSelectivityPercent: z.number().min(0).max(100).optional(), tenantCount: z.number().int().nonnegative().optional(),
    replicationFactor: z.number().int().positive().optional(), availabilityTargetPercent: z.number().min(0).max(100).optional(),
    backupRequired: z.boolean().optional(), migrationRequired: z.boolean().optional(),
    metadataFiltering: z.enum(["required", "preferred", "not-needed"]).optional(), hybridSearch: z.enum(["required", "preferred", "not-needed"]).optional(),
    quantization: z.enum(["required", "preferred", "not-needed"]).optional(), multiVector: z.enum(["required", "preferred", "not-needed"]).optional(),
    deploymentRequired: z.array(z.enum(["local", "embedded", "server", "managed", "distributed"])).optional(),
    deploymentPreferred: z.array(z.enum(["local", "embedded", "server", "managed", "distributed"])).optional(),
    costSensitivity: z.enum(["low", "medium", "high"]).optional()
  }, (input) => recommendVectorStore(input, loadKnowledgeBase()),
  (result) => [
    `Recommended ${result.recommendations.length} eligible vector store(s).`,
    ...(result.tieNote ? [result.tieNote] : []),
    ...(result.otherEligible.length > 0 ? [`${result.otherEligible.length} more eligible store(s) are listed in otherEligible.`] : [])
  ].join(" "));

  register(server, "build_rag_evaluation_plan", "Build release gates, monitoring targets, representative slices, and removable design experiments.", {
    workload: WorkloadSpecificationSchema, targets: EvaluationTargetsInputSchema.optional()
  }, ({ workload, targets }) => buildRagEvaluationPlan(workload, loadKnowledgeBase(), targets),
  (result) => `Built ${result.releaseGates.length} release gate(s)${result.advisoryGates.length > 0 ? ` (${result.advisoryGates.length} default advisory gates supplied — no required targets)` : ""}, ${result.monitoringMetrics.length} monitor(s), and ${result.testSlices.length} test slices.`);

  register(server, "validate_component_artifact", "Validate a researched concrete artifact against one schema 1.0 component-capability requirement. Task objective and primary-source capability evidence are checked before language, hardware, performance, or convenience. A no-suitable-artifact-found resolution is valid.", {
    requirement: ComponentCapabilityRequirementSchema,
    candidate: z.union([ArtifactCandidateSchema, z.literal("no-suitable-artifact-found")])
  }, ({ requirement, candidate }) => validateArtifactCompatibility(requirement, candidate),
  (result) => result.resolution === "compatible"
    ? "The concrete artifact satisfies the supplied capability requirement with primary-source evidence."
    : result.resolution === "no-suitable-artifact-found"
      ? "No suitable artifact found is accepted; do not substitute a generic fallback."
      : `Artifact resolution is ${result.resolution}; review incompatibilities and evidence gaps in structuredContent.`);
}

function register<I extends Record<string, z.ZodTypeAny>, R>(
  server: McpServer, name: string, description: string, inputSchema: I,
  handler: (input: z.infer<z.ZodObject<I>>) => R,
  summarize: (result: R, input: z.infer<z.ZodObject<I>>) => string
): void {
  const registerTool = server.registerTool.bind(server) as unknown as (
    toolName: string,
    config: Record<string, unknown>,
    callback: (input: Record<string, unknown>) => Promise<CallToolResult>
  ) => unknown;
  registerTool(name, {
    title: toolTitle(name),
    description: `${description} ${resolutionDescription}`,
    inputSchema: z.object(inputSchema),
    outputSchema: z.object(VersionedOutputSchema.shape),
    annotations: readOnlyTool(toolTitle(name))
  }, async (input) => {
    const result = handler(input as z.infer<z.ZodObject<I>>);
    const resolvedResult = withContractReferences(result as object, { designReview: name === "design_rag_implementation" });
    const version = getVersionInfo();
    return structuredResult(summarize(result, input as z.infer<z.ZodObject<I>>), {
      schemaVersion: "0.2", knowledgeVersion: version.knowledgeVersion,
      applicationVersion: version.appVersion, result: resolvedResult
    });
  });
}
