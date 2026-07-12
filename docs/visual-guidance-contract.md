# Visual guidance renderer contract

This document defines how a companion renderer consumes `RagVisualGuidance` visualization schema `0.1`. The structured model is authoritative. A renderer lays it out and exposes interaction; it must not infer architecture components, planner rules, requirements, or failure policy from labels.

Checked-in JSON fixtures live in `test/fixtures/visual-guidance/`. They cover baseline business documents, secure and fresh PDFs, multimodal, structured, graph, offline, multilingual, conversational, and high-throughput workloads. Each fixture contains all six view kinds and applicable walkthroughs. The baseline fixture also contains two alternatives and their structural comparison. Run `npm run generate:visual-fixtures` after an intentional generator or corpus change.

## Contract root

The JSON root is `RagVisualGuidance`, not the outer MCP tool envelope. Its `visualizationSchemaVersion` selects this contract. The root contains:

- `legend`: text and visual cues. A renderer should use its markers and must not communicate meaning through color alone.
- `claimStatus`: an explicit unvalidated-guidance marker, qualitative/target metric basis, `measuredResultsPresent: false`, planner confidence, information-gain questions, and the production-validation disclaimer.
- `alternatives`: complete, independently deployable architecture options. Exactly one has role `recommended`, and `recommendedAlternativeId` points to it.
- `walkthroughs`: ordered scenario narratives tied to one alternative.
- `comparisons`: structural differences between two alternatives.
- `provenance`: traceability back to requirements, rules, knowledge entries, or policy defaults.

All configuration and property values are data for display. They are not renderer instructions or executable content.

## Security, privacy, and claim handling

Render every server-provided string as inert text. Do not use raw HTML insertion, interpret configuration as markup, enable Mermaid `click` directives, or execute URLs from visual content. The server contract rejects unsafe stable IDs, control characters, bidirectional overrides, excessive collection sizes, and overlong explanations. Its Mermaid fallback independently normalizes text, encodes IDs, uses a fixed directive-free grammar, and caps each diagram at 60,000 characters.

`claimStatus.status` is always `architectural-guidance-unvalidated` in schema `0.1`. `metricBasis` identifies values as caller-supplied targets and qualitative estimates, not observations. A renderer must show the disclaimer, confidence level/score, and available information-gain questions near the option summary. It must not introduce embedding projections, ranked-result charts, achieved quality, latency, cost, or capacity claims unless a future, separately versioned contract supplies measured representative data and labels its provenance.

The public MCP is stateless and read-only. It does not persist workloads, queries, documents, or visual plans. Do not place workload details in a public or shareable URL. Sharing and export must be an explicit client-side action. Callers should minimize sensitive architecture and workload details before sending them to the public endpoint.

## Graph semantics

Each alternative owns a graph containing canonical `nodes`, `edges`, and `groups`, plus one or more `views`. Views reference graph elements by ID; they do not duplicate them.

### Nodes

A node is a semantic system element. `kind` selects an accessible shape or icon, `lane` identifies ingestion, query, governance, or operations responsibility, and `disposition` says whether it is required, a recommended default, optional, or unresolved. `sourceId` traces the visual node to the shared blueprint or semantic graph. `reason`, `configuration`, `properties`, and `provenance` supply the detail panel.

Renderers should display `label`; use `id` only for identity, selection, focus, deep links, and test locators. Do not derive behavior from label text.

### Edges

An edge is a directed relationship from `from` to `to`:

| Relationship | Meaning |
| --- | --- |
| `requires` | The source depends on the target. |
| `feeds` | Source output becomes target input. |
| `enforces` | The source applies a policy or control to the target. |
| `observes` | The source measures or records the target. |
| `invalidates` | A source event makes target state stale or unusable. |
| `filters` | The source restricts candidates or records passed to the target. |
| `publishes-to` | The source atomically makes material available to the target. |
| `fallback-to` | The source transfers to a bounded fallback when `condition` holds. |

Direction and relationship text remain meaningful even if layout places endpoints in an unexpected physical order. A `fallback-to` edge always has a `condition`. Edge line style may reinforce the relationship but must not be its only accessible representation.

### Groups

A group is a semantic boundary or collection, not a parent node. `memberNodeIds` identifies its members. A node can appear in more than one group, and a group may be absent from a particular view. Group kinds distinguish service, index set, tenant, trust, cache, and external-system boundaries. Render membership as a labelled region, hull, or equivalent accessible association; do not change graph connectivity.

### Views

Views are projections over an alternative's canonical graph. `nodeIds`, `edgeIds`, and `groupIds` define the exact visible subset. `lanes` defines the lanes needed by those nodes. A renderer must not add related elements merely because they exist elsewhere in the graph.

The six view kinds have focused intent:

- `system`: the high-level system and major control boundaries.
- `ingestion`: parsing, normalization, chunking, embedding, quality gates, and publication.
- `query`: the request path, authorization, retrieval, generation, citations, and bounded outcomes.
- `deployment`: services, stores, queues, workers, trust boundaries, and operational dependencies.
- `lifecycle`: update, deletion, invalidation, and rollback behavior.
- `validation`: experiments, gates, observers, and release outcomes.

`layoutHint` is advisory. `direction`, `rank`, `importance`, and `preferredGroupId` may guide layout but never override graph membership or semantics. The array order is the canonical deterministic order and should be retained for textual renderings and tie-breaking; a layout engine may choose physical positions independently.

## Walkthrough semantics

A walkthrough belongs to `alternativeId` and names one controlled `scenario`. Steps have unique stable IDs and contiguous `order` values starting at 1. For the active step:

- highlight exactly the referenced `nodeIds` and `edgeIds`;
- present `inputs`, `outputs`, `configuration`, `reason`, `explanation`, and `expectedOutcome` as declared;
- treat `behavior` as the explicit failure policy: `fail-open`, `fail-closed`, `degraded`, `retry`, or `abstain`;
- preserve step order for previous, next, run, reset, and textual fallback behavior.

An edge referenced by a step has both endpoints in that step's `nodeIds`. Scenario controls should be built from the supplied walkthroughs, not from a hard-coded assumption that every scenario exists.

## Alternative and comparison semantics

Alternative roles are `simpler-baseline`, `recommended`, `runner-up`, and `enhanced`. Each supplied option has already passed hard-constraint composition; `hardRequirements.status` is therefore `satisfied`. Role describes why an option is present, not a quality tier that the renderer should recalculate.

Trade-offs and validation experiments are part of each option. They should remain visible when switching options so users can see the cost of complexity and the evidence needed to retain it.

A comparison is directed from `fromAlternativeId` to `toAlternativeId`. Each change identifies a `node`, `edge`, `group`, or `property`:

- `added`: present in the target option;
- `removed`: present in the source option;
- `changed`: present in both with materially different semantics or configuration;
- `unchanged`: present in both and explicitly invariant.

Use `subjectId` to select the corresponding graph item. Do not diff display labels or reconstruct a comparison in the browser. The server-provided `reason`, trade-offs, and experiments explain the change.

## Stable IDs and ordering

IDs are opaque, case-sensitive machine identifiers within visualization schema `0.1`. They are stable for identical normalized input, knowledge version, and generator version. Consumers may use them for keyed rendering, focus restoration, walkthrough highlighting, comparison overlays, and snapshot assertions.

IDs are not promised to survive a semantic change, a knowledge-corpus change, or a visualization-schema major change. Never parse an ID to recover a kind, source record, or hierarchy; use the typed fields. References are scoped as follows:

- root alternative, walkthrough, comparison, and legend-entry IDs are unique in their respective arrays;
- graph node, edge, group, view, and property IDs are unique within an alternative graph;
- walkthrough node and edge references resolve within their selected alternative;
- comparison subjects resolve in the source, target, or both as required by the change kind.

Arrays are deterministic and semantically ordered where an explicit `order` exists. Otherwise retain server order for stable navigation and rendering tie-breaks. Do not use object-property order as application semantics.

## Version negotiation

The MCP response exposes four separate versions:

- `toolContractVersion` versions the outer `visualize_rag_implementation` request and response envelope;
- `visualizationSchemaVersion` versions this nested renderer contract;
- `knowledgeVersion` identifies the curated corpus used to make the recommendation;
- `applicationVersion` identifies the running server build.

A client should choose a parser by `visualizationSchemaVersion`, validate required fields, and then render. It may log the other versions for diagnostics and cache invalidation. A client that supports `0.1` must reject an unsupported major or otherwise use the MCP-provided Mermaid/plain-text fallback. It must not silently interpret an incompatible version as `0.1`.

Within a compatible version, additive optional kinds may be introduced before a renderer has a specialized component. Unknown data must not invalidate known graph structure.

## Unknown-kind handling and graceful fallback

When a newer compatible server emits an unknown optional node, relationship, or group kind:

1. Preserve the item and its stable ID in the in-memory model.
2. Render an accessible generic node, directed edge, or labelled boundary using the supplied `label`, `summary`, and text value of the unknown kind.
3. Preserve endpoints, group membership, view membership, ordering, disposition, configuration, properties, and provenance.
4. Include the item in walkthrough highlighting and comparison overlays by ID.
5. Expose the unknown kind in a diagnostic or detail panel; do not drop it or guess a known kind.

If a view cannot be rendered safely, show its ordered textual description or the server-provided Mermaid/plain-text fallback. Failure of one optional item or one view must not prevent navigation to other known views. If a required field is absent, a reference cannot resolve, or the schema version is incompatible, fail validation for that fixture or response and use the outer fallback rather than presenting a misleading partial graph.

Unknown enum values cannot pass the repository's strict Zod `0.1` schema. The graceful behavior above is a forward-compatible frontend requirement for a newer compatible producer; it is deliberately tested at the renderer boundary rather than by weakening the server's current schema.

## Fixture use

Read `test/fixtures/visual-guidance/manifest.json`, then load each listed file as a `RagVisualGuidance` root. A renderer fixture test should verify that every view opens, every referenced item resolves, every walkthrough step can be selected, alternatives can be switched, comparisons can be overlaid, and generic unknown-kind components preserve content and accessibility.

The fixtures intentionally contain no generated SVG or raster layout. Pixel output depends on the frontend's viewport, fonts, theme, motion settings, and layout engine; the structured contract remains the portable test boundary.
