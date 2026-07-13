# Visual guidance controlled vocabulary

This vocabulary is the Phase 0 contract for v0.3 generators and renderers. Machine-readable values carry meaning; labels, colors, icons, source order, and layout do not.

## Views and lanes

Views are `system`, `ingestion`, `query`, `deployment`, `lifecycle`, and `validation`.

Lanes are `ingestion`, `query`, `governance`, and `operations`. A stable node may appear in more than one view and lane reference, but retains one underlying recommendation identity. The system view may show all lanes. Focused views omit unrelated nodes explicitly rather than changing their semantics.

The renderer-neutral schema version is `0.1`, carried by `visualizationSchemaVersion` in the additive visual-guidance result. Each deployable alternative owns one canonical graph; its views reference graph nodes, edges, and groups by stable ID. Walkthroughs reference the graph belonging to their declared alternative. This keeps repeated view appearances and scenario steps from becoming duplicate recommendations.

## Node kinds

The initial node kinds are:

- Data and dependencies: `source`, `record`, `store`, `index`, `cache`, `external-dependency`.
- Ingestion: `receiver`, `parser`, `normalizer`, `chunker`, `embedder`, `quality-gate`, `publisher`.
- Query: `api`, `query-transformer`, `retriever`, `fusion`, `reranker`, `deduplicator`, `context-builder`, `generator`, `citation-checker`.
- Governance: `identity-provider`, `policy-enforcer`, `audit-sink`, `trust-boundary`, `tenant-boundary`.
- Operations: `queue`, `worker`, `observer`, `lifecycle-controller`, `validation-gate`.
- Control flow: `decision`, `outcome`.

Groups use `service-boundary`, `index-set`, `tenant-boundary`, `trust-boundary`, `cache-boundary`, or `external-system`. A boundary node is used only when the boundary participates in a path; otherwise the corresponding group kind contains its members.

Legends require both a text marker and a non-color visual cue such as shape, icon, line style, border style, or text badge. Color may enhance a renderer, but cannot be the only way it communicates lane, kind, relationship, group, or disposition.

## Dispositions

Dispositions are `required`, `recommended-default`, `optional`, and `unresolved`. They map directly from blueprint dispositions. Planner `mandatory` maps to `required`, planner `recommended` maps to `recommended-default`, planner `optional` maps to `optional`, and unresolved specification questions map to `unresolved`. Rejected components are not visual nodes in a deployable option.

## Relationships

Approved relationships are:

| Value | Meaning | Direction and behavior |
| --- | --- | --- |
| `requires` | Source cannot operate without target | Directional dependency; absence invalidates the source |
| `feeds` | Source output becomes target input | Directional data or control flow |
| `enforces` | Source applies a control to target/path | Directional and invalidating when a required enforcement point is absent |
| `observes` | Source measures target behavior | Directional and observational; not request flow |
| `invalidates` | Source event makes target state unusable | Directional lifecycle effect |
| `filters` | Source removes or admits target candidates | Directional gate; conditional on the policy decision |
| `publishes-to` | Source atomically makes a version available to target | Directional ingestion/lifecycle transition |
| `fallback-to` | Failure or decision at source transfers to target | Directional and conditional; the triggering condition is required metadata |

Relationships are never inferred from array adjacency. Retry and feedback loops must be explicitly marked conditional; views declared acyclic may not contain them. Every edge carries disposition and provenance.

## Scenarios, alternatives, and comparisons

Walkthrough scenarios are `normal-query`, `permission-allow`, `permission-deny`, `freshness-update`, `source-deletion`, `empty-retrieval`, `retriever-timeout`, `reranker-timeout`, `parser-failure`, and `partial-source-failure`. A scenario is emitted only when its referenced controls and contracts exist.

Each walkthrough step declares its active node and edge IDs, inputs, outputs, starting configuration, user-facing explanation, and expected outcome. Failure steps use the controlled behavior values `fail-open`, `fail-closed`, `degraded`, `retry`, and `abstain`; absence of a behavior means the step follows the normal declared path. Renderers must not infer failure behavior from prose or styling.

Alternative roles are `simpler-baseline`, `recommended`, `runner-up`, and `enhanced`. Comparison changes are `added`, `removed`, `changed`, and `unchanged`. `unchanged` is used to identify invariants, especially mandatory controls; it is not omitted merely to make a diff smaller.

## Mapping from v0.2 concepts

Architecture layers map as follows:

| Architecture layer | Default lane | Typical node kinds |
| --- | --- | --- |
| `mandatory-control` | `governance` | `policy-enforcer`, `audit-sink`, boundary kinds |
| `retrieval-foundation` | `query` | `retriever`, `index`, `fusion` |
| `context-construction` | `ingestion` or `query` | `chunker`, `context-builder` |
| `query-enhancement` | `query` | `query-transformer`, `reranker`, `cache`, `decision` |
| `generation-policy` | `query` or `governance` | `generator`, `citation-checker`, `policy-enforcer`, `outcome` |
| `operations` | `operations` | `observer`, `validation-gate`, `lifecycle-controller` |

Ingestion DAG steps map by responsibility to ingestion kinds and retain their dependency order. Retrieval stages map by action to query kinds and retain their explicit, contiguous positive-integer `order`. When a composed retrieval plan contains BM25, dense-vector retrieval, and reciprocal-rank fusion, the request-time path includes both retrieval branches and an explicit fusion stage even if another component, such as multimodal retrieval, is the named foundation. Service kinds map as: `service` to its responsibility-specific kind, `queue` to `queue`, `worker` to `worker`, `index` to `index`, `cache` to `cache`, and `policy-engine` to `policy-enforcer`. Policy, observability, lifecycle, and open-decision contracts map to `policy-enforcer`/`decision`, `observer`, `lifecycle-controller`, and `decision` respectively. Generators must use these mappings and must not infer a kind from a human label.

## Stable ordering

Output ordering is deterministic after normalization:

1. Views: `system`, `ingestion`, `query`, `deployment`, `lifecycle`, `validation`.
2. Lanes: `ingestion`, `query`, `governance`, `operations`.
3. Groups: group-kind order as listed above, then stable group ID.
4. Nodes: lane order, kind order as listed above, then stable node ID.
5. Edges: source node order, target node order, relationship order as listed above, then stable edge ID.
6. Walkthroughs: scenario order as listed above; steps by positive integer order, then stable step ID.
7. Alternatives: `simpler-baseline`, `recommended`, `runner-up`, `enhanced`, then stable option ID.
8. Comparison entries: `unchanged`, `changed`, `added`, `removed`, then subject kind and stable subject ID.

Stable IDs derive from planner, blueprint, or policy identities plus a documented namespace when one source identity expands into multiple visual elements. User-visible labels never form identity. Identical normalized workloads and request options must serialize to byte-identical structures.

## Deployable alternatives and comparisons

Every displayed alternative is a complete composition generated after workload normalization, contradiction checks, and foundation hard-fit filtering. Composition preserves all mandatory controls, resolves component dependencies, requires exactly one retrieval foundation, and rejects conflicts or duplicate responsibility ownership. Materially equivalent selected-component sets are deduplicated.

Alternative roles have deterministic meanings: `recommended` is the existing planner-policy winner; `simpler-baseline` has lower curated foundation complexity while preserving hard requirements; `runner-up` is the next scored materially different eligible composition not already used as the baseline; and `enhanced` adds a compatible optional component to the recommendation only when that component has a removable validation experiment. Incompatible candidates remain planner exclusions and are never rendered as deployable alternatives.

Comparisons diff nodes, edges, groups, properties, and their configuration by stable ID. Identical mandatory-control nodes are labeled as invariants. Trade-offs cover quality fit, latency, cost, operational burden, migration effort, team familiarity, and evidence confidence. Complexity-increasing comparisons include the experiment baseline, success metrics, guardrails, rollback condition, and removal decision so a renderer never has to invent validation policy.

## Recommended-system view generation

The Phase 3 orchestrator analyzes and plans a workload once, then passes the same normalized specification, architecture plan, implementation blueprint, semantic graph, and evaluation plan to every view generator. Individual views may select relevant stable IDs from those results, but cannot select components or invent defaults.

- `system` includes the complete selected architecture and its implementation graph, excluding validation-detail nodes.
- `ingestion` follows the ingestion DAG through records, quality gates, indexes, and atomic publication.
- `query` shows request-time authorization, retrieval, context, generation, citation, and explicit outcomes without including ingestion-time stages.
- `deployment` focuses on services, queues, workers, indexes, caches, policy engines, and direct operational controls.
- `lifecycle` focuses on backup, restore, migration, reindex, rollback, publication, supersession, deletion, and invalidation.
- `validation` includes release gates, monitoring targets, representative slices, removable experiments, and unresolved decisions.

All six views reference one canonical graph inside the recommended alternative. Candidate counts, timeouts, filtering order, context budgets, failure behavior, deployment notes, lifecycle procedures, experiment guardrails, and unresolved options remain machine-readable configuration rather than being embedded only in labels.
