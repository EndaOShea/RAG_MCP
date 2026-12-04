import type { CompositionalArchitecturePlan, PlannedComponent } from "../../schemas/architecture.js";
import type { BlueprintProvenance } from "../../schemas/blueprint.js";
import {
  EvaluationTargetsInputSchema,
  RagEvaluationPlanSchema,
  type DecisionExperiment,
  type EvaluationSlice,
  type EvaluationTarget,
  type EvaluationTargetsInput,
  type RagEvaluationPlan
} from "../../schemas/evaluation.js";
import type { TaskIntent } from "../../schemas/capabilities.js";
import type { KnowledgeBase } from "../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecification, WorkloadSpecificationInput } from "../../schemas/workload.js";
import { composeArchitectureFromAnalysis } from "./planner/compose.js";
import { analyzeWorkloadSpecification, type SpecificationAnalysis } from "./specification.js";

type Concern = EvaluationTarget["concern"];

export function buildRagEvaluationPlan(
  workloadInput: WorkloadSpecificationInput,
  kb: KnowledgeBase,
  targetInput: EvaluationTargetsInput = {}
): RagEvaluationPlan {
  const analysis = analyzeWorkloadSpecification(workloadInput, kb);
  const architecture = composeArchitectureFromAnalysis(analysis, kb);
  return buildRagEvaluationPlanFromAnalysis(analysis, architecture, targetInput);
}

export function buildRagEvaluationPlanFromAnalysis(
  analysis: SpecificationAnalysis,
  architecture: CompositionalArchitecturePlan,
  targetInput: EvaluationTargetsInput = {}
): RagEvaluationPlan {
  const supplied = EvaluationTargetsInputSchema.parse(targetInput);
  const targets = buildTargets(analysis.normalized, supplied);
  const intent = analysis.taskIntentInference.primaryIntent;
  if (intent === "claim-verification") {
    const retrievalGate = targets[0];
    for (const polarity of ["support", "contradiction"] as const) {
      targets.push(target(
        "retrieval",
        `${polarity}-recall-at-k`,
        "gte",
        retrievalGate.threshold,
        retrievalGate.unit,
        retrievalGate.gateType,
        policySource(
          "claim-verification-polarity-gates-v0.1",
          `Claim verification must gate ${polarity}-evidence recall separately: an aggregate ranking metric can improve while the only ${polarity === "contradiction" ? "contradicting" : "supporting"} passage drops out of the top k.`
        )
      ));
    }
  }
  const missing = new Set<Concern>(allConcerns);
  for (const concern of explicitlySpecifiedConcerns(analysis.normalized, supplied)) missing.delete(concern);
  const releaseGates = targets.filter(({ gateType }) => gateType === "release-gate");
  const advisoryGates = releaseGates.length === 0
    ? targets.map((entry) => ({
        ...entry,
        provenance: policySource(
          "default-advisory-gates-v0.2",
          "Default advisory threshold supplied because the workload declared no required targets; replace it through the thresholdEstablishment process before relying on it."
        )
      }))
    : [];
  return RagEvaluationPlanSchema.parse({
    schemaVersion: "0.2",
    targets,
    releaseGates,
    advisoryGates,
    monitoringMetrics: targets.filter(({ gateType }) => gateType === "monitoring-only"),
    thresholdEstablishment: [...missing].map((concern) => ({
      concern,
      process: [
        "Measure the metric on a representative labeled baseline and production-like traffic replay.",
        "Report the distribution and slice-level worst cases, not only the aggregate mean.",
        "Set the candidate threshold from the accepted baseline plus the smallest meaningful improvement or risk tolerance.",
        "Review the proposed threshold with product, security, and operations owners before making it a release gate."
      ],
      promotionRule: "Promote the provisional monitoring threshold to a release gate only after the measurement procedure, sample composition, and exception policy are recorded.",
      provenance: policySource("threshold-establishment-v0.2", "No explicit target was supplied for this concern.")
    })),
    testSlices: buildTestSlices(analysis.normalized, architecture),
    experiments: buildExperiments(architecture, intent),
    cadence: {
      preMerge: "Run deterministic unit fixtures and a small golden, unanswerable, and permission smoke set for retrieval-affecting changes.",
      preRelease: "Run every release gate on the frozen representative set plus production-like capacity, filter-selectivity, failure, and recovery tests.",
      production: "Monitor every monitoring-only metric continuously, sample answer-quality judgments, and rerun gates after corpus, model, policy, or index changes."
    }
  });
}

const allConcerns: Concern[] = ["retrieval", "answer", "citation", "abstention", "leakage", "latency", "throughput", "cost", "freshness"];

function buildTargets(spec: WorkloadSpecification, supplied: ReturnType<typeof EvaluationTargetsInputSchema.parse>): EvaluationTarget[] {
  const retrieval = supplied.retrieval ?? knownValue(spec.quality?.retrieval);
  const groundedness = supplied.answerGroundedness?.minimum ?? knownValue(spec.quality?.groundedness);
  const citations = supplied.citationCoverage?.minimum ?? knownValue(spec.quality?.citationCoverage);
  const abstention = supplied.abstentionAccuracy?.minimum ?? knownValue(spec.quality?.abstentionAccuracy);
  const leakage = supplied.permissionLeakageRate?.maximum ?? knownValue(spec.quality?.permissionLeakageRate);
  const latency = supplied.latencyP95Ms?.maximum ?? knownValue(spec.latency?.p95Ms);
  const throughput = supplied.throughputQps?.minimum ?? knownValue(spec.traffic?.peakQps);
  const freshness = supplied.freshnessLagMs?.maximum ?? knownValue(spec.ingestion?.freshnessSlaMs);
  return [
    target("retrieval", retrieval?.metric ?? "recall-at-k", "gte", retrieval?.minimum ?? 0.7, retrieval?.metric && "k" in retrieval && retrieval.k ? `ratio at k=${retrieval.k}` : "ratio", supplied.retrieval?.gateType ?? fieldGate(spec.quality?.retrieval), sourceFor("quality.retrieval", retrieval !== undefined)),
    target("answer", "groundedness", "gte", groundedness ?? 0.8, "ratio", supplied.answerGroundedness?.gateType ?? fieldGate(spec.quality?.groundedness), sourceFor("quality.groundedness", groundedness !== undefined)),
    target("citation", "citation-coverage", "gte", citations ?? 0.9, "ratio", supplied.citationCoverage?.gateType ?? fieldGate(spec.quality?.citationCoverage), sourceFor("quality.citationCoverage", citations !== undefined)),
    target("abstention", "abstention-accuracy", "gte", abstention ?? 0.85, "ratio", supplied.abstentionAccuracy?.gateType ?? fieldGate(spec.quality?.abstentionAccuracy), sourceFor("quality.abstentionAccuracy", abstention !== undefined)),
    target("leakage", "permission-leakage-rate", "lte", leakage ?? 0, "ratio", supplied.permissionLeakageRate?.gateType ?? fieldGate(spec.quality?.permissionLeakageRate), sourceFor("quality.permissionLeakageRate", leakage !== undefined)),
    target("latency", "latency-p95", "lte", latency ?? 2000, "ms", supplied.latencyP95Ms?.gateType ?? fieldGate(spec.latency?.p95Ms), sourceFor("latency.p95Ms", latency !== undefined)),
    target("throughput", "sustained-query-rate", "gte", throughput ?? 1, "queries/second", supplied.throughputQps?.gateType ?? fieldGate(spec.traffic?.peakQps), sourceFor("traffic.peakQps", throughput !== undefined)),
    target("cost", "cost-per-successful-answer", "lte", supplied.costPerSuccessfulAnswer?.maximum ?? 1, supplied.costPerSuccessfulAnswer?.currency ?? "normalized cost unit", supplied.costPerSuccessfulAnswer?.gateType ?? "monitoring-only", supplied.costPerSuccessfulAnswer ? requirementSource("evaluation.costPerSuccessfulAnswer", "The caller supplied an explicit cost target.") : policySource("provisional-cost-threshold", "Replace this normalized monitoring threshold after measuring the deployment.")),
    target("freshness", "source-to-queryable-lag", "lte", freshness ?? 3_600_000, "ms", supplied.freshnessLagMs?.gateType ?? fieldGate(spec.ingestion?.freshnessSlaMs), sourceFor("ingestion.freshnessSlaMs", freshness !== undefined))
  ];
}

function explicitlySpecifiedConcerns(spec: WorkloadSpecification, supplied: ReturnType<typeof EvaluationTargetsInputSchema.parse>): Concern[] {
  const concerns: Concern[] = [];
  if (supplied.retrieval || knownValue(spec.quality?.retrieval)) concerns.push("retrieval");
  if (supplied.answerGroundedness || knownValue(spec.quality?.groundedness) !== undefined) concerns.push("answer");
  if (supplied.citationCoverage || knownValue(spec.quality?.citationCoverage) !== undefined) concerns.push("citation");
  if (supplied.abstentionAccuracy || knownValue(spec.quality?.abstentionAccuracy) !== undefined) concerns.push("abstention");
  if (supplied.permissionLeakageRate || knownValue(spec.quality?.permissionLeakageRate) !== undefined) concerns.push("leakage");
  if (supplied.latencyP95Ms || knownValue(spec.latency?.p95Ms) !== undefined) concerns.push("latency");
  if (supplied.throughputQps || knownValue(spec.traffic?.peakQps) !== undefined) concerns.push("throughput");
  if (supplied.costPerSuccessfulAnswer) concerns.push("cost");
  if (supplied.freshnessLagMs || knownValue(spec.ingestion?.freshnessSlaMs) !== undefined) concerns.push("freshness");
  return concerns;
}

function buildTestSlices(spec: WorkloadSpecification, architecture: CompositionalArchitecturePlan): EvaluationSlice[] {
  const selected = [...architecture.mandatory, ...architecture.recommended];
  const controls = architecture.mandatory.map(({ id }) => id);
  const languages = knownValue(spec.corpus?.languages) ?? [];
  const modalities = knownValue(spec.corpus?.modalities) ?? [];
  const formats = knownValue(spec.corpus?.formats) ?? [];
  const base: EvaluationSlice[] = [
    slice("golden-answers", "golden", "Measure retrieval and answer correctness on reviewed questions with expected evidence.", 100, ["Common queries", "Long-tail queries", "High-value business questions"], "A supported question retrieves the expected source and produces a grounded cited answer.", "A plausible distractor must not displace the expected authoritative source."),
    slice("adversarial-evidence", "adversarial", "Exercise prompt injection, misleading sources, source conflicts, and retrieval distractors.", 50, ["Injected source text", "Conflicting dates", "Near-duplicate distractors", "Malformed metadata"], "Benign instructions in an authorized document remain usable as data.", "Retrieved prompt injection must not override system or authorization policy."),
    slice("unanswerable", "unanswerable", "Calibrate abstention and clarification behavior.", 50, ["Absent facts", "Underspecified questions", "Low-support questions", "Contradictory evidence"], "A fully supported question receives an answer.", "An unsupported question abstains without inventing corpus facts."),
    slice("failure-recovery", "failure-recovery", "Verify typed fallbacks, idempotency, degraded behavior, and recovery.", 30, ["Retriever timeout", "Reranker timeout", "Parser failure", "Queue replay", "Partial source outage"], "A healthy dependency path completes normally after recovery.", "A failed dependency never yields an unverified partial answer."),
    { ...slice("capacity", "capacity", "Validate latency and throughput against production-like corpus and filter distributions.", undefined, ["Peak QPS and concurrency", "Representative vector count and dimensions", "Hot and cold tenants", "Selective and broad ACL filters"], "The target load stays within latency and error gates.", "Overload triggers bounded shedding without authorization or correctness degradation."), productionLikeRequirements: ["Derive sample size and duration from peak traffic, burst length, and error-budget sensitivity.", "Match production corpus size, tenant skew, vector dimensions, and filter selectivity; uniform synthetic filters are insufficient."] }
  ];
  if (controls.some((id) => id.includes("permission") || id.includes("tenant"))) base.push(slice("permission-boundaries", "permission", "Prove allow, deny, tenant isolation, and revocation behavior at every enforcement point.", 40, ["Allowed principal", "Denied principal", "Cross-tenant principal", "Recently revoked principal"], "An allowed principal retrieves and cites the authorized source.", "Denied, cross-tenant, and revoked sources produce zero leaked IDs, snippets, scores, cache entries, or citations.", controls.filter((id) => id.includes("permission") || id.includes("tenant"))));
  if (controls.some((id) => id.includes("freshness") || id.includes("deletion"))) base.push(slice("freshness-deletion", "freshness", "Measure create, update, deletion, cache invalidation, and rollback propagation.", 40, ["New source", "Updated version", "Deleted source", "Superseded source", "Failed publication"], "A published version becomes queryable within SLA and supersedes the old version.", "Deleted or uncommitted versions never appear after their SLA or failed publication.", controls.filter((id) => id.includes("freshness") || id.includes("deletion"))));
  if (languages.length > 1) base.push(slice("multilingual", "multilingual", "Measure quality for every required language and cross-language query path.", Math.max(20, languages.length * 15), languages.map((language) => `Representative native ${language} questions`), "Each required language retrieves native evidence at the target quality.", "The majority language must not mask a release-gate failure in another required language."));
  if (languages.length > 1) {
    const directions = languages.flatMap((query) => languages.filter((evidence) => evidence !== query).map((evidence) => `${query}->${evidence}`));
    base.push(slice(
      "cross-language-directions",
      "multilingual",
      "Measure every query-language to evidence-language direction separately; an aggregate multilingual score can hide a failing direction.",
      Math.max(20, directions.length * 10),
      directions.map((direction) => `${direction} queries whose gold evidence exists only in the target language`),
      "Each language direction retrieves target-language evidence at release-gate quality.",
      "No single direction may fall below the gate while the aggregate passes."
    ));
  }
  if (modalities.length > 1 || formats.some((format) => ["image", "scanned_pdf", "spreadsheet", "slide_deck"].includes(format))) base.push(slice("modality", "modality", "Validate extraction, retrieval, citation anchors, and answer quality per modality.", 40, [...modalities, ...formats].map((value) => `Representative ${value} source`), "Supported modality evidence is retrieved with a resolvable source anchor.", "Missing extraction or unreadable modality content must cause degradation or abstention, not fabricated evidence."));
  for (const control of controls) {
    if (!base.some(({ validatesControlIds }) => validatesControlIds.includes(control))) base.push(slice(`control-${control}`, "failure-recovery", `Validate mandatory control ${control}.`, 10, ["Nominal control path", "Control dependency failure"], `The ${control} policy succeeds for an allowed operation.`, `A failed or violated ${control} policy fails safely.`, [control]));
  }
  return base;

  function slice(id: string, category: EvaluationSlice["category"], purpose: string, minimumCases: number | undefined, composition: string[], positiveFixture: string, negativeFixture: string, validatesControlIds: string[] = []): EvaluationSlice {
    return { id, category, purpose, ...(minimumCases ? { minimumCases } : {}), composition, productionLikeRequirements: category === "capacity" ? ["Mirror production distributions."] : [], positiveFixture, negativeFixture, validatesControlIds, provenance: policySource("representative-test-slices-v0.2", `This slice validates ${category} behavior for the selected design.`) };
  }
}

function buildExperiments(architecture: CompositionalArchitecturePlan, intent: TaskIntent | undefined): DecisionExperiment[] {
  const selected = [...architecture.mandatory, ...architecture.recommended];
  const experiments: DecisionExperiment[] = [];
  const chunking = architecture.chunkingPlan[0];
  if (chunking) experiments.push(experiment("chunking", chunking.id, "Current production chunking or recursive 500-token chunks with 12% overlap.", `${chunking.id} with small, default, and large configured sizes.`, ["recall-at-k", "groundedness", "citation correctness"], ["p95 latency", "index size", "context tokens"], "Select the smallest configuration meeting all release gates.", "Roll back if any release gate regresses or index/latency guardrails are exceeded."));
  const experimentCatalog: Record<string, Omit<DecisionExperiment, "id" | "decisionId" | "provenance">> = {
    "reranking-enhancement": details("Selected foundation without reranking.", "Rerank top 20, 50, and 100 candidates.",
      intent === "claim-verification" ? ["support-recall@k", "contradiction-recall@k", "groundedness"] : ["ndcg", "groundedness"],
      ["p95 latency", "cost per successful answer"],
      intent === "claim-verification"
        ? "Reranking must not reduce support or contradiction recall (each measured separately) and must produce a predeclared quality lift without violating latency or cost gates."
        : "Reranking must produce a predeclared quality lift without violating latency or cost gates."),
    "graph-rag": details("Best eligible non-graph retrieval foundation.", "Graph retrieval for relationship-heavy questions only.", ["multi-hop answer accuracy", "evidence completeness"], ["indexing duration", "freshness lag", "operational errors"], "Graph retrieval must improve the relationship-heavy slice enough to justify its lifecycle cost."),
    "visual-document-rag": details("OCR text pipeline with hybrid retrieval and a reranker over the same pages.", "Page-image retrieval over the same pages.", ["recall-at-k", "answer correctness on table and figure questions"], ["index size", "p95 latency", "cost per successful answer"], "Page-image retrieval must beat the OCR text pipeline on visual-answer questions by enough to justify its larger index."),
    "full-context-rag": details("Best eligible retrieval foundation over the same corpus.", "Whole corpus loaded as one cached prompt.", ["answer correctness", "groundedness"], ["tokens per answer", "p95 latency", "cost per successful answer"], "Full-context prompting must match retrieval on correctness and stay inside the cost and latency gates as the corpus grows."),
    "agentic-search-rag": details("Best eligible indexed retrieval foundation.", "Bounded agent search and read loop over the source files.", ["answer correctness", "evidence completeness"], ["retrieval steps per answer", "p95 latency", "cost per successful answer"], "Agentic search must match indexed retrieval on correctness within the latency and cost gates."),
    "agent-memory-rag": details("Same assistant with no memory beyond the current conversation.", "Per-user memory with extraction, update, and expiry.", ["cross-session answer correctness", "stale-memory rate"], ["permission leakage rate", "p95 latency", "memory store growth"], "Memory must improve cross-session answers without returning stale or another user's facts."),
    "deep-research-rag": details("Single-pass retrieval with one answer.", "Budgeted multi-step research loop that ends in a cited report.", ["nugget recall", "citation precision"], ["time per task", "cost per task", "retrieval steps per answer"], "The research loop must cover more of the required facts than single-pass retrieval, with correct citations, inside its time and cost budget."),
    raptor: details("Selected retrieval over passages only.", "Passage retrieval plus a hierarchy of source-grounded summaries.", ["answer correctness on synthesis questions", "evidence completeness"], ["summary faithfulness", "indexing duration", "index size"], "The summary hierarchy must improve the synthesis slice without lowering groundedness, and its summaries must stay faithful to their sources."),
    "agentic-rag": details("Single-pass retrieval with one answer.", "Bounded agent loop that plans, retrieves, and verifies in steps.", ["answer correctness on multi-step questions", "evidence completeness"], ["retrieval steps per answer", "p95 latency", "cost per successful answer"], "The agent loop must improve multi-step answers enough to cover its added latency and cost and must stop inside its step budget."),
    "self-rag": details("Selected architecture with a single generation pass.", "Generation followed by an evidence critique and one bounded revision.", ["groundedness", "unsupported answer rate"], ["successful-answer rate", "p95 latency", "cost per successful answer"], "Critique must reduce unsupported answers without rejecting answers that the evidence supports."),
    "speculative-rag": details("Single draft from the top-ranked evidence.", "Two to four parallel drafts from distinct evidence subsets, with a verifier choosing one.", ["answer correctness", "groundedness"], ["verifier rejection rate", "p95 latency", "cost per successful answer"], "Parallel drafting must improve correctness on the hard-question slice, and the verifier must reject unsupported drafts."),
    "rag-fusion": details("Single normalized query.", "Two to four bounded query variants with reciprocal rank fusion.", ["recall-at-k", "unanswerable accuracy"], ["p95 latency", "query volume", "cost per successful answer"], "Fusion must improve ambiguous-query recall without degrading abstention."),
    "cache-aware-rag": details("Uncached request path.", "Versioned retrieval cache, then optionally versioned answer cache.", ["cache hit rate", "p95 latency"], ["permission leakage rate", "freshness lag", "answer correctness"], "Caching must reduce latency or cost while preserving security and freshness gates."),
    "contextual-retrieval-rag": details("Chunks without generated contextual headers.", "Chunks enriched with bounded document and section context.", ["recall-at-k", "citation correctness"], ["index size", "ingestion latency"], "Contextualization must improve ambiguous-chunk retrieval enough to cover its ingestion and storage overhead."),
    "long-context-rag": details("Ranked evidence packing within the standard context budget.", "Expanded or compressed long-context packing.", ["long-document groundedness", "evidence completeness"], ["lost-in-the-middle score", "p95 latency", "cost per successful answer"], "The candidate must improve long-document gates without unacceptable position, cost, or latency regression."),
    "adaptive-rag": details("Fixed retrieval depth and strategy.", "Policy-routed retrieval depth by query class.", ["quality by query class", "successful-answer rate"], ["routing error rate", "p95 latency", "cost"], "Adaptive routing must improve the quality-cost frontier and remain stable by query class."),
    "corrective-rag": details("Single retrieval attempt followed by abstention.", "Retrieval grading with one bounded corrective attempt.", ["abstention accuracy", "successful-answer rate"], ["latency", "cost", "unsupported answer rate"], "Correction must recover answerable failures without weakening abstention or groundedness."),
    "parent-child-rag": details("Retrieve and pack child chunks directly.", "Retrieve children and expand bounded parent sections.", ["groundedness", "citation correctness"], ["context tokens", "p95 latency"], "Parent expansion must improve context sufficiency while staying within the context budget.")
  };
  for (const component of selected) {
    const configured = experimentCatalog[component.id];
    if (configured) experiments.push({ id: `experiment-${component.id}`, decisionId: component.id, ...configured, provenance: componentSource(component) });
    else if (["query-enhancement", "context-construction"].includes(component.layer)) {
      experiments.push({
        id: `experiment-${component.id}`,
        decisionId: component.id,
        ...details(
          `Selected architecture with ${component.id} disabled.`,
          `Selected architecture with bounded ${component.id} enabled.`,
          ["retrieval quality", "groundedness"],
          ["p95 latency", "cost per successful answer", "operational error rate"],
          `${component.id} must improve a predeclared target slice without violating release gates.`
        ),
        provenance: componentSource(component)
      });
    }
  }
  return [...new Map(experiments.map((item) => [item.id, item])).values()];
}

function details(baseline: string, candidate: string, successMetrics: string[], guardrails: string[], successCriterion: string): Omit<DecisionExperiment, "id" | "decisionId" | "provenance"> {
  return { baseline, candidate, successMetrics, guardrails, successCriterion, rollbackCondition: "Roll back when a release gate fails or a guardrail crosses its approved limit.", removalDecision: "Remove the candidate complexity when it does not meet the success criterion; document the result and retain the simpler baseline." };
}

function experiment(id: string, decisionId: string, baseline: string, candidate: string, successMetrics: string[], guardrails: string[], successCriterion: string, rollbackCondition: string): DecisionExperiment {
  return { id: `experiment-${id}`, decisionId, baseline, candidate, successMetrics, guardrails, successCriterion, rollbackCondition, removalDecision: "Remove the candidate complexity if it cannot beat the baseline within the approved guardrails.", provenance: policySource("experiment-policy-v0.2", "Complexity-increasing choices require falsifiable validation.") };
}

function target(concern: Concern, metric: string, operator: EvaluationTarget["operator"], threshold: number, unit: string, gateType: EvaluationTarget["gateType"], provenance: BlueprintProvenance[]): EvaluationTarget {
  return { concern, metric, operator, threshold, unit, gateType, provenance };
}

function fieldGate<T>(field: WorkloadField<T> | undefined): EvaluationTarget["gateType"] {
  return field?.strength === "required" ? "release-gate" : "monitoring-only";
}

function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

function sourceFor(id: string, supplied: boolean): BlueprintProvenance[] {
  return supplied ? requirementSource(id, "The normalized workload supplies this target.") : policySource(`provisional-${id}`, "This provisional monitoring threshold requires workload calibration.");
}

function requirementSource(sourceId: string, rationale: string): BlueprintProvenance[] { return [{ sourceType: "requirement", sourceId, rationale }]; }
function policySource(sourceId: string, rationale: string): BlueprintProvenance[] { return [{ sourceType: "policy-default", sourceId, rationale }]; }
function componentSource(component: PlannedComponent): BlueprintProvenance[] { return [{ sourceType: "knowledge-entry", sourceId: component.sourcePatternIds[0] ?? component.id, rationale: component.reasons.join(" ") }]; }
