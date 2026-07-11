# RAG Visual Guidance v0.3 Implementation Plan

**Status:** Planned
**Created:** 2026-07-11
**Target:** Additive `v0.3` visual-guidance contract and companion interactive renderer
**Purpose:** Extend the RAG decision engine from text and structured implementation guidance into deterministic, workload-specific architecture diagrams, walkthroughs, and constraint-safe alternative comparisons.

## How to use this plan

- Complete tasks in order unless a task explicitly says it can run in parallel.
- Mark a task complete only after implementation, tests, documentation, and acceptance criteria are complete.
- Keep every existing v0.1 and v0.2 MCP tool operational and contract-compatible.
- Generate text, visual models, and rendered diagrams from the same planner and blueprint results.
- Treat visualized architectures as implementation guidance, not evidence that a design has passed workload validation.
- Do not display simulated chunks, embeddings, rankings, or answer quality unless they are computed from caller-supplied representative data.
- Update this document when scope, dependencies, or contract decisions change.

Task status markers:

- `[ ]` Not started
- `[~]` In progress
- `[x]` Complete
- `[!]` Blocked, with the blocking reason written below the task

## Product outcome

Given a valid workload specification, the MCP must be able to return:

1. The existing textual and structured architecture recommendation.
2. A deterministic visual model of the recommended system.
3. Separate ingestion, query, deployment, lifecycle, and validation views.
4. Step-by-step walkthroughs for normal, security, freshness, deletion, and failure scenarios when applicable.
5. A simpler baseline, runner-up, and enhanced option only when each option satisfies all hard requirements.
6. A structural comparison that explains what changes, why it changes, and how the trade-offs should be validated.
7. A text-safe diagram fallback for clients that cannot host the interactive renderer.

## Definition of done for v0.3

The visual-guidance release is complete when:

1. Every visual node, edge, group, step, and alternative validates against a versioned schema.
2. The architecture graph uses semantic relationships rather than source-order or generic sequential connections.
3. Required authorization, tenancy, locality, residency, freshness, deletion, and audit controls appear at their actual enforcement points.
4. Every valid alternative preserves mandatory controls and passes the same hard-constraint checks as the primary recommendation.
5. Rejected or incompatible options are never presented as deployable alternatives.
6. Identical normalized workloads produce byte-stable visual structures and Mermaid output.
7. Every visual explanation carries provenance from a requirement, rule, knowledge entry, or policy default.
8. Existing MCP clients continue to receive the unchanged v0.1 and v0.2 tool contracts.
9. A companion interface can render the structured result as an accessible, responsive, interactive walkthrough.
10. All repository validation, tests, staleness checks, and public-tool smoke tests pass.

## Scope boundaries

### In scope

- Provider-neutral visual schema and visual-plan generator.
- Semantic system, ingestion, query, deployment, lifecycle, and validation graphs.
- Normal, permission, freshness, deletion, empty-retrieval, and dependency-failure walkthroughs.
- Constraint-safe alternative composition and structural comparison.
- Deterministic Mermaid fallback.
- New additive MCP tool for visual guidance.
- A documented renderer contract for a React client.
- Companion interactive renderer modeled on the stage rail and panels in RL Interactive Labs.

### Out of scope for v0.3

- Runtime LLM calls or live web research.
- Uploading or storing private documents in this public MCP server.
- Fabricated embedding projections, retrieval rankings, latency, cost, or quality results.
- Server-side persistence of workload specifications or visual plans.
- Automatic deployment of the proposed RAG system.
- Removal or incompatible mutation of existing MCP tools.
- A full corpus-backed retrieval simulator; this remains a separately approved follow-up.

---

## Phase 0: Baseline, terminology, and architecture decisions

### 0.1 Capture visual-guidance baselines

- [ ] Record current `design_rag_implementation` structured output for the ten approved Phase 10 workloads.
- [ ] Add fixtures that preserve current architecture, blueprint, retrieval, deployment, and evaluation output before graph semantics change.
- [ ] Record known graph limitations, especially the current generic sequential `feeds` edges, as transition expectations.
- [ ] Add a fixture for each mandatory-control family and each eligible retrieval foundation.

**Likely files:** `test/fixtures/visual-guidance-baseline-v0.2.ts`, `test/blueprint.test.ts`, `test/phase10-golden.test.ts`

**Acceptance:** Reviewers can distinguish intended semantic-graph changes from accidental changes to the existing recommendation engine.

### 0.2 Record architecture decisions

- [ ] Write an ADR declaring structured visual data as the source of truth and Mermaid/React as renderers.
- [ ] Write an ADR defining the MCP-server and companion-renderer boundary.
- [ ] Write an ADR for alternative composition and the rule that every displayed alternative must pass hard constraints.
- [ ] Write an ADR distinguishing architectural walkthroughs from corpus-backed simulations.
- [ ] Decide versioning: preserve existing v0.2 output schemas and add a new visualization schema version nested inside the additive v0.3 tool result.

**Likely files:** `docs/decisions/0005-visual-model-source-of-truth.md`, `docs/decisions/0006-visual-renderer-boundary.md`, `docs/decisions/0007-constraint-safe-alternatives.md`, `docs/decisions/0008-guidance-versus-simulation.md`

**Acceptance:** Schema ownership, rendering responsibility, compatibility, privacy, and simulation boundaries are agreed before implementation.

### 0.3 Define controlled visual terminology

- [ ] Define node kinds, lanes, dispositions, relationships, scenario types, view types, and comparison-change types.
- [ ] Map existing architecture layers, blueprint dispositions, service kinds, and policy contracts to the visual vocabulary.
- [ ] Document when a relationship is directional, conditional, invalidating, or observational.
- [ ] Define stable ordering for lanes, groups, nodes, edges, walkthrough steps, and alternatives.

**Acceptance:** Generators and renderers share one documented vocabulary and never infer semantics from labels.

---

## Phase 1: Semantic implementation graph

### 1.1 Replace generic architecture edges

- [ ] Stop connecting selected architecture components merely by array position.
- [ ] Generate architecture relationships from component responsibilities and curated relationships.
- [ ] Preserve `requires`, `feeds`, `enforces`, `observes`, and `invalidates` where already modeled.
- [ ] Add narrowly defined relationship values required by real request paths, including `filters`, `publishes-to`, and `fallback-to`, if approved in Phase 0.
- [ ] Attach disposition and provenance to every edge.

**Likely files:** `schemas/blueprint.ts`, `src/core/blueprint/index.ts`, new `src/core/blueprint/architecture.ts`, `data/knowledge/architecture-components.json`

**Acceptance:** The implementation graph describes actual dependencies and enforcement rather than producing a cosmetic chain.

### 1.2 Connect ingestion, query, and lifecycle semantics

- [ ] Map ingestion DAG dependencies to source, parsing, normalization, chunking, embedding, quality-gate, and publication nodes.
- [ ] Map index contracts to the ingestion stages that publish them and retrieval stages that consume them.
- [ ] Map retrieval stages into an ordered query path with candidate counts, timeouts, fusion, deduplication, and context budgets.
- [ ] Place authorization before unauthorized content can enter ranking, context, caches, logs, or citations.
- [ ] Connect freshness and deletion events to publication, cache invalidation, tombstones, and superseded index versions.
- [ ] Connect observability contracts to the services, stages, and controls they measure.
- [ ] Connect fallbacks to the dependency or decision that triggers them.

**Likely files:** `src/core/blueprint/ingestion.ts`, `src/core/blueprint/retrieval.ts`, `src/core/blueprint/generation.ts`, `src/core/blueprint/operations.ts`, `src/core/blueprint/architecture.ts`

**Acceptance:** A reviewer can trace source-to-index, identity-to-answer, update-to-queryable, deletion-to-invalidation, and failure-to-fallback paths.

### 1.3 Validate semantic graph integrity

- [ ] Reject edges that reference unknown nodes.
- [ ] Reject duplicate node and edge IDs.
- [ ] Detect cycles in views that must be acyclic while allowing explicitly modeled retry or feedback loops.
- [ ] Require every selected component and mandatory control to appear in at least one relevant view.
- [ ] Require every request path to terminate in answer, abstention, typed failure, or approved fallback.
- [ ] Require every edge to carry provenance.

**Likely files:** `schemas/blueprint.ts`, `src/core/integrity.ts`, `test/blueprint.test.ts`, new `test/semantic-graph.test.ts`

**Acceptance:** Invalid execution or enforcement graphs fail deterministic validation.

---

## Phase 2: Visual guidance schema

### 2.1 Define the visual schema

- [ ] Add `RagVisualGuidanceSchema` with a nested `visualizationSchemaVersion` starting at `0.1`.
- [ ] Define schemas for visual views, nodes, edges, groups, properties, legends, walkthroughs, alternatives, and comparisons.
- [ ] Require stable IDs, human labels, machine-readable kinds, lanes, dispositions, summaries, reasons, configuration, and provenance.
- [ ] Allow view-specific layout hints without encoding pixel positions as authoritative server data.
- [ ] Bound label, explanation, property, node, edge, and alternative counts.
- [ ] Export inferred TypeScript types with `Schema`-suffixed schema exports.

**Likely files:** new `schemas/visualization.ts`, `schemas/blueprint.ts`

**Acceptance:** A complete visual-guidance result validates independently of MCP transport and any specific renderer.

### 2.2 Define supported views and lanes

- [ ] Define `system`, `ingestion`, `query`, `deployment`, `lifecycle`, and `validation` view kinds.
- [ ] Define `ingestion`, `query`, `governance`, and `operations` lanes.
- [ ] Permit a node to appear in multiple views by stable ID without duplicating its underlying recommendation identity.
- [ ] Define group semantics for services, indexes, tenant boundaries, trust boundaries, caches, and external dependencies.
- [ ] Define a legend that does not rely on color alone.

**Acceptance:** Renderers can build lane diagrams and focused flows without reverse-engineering blueprint text.

### 2.3 Define walkthrough and comparison schemas

- [ ] Define walkthrough scenarios for normal query, permission decision, freshness update, source deletion, empty retrieval, retriever timeout, reranker timeout, and partial source failure.
- [ ] Require every step to reference valid nodes and edges.
- [ ] Define alternative roles: `simpler-baseline`, `recommended`, `runner-up`, and `enhanced`.
- [ ] Define comparison changes: `added`, `removed`, `changed`, and `unchanged`.
- [ ] Attach trade-offs, validation experiments, hard-requirement status, and provenance to alternatives.

**Acceptance:** A renderer can animate a scenario and produce a structural diff without recomputing planner decisions.

---

## Phase 3: Recommended-system visual views

### 3.1 Build the visual orchestration layer

- [ ] Add a single orchestration function that accepts a workload and knowledge base and calls the existing analyzer, planner, blueprint, and evaluation engine once.
- [ ] Build all views from those shared results.
- [ ] Prevent individual view generators from independently selecting components or defaults.
- [ ] Normalize and sort all output deterministically before schema validation.

**Likely files:** new `src/core/visualization/index.ts`, `src/core/visualization/shared.ts`

**Acceptance:** Text, blueprint, evaluation, and visual output cannot disagree because of duplicated selection logic.

### 3.2 Generate the system overview

- [ ] Render selected architecture components by layer and lane.
- [ ] Show mandatory controls as gates or boundaries at their implementation points.
- [ ] Show indexes, queues, workers, caches, services, and policy engines as typed nodes.
- [ ] Group trust boundaries, deployment boundaries, tenants, and external sources when present.
- [ ] Include concise reasons and starting configuration on every important node.

**Likely files:** new `src/core/visualization/system.ts`

**Acceptance:** The overview communicates the complete selected architecture without implying a false linear pipeline.

### 3.3 Generate ingestion and query views

- [ ] Generate an ingestion view from the validated DAG, record contracts, indexes, quality gates, and failure actions.
- [ ] Generate a query view from identity, query transformation, retrieval, authorization, fusion, reranking, context construction, generation, citation, and abstention contracts.
- [ ] Show candidate counts, timeouts, filtering order, context budget, and typed fallbacks where supplied.
- [ ] Keep ingestion-time and query-time stages distinct.

**Likely files:** new `src/core/visualization/ingestion.ts`, `src/core/visualization/query.ts`

**Acceptance:** Users can separately understand how data becomes queryable and how a request becomes an answer.

### 3.4 Generate deployment, lifecycle, and validation views

- [ ] Generate deployment topology from service contracts, queues, workers, indexes, caches, and deployment requirements.
- [ ] Generate lifecycle flows for backup, restore, migration, reindex, rollback, freshness, and deletion.
- [ ] Generate a validation view linking architecture decisions to experiments, release gates, monitoring metrics, and representative slices.
- [ ] Mark unresolved decisions and the information needed to resolve them.

**Likely files:** new `src/core/visualization/deployment.ts`, `src/core/visualization/lifecycle.ts`, `src/core/visualization/validation.ts`

**Acceptance:** The visual result covers implementation and operations beyond the happy-path retrieval query.

---

## Phase 4: Guided walkthroughs

### 4.1 Generate the normal-query walkthrough

- [ ] Create deterministic steps from identity and query receipt through retrieval, context construction, generation, citations, and telemetry.
- [ ] Highlight the exact nodes and edges active at each step.
- [ ] Include inputs, outputs, configuration, and user-facing explanation.
- [ ] End in answer, abstention, or a typed fallback rather than assuming successful generation.

**Likely files:** new `src/core/visualization/walkthrough.ts`

**Acceptance:** A renderer can reproduce a stage rail similar to RL Interactive Labs without embedding domain logic in React.

### 4.2 Generate control-specific walkthroughs

- [ ] Generate permission and tenant-isolation scenarios only when those controls are selected.
- [ ] Generate freshness and deletion scenarios only when relevant requirements or controls exist.
- [ ] Show allow and deny outcomes for security scenarios.
- [ ] Show publication, supersession, tombstone, and cache invalidation for lifecycle scenarios.
- [ ] Ensure protected IDs, snippets, scores, cache entries, and citations never cross a denied path.

**Acceptance:** Mandatory controls are visually testable behaviors rather than decorative architecture labels.

### 4.3 Generate failure walkthroughs

- [ ] Generate empty-retrieval, retriever-timeout, reranker-timeout, parser-failure, and partial-source-failure scenarios where contracts exist.
- [ ] Highlight the failed dependency and selected fallback.
- [ ] Distinguish fail-open, fail-closed, degraded, retry, and abstain behaviors.
- [ ] Prevent a failure path from silently terminating without an explicit outcome.

**Acceptance:** The visual guidance communicates degraded behavior and safety boundaries as clearly as the normal path.

---

## Phase 5: Constraint-safe alternatives and comparison

### 5.1 Compose complete architecture options

- [ ] Add `composeArchitectureOptions` or an equivalently explicit core API.
- [ ] Apply normalization, contradictions, and hard constraints before composing any option.
- [ ] Preserve mandatory controls in every valid option.
- [ ] Compose each eligible foundation with compatible context, query, generation, and operations components.
- [ ] Re-run compatibility and duplicate-responsibility checks after composition.
- [ ] Deduplicate materially equivalent options.

**Likely files:** new `src/core/planner/options.ts`, `src/core/planner/compose.ts`, `src/core/planner/constraints.ts`

**Acceptance:** Every returned option is a coherent architecture, not a foundation name substituted into the primary graph.

### 5.2 Select alternative roles

- [ ] Select the recommended option from the existing planner policy.
- [ ] Select a simpler baseline only if it remains hard-requirement compatible.
- [ ] Select the next eligible materially different option as runner-up.
- [ ] Build an enhanced option only from compatible optional components with associated experiments.
- [ ] Limit alternatives to a configurable maximum with a small safe default.
- [ ] Keep incompatible educational examples separate from deployable alternatives.

**Acceptance:** Alternative labels are meaningful, deterministic, and never imply that an excluded architecture is safe to deploy.

### 5.3 Generate structural comparisons

- [ ] Diff nodes, edges, configuration, services, controls, experiments, and lifecycle implications by stable ID.
- [ ] Explain quality, latency, cost, operational burden, migration effort, team familiarity, and evidence-confidence changes.
- [ ] Link complexity-increasing changes to a baseline, success metric, guardrail, rollback condition, and removal decision.
- [ ] Highlight invariant mandatory controls separately from optional differences.

**Likely files:** new `src/core/visualization/comparison.ts`, `src/core/evaluation.ts`

**Acceptance:** Users can see exactly what changes between options and how to validate whether the added complexity is worthwhile.

---

## Phase 6: Deterministic text-safe rendering

### 6.1 Generate Mermaid diagrams

- [ ] Render each supported visual view as deterministic Mermaid flowchart text.
- [ ] Use stable sanitized node identifiers independent of display labels.
- [ ] Escape user-derived and corpus-derived labels safely.
- [ ] Avoid raw HTML, executable links, click handlers, or renderer-specific unsafe directives.
- [ ] Encode disposition, lane, and relationship semantics using accessible labels as well as styling.
- [ ] Bound output size and provide a compact system view when the full view exceeds the limit.

**Likely files:** new `src/core/visualization/mermaid.ts`, `test/mermaid.test.ts`

**Acceptance:** Mermaid output is byte-stable, safe to embed as text, and preserves the meaning of the structured view.

### 6.2 Provide a plain-text walkthrough fallback

- [ ] Render ordered walkthrough steps without relying on diagram support.
- [ ] Include selected configuration, reasons, failure behavior, and provenance summaries.
- [ ] Make the fallback concise enough for MCP clients while keeping complete detail in `structuredContent`.

**Acceptance:** Clients with no visual renderer still receive equivalent guidance.

### 6.3 Defer binary image rendering

- [ ] Document why structured visual data and Mermaid are the portable v0.3 outputs.
- [ ] Record SVG or raster snapshots as a future renderer concern rather than a server contract requirement.
- [ ] Confirm that adding optional image content later will not change the structured visual schema.

**Acceptance:** The core contract is not coupled to one client’s support for binary images or interactive content.

---

## Phase 7: MCP v0.3 tool and compatibility

### 7.1 Register the visual-guidance tool

- [ ] Add `visualize_rag_implementation` as a focused additive tool.
- [ ] Accept the existing typed workload plus requested views, alternative-selection options, and scenario selection.
- [ ] Reject unsupported view or scenario values through the input schema.
- [ ] Return a compact textual summary, Mermaid fallback, and complete structured visual guidance.
- [ ] Include application, knowledge, tool-contract, and visualization-schema versions.

**Likely files:** new `src/tools/register-v03.ts`, `src/mcp.ts`, `src/tools/common.ts`, `schemas/visualization.ts`

**Acceptance:** Tool discovery and invocation work over real Streamable HTTP and return output that validates against the declared schema.

### 7.2 Preserve existing contracts

- [ ] Keep v0.1 tool names and behavior available.
- [ ] Keep all v0.2 input and output schemas unchanged.
- [ ] Do not add visualization fields to strict existing schemas unless separately versioned.
- [ ] Document which version identifies the application, knowledge corpus, MCP envelope, and visualization model.
- [ ] Update migration guidance without changing the previously documented v1.0 legacy-removal window.

**Likely files:** `src/tools/register.ts`, `src/tools/register-v02.ts`, `docs/migration-v0.2.md`, new `docs/migration-v0.3.md`

**Acceptance:** Existing tool tests and golden fixtures pass without consumer-visible contract changes.

### 7.3 Add output controls

- [ ] Allow callers to request a subset of views.
- [ ] Apply a small default alternative count and enforce a maximum.
- [ ] Support compact and full detail levels without changing recommendation semantics.
- [ ] Report omitted views or truncated optional detail explicitly.

**Acceptance:** Visual guidance remains useful within practical MCP response limits.

---

## Phase 8: Companion interactive renderer

This phase is implemented in the chosen frontend repository, while this repository owns the renderer-neutral contract and contract fixtures.

### 8.1 Publish the renderer contract

- [ ] Add representative structured fixtures for baseline business, secure/fresh PDF, multimodal, structured, graph, offline, multilingual, conversational, and high-throughput workloads.
- [ ] Document node, edge, group, walkthrough, alternative, and comparison semantics.
- [ ] Document stable IDs, ordering, version negotiation, and unknown-kind handling.
- [ ] Document graceful fallback when a newer server emits an unknown optional node or relationship kind.

**Likely files:** `docs/visual-guidance-contract.md`, `test/fixtures/visual-guidance/`

**Acceptance:** A renderer can be developed and tested without importing server internals.

### 8.2 Build reusable visual components

- [ ] Reuse or extract the stage rail, panel, graph canvas, run controls, theme primitives, and narration patterns from RL Interactive Labs where appropriate.
- [ ] Add `RagArchitectureViewer`, `SystemOverview`, `IngestionFlow`, `QueryFlow`, `DeploymentTopology`, `LifecycleFlow`, and `ValidationView` components.
- [ ] Add a provenance and configuration detail panel.
- [ ] Render server-provided semantics rather than reconstructing planner logic in the browser.

**Frontend acceptance:** Every contract fixture renders without custom workload-specific branches.

### 8.3 Build walkthrough and comparison interactions

- [ ] Add previous, next, run, pause, reset, speed, and scenario controls.
- [ ] Highlight active nodes and edges from walkthrough references.
- [ ] Add recommended, simpler, runner-up, and enhanced option switching.
- [ ] Add a structural difference mode for added, removed, changed, and invariant elements.
- [ ] Display trade-offs, validation experiments, confidence, and unresolved decisions.

**Frontend acceptance:** Users can understand the recommended request path and compare valid alternatives without reading raw JSON.

### 8.4 Meet accessibility and responsive-layout requirements

- [ ] Provide keyboard navigation for views, stages, scenarios, and alternatives.
- [ ] Support reduced motion and pause all automatic animation.
- [ ] Use shape, icon, text, and accessible labels in addition to color.
- [ ] Provide an equivalent ordered textual description for each diagram.
- [ ] Support common desktop and tablet viewports without clipping stage detail.
- [ ] Preserve readable behavior on narrow screens using focused views rather than shrinking the complete topology beyond legibility.

**Frontend acceptance:** Automated accessibility checks pass and core flows are usable without animation, mouse input, or color perception.

---

## Phase 9: Security, privacy, and misuse resistance

### 9.1 Sanitize visual content

- [ ] Escape all text sent to Mermaid or other markup renderers.
- [ ] Reject or normalize control characters and unsafe identifier content.
- [ ] Prohibit raw HTML, scripts, click directives, and executable URLs in generated diagrams.
- [ ] Limit nested groups, node count, edge count, explanation length, and total rendered size.
- [ ] Add adversarial tests using malicious labels and unusually large inputs.

**Acceptance:** Untrusted workload values cannot inject active content or produce unbounded visual output.

### 9.2 Preserve the public read-only boundary

- [ ] Keep the MCP stateless and read-only.
- [ ] Do not store visual plans, workload specifications, queries, or documents server-side.
- [ ] Do not place workload details in public, server-logged, or shareable URLs.
- [ ] Make any future share/export action an explicit client-side operation.
- [ ] Document that sensitive workloads should be minimized before sending them to a public endpoint.

**Acceptance:** Visual guidance does not introduce secrets, write operations, persistence, or a new authentication requirement.

### 9.3 Prevent misleading visual claims

- [ ] Mark architectural defaults as required, recommended, optional, or unresolved.
- [ ] Distinguish qualitative estimates from measured workload results.
- [ ] Never draw embedding scatter plots, ranked results, or quality outcomes without computed representative data.
- [ ] Attach validation experiments to every complexity-increasing recommendation.
- [ ] Show planner confidence and information-gain questions in the visual result.

**Acceptance:** The interface cannot reasonably be mistaken for proof that an untested architecture meets production requirements.

---

## Phase 10: Testing, documentation, and release

### 10.1 Add schema and invariant tests

- [ ] Test every visual schema independently.
- [ ] Test node, edge, group, walkthrough, comparison, and provenance reference integrity.
- [ ] Test deterministic ordering and byte-stable serialization.
- [ ] Test graph termination and mandatory-control coverage.
- [ ] Test Mermaid escaping and size limits.

**Likely files:** `test/visualization-schema.test.ts`, `test/visualization.test.ts`, `test/mermaid.test.ts`

**Acceptance:** Malformed or semantically inconsistent visual results fail before leaving the core.

### 10.2 Add golden workload coverage

- [ ] Generate approved visual fixtures for all ten Phase 10 workloads.
- [ ] Assert that security, freshness, multimodal, structured, graph, offline, multilingual, conversational, and high-throughput differences appear in the appropriate views.
- [ ] Assert that equivalent normalized inputs produce identical visual guidance.
- [ ] Assert that removing an unsurfaced candidate cannot change the primary visual plan.

**Likely files:** `test/visualization-golden.test.ts`, `test/fixtures/visual-guidance/`

**Acceptance:** Visual behavior is stable across the representative workload suite.

### 10.3 Add alternative-composition tests

- [ ] Prove every displayed alternative passes hard constraints.
- [ ] Prove mandatory controls appear in every alternative.
- [ ] Prove local-only, residency, authorization, scale, and required-capability exclusions remain enforced.
- [ ] Prove the simpler option is omitted when simplification would violate requirements.
- [ ] Prove enhanced options contain removable experiments and rollback conditions.

**Likely files:** `test/planner-options.test.ts`, `test/visualization-comparison.test.ts`

**Acceptance:** No test workload can surface an unsafe or incoherent alternative.

### 10.4 Add MCP and lifecycle tests

- [ ] Test tool registration, output schema discovery, invocation, and compact/full controls.
- [ ] Exercise `visualize_rag_implementation` over a real Streamable HTTP lifecycle.
- [ ] Verify existing public tools retain their contracts.
- [ ] Test response-size limits and deterministic truncation behavior.
- [ ] Test session cleanup and server shutdown with visual-tool calls in flight.

**Likely files:** `test/tools.test.ts`, `test/mcp-e2e.test.ts`, new `test/visualization-tools.test.ts`

**Acceptance:** The tool works over the public transport without regressing session handling or compatibility.

### 10.5 Document and release

- [ ] Update README tool documentation and add one compact visual-guidance example.
- [ ] Add the visual contract, renderer integration, security, and migration documentation.
- [ ] Update application version while preserving explicit tool-contract versions.
- [ ] Update knowledge version only if curated knowledge data changes.
- [ ] Run `npm run validate:data`.
- [ ] Run `npm test`.
- [ ] Run `npm run report:stale`.
- [ ] Run `npm run report:links` only if citation URLs change.
- [ ] Build and smoke-test the Docker image.
- [ ] Exercise every public tool with representative calls.
- [ ] Deploy and verify `/healthz`, `/version`, the existing v0.2 tools, and `visualize_rag_implementation`.

**Acceptance:** The server is deployable, compatibility is documented, all checks pass, and the public instance reports the intended build and versions.

---

## Deferred follow-up: corpus-backed interactive simulation

This is not part of the v0.3 definition of done. Start a separate plan only after the architectural visual guidance is released and validated.

Potential follow-up scope:

- Accept a bounded, explicitly supplied sample corpus and representative queries.
- Run deterministic sample chunking and retrieval locally or in an authenticated/private companion environment.
- Visualize actual chunks, query transformations, rankings, reranking changes, context packing, citations, and abstention.
- Label every value as observed, configured, estimated, or illustrative.
- Never add document upload or persistence to the current public unauthenticated MCP without a separate security and authentication design.

## Recommended pull request sequence

1. **Baselines and visual ADRs** — Phase 0.
2. **Semantic implementation graph** — Phase 1.
3. **Versioned visualization schema** — Phase 2.
4. **Recommended-system views** — Phase 3.
5. **Walkthrough scenarios** — Phase 4.
6. **Constraint-safe alternatives and comparisons** — Phase 5.
7. **Mermaid and plain-text fallbacks** — Phase 6.
8. **MCP v0.3 tool and compatibility** — Phase 7.
9. **Renderer contract fixtures** — Phase 8.1 in this repository.
10. **Interactive companion renderer** — Phases 8.2–8.4 in the selected frontend repository.
11. **Security hardening** — Phase 9.
12. **End-to-end validation and release** — Phase 10.

## Progress log

Record meaningful scope, design, and dependency changes here.

| Date | Phase/Task | Update | Decision or blocker |
| --- | --- | --- | --- |
| 2026-07-11 | Plan created | Defined the visual-guidance contract, semantic graph prerequisite, alternative-composition rules, renderer boundary, security constraints, and staged delivery sequence. | Keep structured visual data authoritative; keep the MCP stateless; defer corpus-backed simulation; preserve every v0.1 and v0.2 contract. |
