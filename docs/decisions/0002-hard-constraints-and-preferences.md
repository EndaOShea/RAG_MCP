# ADR-0002: Separate hard requirements from preferences

- Status: Accepted
- Date: 2026-07-10
- Scope: v0.2 workload specification, filtering, scoring, and confidence

## Context

The v0.1 input contract mixes requirements and preferences in booleans, arrays, and implicit defaults. Missing values become values such as `0`, `false`, `static`, or `low`, so the engine cannot tell whether the caller supplied a value. Soft scores can consequently obscure incompatibilities, and clients cannot tell which questions must be answered before selection.

## Decision

Every normalized workload fact will retain one of four strengths:

- `required`: a hard requirement that every selected component must satisfy.
- `preferred`: a scored preference that chooses among otherwise valid components.
- `context`: informational input that can affect explanations or planning but is not itself a gate.
- `unknown`: a deliberately unresolved or missing fact.

Normalization will preserve absence, explicit zero, and explicit false as different states. It will preserve original values alongside canonical values for diagnostics. Contradictions are validation errors and prevent architecture selection until resolved.

Planning will use this fixed sequence:

1. Validate and report contradictions and unknown terms.
2. Identify missing high-impact facts and whether they block selection.
3. Derive mandatory controls from hard requirements.
4. Exclude candidates that violate any hard requirement, returning every known exclusion reason.
5. Score the remaining candidates against preferences and context.
6. Calculate confidence from completeness, evidence, capability certainty, and candidate separation.

A preference can never restore a candidate excluded by a hard requirement. A constraint is enforced as hard only when the requirement is explicit and the knowledge base has adequate capability evidence. Otherwise the engine reports the uncertainty and lowers confidence rather than inventing incompatibility.

## Consequences

- The workload schema and analyzer become the single entry point for normalization.
- Rules and selectors receive normalized facts with provenance instead of default-filled primitive values.
- Incomplete input may produce clarification questions instead of a ranked architecture.
- Score breakdowns apply only after hard filtering and cannot be interpreted as proof that requirements are satisfied.
- Compatibility wrappers must translate legacy inputs without claiming that omitted legacy values were explicitly supplied.
