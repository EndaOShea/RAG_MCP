# RAG Decision MCP — Corpus Expansion & Decision-Engine Upgrade

- **Date:** 2026-07-09
- **Status:** Approved design — implementation plan to follow
- **Scope owner:** osheaenda@gmail.com

## 1. Context

`RAG_MCP` is a read-only, deterministic MCP server that gives an agent structured RAG
guidance from a curated local knowledge base. The base is a manifest-of-files: `data/knowledge.json`
points to 11 section files, each validated by a Zod schema in `schemas/knowledge.ts`, loaded at
startup with referential-integrity checks (`assertKnowledgeReferences`).

All 11 sections are already populated. Two problems block the stated goal — *"an LLM calls the MCP
with the specifications for its RAG system, and the MCP helps determine the optimal strategy from a
large corpus of RAG details with pros/cons, costs, and strategies."*

1. **The corpus is thin for "comprehensive."** Sections range from 5 to 19 entries; many
   well-known RAG techniques, databases, embeddings, metrics, and processors are missing.
2. **The corpus and the decision engine are only half-connected.** Several recommenders read the
   whole corpus by attributes, but the flagship `recommend_rag_architecture` path and
   `buildEvaluationPlan`/`selectRetrieval` **hardcode fixed ID allow-lists**, so new entries would
   never be recommended. There is also **no structured cost dimension** anywhere (cost is proxied by
   `complexity` and a name regex), and the input "spec" is thin and undocumented (scoring depends on
   magic strings like `contentTraits:["exact_terms"]` and `constraints:["low_latency"]` that the tool
   schemas never advertise).

This design covers **two tracks**: (A) expand the corpus comprehensively, and (B) upgrade the
decision engine so the enlarged corpus actually drives fit-first, cost-aware, staged decision support.

## 2. Goals & non-goals

**Goals**
- Comprehensive coverage of the RAG landscape across all 11 sections.
- Every corpus entry is reachable by the recommenders (no dead data).
- Cost is a first-class, structured comparative dimension alongside latency and scale.
- Recommendations are **fit-first**: they must work for the use case before being optimized, and
  they surface explicit pros/cons.
- The calling LLM/developer — who already knows their domain, spec, and tradeoffs — stays the
  decision-maker; the MCP provides systematic fit-filtering and tradeoff facts in stages.

**Non-goals**
- No new top-level sections; no new external runtime services; no auth; still read-only and
  deterministic.
- `costProfile` is qualitative tiers (low/medium/high) with notes, **not** dollar figures — durable
  and citation-light.
- No live scraping or runtime LLM calls.

## 3. North-star recommendation philosophy

A recommendation is judged in this order:

1. **It works for the use case first.** Hard requirements (local-only, scale, required modality) are
   satisfied before anything else. Options that cannot work are **excluded with a stated reason**, not
   silently down-ranked.
2. **Latency, scale, and cost are explicitly accounted for**, from structured data — not proxied.
3. **Pros and cons of each option are surfaced** so the caller can judge it.
4. **It is iterative.** Output is a primary pick plus ranked alternatives with "choose this instead
   if…" contrasts. The caller can re-call with adjusted constraints to get another version. The server
   stays stateless and deterministic.

## 4. Architecture stance: hybrid decision-support in stages

The consumer is always another LLM (or an LLM-driven developer) who owns the domain and tradeoffs.
So the MCP does what it is better at and does not duplicate the caller's strengths:

- **MCP owns (deterministic):** current/complete facts, hard-fit filtering, and cost/latency/scale/
  pros-cons annotation, delivered in progressively narrower stages.
- **Caller owns (judgment):** weighing soft tradeoffs against context the tool cannot see, and the
  final call.

The engine still produces a soft ranking, but it is labeled an **advisory prior, not a verdict**, and
hard-fit exclusions are reported separately from soft ordering.

### Staged division of labor

| Stage | MCP does (deterministic) | Caller does |
|---|---|---|
| 1. Filter | Return the shortlist that **hard-fits** the spec, per component, with exclusion reasons | picks what to explore |
| 2. Compare | Head-to-head on latency / scale / **cost** / pros / cons for a chosen subset | weighs tradeoffs with its own context |
| 3. Drill | Full entry + citations for finalists | commits, or re-queries for another version |

This maps onto existing tools: Stage 1 = `recommend_*`; Stage 2 = `compare_*`; Stage 3 =
`get_rag_pattern` / `get_rag_section`.

## 5. Track A — Corpus expansion

Target ~85 new entries. Final IDs settled during execution; lists below are the candidate set.

| Section | Now → Target | Representative additions |
|---|---|---|
| ragPatterns | 15 → ~23 | multimodal-rag, long-context-rag, contextual-retrieval-rag, conversational/memory-rag, sql-structured-rag, multi-hop-rag (IRCoT/FLARE), speculative-rag, rag-fusion |
| chunkingStrategies | 7 → ~16 | fixed-size, semantic-chunking, late-chunking, propositional, layout/markdown-header, sliding-window, hierarchical, contextual-chunk-headers, page/slide-based |
| documentProcessors | 12 → ~20 | csv, audio_transcript, video, image_document, academic_paper, legal_contract, financial_report, jupyter_notebook, xml |
| problemGuides | 11 → ~20 | lost-in-the-middle, chunk-boundary-loss, multilingual-miss, embedding-version-drift, conflicting-sources, prompt-injection-via-docs, numeric/aggregation-fail, multi-hop-fail, over-retrieval-noise |
| retrievalMethods | 17 → ~26 | contextual-compression, parent-document/auto-merging, self-query, step-back, query-expansion, ensemble-retrieval, small-to-big, listwise-LLM-rerank, iterative/active (FLARE) |
| embeddingOptions | 6 → ~13 | instruction-tuned, matryoshka, dedicated-multilingual, domain-specialized, binary/quantized, hosted-large-api (voyage/cohere/openai-3-large), image-only (CLIP) |
| vectorDatabases | 8 → ~18 | pinecone, redis, mongodb-atlas, azure-ai-search, vespa, turbopuffer, sqlite-vec, typesense, singlestore, clickhouse |
| evaluationMetrics | 12 → ~20 | precision@k, context-recall, hit-rate, MAP, answer-correctness, groundedness, noise-robustness, negative-rejection, context-relevance, throughput-qps |
| scaleBands | 5 → ~7 | web-scale/hyperscale (billions of vectors), single-document/personal |
| modalityGuides | 5 → ~9 | code, math/formulas, charts-diagrams, split audio/video, time-series |
| decisionRules | 19 → ~30 | rules routing the new traits (multimodal, conversational, sql/structured, long-context, multilingual) to the new patterns |

**Sourcing (hybrid by section):**
- **Research-backed (live web / context7, real URLs):** vectorDatabases, embeddingOptions,
  retrievalMethods — factual and fast-moving.
- **Curated from established knowledge:** ragPatterns, chunkingStrategies, problemGuides,
  modalityGuides, scaleBands, evaluationMetrics, documentProcessors, decisionRules — canonical papers/
  docs by title, URLs where confidently known, `confidence:"low"` where uncertain.

Every entry keeps the existing required fields: `citations`, `confidence`, `lastReviewed`.

## 6. Track B — Decision-engine upgrade

### B1. De-hardcode the selectors
- Rewrite `recommendArchitecture`'s `suggestEmbeddings` / `suggestVectorDatabases` /
  `suggestEvaluationMetrics` (src/core/rules.ts) to **delegate to the attribute-driven recommenders**
  in `advisory.ts` (`recommendVectorDatabase`, `recommendEmbeddingModelType`) plus tag-based metric
  selection, mapping the architecture input into those inputs.
- Rewrite `buildEvaluationPlan` (advisory.ts) to select metrics by `concernTags` rather than a
  hardcoded `include(...)` list.
- Rewrite `selectRetrieval` (advisory.ts) to select by tags rather than a fixed allow-list.
- **Result:** every corpus entry is reachable by recommendations; adding data changes behavior.

### B2. Structured cost dimension (schema change — additive/optional)
Add an optional field to `RagPatternSchema`, `VectorDatabaseSchema`, `EmbeddingOptionSchema`,
`RetrievalMethodSchema`, and `ChunkingStrategySchema`:

```ts
costProfile: z.object({
  indexing: z.enum(["low", "medium", "high"]),
  query:    z.enum(["low", "medium", "high"]),
  infra:    z.enum(["low", "medium", "high"]),
  notes:    z.string().min(1)
}).optional()
```

- Optional keeps all existing entries valid; **backfill all ~68 existing comparative entries** and
  populate every new one.
- Wire `costProfile` into fit-first scoring (§B5) and into comparison output (§B4).

### B3. Richer, documented spec inputs
Extend `RecommendationInput` (src/core/rules.ts) and the `recommend_rag_architecture` tool schema with
optional, typed fields:

```ts
latencyBudgetMs?: number;
costSensitivity?: "low" | "medium" | "high";
queryVolume?: number;                 // approx queries/day, for scale/ops signal
multilingual?: boolean;
modalities?: string[];                // e.g. ["text","image","table","code","audio"]
updateFrequency?: "static" | "periodic" | "realtime";
```

- Document the controlled vocabulary for the existing free-form `contentTraits` and `constraints`
  arrays **in every tool description** so calling LLMs pass complete specs (e.g. constraints:
  `low_latency | low_cost | security | offline`; traits: `permissions | freshness | temporal |
  exact_terms | relationships | logs | repeated_questions | …`).
- New inputs feed the fit-first model; unknown/empty inputs degrade gracefully (as today).

### B4. Cost-aware comparison output
`compare_rag_patterns` and `compare_vector_databases` return `costProfile` plus pros/cons columns
(strengths/weaknesses for patterns; bestFor/cautions for databases), so an LLM comparing options sees
the cost and tradeoff dimensions directly.

### B5. Fit-first, staged output model
`recommend_rag_architecture` returns decision-support, not a verdict:

- **Stage 1 — hard-fit filter:** exclude options that violate hard requirements — `localOnly` vs
  `localSupport:"no"`, `documentCount` outside `scaleRange`, a required `modalities` entry
  unsupported — each with an explicit `excludedBecause` reason.
- **Stage 2 — soft optimize:** score survivors on `latencyBudgetMs` vs `latency`, `costSensitivity`
  vs `costProfile`, scale headroom, `businessCritical`, content-trait fit, and ops burden
  (`complexity`).
- **Stage 3 — output shape:** ranked `primary` + `alternatives`, each carrying `fitSummary`,
  `latency`, `scaleFit`, `costProfile`, **pros** (strengths + goodFor), **cons** (weaknesses +
  failureModes + cautions), `requiredExtras`, and `warnings`. The result is explicitly labeled
  advisory ("ordering is a default prior — override with context you have; re-call with adjusted
  constraints for another version").

## 7. Reference integrity & ordering

`assertKnowledgeReferences` enforces: pattern `recommendedChunking`→chunking IDs, pattern
`retrievalFit`→retrieval IDs, rule `recommend`/`avoid`→pattern IDs; and all IDs unique.

Reference-safe execution order:
1. Track A: **chunkingStrategies + retrievalMethods** → **ragPatterns** (reference them) →
   **decisionRules** (reference patterns). Other sections are independent.
2. Track B: **schema `costProfile` + input/tag fields** land before backfill; backfill before
   scoring changes rely on the data.

## 8. Testing strategy

- **Ranking tests are re-derived, not frozen.** The fit-first model intentionally changes ordering,
  so `test/rules.test.ts` expectations and the README worked example are updated to the new *correct*
  behavior after implementation. Rationale: tests assert fit-correct behavior, not legacy ordering.
- **New tests:** hard-fit exclusions carry reasons; `costSensitivity:"high"` demotes high-cost
  options; new inputs (multilingual, modalities, latencyBudgetMs) affect selection; every new
  corpus entry ID is present; de-hardcoded selectors surface newly-added entries.
- Additive count/presence assertions in `test/knowledge.test.ts` extended for new flagship IDs.
- Gates run per section: `npm run validate:data` (schema + referential integrity), `npm test`, and
  `npm run report:stale` at the end.

## 9. Versioning & docs

- Bump manifest `version` (e.g. `2026.07.09-sections-2`) and `lastReviewed`; update the pinned
  assertion at `test/knowledge.test.ts:26`.
- Update `README.md` "Current sections", "MCP Tools" (new inputs/vocabulary), and the worked example.
- Update `AGENTS.md` "Adding Knowledge Entries" if the `costProfile`/tag conventions warrant it.

## 10. Risks

- **Ranking churn:** fit-first scoring reorders results; mitigated by re-deriving tests and README
  from actual output, and keeping the change deterministic and inspectable.
- **Backfill effort:** ~68 existing entries need `costProfile`; qualitative tiers keep this tractable
  and low-controversy.
- **Cost subjectivity:** qualitative tiers with `notes` and `confidence` avoid false precision; no
  dollar claims to go stale.
- **Selector delegation regressions:** de-hardcoding routes through `advisory.ts` recommenders;
  covered by new tests asserting new entries surface and legacy fit still holds.

## 11. Execution decomposition (for the implementation plan)

Independent units, suitable for phased/parallel execution, with §7 ordering as the only cross-cut:

1. **Schema & engine scaffolding (Track B first):** add `costProfile` + input/tag fields to schemas;
   de-hardcode selectors; implement fit-first staged output; update tool schemas + descriptions.
2. **Backfill `costProfile`** on existing comparative entries.
3. **Corpus expansion per section** (Track A), respecting reference order; research-backed sections
   use live sources, curated sections from knowledge.
4. **New decision rules** for new patterns/traits (highest ranking-test risk — do after patterns).
5. **Tests:** re-derive ranking expectations; add fit/cost/input tests; extend presence tests.
6. **Docs + version bump:** README, AGENTS.md, manifest version, pinned test.
7. **Final gates:** `validate:data`, `test`, `report:stale`; verify recommendations surface new data.

## 12. Resolved decisions

- Depth: comprehensive/exhaustive.
- Sourcing: hybrid by section.
- Track B: all four upgrades (de-hardcode, cost dimension, richer inputs, cost-aware comparison).
- Stance: hybrid decision-support in stages; ranking advisory; caller decides and can re-query.
- Cost model: qualitative tiers, not dollars.
- Ranking tests: re-derived to fit-first behavior, not preserved.
