# Visual rendering and text fallbacks

The v0.3 server contract treats validated structured visual guidance as the source of truth. Mermaid and ordered plain text are deterministic, portable renderings of that model; neither renderer selects components, supplies planner defaults, or changes hard-requirement status.

## Mermaid fallback

`renderVisualGuidanceMermaid` renders any requested system, ingestion, query, deployment, lifecycle, or validation view. Stable graph IDs are encoded into Mermaid-safe identifiers independently of display labels. Node text includes disposition, lane, kind, and group membership. Edge text names the relationship and disposition, so styling is never the only semantic cue.

Labels are normalized and escaped as inert text. Output excludes raw HTML, executable links, click handlers, initialization directives, and renderer-specific unsafe directives. The renderer uses a fixed set of flowchart constructs and styles. Output is byte-stable for identical validated input.

The default limit is 60,000 characters per view. If a view exceeds the configured limit, required nodes and explicit outcomes receive priority, edges are included only when both endpoints remain, and the result reports omitted node and edge counts. If even that representation does not fit, a compact summary directs the client to the complete structured model.

### viewerUrl

Each `fallbacks.mermaid[]` entry MAY include `viewerUrl`, present when the
server is configured with `RAG_MCP_PUBLIC_BASE_URL`. The URL targets
`{base}/viewer#z:<fragment>` where `<fragment>` is
`base64url(deflateRaw(utf8(mermaid)))`. The viewer also accepts a `b64:` prefix
for uncompressed base64url payloads. Decoding happens entirely client-side; the
fragment never reaches the server. This field was added within contract `0.3`; the current contract is `0.4`
(see "Contract 0.4" below).

## Plain-text walkthrough fallback

`renderVisualGuidanceWalkthroughs` renders scenario steps in their declared order. It includes the selected option configuration and, for each step, the active path, reason, inputs, outputs, starting configuration, controlled failure behavior, expected outcome, and provenance summary. The default limit is 12,000 characters per walkthrough; truncation is explicit and complete detail remains available in structured content.

## Binary rendering boundary

SVG and raster images are deliberately not MCP server contract fields. They depend on client layout, viewport, typography, theme, and export policy, while the semantic graph does not. A companion renderer may create SVG or raster snapshots locally from the same structured model or Mermaid fallback.

Adding optional image content later does not require changing visualization schema `0.1`: images are derived representations, not authoritative nodes, edges, controls, alternatives, or walkthroughs. A future image envelope can therefore be additive and independently versioned.

### Contract 0.4: opt-in graphs and comparisons

`visualize_rag_implementation` accepts two optional boolean inputs, both
defaulting to `false`:

- `includeGraphs` — when false (default), `guidance.alternatives[n].graph`
  is omitted from the response. When true, every selected alternative
  carries its full projected graph.
- `includeComparisons` — when false (default), `guidance.comparisons` is
  omitted. When true, comparisons are differences-only: `changes` contains
  no `unchanged` records, and each comparison carries `invariantCount` —
  the number of elided structurally-identical subjects
  (`changes.length + invariantCount` equals the pre-elision record total).
  Both counts are relative to the projected comparison — the selected views
  and alternatives — and may be smaller than the totals quoted in the
  comparison's human-readable `summary`, which describes the full graphs.

When a section is omitted, `omissions.optionalDetail` names the flag that
re-enables it. `toolContractVersion` is `"0.4"`. The internal pipeline
still builds and validates full graphs and comparisons (Mermaid rendering
depends on them); gating happens only at response projection.
