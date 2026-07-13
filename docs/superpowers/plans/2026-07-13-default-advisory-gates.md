# Default Advisory Gates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a workload declares no required evaluation targets, `buildRagEvaluationPlan` populates a new additive `advisoryGates` array with all nine concern targets at their default thresholds, and both tool text outputs say so.

**Architecture:** The logic lives entirely in the plan assembly in `src/core/evaluation.ts` (`buildRagEvaluationPlanFromAnalysis`), so the standalone `build_rag_evaluation_plan` tool and the design tool's inlined `selections.evaluation` both get it with no call-site changes. `RagEvaluationPlanSchema` gains the `advisoryGates` field; the summarizer and the evaluation tool's one-line summary mention advisory gates when present.

**Tech Stack:** Node 22 (`node:test`), TypeScript ESM, zod 3.

## Global Constraints

- ESM project (`"type": "module"`); relative imports use `.js` extensions.
- Tests: `npm test` compiles with tsc then runs `node --test dist/test/*.test.js`.
- Plan `schemaVersion` stays `"0.2"`; tool envelope `schemaVersion` stays `"0.2"`; application version stays `0.4.0`. `advisoryGates` is additive and always present (possibly empty).
- `releaseGates` semantics unchanged: empty still means "the workload asserted nothing." `monitoringMetrics` and `thresholdEstablishment` unchanged. Advisory entries keep `gateType: "monitoring-only"` (parallel view, not a reclassification).
- Advisory provenance: policy source id `default-advisory-gates-v0.2`.
- The gateType enum `["release-gate", "monitoring-only"]` is untouched.
- The four focused selector MCP tools remain registered; only `build_rag_evaluation_plan`'s summarize line changes.
- `src/core/planner/` and `src/core/blueprint/` must NOT be modified.
- Commit with the repo-configured git identity; end messages with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.

---

### Task 1: Schema + core advisory-gates logic

**Files:**
- Modify: `schemas/evaluation.ts` (`RagEvaluationPlanSchema`, ~line 68)
- Modify: `src/core/evaluation.ts` (`buildRagEvaluationPlanFromAnalysis`, ~lines 38-43)
- Modify: `src/tools/register-v02.ts` (the `build_rag_evaluation_plan` summarize lambda, ~line 97)
- Test: `test/evaluation-phase7.test.ts` (extend)

**Interfaces:**
- Consumes: existing `buildRagEvaluationPlan(workload, kb, targets?)` and `loadKnowledgeBase()`.
- Produces (used by Task 2): `RagEvaluationPlan` gains `advisoryGates: EvaluationTarget[]` — always present; 9 entries (one per concern) when `releaseGates` is empty, `[]` otherwise; each advisory entry has `gateType: "monitoring-only"` and a single provenance entry `{ sourceType: "policy-default", sourceId: "default-advisory-gates-v0.2", rationale: ... }`.

- [ ] **Step 1: Write the failing tests**

Append to `test/evaluation-phase7.test.ts` (match the file's existing imports — it already imports `buildRagEvaluationPlan` and `loadKnowledgeBase`; reuse them rather than adding duplicates):

```ts
test("default advisory gates cover all nine concerns when no required targets are supplied", () => {
  const plan = buildRagEvaluationPlan(
    { corpus: { documentCount: { strength: "context", value: 1000 } } },
    loadKnowledgeBase()
  );
  assert.equal(plan.releaseGates.length, 0);
  assert.equal(plan.advisoryGates.length, 9);
  assert.deepEqual(
    plan.advisoryGates.map(({ concern }) => concern).sort(),
    ["abstention", "answer", "citation", "cost", "freshness", "latency", "leakage", "retrieval", "throughput"]
  );
  for (const gate of plan.advisoryGates) {
    assert.equal(gate.gateType, "monitoring-only");
    assert.equal(gate.provenance.length, 1);
    assert.equal(gate.provenance[0]?.sourceType, "policy-default");
    assert.equal(gate.provenance[0]?.sourceId, "default-advisory-gates-v0.2");
  }
  const groundedness = plan.advisoryGates.find(({ metric }) => metric === "groundedness");
  assert.equal(groundedness?.threshold, 0.8);
  const latency = plan.advisoryGates.find(({ metric }) => metric === "latency-p95");
  assert.equal(latency?.threshold, 2000);
  assert.equal(plan.monitoringMetrics.length, 9, "monitoringMetrics must be unchanged by advisory gates");
});

test("advisory gates are empty when the workload supplies a required target", () => {
  const plan = buildRagEvaluationPlan(
    { quality: { groundedness: { strength: "required", value: 0.9 } } },
    loadKnowledgeBase()
  );
  assert.ok(plan.releaseGates.length > 0);
  assert.deepEqual(plan.advisoryGates, []);
});

test("advisory gates are empty when explicit targets include a release gate", () => {
  const plan = buildRagEvaluationPlan(
    { corpus: { documentCount: { strength: "context", value: 1000 } } },
    loadKnowledgeBase(),
    { answerGroundedness: { minimum: 0.85 } }
  );
  assert.ok(plan.releaseGates.length > 0, "explicit targets default to gateType release-gate");
  assert.deepEqual(plan.advisoryGates, []);
});
```

Note: if the existing file's minimal-workload fixtures differ in shape, mirror the file's own fixture style — the assertions' substance (9 advisory gates with the exact sourceId, empty when any release gate exists, monitoringMetrics untouched) must not be weakened.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build 2>&1 | head -5`
Expected: tsc error — `advisoryGates` does not exist on type `RagEvaluationPlan` (the schema field does not exist yet). If the build unexpectedly passes, run `node --test dist/test/evaluation-phase7.test.js` and confirm the three new tests fail.

- [ ] **Step 3: Implement schema and core**

In `schemas/evaluation.ts`, inside `RagEvaluationPlanSchema`, add directly after the `releaseGates` line:

```ts
  advisoryGates: z.array(EvaluationTargetSchema),
```

(The `superRefine` membership check for `releaseGates`/`monitoringMetrics` stays as-is; advisory entries carry replaced provenance so they are intentionally not part of that check.)

In `src/core/evaluation.ts`, in `buildRagEvaluationPlanFromAnalysis`, the return currently computes gates inline:

```ts
    releaseGates: targets.filter(({ gateType }) => gateType === "release-gate"),
```

Replace the assembly so the gate list is computed once, before the `RagEvaluationPlanSchema.parse(...)` call:

```ts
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
```

and inside the parsed object use:

```ts
    releaseGates,
    advisoryGates,
    monitoringMetrics: targets.filter(({ gateType }) => gateType === "monitoring-only"),
```

In `src/tools/register-v02.ts`, replace the `build_rag_evaluation_plan` summarize lambda:

```ts
  (result) => `Built ${result.releaseGates.length} release gate(s)${result.advisoryGates.length > 0 ? ` (${result.advisoryGates.length} default advisory gates supplied — no required targets)` : ""}, ${result.monitoringMetrics.length} monitor(s), and ${result.testSlices.length} test slices.`);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/evaluation-phase7.test.js`
Expected: all tests in the file pass, including the three new ones.

- [ ] **Step 5: Run the full suite**

Run: `npm test 2>&1 | tail -6`
Expected: all pass. (`RagEvaluationPlanSchema` is `.strict()`, so every construction site goes through this function; no other code builds the plan object by hand.)

- [ ] **Step 6: Commit**

```bash
git add schemas/evaluation.ts src/core/evaluation.ts src/tools/register-v02.ts test/evaluation-phase7.test.ts
git commit -m "Add default advisory gates when no required targets are supplied

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: Summary text for advisory gates

**Files:**
- Modify: `src/tools/summarize-design.ts` (the "Evaluation:" line in `renderSelectedConfiguration`, ~line 586; the "## Evaluation and release gates" section, ~line 368)
- Test: `test/tools.test.ts` (extend)

**Interfaces:**
- Consumes (from Task 1): `RagEvaluationPlan.advisoryGates: EvaluationTarget[]` (always present; non-empty exactly when `releaseGates` is empty).
- Produces: text output changes only.

- [ ] **Step 1: Write the failing tests**

In `test/tools.test.ts`, append (reuse the file's existing `captureTools`, `structuredResult`, and `completeWorkload` helpers; `completeWorkload` supplies no `required`-strength quality/latency/traffic/freshness field, so it produces zero release gates — verify this by reading the fixture, and if it does contain one, define a local workload without it for these tests):

```ts
test("design tool reports default advisory gates when no required targets are supplied", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const envelope = structuredResult(await tool.handler({ workload: completeWorkload })) as {
    result: { selections: { evaluation?: { releaseGates: unknown[]; advisoryGates: Array<{ provenance: Array<{ sourceId: string }> }> } } };
  };
  const evaluation = envelope.result.selections.evaluation;
  assert.ok(evaluation, "missing selections.evaluation");
  assert.equal(evaluation.releaseGates.length, 0);
  assert.equal(evaluation.advisoryGates.length, 9);
  assert.ok(evaluation.advisoryGates.every(({ provenance }) => provenance[0]?.sourceId === "default-advisory-gates-v0.2"));

  const response = await tool.handler({ workload: completeWorkload });
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  assert.match(text, /9 default advisory gates generated \(no required targets supplied\)/);
  assert.match(text, /promote or replace them through the thresholdEstablishment process/i);
});

test("evaluation tool text names advisory gates when present", async () => {
  const tool = captureTools().get("build_rag_evaluation_plan");
  assert.ok(tool);
  const response = await tool.handler({ workload: completeWorkload });
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  assert.match(text, /9 default advisory gates supplied — no required targets/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build && node --test dist/test/tools.test.js 2>&1 | tail -10`
Expected: the first new test FAILS on the text assertions (structured `advisoryGates` already passes from Task 1; the summary text lacks the advisory wording). The second new test PASSES already if Task 1 updated the summarize lambda — if so, keep it as a regression test and note it in the report; the TDD evidence for this task is the first test.

- [ ] **Step 3: Update the summary renderer**

In `src/tools/summarize-design.ts`, in `renderSelectedConfiguration`, replace the evaluation line:

```ts
  if (selections.evaluation) {
    lines.push(`- Evaluation: release gates and monitors generated; see structuredContent selections.evaluation.`);
  }
```

with:

```ts
  if (selections.evaluation) {
    const advisoryCount = selections.evaluation.advisoryGates.length;
    lines.push(
      advisoryCount > 0
        ? `- Evaluation: ${advisoryCount} default advisory gates generated (no required targets supplied); see structuredContent selections.evaluation.`
        : `- Evaluation: release gates and monitors generated; see structuredContent selections.evaluation.`
    );
  }
```

In the "## Evaluation and release gates" section, directly after the per-target loop (`for (const target of evaluation.targets) { ... }`), add:

```ts
  if (evaluation.advisoryGates.length > 0) {
    lines.push(
      `No target was supplied at required strength, so ${evaluation.advisoryGates.length} default advisory gates are provided as starting thresholds; promote or replace them through the thresholdEstablishment process before relying on them.`
    );
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/tools.test.js dist/test/evaluation-phase7.test.js`
Expected: all pass, including both new tests.

- [ ] **Step 5: Full suite and smoke check**

Run: `npm test 2>&1 | tail -6`
Expected: all pass.

Run:

```bash
node -e "
const { loadKnowledgeBase } = await import('./dist/src/core/knowledge.js');
const { buildRagEvaluationPlan } = await import('./dist/src/core/evaluation.js');
const kb = loadKnowledgeBase();
const none = buildRagEvaluationPlan({ corpus: { documentCount: { strength: 'context', value: 1000 } } }, kb);
const some = buildRagEvaluationPlan({ quality: { groundedness: { strength: 'required', value: 0.9 } } }, kb);
console.log('advisory when none required:', none.advisoryGates.length, '| gates:', none.releaseGates.length);
console.log('advisory when one required:', some.advisoryGates.length, '| gates:', some.releaseGates.length);
" --input-type=module
```

Expected: `advisory when none required: 9 | gates: 0` and `advisory when one required: 0 | gates: 1`.

- [ ] **Step 6: Commit**

```bash
git add src/tools/summarize-design.ts test/tools.test.ts
git commit -m "Mention default advisory gates in design and evaluation tool text

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```
