# Slim visualize_rag_implementation Output Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gate the per-alternative structural graphs and comparison diffs of `visualize_rag_implementation` behind opt-in input flags, shrinking the default response from ~537 KB to ~75 KB, and bump the tool contract to 0.4.

**Architecture:** The internal pipeline (`designRagVisualGuidance` → `projectGuidance` → mermaid/walkthrough rendering) is untouched — it still builds and validates full graphs and comparisons, which the Mermaid renderer needs. A new pure function `slimGuidance` runs at response projection: it drops `graph` from every alternative unless `includeGraphs` is true, and drops `comparisons` unless `includeComparisons` is true — and when comparisons are included, strips `"unchanged"` records, replacing them with a per-comparison `invariantCount`. Response-facing zod schema variants (derived from the internal schemas via `.innerType().extend(...)`) make the omitted fields optional while everything stays `.strict()`.

**Tech Stack:** Node 22 (`node:test`), TypeScript ESM, zod 3.

## Global Constraints

- ESM project (`"type": "module"`); relative imports use `.js` extensions.
- Tests: `npm test` compiles with tsc then runs `node --test dist/test/*.test.js`.
- All zod object schemas in tool contracts are `.strict()` (the `.extend()` calls below inherit strictness from their strict sources — do not loosen it).
- `toolContractVersion` becomes exactly `"0.4"` in both the schema literal and the output construction.
- Omission notes must be exactly: `"Structural graphs omitted; set includeGraphs=true to include them."` and `"Structural comparisons omitted; set includeComparisons=true to include them."`
- The internal `RagVisualGuidanceSchema`, `VisualAlternativeSchema`, `VisualComparisonSchema`, and the guidance builder in `src/core/visualization/` must NOT be modified.
- Commit with the repo-configured identity and end messages with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.

---

### Task 1: Opt-in flags, response schemas, and slimming

**Files:**
- Modify: `src/tools/register-v03.ts` (imports ~line 5; input schema ~line 37; output schema ~line 77; `visualizeRagImplementation` ~line 112; new `slimGuidance` helper after `projectGuidance`)
- Modify: `test/visualization-tools.test.ts`
- Modify: `test/visualization-security.test.ts` (one assertion, ~line 60)

**Interfaces:**
- Consumes: existing `RagVisualGuidance` type and schemas from `../../schemas/visualization.js`.
- Produces (used by Task 2 docs and by external consumers):
  - Input fields `includeGraphs?: boolean`, `includeComparisons?: boolean` (default false).
  - Output `guidance.alternatives[n].graph?` (absent unless `includeGraphs`), `guidance.comparisons?` (absent unless `includeComparisons`), and on each included comparison `invariantCount: number` with `changes` free of `"unchanged"` records.
  - `export function slimGuidance(guidance, includeGraphs, includeComparisons)` — exported for unit testing.
  - `toolContractVersion: "0.4"`.

- [ ] **Step 1: Update existing tests and add the failing tests**

In `test/visualization-tools.test.ts`:

(a) Delete the now-unused import at line 5 (`RagVisualGuidanceSchema`) and extend the register-v03 import with `slimGuidance`:

```ts
import {
  VisualizeRagImplementationInputSchema,
  VisualizeRagImplementationOutputSchema,
  slimGuidance,
  visualizeRagImplementation
} from "../src/tools/register-v03.js";
```

Also add near the top (below the existing imports):

```ts
import type { RagVisualGuidance } from "../schemas/visualization.js";
```

(b) In the test `"compact output uses bounded defaults and reports every omission or truncation"`, replace these two lines:

```ts
  assert.equal(RagVisualGuidanceSchema.safeParse(output.guidance).success, true);
  assert.equal(output.toolContractVersion, "0.3");
```

with:

```ts
  assert.equal(output.toolContractVersion, "0.4");
  assert.ok(output.guidance.alternatives.every((alternative) => !("graph" in alternative)));
  assert.equal(output.guidance.comparisons, undefined);
  assert.ok(output.omissions.optionalDetail.includes("Structural graphs omitted; set includeGraphs=true to include them."));
  assert.ok(output.omissions.optionalDetail.includes("Structural comparisons omitted; set includeComparisons=true to include them."));
```

and delete the line that reads `output.guidance.alternatives[0].graph.views` (the projected-view assertion moves to the new `includeGraphs` test below; the `fallbacks.mermaid` viewKind assertion in this test already covers default view selection).

(c) In the test `"full and compact controls preserve recommendation semantics"`, change the `full` call to opt in to both sections (the test asserts on `fullRecommended.graph` and `full.omissions.optionalDetail.length === 0`):

```ts
  const full = visualizeRagImplementation({
    workload,
    alternatives: { max: 1 },
    detailLevel: "full",
    includeGraphs: true,
    includeComparisons: true
  });
```

and because `graph` is now optional in the response type, change the graph assertion to guard first:

```ts
  assert.ok(fullRecommended.graph);
  assert.deepEqual(fullRecommended.graph.views.map(({ kind }) => kind), [
    "system", "ingestion", "query", "deployment", "lifecycle", "validation"
  ]);
```

(d) In the test `"explicit selections are projected and inapplicable scenarios are reported"`, add `includeGraphs: true` to the input object and change the every-graph assertion to:

```ts
  assert.ok(output.guidance.alternatives.every(({ graph }) => graph && graph.views.length === 1 && graph.views[0].kind === "lifecycle"));
```

(e) Append three new tests at the end of the file:

```ts
test("includeGraphs returns every alternative's projected graph and drops the graph omission note", () => {
  const output = visualizeRagImplementation({ workload, includeGraphs: true });
  assert.ok(output.guidance.alternatives.length > 0);
  for (const alternative of output.guidance.alternatives) {
    assert.ok(alternative.graph, `missing graph on ${alternative.id}`);
    assert.deepEqual(alternative.graph.views.map(({ kind }) => kind), ["system", "query"]);
  }
  assert.ok(!output.omissions.optionalDetail.some((entry) => entry.includes("includeGraphs")));
  assert.ok(output.omissions.optionalDetail.includes("Structural comparisons omitted; set includeComparisons=true to include them."));
});

test("includeComparisons returns differences-only comparisons with invariant counts", () => {
  const output = visualizeRagImplementation({ workload, detailLevel: "full", includeComparisons: true });
  assert.ok(output.guidance.comparisons, "expected comparisons when opted in");
  assert.ok(output.guidance.comparisons.length > 0);
  for (const comparison of output.guidance.comparisons) {
    assert.ok(comparison.changes.every(({ change }) => change !== "unchanged"));
    assert.ok(Number.isInteger(comparison.invariantCount) && comparison.invariantCount >= 0);
  }
  assert.ok(output.guidance.comparisons.some(({ invariantCount }) => invariantCount > 0));
  assert.ok(!output.omissions.optionalDetail.some((entry) => entry.includes("includeComparisons")));
});

test("slimGuidance elides unchanged records and conserves the record total", () => {
  const fake = {
    alternatives: [
      { id: "alternative:a", graph: { nodes: [], edges: [], groups: [], views: [] } }
    ],
    comparisons: [
      {
        id: "comparison:x",
        changes: [
          { id: "change:1", change: "added" },
          { id: "change:2", change: "unchanged" },
          { id: "change:3", change: "unchanged" },
          { id: "change:4", change: "changed" }
        ]
      }
    ]
  } as unknown as RagVisualGuidance;
  const slimmed = slimGuidance(fake, false, true);
  assert.ok(!("graph" in slimmed.alternatives[0]));
  assert.ok(slimmed.comparisons);
  assert.deepEqual(slimmed.comparisons[0].changes.map(({ id }) => id), ["change:1", "change:4"]);
  assert.equal(slimmed.comparisons[0].invariantCount, 2);
  assert.equal(slimmed.comparisons[0].changes.length + slimmed.comparisons[0].invariantCount, 4);
  const withoutComparisons = slimGuidance(fake, true, false);
  assert.equal(withoutComparisons.comparisons, undefined);
  assert.ok(withoutComparisons.alternatives[0].graph);
});
```

In `test/visualization-security.test.ts`, in the test `"visual guidance labels claims as unvalidated..."`, the final assertion currently parses the tool output's guidance with the internal schema, which now fails because graphs are absent by default. Add the output-schema import and swap the assertion:

```ts
import { VisualizeRagImplementationOutputSchema, visualizeRagImplementation } from "../src/tools/register-v03.js";
```

(merge with the existing import from that module) and replace:

```ts
  assert.equal(RagVisualGuidanceSchema.safeParse(sparse).success, true);
```

with:

```ts
  assert.equal(VisualizeRagImplementationOutputSchema.shape.guidance.safeParse(sparse).success, true);
```

If `RagVisualGuidanceSchema` is then unused in that file, remove it from its import.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build 2>&1 | head -20`
Expected: tsc errors — `slimGuidance` is not exported and `includeGraphs` does not exist on the input type. (Compile failure is the RED state here; the runtime assertions fail next once the API exists.)

- [ ] **Step 3: Implement schema variants, flags, and slimGuidance**

In `src/tools/register-v03.ts`:

(a) Extend the schemas import (keep the existing names; add four):

```ts
import {
  RagVisualGuidanceSchema,
  VisualAlternativeRoleSchema,
  VisualAlternativeSchema,
  VisualComparisonChangeSchema,
  VisualComparisonSchema,
  VisualGraphSchema,
  VisualViewKindSchema,
  VisualWalkthroughScenarioSchema,
  type RagVisualGuidance,
  type VisualAlternativeRole,
  type VisualGraph,
  type VisualViewKind,
  type VisualWalkthroughScenario
} from "../../schemas/visualization.js";
```

(b) Add the two flags to `VisualizeRagImplementationInputSchema` (after `detailLevel`):

```ts
  detailLevel: z.enum(["compact", "full"]).optional(),
  includeGraphs: z.boolean().optional()
    .describe("Include the full structural graph on every alternative (large). Default false."),
  includeComparisons: z.boolean().optional()
    .describe("Include differences-only structural comparisons with invariantCount (large). Default false.")
```

(c) Below the input schema, add the response-facing schema variants (the internal schemas wrap their strict objects in `.superRefine`/`.refine` effects, so `.innerType()` recovers the strict object for extension; the dropped cross-reference refinements are safe to lose here because the full guidance was already validated internally before slimming):

```ts
const ResponseAlternativeSchema = VisualAlternativeSchema.extend({
  graph: VisualGraphSchema.optional()
});

const ResponseComparisonChangeSchema = VisualComparisonChangeSchema.extend({
  change: z.enum(["added", "removed", "changed"])
});

const ResponseComparisonSchema = VisualComparisonSchema.innerType().extend({
  changes: z.array(ResponseComparisonChangeSchema).max(500),
  invariantCount: z.number().int().nonnegative()
});

const ResponseGuidanceSchema = RagVisualGuidanceSchema.innerType().extend({
  alternatives: z.array(ResponseAlternativeSchema).min(1).max(4),
  comparisons: z.array(ResponseComparisonSchema).max(12).optional()
});
```

(d) In `VisualizeRagImplementationOutputSchema`, change two lines:

```ts
  toolContractVersion: z.literal("0.4"),
```

and

```ts
  guidance: ResponseGuidanceSchema,
```

(e) In `visualizeRagImplementation`, read the flags right after `detailLevel`:

```ts
  const includeGraphs = input.includeGraphs ?? false;
  const includeComparisons = input.includeComparisons ?? false;
```

change the returned object's version and guidance lines:

```ts
    toolContractVersion: "0.4",
```

```ts
    guidance: slimGuidance(projected, includeGraphs, includeComparisons),
```

and extend `optionalDetail` (after the oversized-viewer-URL entry):

```ts
        ...(includeGraphs ? [] : ["Structural graphs omitted; set includeGraphs=true to include them."]),
        ...(includeComparisons ? [] : ["Structural comparisons omitted; set includeComparisons=true to include them."])
```

(f) Add `slimGuidance` after `projectGuidance` (exported for the unit test):

```ts
type ResponseGuidance = z.infer<typeof ResponseGuidanceSchema>;

export function slimGuidance(
  guidance: RagVisualGuidance,
  includeGraphs: boolean,
  includeComparisons: boolean
): ResponseGuidance {
  const alternatives = guidance.alternatives.map((alternative) => {
    if (includeGraphs) return alternative;
    const { graph: _graph, ...withoutGraph } = alternative;
    return withoutGraph;
  });
  const { comparisons: fullComparisons, ...base } = guidance;
  if (!includeComparisons) return { ...base, alternatives };
  return {
    ...base,
    alternatives,
    comparisons: fullComparisons.map((comparison) => {
      const changes = comparison.changes.filter(({ change }) => change !== "unchanged");
      return { ...comparison, changes, invariantCount: comparison.changes.length - changes.length };
    })
  };
}
```

- [ ] **Step 4: Run the focused tests to verify they pass**

Run: `npm run build && node --test dist/test/visualization-tools.test.js dist/test/visualization-security.test.js`
Expected: all tests pass, including the three new ones. If the `invariantCount > 0` assertion in the includeComparisons test fails, inspect the actual comparisons for the test workload before changing anything — the assertion is load-bearing (it proves unchanged records existed and were elided).

- [ ] **Step 5: Run the full suite**

Run: `npm test 2>&1 | tail -10`
Expected: all tests pass. The golden/baseline/contract-fixture suites exercise the internal builder (`designRagVisualGuidance`), which this task does not touch — if any of them fail, that is a signal something internal was modified by mistake; investigate rather than regenerating fixtures.

- [ ] **Step 6: Commit**

```bash
git add src/tools/register-v03.ts test/visualization-tools.test.ts test/visualization-security.test.ts
git commit -m "Gate graphs and comparisons behind opt-in flags (contract 0.4)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: Documentation and payload verification

**Files:**
- Modify: `README.md` (the section documenting `visualize_rag_implementation` / the diagram viewer)
- Modify: `docs/visual-rendering-v0.3.md`

**Interfaces:**
- Consumes: Task 1's flags and output shape.
- Produces: user-facing docs; a measured before/after payload record.

- [ ] **Step 1: Document the contract change**

In `docs/visual-rendering-v0.3.md`, the `### viewerUrl` section ends with a sentence stating that adding the field "does not change `toolContractVersion` (`0.3`)". Replace that sentence with:

```markdown
This field was added within contract `0.3`; the current contract is `0.4`
(see "Contract 0.4" below).
```

Then append this section to the document:

```markdown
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

When a section is omitted, `omissions.optionalDetail` names the flag that
re-enables it. `toolContractVersion` is `"0.4"`. The internal pipeline
still builds and validates full graphs and comparisons (Mermaid rendering
depends on them); gating happens only at response projection.
```

- [ ] **Step 2: Document in README**

In `README.md`, where `visualize_rag_implementation` is described (adjust placement and heading level to match the file), add:

```markdown
By default the response omits the per-alternative structural graphs and the
structural comparisons — the two largest sections, ~85% of a typical
payload. Opt back in with `includeGraphs: true` and/or
`includeComparisons: true`; opted-in comparisons are differences-only, with
an `invariantCount` per comparison replacing the elided "unchanged"
records. Omitted sections are named in `omissions.optionalDetail`. The tool
contract version is `0.4`.
```

- [ ] **Step 3: Measure the payload before/after**

Run:

```bash
npm run build
node -e "
const { visualizeRagImplementation } = await import('./dist/src/tools/register-v03.js');
const workload = {
  corpus: { documentCount: { strength: 'context', value: 50000 } },
  security: { aclStrategy: { strength: 'required', value: 'document-filter' } }
};
const slim = visualizeRagImplementation({ workload });
const fat = visualizeRagImplementation({ workload, includeGraphs: true, includeComparisons: true });
console.log('default KB:', Math.round(JSON.stringify(slim).length / 1024));
console.log('opted-in KB:', Math.round(JSON.stringify(fat).length / 1024));
" --input-type=module
```

Expected: the default is a small fraction of the opted-in size (roughly 75 KB vs 250+ KB for this workload; exact numbers vary). Record both numbers in the commit message body.

- [ ] **Step 4: Run the full suite one last time**

Run: `npm test 2>&1 | tail -5`
Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add README.md docs/visual-rendering-v0.3.md
git commit -m "Document contract 0.4 opt-in flags

Default/opted-in payload for the reference workload: <default> KB / <opted-in> KB.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```
