# RAG Decision Engine & Corpus Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the RAG MCP from a populated-but-inert knowledge base into a fit-first, cost-aware decision-support engine, then expand the corpus comprehensively so every RAG option is represented and reachable.

**Architecture:** Two phases. **Phase 1 (engine)** adds a structured cost dimension, de-hardcodes the recommenders so they read the whole corpus by attributes/tags, adds a richer documented spec-input surface, and reshapes `recommend_rag_architecture` into staged decision-support (hard-fit filter → soft optimize → ranked primary + alternatives, labeled advisory). **Phase 2 (corpus)** authors ~85 new entries across all 11 sections against fixed templates, respecting referential-integrity ordering. Phase 1 is fully testable over the *current* corpus; Phase 2 is testable on its own. The phase boundary is a review checkpoint.

**Tech Stack:** TypeScript (strict, ESM, Node 22), Zod schemas, `node:test` + `node:assert/strict`, JSON knowledge files loaded via a manifest.

**Spec:** `docs/superpowers/specs/2026-07-09-rag-decision-engine-and-corpus-design.md`

## Global Constraints

- Node.js 22+, strict TypeScript, ES modules, 2-space indentation.
- `camelCase` for vars/functions, `PascalCase` for exported types/schemas, schema exports suffixed `Schema`.
- Keep MCP tools thin; logic lives in `src/core/`. Never hand-edit `dist/`.
- Read-only, deterministic runtime. No new external services, no auth, no runtime LLM calls, no live scraping.
- `costProfile` is qualitative tiers `low|medium|high` + a `notes` string. **No dollar figures.**
- Every curated entry keeps `citations`, `confidence` (`low|medium|high`), and `lastReviewed` (`YYYY-MM-DD`).
- Referential integrity (enforced by `assertKnowledgeReferences`): pattern `recommendedChunking`→chunking IDs; pattern `retrievalFit`→retrieval IDs; rule `recommend`/`avoid`→pattern IDs; all IDs unique.
- Validation gates for every data/logic change: `npm run validate:data` then `npm test`. `npm run report:stale` before the final commit.
- New Zod fields that touch existing data are added with `.default([])` or `.optional()` so the current corpus keeps validating; backfill happens in the same task that adds the field.
- Work happens on branch `rag-corpus-and-engine-upgrade` (already created). The post-commit docs hook runs Codex; prefix every `git commit` in this plan with `CODEX_DOC_KEEPER_SKIP=1` to avoid auto-regenerating README/AGENTS mid-plan. Docs are updated deliberately in Task 9 and Task 21.

---

# PHASE 1 — Decision engine

## File map (Phase 1)

- Modify `schemas/knowledge.ts` — add `CostProfileSchema`; add `costProfile?` to five entry schemas; add `concernTags`/`traitTags`; extend nothing else.
- Modify `src/core/advisory.ts` — de-hardcode `buildEvaluationPlan` + `selectRetrieval`; add cost scoring + cost in compare output; export mapping helpers reused by rules.
- Modify `src/core/rules.ts` — richer `RecommendationInput`; fit-first hard-filter + soft score; new `ArchitectureRecommendationResult` shape; delegate embedding/DB/eval suggestions to `advisory.ts`.
- Modify `src/tools/register.ts` — extend `recommend_rag_architecture` input schema + all tool descriptions (documented vocabulary); surface `costProfile` in `compare_rag_patterns`.
- Modify tests: `test/rules.test.ts` (re-derive), `test/advisory.test.ts`, `test/knowledge.test.ts`, `test/search.test.ts` as needed; add `test/costprofile.test.ts`.
- Modify `README.md`, `AGENTS.md`, `data/knowledge.json` (version bump) in Task 9.

---

### Task 1: Add the cost dimension and selector tags to the schemas

**Files:**
- Modify: `schemas/knowledge.ts`
- Test: `test/costprofile.test.ts` (create)

**Interfaces:**
- Produces: `CostProfileSchema`, `type CostProfile`; optional `costProfile` on `RagPatternSchema`, `ChunkingStrategySchema`, `RetrievalMethodSchema`, `EmbeddingOptionSchema`, `VectorDatabaseSchema`; `concernTags: string[]` (default `[]`) on `EvaluationMetricSchema`; `traitTags: string[]` (default `[]`) on `RetrievalMethodSchema`.

- [x] **Step 1: Write the failing test**

Create `test/costprofile.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { CostProfileSchema, RagPatternSchema } from "../schemas/knowledge.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";

test("CostProfileSchema accepts qualitative tiers with notes", () => {
  const parsed = CostProfileSchema.parse({
    indexing: "low",
    query: "medium",
    infra: "high",
    notes: "Managed service; query cost dominated by reranking calls."
  });
  assert.equal(parsed.query, "medium");
});

test("CostProfileSchema rejects dollar-style values", () => {
  assert.throws(() =>
    CostProfileSchema.parse({ indexing: "$5", query: "medium", infra: "high", notes: "x" })
  );
});

test("costProfile is optional on rag patterns", () => {
  const base = loadKnowledgeBase().ragPatterns[0];
  assert.doesNotThrow(() => RagPatternSchema.parse(base));
});

test("evaluation metrics and retrieval methods expose tag arrays", () => {
  const kb = loadKnowledgeBase();
  assert.ok(Array.isArray(kb.evaluationMetrics[0].concernTags));
  assert.ok(Array.isArray(kb.retrievalMethods[0].traitTags));
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/costprofile.test.ts`
Expected: FAIL — `CostProfileSchema` is not exported / `concernTags` undefined.

- [x] **Step 3: Implement the schema additions**

In `schemas/knowledge.ts`, after `CitationSchema`, add:

```ts
export const CostTierSchema = z.enum(["low", "medium", "high"]);

export const CostProfileSchema = z.object({
  indexing: CostTierSchema,
  query: CostTierSchema,
  infra: CostTierSchema,
  notes: z.string().min(1)
});
```

Add `costProfile: CostProfileSchema.optional()` as a field on each of: `RagPatternSchema`, `ChunkingStrategySchema`, `RetrievalMethodSchema`, `EmbeddingOptionSchema`, `VectorDatabaseSchema` (place it just before `citations` in each).

Add `traitTags: z.array(z.string().min(1)).default([])` to `RetrievalMethodSchema` (before `citations`).

Add `concernTags: z.array(z.string().min(1)).default([])` to `EvaluationMetricSchema` (before `citations`).

At the bottom, add the exported types:

```ts
export type CostProfile = z.infer<typeof CostProfileSchema>;
```

- [x] **Step 4: Run test to verify it passes**

Run: `npx tsx --test test/costprofile.test.ts`
Expected: PASS (4 tests).

- [x] **Step 5: Run full validation to confirm existing data still loads**

Run: `npm run validate:data && npm test`
Expected: PASS — defaults keep existing files valid.

- [x] **Step 6: Commit**

```bash
git add schemas/knowledge.ts test/costprofile.test.ts
CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: add costProfile + selector tags to knowledge schemas"
```

---

### Task 2: Backfill costProfile onto existing comparative entries

**Files:**
- Modify: `data/knowledge/rag-patterns/basic.json`, `data/knowledge/rag-patterns/advanced.json`, `data/knowledge/chunking-strategies.json`, `data/knowledge/retrieval-methods.json`, `data/knowledge/embedding-options.json`, `data/knowledge/vector-databases.json`
- Test: `test/costprofile.test.ts` (extend)

**Interfaces:**
- Consumes: `CostProfileSchema` shape from Task 1.
- Produces: every entry in the five costed sections has a populated `costProfile`.

**Authoring rule (apply judgment per entry, using these anchors):**
- `indexing` = build/ingest cost (embedding calls, index construction, OCR, graph building).
- `query` = per-query cost (rerankers, multi-hop, LLM calls in the loop).
- `infra` = standing footprint (managed service, GPU, distributed cluster).
- Anchors: FAISS/local = `low/low/low`; hosted-API embeddings = `medium/medium/low`; GraphRAG/RAPTOR = `high/medium/medium`; managed distributed DB = `medium/medium/high`; a reranker retrieval method = `low/high/low`.

- [x] **Step 1: Write the failing test**

Append to `test/costprofile.test.ts`:

```ts
test("all costed sections are fully backfilled", () => {
  const kb = loadKnowledgeBase();
  const costed = [
    ...kb.ragPatterns,
    ...kb.chunkingStrategies,
    ...kb.retrievalMethods,
    ...kb.embeddingOptions,
    ...kb.vectorDatabases
  ];
  const missing = costed.filter((e) => !e.costProfile).map((e) => e.id);
  assert.deepEqual(missing, [], `entries missing costProfile: ${missing.join(", ")}`);
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/costprofile.test.ts`
Expected: FAIL — every existing entry is missing `costProfile`.

- [x] **Step 3: Add costProfile to every entry in the five files**

For each entry, insert a `costProfile` object before its `citations`. Example for `naive-rag` in `data/knowledge/rag-patterns/basic.json`:

```json
"costProfile": {
  "indexing": "low",
  "query": "low",
  "infra": "low",
  "notes": "Single embedding pass plus a vector index; no reranking or graph construction."
},
```

Example for `faiss` in `data/knowledge/vector-databases.json`:

```json
"costProfile": {
  "indexing": "low",
  "query": "low",
  "infra": "low",
  "notes": "Library-level; runs in-process with no managed service, but you operate persistence yourself."
},
```

Apply to all 7 basic + 8 advanced patterns, 7 chunking strategies, 17 retrieval methods, 6 embedding options, 8 vector databases.

- [x] **Step 4: Run tests**

Run: `npm run validate:data && npx tsx --test test/costprofile.test.ts`
Expected: PASS — `missing` is empty.

- [x] **Step 5: Commit**

```bash
git add data/knowledge test/costprofile.test.ts
CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: backfill costProfile on existing comparative entries"
```

---

### Task 3: Backfill selector tags on existing metrics and retrieval methods

**Files:**
- Modify: `data/knowledge/evaluation-metrics.json`, `data/knowledge/retrieval-methods.json`
- Test: `test/advisory.test.ts` (extend)

**Interfaces:**
- Produces: `concernTags` on every metric, `traitTags` on every retrieval method — the vocabularies the de-hardcoded selectors (Tasks 4–5) match against.

**Controlled vocabularies:**
- `concernTags` ⊆ `answer-quality | retrieval-quality | latency | cost | freshness | permissions | citations | abstention | throughput`.
- `traitTags` ⊆ `permissions | freshness | temporal | exact_terms | relationships | repeated_questions | logs | multilingual | tables | long_context | general`.

Backfill anchors: `faithfulness`/`answer-relevance` → `["answer-quality"]`; `recall-at-k`/`mrr`/`ndcg` → `["retrieval-quality"]`; `latency-p95` → `["latency"]`; `cost-per-answer` → `["cost"]`; `source-freshness` → `["freshness"]`; `permission-leakage-rate` → `["permissions"]`; `citation-coverage` → `["citations","answer-quality"]`; `abstention-accuracy` → `["abstention"]`. Retrieval: `bm25`/`fielded-search` → `["exact_terms","logs"]`; `metadata-filtered-retrieval` → `["permissions","freshness"]`; `semantic-caching` → `["repeated_questions"]`; `graph-traversal`/`community-summary` → `["relationships"]`; `temporal-retrieval` → `["temporal","freshness"]`; `dense-vector`/`reranker` → `["general"]`.

- [x] **Step 1: Write the failing test**

Append to `test/advisory.test.ts`:

```ts
import { loadKnowledgeBase } from "../src/core/knowledge.js";

test("metrics and retrieval methods are tagged for selection", () => {
  const kb = loadKnowledgeBase();
  const untaggedMetrics = kb.evaluationMetrics.filter((m) => m.concernTags.length === 0).map((m) => m.id);
  const untaggedRetrieval = kb.retrievalMethods.filter((r) => r.traitTags.length === 0).map((r) => r.id);
  assert.deepEqual(untaggedMetrics, [], `untagged metrics: ${untaggedMetrics.join(", ")}`);
  assert.deepEqual(untaggedRetrieval, [], `untagged retrieval: ${untaggedRetrieval.join(", ")}`);
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/advisory.test.ts`
Expected: FAIL — all tags default to `[]`.

- [x] **Step 3: Add `concernTags` to all 12 metrics and `traitTags` to all 17 retrieval methods** using the anchors above (insert before `citations` in each entry).

- [x] **Step 4: Run tests**

Run: `npm run validate:data && npx tsx --test test/advisory.test.ts`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add data/knowledge test/advisory.test.ts
CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: tag existing metrics and retrieval methods for corpus-driven selection"
```

---

### Task 4: De-hardcode evaluation-plan and retrieval selection

**Files:**
- Modify: `src/core/advisory.ts:167-258` (`buildEvaluationPlan`, `selectRetrieval`)
- Test: `test/advisory.test.ts` (extend)

**Interfaces:**
- Consumes: `concernTags`, `traitTags` from Task 3.
- Produces: `buildEvaluationPlan` and `selectRetrieval` select from the whole corpus by tag; new tagged entries are surfaced automatically.

- [x] **Step 1: Write the failing test**

Append to `test/advisory.test.ts`:

```ts
import { buildEvaluationPlan } from "../src/core/advisory.js";

test("evaluation plan selects by concern tag, not a fixed id list", () => {
  const kb = loadKnowledgeBase();
  const plan = buildEvaluationPlan({ businessCritical: true, concerns: ["latency", "cost"] }, kb);
  const ids = plan.metrics.map((m) => m.id);
  // core answer-quality metrics always present
  assert.ok(ids.includes("faithfulness"));
  // every metric tagged latency OR cost is included, not just latency-p95/cost-per-answer
  const expected = kb.evaluationMetrics
    .filter((m) => m.concernTags.some((t) => ["latency", "cost"].includes(t)))
    .map((m) => m.id);
  for (const id of expected) assert.ok(ids.includes(id), `missing ${id}`);
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/advisory.test.ts`
Expected: FAIL — current `buildEvaluationPlan` only includes hardcoded ids.

- [x] **Step 3: Rewrite `buildEvaluationPlan` and `selectRetrieval`**

Replace `buildEvaluationPlan` body's metric selection with tag-driven selection:

```ts
export function buildEvaluationPlan(input: EvaluationPlanInput, kb: KnowledgeBase) {
  const concerns = normalize(input.concerns);
  const wantedTags = new Set<string>(["answer-quality", "retrieval-quality"]);
  if (input.businessCritical) {
    wantedTags.add("citations");
    wantedTags.add("abstention");
  }
  for (const concern of concerns) wantedTags.add(concern); // latency, cost, freshness, permissions, citations

  const selected = kb.evaluationMetrics.filter((metric) =>
    metric.concernTags.some((tag) => wantedTags.has(tag))
  );

  return {
    metrics: selected,
    testSets: [
      "Golden questions with expected supporting source IDs.",
      "Adversarial questions that should abstain or ask for clarification.",
      "Permission fixtures covering allowed, denied, and recently revoked documents.",
      "Freshness fixtures covering current, stale, deleted, and superseded sources."
    ],
    cadence: "Run lightweight retrieval checks on every knowledge update and full answer-quality evaluation before release."
  };
}
```

Replace `selectRetrieval` with tag-driven selection (keep `dense-vector`+`bm25` as always-on baseline):

```ts
function selectRetrieval(methods: RetrievalMethod[], traits: string[]): RetrievalMethod[] {
  const traitSet = new Set(traits);
  return methods.filter((method) => {
    if (method.id === "dense-vector" || method.id === "bm25") return true;
    return method.traitTags.some((tag) => traitSet.has(tag));
  });
}
```

- [x] **Step 4: Run tests**

Run: `npx tsx --test test/advisory.test.ts`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add src/core/advisory.ts test/advisory.test.ts
CODEX_DOC_KEEPER_SKIP=1 git commit -m "refactor: select eval metrics and retrieval by tag instead of hardcoded ids"
```

---

### Task 5: Add cost scoring to embedding/DB recommenders and delegate from rules

**Files:**
- Modify: `src/core/advisory.ts` (`recommendEmbeddingModelType`, `recommendVectorDatabase`)
- Modify: `src/core/rules.ts:199-232` (`suggestEmbeddings`, `suggestVectorDatabases`)
- Test: `test/advisory.test.ts` (extend)

**Interfaces:**
- Consumes: `costProfile` (Task 2), attribute-driven recommenders.
- Produces: `recommendEmbeddingModelType`/`recommendVectorDatabase` accept an optional `costSensitivity`; `rules.ts` delegates its embedding/DB suggestions to these recommenders so the whole corpus is reachable.

- [x] **Step 1: Write the failing test**

Append to `test/advisory.test.ts`:

```ts
import { recommendVectorDatabase } from "../src/core/advisory.js";

test("high cost sensitivity demotes high-infra databases", () => {
  const kb = loadKnowledgeBase();
  const neutral = recommendVectorDatabase({ documentCount: 5000 }, kb).recommendations.map((r) => r.id);
  const costAverse = recommendVectorDatabase(
    { documentCount: 5000, costSensitivity: "high" },
    kb
  ).recommendations.map((r) => r.id);
  // local/embedded low-infra options should not rank lower under cost aversion
  assert.ok(costAverse.includes("faiss") || costAverse.includes("lancedb"));
  assert.notDeepEqual(neutral, costAverse);
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/advisory.test.ts`
Expected: FAIL — `costSensitivity` not accepted / no effect.

- [x] **Step 3: Add cost scoring + delegation**

Add `costSensitivity?: "low" | "medium" | "high"` to `VectorDatabaseRecommendationInput` and `EmbeddingRecommendationInput`. Add a shared helper in `advisory.ts`:

```ts
function costPenalty(profile: CostProfile | undefined, sensitivity?: "low" | "medium" | "high"): number {
  if (!profile || !sensitivity || sensitivity === "low") return 0;
  const weight = sensitivity === "high" ? 1 : 0.5;
  const tierCost = (t: "low" | "medium" | "high") => (t === "high" ? -6 : t === "medium" ? -2 : 2);
  return Math.round(weight * (tierCost(profile.indexing) + tierCost(profile.query) + tierCost(profile.infra)));
}
```

Import `CostProfile` from the schema. In both recommenders, add `score += costPenalty(database.costProfile, input.costSensitivity)` (and the embedding equivalent) and push a reason when the penalty is negative (e.g. `"Higher cost profile under cost sensitivity."`).

In `src/core/rules.ts`, delete the hardcoded `suggestEmbeddings`/`suggestVectorDatabases` bodies and replace with delegation:

```ts
function suggestEmbeddings(kb: KnowledgeBase, input: Required<RecommendationInput>): string[] {
  return recommendEmbeddingModelType(
    {
      modalities: input.modalities,
      localOnly: input.localOnly,
      multilingual: input.multilingual,
      constraints: input.constraints,
      costSensitivity: input.costSensitivity
    },
    kb
  ).recommendations.map((r) => r.id).slice(0, 5);
}

function suggestVectorDatabases(kb: KnowledgeBase, input: Required<RecommendationInput>): string[] {
  return recommendVectorDatabase(
    {
      documentCount: input.documentCount || undefined,
      needsMetadataFiltering: input.contentTraits.includes("permissions") || input.constraints.includes("security"),
      needsHybridSearch: input.contentTraits.includes("exact_terms") || input.contentTraits.includes("logs"),
      deploymentPreference: input.localOnly ? "local" : undefined,
      costSensitivity: input.costSensitivity
    },
    kb
  ).recommendations.map((r) => r.id).slice(0, 5);
}
```

Add the import at the top of `rules.ts`: `import { recommendEmbeddingModelType, recommendVectorDatabase } from "./advisory.js";`. (The new `input.modalities`/`multilingual`/`costSensitivity` fields land in Task 6; if implementing Task 5 first, reference them as optional and default in `normalizeInput`.)

- [x] **Step 4: Run tests**

Run: `npx tsx --test test/advisory.test.ts`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add src/core/advisory.ts src/core/rules.ts test/advisory.test.ts
CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: cost-aware embedding/db scoring and corpus-driven delegation from rules"
```

---

### Task 6: Fit-first, staged architecture recommendation

**Files:**
- Modify: `src/core/rules.ts` (`RecommendationInput`, `normalizeInput`, `recommendArchitecture`, result types)
- Test: `test/rules.test.ts` (extend; re-derivation happens in Task 9)

**Interfaces:**
- Produces:
  ```ts
  type Tier = "low" | "medium" | "high";
  export type RecommendationInput = {
    documentCount?: number; fileTypes?: string[]; contentTraits?: string[]; constraints?: string[];
    localOnly?: boolean; businessCritical?: boolean;
    latencyBudgetMs?: number; costSensitivity?: Tier; queryVolume?: number;
    multilingual?: boolean; modalities?: string[]; updateFrequency?: "static" | "periodic" | "realtime";
  };
  export type ArchitectureCandidate = {
    id: string; name: string; fitStatus: "fits" | "excluded"; fitSummary: string;
    excludedBecause: string[]; score: number; latency: RagPattern["latency"];
    scaleFit: "within" | "below_min" | "above_max" | "unknown";
    costProfile?: CostProfile; pros: string[]; cons: string[];
    requiredExtras: string[]; warnings: string[];
  };
  export type ArchitectureRecommendationResult = {
    advisory: string; primary?: ArchitectureCandidate; alternatives: ArchitectureCandidate[];
    excluded: ArchitectureCandidate[]; assumptions: string[];
    suggestedChunking: string[]; retrievalPlan: string[]; suggestedProcessors: string[];
    scaleBand?: string; embeddingPlan: string[]; vectorDatabasePlan: string[]; evaluationPlan: string[];
  };
  ```

- [x] **Step 1: Write the failing tests**

Append to `test/rules.test.ts`:

```ts
test("hard-fit filter excludes local-incompatible patterns with a reason", () => {
  const kb = loadKnowledgeBase();
  const result = recommendArchitecture({ documentCount: 2000, localOnly: true }, kb);
  const excludedIds = result.excluded.map((c) => c.id);
  const localNo = kb.ragPatterns.filter((p) => p.localSupport === "no").map((p) => p.id);
  for (const id of localNo) assert.ok(excludedIds.includes(id), `expected ${id} excluded`);
  for (const c of result.excluded) assert.ok(c.excludedBecause.length > 0);
});

test("result is advisory and shaped as primary + alternatives with pros/cons", () => {
  const kb = loadKnowledgeBase();
  const result = recommendArchitecture({ documentCount: 500, fileTypes: ["pdf"], businessCritical: true }, kb);
  assert.match(result.advisory, /advisory|prior|override/i);
  assert.ok(result.primary);
  assert.ok(result.primary.pros.length > 0 && result.primary.cons.length > 0);
  assert.equal(result.primary.fitStatus, "fits");
  assert.ok(Array.isArray(result.alternatives));
});

test("cost sensitivity lowers the score of very high complexity patterns", () => {
  const kb = loadKnowledgeBase();
  const neutral = recommendArchitecture({ documentCount: 200000 }, kb);
  const averse = recommendArchitecture({ documentCount: 200000, costSensitivity: "high" }, kb);
  const find = (r, id) => [r.primary, ...r.alternatives, ...r.excluded].find((c) => c && c.id === id);
  const graphNeutral = find(neutral, "graph-rag")?.score ?? 0;
  const graphAverse = find(averse, "graph-rag")?.score ?? 0;
  assert.ok(graphAverse < graphNeutral);
});
```

- [x] **Step 2: Run tests to verify they fail**

Run: `npx tsx --test test/rules.test.ts`
Expected: FAIL — old shape returns `recommendations`, no `excluded[].excludedBecause`, no `advisory`.

- [x] **Step 3: Implement the fit-first engine**

Extend `RecommendationInput` and `normalizeInput` with the six new fields (defaults: `latencyBudgetMs: 0`, `costSensitivity: undefined`→treat as `"low"`, `queryVolume: 0`, `multilingual: false`, `modalities: []`, `updateFrequency: "static"`). Replace `recommendArchitecture` with:

```ts
export function recommendArchitecture(input: RecommendationInput, kb: KnowledgeBase): ArchitectureRecommendationResult {
  const spec = normalizeInput(input);
  const assumptions = buildAssumptions(spec);
  const candidates = kb.ragPatterns.map((pattern) => buildCandidate(pattern, spec));

  const fits = candidates.filter((c) => c.fitStatus === "fits").sort((a, b) => b.score - a.score);
  const excluded = candidates.filter((c) => c.fitStatus === "excluded");
  const [primary, ...alternatives] = fits;

  return {
    advisory:
      "Ordering is an advisory default, not a verdict. Override with domain context the tool cannot see, and re-call with adjusted constraints for another version.",
    primary,
    alternatives: alternatives.slice(0, 4),
    excluded,
    assumptions,
    suggestedChunking: unique((primary ? [primary, ...alternatives] : []).flatMap((c) =>
      kb.ragPatterns.find((p) => p.id === c.id)?.recommendedChunking ?? [])).slice(0, 8),
    retrievalPlan: unique((primary ? [primary, ...alternatives] : []).flatMap((c) =>
      kb.ragPatterns.find((p) => p.id === c.id)?.retrievalFit ?? [])).slice(0, 8),
    suggestedProcessors: suggestProcessors(kb, spec),
    scaleBand: suggestScaleBand(kb, spec),
    embeddingPlan: suggestEmbeddings(kb, spec),
    vectorDatabasePlan: suggestVectorDatabases(kb, spec),
    evaluationPlan: suggestEvaluationMetrics(kb, spec)
  };
}

function buildCandidate(pattern: RagPattern, spec: Required<RecommendationInput>): ArchitectureCandidate {
  const hard = hardFit(pattern, spec);
  const scaleFit = classifyScale(pattern, spec);
  return {
    id: pattern.id,
    name: pattern.name,
    fitStatus: hard.fits ? "fits" : "excluded",
    fitSummary: hard.fits ? pattern.decisionGuidance : hard.reasons[0],
    excludedBecause: hard.reasons,
    score: hard.fits ? softScore(pattern, spec) : 0,
    latency: pattern.latency,
    scaleFit,
    costProfile: pattern.costProfile,
    pros: unique([...pattern.strengths, ...pattern.goodFor]).slice(0, 6),
    cons: unique([...pattern.weaknesses, ...pattern.failureModes, ...pattern.badFor]).slice(0, 6),
    requiredExtras: [...pattern.requiredComponents],
    warnings: pattern.failureModes.slice(0, 1)
  };
}

function hardFit(pattern: RagPattern, spec: Required<RecommendationInput>): { fits: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (spec.localOnly && pattern.localSupport === "no") {
    reasons.push(`${pattern.name} cannot run local-only, which this workload requires.`);
  }
  if (spec.documentCount > 0) {
    if (spec.documentCount < pattern.scaleRange.minDocuments) {
      reasons.push(`${pattern.name} targets larger corpora than ${spec.documentCount} documents.`);
    }
    if (pattern.scaleRange.maxDocuments !== null && spec.documentCount > pattern.scaleRange.maxDocuments) {
      reasons.push(`${pattern.name} does not scale to ${spec.documentCount} documents.`);
    }
  }
  return { fits: reasons.length === 0, reasons };
}

function classifyScale(pattern: RagPattern, spec: Required<RecommendationInput>): ArchitectureCandidate["scaleFit"] {
  if (spec.documentCount === 0) return "unknown";
  if (spec.documentCount < pattern.scaleRange.minDocuments) return "below_min";
  if (pattern.scaleRange.maxDocuments !== null && spec.documentCount > pattern.scaleRange.maxDocuments) return "above_max";
  return "within";
}

function softScore(pattern: RagPattern, spec: Required<RecommendationInput>): number {
  let score = 50 + complexityPenalty[pattern.complexity];
  if (spec.businessCritical && pattern.businessSupport === "yes") score += 8;
  if (spec.localOnly && pattern.localSupport === "yes") score += 6;
  // latency budget
  if (spec.latencyBudgetMs > 0 && spec.latencyBudgetMs < 500) {
    if (pattern.latency === "low") score += 6;
    if (pattern.latency === "medium") score -= 6;
    if (pattern.latency === "high") score -= 14;
  }
  // cost sensitivity via costProfile (fallback to complexity when absent)
  score += patternCostPenalty(pattern, spec.costSensitivity);
  if (spec.constraints.includes("low_latency") && pattern.latency === "low") score += 6;
  if (hasAny(spec.contentTraits, pattern.goodFor)) score += 6;
  if (hasAny(spec.contentTraits, pattern.badFor)) score -= 8;
  if (spec.multilingual) score += 1; // neutral nudge; embeddings carry the real multilingual fit
  return score;
}

function patternCostPenalty(pattern: RagPattern, sensitivity: Required<RecommendationInput>["costSensitivity"]): number {
  if (!sensitivity || sensitivity === "low") return 0;
  const weight = sensitivity === "high" ? 1 : 0.5;
  if (pattern.costProfile) {
    const tc = (t: "low" | "medium" | "high") => (t === "high" ? -6 : t === "medium" ? -2 : 2);
    return Math.round(weight * (tc(pattern.costProfile.indexing) + tc(pattern.costProfile.query) + tc(pattern.costProfile.infra)));
  }
  if (pattern.complexity === "very_high") return Math.round(weight * -12);
  if (pattern.complexity === "high") return Math.round(weight * -6);
  return 0;
}
```

Keep `suggestProcessors`, `suggestScaleBand`, `suggestEvaluationMetrics`, `hasAny`, `unique`, `normalizeList`, `complexityPenalty`. Update `suggestEmbeddings`/`suggestVectorDatabases` to the delegated versions from Task 5 (now that `spec` carries `modalities`/`multilingual`/`costSensitivity`). Update `suggestEvaluationMetrics` to route through `buildEvaluationPlan` by concern:

```ts
function suggestEvaluationMetrics(kb: KnowledgeBase, spec: Required<RecommendationInput>): string[] {
  const concerns: string[] = [];
  if (spec.constraints.includes("low_latency") || spec.latencyBudgetMs > 0) concerns.push("latency");
  if (spec.constraints.includes("low_cost") || spec.costSensitivity === "high") concerns.push("cost");
  if (spec.contentTraits.includes("freshness") || spec.contentTraits.includes("temporal")) concerns.push("freshness");
  if (spec.contentTraits.includes("permissions") || spec.constraints.includes("security")) concerns.push("permissions");
  return buildEvaluationPlan({ businessCritical: spec.businessCritical, concerns }, kb).metrics.map((m) => m.id);
}
```

Import `buildEvaluationPlan` in `rules.ts`.

- [x] **Step 4: Run the new tests**

Run: `npx tsx --test test/rules.test.ts`
Expected: the three new tests PASS. Pre-existing legacy tests in this file will FAIL (old shape) — that is expected and fixed in Task 9.

- [x] **Step 5: Commit**

```bash
git add src/core/rules.ts test/rules.test.ts
CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: fit-first staged architecture recommendation with pros/cons and cost"
```

---

### Task 7: Surface cost + pros/cons in comparison output

**Files:**
- Modify: `src/core/advisory.ts` (`compareVectorDatabases`)
- Modify: `src/tools/register.ts` (`compare_rag_patterns` handler)
- Test: `test/advisory.test.ts`, `test/tools.test.ts` (extend)

**Interfaces:**
- Produces: `compareVectorDatabases` includes `costProfile`; `compare_rag_patterns` output includes `costProfile`, `strengths`, `weaknesses`.

- [x] **Step 1: Write the failing test**

Append to `test/advisory.test.ts`:

```ts
import { compareVectorDatabases } from "../src/core/advisory.js";

test("vector database comparison includes cost profile", () => {
  const kb = loadKnowledgeBase();
  const out = compareVectorDatabases(kb, ["faiss"]);
  assert.ok(out.databases[0].costProfile);
  assert.equal(out.databases[0].costProfile.infra, "low");
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/advisory.test.ts`
Expected: FAIL — `costProfile` not in the projected object.

- [x] **Step 3: Add `costProfile` to `compareVectorDatabases`' projection**, and in `register.ts` add `costProfile: pattern.costProfile`, `strengths: pattern.strengths` to the `compare_rag_patterns` mapped object (alongside the existing `weaknesses`).

- [x] **Step 4: Run tests**

Run: `npm test`
Expected: the two new comparison tests PASS.

- [x] **Step 5: Commit**

```bash
git add src/core/advisory.ts src/tools/register.ts test/advisory.test.ts test/tools.test.ts
CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: surface costProfile and pros/cons in comparison outputs"
```

---

### Task 8: Extend and document the tool input surface

**Files:**
- Modify: `src/tools/register.ts` (`recommend_rag_architecture` input schema + all tool descriptions)
- Test: `test/tools.test.ts` (extend)

**Interfaces:**
- Produces: `recommend_rag_architecture` accepts the six new optional inputs; every tool description documents the controlled `contentTraits`/`constraints` vocabulary.

- [x] **Step 1: Write the failing test**

Append to `test/tools.test.ts` (adapt to how this file already invokes tools — call the underlying `recommendArchitecture` if the file tests core, or the registered tool if it tests registration):

```ts
test("recommend_rag_architecture honors new spec inputs end to end", () => {
  const kb = loadKnowledgeBase();
  const result = recommendArchitecture(
    { documentCount: 5000, latencyBudgetMs: 300, costSensitivity: "high", multilingual: true, modalities: ["text"] },
    kb
  );
  assert.ok(result.primary);
  // low-latency budget should not surface a high-latency primary
  assert.notEqual(result.primary.latency, "high");
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx tsx --test test/tools.test.ts`
Expected: FAIL if the input isn't wired, else adjust until it exercises the new inputs.

- [x] **Step 3: Extend the tool schema and descriptions**

In `register.ts`, extend the `recommend_rag_architecture` input object with:

```ts
latencyBudgetMs: z.number().int().positive().optional(),
costSensitivity: z.enum(["low", "medium", "high"]).optional(),
queryVolume: z.number().int().nonnegative().optional(),
multilingual: z.boolean().optional(),
modalities: z.array(z.string()).optional(),
updateFrequency: z.enum(["static", "periodic", "realtime"]).optional()
```

Update the tool description string to enumerate the vocabularies, e.g.:

```
"Recommend an explainable RAG architecture for a workload. contentTraits vocabulary: permissions, freshness, temporal, exact_terms, relationships, repeated_questions, logs, multilingual, tables, long_context. constraints vocabulary: low_latency, low_cost, security, offline. Output is advisory decision-support (primary + alternatives + excluded-with-reasons), not a verdict."
```

Add the same vocabulary note to `recommend_chunking`, `ingestion_pipeline_guide`, `recommend_embedding_model_type`, and `recommend_vector_database` descriptions where those inputs apply.

- [x] **Step 4: Run tests**

Run: `npm test`
Expected: new tests PASS.

- [x] **Step 5: Commit**

```bash
git add src/tools/register.ts test/tools.test.ts
CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: richer documented spec inputs for recommend_rag_architecture"
```

---

### Task 9: Re-derive legacy tests, bump version, update docs (Phase 1 close)

**Files:**
- Modify: `test/rules.test.ts`, `test/advisory.test.ts`, `test/knowledge.test.ts:26`
- Modify: `data/knowledge.json` (version + lastReviewed)
- Modify: `README.md`, `AGENTS.md`

**Interfaces:**
- Consumes: the new `ArchitectureRecommendationResult` shape.

- [x] **Step 1: Re-derive the legacy ranking assertions**

Run `npm run build` then a scratch call to capture actual output:

```bash
node --input-type=module -e '
import { loadKnowledgeBase } from "./dist/src/core/knowledge.js";
import { recommendArchitecture } from "./dist/src/core/rules.js";
const kb = loadKnowledgeBase();
const r = recommendArchitecture({ documentCount: 500, fileTypes: ["pdf"], businessCritical: true }, kb);
console.log("primary:", r.primary?.id, "alts:", r.alternatives.map(a=>a.id));
'
```

Rewrite every assertion in `test/rules.test.ts` that referenced the old `result.recommendations[0].pattern.id` / `result.excluded` shape to the new shape: `result.primary.id`, `result.alternatives.map(a => a.id)`, `result.excluded.map(c => c.id)`. Assert against the *observed* fit-correct output, not the pre-refactor ordering. Keep the intent of each original test (e.g., "small low-latency prefers naive/hybrid", "permissioned corpus surfaces permissioned-rag", "local-only excludes cloud-only patterns").

- [x] **Step 2: Update the pinned version assertion**

In `data/knowledge.json` set `"version": "2026.07.09-engine-1"` and `"lastReviewed": "2026-07-09"`. In `test/knowledge.test.ts:26` change the expected version to `"2026.07.09-engine-1"`.

- [x] **Step 3: Run the full suite**

Run: `npm run validate:data && npm test`
Expected: PASS (all files).

- [x] **Step 4: Update docs**

In `README.md`: update the `recommend_rag_architecture` bullet to describe fit-first advisory output + new inputs; update the "Example MCP Request" expected-output paragraph to match the re-derived primary/alternatives; note `costProfile` in the compare bullets. In `AGENTS.md` "Adding Knowledge Entries": document that costed sections require `costProfile`, metrics require `concernTags`, retrieval requires `traitTags`.

- [x] **Step 5: Commit**

```bash
git add test data/knowledge.json README.md AGENTS.md
CODEX_DOC_KEEPER_SKIP=1 git commit -m "test/docs: re-derive rankings to fit-first behavior; bump knowledge version"
```

**PHASE 1 REVIEW CHECKPOINT — stop for review before Phase 2.**

---

# PHASE 2 — Corpus expansion

Each section is one task: author the candidate entries against the schema (with `costProfile`/tags where the schema requires them), keep referential integrity, then `validate:data` + presence test + commit. Reference order matters: **Tasks 10–11 (chunking, retrieval) before Task 14 (patterns) before Task 20 (rules).**

**Sourcing per the spec:** research-back **retrievalMethods, embeddingOptions, vectorDatabases** with live sources (WebSearch / context7) and real citation URLs; curate the rest from established knowledge (canonical titles, URLs where confidently known, `confidence:"low"` when uncertain). Set `lastReviewed:"2026-07-09"` on every new entry.

### Task 10: Expand chunkingStrategies (7 → ~16)

**Files:** Modify `data/knowledge/chunking-strategies.json`; Test `test/knowledge.test.ts`.

**Candidate IDs:** `fixed-size`, `semantic-chunking`, `late-chunking`, `propositional`, `layout-aware`, `sliding-window`, `hierarchical-chunking`, `contextual-headers`, `page-based`.

- [x] **Step 1:** Append a presence test to `test/knowledge.test.ts`:

```ts
test("chunking strategies cover the expanded set", () => {
  const kb = loadKnowledgeBase();
  for (const id of ["semantic-chunking", "late-chunking", "contextual-headers", "layout-aware"]) {
    assert.ok(kb.chunkingStrategies.some((c) => c.id === id), `missing ${id}`);
  }
});
```

- [x] **Step 2:** Run `npx tsx --test test/knowledge.test.ts` → FAIL.
- [x] **Step 3:** Author each entry using the `ChunkingStrategy` shape (see the `recursive` example in the spec/source), including a `costProfile`. Worked example:

```json
{
  "id": "semantic-chunking",
  "name": "Semantic Chunking",
  "summary": "Splits text at points where sentence-embedding similarity drops, so each chunk holds one coherent idea.",
  "idealContent": ["prose", "articles", "reports", "mixed-topic documents"],
  "chunkSizeTokens": { "min": 200, "max": 800 },
  "overlapTokens": { "min": 0, "max": 80 },
  "metadataRequired": ["source_id", "section", "chunk_index"],
  "advantages": ["topic-coherent chunks", "reduces mid-idea splits"],
  "disadvantages": ["needs an embedding pass at ingest", "boundary quality varies by domain"],
  "failureModes": ["over-segments dense technical text", "misses boundaries in uniform prose"],
  "costProfile": { "indexing": "medium", "query": "low", "infra": "low", "notes": "Extra embedding pass during ingest; no query-time cost." },
  "citations": [{ "title": "Greg Kamradt — Levels of Text Splitting", "url": "https://github.com/FullStackRetrieval-com/RetrievalTutorials" }],
  "confidence": "medium",
  "lastReviewed": "2026-07-09"
}
```

- [x] **Step 4:** Run `npm run validate:data && npx tsx --test test/knowledge.test.ts` → PASS.
- [x] **Step 5:** Commit `git add data/knowledge/chunking-strategies.json test/knowledge.test.ts && CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: expand chunking strategies"`.

### Task 11: Expand retrievalMethods (17 → ~26) — research-backed

**Files:** Modify `data/knowledge/retrieval-methods.json`; Test `test/knowledge.test.ts`, `test/search.test.ts`.

**Candidate IDs:** `contextual-compression`, `auto-merging`, `self-query`, `step-back`, `query-expansion`, `ensemble-retrieval`, `small-to-big`, `listwise-llm-rerank`, `active-retrieval`.

- [x] **Step 1:** Presence test for `["self-query", "auto-merging", "contextual-compression", "step-back"]`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Research each method (WebSearch / context7) and author using the `RetrievalMethod` shape, including `costProfile` **and** `traitTags`. Worked example:

```json
{
  "id": "self-query",
  "name": "Self-Query Retrieval",
  "summary": "An LLM parses the natural-language query into a semantic string plus structured metadata filters before retrieval.",
  "bestFor": ["mixed semantic + attribute queries", "date/author/type filters", "catalog and document search"],
  "poorFitFor": ["corpora without structured metadata", "ultra-low-latency paths"],
  "requiredComponents": ["LLM query parser", "metadata schema", "filterable vector store"],
  "latencyImpact": "medium",
  "scaleNotes": "Adds one LLM parse per query; filter pushes down to the store so recall stays high at scale.",
  "tuningKnobs": ["filter schema", "few-shot examples", "fallback when parse fails"],
  "failureModes": ["hallucinated filter values", "over-restrictive filters drop recall"],
  "traitTags": ["permissions", "freshness", "exact_terms"],
  "costProfile": { "indexing": "low", "query": "medium", "infra": "low", "notes": "One LLM parse call per query." },
  "citations": [{ "title": "LangChain Self-Querying Retriever", "url": "https://python.langchain.com/docs/how_to/self_query/" }],
  "confidence": "medium",
  "lastReviewed": "2026-07-09"
}
```

- [x] **Step 4:** Run `npm run validate:data && npm test` → PASS (search auto-indexes new entries).
- [x] **Step 5:** Commit.

### Task 12: Expand embeddingOptions (6 → ~13) — research-backed

**Files:** Modify `data/knowledge/embedding-options.json`; Test `test/knowledge.test.ts`.

**Candidate IDs:** `instruction-tuned`, `matryoshka`, `dedicated-multilingual`, `domain-specialized`, `binary-quantized`, `hosted-large-api`, `image-only`.

- [x] **Step 1:** Presence test for `["matryoshka", "dedicated-multilingual", "hosted-large-api"]`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Research and author using the `EmbeddingOption` shape (modality enum `text|code|image|multimodal`, `localSupport`/`multilingualSupport` = `yes|partial|no|unknown`), including `costProfile`. Set `modality`, `multilingualSupport`, and `costProfile` accurately per model family.
- [x] **Step 4:** Run `npm run validate:data && npm test` → PASS.
- [x] **Step 5:** Commit.

### Task 13: Expand vectorDatabases (8 → ~18) — research-backed

**Files:** Modify `data/knowledge/vector-databases.json`; Test `test/knowledge.test.ts`.

**Candidate IDs:** `pinecone`, `redis`, `mongodb-atlas`, `azure-ai-search`, `vespa`, `turbopuffer`, `sqlite-vec`, `typesense`, `singlestore`, `clickhouse`.

- [x] **Step 1:** Presence test for `["pinecone", "redis", "vespa", "sqlite-vec"]`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Research each store and author using the `VectorDatabase` shape (`deployment` enum `local|embedded|server|managed|distributed`, capability fields `yes|partial|no|unknown`), including `costProfile`. Set `deployment`, `metadataFiltering`, `hybridSearch`, `quantization`, `hnsw`, `gpuSupport` accurately — these drive `recommend_vector_database`.
- [x] **Step 4:** Run `npm run validate:data && npm test` → PASS.
- [x] **Step 5:** Commit.

### Task 14: Expand ragPatterns (15 → ~23)

**Files:** Modify `data/knowledge/rag-patterns/basic.json` and `.../advanced.json`; Test `test/knowledge.test.ts`, `test/search.test.ts`.

**Candidate IDs:** `multimodal-rag`, `long-context-rag`, `contextual-retrieval-rag`, `conversational-rag`, `sql-structured-rag`, `multi-hop-rag`, `speculative-rag`, `rag-fusion`.

**Referential-integrity gate:** every `recommendedChunking` value must be an existing chunking ID (from Task 10's set + originals) and every `retrievalFit` value an existing retrieval ID (Task 11 + originals). Verify before committing.

- [x] **Step 1:** Presence test for `["multimodal-rag", "long-context-rag", "conversational-rag", "sql-structured-rag"]`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Author each using the full `RagPattern` shape (see the `naive-rag` example), including `costProfile`, and only referencing chunking/retrieval IDs that now exist. Worked example:

```json
{
  "id": "long-context-rag",
  "name": "Long-Context RAG",
  "summary": "Retrieves fewer, larger passages and lets a long-context model read them directly instead of aggressive chunking.",
  "decisionGuidance": "Use when a long-context model is available and answers need broad within-document context; watch cost and lost-in-the-middle effects.",
  "complexity": "medium",
  "latency": "medium",
  "localSupport": "partial",
  "businessSupport": "yes",
  "scaleRange": { "minDocuments": 1, "maxDocuments": 200000, "minChunks": 1, "maxChunks": 2000000 },
  "requiredComponents": ["long-context model", "coarse retriever", "passage packing"],
  "goodFor": ["within-document synthesis", "long reports", "fewer-but-larger passages"],
  "badFor": ["strict low cost", "very large corpora needing precision"],
  "strengths": ["less chunk tuning", "keeps surrounding context"],
  "weaknesses": ["higher token cost", "lost-in-the-middle risk"],
  "failureModes": ["key fact buried mid-context is ignored", "token cost spikes"],
  "recommendedChunking": ["document-aware", "hierarchical-chunking"],
  "retrievalFit": ["dense-vector", "auto-merging"],
  "modalityNotes": ["Pair with multimodal models when documents mix text and figures."],
  "costProfile": { "indexing": "low", "query": "high", "infra": "medium", "notes": "Large prompts raise per-query token cost." },
  "citations": [{ "title": "Lost in the Middle: How Language Models Use Long Contexts", "url": "https://arxiv.org/abs/2307.03172" }],
  "confidence": "medium",
  "lastReviewed": "2026-07-09"
}
```

- [x] **Step 4:** Run `npm run validate:data && npm test` → PASS (referential integrity is checked here).
- [x] **Step 5:** Commit both pattern files + tests.

### Task 15: Expand documentProcessors (12 → ~20)

**Files:** Modify `data/knowledge/processors/documents.json` and `.../structured.json`; Test `test/knowledge.test.ts`.

**Candidate formats:** `csv`, `audio_transcript`, `video`, `image_document`, `academic_paper`, `legal_contract`, `financial_report`, `jupyter_notebook`, `xml`. (Processors key on `format`, no `costProfile`.)

- [x] **Step 1:** Presence test (`item.format`) for `["csv", "audio_transcript", "academic_paper", "legal_contract"]`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Author using the `DocumentProcessor` shape (see the `pdf` example) — all string-array fields required.
- [x] **Step 4:** Run `npm run validate:data && npm test` → PASS.
- [x] **Step 5:** Commit.

### Task 16: Expand problemGuides (11 → ~20)

**Files:** Modify `data/knowledge/problem-guides.json`; Test `test/knowledge.test.ts`.

**Candidate IDs:** `lost-in-the-middle`, `chunk-boundary-loss`, `multilingual-miss`, `embedding-version-drift`, `conflicting-sources`, `prompt-injection-via-docs`, `numeric-aggregation-fail`, `multi-hop-fail`, `over-retrieval-noise`.

- [ ] **Step 1:** Presence test for `["lost-in-the-middle", "conflicting-sources", "prompt-injection-via-docs", "multi-hop-fail"]`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Author using the `ProblemGuide` shape (`symptom`, `likelyCauses`, `diagnostics`, `fixes`, `tradeoffs`, `metrics`). Reference real metric IDs in `metrics` where possible.
- [ ] **Step 4:** Run `npm run validate:data && npm test` → PASS.
- [ ] **Step 5:** Commit.

### Task 17: Expand evaluationMetrics (12 → ~20)

**Files:** Modify `data/knowledge/evaluation-metrics.json`; Test `test/knowledge.test.ts`.

**Candidate IDs:** `precision-at-k`, `context-recall`, `hit-rate`, `map`, `answer-correctness`, `groundedness`, `noise-robustness`, `negative-rejection`, `context-relevance`, `throughput-qps`.

- [ ] **Step 1:** Presence test for `["precision-at-k", "context-recall", "groundedness", "throughput-qps"]`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Author using the `EvaluationMetric` shape, **including `concernTags`** so the eval planner surfaces them (e.g. `context-recall`→`["retrieval-quality"]`, `throughput-qps`→`["throughput","latency"]`, `groundedness`→`["answer-quality"]`).
- [ ] **Step 4:** Run `npm run validate:data && npm test` → PASS.
- [ ] **Step 5:** Commit.

### Task 18: Expand scaleBands (5 → ~7)

**Files:** Modify `data/knowledge/scale-bands.json`; Test `test/knowledge.test.ts`.

**Candidate IDs:** `single-document`, `web-scale`. (No `costProfile`; `recommendedArchitecture` should reference real pattern IDs.)

- [ ] **Step 1:** Presence test for `["single-document", "web-scale"]`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Author using the `ScaleBand` shape. Ensure `documentRange` bounds don't overlap-conflict with existing bands, and `recommendedArchitecture` uses existing pattern IDs (incl. Task 14 additions where apt, e.g. `web-scale` → `federated-rag`).
- [ ] **Step 4:** Run `npm run validate:data && npm test` → PASS.
- [ ] **Step 5:** Commit.

### Task 19: Expand modalityGuides (5 → ~9)

**Files:** Modify `data/knowledge/modality-guides.json`; Test `test/knowledge.test.ts`, `test/search.test.ts`.

**Candidate IDs:** `code`, `math-formulas`, `charts-diagrams`, `time-series` (and optionally split `audio-video` into `audio` + `video`).

- [ ] **Step 1:** Presence test for `["code", "math-formulas", "charts-diagrams"]`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Author using the `ModalityGuide` shape (`extractionSteps`, `metadataToPreserve`, `indexingOptions`, `retrievalGuidance`, `commonFailures`).
- [ ] **Step 4:** Run `npm run validate:data && npm test` → PASS.
- [ ] **Step 5:** Commit.

### Task 20: Expand decisionRules (19 → ~30) — highest ranking-test risk

**Files:** Modify `data/knowledge/decision-rules.json`; Test `test/rules.test.ts`.

**New rules route the new traits to the new patterns:** e.g. `multimodal-content` → recommend `multimodal-rag`; `conversational` → `conversational-rag`; `sql-structured` → `sql-structured-rag`; `long-context` → `long-context-rag`; `multi-hop` → `multi-hop-rag`. Each rule's `recommend`/`avoid` must reference existing pattern IDs (Task 14 ensures they exist).

- [ ] **Step 1:** Add rules-behavior tests, e.g.:

```ts
test("multimodal content surfaces multimodal-rag", () => {
  const kb = loadKnowledgeBase();
  const r = recommendArchitecture({ documentCount: 5000, contentTraits: ["multimodal-content"], fileTypes: ["image"] }, kb);
  const ids = [r.primary, ...r.alternatives].filter(Boolean).map((c) => c.id);
  assert.ok(ids.includes("multimodal-rag"));
});
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Author each rule using the `DecisionRule` shape (see `small-low-latency`). Worked example:

```json
{
  "id": "multimodal-content",
  "when": { "contentTraits": ["multimodal-content"], "includesFileTypes": ["image", "slide_deck", "scanned_pdf"] },
  "recommend": ["multimodal-rag", "hybrid-rag"],
  "avoid": [],
  "score": 22,
  "explanation": "Image, slide, and scanned content benefit from multimodal embeddings and caption/OCR indexing.",
  "requiredExtras": ["multimodal embeddings", "OCR/caption pipeline"],
  "warnings": ["Validate that visual similarity maps to answer relevance."]
}
```

- [ ] **Step 4:** Run `npm run validate:data && npm test` (checks references AND that no new rule broke an existing re-derived ranking test). If a legitimate improvement changes an existing expectation, update that test and note it. → PASS.
- [ ] **Step 5:** Commit.

### Task 21: Final gates, version bump, docs (Phase 2 close)

**Files:** Modify `data/knowledge.json`, `README.md`.

- [ ] **Step 1:** Bump `data/knowledge.json` `"version": "2026.07.09-corpus-2"`, `"lastReviewed": "2026-07-09"`; update the pin in `test/knowledge.test.ts:26` to match.
- [ ] **Step 2:** Run `npm run validate:data && npm test && npm run report:stale`. Expected: all PASS; stale report lists nothing newer-than-threshold from these edits.
- [ ] **Step 3:** Update `README.md` "Current sections" bullets to reflect the expanded coverage (new patterns, DBs, retrievers, metrics, processors, chunking).
- [ ] **Step 4:** Sanity-drive the engine to confirm new corpus entries are reachable:

```bash
npm run build && node --input-type=module -e '
import { loadKnowledgeBase } from "./dist/src/core/knowledge.js";
import { recommendVectorDatabase } from "./dist/src/core/advisory.js";
const kb = loadKnowledgeBase();
console.log(recommendVectorDatabase({ documentCount: 5000000, deploymentPreference: "managed" }, kb).recommendations.map(r=>r.id));
'
```

Expected: at least one newly-added DB (e.g. `pinecone`) appears — proving de-hardcoding works end to end.

- [ ] **Step 5:** Commit `git add -A && CODEX_DOC_KEEPER_SKIP=1 git commit -m "feat: comprehensive corpus expansion; bump knowledge version"`.

---

## Self-review notes (author)

- **Spec coverage:** Track A §5 → Tasks 10–20; sourcing split honored (Tasks 11–13 research-backed). Track B B1 → Tasks 4–5; B2 → Tasks 1–2; B3 → Tasks 6, 8; B4 → Task 7; fit-first B5 → Task 6. Ordering §7 → Phase order + Task 14 integrity gate. Testing §8 → Task 9 re-derivation + new tests throughout. Versioning/docs §9 → Tasks 9, 21.
- **Type consistency:** `ArchitectureRecommendationResult`/`ArchitectureCandidate` defined in Task 6 and consumed by Tasks 8–9, 20; `costProfile` shape defined Task 1, used everywhere; `concernTags`/`traitTags` defined Task 1, backfilled Task 3, consumed Task 4.
- **Known follow-through:** `test/tools.test.ts` and any legacy `test/rules.test.ts` assertions on the old `recommendations` shape are updated in Task 9; import `recommendArchitecture`/`loadKnowledgeBase` where a test file doesn't already.
