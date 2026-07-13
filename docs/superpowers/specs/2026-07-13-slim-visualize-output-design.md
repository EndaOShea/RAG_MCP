# Slim visualize_rag_implementation Output — Design

Date: 2026-07-13
Status: Approved

## Problem

A representative `visualize_rag_implementation` call at `detailLevel: "compact"`
with two views returns ~537 KB of JSON. Measured breakdown:

| Section | Size | Share |
|---|---|---|
| `guidance.alternatives[n].graph` (2 × ~150 KB) | 295 KB | 55% |
| `guidance.comparisons` (223 change records) | 166 KB | 31% |
| Walkthroughs, mermaid + viewerUrls, everything else | ~76 KB | 14% |

The structural graphs and the comparison diff are machine-oriented data that
most LLM consumers never use, yet they dominate the payload — large enough to
overflow tool-result limits in real MCP clients. The comparison diff is the
worst offender per byte: the majority of its records say a subject is
"structurally identical in both options."

## Decision summary

- **Gate, don't delete.** Two new optional boolean input parameters, both
  defaulting to `false`:
  - `includeGraphs` — when `false`, `guidance.alternatives[n].graph` is
    omitted from every alternative; when `true`, all alternatives carry their
    full graphs (opting in signals the caller wants the structure).
  - `includeComparisons` — when `false`, `guidance.comparisons` is omitted;
    when `true`, comparisons are emitted **differences-only**.
- **Differences-only comparisons.** Even when opted in, each comparison's
  `changes` array contains only `added` / `removed` / `changed` records. The
  elided "unchanged" records are replaced by a new per-comparison field
  `invariantCount: number` (integer, ≥ 0). The existing human-readable
  comparison `summary` line already states the invariant total and is
  unchanged.
- **Contract version bumps to `0.4`.** Previously always-present output fields
  become optional/absent by default; consumers deserve a version signal. The
  `toolContractVersion` literal changes in both the zod schema and the output
  construction.
- **Discoverability via omissions.** When a section is omitted because its
  flag is `false`, `omissions.optionalDetail` gains a note naming the flag:
  - "Structural graphs omitted; set includeGraphs=true to include them."
  - "Structural comparisons omitted; set includeComparisons=true to include them."

Expected payloads for the measured example: ~75 KB by default; ~250 KB fully
opted in (graphs + differences-only comparisons).

## Contract changes (0.3 → 0.4)

Input schema (`VisualizeRagImplementationInputSchema`):

- `includeGraphs: z.boolean().optional()` — default `false`.
- `includeComparisons: z.boolean().optional()` — default `false`.

Output schema:

- `guidance.alternatives[n].graph` becomes `.optional()`.
- `guidance.comparisons` becomes `.optional()`.
- Each comparison object gains `invariantCount: z.number().int().nonnegative()`.
- Comparison `changes` records no longer include `change: "unchanged"` entries;
  the `change` enum in the output schema drops `"unchanged"` if it is
  enumerated there.
- `toolContractVersion: z.literal("0.4")`.
- All object schemas remain `.strict()`.

Everything else — mermaid fallbacks, `viewerUrl`, walkthroughs, legend,
summaries, trade-offs, `omissions` shape — is unchanged.

## Implementation boundaries

- `src/tools/register-v03.ts` is the only tool-layer change: input schema,
  projection wiring (skip projecting graphs/comparisons unless requested,
  filter comparison records, compute `invariantCount`), omission notes, and
  the version literal.
- The underlying guidance builder continues to produce graphs and comparisons
  internally — the mermaid renderer and walkthrough selection depend on that
  data. Gating happens only at response projection, after rendering.
- `invariantCount` is computed as the number of elided `"unchanged"` records
  for that comparison (not derived from any other source), so
  `changes.length + invariantCount` equals the previous record total.
- The viewer, `viewerUrl` minting, and the `/viewer` + vendor routes are
  untouched.

## Error handling

- Absent flags behave exactly like `false` (zod default) — no new failure
  modes.
- Flag combinations are independent; `includeComparisons: true` with
  `includeGraphs: false` is valid (comparisons do not require projected
  graphs in the response).

## Testing

- Default call: no `graph` on any alternative, no `comparisons`, both
  omission notes present, `toolContractVersion === "0.4"`, mermaid views and
  `viewerUrl` behavior unchanged.
- `includeGraphs: true`: every alternative carries a graph; graph omission
  note absent.
- `includeComparisons: true`: comparisons present; no record has
  `change === "unchanged"`; each comparison's `invariantCount` equals the
  number of elided records (assert `changes.length + invariantCount` equals
  the pre-filter total for a known workload); comparison omission note absent.
- Existing golden/baseline fixtures pinned to `0.3` or to graphs-present
  output are regenerated once, deliberately, in their own commit step.

## Docs

- README: document the two flags where the tool is described.
- `docs/visual-rendering-v0.3.md`: add a "Contract 0.4" section to the
  existing doc (the same file already documents incremental contract changes
  such as `viewerUrl`) covering the flags, `invariantCount`, and the omission
  notes.

## Out of scope

- Slimming walkthroughs, legend, or per-alternative prose (small, useful).
- Changing `detailLevel` semantics.
- Any change to the hosted viewer or fragment encoding.
- Pagination or partial-response mechanisms for graphs.
