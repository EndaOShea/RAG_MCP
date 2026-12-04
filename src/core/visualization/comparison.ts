import type { BlueprintProvenance } from "../../../schemas/blueprint.js";
import type { DecisionExperiment } from "../../../schemas/evaluation.js";
import type {
  VisualComparison,
  VisualComparisonChange,
  VisualGraph,
  VisualTradeOff,
  VisualValidationExperiment
} from "../../../schemas/visualization.js";
import type { ArchitectureOption } from "../planner/options.js";
import type { VisualizationContext } from "./shared.js";

export interface VisualizedArchitectureOption {
  option: ArchitectureOption;
  context: VisualizationContext;
  graph: VisualGraph;
}

const subjectOrder = ["node", "edge", "group", "property"] as const;
const changeOrder = ["unchanged", "changed", "added", "removed"] as const;

export function buildVisualComparisons(options: VisualizedArchitectureOption[]): VisualComparison[] {
  const recommended = options.find(({ option }) => option.role === "recommended");
  if (!recommended) return [];
  return options.filter(({ option }) => option.role !== "recommended").map((candidate) =>
    candidate.option.role === "simpler-baseline"
      ? compareOptions(candidate, recommended)
      : compareOptions(recommended, candidate)
  );
}

export function visualExperiments(experiments: DecisionExperiment[]): VisualValidationExperiment[] {
  return experiments.slice(0, 20).map((experiment) => ({
    id: `visual-${experiment.id}`,
    label: `Validate ${experiment.decisionId}`,
    hypothesis: experiment.candidate,
    method: `Baseline: ${experiment.baseline} Candidate: ${experiment.candidate} Success metrics: ${experiment.successMetrics.join(", ")}. Guardrails: ${experiment.guardrails.join(", ")}. Rollback: ${experiment.rollbackCondition}`,
    successCriterion: `${experiment.successCriterion} Removal decision: ${experiment.removalDecision}`,
    provenance: experiment.provenance
  }));
}

export function optionTradeOffs(
  option: VisualizedArchitectureOption,
  recommended: VisualizedArchitectureOption
): VisualTradeOff[] {
  if (option.option.role === "recommended") return dimensionTradeOffs(recommended, recommended);
  return dimensionTradeOffs(recommended, option);
}

function compareOptions(from: VisualizedArchitectureOption, to: VisualizedArchitectureOption): VisualComparison {
  const provenance = comparisonProvenance(from, to);
  const changes = structuralChanges(from, to, provenance);
  const experiments = relevantExperiments(from, to);
  return {
    id: `comparison:${roleToken(from.option.role)}-to-${roleToken(to.option.role)}`,
    fromAlternativeId: from.option.id,
    toAlternativeId: to.option.id,
    label: `${roleLabel(from.option.role)} to ${roleLabel(to.option.role)}`,
    summary: `${changes.filter(({ change }) => change === "added").length} added, ${changes.filter(({ change }) => change === "removed").length} removed, ${changes.filter(({ change }) => change === "changed").length} changed, and ${changes.filter(({ change }) => change === "unchanged").length} invariant structural subjects.`,
    changes,
    tradeOffs: dimensionTradeOffs(from, to),
    validationExperiments: experiments,
    provenance
  };
}

function structuralChanges(
  from: VisualizedArchitectureOption,
  to: VisualizedArchitectureOption,
  fallbackProvenance: BlueprintProvenance[]
): VisualComparisonChange[] {
  const changes: VisualComparisonChange[] = [];
  for (const subjectKind of subjectOrder) {
    const fromSubjects = subjects(from.graph, subjectKind);
    const toSubjects = subjects(to.graph, subjectKind);
    const ids = [...new Set([...fromSubjects.keys(), ...toSubjects.keys()])].sort();
    for (const id of ids) {
      const before = fromSubjects.get(id);
      const after = toSubjects.get(id);
      const change = before === undefined ? "added" : after === undefined ? "removed" : stable(before) === stable(after) ? "unchanged" : "changed";
      const subject = after ?? before;
      const invariantControl = change === "unchanged" && subjectKind === "node" && id.startsWith("component:") &&
        from.option.architecture.mandatory.some(({ id: componentId }) => `component:${componentId}` === id);
      const provenance = uniqueProvenance(subject?.provenance ?? fallbackProvenance);
      changes.push({
        id: `change:${roleToken(from.option.role)}:${roleToken(to.option.role)}:${subjectKind}:${stableHash(id)}`,
        change,
        subjectKind,
        subjectId: id,
        label: clip(invariantControl ? `Invariant mandatory control: ${subject?.label ?? id}` : `${changeLabel(change)} ${subject?.label ?? id}`, 120),
        summary: invariantControl
          ? "This mandatory control is identical in both deployable options."
          : structuralSummary(change, subjectKind, subject?.label ?? id),
        reason: invariantControl
          ? "Hard requirements are preserved independently of optional foundation and enhancement differences."
          : structuralReason(change, from, to),
        configuration: comparisonConfiguration(before, after),
        provenance
      });
    }
  }
  const bounded = changes.length <= 500 ? changes : [
    ...changes.filter(({ change }) => change !== "unchanged"),
    ...changes.filter(({ change, label }) => change === "unchanged" && label.startsWith("Invariant mandatory control:")),
    ...changes.filter(({ change, label }) => change === "unchanged" && !label.startsWith("Invariant mandatory control:"))
  ].slice(0, 500);
  return bounded.sort((left, right) =>
    changeOrder.indexOf(left.change) - changeOrder.indexOf(right.change) ||
    subjectOrder.indexOf(left.subjectKind) - subjectOrder.indexOf(right.subjectKind) ||
    left.subjectId.localeCompare(right.subjectId)
  );
}

// biome-ignore lint/suspicious/noExplicitAny: nodes, edges, groups, and views have different shapes and are compared structurally.
function subjects(graph: VisualGraph, kind: typeof subjectOrder[number]): Map<string, any> {
  if (kind === "node") return new Map(graph.nodes.map((value) => [value.id, value]));
  if (kind === "edge") return new Map(graph.edges.map((value) => [value.id, value]));
  if (kind === "group") return new Map(graph.groups.map((value) => [value.id, value]));
  return new Map([
    ...graph.nodes.flatMap(({ properties }) => properties),
    ...graph.edges.flatMap(({ properties }) => properties),
    ...graph.groups.flatMap(({ properties }) => properties)
  ].map((value) => [value.id, value]));
}

function dimensionTradeOffs(from: VisualizedArchitectureOption, to: VisualizedArchitectureOption): VisualTradeOff[] {
  const dimensions = [
    ["qualityFit", "Quality fit"], ["latency", "Latency"], ["cost", "Cost"],
    ["operationalBurden", "Operational burden"], ["migrationEffort", "Migration effort"],
    ["teamFamiliarity", "Team familiarity"], ["evidenceConfidence", "Evidence confidence"]
  ] as const;
  const provenance = comparisonProvenance(from, to);
  const componentDelta = to.option.architecture.selectedComponentIds.length - from.option.architecture.selectedComponentIds.length;
  return dimensions.map(([id, label]) => {
    const before = from.option.foundationEvaluation.dimensions?.[id]?.score;
    const after = to.option.foundationEvaluation.dimensions?.[id]?.score;
    const delta = before !== undefined && after !== undefined ? Math.round((after - before) * 100) / 100 : 0;
    const structural = componentDelta === 0 ? "The option has the same selected-component count." :
      `The option has ${Math.abs(componentDelta)} ${componentDelta > 0 ? "more" : "fewer"} selected component${Math.abs(componentDelta) === 1 ? "" : "s"}.`;
    const neutral = delta === 0 ? "The foundation-level score is unchanged; validate structural differences directly." :
      `The foundation-level score ${delta > 0 ? "improves" : "decreases"} by ${Math.abs(delta)} points.`;
    return {
      id: `tradeoff:${roleToken(from.option.role)}:${roleToken(to.option.role)}:${machineToken(id)}`,
      label,
      summary: `${neutral} ${structural}`,
      benefit: delta > 0 ? `${label} improves under the explicit planner dimension.` :
        delta < 0 ? `The other option retains the stronger ${label.toLowerCase()} score.` : `Neither option has a measured ${label.toLowerCase()} advantage yet.`,
      cost: componentDelta > 0 && ["latency", "cost", "operationalBurden", "migrationEffort"].includes(id)
        ? "Additional components increase implementation or validation burden until representative experiments justify them."
        : "Treat this as advisory until both options run against identical representative slices and guardrails.",
      provenance
    };
  });
}

function relevantExperiments(from: VisualizedArchitectureOption, to: VisualizedArchitectureOption): VisualValidationExperiment[] {
  const before = new Set(from.option.architecture.selectedComponentIds);
  const changed = new Set(to.option.architecture.selectedComponentIds.filter((id) => !before.has(id)));
  changed.add(to.option.foundationId);
  const relevant = to.context.evaluation.experiments.filter(({ decisionId }) => changed.has(decisionId));
  const selected = relevant.length > 0 ? relevant : to.context.evaluation.experiments.slice(0, 1);
  return visualExperiments(selected);
}

// biome-ignore lint/suspicious/noExplicitAny: accepts any graph subject and reads only its optional configuration.
function comparisonConfiguration(before: any, after: any): Record<string, string | number | boolean | string[]> {
  return {
    before: clip(before === undefined ? "absent" : stable(before?.configuration ?? before), 500),
    after: clip(after === undefined ? "absent" : stable(after?.configuration ?? after), 500)
  };
}

function comparisonProvenance(from: VisualizedArchitectureOption, to: VisualizedArchitectureOption): BlueprintProvenance[] {
  return uniqueProvenance([
    ...from.option.architecture.mandatory.flatMap(({ sourcePatternIds, id, reasons }) => [{ sourceType: "knowledge-entry" as const, sourceId: sourcePatternIds[0] ?? id, rationale: reasons.join(" ") }]),
    ...to.option.architecture.recommended.slice(0, 4).map(({ sourcePatternIds, id, reasons }) => ({ sourceType: "knowledge-entry" as const, sourceId: sourcePatternIds[0] ?? id, rationale: reasons.join(" ") }))
  ]);
}

function structuralSummary(change: VisualComparisonChange["change"], kind: string, label: string): string {
  if (change === "added") return `${label} is present only in the target option as a ${kind}.`;
  if (change === "removed") return `${label} is present only in the source option as a ${kind}.`;
  if (change === "changed") return `${label} keeps its stable identity but changes configuration or semantics.`;
  return `${label} is structurally identical in both options.`;
}

function structuralReason(change: VisualComparisonChange["change"], from: VisualizedArchitectureOption, to: VisualizedArchitectureOption): string {
  return change === "unchanged"
    ? "Stable IDs and equal structured content show that this responsibility is invariant."
    : `The complete ${from.option.foundationId} and ${to.option.foundationId} compositions were independently generated and validated before this structural diff.`;
}

function changeLabel(change: VisualComparisonChange["change"]): string {
  return `${change[0].toUpperCase()}${change.slice(1)}:`;
}

function roleLabel(role: ArchitectureOption["role"]): string {
  return role.split("-").map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join(" ");
}

function roleToken(role: ArchitectureOption["role"]): string { return role.replaceAll("-", "_"); }
function machineToken(value: string): string { return value.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase(); }
function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
function stable(value: unknown): string { return JSON.stringify(value); }
function clip(value: string, maximum: number): string { return value.length <= maximum ? value : `${value.slice(0, maximum - 1).trimEnd()}…`; }

function uniqueProvenance(values: BlueprintProvenance[]): BlueprintProvenance[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = `${value.sourceType}:${value.sourceId}:${value.rationale}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 20);
}
