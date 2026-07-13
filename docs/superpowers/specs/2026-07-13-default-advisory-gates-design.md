# Default Advisory Gates Design

**Date:** 2026-07-13
**Status:** Approved for planning

## Problem

When a workload supplies no field at `required` strength for any evaluation
concern, `buildRagEvaluationPlan` returns an empty `releaseGates` array. Every
target lands in `monitoringMetrics` and the caller gets no gate guidance at
all — verified live against the deployed server, where a realistic fintech
workload produced `releaseGates: []`. That is designed behavior (gates encode
asserted requirements), but it leaves teams without a starting point.

## Decision

When `releaseGates` is empty, populate a new additive `advisoryGates` array
with default-threshold gates for all nine concerns. When `releaseGates` is
non-empty, `advisoryGates` is an empty array. `releaseGates` semantics are
unchanged: empty still means "the workload asserted nothing."

## Design

### 1. Core (`src/core/evaluation.ts`)

The logic lives in the plan assembly inside `buildRagEvaluationPlanFromAnalysis`,
so both the standalone `build_rag_evaluation_plan` tool and the design tool's
inlined `selections.evaluation` get it with no call-site changes.

After computing `releaseGates`:

- If `releaseGates` is empty, `advisoryGates` contains all nine targets
  (retrieval, answer, citation, abstention, leakage, latency, throughput,
  cost, freshness) at the defaults already used by `buildTargets`:
  recall@k ≥ 0.7, groundedness ≥ 0.8, citation-coverage ≥ 0.9,
  abstention-accuracy ≥ 0.85, permission-leakage-rate ≤ 0,
  latency-p95 ≤ 2000 ms, sustained-query-rate ≥ 1 qps,
  cost-per-successful-answer ≤ 1 normalized cost unit,
  source-to-queryable-lag ≤ 3,600,000 ms.
- Each advisory gate reuses the corresponding already-built target object,
  with `gateType` left as `monitoring-only` (advisory gates are a parallel
  view, not a reclassification) and provenance replaced by a policy source:
  id `default-advisory-gates-v0.2`, note stating the gate is a default
  advisory threshold supplied because no required targets were declared, to
  be replaced through the `thresholdEstablishment` process.
- If `releaseGates` is non-empty, `advisoryGates` is `[]`.

`monitoringMetrics` and `thresholdEstablishment` are unchanged.

### 2. Schema (`schemas/evaluation.ts`)

`RagEvaluationPlanSchema` gains `advisoryGates` with the same element schema
as `releaseGates`. The field is always present (possibly empty). Plan
`schemaVersion` stays `"0.2"` and the tool envelope stays `"0.2"` — the field
is additive, so no consumer pinned to 0.2 can break.

### 3. Text output

- Design-tool summary (`src/tools/summarize-design.ts`): the "Evaluation:"
  line in "## Selected configuration" says
  "9 default advisory gates generated (no required targets supplied)" when
  advisory gates are present; the existing evaluation section gains one
  sentence noting the advisory defaults and pointing at
  `thresholdEstablishment` for promotion.
- `build_rag_evaluation_plan`'s text output mentions advisory gates the same
  way when they are present.
- The four focused selector tools remain registered and unchanged.

### 4. Testing

- No-required-targets workload → `advisoryGates` has 9 entries, each with
  policy provenance and the documented default threshold; `releaseGates`
  stays empty; `monitoringMetrics` unchanged.
- Workload with any required target (e.g. `quality.groundedness` at
  `required`) → `advisoryGates` is `[]` and `releaseGates` is non-empty.
- Explicit `targets` input with a release-gate entry → `advisoryGates` is
  `[]`.
- Summary text: advisory line present for the no-required workload, absent
  when release gates exist.

## Out of Scope

- No new gateType enum value; the `[release-gate, monitoring-only]` enum is
  untouched.
- No change to how required-strength fields promote to release gates.
- No per-concern configurability of the advisory set.
