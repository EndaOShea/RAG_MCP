# ADR-0007: Display only complete alternatives that pass hard constraints

- Status: Accepted
- Date: 2026-07-11
- Scope: architecture option composition, role selection, and visual comparison

## Context

A runner-up foundation is not automatically a deployable alternative. Replacing only the retrieval label can discard required authorization, locality, residency, freshness, deletion, or audit controls, introduce incompatible components, or duplicate responsibilities. Calling an unsafe partial substitution a simpler option would be misleading.

## Decision

Every displayed alternative will be composed as a complete architecture after workload normalization and contradiction checks. It must preserve all mandatory controls and pass the same hard-constraint, compatibility, dependency, and duplicate-responsibility checks as the recommended architecture.

Alternative roles have fixed meanings:

- `recommended` is the existing planner-policy result.
- `simpler-baseline` is returned only when a materially simpler complete design still satisfies every hard requirement.
- `runner-up` is the next eligible, complete, materially different design under the deterministic option policy.
- `enhanced` adds compatible optional complexity only when accompanied by a baseline, success metric, guardrail, rollback condition, and removal decision.

Materially equivalent options are deduplicated. Incompatible candidates may appear in a separately labeled educational or rejected section, but never as deployable alternatives. Structural comparisons are computed by stable semantic ID and identify invariant mandatory controls separately from changes.

## Consequences

- Option composition must be a core planner API, not a renderer operation.
- Absence of a safe simpler or enhanced option is valid and must not be filled with a rejected candidate.
- Tests must prove hard-requirement and mandatory-control preservation for every returned option.
- Comparison explanations cannot claim measured quality, latency, or cost improvements without representative results.
