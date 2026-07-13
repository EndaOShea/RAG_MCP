# Hosted Diagram Viewer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Mermaid view returned by `visualize_rag_implementation` carries a `viewerUrl` that opens an interactive, self-hosted diagram viewer (pan/zoom/minimap/lane colors) with the diagram encoded in the URL fragment.

**Architecture:** The Express server gains two static routes — `GET /viewer` (a self-contained HTML viewer committed at `assets/viewer.html`) and `GET /vendor/mermaid.min.js` (served from the pinned npm `mermaid` package). The tool encodes each Mermaid source with `zlib.deflateRawSync` + base64url into the URL fragment, which browsers never transmit to the server, so no workload content is ever observed or stored. The viewer decodes with the browser-native `DecompressionStream("deflate-raw")`.

**Tech Stack:** Node 22 (`node:zlib`, `node:test`), Express 4, zod 3, mermaid 10.9.1 (pinned), vanilla JS/CSS in the viewer (no build step).

## Global Constraints

- Node engine: `>=22` (per `package.json`).
- ESM project (`"type": "module"`); relative imports use `.js` extensions.
- Tests: `npm test` compiles with tsc then runs `node --test dist/test/*.test.js`.
- All zod object schemas in tool contracts are `.strict()`.
- `toolContractVersion` stays `"0.3"`; adding optional output fields only.
- Privacy: the server must never receive, log, or persist diagram content. Diagram data travels only in URL fragments.
- The runtime Docker image contains only `dist/`, `data/`, `node_modules/`, `package.json` today; non-TS assets must ship via an explicit `COPY`.
- Commits on this repo have no local git identity; commit with `git -c user.name="EO37" -c user.email="osheaenda@gmail.com" commit ...` and end messages with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.

---

### Task 1: Fragment encoding module

**Files:**
- Create: `src/core/viewer-url.ts`
- Test: `test/viewer-url.test.ts`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces (used by Task 2):
  - `encodeMermaidFragment(mermaid: string): string` — returns `"z:" + base64url(deflateRawSync(utf8(mermaid)))`.
  - `buildViewerUrl(publicBaseUrl: string, mermaid: string): string | undefined` — full URL `${base}/viewer#<fragment>`; `undefined` when the URL would exceed 32 768 characters.
  - `resolvePublicBaseUrl(env?: NodeJS.ProcessEnv): string | undefined` — reads `RAG_MCP_PUBLIC_BASE_URL`, trims whitespace and trailing `/`; `undefined` when unset or blank.

- [ ] **Step 1: Write the failing test**

Create `test/viewer-url.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import {
  buildViewerUrl,
  encodeMermaidFragment,
  resolvePublicBaseUrl
} from "../src/core/viewer-url.js";

function decodeFragment(fragment: string): string {
  assert.ok(fragment.startsWith("z:"), `expected z: prefix, got ${fragment.slice(0, 8)}`);
  const b64 = fragment.slice(2).replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  return inflateRawSync(Buffer.from(padded, "base64")).toString("utf8");
}

test("encodeMermaidFragment round-trips ascii and non-ascii mermaid text", () => {
  const samples = [
    "flowchart LR\n  a --> b\n",
    "flowchart LR\n  n1[\"café — résumé ⇒ 索引\"] --> n2\n"
  ];
  for (const sample of samples) {
    assert.equal(decodeFragment(encodeMermaidFragment(sample)), sample);
  }
});

test("encodeMermaidFragment output is base64url (no +, /, =)", () => {
  const fragment = encodeMermaidFragment("flowchart LR\n" + "  x --> y\n".repeat(500));
  assert.doesNotMatch(fragment.slice(2), /[+/=]/);
});

test("buildViewerUrl joins base and fragment", () => {
  const url = buildViewerUrl("https://example.test", "flowchart LR\n  a --> b\n");
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://example.test");
  assert.equal(parsed.pathname, "/viewer");
  assert.equal(decodeFragment(parsed.hash.slice(1)), "flowchart LR\n  a --> b\n");
});

test("buildViewerUrl returns undefined past the 32768-character cap", () => {
  const incompressible = Array.from({ length: 40_000 }, () =>
    Math.floor(Math.random() * 0x10ffff).toString(36)
  ).join(" ");
  assert.equal(buildViewerUrl("https://example.test", incompressible), undefined);
});

test("resolvePublicBaseUrl normalizes and rejects blank values", () => {
  assert.equal(resolvePublicBaseUrl({ RAG_MCP_PUBLIC_BASE_URL: "https://a.test/" }), "https://a.test");
  assert.equal(resolvePublicBaseUrl({ RAG_MCP_PUBLIC_BASE_URL: "  https://a.test  " }), "https://a.test");
  assert.equal(resolvePublicBaseUrl({ RAG_MCP_PUBLIC_BASE_URL: "   " }), undefined);
  assert.equal(resolvePublicBaseUrl({}), undefined);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build 2>&1 | head -20`
Expected: tsc error — `Cannot find module '../src/core/viewer-url.js'`

- [ ] **Step 3: Write the implementation**

Create `src/core/viewer-url.ts`:

```ts
import { deflateRawSync } from "node:zlib";

const MAX_VIEWER_URL_LENGTH = 32_768;

export function encodeMermaidFragment(mermaid: string): string {
  const compressed = deflateRawSync(Buffer.from(mermaid, "utf8"));
  return `z:${compressed.toString("base64url")}`;
}

export function buildViewerUrl(publicBaseUrl: string, mermaid: string): string | undefined {
  const url = `${publicBaseUrl}/viewer#${encodeMermaidFragment(mermaid)}`;
  return url.length > MAX_VIEWER_URL_LENGTH ? undefined : url;
}

export function resolvePublicBaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env.RAG_MCP_PUBLIC_BASE_URL?.trim();
  if (!raw) return undefined;
  return raw.replace(/\/+$/, "");
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/viewer-url.test.js`
Expected: 5 passing tests.

- [ ] **Step 5: Commit**

```bash
git add src/core/viewer-url.ts test/viewer-url.test.ts
git -c user.name="EO37" -c user.email="osheaenda@gmail.com" commit -m "Add viewer URL fragment encoding

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: viewerUrl in visualize_rag_implementation output

**Files:**
- Modify: `src/tools/register-v03.ts` (schema at the `MermaidViewResultSchema` declaration ~line 47; wiring inside `visualizeRagImplementation` ~line 110; summary in `visualSummary` ~line 259)
- Test: `test/visualization-tools.test.ts` (append new tests)

**Interfaces:**
- Consumes (from Task 1): `buildViewerUrl(publicBaseUrl, mermaid)`, `resolvePublicBaseUrl()` from `../core/viewer-url.js`.
- Produces: `fallbacks.mermaid[n].viewerUrl?: string` in the tool output; an `omissions.optionalDetail` entry naming views whose URL was omitted for size.

- [ ] **Step 1: Write the failing tests**

Append to `test/visualization-tools.test.ts`:

```ts
import { inflateRawSync } from "node:zlib";

function decodeViewerFragment(url: string): string {
  const hash = new URL(url).hash.slice(1);
  assert.ok(hash.startsWith("z:"));
  const b64 = hash.slice(2).replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  return inflateRawSync(Buffer.from(padded, "base64")).toString("utf8");
}

test("adds a round-trippable viewerUrl to every mermaid view when the base URL is set", () => {
  const previous = process.env.RAG_MCP_PUBLIC_BASE_URL;
  process.env.RAG_MCP_PUBLIC_BASE_URL = "https://viewer.test/";
  try {
    const output = visualizeRagImplementation({ workload });
    assert.ok(output.fallbacks.mermaid.length > 0);
    for (const view of output.fallbacks.mermaid) {
      assert.ok(view.viewerUrl, `missing viewerUrl on ${view.viewId}`);
      assert.ok(view.viewerUrl.startsWith("https://viewer.test/viewer#z:"));
      assert.equal(decodeViewerFragment(view.viewerUrl), view.mermaid);
    }
  } finally {
    if (previous === undefined) delete process.env.RAG_MCP_PUBLIC_BASE_URL;
    else process.env.RAG_MCP_PUBLIC_BASE_URL = previous;
  }
});

test("omits viewerUrl entirely when no public base URL is configured", () => {
  const previous = process.env.RAG_MCP_PUBLIC_BASE_URL;
  delete process.env.RAG_MCP_PUBLIC_BASE_URL;
  try {
    const output = visualizeRagImplementation({ workload });
    for (const view of output.fallbacks.mermaid) {
      assert.equal(view.viewerUrl, undefined);
    }
  } finally {
    if (previous !== undefined) process.env.RAG_MCP_PUBLIC_BASE_URL = previous;
  }
});
```

- [ ] **Step 2: Run tests to verify the first fails**

Run: `npm run build && node --test dist/test/visualization-tools.test.js`
Expected: the round-trip test FAILS (`missing viewerUrl on view:system`); the omission test passes vacuously.

- [ ] **Step 3: Implement schema + wiring**

In `src/tools/register-v03.ts`:

(a) Add the import alongside the other core imports:

```ts
import { buildViewerUrl, resolvePublicBaseUrl } from "../core/viewer-url.js";
```

(b) Add one field to `MermaidViewResultSchema`:

```ts
const MermaidViewResultSchema = z.object({
  alternativeId: z.string().min(1),
  viewId: z.string().min(1),
  viewKind: VisualViewKindSchema,
  mermaid: z.string().min(1).max(60_000),
  viewerUrl: z.string().url().optional(),
  compacted: z.boolean(),
  omittedNodeCount: z.number().int().nonnegative(),
  omittedEdgeCount: z.number().int().nonnegative()
}).strict();
```

(c) In `visualizeRagImplementation`, after `const mermaid = renderVisualGuidanceMermaid(...)`, replace later uses of `mermaid` with a decorated list:

```ts
  const publicBaseUrl = resolvePublicBaseUrl();
  const oversizedViewIds: string[] = [];
  const mermaidWithUrls = mermaid.map((view) => {
    if (!publicBaseUrl) return view;
    const viewerUrl = buildViewerUrl(publicBaseUrl, view.mermaid);
    if (!viewerUrl) {
      oversizedViewIds.push(view.viewId);
      return view;
    }
    return { ...view, viewerUrl };
  });
```

Then in the returned object use `fallbacks: { mermaid: mermaidWithUrls, walkthroughs }`, keep the two existing `omissions` fields that read from `mermaid` (`compactedMermaidViewIds`) unchanged, and extend `optionalDetail`:

```ts
      optionalDetail: [
        ...(detailLevel === "compact"
          ? ["Mermaid and plain-text fallbacks use compact character budgets; request detailLevel=full for larger fallbacks."]
          : []),
        ...(oversizedViewIds.length > 0
          ? [`Viewer URLs were omitted for oversized view(s): ${oversizedViewIds.join(", ")}.`]
          : [])
      ]
```

(d) In `visualSummary`, append a sentence when URLs are present:

```ts
function visualSummary(output: VisualizeRagImplementationOutput): string {
  const omitted = output.omissions.views.length + output.omissions.scenarios.length + output.omissions.alternativeRoles.length;
  const hasViewerUrls = output.fallbacks.mermaid.some(({ viewerUrl }) => viewerUrl);
  return `Generated ${output.guidance.alternatives.length} deployable option(s), ${output.fallbacks.mermaid.length} visual view(s), and ${output.guidance.walkthroughs.length} walkthrough(s) at ${output.detailLevel} detail.${omitted > 0 ? ` ${omitted} optional selection(s) were omitted and are reported in structuredContent.` : ""}${hasViewerUrls ? " Each visual view includes a viewerUrl that opens an interactive hosted diagram viewer; share these links with the user." : ""}`;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/visualization-tools.test.js`
Expected: all tests in the file pass, including the two new ones.

- [ ] **Step 5: Run the full suite to catch contract regressions**

Run: `npm test 2>&1 | tail -20`
Expected: all tests pass (golden/baseline fixtures are unaffected because `viewerUrl` is absent without the env var).

- [ ] **Step 6: Commit**

```bash
git add src/tools/register-v03.ts test/visualization-tools.test.ts
git -c user.name="EO37" -c user.email="osheaenda@gmail.com" commit -m "Return viewerUrl on visualize mermaid views

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: Viewer asset and static routes

**Files:**
- Create: `assets/viewer.html`
- Modify: `src/server.ts` (routes after the `/info` handler ~line 86; helpers near the bottom with `environmentLimit`)
- Modify: `package.json` (add dependency `"mermaid": "10.9.1"`)
- Modify: `Dockerfile` (COPY assets in build + runtime stages)
- Modify: `docker-compose.yml` (add `RAG_MCP_PUBLIC_BASE_URL`)
- Test: `test/viewer-http.test.ts`

**Interfaces:**
- Consumes: nothing from Tasks 1–2 (routes are independent of the tool change).
- Produces: `GET /viewer` → 200 `text/html; charset=utf-8` with `cache-control: public, max-age=3600`; `GET /vendor/mermaid.min.js` → 200 `application/javascript; charset=utf-8` (set explicitly via `res.type("application/javascript")`) with `cache-control: public, max-age=31536000, immutable`. Neither route consumes MCP rate-limit budget (rate limiting applies only to `POST /mcp`).

- [ ] **Step 1: Write the failing HTTP test**

Create `test/viewer-http.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { createRagHttpServer } from "../src/server.js";

test("serves the diagram viewer and the mermaid runtime as cacheable static assets", async () => {
  const server = createRagHttpServer();
  const address = await server.listen(0, "127.0.0.1");
  const endpoint = `http://127.0.0.1:${address.port}`;
  try {
    const viewer = await fetch(`${endpoint}/viewer`);
    assert.equal(viewer.status, 200);
    assert.ok(viewer.headers.get("content-type")?.startsWith("text/html"));
    assert.equal(viewer.headers.get("cache-control"), "public, max-age=3600");
    const html = await viewer.text();
    assert.ok(html.includes("/vendor/mermaid.min.js"), "viewer must load mermaid from same origin");
    assert.ok(html.includes("DecompressionStream"), "viewer must decode deflate-raw fragments");

    const runtime = await fetch(`${endpoint}/vendor/mermaid.min.js`);
    assert.equal(runtime.status, 200);
    assert.ok(runtime.headers.get("content-type")?.includes("javascript"));
    assert.equal(runtime.headers.get("cache-control"), "public, max-age=31536000, immutable");
    const body = await runtime.text();
    assert.ok(body.length > 1_000_000, "expected the full mermaid bundle");
  } finally {
    await server.close();
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && node --test dist/test/viewer-http.test.js`
Expected: FAIL — `/viewer` returns 404 (route absent).

- [ ] **Step 3: Add the mermaid dependency**

Run: `npm install --save-exact mermaid@10.9.1`
Expected: `package.json` gains `"mermaid": "10.9.1"` under `dependencies`; lockfile updates.

- [ ] **Step 4: Create the viewer asset**

Create `assets/viewer.html` with exactly this content:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>RAG Architecture Viewer</title>
<style>
  :root{
    --bg:#e8eef2; --sheet:#ffffff; --sheet-line:#c3d0d8; --ink:#132029;
    --ink-soft:#51636d; --ink-faint:#7c8b93; --accent:#1c6b74; --accent-rgb:28,107,116;
    --warn:#a85a30; --diagram-bg:#f3f6f8;
    --node-required:#16222b; --node-recommended:#1c6b74; --node-optional:#7c8b93; --node-unresolved:#a85a30;
    --lane-ingestion:#c9a24e; --lane-query:#7fa8bb; --lane-governance:#c191b1; --lane-operations:#96a687;
    color-scheme:light;
  }
  @media (prefers-color-scheme: dark){
    :root{
      --bg:#0a1116; --sheet:#101a20; --sheet-line:#233039; --ink:#dde6ea;
      --ink-soft:#8fa2ab; --ink-faint:#5d6d75; --accent:#57c2cc; --accent-rgb:87,194,204;
      --warn:#e4936a; --diagram-bg:#0d171d;
      --node-required:#dde6ea; --node-recommended:#57c2cc; --node-optional:#5d6d75; --node-unresolved:#e4936a;
      --lane-ingestion:#6b551f; --lane-query:#2f5568; --lane-governance:#5c3f55; --lane-operations:#445039;
      color-scheme:dark;
    }
  }
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;height:100%}
  body{
    background:var(--bg); color:var(--ink);
    font-family:ui-sans-serif, system-ui, "Segoe UI", sans-serif;
    font-size:14px; line-height:1.5; display:flex; flex-direction:column;
  }
  .mono{font-family:ui-monospace, "SF Mono", "Cascadia Code", Consolas, monospace}
  header{
    display:flex; flex-wrap:wrap; align-items:center; gap:10px 18px;
    padding:10px 18px; border-bottom:1px solid var(--sheet-line); background:var(--sheet);
  }
  header h1{
    font-family:ui-monospace, monospace; font-size:13px; font-weight:700;
    letter-spacing:.1em; text-transform:uppercase; color:var(--accent); margin:0;
  }
  .legend{display:flex; flex-wrap:wrap; gap:4px 16px; font-size:12px; color:var(--ink-soft)}
  .legend span{display:inline-flex; align-items:center; gap:6px}
  .sw{width:18px; border-top:3px solid var(--ink-soft); display:inline-block}
  .sw.req{border-color:var(--node-required)}
  .sw.rec{border-color:var(--node-recommended); border-top-width:2px}
  .sw.opt{border-color:var(--node-optional); border-top-style:dashed; border-top-width:1.5px}
  .sw.unr{border-color:var(--node-unresolved); border-top-style:dashed; border-top-width:2px}
  .dot{width:10px; height:10px; border-radius:2.5px; display:inline-block}
  #lane-legend{display:none}
  .toolbar{display:flex; align-items:center; gap:6px; margin-left:auto}
  .toolbar button{
    font-family:ui-monospace, monospace; font-size:12px; font-weight:700;
    min-width:30px; height:28px; padding:0 8px; border:1px solid var(--sheet-line);
    background:var(--bg); color:var(--ink); border-radius:3px; cursor:pointer;
  }
  .toolbar button:hover{border-color:var(--accent); color:var(--accent)}
  .toolbar button:focus-visible{outline:2px solid var(--accent); outline-offset:1px}
  .pct{font-family:ui-monospace, monospace; font-size:12px; min-width:44px; text-align:center; font-variant-numeric:tabular-nums}
  .viewport{position:relative; flex:1; min-height:0}
  .stage-wrap{overflow:auto; background:var(--diagram-bg); height:100%; cursor:grab}
  .stage-wrap.grabbing{cursor:grabbing}
  .stage-size{position:relative}
  .stage{position:absolute; top:0; left:0; transform-origin:0 0; padding:36px}
  .stage svg{display:block}
  .minimap{
    position:absolute; left:16px; bottom:16px; z-index:6; background:#ffffff;
    border:1px solid #b7c3cb; border-radius:4px; box-shadow:0 4px 16px rgba(0,0,0,.35);
    overflow:hidden; cursor:crosshair; display:none;
  }
  .minimap.visible{display:block}
  .minimap-inner{position:absolute; top:0; left:0; transform-origin:0 0; pointer-events:none}
  .minimap-inner svg{display:block}
  .minimap-viewport{position:absolute; border:1.5px solid var(--accent); background:rgba(var(--accent-rgb),.16); pointer-events:none}
  .notice{padding:40px; color:var(--ink-faint); font-family:ui-monospace, monospace; font-size:13px; max-width:70ch}
  .notice.error{color:var(--warn)}
</style>
</head>
<body>
<header>
  <h1>RAG Architecture Viewer</h1>
  <div class="legend">
    <span><span class="sw req"></span>required</span>
    <span><span class="sw rec"></span>recommended</span>
    <span><span class="sw opt"></span>optional</span>
    <span><span class="sw unr"></span>unresolved</span>
  </div>
  <div class="legend" id="lane-legend"></div>
  <div class="toolbar">
    <button id="zoom-out" aria-label="Zoom out" type="button">&minus;</button>
    <span class="pct" id="zoom-pct">100%</span>
    <button id="zoom-in" aria-label="Zoom in" type="button">+</button>
    <button id="zoom-fit" aria-label="Fit diagram to view" type="button">FIT</button>
    <button id="zoom-reset" aria-label="Actual size" type="button">100%</button>
  </div>
</header>
<div class="viewport">
  <div class="stage-wrap" id="stage-wrap">
    <div class="stage-size" id="stage-size">
      <div class="stage" id="stage"><div class="notice">Loading&hellip;</div></div>
    </div>
  </div>
  <div class="minimap" id="minimap">
    <div class="minimap-inner" id="minimap-inner"></div>
    <div class="minimap-viewport" id="minimap-viewport"></div>
  </div>
</div>
<script src="/vendor/mermaid.min.js"></script>
<script>
(function(){
  "use strict";
  var MAX_INFLATED_BYTES = 1048576;
  var LANES = {
    lane_ingestion:  {title:"Ingestion",  light:{fill:"#fbf1de", stroke:"#c9a24e", text:"#7a5a17"}, dark:{fill:"#241d10", stroke:"#6b551f", text:"#d8c48a"}},
    lane_query:      {title:"Query",      light:{fill:"#e7f1f6", stroke:"#7fa8bb", text:"#2a5b6e"}, dark:{fill:"#11202a", stroke:"#2f5568", text:"#a9d3e2"}},
    lane_governance: {title:"Governance", light:{fill:"#f5e9f0", stroke:"#c191b1", text:"#7a3f61"}, dark:{fill:"#241522", stroke:"#5c3f55", text:"#dcaecb"}},
    lane_operations: {title:"Operations", light:{fill:"#eef0e9", stroke:"#96a687", text:"#4c5940"}, dark:{fill:"#1a2018", stroke:"#445039", text:"#b9caa9"}}
  };
  var stage = document.getElementById("stage");
  var stageSize = document.getElementById("stage-size");
  var stageWrap = document.getElementById("stage-wrap");
  var zoomPct = document.getElementById("zoom-pct");
  var minimap = document.getElementById("minimap");
  var minimapInner = document.getElementById("minimap-inner");
  var minimapViewport = document.getElementById("minimap-viewport");
  var laneLegend = document.getElementById("lane-legend");
  var STAGE_PAD = 36, MM_MAX_W = 230, MM_MAX_H = 190;
  var MIN_SCALE = 0.05, MAX_SCALE = 3, STEP = 0.05;
  var scale = 1, naturalW = 0, naturalH = 0, diagramSource = null, renderCount = 0;
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function fail(message){
    stage.innerHTML = "";
    var div = document.createElement("div");
    div.className = "notice error";
    div.textContent = message;
    stage.appendChild(div);
  }
  function b64urlToBytes(s){
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while(s.length % 4) s += "=";
    var bin = atob(s);
    var bytes = new Uint8Array(bin.length);
    for(var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  async function decodeHash(){
    var h = location.hash.slice(1);
    if(!h) return null;
    if(h.indexOf("b64:") === 0){
      return new TextDecoder().decode(b64urlToBytes(h.slice(4)));
    }
    if(h.indexOf("z:") === 0){
      var stream = new Blob([b64urlToBytes(h.slice(2))]).stream()
        .pipeThrough(new DecompressionStream("deflate-raw"));
      var buffer = await new Response(stream).arrayBuffer();
      if(buffer.byteLength > MAX_INFLATED_BYTES) throw new Error("decoded diagram exceeds the 1 MB cap");
      return new TextDecoder().decode(buffer);
    }
    throw new Error("unrecognized fragment prefix (expected z: or b64:)");
  }
  function isDark(){
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  function themeColors(dark){
    return dark ? {
      required:"#dde6ea", recommended:"#57c2cc", optional:"#5d6d75", unresolved:"#e4936a",
      bg:"#0d171d", cluster:"#132029", clusterBorder:"#233039", text:"#dde6ea", line:"#8fa2ab",
      nodeFill:"#101a20", nodeBorder:"#233039", edgeLabelBg:"#0d171d"
    } : {
      required:"#16222b", recommended:"#1c6b74", optional:"#7c8b93", unresolved:"#a85a30",
      bg:"#f3f6f8", cluster:"#e9eef1", clusterBorder:"#c3d0d8", text:"#132029", line:"#51636d",
      nodeFill:"#ffffff", nodeBorder:"#c3d0d8", edgeLabelBg:"#f3f6f8"
    };
  }
  function decoratedSource(dark){
    var c = themeColors(dark);
    var lines = [
      "classDef required stroke:" + c.required + ",stroke-width:3px;",
      "classDef recommended_default stroke:" + c.recommended + ",stroke-width:2.5px;",
      "classDef optional stroke:" + c.optional + ",stroke-width:1.5px,stroke-dasharray:5 3;",
      "classDef unresolved stroke:" + c.unresolved + ",stroke-width:2px,stroke-dasharray:2 3;"
    ];
    Object.keys(LANES).forEach(function(id){
      if(diagramSource.indexOf(id + "[") === -1 && diagramSource.indexOf(id + '["') === -1) return;
      var l = dark ? LANES[id].dark : LANES[id].light;
      lines.push("style " + id + " fill:" + l.fill + ",stroke:" + l.stroke + ",stroke-width:1.5px,color:" + l.text + ";");
    });
    return diagramSource + "\n  " + lines.join("\n  ") + "\n";
  }
  function applyZoom(){
    stage.style.transform = "scale(" + scale + ")";
    zoomPct.textContent = Math.round(scale * 100) + "%";
    if(naturalW && naturalH){
      stageSize.style.width = Math.round((naturalW + STAGE_PAD * 2) * scale) + "px";
      stageSize.style.height = Math.round((naturalH + STAGE_PAD * 2) * scale) + "px";
    }
    requestAnimationFrame(updateMinimapViewport);
  }
  function fitScale(){
    if(!naturalW || !naturalH) return 1;
    var s = Math.min((stageWrap.clientWidth - 64) / naturalW, (stageWrap.clientHeight - 64) / naturalH);
    return Math.max(MIN_SCALE, Math.min(1, +s.toFixed(3)));
  }
  function buildMinimap(){
    var svg = stage.querySelector("svg");
    if(!svg || !naturalW || !naturalH) return;
    var clone = svg.cloneNode(true);
    clone.removeAttribute("id");
    var mmScale = Math.min(MM_MAX_W / naturalW, MM_MAX_H / naturalH);
    minimap.style.width = Math.round(naturalW * mmScale) + "px";
    minimap.style.height = Math.round(naturalH * mmScale) + "px";
    minimapInner.style.transform = "scale(" + mmScale + ")";
    minimapInner.innerHTML = "";
    minimapInner.appendChild(clone);
    requestAnimationFrame(updateMinimapViewport);
  }
  function updateMinimapViewport(){
    var sw = stageWrap.scrollWidth, sh = stageWrap.scrollHeight;
    var cw = stageWrap.clientWidth, ch = stageWrap.clientHeight;
    var overflowing = sw > cw + 2 || sh > ch + 2;
    minimap.classList.toggle("visible", overflowing);
    if(!overflowing) return;
    var mmW = minimap.clientWidth, mmH = minimap.clientHeight;
    if(!mmW || !mmH) return;
    minimapViewport.style.left = ((stageWrap.scrollLeft / sw) * mmW) + "px";
    minimapViewport.style.top = ((stageWrap.scrollTop / sh) * mmH) + "px";
    minimapViewport.style.width = Math.min(mmW, (cw / sw) * mmW) + "px";
    minimapViewport.style.height = Math.min(mmH, (ch / sh) * mmH) + "px";
  }
  function navigateFromMinimap(e){
    var rect = minimap.getBoundingClientRect();
    var fx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    var fy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    stageWrap.scrollLeft = fx * stageWrap.scrollWidth - stageWrap.clientWidth / 2;
    stageWrap.scrollTop = fy * stageWrap.scrollHeight - stageWrap.clientHeight / 2;
  }
  function rebuildLaneLegend(){
    var svg = stage.querySelector("svg");
    laneLegend.innerHTML = "";
    if(!svg) return;
    var entries = [];
    Object.keys(LANES).forEach(function(id){
      var cluster = svg.querySelector("#" + id) || svg.querySelector('[id^="' + id + '"]');
      if(cluster) entries.push({id: id, top: cluster.getBoundingClientRect().top});
    });
    if(entries.length === 0){ laneLegend.style.display = "none"; return; }
    entries.sort(function(a, b){ return a.top - b.top; });
    var dark = isDark();
    entries.forEach(function(entry){
      var l = dark ? LANES[entry.id].dark : LANES[entry.id].light;
      var span = document.createElement("span");
      var dot = document.createElement("span");
      dot.className = "dot";
      dot.style.background = l.stroke;
      span.appendChild(dot);
      span.appendChild(document.createTextNode(LANES[entry.id].title));
      laneLegend.appendChild(span);
    });
    laneLegend.style.display = "flex";
  }
  function render(){
    if(!diagramSource) return;
    var dark = isDark();
    var c = themeColors(dark);
    mermaid.initialize({
      startOnLoad:false, securityLevel:"strict", theme:"base",
      themeVariables:{
        background:c.bg, primaryColor:c.nodeFill, primaryTextColor:c.text,
        primaryBorderColor:c.nodeBorder, lineColor:c.line, textColor:c.text,
        clusterBkg:c.cluster, clusterBorder:c.clusterBorder, edgeLabelBackground:c.edgeLabelBg,
        fontFamily:"ui-monospace, monospace", fontSize:"12.5px"
      },
      flowchart:{ htmlLabels:false, curve:"basis" }
    });
    renderCount++;
    mermaid.render("viewer-" + renderCount, decoratedSource(dark)).then(function(res){
      stage.innerHTML = res.svg;
      var svg = stage.querySelector("svg");
      if(svg){
        var vb = svg.getAttribute("viewBox");
        svg.removeAttribute("style");
        if(vb){
          var parts = vb.split(/\s+/).map(Number);
          if(parts[2] && parts[3]){
            naturalW = parts[2]; naturalH = parts[3];
            svg.setAttribute("width", Math.round(parts[2]) + "px");
            svg.setAttribute("height", Math.round(parts[3]) + "px");
          }
        }
        svg.style.display = "block";
        svg.style.maxWidth = "none";
      }
      scale = fitScale();
      applyZoom();
      buildMinimap();
      rebuildLaneLegend();
    }).catch(function(err){
      fail("Diagram failed to render: " + String(err && err.message ? err.message : err));
    });
  }

  document.getElementById("zoom-in").addEventListener("click", function(){
    scale = Math.min(MAX_SCALE, +(scale + STEP).toFixed(2)); applyZoom();
  });
  document.getElementById("zoom-out").addEventListener("click", function(){
    scale = Math.max(MIN_SCALE, +(scale - STEP).toFixed(2)); applyZoom();
  });
  document.getElementById("zoom-fit").addEventListener("click", function(){
    scale = fitScale(); applyZoom();
    stageWrap.scrollTo({left:0, top:0, behavior: reduceMotion ? "auto" : "smooth"});
  });
  document.getElementById("zoom-reset").addEventListener("click", function(){
    scale = 1; applyZoom();
    stageWrap.scrollTo({left:0, top:0, behavior: reduceMotion ? "auto" : "smooth"});
  });
  var isPanning = false, startX = 0, startY = 0, scrollLeft = 0, scrollTop = 0;
  stageWrap.addEventListener("mousedown", function(e){
    isPanning = true; stageWrap.classList.add("grabbing");
    startX = e.pageX; startY = e.pageY;
    scrollLeft = stageWrap.scrollLeft; scrollTop = stageWrap.scrollTop;
  });
  window.addEventListener("mouseup", function(){
    isPanning = false; stageWrap.classList.remove("grabbing"); mmPanning = false;
  });
  stageWrap.addEventListener("mousemove", function(e){
    if(!isPanning) return;
    e.preventDefault();
    stageWrap.scrollLeft = scrollLeft - (e.pageX - startX);
    stageWrap.scrollTop = scrollTop - (e.pageY - startY);
  });
  var mmPanning = false;
  minimap.addEventListener("mousedown", function(e){ mmPanning = true; navigateFromMinimap(e); });
  window.addEventListener("mousemove", function(e){ if(mmPanning) navigateFromMinimap(e); });
  stageWrap.addEventListener("scroll", updateMinimapViewport);
  window.addEventListener("resize", function(){ requestAnimationFrame(updateMinimapViewport); });
  if(window.matchMedia){
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);
  }
  window.addEventListener("hashchange", function(){ boot(); });

  function boot(){
    decodeHash().then(function(source){
      if(source === null){
        stage.innerHTML = "";
        var div = document.createElement("div");
        div.className = "notice";
        div.textContent = "No diagram in the URL. Open this page through a viewerUrl returned by the visualize_rag_implementation tool.";
        stage.appendChild(div);
        return;
      }
      diagramSource = source;
      render();
    }).catch(function(err){
      fail("Could not decode the diagram fragment: " + String(err && err.message ? err.message : err));
    });
  }
  boot();
})();
</script>
</body>
</html>
```

- [ ] **Step 5: Add the Express routes**

In `src/server.ts`:

(a) Extend the node imports at the top:

```ts
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
```

(`pathToFileURL` is already imported — merge, don't duplicate.)

(b) After the `/info` route, add:

```ts
  app.get("/viewer", (_req, res) => {
    res.setHeader("cache-control", "public, max-age=3600");
    res.type("html").sendFile(staticAssetPath("viewer.html"));
  });

  app.get("/vendor/mermaid.min.js", (_req, res) => {
    res.setHeader("cache-control", "public, max-age=31536000, immutable");
    res.type("application/javascript").sendFile(mermaidBundlePath());
  });
```

(c) Add the helpers near `environmentLimit` at module scope:

```ts
function staticAssetPath(name: string): string {
  const cwdPath = join(process.cwd(), "assets", name);
  if (existsSync(cwdPath)) return cwdPath;
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "../../assets", name);
}

function mermaidBundlePath(): string {
  const cwdPath = join(process.cwd(), "node_modules/mermaid/dist/mermaid.min.js");
  if (existsSync(cwdPath)) return cwdPath;
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "../../node_modules/mermaid/dist/mermaid.min.js");
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm run build && node --test dist/test/viewer-http.test.js`
Expected: PASS (1 test).

- [ ] **Step 7: Ship the asset in Docker**

In `Dockerfile`, add to the build stage after `COPY data ./data`:

```dockerfile
COPY assets ./assets
```

and to the runtime stage after `COPY --from=build /app/data ./data`:

```dockerfile
COPY --from=build /app/assets ./assets
```

In `docker-compose.yml`, add under `environment:` after the rate-limit lines:

```yaml
      # Public origin used to mint viewer URLs in visualize_rag_implementation
      # output. Diagram content travels in URL fragments and never reaches the
      # server. Leave unset to omit viewerUrl fields.
      RAG_MCP_PUBLIC_BASE_URL: ${RAG_MCP_PUBLIC_BASE_URL:-https://rag-mcp.cora-branch.com}
```

- [ ] **Step 8: Run the full suite**

Run: `npm test 2>&1 | tail -10`
Expected: all tests pass.

- [ ] **Step 9: Commit**

```bash
git add assets/viewer.html src/server.ts test/viewer-http.test.ts package.json package-lock.json Dockerfile docker-compose.yml
git -c user.name="EO37" -c user.email="osheaenda@gmail.com" commit -m "Host interactive diagram viewer at /viewer

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: Documentation and end-to-end verification

**Files:**
- Modify: `README.md` (add a "Diagram viewer" section near the endpoint documentation)
- Modify: `docs/visual-rendering-v0.3.md` (document `viewerUrl` and the fragment encoding)

**Interfaces:**
- Consumes: everything above.
- Produces: user-facing docs; a manually verified viewer URL.

- [ ] **Step 1: Document in README**

Add this section to `README.md`, alongside the existing endpoint documentation (match the file's heading level and tone; adjust placement to fit):

```markdown
## Diagram viewer

`visualize_rag_implementation` adds a `viewerUrl` to every Mermaid view when
`RAG_MCP_PUBLIC_BASE_URL` is set. Each URL opens `GET /viewer`, a self-contained
interactive diagram page (pan, zoom, minimap, lane color-coding, light/dark)
that renders entirely in the browser using `GET /vendor/mermaid.min.js`.

The diagram is carried in the URL fragment as `#z:<base64url(deflate-raw)>`.
Fragments are never transmitted in HTTP requests, so the server never sees,
logs, or stores diagram content — consistent with the analytics policy.
Oversized diagrams (URL beyond 32 KB) omit `viewerUrl` and note it in
`omissions.optionalDetail`.
```

- [ ] **Step 2: Document the contract change**

In `docs/visual-rendering-v0.3.md`, add to the Mermaid fallback documentation:

```markdown
### viewerUrl

Each `fallbacks.mermaid[]` entry MAY include `viewerUrl`, present when the
server is configured with `RAG_MCP_PUBLIC_BASE_URL`. The URL targets
`{base}/viewer#z:<fragment>` where `<fragment>` is
`base64url(deflateRaw(utf8(mermaid)))`. The viewer also accepts a `b64:` prefix
for uncompressed base64url payloads. Decoding happens entirely client-side; the
fragment never reaches the server. Adding this optional field does not change
`toolContractVersion` (`0.3`).
```

- [ ] **Step 3: End-to-end smoke check**

Run:

```bash
npm run build
RAG_MCP_PUBLIC_BASE_URL=http://127.0.0.1:14999 node -e "
const { visualizeRagImplementation } = await import('./dist/src/tools/register-v03.js');
const output = visualizeRagImplementation({ workload: {
  corpus: { documentCount: { strength: 'context', value: 5000 } },
  security: { aclStrategy: { strength: 'required', value: 'none' } }
} });
console.log(output.fallbacks.mermaid.map(v => (v.viewerUrl ?? 'MISSING').slice(0, 90)));
" --input-type=module
```

Expected: each printed entry starts with `http://127.0.0.1:14999/viewer#z:`.

Then start the server and confirm the routes serve:

```bash
PORT=14999 node dist/src/server.js &
sleep 1
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://127.0.0.1:14999/viewer
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://127.0.0.1:14999/vendor/mermaid.min.js
kill %1
```

Expected: `200 text/html; charset=utf-8` and `200 application/javascript; charset=utf-8`.

Finally, paste one full generated `viewerUrl` into a real browser and verify: the diagram renders, zoom −/+/FIT/100% work in 5% steps, the minimap appears when zoomed in and click-navigates, and lane colors + ordered lane legend appear for lane-bearing diagrams.

- [ ] **Step 4: Run the full suite one last time**

Run: `npm test 2>&1 | tail -5`
Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add README.md docs/visual-rendering-v0.3.md
git -c user.name="EO37" -c user.email="osheaenda@gmail.com" commit -m "Document the hosted diagram viewer

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```
