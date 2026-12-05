import type { CompositionalArchitecturePlan, PlannedComponent } from "../../schemas/architecture.js";
import type { designImplementationBlueprintFromAnalysis } from "../core/blueprint/index.js";
import type { buildCapabilitySelection } from "../core/capability-selection.js";
import type { buildSystemSelections } from "../core/selections.js";

// The compact design response keeps every decision and its reason, and drops the supporting
// detail (provenance, score dimensions, record schemas, threshold procedures) that makes the
// full response several times larger. Anything dropped is named in `omittedDetail` so a
// caller can fetch it with detailLevel "full" and the `include` filter.

type Blueprint = ReturnType<typeof designImplementationBlueprintFromAnalysis>;
type CapabilitySelection = ReturnType<typeof buildCapabilitySelection>;
type Selections = ReturnType<typeof buildSystemSelections>;

export interface FullDesignSections {
  architecture: CompositionalArchitecturePlan;
  blueprint: Blueprint;
  capabilitySelection: CapabilitySelection;
  selections: Selections;
}

export const compactSummaryHeadings: readonly string[] = [
  "## Recommended implementation",
  "## Feasibility warnings",
  "## Why this is the optimal eligible design",
  "## Selected configuration",
  "## Mandatory controls",
  "## Selected supporting components",
  "## Components considered and not selected",
  "## Request-time implementation path",
  "## Viable alternatives and why they ranked lower",
  "## Incompatible alternatives",
  "## Confidence and validation"
];

const omittedDetail = {
  architecture: "score dimensions per foundation, triggering requirements, and implementation consequences",
  blueprint: "architecture graph, ingestion DAG and record schemas, authorization, freshness, generation, caching, observability, deployment, and lifecycle",
  capabilitySelection: "preferred and prohibited capabilities, unsuitable families, constraints, artifact resolution, and success gates",
  selections: "chunking alternatives, embedding and vector-store score breakdowns, capacity notes, excluded stores, evaluation gates, thresholds, and test slices"
} as const;

export function compactDesignSections(full: FullDesignSections) {
  return {
    architecture: compactArchitecture(full.architecture),
    blueprint: compactBlueprint(full.blueprint),
    capabilitySelection: compactCapabilitySelection(full.capabilitySelection),
    selections: compactSelections(full.selections)
  };
}

export function compactOmittedDetail(sections: readonly (keyof typeof omittedDetail)[]) {
  return {
    howToFetch: "Call design_rag_implementation again with detailLevel \"full\" and include set to the section you need.",
    bySection: Object.fromEntries(sections.map((section) => [section, omittedDetail[section]]))
  };
}

// Keeps the decision sections of the full summary and replaces the rest with one pointer.
export function compactDesignSummary(summary: string): string {
  const sections: Array<{ heading: string; lines: string[] }> = [];
  for (const line of summary.split("\n")) {
    if (line.startsWith("## ")) sections.push({ heading: line, lines: [line] });
    else if (sections.length > 0) sections[sections.length - 1].lines.push(line);
  }
  const kept = sections.filter(({ heading }) => compactSummaryHeadings.includes(heading));
  const dropped = sections.filter(({ heading }) => !compactSummaryHeadings.includes(heading)).map(({ heading }) => heading.slice(3));
  const lines = kept.flatMap(({ lines: sectionLines }) => [...trimTrailingBlank(sectionLines), ""]);
  if (dropped.length > 0) {
    lines.push(
      "## Omitted at compact detail",
      "",
      `Request detailLevel "full" for: ${dropped.join("; ")}.`
    );
  }
  return lines.join("\n").trimEnd();
}

function compactArchitecture(architecture: CompositionalArchitecturePlan) {
  const component = ({ id, name, layer, reasons }: PlannedComponent) => ({ id, name, layer, reasons });
  return {
    selectedComponentIds: architecture.selectedComponentIds,
    mandatory: architecture.mandatory.map(component),
    recommended: architecture.recommended.map(component),
    optional: architecture.optional.map(component),
    rejected: architecture.rejected.map(component),
    chunkingPlan: architecture.chunkingPlan.map(({ id }) => id),
    retrievalPlan: architecture.retrievalPlan.map(({ id }) => id),
    foundationCandidates: architecture.candidateEvaluations.map(({ componentId, eligible, totalScore, exclusionReasons }) => ({
      componentId, eligible, ...(totalScore !== undefined ? { totalScore } : {}), ...(exclusionReasons.length > 0 ? { exclusionReasons } : {})
    })),
    confidence: {
      score: architecture.confidence.score,
      level: architecture.confidence.level,
      openQuestions: architecture.confidence.informationGains.map(({ question }) => question)
    }
  };
}

function compactBlueprint(blueprint: Blueprint) {
  return {
    retrievalStages: blueprint.retrieval.stages.map(({ order, id, action }) => ({ order, id, action })),
    ingestionSteps: blueprint.ingestion.dag.map(({ id }) => id),
    indexes: blueprint.indexes.map(({ id, purpose, recordType }) => ({ id, purpose, recordType })),
    openDecisions: blueprint.openDecisions.map(({ id, question, impact }) => ({ id, question, impact }))
  };
}

function compactCapabilitySelection(selection: CapabilitySelection) {
  return {
    schemaVersion: selection.schemaVersion,
    primaryIntent: selection.intentInference.primaryIntent,
    intentConfidence: selection.intentInference.confidence,
    requirements: selection.requirements.map(({ component, required, requiredCapabilities }) => ({ component, required, requiredCapabilities }))
  };
}

function compactSelections(selections: Selections) {
  const ranked = <T extends { id: string; name: string; score?: number }>(items: T[]) =>
    items.slice(0, 3).map(({ id, name, score }) => ({ id, name, ...(score !== undefined ? { score } : {}) }));
  const evaluation = selections.evaluation;
  return {
    ...(selections.chunking ? { chunking: selections.chunking.primary } : {}),
    ...(selections.embedding ? { embedding: ranked(selections.embedding.recommendations) } : {}),
    ...(selections.vectorStore
      ? { vectorStore: { recommendations: ranked(selections.vectorStore.recommendations), excludedCount: selections.vectorStore.excluded.length } }
      : {}),
    ...(evaluation
      ? {
          evaluation: {
            releaseGateCount: evaluation.releaseGates.length,
            advisoryGateCount: evaluation.advisoryGates.length,
            experiments: evaluation.experiments.map(({ id, decisionId }) => ({ id, decisionId }))
          }
        }
      : {}),
    omissions: selections.omissions
  };
}

function trimTrailingBlank(lines: string[]): string[] {
  const copy = [...lines];
  while (copy.length > 0 && copy[copy.length - 1].trim() === "") copy.pop();
  return copy;
}
