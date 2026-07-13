# Complete-System Selections in design_rag_implementation — Design

Date: 2026-07-13
Status: Approved

## Problem

`design_rag_implementation` is pitched as the end-to-end answer, but its
response stops at the architecture and blueprint: no chunk sizes, no embedding
family, no vector store, no evaluation gates. Those live in four focused
selectors (`recommend_chunking_configuration`, `recommend_embedding_configuration`,
`recommend_vector_store`, `build_rag_evaluation_plan`) that the caller must
invoke separately — and two of the selectors need inputs the workload spec
does not carry, so the caller must also derive those inputs by hand. An LLM
asking for "a RAG implementation" should get the complete system with
selections and reasoning in one call.

A live test also exposed a correctness bug to fix on the way: the embedding
selector excludes every text embedding family when the workload declares the
`table` modality (`src/core/embeddings.ts:42` requires each declared modality
to be natively listed on the family or the family to be multimodal). Declaring
`table` on an en/de corpus therefore excluded even Dedicated Multilingual
Embeddings and recommended only "multimodal" with partial language coverage.
Tables serialize to text for embedding; only image/audio/video genuinely
demand multimodal families.

## Decision summary

- **Orchestrate internally.** `design_rag_implementation` invokes the four
  selector core functions and returns their results in a new `result.selections`
  section. The four focused MCP tools remain registered and unchanged for
  callers who want direct control.
- **Derive missing selector inputs from the workload, and record every
  derivation.** No workload-schema change. Each derived (not passed-through)
  value is reported as `{ field, value, derivedFrom, rationale }` so the
  caller can see and challenge the assumptions.
- **Fix the `table` modality rule in scope** so the inlined embedding
  recommendation is correct for the common text+table corpus.
- **Version note.** The design tool's envelope `schemaVersion` stays `"0.2"`
  (the envelope shape is unchanged); the new `selections` key is additive
  inside `result`, which is not schema-validated at the envelope level. The
  application version is already `0.4.0` from the tool removal; no further
  bump is needed for an additive result section.

## Components

### 1. `src/core/selections.ts` (new)

Two pure exported functions plus supporting types.

`deriveSelectorInputs(workload, selectedComponentIds, retrievalPlanIds)` — maps
the typed workload and already-composed architecture to the four selector
inputs. Component IDs carry architectural signals, while retrieval-plan IDs
carry the concrete methods selected by that composition. Derivation rules,
each recorded when applied:

- **Chunking** (`recommendChunkingConfiguration` input):
  - `formats`, `modalities`: pass-through from corpus (unwrap `{strength,value}`).
  - `documentStructure`: `"headings"` when formats include any of
    pdf/html/docx/markdown; otherwise `"weak"`. Derived.
  - `answerGranularity`: `"section"` when queryTypes include
    `cross-document-synthesis` or `summarization`-like values and no
    fact-lookup dominance; otherwise `"paragraph"`. Derived.
  - `averageDocumentTokens` / `maximumDocumentTokens`: pass-through when
    supplied; else derived from pages × 500 tokens/page when page stats exist;
    else omitted.
- **Embedding** (`recommendEmbeddingConfiguration` input — note the core
  `EmbeddingConfigurationInput` fields, not the MCP tool's advertised schema,
  which carries dead fields the core ignores):
  - `modalities`, `languages`: pass-through.
  - `multilingualRequired`: derived true when more than one language is
    declared.
  - `localOnly`: pass-through from reliability.localOnly.
  - `privacy`: derived `"no-external-processing"` when piiClassification is
    `confirmed` (confirmed PII should not leave the boundary by default).
  - `ingestionDocumentsPerHour`: derived from ingestion creates+updates per
    hour when declared.
  - `costSensitivity`: pass-through.
- **Vector store** (`recommendVectorStore` input):
  - `vectorCount`: `estimatedChunkCount` when supplied; else derived as
    documents × pages/doc × ~2 chunks/page (with the multiplier recorded);
    else documents × 20 (recorded).
  - `dimensions`: 1024, always derived (recorded as an assumption: "typical
    mid-size embedding dimension; refine after embedding selection").
  - `metadataFiltering`: `"required"` when aclStrategy ≠ none or tenancy is
    declared; else `"preferred"`.
  - `hybridSearch`: `"required"` when the composed architecture selected
    `hybrid-rag`, or when its retrieval plan combines `bm25`, `dense-vector`,
    and `reciprocal-rank-fusion`; else `"preferred"`. This keeps multimodal
    foundations with an explicitly hybrid retrieval plan from receiving a
    non-hybrid vector-store shortlist.
  - `deploymentRequired`: from operational.deploymentPreference /
    reliability.localOnly (`["local","embedded","server"]` when localOnly);
    omitted when unknown.
  - traffic, availability, backup (derived true when businessCritical),
    tenantCount, costSensitivity: pass-through where present.
- **Evaluation** (`buildRagEvaluationPlan` input): the workload itself
  (that selector already accepts the typed workload).

`buildSystemSelections(workload, selectedComponentIds, knowledgeBase,
retrievalPlanIds)` — calls `deriveSelectorInputs`, invokes the four core
selectors, and returns:

```
{
  chunking:    <recommendChunkingConfiguration result>,
  embedding:   <recommendEmbeddingConfiguration result>,
  vectorStore: <recommendVectorStore result>,
  evaluation:  <buildRagEvaluationPlan result>,
  derivedInputs: [{ selector, field, value, derivedFrom, rationale }, ...]
}
```

Selector results are embedded verbatim so their scores, exclusions, reasons,
alternatives, and validation experiments carry through unchanged. A selector
failure (unexpected throw) degrades to omitting that selection with a note in
`derivedInputs`-adjacent `omissions: string[]` — never to failing the design
call (mirrors the viewerUrl degradation guarantee).

### 2. `design_rag_implementation` wiring (`src/tools/register-v02.ts`)

After composing architecture and blueprint, call `buildSystemSelections` and
attach the result as `result.selections`. The tool's human-readable summary
(`summarizeImplementationDesign`) gains a short section naming the selected
chunking strategy and sizes, the top embedding family, and the top vector
stores, each with its headline reason — the numbers an implementer needs at
a glance, sourced from the selections (no re-derivation).

### 3. Embedding modality fix (`src/core/embeddings.ts`)

In the input normalization, map `table` → `text` before the coverage check
(only for coverage purposes; the raw modalities still appear in the echoed
reasons). Only `image`, `audio`, `video` (and explicit `multimodal`) require
non-text families. When the mapping applies, append a reason to each
recommendation: "table content is embedded as serialized text." The focused
`recommend_embedding_configuration` MCP tool inherits the fix automatically.

## Error handling

- Derivation never throws: absent workload fields produce omitted selector
  inputs (the selectors already handle absence), not errors.
- Selector exceptions are caught per-selector; the failed selection is
  omitted and named in `result.selections.omissions`.

## Testing

- Unit tests for `deriveSelectorInputs`: each derivation rule, each
  pass-through, and that every derived value appears in `derivedInputs` with
  a non-empty rationale (feed hand-built workloads).
- Integration test: the EU-fintech-style workload (bilingual, ACL,
  table modality, high cost sensitivity) yields all four selections;
  chunking carries numeric `childSizeTokens`/`overlapTokens`; embedding
  recommendations include at least one eligible text-family (regression for
  the modality fix — Dedicated Multilingual eligible for en/de + table);
  vectorStore recommendations are non-empty with `hybridSearch: "required"`
  derivation recorded.
- Regression test: a multimodal composition whose retrieval plan contains
  BM25, dense vectors, and reciprocal-rank fusion also derives
  `hybridSearch: "required"`, even without a `hybrid-rag` component ID.
- Degradation test: a stubbed selector throw yields the design result with
  that selection omitted and named, not an error.
- Summary test: the design tool's text mentions the selected chunk size and
  the top vector store names.
- Existing golden design-tool text assertions (`test/tools.test.ts` "design
  tool text explains...") may need their length ceiling raised; adjust
  deliberately.
- Full suite passes.

## Docs

- README: the design tool's entry gains a sentence: it now returns complete
  system selections (chunking numbers, embedding family, vector-store
  shortlist, evaluation gates) with recorded derivation assumptions.
- `src/core/info.ts` (`rag_mcp_info`): update `recommendedWorkflow` and
  `toolSelection` so step 3 says the design call includes the selections and
  the focused selectors are for direct control / overrides.

## Out of scope

- Workload-schema extensions (answerGranularity etc. as caller-suppliable
  fields) — possible follow-up if derivations prove wrong in practice.
- Feeding selections back into the blueprint (context budget from chunk
  size, index layout from store choice).
- Multilingual guidance in the design output beyond what the embedding
  selector reports (separate knowledge-corpus improvement).
- Concrete provider/model catalogs.
