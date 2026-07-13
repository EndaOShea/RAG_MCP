# Remove Superseded v0.1 Recommender Tools — Design

Date: 2026-07-13
Status: Approved

## Problem

The server registers 24 MCP tools. Five v0.1 recommenders have strictly better
v0.2 successors, and the near-identical names (`recommend_chunking` vs
`recommend_chunking_configuration`) actively mislead LLM callers during tool
selection: an agent that picks the old name gets a weaker, untyped answer.
Dead tools in an MCP are not neutral — they sit in the decision path of every
`tools/list` consumer. There are no external users yet, so a clean removal
needs no deprecation period.

## Decision summary

Remove exactly these five tool registrations:

| Removed | Successor |
|---|---|
| `recommend_rag_architecture` | `design_rag_implementation` (after `analyze_rag_specification`) |
| `recommend_chunking` | `recommend_chunking_configuration` |
| `recommend_embedding_model_type` | `recommend_embedding_configuration` |
| `recommend_vector_database` | `recommend_vector_store` |
| `rag_evaluation_plan` | `build_rag_evaluation_plan` |

Kept deliberately: all eight knowledge explainers, `retrieval_improvement_plan`
(no successor), and `compare_vector_databases` (a comparison explainer, not a
recommender — it does not duplicate `recommend_vector_store`).

## Scope of change

- **Tool layer only.** Remove the five registrations and their handler wiring
  from `src/tools/register.ts`. Core modules stay: `core/chunking.ts`,
  `core/embeddings.ts`, `core/vector-databases.ts`, `core/evaluation.ts` back
  the v0.2 successors; `core/rules.ts` (`recommendArchitecture`) and the
  advisory types are consumed by the visualization pipeline
  (`core/visualization/comparison.ts`). Remove tool-layer-only imports and
  helpers in `register.ts` that become unused (e.g. vocabulary strings built
  solely for the removed descriptions) — verified by `tsc` noUnusedLocals or
  explicit inspection, not guesswork.
- **Version bump.** `package.json` version `0.3.4` → `0.4.0`: removing tools
  is a breaking server-surface change; `applicationVersion` flows from this
  value into every tool response and `/info`.
- **`rag_mcp_info`** (`src/core/info.ts`) references only current tools —
  verify no removed name appears; no content change expected.

## Documentation

- `README.md`: delete the five removed tools' bullet entries and the
  `recommend_rag_architecture` maintainer notes (vocabulary-advertisement
  paragraph and example call); update the tool count anywhere it is stated.
- `docs/migration-v0.2.md`: keep the migration table (it documents the
  mapping) but retitle its context: the old names are now removed, not merely
  superseded — a one-line note at the top of the table.

## Tests

- `test/tools.test.ts`: remove assertions that the five tools exist and their
  handler invocations; add one assertion that none of the five names is
  registered (guards against accidental re-introduction).
- `test/mcp-e2e.test.ts`: remove the five from the coverage call map; the e2e
  discovery assertion must reflect the new tool count (19).
- Full suite passes.

## Out of scope

- The selector-orchestration feature (design_rag_implementation calling the
  chunking/embedding/vector-store/evaluation selectors internally) — next
  spec, sequenced after this removal.
- Any change to v0.2/v0.3 tool behavior or contracts.
- Removing core advisory/rules code shared with visualization.
