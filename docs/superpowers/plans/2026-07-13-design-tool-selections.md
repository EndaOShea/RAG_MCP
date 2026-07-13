# Complete-System Selections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `design_rag_implementation` returns a complete system — concrete chunking configuration, embedding-family ranking, vector-store shortlist, and evaluation plan — in a new `result.selections` section, with every workload-derived selector input recorded as an explicit assumption.

**Architecture:** A new pure module `src/core/selections.ts` derives the four selectors' inputs from the typed workload plus the composed component and retrieval-plan IDs (recording each derivation), invokes the existing core selector functions, and returns their results verbatim. The design tool attaches this as `result.selections`; its text summary gains an at-a-glance selections section. A one-line fix in `src/core/embeddings.ts` makes `table` count as text for modality coverage so the inlined embedding ranking is correct for text+table corpora.

**Tech Stack:** Node 22 (`node:test`), TypeScript ESM, zod 3 (types only — the new module does no schema validation; `result` is not schema-validated at the envelope level).

## Global Constraints

- ESM project (`"type": "module"`); relative imports use `.js` extensions.
- Tests: `npm test` compiles with tsc then runs `node --test dist/test/*.test.js`.
- The design tool's envelope `schemaVersion` stays `"0.2"`; application version stays `0.4.0`; the `selections` key is additive inside `result`.
- Derivation never throws: absent workload fields produce omitted selector inputs, not errors. Selector exceptions degrade to omitting that selection, named in `result.selections.omissions` — never to failing the design call.
- Every derived (not passed-through) selector input is recorded as `{ selector, field, value, derivedFrom, rationale }` in `result.selections.derivedInputs`.
- The four focused selector MCP tools remain registered and unchanged.
- The original selections work does not feed selector output back into `src/core/planner/` or `src/core/blueprint/`. The later smoke-test correction to retrieval-path construction is a scoped exception: it makes an already-composed BM25 + dense + RRF plan explicit and contiguous without consuming selector output.
- Commit with the repo-configured git identity; end messages with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.

## Post-implementation smoke-test correction (2026-07-13)

- Pass `architecture.retrievalPlan.map(({ id }) => id)` into selections in addition to `selectedComponentIds`.
- Derive `vectorStore.hybridSearch: "required"` from either a `hybrid-rag` component or the concrete combination of `bm25`, `dense-vector`, and `reciprocal-rank-fusion` retrieval IDs. A multimodal foundation can therefore still require a hybrid-capable store.
- Generate the matching request-time blueprint with lexical and dense retrieval branches plus explicit fusion, then renumber the final stage list to contiguous positive integers.
- Preserve the defaulted retrieval-ID argument for direct core callers and cover both the selector derivation and request-path ordering with regression tests.

---

### Task 1: Embedding modality fix (`table` embeds as text)

**Files:**
- Modify: `src/core/embeddings.ts` (the `normalize` helper ~line 149 and the coverage check ~line 42)
- Test: `test/embeddings-modality.test.ts` (new)

**Interfaces:**
- Consumes: existing `recommendEmbeddingConfiguration(input, kb)` and `loadKnowledgeBase()`.
- Produces: behavior change only — declaring `modalities: ["text","table"]` no longer excludes text-only embedding families; a reason string "Table content is embedded as serialized text." appears on eligible recommendations when the mapping applied. Only `image`, `audio`, `video`, `multimodal` still demand non-text families.

- [ ] **Step 1: Write the failing test**

Create `test/embeddings-modality.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { recommendEmbeddingConfiguration } from "../src/core/embeddings.js";
import { loadKnowledgeBase } from "../src/core/knowledge.js";

test("table modality is satisfied by text embedding families", () => {
  const result = recommendEmbeddingConfiguration(
    { modalities: ["text", "table"], languages: ["en", "de"], multilingualRequired: true },
    loadKnowledgeBase()
  );
  const eligibleIds = result.recommendations.filter(({ eligible }) => eligible).map(({ id }) => id);
  assert.ok(eligibleIds.includes("dedicated-multilingual"), `expected dedicated-multilingual among eligible: ${eligibleIds.join(", ")}`);
  assert.ok(
    result.recommendations.some(({ reasons }) => reasons.includes("Table content is embedded as serialized text.")),
    "expected the table-serialization reason on recommendations"
  );
  const excluded = result.excluded ?? [];
  assert.ok(
    !excluded.some(({ exclusionReasons }) => exclusionReasons.some((reason) => reason.includes("table"))),
    "no family may be excluded because of the table modality"
  );
});

test("image modality still requires multimodal families", () => {
  const result = recommendEmbeddingConfiguration({ modalities: ["text", "image"] }, loadKnowledgeBase());
  const eligible = result.recommendations.filter(({ eligible }) => eligible);
  assert.ok(eligible.length > 0);
  assert.ok(eligible.every(({ id }) => id === "multimodal-embedding" || id === "image-only"));
});
```

Note: if the exported result shape names differ (e.g. no separate `excluded` array on the core result — the core may return everything in `recommendations`), adjust the test to the actual shape in `src/core/embeddings.ts` — read the function's return statement first. The assertions' substance (dedicated-multilingual eligible; reason string present; nothing excluded because of `table`) must not be weakened.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && node --test dist/test/embeddings-modality.test.js`
Expected: FAIL — dedicated-multilingual is excluded with "Does not cover every required modality: text, table."

- [ ] **Step 3: Implement the mapping**

In `src/core/embeddings.ts`, inside `recommendEmbeddingConfiguration`, replace the modalities normalization line:

```ts
  const rawModalities = normalize(input.modalities);
  const tableAsText = rawModalities.includes("table");
  const modalities = [...new Set(rawModalities.map((modality) => (modality === "table" ? "text" : modality)))];
```

(keep the existing `normalize` helper unchanged), and where eligible candidates' `reasons` are assembled (the `candidateReasons(...)` call site or immediately after it), append the serialization note:

```ts
    const reasons = candidateReasons(option, input, modalities, languageRequired);
    if (tableAsText) reasons.push("Table content is embedded as serialized text.");
```

Adjust to the actual local variable names — the mechanical requirement is: coverage check and scoring use the mapped `modalities`; the reason string is appended to every candidate that remains eligible when `tableAsText` is true.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/embeddings-modality.test.js`
Expected: 2 passing tests.

- [ ] **Step 5: Run the full suite**

Run: `npm test 2>&1 | tail -6`
Expected: all pass (existing embedding tests declare modalities like `["code"]` or `["text"]`, unaffected by the mapping).

- [ ] **Step 6: Commit**

```bash
git add src/core/embeddings.ts test/embeddings-modality.test.ts
git commit -m "Treat table modality as text for embedding coverage

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: Selections module (derive inputs, invoke selectors)

**Files:**
- Create: `src/core/selections.ts`
- Test: `test/selections.test.ts` (new)

**Interfaces:**
- Consumes: `recommendChunkingConfiguration(input, kb)` from `./chunking.js` (input type `ChunkingRecommendationInput`); `recommendEmbeddingConfiguration(input, kb)` from `./embeddings.js` (input type `EmbeddingConfigurationInput`); `recommendVectorStore(input, kb)` from `./vector-databases.js` (input type `VectorStoreRecommendationInput`); `buildRagEvaluationPlan(workload, kb)` from `./evaluation.js`; types `WorkloadField`, `WorkloadSpecificationInput` from `../../schemas/workload.js`; `KnowledgeBase` from `../../schemas/knowledge.js`.
- Produces (used by Task 3):
  - `export type DerivedInput = { selector: "chunking" | "embedding" | "vectorStore"; field: string; value: unknown; derivedFrom: string; rationale: string }`
  - `export function buildSystemSelections(workload: WorkloadSpecificationInput, selectedComponentIds: readonly string[], kb: KnowledgeBase, retrievalPlanIds?: readonly string[]): SystemSelections`
  - `export type SystemSelections = { chunking?: ReturnType<typeof recommendChunkingConfiguration>; embedding?: ReturnType<typeof recommendEmbeddingConfiguration>; vectorStore?: ReturnType<typeof recommendVectorStore>; evaluation?: ReturnType<typeof buildRagEvaluationPlan>; derivedInputs: DerivedInput[]; omissions: string[] }`
  - Also exported for unit testing: `deriveSelectorInputs(workload, selectedComponentIds, retrievalPlanIds?): { chunking: ChunkingRecommendationInput; embedding: EmbeddingConfigurationInput; vectorStore: VectorStoreRecommendationInput; derivedInputs: DerivedInput[] }`

- [ ] **Step 1: Write the failing tests**

Create `test/selections.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { buildSystemSelections, deriveSelectorInputs } from "../src/core/selections.js";

const fintechWorkload = {
  corpus: {
    documentCount: { strength: "required" as const, value: 120_000 },
    averagePagesPerDocument: { strength: "context" as const, value: 12 },
    formats: { strength: "required" as const, value: ["pdf", "html"] },
    modalities: { strength: "context" as const, value: ["text", "table"] },
    languages: { strength: "required" as const, value: ["en", "de"] },
    queryTypes: { strength: "context" as const, value: ["fact-lookup", "cross-document-synthesis"] }
  },
  ingestion: {
    updatesPerHour: { strength: "context" as const, value: 200 }
  },
  security: {
    aclStrategy: { strength: "required" as const, value: "document-filter" as const },
    piiClassification: { strength: "required" as const, value: "confirmed" as const }
  },
  traffic: {
    averageQps: { strength: "context" as const, value: 20 },
    peakQps: { strength: "context" as const, value: 60 }
  },
  operational: {
    costSensitivity: { strength: "context" as const, value: "high" as const },
    businessCritical: { strength: "context" as const, value: true }
  }
};

test("deriveSelectorInputs derives structure, granularity, counts, and capability requirements", () => {
  const derived = deriveSelectorInputs(fintechWorkload, ["hybrid-rag", "permissioned-rag"]);

  assert.equal(derived.chunking.documentStructure, "headings");
  assert.equal(derived.chunking.answerGranularity, "section");
  assert.deepEqual(derived.chunking.formats, ["pdf", "html"]);
  assert.equal(derived.chunking.averageDocumentTokens, 6000);

  assert.deepEqual(derived.embedding.languages, ["en", "de"]);
  assert.equal(derived.embedding.multilingualRequired, true);
  assert.equal(derived.embedding.privacy, "no-external-processing");
  assert.equal(derived.embedding.ingestionDocumentsPerHour, 200);
  assert.equal(derived.embedding.costSensitivity, "high");

  assert.equal(derived.vectorStore.vectorCount, 120_000 * 12 * 2);
  assert.equal(derived.vectorStore.dimensions, 1024);
  assert.equal(derived.vectorStore.metadataFiltering, "required");
  assert.equal(derived.vectorStore.hybridSearch, "required");
  assert.equal(derived.vectorStore.backupRequired, true);
  assert.equal(derived.vectorStore.averageQps, 20);

  for (const entry of derived.derivedInputs) {
    assert.ok(entry.selector && entry.field && entry.derivedFrom && entry.rationale, `incomplete derivation record: ${JSON.stringify(entry)}`);
  }
  const derivedFields = derived.derivedInputs.map(({ selector, field }) => `${selector}.${field}`);
  for (const expected of [
    "chunking.documentStructure", "chunking.answerGranularity", "chunking.averageDocumentTokens",
    "embedding.multilingualRequired", "embedding.privacy",
    "vectorStore.vectorCount", "vectorStore.dimensions", "vectorStore.metadataFiltering",
    "vectorStore.hybridSearch", "vectorStore.backupRequired"
  ]) {
    assert.ok(derivedFields.includes(expected), `missing derivation record for ${expected}`);
  }
  assert.ok(!derivedFields.includes("chunking.formats"), "pass-through values must not be recorded as derived");
});

test("deriveSelectorInputs omits what it cannot derive and stays quiet about it", () => {
  const minimal = {
    corpus: { documentCount: { strength: "context" as const, value: 5000 } },
    security: { aclStrategy: { strength: "required" as const, value: "none" as const } }
  };
  const derived = deriveSelectorInputs(minimal, []);
  assert.equal(derived.chunking.averageDocumentTokens, undefined);
  assert.equal(derived.embedding.privacy, undefined);
  assert.equal(derived.vectorStore.vectorCount, 5000 * 20);
  assert.equal(derived.vectorStore.hybridSearch, "preferred");
  assert.equal(derived.vectorStore.metadataFiltering, "preferred");
  assert.equal(derived.vectorStore.deploymentRequired, undefined);
});

test("buildSystemSelections returns all four selections with reasoning for a complete workload", () => {
  const selections = buildSystemSelections(fintechWorkload, ["hybrid-rag", "permissioned-rag"], loadKnowledgeBase());
  assert.ok(selections.chunking, "missing chunking selection");
  assert.ok(selections.chunking.primary.childSizeTokens > 0);
  assert.ok(selections.chunking.primary.overlapTokens > 0);
  assert.ok(selections.embedding, "missing embedding selection");
  assert.ok(selections.embedding.recommendations.some(({ eligible }) => eligible));
  assert.ok(selections.vectorStore, "missing vector store selection");
  assert.ok(selections.vectorStore.recommendations.length > 0);
  assert.ok(selections.evaluation, "missing evaluation selection");
  assert.deepEqual(selections.omissions, []);
  assert.ok(selections.derivedInputs.length > 0);
});

test("a selector failure degrades to an omission, never an exception", () => {
  const kb = loadKnowledgeBase();
  const broken = structuredClone(kb);
  (broken as { vectorDatabases: unknown }).vectorDatabases = null; // forces recommendVectorStore to throw
  const selections = buildSystemSelections(fintechWorkload, ["hybrid-rag"], broken);
  assert.equal(selections.vectorStore, undefined);
  assert.ok(selections.omissions.some((entry) => entry.includes("vectorStore")));
  assert.ok(selections.chunking, "unaffected selectors still run");
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build 2>&1 | head -10`
Expected: tsc error — `Cannot find module '../src/core/selections.js'`.

- [ ] **Step 3: Implement `src/core/selections.ts`**

```ts
import type { KnowledgeBase } from "../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecificationInput } from "../../schemas/workload.js";
import { recommendChunkingConfiguration, type ChunkingRecommendationInput } from "./chunking.js";
import { recommendEmbeddingConfiguration, type EmbeddingConfigurationInput } from "./embeddings.js";
import { recommendVectorStore, type VectorStoreRecommendationInput } from "./vector-databases.js";
import { buildRagEvaluationPlan } from "./evaluation.js";

const TOKENS_PER_PAGE = 500;
const CHUNKS_PER_PAGE = 2;
const CHUNKS_PER_DOCUMENT_FALLBACK = 20;
const DEFAULT_DIMENSIONS = 1024;
const STRUCTURED_FORMATS = new Set(["pdf", "html", "docx", "markdown", "md"]);
const SYNTHESIS_QUERY_TYPES = new Set(["cross-document-synthesis", "summarization", "multi-hop"]);

export type DerivedInput = {
  selector: "chunking" | "embedding" | "vectorStore";
  field: string;
  value: unknown;
  derivedFrom: string;
  rationale: string;
};

export type SystemSelections = {
  chunking?: ReturnType<typeof recommendChunkingConfiguration>;
  embedding?: ReturnType<typeof recommendEmbeddingConfiguration>;
  vectorStore?: ReturnType<typeof recommendVectorStore>;
  evaluation?: ReturnType<typeof buildRagEvaluationPlan>;
  derivedInputs: DerivedInput[];
  omissions: string[];
};

export function deriveSelectorInputs(
  workload: WorkloadSpecificationInput,
  selectedComponentIds: readonly string[],
  retrievalPlanIds: readonly string[] = []
): {
  chunking: ChunkingRecommendationInput;
  embedding: EmbeddingConfigurationInput;
  vectorStore: VectorStoreRecommendationInput;
  derivedInputs: DerivedInput[];
} {
  const derivedInputs: DerivedInput[] = [];
  const record = (selector: DerivedInput["selector"], field: string, value: unknown, derivedFrom: string, rationale: string): void => {
    derivedInputs.push({ selector, field, value, derivedFrom, rationale });
  };

  const formats = known<string[]>(workload.corpus?.formats) ?? [];
  const modalities = known<string[]>(workload.corpus?.modalities);
  const languages = known<string[]>(workload.corpus?.languages);
  const queryTypes = known<string[]>(workload.corpus?.queryTypes) ?? [];
  const documentCount = known<number>(workload.corpus?.documentCount);
  const averagePages = known<number>(workload.corpus?.averagePagesPerDocument);
  const estimatedChunkCount = known<number>(workload.corpus?.estimatedChunkCount);
  const averageDocumentTokens = known<number>(workload.corpus?.averageDocumentTokens);
  const maximumDocumentTokens = known<number>(workload.corpus?.maximumDocumentTokens);
  const maximumPages = known<number>(workload.corpus?.maximumPagesPerDocument);
  const piiClassification = known<string>(workload.security?.piiClassification);
  const aclStrategy = known<string>(workload.security?.aclStrategy);
  const tenancyModel = known<string>(workload.security?.tenancyModel);
  const businessCritical = known<boolean>(workload.operational?.businessCritical);
  const costSensitivity = known<"low" | "medium" | "high">(workload.operational?.costSensitivity);
  const deploymentPreference = known<string[]>(workload.operational?.deploymentPreference);
  const localOnly = known<boolean>(workload.reliability?.localOnly);
  const createsPerHour = known<number>(workload.ingestion?.createsPerHour) ?? 0;
  const updatesPerHour = known<number>(workload.ingestion?.updatesPerHour) ?? 0;

  // Chunking
  const chunking: ChunkingRecommendationInput = {};
  if (formats.length > 0) chunking.formats = formats;
  if (modalities) chunking.modalities = modalities;
  if (formats.some((format) => STRUCTURED_FORMATS.has(format.toLowerCase()))) {
    chunking.documentStructure = "headings";
    record("chunking", "documentStructure", "headings", "corpus.formats", "Structured document formats carry heading or section boundaries.");
  } else if (formats.length > 0) {
    chunking.documentStructure = "weak";
    record("chunking", "documentStructure", "weak", "corpus.formats", "No declared format guarantees stable structural boundaries.");
  }
  chunking.answerGranularity = queryTypes.some((type) => SYNTHESIS_QUERY_TYPES.has(type)) ? "section" : "paragraph";
  record(
    "chunking", "answerGranularity", chunking.answerGranularity, "corpus.queryTypes",
    chunking.answerGranularity === "section"
      ? "Synthesis-style query types benefit from section-level evidence."
      : "Fact and procedural lookups resolve at paragraph granularity."
  );
  if (averageDocumentTokens !== undefined) {
    chunking.averageDocumentTokens = averageDocumentTokens;
  } else if (averagePages !== undefined) {
    chunking.averageDocumentTokens = averagePages * TOKENS_PER_PAGE;
    record("chunking", "averageDocumentTokens", chunking.averageDocumentTokens, "corpus.averagePagesPerDocument", `Estimated at ${TOKENS_PER_PAGE} tokens per page.`);
  }
  if (maximumDocumentTokens !== undefined) {
    chunking.maximumDocumentTokens = maximumDocumentTokens;
  } else if (maximumPages !== undefined) {
    chunking.maximumDocumentTokens = maximumPages * TOKENS_PER_PAGE;
    record("chunking", "maximumDocumentTokens", chunking.maximumDocumentTokens, "corpus.maximumPagesPerDocument", `Estimated at ${TOKENS_PER_PAGE} tokens per page.`);
  }

  // Embedding
  const embedding: EmbeddingConfigurationInput = {};
  if (modalities) embedding.modalities = modalities;
  if (languages) embedding.languages = languages;
  if ((languages?.length ?? 0) > 1) {
    embedding.multilingualRequired = true;
    record("embedding", "multilingualRequired", true, "corpus.languages", "More than one corpus language is declared.");
  }
  if (localOnly !== undefined) embedding.localOnly = localOnly;
  if (piiClassification === "confirmed") {
    embedding.privacy = "no-external-processing";
    record("embedding", "privacy", "no-external-processing", "security.piiClassification", "Confirmed PII should not leave the processing boundary by default.");
  }
  if (createsPerHour + updatesPerHour > 0) {
    embedding.ingestionDocumentsPerHour = createsPerHour + updatesPerHour;
    record("embedding", "ingestionDocumentsPerHour", embedding.ingestionDocumentsPerHour, "ingestion.createsPerHour + ingestion.updatesPerHour", "Combined ingestion rate drives embedding throughput needs.");
  }
  if (costSensitivity) embedding.costSensitivity = costSensitivity;

  // Vector store
  const vectorStore: VectorStoreRecommendationInput = {};
  if (estimatedChunkCount !== undefined) {
    vectorStore.vectorCount = estimatedChunkCount;
  } else if (documentCount !== undefined && averagePages !== undefined) {
    vectorStore.vectorCount = documentCount * averagePages * CHUNKS_PER_PAGE;
    record("vectorStore", "vectorCount", vectorStore.vectorCount, "corpus.documentCount × corpus.averagePagesPerDocument", `Estimated at ${CHUNKS_PER_PAGE} chunks per page.`);
  } else if (documentCount !== undefined) {
    vectorStore.vectorCount = documentCount * CHUNKS_PER_DOCUMENT_FALLBACK;
    record("vectorStore", "vectorCount", vectorStore.vectorCount, "corpus.documentCount", `Estimated at ${CHUNKS_PER_DOCUMENT_FALLBACK} chunks per document (no page statistics supplied).`);
  }
  vectorStore.dimensions = DEFAULT_DIMENSIONS;
  record("vectorStore", "dimensions", DEFAULT_DIMENSIONS, "assumption", "Typical mid-size embedding dimension; refine after embedding selection.");
  vectorStore.metadataFiltering = (aclStrategy && aclStrategy !== "none") || tenancyModel ? "required" : "preferred";
  record("vectorStore", "metadataFiltering", vectorStore.metadataFiltering, "security.aclStrategy / security.tenancyModel", vectorStore.metadataFiltering === "required" ? "Authorization or tenancy demands filterable metadata." : "No authorization requirement; filtering remains preferred for versioning.");
  const retrievalMethods = new Set(retrievalPlanIds);
  const hybridRetrievalSelected = selectedComponentIds.includes("hybrid-rag") ||
    (retrievalMethods.has("bm25") && retrievalMethods.has("dense-vector") && retrievalMethods.has("reciprocal-rank-fusion"));
  vectorStore.hybridSearch = hybridRetrievalSelected ? "required" : "preferred";
  record("vectorStore", "hybridSearch", vectorStore.hybridSearch, "composed architecture", vectorStore.hybridSearch === "required" ? "The composed retrieval plan combines lexical and dense retrieval, so hybrid-search support is required." : "The retrieval plan does not require combined lexical and dense search; capability remains preferred.");
  if (businessCritical) {
    vectorStore.backupRequired = true;
    record("vectorStore", "backupRequired", true, "operational.businessCritical", "Business-critical workloads require restorable backups.");
  }
  if (localOnly) {
    vectorStore.deploymentRequired = ["local", "embedded", "server"];
    record("vectorStore", "deploymentRequired", vectorStore.deploymentRequired, "reliability.localOnly", "Local-only workloads exclude managed deployment targets.");
  } else if (deploymentPreference && deploymentPreference.length > 0) {
    vectorStore.deploymentRequired = deploymentPreference;
  }
  const averageQps = known<number>(workload.traffic?.averageQps);
  const peakQps = known<number>(workload.traffic?.peakQps);
  const peakConcurrency = known<number>(workload.traffic?.peakConcurrency);
  const tenantCount = known<number>(workload.security?.tenantCount);
  const availabilityTargetPercent = known<number>(workload.reliability?.availabilityTargetPercent);
  if (averageQps !== undefined) vectorStore.averageQps = averageQps;
  if (peakQps !== undefined) vectorStore.peakQps = peakQps;
  if (peakConcurrency !== undefined) vectorStore.peakConcurrency = peakConcurrency;
  if (tenantCount !== undefined) vectorStore.tenantCount = tenantCount;
  if (availabilityTargetPercent !== undefined) vectorStore.availabilityTargetPercent = availabilityTargetPercent;
  if (costSensitivity) vectorStore.costSensitivity = costSensitivity;

  return { chunking, embedding, vectorStore, derivedInputs };
}

export function buildSystemSelections(
  workload: WorkloadSpecificationInput,
  selectedComponentIds: readonly string[],
  kb: KnowledgeBase,
  retrievalPlanIds: readonly string[] = []
): SystemSelections {
  const { chunking, embedding, vectorStore, derivedInputs } = deriveSelectorInputs(workload, selectedComponentIds, retrievalPlanIds);
  const omissions: string[] = [];
  const attempt = <T>(name: string, run: () => T): T | undefined => {
    try {
      return run();
    } catch (error) {
      omissions.push(`${name} selection omitted: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  };
  return {
    chunking: attempt("chunking", () => recommendChunkingConfiguration(chunking, kb)),
    embedding: attempt("embedding", () => recommendEmbeddingConfiguration(embedding, kb)),
    vectorStore: attempt("vectorStore", () => recommendVectorStore(vectorStore, kb)),
    evaluation: attempt("evaluation", () => buildRagEvaluationPlan(workload, kb)),
    derivedInputs,
    omissions
  };
}

function known<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}
```

Note: `buildRagEvaluationPlan(workload, kb)` — the third `targets` parameter is optional and intentionally omitted. If tsc reports a signature mismatch on any selector call, read the selector's exported signature and adapt the call, not the selector.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/selections.test.js`
Expected: 4 passing tests. If the degradation test fails because a null `vectorDatabases` does not throw inside `recommendVectorStore`, pick another forced failure that stays inside the selector (e.g. `(broken as { embeddingOptions: unknown }).embeddingOptions = null` asserting on the embedding selection instead) — the contract under test is per-selector degradation, not which selector breaks.

- [ ] **Step 5: Commit**

```bash
git add src/core/selections.ts test/selections.test.ts
git commit -m "Add system selections derivation and orchestration module

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: Wire selections into design_rag_implementation and its summary

**Files:**
- Modify: `src/tools/register-v02.ts` (the `design_rag_implementation` registration, ~line 31)
- Modify: `src/tools/summarize-design.ts` (add a selections section to the rendered text)
- Modify: `src/core/info.ts` (workflow/tool-selection copy)
- Modify: `README.md` (design tool bullet)
- Test: `test/tools.test.ts` (extend the design-tool tests)

**Interfaces:**
- Consumes (from Task 2): `buildSystemSelections(workload, selectedComponentIds, kb, retrievalPlanIds?): SystemSelections` from `../core/selections.js`; `SystemSelections` has optional `chunking.primary.{id,childSizeTokens,parentSizeTokens,overlapTokens}`, `embedding.recommendations[0]?.{id,name,eligible,reasons}`, `vectorStore.recommendations[].{id,name,score}`, `evaluation`, plus `derivedInputs` and `omissions`.
- Produces: `result.selections` on the design tool output; a "## Selected configuration" section in the design summary text.

- [ ] **Step 1: Write the failing tests**

In `test/tools.test.ts`, append:

```ts
test("design tool returns complete system selections with recorded derivations", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const envelope = structuredResult(await tool.handler({ workload: completeWorkload })) as {
    result: {
      selections: {
        chunking?: { primary: { childSizeTokens: number; overlapTokens: number } };
        embedding?: { recommendations: Array<{ eligible: boolean }> };
        vectorStore?: { recommendations: unknown[] };
        evaluation?: unknown;
        derivedInputs: Array<{ selector: string; field: string; derivedFrom: string; rationale: string }>;
        omissions: string[];
      };
    };
  };
  const selections = envelope.result.selections;
  assert.ok(selections, "missing result.selections");
  assert.ok(selections.chunking && selections.chunking.primary.childSizeTokens > 0);
  assert.ok(selections.embedding?.recommendations.some(({ eligible }) => eligible));
  assert.ok(selections.vectorStore && selections.vectorStore.recommendations.length > 0);
  assert.ok(selections.evaluation);
  assert.deepEqual(selections.omissions, []);
  assert.ok(selections.derivedInputs.every(({ rationale }) => rationale.length > 0));
});

test("design tool text names the selected chunking size and vector stores", async () => {
  const tool = captureTools().get("design_rag_implementation");
  assert.ok(tool);
  const response = await tool.handler({ workload: completeWorkload });
  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  assert.match(text, /## Selected configuration/);
  assert.match(text, /\d+ tokens? \(overlap \d+\)/);
  assert.match(text, /Embedding family:/);
  assert.match(text, /Vector store shortlist:/);
  assert.match(text, /derived input\(s\) recorded in structuredContent/i);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build && node --test dist/test/tools.test.js 2>&1 | tail -15`
Expected: both new tests FAIL — `result.selections` undefined; no "## Selected configuration" section.

- [ ] **Step 3: Wire the tool handler**

In `src/tools/register-v02.ts`:

(a) Add the import:

```ts
import { buildSystemSelections } from "../core/selections.js";
```

(b) Replace the `design_rag_implementation` handler body:

```ts
    ({ workload }) => {
      const kb = loadKnowledgeBase();
      const architecture = composeArchitecture(workload, kb);
      return {
        architecture,
        blueprint: designImplementationBlueprint(workload, kb),
        selections: buildSystemSelections(workload, architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id))
      };
    },
```

(keep the summarize callback line unchanged — Task 3 Step 4 updates its implementation).

- [ ] **Step 4: Add the summary section**

In `src/tools/summarize-design.ts`, the result parameter type gains the selections field. Locate the result type accepted by `summarizeImplementationDesign` and extend it with `selections?: SystemSelections` (import `type SystemSelections` from `../core/selections.js`). Then, where the markdown sections are assembled (after the recommended-implementation section — match the file's existing section-array or string-concatenation style), add:

```ts
function renderSelectedConfiguration(selections: SystemSelections | undefined): string[] {
  if (!selections) return [];
  const lines: string[] = ["## Selected configuration", ""];
  if (selections.chunking) {
    const primary = selections.chunking.primary;
    const parent = primary.parentSizeTokens ? ` with ${primary.parentSizeTokens}-token parents` : "";
    lines.push(`- Chunking: ${primary.name} at ${primary.childSizeTokens} tokens (overlap ${primary.overlapTokens})${parent}. ${primary.reasons[0] ?? ""}`);
  }
  const topEmbedding = selections.embedding?.recommendations.find(({ eligible }) => eligible);
  if (topEmbedding) {
    lines.push(`- Embedding family: ${topEmbedding.name}. ${topEmbedding.reasons[0] ?? ""}`);
  }
  if (selections.vectorStore && selections.vectorStore.recommendations.length > 0) {
    const names = selections.vectorStore.recommendations.slice(0, 3).map(({ name }) => name).join(", ");
    lines.push(`- Vector store shortlist: ${names}. Capability filtering preceded scoring; benchmark before committing.`);
  }
  if (selections.evaluation) {
    lines.push(`- Evaluation: release gates and monitors generated; see structuredContent selections.evaluation.`);
  }
  if (selections.omissions.length > 0) {
    lines.push(`- Omitted selections: ${selections.omissions.join(" | ")}`);
  }
  lines.push(`- ${selections.derivedInputs.length} derived input(s) recorded in structuredContent selections.derivedInputs — review the assumptions before implementing.`);
  lines.push("");
  return lines;
}
```

and invoke it in the section assembly. Adapt mechanically to the file's actual composition style (it is a 600-line renderer — insert the section after the recommended-implementation/why sections and before evaluation/closing sections). The existing test asserts `text.length < 40_000`; if the addition breaks that ceiling, raise the ceiling to `45_000` in the same commit — the assertion guards against runaway growth, not this deliberate addition.

- [ ] **Step 5: Update rag_mcp_info copy**

In `src/core/info.ts`:
- In `recommendedWorkflow`, update step 3's `purpose` to: `"Receive the complete recommendation: architecture, alternatives, selection reasoning, and concrete selections (chunking sizes, embedding family, vector-store shortlist, evaluation plan) with recorded derivation assumptions."`
- In `toolSelection`, update the `design_rag_implementation` entry's `useWhen` to: `"You want the primary end-to-end answer with concrete selections inline; the focused recommend_* selectors are for direct control or overriding derived inputs."`

- [ ] **Step 6: Update README**

In `README.md`, extend the `design_rag_implementation` bullet (in the v0.2 tool list) with: `Returns complete system selections inline — chunking sizes, embedding-family ranking, vector-store shortlist, and evaluation plan — under result.selections, with every workload-derived selector input recorded in selections.derivedInputs.`

- [ ] **Step 7: Run the focused tests, then the full suite**

Run: `npm run build && node --test dist/test/tools.test.js dist/test/selections.test.js`
Expected: all pass, including the two new design-tool tests.

Run: `npm test 2>&1 | tail -6`
Expected: all pass. (`test/mcp-e2e.test.ts` calls `design_rag_implementation` and only asserts non-error + envelope shape, so the additive `selections` key passes unchanged.)

- [ ] **Step 8: Commit**

```bash
git add src/tools/register-v02.ts src/tools/summarize-design.ts src/core/info.ts README.md test/tools.test.ts
git commit -m "Return complete system selections from design_rag_implementation

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: End-to-end verification

**Files:**
- No new files; verification only (plus fixes if verification exposes defects).

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Full-workload smoke check**

Run:

```bash
npm run build
node -e "
const { loadKnowledgeBase } = await import('./dist/src/core/knowledge.js');
const { composeArchitecture } = await import('./dist/src/core/planner/compose.js');
const { buildSystemSelections } = await import('./dist/src/core/selections.js');
const workload = {
  corpus: {
    documentCount: { strength: 'required', value: 120000 },
    averagePagesPerDocument: { strength: 'context', value: 12 },
    formats: { strength: 'required', value: ['pdf', 'html'] },
    modalities: { strength: 'context', value: ['text', 'table'] },
    languages: { strength: 'required', value: ['en', 'de'] },
    queryTypes: { strength: 'context', value: ['fact-lookup', 'cross-document-synthesis'] }
  },
  security: {
    aclStrategy: { strength: 'required', value: 'document-filter' },
    piiClassification: { strength: 'required', value: 'confirmed' }
  },
  operational: { costSensitivity: { strength: 'context', value: 'high' } }
};
const kb = loadKnowledgeBase();
const architecture = composeArchitecture(workload, kb);
const selections = buildSystemSelections(workload, architecture.selectedComponentIds, kb);
console.log('chunking:', selections.chunking?.primary.id, selections.chunking?.primary.childSizeTokens, '/', selections.chunking?.primary.overlapTokens);
console.log('embedding eligible:', selections.embedding?.recommendations.filter(r => r.eligible).map(r => r.id).join(', '));
console.log('stores:', selections.vectorStore?.recommendations.slice(0, 3).map(r => r.id).join(', '));
console.log('evaluation gates:', selections.evaluation?.releaseGates?.length);
console.log('derived:', selections.derivedInputs.length, 'omissions:', selections.omissions.length);
" --input-type=module
```

Expected: a chunking id with numeric sizes; eligible embedding ids INCLUDING at least one text family (e.g. `dedicated-multilingual` — this proves the Task 1 fix flows through the orchestration); a non-empty store list; a numeric gate count; `omissions: 0`.

- [ ] **Step 2: Confirm the localOnly path**

Run:

```bash
node -e "
const { deriveSelectorInputs } = await import('./dist/src/core/selections.js');
const derived = deriveSelectorInputs({
  corpus: { documentCount: { strength: 'context', value: 2000 } },
  security: { aclStrategy: { strength: 'required', value: 'none' } },
  reliability: { localOnly: { strength: 'required', value: true } }
}, []);
console.log(JSON.stringify({ deployment: derived.vectorStore.deploymentRequired, localOnly: derived.embedding.localOnly }));
" --input-type=module
```

Expected: `{"deployment":["local","embedded","server"],"localOnly":true}`.

- [ ] **Step 3: Run the full suite one last time**

Run: `npm test 2>&1 | tail -5`
Expected: all pass.

- [ ] **Step 4: Commit (only if fixes were needed)**

If Steps 1–3 exposed defects, fix them, re-run, and commit:

```bash
git add -A
git commit -m "Fix selections verification findings

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

If no fixes were needed, there is nothing to commit for this task.
