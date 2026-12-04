import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { composeArchitecture } from "../src/core/planner/compose.js";
import type { CompositionalArchitecturePlan } from "../schemas/architecture.js";
import type { DecisionRule, DecisionRuleCondition } from "../schemas/knowledge.js";
import type { WorkloadSpecificationInput } from "../schemas/workload.js";
import { leadingRecommendationGaps, reviewedDivergences } from "./fixtures/rule-planner-divergences.js";

// The decision rules in data/knowledge/decision-rules.json and the compositional planner are
// two separate descriptions of which pattern fits which workload. Only the planner is reachable
// through an MCP tool. These tests turn every rule into a planner workload and fail when the
// two drift apart, so a rule cannot recommend something the planner would never produce
// without that difference being reviewed and recorded.

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });
const kb = loadKnowledgeBase();

// Document count used when a rule does not bound it: inside every pattern's reviewed range.
const defaultDocumentCount = 5000;

type PlannerStatus = "selected" | "optional" | "eligible" | "excluded" | "rejected" | "not-considered";
// The planner acts on a recommendation when it selects the component, offers it as optional,
// or keeps it as an eligible alternative foundation.
const actedOn: PlannerStatus[] = ["selected", "optional", "eligible"];

interface RuleCase {
  label: string;
  rule: DecisionRule;
  workload: WorkloadSpecificationInput;
}

function ruleCases(rule: DecisionRule): RuleCase[] {
  const alternatives: Array<{ suffix: string; conditions: DecisionRuleCondition[] }> = rule.when.any.length > 0
    ? rule.when.any.map((condition) => ({ suffix: `[${condition.field}=${String(condition.value)}]`, conditions: [...rule.when.all, condition] }))
    : [{ suffix: "", conditions: rule.when.all }];
  return alternatives.map(({ suffix, conditions }) => ({ label: `${rule.id}${suffix}`, rule, workload: workloadFor(conditions) }));
}

function workloadFor(conditions: DecisionRuleCondition[]): WorkloadSpecificationInput {
  const included = (field: string) =>
    conditions.filter((condition) => condition.field === field && condition.operator === "includes").map(({ value }) => String(value));
  const bound = (operator: string) => {
    const value = conditions.find((condition) => condition.field === "documentCount" && condition.operator === operator)?.value;
    return typeof value === "number" ? value : undefined;
  };
  const supported = conditions.every(({ field, operator }) =>
    (["contentTraits", "fileTypes", "constraints"].includes(field) && operator === "includes") ||
    (field === "documentCount" && ["gte", "lte"].includes(operator))
  );
  assert.ok(supported, `rule condition not handled by the agreement test: ${JSON.stringify(conditions)}`);

  const traits = included("contentTraits");
  const formats = included("fileTypes");
  const constraints = included("constraints");
  const documentCount = bound("lte") ?? Math.max(bound("gte") ?? 0, defaultDocumentCount);
  return {
    ...(constraints.length > 0 ? { constraints: required(constraints) } : {}),
    corpus: {
      documentCount: context(documentCount),
      ...(traits.length > 0 ? { contentTraits: required(traits) } : {}),
      ...(formats.length > 0 ? { formats: required(formats) } : {})
    },
    security: { aclStrategy: required(traits.includes("permissions") ? "metadata-filter" as const : "none" as const) }
  };
}

function plannerStatus(plan: CompositionalArchitecturePlan, patternId: string): PlannerStatus {
  const component = kb.architectureComponents.find(({ sourcePatternIds }) => sourcePatternIds.includes(patternId));
  assert.ok(component, `pattern ${patternId} has no architecture component`);
  if (plan.selectedComponentIds.includes(component.id)) return "selected";
  if (plan.optional.some(({ id }) => id === component.id)) return "optional";
  const evaluation = plan.candidateEvaluations.find(({ componentId }) => componentId === component.id);
  if (evaluation) return evaluation.eligible ? "eligible" : "excluded";
  return plan.rejected.some(({ id }) => id === component.id) ? "rejected" : "not-considered";
}

const cases = kb.decisionRules.flatMap(ruleCases).map((ruleCase) => ({
  ...ruleCase,
  plan: composeArchitecture(ruleCase.workload, kb)
}));

test("every decision rule translates into a workload the planner can compose", () => {
  assert.equal(new Set(cases.map(({ rule }) => rule.id)).size, kb.decisionRules.length);
  for (const { label, rule, plan } of cases) {
    assert.ok(plan.selectedComponentIds.length > 0, label);
    for (const patternId of [...rule.recommend, ...rule.avoid]) plannerStatus(plan, patternId);
  }
});

test("the planner never selects or offers a pattern that a matching rule says to avoid", () => {
  for (const { label, rule, plan } of cases) {
    for (const patternId of rule.avoid) {
      const status = plannerStatus(plan, patternId);
      assert.ok(status !== "selected" && status !== "optional", `${label} avoids ${patternId}, but the planner has it ${status}`);
    }
  }
});

test("the planner acts on the leading recommendation of every rule, apart from the reviewed gaps", () => {
  const gaps = cases
    .filter(({ rule, plan }) => !actedOn.includes(plannerStatus(plan, rule.recommend[0])))
    .map(({ label, rule, plan }) => `${label}: ${rule.recommend[0]} ${plannerStatus(plan, rule.recommend[0])}`);
  assert.deepEqual(gaps, leadingRecommendationGaps, driftMessage);
});

test("rule recommendations the planner does not act on match the reviewed list", () => {
  const divergences: Record<string, string[]> = {};
  for (const { label, rule, plan } of cases) {
    const unmet = rule.recommend
      .map((patternId) => ({ patternId, status: plannerStatus(plan, patternId) }))
      .filter(({ status }) => !actedOn.includes(status))
      .map(({ patternId, status }) => `${patternId} ${status}`);
    if (unmet.length > 0) divergences[label] = unmet;
  }
  assert.deepEqual(divergences, reviewedDivergences, driftMessage);
});

const driftMessage =
  "A decision rule and the planner have drifted apart. Either bring them back in line (change the rule in " +
  "data/knowledge/decision-rules.json or the trigger in src/core/planner/compose.ts), or, if the difference is " +
  "intended, record it in test/fixtures/rule-planner-divergences.ts.";
