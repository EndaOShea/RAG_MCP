# RAG Decision Engine v0.2 Improvement Plan

**Status:** Complete
**Created:** 2026-07-10
**Target:** `v0.2` knowledge and decision-engine contract
**Purpose:** Evolve the MCP from a broad RAG reference and ranking tool into a constraint-aware, compositional, implementation-planning system.

## How to use this plan

- Complete tasks in order unless a task explicitly says it can run in parallel.
- Mark a task complete only after its implementation, tests, documentation, and acceptance criteria are complete.
- Keep the existing MCP tools operational until the compatibility work in Phase 9 is complete.
- Treat recommendations as hypotheses to validate against a representative workload, not universal verdicts.
- Update this document when a design decision changes scope, dependencies, or acceptance criteria.

Task status markers:

- `[ ]` Not started
- `[~]` In progress
- `[x]` Complete
- `[!]` Blocked, with the blocking reason written below the task

## Definition of done for v0.2

Given a representative workload specification, the MCP must:

1. Normalize recognized aliases and report unknown inputs.
2. Identify missing information and distinguish it from explicit zero or false values.
3. Satisfy every hard constraint before ranking candidates.
4. Return a coherent, layered architecture rather than treating compatible RAG concerns as mutually exclusive choices.
5. Provide concrete starting configurations and explain where they came from.
6. Connect each important design choice to a validation experiment and release criterion.
7. Return stable, explainable results with no accidental alphabetical or source-order tie-breaking.
8. Preserve compatibility with existing MCP clients during a documented migration period.

---

## Phase 0: Baseline and design decisions

### 0.1 Capture baseline behavior

- [x] Add golden fixtures for the current recommendation results before changing behavior.
- [x] Cover at least: empty input, one document, PDF business corpus, local/offline corpus, permissioned corpus, freshness-sensitive corpus, multimodal corpus, structured SQL workload, multilingual workload, and web-scale workload.
- [x] Record known undesirable results as regression-transition fixtures rather than treating them as correct v0.2 expectations.

**Likely files:** `test/fixtures/`, `test/rules.test.ts`, `test/advisory.test.ts`
**Acceptance:** Current behavior is reproducible, and each intentionally changed result can be reviewed in a focused diff.

### 0.2 Record architecture decisions

- [x] Write an ADR for the compositional architecture model.
- [x] Write an ADR for hard constraints versus preferences.
- [x] Write an ADR for versioning and backward compatibility of MCP tools.
- [x] Decide whether concrete model/provider examples belong in the core corpus or an optional, more frequently reviewed catalog.

**Likely files:** `docs/decisions/`
**Acceptance:** The new data model and compatibility policy are agreed before schema migration begins.

---

## Phase 1: Workload specification contract

### 1.1 Add a comprehensive workload schema

- [x] Create `WorkloadSpecificationSchema` and exported TypeScript types.
- [x] Model corpus size using document count, estimated chunk count, total tokens, average document tokens, and maximum document tokens.
- [x] Model traffic using average QPS, peak QPS, peak concurrency, and daily query count.
- [x] Model latency using p50, p95, p99, timeout, and streaming-first-token budgets where supplied.
- [x] Model ingestion using create, update, and deletion rates plus freshness SLA.
- [x] Model formats, modalities, languages, structured/unstructured mix, and query types.
- [x] Model security using tenancy, ACL strategy, residency, PII, retention, and audit requirements.
- [x] Model reliability using availability target, RPO, RTO, and offline requirements.
- [x] Model target quality for retrieval, groundedness, citations, abstention, and permission leakage.
- [x] Model operational context including existing infrastructure, deployment preference, team capabilities, and cost sensitivity.

**Likely files:** `schemas/knowledge.ts`, new `schemas/workload.ts`
**Acceptance:** The schema can represent all reviewed golden workloads without placing important requirements into unstructured free text.

### 1.2 Distinguish requirement strength

- [x] Define structured hard requirements, preferences, informational context, and unknown fields.
- [x] Ensure absent values remain absent rather than becoming `0`, `false`, `static`, or `low` during normalization.
- [x] Define contradiction errors, such as `localOnly: true` combined with a managed-only deployment requirement.

**Likely files:** `schemas/workload.ts`, `src/core/specification.ts`
**Acceptance:** Missing values, explicit zeros, and explicit false values produce different normalized specifications.

### 1.3 Analyze specification completeness

- [x] Add a specification analyzer that returns normalized input, assumptions, unknown values, contradictions, and clarification questions.
- [x] Define which missing fields are blocking for architecture selection and which only lower confidence.
- [x] Make questions deterministic and ordered by decision impact.

**Likely files:** `src/core/specification.ts`, `test/specification.test.ts`
**Acceptance:** Incomplete input produces actionable questions rather than silent defaults.

---

## Phase 2: Vocabulary normalization and rule semantics

### 2.1 Create controlled vocabularies

- [x] Define canonical vocabularies for file types, modalities, content traits, query types, constraints, and deployment targets.
- [x] Move vocabulary definitions out of MCP tool descriptions and into reusable schema/data definitions.
- [x] Validate decision-rule vocabulary against the canonical definitions.

**Likely files:** `schemas/workload.ts`, `data/knowledge/vocabularies.json`, `src/core/knowledge.ts`
**Acceptance:** The schema, corpus, rules, tools, and documentation use the same vocabulary source.

### 2.2 Add alias normalization

- [x] Support MIME types, file extensions, and common synonyms.
- [x] Include initial mappings such as `application/pdf` and `.pdf` to `pdf`, image extensions to `image`, and language names to `code` where appropriate.
- [x] Canonicalize underscore/hyphen variants such as `long_context` and `long-context`.
- [x] Preserve original user values in diagnostic output.

**Likely files:** `data/knowledge/vocabularies.json`, `src/core/specification.ts`
**Acceptance:** Alias and canonical inputs produce identical normalized specifications and recommendations.

### 2.3 Report unknown input

- [x] Return unknown file types, traits, modalities, and constraints.
- [x] Suggest close canonical values when safe.
- [x] Prevent unknown terms from silently affecting no decisions.

**Acceptance:** `application/x-custom-format` produces an explicit warning and does not disappear from the result.

### 2.4 Replace ambiguous rule conditions

- [x] Replace implicit array matching with explicit `all`, `any`, and `none` conditions.
- [x] Support nested condition groups only if current rules cannot be expressed clearly without them.
- [x] Migrate all existing decision rules.
- [x] Correct the `latency-cost-sensitive` rule so its intended semantics are explicit.
- [x] Add rule-level explanations for every matched and rejected condition.

**Likely files:** `schemas/knowledge.ts`, `data/knowledge/decision-rules.json`, `src/core/rules.ts`
**Acceptance:** Tests prove AND, OR, and NOT behavior, including `low_cost` without `low_latency`.

---

## Phase 3: Compositional architecture model

### 3.1 Define architecture layers

- [x] Add schemas for mandatory controls, retrieval foundation, context construction, query-time enhancements, generation policy, and operations.
- [x] Classify every existing RAG pattern as a foundation, control, enhancement, orchestration strategy, or compatible combination.
- [x] Document allowed, required, and conflicting component relationships.

**Likely files:** `schemas/architecture.ts`, `data/knowledge/rag-patterns/`, new component relationship data
**Acceptance:** Permissioned, freshness-aware, hybrid, parent-child, reranking, and caching can coexist in one typed design.

### 3.2 Build mandatory-control selection

- [x] Derive permission, tenant isolation, freshness, deletion, locality, residency, and audit controls before ranking retrieval options.
- [x] Make mandatory controls non-optional in downstream plans.
- [x] Return the triggering requirement and implementation consequence for each control.

**Likely files:** `src/core/planner/controls.ts`
**Acceptance:** Security and freshness requirements cannot be displaced by a higher-scoring retrieval pattern.

### 3.3 Build layered architecture composition

- [x] Select a retrieval foundation.
- [x] Attach compatible context construction strategies.
- [x] Add justified query-time enhancements.
- [x] Add generation, citation, abstention, and tool-use policies.
- [x] Detect duplicate responsibilities and incompatible combinations.
- [x] Return mandatory, recommended, optional, and rejected components.

**Likely files:** `src/core/planner/compose.ts`, `src/core/planner/types.ts`
**Acceptance:** A permissioned, fresh, PDF-heavy business workload produces a combined permission + freshness + hybrid + parent-child plan.

### 3.4 Correct derived-plan aggregation

- [x] Stop constructing chunking and retrieval plans from every architecture candidate that passes hard fit.
- [x] Derive each downstream recommendation from the selected component graph only.
- [x] Include source component IDs so every downstream recommendation is traceable.

**Likely files:** `src/core/rules.ts`, new planner modules
**Acceptance:** Removing an unsurfaced candidate cannot alter the final chunking or retrieval plan.

---

## Phase 4: Constraints, scoring, confidence, and explanations

### 4.1 Implement hard constraints

- [x] Enforce local/offline compatibility.
- [x] Enforce mandatory metadata filtering and authorization behavior.
- [x] Enforce deployment and residency constraints.
- [x] Enforce required hybrid, structured, graph, or multimodal capability.
- [x] Enforce known capacity and maximum-scale limits.
- [x] Enforce strict latency limits when evidence supports exclusion.
- [x] Return every exclusion reason, not only the first one.

**Likely files:** `src/core/planner/constraints.ts`
**Acceptance:** No selected component violates a hard requirement in any golden or property-based test.

### 4.2 Redesign soft scoring

- [x] Define scored dimensions for quality fit, latency, cost, operational burden, migration effort, team familiarity, and evidence confidence.
- [x] Replace isolated magic thresholds with named, documented policy values.
- [x] Define stable tie-breaking using explicit policy rather than source or alphabetical order.
- [x] Return raw dimension scores, weights, and explanations.

**Likely files:** `src/core/planner/scoring.ts`, configuration or policy data
**Acceptance:** Reviewers can reconstruct the total score from the returned breakdown.

### 4.3 Add confidence calculation

- [x] Calculate confidence from specification completeness, citation/evidence confidence, capability certainty, and candidate separation.
- [x] Lower confidence for close candidates and missing high-impact inputs.
- [x] Return what additional information would most increase confidence.

**Acceptance:** Confidence changes predictably when key workload fields are added or removed.

---

## Phase 5: Specialized recommendation engines

### 5.1 Rebuild chunking recommendations

- [x] Use document structure, document length, embedding context, generator context, answer granularity, modality, and retrieval strategy.
- [x] Make `modelContextTokens` affect ranking and recommended sizes rather than merely echoing it.
- [x] Return child size, parent size where relevant, overlap, metadata, boundary policy, and an initial tuning range.
- [x] Add table, image, code, transcript, and structured-record branches.
- [x] Attach a validation experiment for chunk-size selection.

**Likely files:** `src/core/chunking.ts`, `src/tools/register.ts`, `test/chunking.test.ts`
**Acceptance:** Changing meaningful context limits or document structure changes the recommendation for an explainable reason.

### 5.2 Rebuild embedding recommendations

- [x] Hard-filter local-incompatible options when locality is mandatory.
- [x] Correct the empty-modality default so general text options are genuinely favored.
- [x] Score language coverage, modality, dimensions, context, throughput, privacy, licensing, and storage impact.
- [x] Add index-versioning and migration guidance.
- [x] Decide how curated concrete model examples are surfaced and reviewed.

**Likely files:** `src/core/embeddings.ts`, `data/knowledge/embedding-options.json`
**Acceptance:** Empty input has a deliberate default, and mandatory locality never returns a hosted-only recommendation.

### 5.3 Rebuild vector database recommendations

- [x] Add vector count, dimensions, QPS, concurrency, filter selectivity, tenant count, replication, availability, backup, and migration inputs.
- [x] Separate required capabilities from preferences.
- [x] Exclude candidates missing required filtering, deployment, hybrid, quantization, or availability capabilities.
- [x] Add capacity notes and operational-risk explanations.
- [x] Ensure cost sensitivity does not override hard operational requirements.

**Likely files:** `src/core/vector-databases.ts`, `schemas/workload.ts`, `data/knowledge/vector-databases.json`
**Acceptance:** Every returned database satisfies required capabilities, and large-scale recommendations use vector workload rather than document count alone.

### 5.4 Repair scale classification

- [x] Remove accidental overlap or introduce explicit precedence rules.
- [x] Classify using documents, chunks/vectors, traffic, and deployment constraints.
- [x] Give `single-document` and `offline-local` explicit semantic handling.
- [x] Validate scale-band architecture references against pattern capabilities.
- [x] Detect unreachable bands during data validation.

**Likely files:** `data/knowledge/scale-bands.json`, `src/core/scale.ts`, `src/core/validate-data.ts`
**Acceptance:** One-document and offline cases reach their intended classifications, and no scale band is unreachable.

---

## Phase 6: Implementation blueprint

### 6.1 Define the blueprint schema

- [x] Add a typed output schema for architecture graph, ingestion, records, indexes, retrieval, authorization, freshness, generation, caching, observability, deployment, and open decisions.
- [x] Mark values as required, recommended default, optional, or unresolved.
- [x] Attach provenance to every recommendation: requirement, rule, knowledge entry, or policy default.

**Likely files:** `schemas/blueprint.ts`
**Acceptance:** The blueprint can be validated independently of its human-readable rendering.

### 6.2 Generate ingestion and data contracts

- [x] Return an ordered ingestion DAG.
- [x] Define canonical source, document, chunk, table, image, and ACL metadata.
- [x] Define stable IDs, versioning, deletion tombstones, and lineage.
- [x] Include extraction quality gates and failed-document handling.

**Likely files:** `src/core/blueprint/ingestion.ts`
**Acceptance:** The result tells an implementer what records to create and how derived data remains traceable to source data.

### 6.3 Generate retrieval and generation contracts

- [x] Return index layout and filtering order.
- [x] Return initial candidate counts, fusion method, reranking depth, deduplication, and context budget.
- [x] Define authorization enforcement points.
- [x] Define citation, abstention, conflict, and structured-tool policies.
- [x] Define fallbacks for empty retrieval, low confidence, timeout, and partial source failure.

**Likely files:** `src/core/blueprint/retrieval.ts`, `src/core/blueprint/generation.ts`
**Acceptance:** The output contains a coherent request path from user identity and query through answer and citations.

### 6.4 Generate operations and deployment guidance

- [x] Return deployment topology, required services, queues, workers, indexes, and cache boundaries.
- [x] Define required logs, traces, metrics, and alert categories.
- [x] Define backup, restore, reindex, migration, and rollback considerations.

**Likely files:** `src/core/blueprint/operations.ts`
**Acceptance:** The plan covers the lifecycle beyond the initial retrieval query.

---

## Phase 7: Evaluation and release gates

### 7.1 Expand evaluation inputs

- [x] Accept explicit retrieval, answer, citation, abstention, leakage, latency, throughput, cost, and freshness targets.
- [x] Distinguish required release gates from monitoring-only metrics.
- [x] Recommend a threshold-establishment process when targets are unknown.

**Likely files:** `schemas/evaluation.ts`, `src/core/evaluation.ts`
**Acceptance:** An evaluation plan can state pass/fail criteria rather than only metric names.

### 7.2 Generate representative test plans

- [x] Define golden, adversarial, unanswerable, permission, freshness, multilingual, modality, and failure-recovery slices.
- [x] Specify minimum sample composition or explain why it must be derived from traffic.
- [x] Require production-like filter selectivity and corpus distributions for capacity tests.

**Acceptance:** Every mandatory control has at least one negative and positive validation fixture.

### 7.3 Connect design decisions to experiments

- [x] Attach an experiment to chunking, reranking, GraphRAG, query expansion, caching, compression, and other complexity-increasing choices.
- [x] Define baseline, candidate, success metric, guardrail, and rollback condition.
- [x] Return decisions that can be removed when they do not justify their complexity.

**Acceptance:** No expensive enhancement is recommended without a way to demonstrate its value.

---

## Phase 8: Knowledge integrity and evidence quality

### 8.1 Expand reference validation

- [x] Validate scale-band architecture references.
- [x] Validate diagnostic metric references.
- [x] Validate component relationships and blueprint defaults.
- [x] Detect unused rules, traits, aliases, and knowledge entries.
- [x] Detect contradictory capability declarations.

**Likely files:** `src/core/knowledge.ts`, `src/core/validate-data.ts`, validation tests
**Acceptance:** Every semantic reference in the corpus is checked during `npm run validate:data`.

### 8.2 Add structural integrity checks

- [x] Detect overlapping and unreachable scale classifications.
- [x] Detect invalid min/max ranges and impossible requirements.
- [x] Detect recommendations that contradict their own declared scale or locality.
- [x] Detect missing cost profiles, tags, confidence, citations, and review dates.

**Acceptance:** Known scale-band and cross-section inconsistencies fail validation.

### 8.3 Improve citation and default provenance

- [x] Classify evidence as research, standard, official documentation, benchmark, or operational judgment.
- [x] Require stronger evidence for security, scale, and high-impact architecture claims.
- [x] Add provenance for quantitative defaults such as chunk sizes, candidate counts, and top-k ranges.
- [x] Add optional citation reachability checks and a separate link-health report.
- [x] Retain staleness reporting and define review cadence by evidence type.

**Acceptance:** Users can distinguish documented fact, research result, and curated engineering judgment.

---

## Phase 9: MCP tool redesign and compatibility

### 9.1 Add v0.2 tools

- [x] Add `analyze_rag_specification`.
- [x] Add `design_rag_implementation`.
- [x] Add `recommend_retrieval_stack`.
- [x] Add `recommend_ingestion_pipeline`.
- [x] Add `recommend_chunking_configuration`.
- [x] Add `recommend_embedding_configuration`.
- [x] Add `recommend_vector_store`.
- [x] Add or revise `build_rag_evaluation_plan`.

**Likely files:** `src/tools/register.ts`, new focused tool registration modules
**Acceptance:** Each tool has a narrow purpose, typed input, structured output, and concise tool description.

### 9.2 Return structured and readable output

- [x] Use MCP structured content/output schemas where supported by the project SDK contract.
- [x] Preserve a compact readable summary for LLM clients.
- [x] Avoid returning the entire knowledge entry when IDs and selected evidence are sufficient.
- [x] Include schema and knowledge versions in advisory results.

**Acceptance:** Clients can consume results without reparsing formatted JSON text as the only contract.

### 9.3 Preserve and deprecate existing tools

- [x] Implement existing tools as wrappers over the new core where practical.
- [x] Document changed behavior and deprecated fields.
- [x] Add a migration guide with example old and new calls.
- [x] Define the removal version rather than removing tools immediately.

**Likely files:** `README.md`, `docs/migration-v0.2.md`, tool tests
**Acceptance:** Existing clients continue to receive valid responses through the migration window.

---

## Phase 10: Test strategy and release validation

### 10.1 Add semantic unit tests

- [x] Test `all`, `any`, and `none` rule behavior.
- [x] Test aliases, unknown values, contradictions, and missing values.
- [x] Test hard constraints independently from scoring.
- [x] Test score breakdown and stable tie-breaking.
- [x] Test confidence changes as specification completeness changes.

### 10.2 Add compositional golden scenarios

- [x] Review and approve expected blueprints for at least ten representative workloads.
- [x] Include combined security, freshness, multimodal, structured, multilingual, and latency requirements.
- [x] Include intentionally incompatible specifications.
- [x] Include workloads where the correct result is to request more information.

**Acceptance:** Golden tests verify architecture composition and mandatory controls, not merely whether one expected ID appears in the top three.

### 10.3 Add invariants and property tests

- [x] Assert that selected components never violate hard requirements.
- [x] Assert monotonic behavior where appropriate as corpus scale or requirements increase.
- [x] Assert that unsurfaced candidates cannot change downstream plans.
- [x] Assert no scale classifications are unreachable.
- [x] Assert output is deterministic for semantically equivalent normalized input.

### 10.4 Add end-to-end MCP tests

- [x] Test MCP initialization over Streamable HTTP.
- [x] Test tool discovery and invocation through the real transport.
- [x] Test invalid, missing, and closed sessions.
- [x] Test graceful shutdown and transport cleanup.
- [x] Test representative structured outputs against their schemas.

**Likely files:** `test/server.test.ts`, `test/mcp-e2e.test.ts`
**Acceptance:** Tests exercise the real server and SDK transport rather than only a fake tool registry.

### 10.5 Run the release checklist

- [x] Run `npm run validate:data`.
- [x] Run `npm test`.
- [x] Run `npm run report:stale`.
- [x] Build and smoke-test the Docker image.
- [x] Exercise all public tools with representative calls.
- [x] Update knowledge version, application version, README, and migration documentation.

---

## Recommended pull request sequence

1. **Baseline fixtures and ADRs** — Phase 0.
2. **Workload specification and normalization** — Phases 1 and 2.1–2.3.
3. **Explicit rule semantics** — Phase 2.4.
4. **Compositional architecture types and controls** — Phases 3.1–3.2.
5. **Architecture composition and plan provenance** — Phases 3.3–3.4.
6. **Hard constraints, scoring, and confidence** — Phase 4.
7. **Chunking and embedding selectors** — Phases 5.1–5.2.
8. **Vector database and scale selectors** — Phases 5.3–5.4.
9. **Implementation blueprint** — Phase 6.
10. **Evaluation and release gates** — Phase 7.
11. **Knowledge integrity and evidence provenance** — Phase 8.
12. **MCP v0.2 tools and compatibility wrappers** — Phase 9.
13. **End-to-end validation and release** — Phase 10.

## Progress log

Record meaningful scope or design changes here.

| Date | Phase/Task | Update | Decision or blocker |
| --- | --- | --- | --- |
| 2026-07-10 | Plan created | Initial v0.2 roadmap captured from project audit. | Begin with Phase 0 baseline and ADRs. |
| 2026-07-10 | Phase 0 complete | Captured ten v0.1 golden workloads and accepted four architecture decisions. | Use a layered component graph; filter hard requirements before scoring; keep legacy tools through v0.3; place concrete provider examples in an optional versioned catalog. |
| 2026-07-10 | Phase 1 complete | Added the typed workload contract and deterministic completeness analyzer with golden-scenario coverage. | Preserve missing, zero, and false values; block selection on missing scale or authorization facts and on contradictions; treat other gaps as confidence-lowering questions. |
| 2026-07-10 | Phase 2 complete | Added six versioned vocabularies, alias and unknown-term diagnostics, cross-corpus vocabulary validation, and explicit rule conditions. | Exclude unknown terms from decisions but preserve them in diagnostics; use top-level `all`, `any`, and `none` groups without nested groups; require both latency and cost constraints for `latency-cost-sensitive`. |
| 2026-07-11 | Phase 3 complete | Added typed architecture layers, classified all 23 patterns, derived mandatory controls, and composed traceable selected-component plans. | Preserve the v0.1 advisory path as a compatibility surface; v0.2 downstream plans are derived only from mandatory and recommended components in the selected graph. |
| 2026-07-11 | Phase 4 complete | Added independent hard constraints, seven-dimension foundation scoring, explicit tie-breaking, and confidence calculation. | Preferences never restore excluded candidates; provider-neutral residency is enforced as a mandatory control; strict latency exclusion uses the documented 500 ms p95 threshold with qualitative latency evidence. |
| 2026-07-11 | Phase 5 complete | Added concrete chunking configurations, embedding-family selection, vector-store workload selection, and semantic scale classification. | Keep concrete models in the optional catalog; treat vector count and production-like traffic as primary store capacity inputs; resolve scale overlap through explicit single-document, offline, vector, traffic, and document precedence. |
| 2026-07-11 | Phase 6 complete | Added an independently validated implementation blueprint with provenance-bearing architecture, ingestion, retrieval, generation, authorization, freshness, caching, deployment, observability, and lifecycle contracts. | Keep blueprint generation in the core until the Phase 9 MCP contract; use immutable source/index manifests, pre-top-k authorization, typed fallbacks, and explicit unresolved decisions as implementation defaults. |
| 2026-07-11 | Phase 7 complete | Added typed evaluation targets and gates, deterministic threshold-establishment guidance, representative workload slices, mandatory-control fixtures, and removable experiments for complexity-increasing choices. | Keep the v0.1 tag-based evaluation helper compatible until Phase 9; unknown targets remain provisional monitoring thresholds until measured and approved; capacity sample duration derives from production traffic and distribution risk. |
| 2026-07-11 | Phase 8 complete | Added cross-corpus reference and structural integrity checks, evidence classifications, quantitative-default provenance, evidence-based review cadence, and a separate citation link-health report. | Keep data validation deterministic and offline; run link health separately because external availability is not a corpus-integrity signal. |
| 2026-07-11 | Phase 9 complete | Added eight focused v0.2 tools with versioned structured output while retaining the complete v0.1 compatibility surface and migration guidance. | Treat `structuredContent.result` as the v0.2 machine contract, retain compact text for clients, and defer legacy removal until v1.0. |
| 2026-07-11 | Phase 10 complete | Added ten compositional golden workloads, semantic invariants, and real Streamable HTTP lifecycle coverage; exercised every public tool and completed data, stale, test, Docker build, and container smoke checks. | Export a lifecycle-owned HTTP server factory so transport tests use ephemeral loopback ports and verify deterministic session cleanup without changing production startup behavior. |
| 2026-07-11 | Plan closed | Marked the v0.2 implementation plan complete after the `Complete v0.2 RAG decision engine` commit landed with all phases checked off and release documentation in place. | Keep this plan as the implementation record for v0.2; future work should start a new plan rather than reopening completed phases. |
