import type {
  RagVisualGuidance,
  VisualAlternative,
  VisualWalkthrough,
  VisualWalkthroughScenario
} from "../../../schemas/visualization.js";

export const DEFAULT_WALKTHROUGH_MAX_CHARACTERS = 12_000;

export interface PlainTextWalkthroughResult {
  walkthroughId: string;
  scenario: VisualWalkthroughScenario;
  text: string;
  truncated: boolean;
}

export interface PlainTextWalkthroughOptions {
  maxCharacters?: number;
}

export function renderVisualGuidanceWalkthroughs(
  guidance: RagVisualGuidance,
  scenarios?: readonly VisualWalkthroughScenario[],
  options: PlainTextWalkthroughOptions = {}
): PlainTextWalkthroughResult[] {
  const requested = scenarios ? new Set(scenarios) : undefined;
  return guidance.walkthroughs
    .filter((walkthrough) => !requested || requested.has(walkthrough.scenario))
    .map((walkthrough) => {
      const alternative = guidance.alternatives.find(({ id }) => id === walkthrough.alternativeId);
      if (!alternative) throw new Error(`Unknown walkthrough alternative: ${walkthrough.alternativeId}`);
      return renderWalkthroughPlainText(walkthrough, alternative, options);
    });
}

export function renderWalkthroughPlainText(
  walkthrough: VisualWalkthrough,
  alternative: VisualAlternative,
  options: PlainTextWalkthroughOptions = {}
): PlainTextWalkthroughResult {
  const nodes = new Map(alternative.graph.nodes.map((node) => [node.id, node]));
  const maxCharacters = boundedMaximum(options.maxCharacters);
  const lines = [
    `${walkthrough.label} (${walkthrough.scenario})`,
    walkthrough.summary,
    `Option: ${alternative.label} — ${alternative.summary}`,
    `Option configuration: ${configurationText(alternative.configuration)}`,
    `Provenance: ${provenanceText(walkthrough.provenance)}`
  ];
  for (const step of [...walkthrough.steps].sort((left, right) => left.order - right.order || left.id.localeCompare(right.id))) {
    const nodeLabels = step.nodeIds.map((id) => nodes.get(id)?.label ?? id);
    lines.push(
      "",
      `${step.order}. ${step.label}`,
      `   Path: ${nodeLabels.join(" -> ")}`,
      `   Summary: ${step.summary}`,
      `   Why: ${step.reason}`,
      `   Detail: ${step.explanation}`,
      `   Inputs: ${listText(step.inputs)}`,
      `   Outputs: ${listText(step.outputs)}`,
      `   Configuration: ${configurationText(step.configuration)}`,
      `   Failure behavior: ${step.behavior ?? "normal"}`,
      `   Expected outcome: ${step.expectedOutcome}`,
      `   Provenance: ${provenanceText(step.provenance)}`
    );
  }
  const full = `${lines.join("\n")}\n`;
  if (full.length <= maxCharacters) return { walkthroughId: walkthrough.id, scenario: walkthrough.scenario, text: full, truncated: false };
  const marker = "\n[Text fallback truncated; complete detail remains in structuredContent.]\n";
  return {
    walkthroughId: walkthrough.id,
    scenario: walkthrough.scenario,
    text: `${full.slice(0, Math.max(0, maxCharacters - marker.length)).trimEnd()}${marker}`,
    truncated: true
  };
}

function configurationText(configuration: Record<string, string | number | boolean | string[]>): string {
  const entries = Object.entries(configuration).sort(([left], [right]) => left.localeCompare(right));
  if (entries.length === 0) return "none";
  return entries.map(([key, value]) => `${key}=${Array.isArray(value) ? `[${value.join(", ")}]` : String(value)}`).join("; ");
}

function provenanceText(provenance: Array<{ sourceType: string; sourceId: string; rationale: string }>): string {
  return provenance.map(({ sourceType, sourceId, rationale }) => `${sourceType}:${sourceId} (${rationale})`).join("; ");
}

function listText(values: string[]): string { return values.length > 0 ? values.join("; ") : "none"; }

function boundedMaximum(value: number | undefined): number {
  if (value === undefined) return DEFAULT_WALKTHROUGH_MAX_CHARACTERS;
  if (!Number.isFinite(value)) throw new Error("Walkthrough maxCharacters must be finite.");
  return Math.max(256, Math.floor(value));
}
