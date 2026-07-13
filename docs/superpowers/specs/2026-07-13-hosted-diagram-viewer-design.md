# Hosted Diagram Viewer — Design

Date: 2026-07-13
Status: Approved

## Problem

`visualize_rag_implementation` returns deterministic Mermaid sources, but consuming
them requires the caller to assemble a rendering environment. During a working
session we hand-built an interactive HTML viewer (pan/zoom, minimap, lane
color-coding, light/dark themes) around one diagram; that viewer proved valuable
but lives outside the server. The MCP should deliver it directly: every rendered
Mermaid view gets a one-click URL that opens the interactive viewer in a browser.

A tool result cannot carry the viewer inline — Mermaid's runtime is ~3.3 MB and
tool responses must stay token-lean. The server, however, is already a public
VPS (nginx → Express at `rag-mcp.cora-branch.com`) and can host static assets at
effectively zero marginal cost.

## Decision summary

- **Delivery**: hosted viewer page at `GET /viewer`; the tool output links to it.
- **Diagram transport**: URL fragment (`#`), never sent to the server, preserving
  the privacy guarantee that workload content is never observed or persisted.
- **Encoding**: raw-deflate then base64url (`#z:` prefix), using only native APIs:
  `node:zlib.deflateRawSync` server-side, `DecompressionStream("deflate-raw")`
  browser-side. A plain `#b64:` fallback prefix is also accepted by the viewer.
- **Storage**: none. Rejected a short-ID store because persisting diagram content
  would violate the server's published privacy stance.

## Components

### 1. Viewer page — `GET /viewer`

A single self-contained static HTML file, committed at `assets/viewer.html`,
served by Express with `cache-control: public, max-age=3600`. The `assets/`
directory is COPY'd into both Docker build and runtime stages (mirroring how
`data/` ships) and resolved at runtime cwd-first with a module-relative
fallback, exactly like `loadKnowledgeBase` resolves `data/knowledge.json` —
`tsc` does not emit non-TS files, so the asset must not live under `src/`.
No inlined webfonts
(system monospace/sans stacks) to keep it ~20 KB. Features ported from the
session-built viewer:

- Pan (drag) and zoom (5% steps, − / + / FIT / 100% controls); FIT computed from
  the SVG `viewBox` against the container; explicit pixel sizing of the scaled
  wrapper so scroll bounds match the content exactly.
- Minimap, bottom-left, solid white background in both themes, live viewport
  rectangle, click/drag to navigate. Visible only when the diagram overflows.
- Lane color-coding: `style` directives injected for the four known subgraph ids
  (`lane_ingestion`, `lane_query`, `lane_governance`, `lane_operations`) with
  light/dark palettes; a legend ordered by each lane's measured on-screen
  vertical position after render. Diagrams without those subgraphs render
  normally with no lane legend.
- Node-disposition and edge-relationship legend (required / recommended-default /
  optional / unresolved; feeds / enforces / fallback / invalidates).
- Light/dark theming via `prefers-color-scheme`, re-rendering Mermaid with
  theme-matched `themeVariables`.
- On load: parse `location.hash` → `z:` (deflate-raw + base64url) or `b64:`
  (plain base64url) → render. Malformed or oversized input shows a typed error
  message, never a blank page.

### 2. Mermaid runtime — `GET /vendor/mermaid.min.js`

Add `mermaid` as a production npm dependency (pinned) — it survives
`npm prune --omit=dev` and ships in the runtime image's `node_modules`. An
explicit Express route serves `node_modules/mermaid/dist/mermaid.min.js` with
`cache-control: public, max-age=31536000, immutable`. Not a blanket static
directory — only this file is exposed. nginx handles gzip.

### 3. Tool output — `viewerUrl` per Mermaid view

`MermaidViewResultSchema` gains `viewerUrl: z.string().url().optional()`.
`visualizeRagImplementation` computes, for each rendered view:

```
viewerUrl = `${publicBaseUrl}/viewer#z:${base64url(deflateRawSync(mermaid))}`
```

Guardrails:

- If the encoded fragment would push the URL past 32 KB, omit `viewerUrl` for
  that view and append a note to `omissions.optionalDetail`.
- If `RAG_MCP_PUBLIC_BASE_URL` is unset, omit `viewerUrl` everywhere (local and
  test runs unchanged).

Adding an optional field is backward-compatible; `toolContractVersion` stays
`0.3`. The tool's human-readable summary line mentions viewer URLs when present
so calling LLMs surface them.

### 4. Configuration

- `RAG_MCP_PUBLIC_BASE_URL` — e.g. `https://rag-mcp.cora-branch.com`. Trailing
  slashes normalized. Set in `docker-compose.yml`; absent in tests unless a test
  sets it explicitly.

## Data flow

1. Client calls `visualize_rag_implementation` (unchanged inputs).
2. Server renders Mermaid views (unchanged), then deflates + base64url-encodes
   each view and joins it to the configured base URL.
3. Tool result includes `viewerUrl` strings; the calling LLM presents them.
4. User clicks: browser requests `GET /viewer` (no fragment transmitted), loads
   `mermaid.min.js` (cached after first visit), decodes the fragment locally,
   renders, and offers pan/zoom/minimap.

Server-side cost per view: one `GET /viewer` + one cacheable JS asset. No
compute, no state, no logging of diagram content.

## Error handling

- Viewer: hash missing → instructional placeholder ("open this page via a
  viewerUrl from visualize_rag_implementation"); unknown prefix, base64 or
  inflate failure, or Mermaid parse failure → visible error panel with the
  failure class; decompression guarded by a 1 MB inflated-size cap.
- Server: encode failures (unexpected) degrade to omitting `viewerUrl`, never to
  failing the tool call.

## Testing

- **Unit**: encode round-trip (deflate→base64url→inflate equals input, incl.
  non-ASCII); URL-length guardrail triggers omission + omission note; base URL
  normalization (trailing slash, unset).
- **HTTP**: `/viewer` 200 + `text/html` + cache header; `/vendor/mermaid.min.js`
  200 + `application/javascript` + immutable cache header; both routes exempt
  from MCP rate limiting (they are static assets, not tool calls).
- **Tool**: with base URL set, every mermaid fallback carries a well-formed
  `viewerUrl` whose fragment round-trips to the exact mermaid text; without it,
  the field is absent and output otherwise byte-identical to today.
- **Manual**: open a generated URL for the full system view in a browser; verify
  render, pan/zoom, minimap, lane colors, both themes.

## Build & deployment changes

- `Dockerfile`: `COPY assets ./assets` in the build stage and
  `COPY --from=build /app/assets ./assets` in the runtime stage.
- `docker-compose.yml`: set `RAG_MCP_PUBLIC_BASE_URL`.
- `package.json`: add pinned `mermaid` production dependency.

## Docs

- README: new "Diagram viewer" section (endpoint, env var, privacy note that
  fragments never reach the server).
- `docs/visual-rendering-v0.3.md`: document `viewerUrl` and the encoding scheme.

## Out of scope

- Multi-view viewer pages (tabs for system/query/deployment in one URL).
- Persisting or sharing diagrams server-side.
- Viewer support for guidance JSON (nodes/edges) — Mermaid text only.
