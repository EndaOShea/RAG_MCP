# Converged Lessons — rag-decision-mcp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the converged design-review lessons in the MCP server: a `structural-units` content trait, structure-first chunking, intent-conditional success gates and polarity-specific evaluation gates, an ACL-complexity clarification, a metadata-prerequisite contract, a designReview behavioral contract delivered by reference, and leaner response delivery.

**Architecture:** All changes stay inside the existing decision-server boundary: knowledge data (`data/knowledge/`), pure core functions (`src/core/`), and tool registration (`src/tools/`). No new tools are added (the standalone review tool is explicitly REJECTED); contracts become fetchable through the existing `get_rag_section` tool via a new synthetic `behavioralContracts` section, and per-response contract blocks shrink to compact references.

**Tech Stack:** TypeScript (strict, ESM, Node 22), Zod schemas, Node built-in test runner (`node:test` + `node:assert/strict`).

## Global Constraints

- 2-space indentation; `camelCase` functions, `PascalCase` exported types/schemas with `Schema` suffix.
- Never edit `dist/`.
- Run `npm run validate:data` and `npm test` before declaring any task done (both build first).
- Litmus rule from the brief: **if a rule contains a legal noun, it is in the wrong layer.** Legal words may appear only in vocabulary *aliases* (matching data), never in selector logic, gate logic, or contract wording.
- Curated data edits must update `lastReviewed` (use `2026-07-15`) and bump `data/knowledge.json` `version`.
- Keep `rag_mcp_info` (`src/core/info.ts`), README, and their tests aligned whenever tool behavior or response shapes change (repo rule from AGENTS.md).
- No dollar figures anywhere in knowledge data; costProfile values are only low/medium/high (unchanged sections here, but applies to any touched entry).

---

### Task 1: `structural-units` content trait and `on-premises` deployment aliases

**Files:**
- Modify: `data/knowledge/vocabularies.json`
- Modify: `data/knowledge.json` (version bump)
- Test: `test/vocabulary.test.ts`

**Interfaces:**
- Produces: canonical contentTrait id `"structural-units"` (used by Tasks 2 and 9) and alias `on-premises → server`.

- [ ] **Step 1: Write the failing test**

Append to `test/vocabulary.test.ts` (it already imports `loadKnowledgeBase` and `normalizeVocabularyValues`):

```ts
test("structural-units trait and on-premises deployment aliases normalize to canonical values", () => {
  const kb = loadKnowledgeBase();
  const traits = normalizeVocabularyValues(kb, "contentTraits", [
    "structural-units", "structural_units", "clause-structured", "statute", "regulation"
  ]);
  assert.deepEqual(traits.values, ["structural-units"]);
  assert.ok(traits.diagnostics.every(({ status }) => status !== "unknown"));

  const targets = normalizeVocabularyValues(kb, "deploymentTargets", ["on-premises", "on-prem", "on_premises"]);
  assert.deepEqual(targets.values, ["server"]);
  assert.ok(targets.diagnostics.every(({ status }) => status === "alias"));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && node --test dist/test/vocabulary.test.js`
Expected: FAIL — `traits.values` is `[]` because every value is unknown.

- [ ] **Step 3: Add the vocabulary entries**

In `data/knowledge/vocabularies.json`, inside the `contentTraits` values array, insert between the `sql-structured` and `synthesis` entries (list is alphabetical):

```json
      { "id": "structural-units", "aliases": ["structural_units", "clause-structured", "clause_structured", "statute", "regulation", "unit-structured"] },
```

The trait means: documents whose native retrieval unit is a structural element (clause, section, filing item, numbered recommendation), not a token window.

In the `deploymentTargets` vocabulary, change the `server` entry to:

```json
      { "id": "server", "aliases": ["self-hosted", "self_hosted", "on-premises", "on_premises", "on-prem", "on-premise"] },
```

Update `lastReviewed` to `"2026-07-15"` on both the `contentTraits` and `deploymentTargets` vocabulary objects.

In `data/knowledge.json` set:

```json
  "version": "2026.07.15-structural-units-1",
  "lastReviewed": "2026-07-15",
```

- [ ] **Step 4: Run test and data validation to verify they pass**

Run: `npm run validate:data && node --test dist/test/vocabulary.test.js`
Expected: PASS.

- [ ] **Step 5: Run the whole suite to catch version/vocabulary assertions**

Run: `npm test`
If any test asserts the old knowledge version string or an exact contentTraits list (check `grep -rn "capabilities-1\|exact_terms" test/`), update those assertions to the new values — they are version pins, not behavior.

- [ ] **Step 6: Commit**

```bash
git add data/knowledge/vocabularies.json data/knowledge.json test/vocabulary.test.ts
git commit -m "Add structural-units trait and on-premises deployment aliases"
```

---

### Task 2: Structure-first chunking when `structural-units` is present

**Files:**
- Modify: `src/core/chunking.ts`
- Modify: `src/core/selections.ts` (derive `contentTraits`, override `documentStructure`)
- Modify: `src/tools/register-v02.ts:70-78` (tool input schema)
- Test: `test/chunking-structural.test.ts` (create)

**Interfaces:**
- Consumes: canonical trait id `"structural-units"` from Task 1.
- Produces: `ChunkingRecommendationInput.contentTraits?: string[]`; structure-first `boundaryPolicy` and `reasons` wording on the primary configuration.

- [ ] **Step 1: Write the failing tests**

Create `test/chunking-structural.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { recommendChunkingConfiguration } from "../src/core/chunking.js";
import { deriveSelectorInputs } from "../src/core/selections.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });

test("structural-units trait inverts the primary recommendation to structure-first", () => {
  const kb = loadKnowledgeBase();
  const result = recommendChunkingConfiguration(
    { formats: ["pdf"], contentTraits: ["structural-units"], documentStructure: "hierarchical" },
    kb
  );
  assert.ok(["parent-child", "document-aware"].includes(result.primary.id),
    `expected a structure-native strategy, got ${result.primary.id}`);
  assert.match(result.primary.boundaryPolicy, /native structural unit/i);
  assert.match(result.primary.boundaryPolicy, /cite the structural unit/i);
  assert.match(result.primary.reasons[0], /structure-first/i);
});

test("without the trait the boundary policy and reasons are unchanged", () => {
  const kb = loadKnowledgeBase();
  const result = recommendChunkingConfiguration({ formats: ["pdf"] }, kb);
  assert.doesNotMatch(result.primary.reasons[0], /structure-first/i);
});

test("deriveSelectorInputs threads contentTraits and hierarchical structure to the chunking selector", () => {
  const inputs = deriveSelectorInputs(
    {
      corpus: {
        documentCount: required(1000),
        formats: required(["pdf"]),
        contentTraits: required(["structural-units"])
      },
      security: { aclStrategy: required("none") }
    },
    []
  );
  assert.deepEqual(inputs.chunking.contentTraits, ["structural-units"]);
  assert.equal(inputs.chunking.documentStructure, "hierarchical");
  assert.ok(inputs.derivedInputs.some(
    ({ selector, field, value }) => selector === "chunking" && field === "documentStructure" && value === "hierarchical"
  ));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build && node --test dist/test/chunking-structural.test.js`
Expected: FAIL — `contentTraits` is not a known input property (TS build error) or assertions fail.

- [ ] **Step 3: Implement in `src/core/chunking.ts`**

Add to `ChunkingRecommendationInput`:

```ts
  contentTraits?: string[];
```

In `recommendChunkingConfiguration`, normalize the traits and pass them through:

```ts
  const traits = normalize(input.contentTraits);
  const ranked = kb.chunkingStrategies
    .map((strategy) => ({ strategy, score: scoreStrategy(strategy, input, formats, modalities, retrieval, traits) }))
    .sort((left, right) =>
      right.score - left.score || policyRank(left.strategy.id) - policyRank(right.strategy.id)
    );
  const configurations = ranked.slice(0, 5).map(({ strategy }) => configure(strategy, input, traits));
```

Extend `scoreStrategy` with a trailing `traits: string[]` parameter and add before `return score;`:

```ts
  if (traits.includes("structural-units") && ["parent-child", "document-aware"].includes(strategy.id)) score += 60;
```

Extend `configure` with a trailing `traits: string[]` parameter. Inside it:

```ts
  const structureFirst = traits.includes("structural-units");
```

Change the returned `boundaryPolicy` and `reasons`:

```ts
    boundaryPolicy: structureFirst
      ? "Index native structural units (clause, section, item, or numbered element) as the retrieval unit; apply token windows only to units exceeding the child size; retain parent links; cite the structural unit, never the raw chunk."
      : boundaryPolicy(strategy.id),
    tuningRange,
    reasons: [
      ...(structureFirst
        ? ["Structure-first: the corpus declares native structural units as the retrieval and citation unit; the token sizes below are fallback caps for oversized units, not the unit definition."]
        : []),
      `Sized for ${input.answerGranularity ?? "paragraph"}-level answers.`,
      input.embeddingContextTokens ? `Capped against a ${input.embeddingContextTokens}-token embedding context.` : "No embedding context limit was supplied; the token sizes are defaults, not measurements.",
      context ? `Capped against a ${context}-token generator context.` : "No generator context limit was supplied; the token sizes are defaults, not measurements."
    ]
```

(The "defaults, not measurements" wording implements the over-prescription lesson: a number produced by a missing input must label itself.)

- [ ] **Step 4: Implement threading in `src/core/selections.ts`**

In `deriveSelectorInputs`, next to the other corpus reads add:

```ts
  const contentTraits = known<string[]>(workload.corpus?.contentTraits) ?? [];
```

After the existing `documentStructure` derivation block (the `if (formats.some(...)) ... else if (formats.length > 0) ...` chain) add:

```ts
  if (contentTraits.length > 0) {
    chunking.contentTraits = contentTraits;
    record("chunking", "contentTraits", contentTraits, "corpus.contentTraits", "Declared content traits steer strategy scoring toward trait-native chunking.");
  }
  if (contentTraits.includes("structural-units")) {
    chunking.documentStructure = "hierarchical";
    record("chunking", "documentStructure", "hierarchical", "corpus.contentTraits", "Structural-unit corpora carry native hierarchical boundaries that outrank format-derived structure.");
  }
```

- [ ] **Step 5: Extend the tool input schema in `src/tools/register-v02.ts`**

In the `recommend_chunking_configuration` registration add to the input object:

```ts
    contentTraits: z.array(z.string()).optional(),
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/chunking-structural.test.js`
Expected: PASS. Then run `npm test` — existing selector and golden tests must stay green (no behavior change without the trait).

- [ ] **Step 7: Commit**

```bash
git add src/core/chunking.ts src/core/selections.ts src/tools/register-v02.ts test/chunking-structural.test.ts
git commit -m "Invert chunking to structure-first for structural-units corpora"
```

---

### Task 3: Intent-conditional reranker success gate

**Files:**
- Modify: `src/core/capability-selection.ts:233` (reranker `successGate`)
- Test: `test/capabilities.test.ts`

**Interfaces:**
- Consumes: `intent` variable already in scope in `buildCapabilitySelection`.
- Produces: reranker requirement whose `successGate.metric` is polarity-specific for `claim-verification`.

- [ ] **Step 1: Write the failing test**

Append to `test/capabilities.test.ts` (reuse its existing imports/helpers for building a capability selection; it already exercises `buildCapabilitySelection` through the design pipeline — follow the same construction pattern used by its existing claim-verification or counterargument test if present, otherwise use this):

```ts
test("claim-verification reranker success gate is polarity-specific, not nDCG", () => {
  const kb = loadKnowledgeBase();
  const workload = {
    task: { description: { strength: "required" as const, value: "For each claim, find evidence supporting or contradicting it." } },
    corpus: { documentCount: { strength: "required" as const, value: 10000 } },
    security: { aclStrategy: { strength: "required" as const, value: "none" } }
  };
  const analysis = analyzeWorkloadSpecification(workload, kb);
  const architecture = composeArchitectureFromAnalysis(analysis, kb);
  const blueprint = designImplementationBlueprintFromAnalysis(analysis, architecture, kb);
  const selection = buildCapabilitySelection(analysis, architecture, blueprint, kb);
  const reranker = selection.requirements.find(({ component }) => component === "reranker");
  assert.ok(reranker?.successGate);
  assert.match(reranker.successGate.metric, /support-recall/);
  assert.match(reranker.successGate.metric, /contradiction-recall/);
  assert.doesNotMatch(reranker.successGate.metric, /ndcg/i);
});
```

Add any missing imports at the top of the file (`analyzeWorkloadSpecification` from `../src/core/specification.js`, `composeArchitectureFromAnalysis` from `../src/core/planner/compose.js`, `designImplementationBlueprintFromAnalysis` from `../src/core/blueprint/index.js`, `buildCapabilitySelection` from `../src/core/capability-selection.js`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && node --test dist/test/capabilities.test.js`
Expected: FAIL — metric is `ndcg@10-uplift`.

- [ ] **Step 3: Implement the conditional gate**

In `src/core/capability-selection.ts`, replace the reranker requirement's success gate (line 233):

```ts
      successGate: intent === "claim-verification"
        ? gate("same architecture without reranking", "support-recall@k and contradiction-recall@k, each measured separately", "not-worse-than", "the no-reranker baseline for each polarity")
        : gate("same architecture without reranking", "ndcg@10-uplift", ">", 0)
```

Rationale to preserve in the commit message: an aggregate ranking metric can improve while the only contradicting evidence drops out of the top k.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/capabilities.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/capability-selection.ts test/capabilities.test.ts
git commit -m "Gate claim-verification reranking on per-polarity recall, not nDCG"
```

---

### Task 4: Polarity-specific evaluation gates, language-direction slices, intent-keyed experiments

**Files:**
- Modify: `src/core/evaluation.ts`
- Test: `test/evaluation-phase7.test.ts`

**Interfaces:**
- Consumes: `analysis.taskIntentInference.primaryIntent` (already available in `buildRagEvaluationPlanFromAnalysis`).
- Produces: extra `EvaluationTarget`s with metrics `support-recall-at-k` / `contradiction-recall-at-k`; a `cross-language-directions` test slice; intent-aware `reranking-enhancement` experiment metrics. `buildExperiments` gains an `intent` parameter.

- [ ] **Step 1: Write the failing test**

Append to `test/evaluation-phase7.test.ts` (match its existing helper style for workload fields):

```ts
test("claim-verification emits polarity-specific gates, direction slices, and polarity experiment metrics", () => {
  const plan = buildRagEvaluationPlan(
    {
      task: { description: { strength: "required" as const, value: "Verify whether each retrieved clause supports or contradicts the claim." } },
      corpus: {
        documentCount: { strength: "required" as const, value: 20000 },
        languages: { strength: "required" as const, value: ["en", "de", "fr"] }
      },
      security: { aclStrategy: { strength: "required" as const, value: "metadata-filter" } }
    },
    loadKnowledgeBase()
  );
  const metrics = plan.targets.map(({ metric }) => metric);
  assert.ok(metrics.includes("support-recall-at-k"));
  assert.ok(metrics.includes("contradiction-recall-at-k"));

  const directions = plan.testSlices.find(({ id }) => id === "cross-language-directions");
  assert.ok(directions, "cross-language-directions slice missing");
  assert.equal(directions.composition.length, 6); // 3 languages -> 6 ordered pairs
  assert.ok(directions.composition.some((entry) => entry.startsWith("en->de")));

  const reranking = plan.experiments.find(({ id }) => id === "experiment-reranking-enhancement");
  if (reranking) {
    assert.ok(reranking.successMetrics.includes("support-recall@k"));
    assert.ok(reranking.successMetrics.includes("contradiction-recall@k"));
    assert.ok(!reranking.successMetrics.includes("ndcg"));
  }
});

test("non-claim-verification plans carry no polarity gates", () => {
  const plan = buildRagEvaluationPlan(
    {
      task: { description: { strength: "required" as const, value: "Answer questions from our product manuals." } },
      corpus: { documentCount: { strength: "required" as const, value: 5000 } },
      security: { aclStrategy: { strength: "required" as const, value: "none" } }
    },
    loadKnowledgeBase()
  );
  assert.ok(plan.targets.every(({ metric }) => !metric.includes("support-recall") && !metric.includes("contradiction-recall")));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build && node --test dist/test/evaluation-phase7.test.js`
Expected: FAIL — no polarity metrics, no direction slice.

- [ ] **Step 3: Implement in `src/core/evaluation.ts`**

In `buildRagEvaluationPlanFromAnalysis`, after `const targets = buildTargets(...)` add:

```ts
  const intent = analysis.taskIntentInference.primaryIntent;
  if (intent === "claim-verification") {
    const retrievalGate = targets[0];
    for (const polarity of ["support", "contradiction"] as const) {
      targets.push(target(
        "retrieval",
        `${polarity}-recall-at-k`,
        "gte",
        retrievalGate.threshold,
        retrievalGate.unit,
        retrievalGate.gateType,
        policySource(
          "claim-verification-polarity-gates-v0.1",
          `Claim verification must gate ${polarity}-evidence recall separately: an aggregate ranking metric can improve while the only ${polarity === "contradiction" ? "contradicting" : "supporting"} passage drops out of the top k.`
        )
      ));
    }
  }
```

Change the `buildExperiments(architecture)` call to `buildExperiments(architecture, intent)` and its signature to:

```ts
function buildExperiments(architecture: CompositionalArchitecturePlan, intent: TaskIntent | undefined): DecisionExperiment[] {
```

Import the type: `import type { TaskIntent } from "../../schemas/capabilities.js";`

In `experimentCatalog`, change the `"reranking-enhancement"` entry's success metrics:

```ts
    "reranking-enhancement": details("Selected foundation without reranking.", "Rerank top 20, 50, and 100 candidates.",
      intent === "claim-verification" ? ["support-recall@k", "contradiction-recall@k", "groundedness"] : ["ndcg", "groundedness"],
      ["p95 latency", "cost per successful answer"],
      intent === "claim-verification"
        ? "Reranking must not reduce support or contradiction recall (each measured separately) and must produce a predeclared quality lift without violating latency or cost gates."
        : "Reranking must produce a predeclared quality lift without violating latency or cost gates."),
```

In `buildTestSlices`, after the existing `if (languages.length > 1)` multilingual slice, add:

```ts
  if (languages.length > 1) {
    const directions = languages.flatMap((query) => languages.filter((evidence) => evidence !== query).map((evidence) => `${query}->${evidence}`));
    base.push(slice(
      "cross-language-directions",
      "multilingual",
      "Measure every query-language to evidence-language direction separately; an aggregate multilingual score can hide a failing direction.",
      Math.max(20, directions.length * 10),
      directions.map((direction) => `${direction} queries whose gold evidence exists only in the target language`),
      "Each language direction retrieves target-language evidence at release-gate quality.",
      "No single direction may fall below the gate while the aggregate passes."
    ));
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/evaluation-phase7.test.js && npm test`
Expected: PASS, full suite green (goldens asserting slice counts may need updating — the new slice only appears for multi-language workloads).

- [ ] **Step 5: Commit**

```bash
git add src/core/evaluation.ts test/evaluation-phase7.test.ts
git commit -m "Add polarity-specific gates and language-direction slices for claim verification"
```

---

### Task 5: ACL-complexity clarification question

**Files:**
- Modify: `src/core/specification.ts` (inside `analyzeWorkloadSpecification`)
- Test: `test/specification.test.ts`

**Interfaces:**
- Produces: non-blocking `ClarificationQuestion` with id `"acl-complexity"` when `security.aclStrategy === "metadata-filter"` co-occurs with compliance signals.

- [ ] **Step 1: Write the failing test**

Append to `test/specification.test.ts` (reuse its `required`/`context` helpers):

```ts
test("metadata-filter with compliance signals asks the ACL-complexity question", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: { documentCount: required(10000) },
    security: { aclStrategy: required("metadata-filter"), auditRequired: required(true) }
  });
  const question = analysis.clarificationQuestions.find(({ id }) => id === "acl-complexity");
  assert.ok(question, "acl-complexity question missing");
  assert.equal(question.blocking, false);
  assert.match(question.question, /group membership/);
  assert.ok(analysis.canSelectArchitecture, "the question must not block architecture selection");
});

test("metadata-filter without compliance signals does not ask the ACL-complexity question", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: { documentCount: required(10000) },
    security: { aclStrategy: required("metadata-filter") }
  });
  assert.ok(!analysis.clarificationQuestions.some(({ id }) => id === "acl-complexity"));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build && node --test dist/test/specification.test.js`
Expected: FAIL — question never emitted.

- [ ] **Step 3: Implement in `src/core/specification.ts`**

In `analyzeWorkloadSpecification`, immediately after the task-intent clarification block (after its closing `}` around line 311), add:

```ts
  const aclStrategy = getKnownValue<string>(normalized, "security.aclStrategy");
  const auditRequired = getKnownValue<boolean>(normalized, "security.auditRequired");
  const piiClassification = getKnownValue<string>(normalized, "security.piiClassification");
  const declaredConstraints = getKnownValue<string[]>(normalized, "constraints") ?? [];
  const complianceSignals = auditRequired === true ||
    piiClassification !== undefined ||
    declaredConstraints.some((value) => ["audit", "pii", "security", "residency"].includes(value));
  if (aclStrategy === "metadata-filter" && complianceSignals) {
    clarificationQuestions.push({
      id: "acl-complexity",
      question: "Do access rules ever depend on specific matters, clients, patients, or deals, on named individuals, on time windows, or on information barriers, rather than on stable group membership?",
      reason: "Policy-dependent access rules cannot be expressed as a stable metadata field; a yes escalates the enforcement strategy to a document filter or an external policy engine rather than adding an index field.",
      fields: ["security.aclStrategy"],
      impact: "critical",
      priority: 94,
      blocking: false
    });
    clarificationQuestions.sort((left, right) => right.priority - left.priority || left.id.localeCompare(right.id));
  }
```

(Neutral wording by design — the same probe covers ethical walls, MNPI barriers, care-team access, and embargoes.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/specification.test.js && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/specification.ts test/specification.test.ts
git commit -m "Ask ACL-complexity follow-up when metadata filters meet compliance signals"
```

---

### Task 6: Metadata-prerequisite contract for claim verification

**Files:**
- Create: `src/core/metadata-prerequisites.ts`
- Modify: `src/tools/register-v02.ts` (design handler)
- Modify: `src/tools/summarize-design.ts` (accept the optional key; only if its `DesignResult` type is closed)
- Test: `test/metadata-prerequisites.test.ts` (create)

**Interfaces:**
- Consumes: `analysis.taskIntentInference` (type `TaskIntentInference` from `schemas/capabilities.js`).
- Produces: `buildMetadataPrerequisites(inference): MetadataPrerequisiteContract | undefined`; design result key `metadataPrerequisites` when intent is `claim-verification`.

- [ ] **Step 1: Write the failing test**

Create `test/metadata-prerequisites.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { buildMetadataPrerequisites } from "../src/core/metadata-prerequisites.js";

test("claim-verification intent emits the authority/applicability/currency contract", () => {
  const contract = buildMetadataPrerequisites({
    schemaVersion: "1.0",
    status: "inferred",
    primaryIntent: "claim-verification",
    candidateIntents: ["claim-verification"],
    confidence: "high",
    evidence: ["supports or contradicts"]
  });
  assert.ok(contract);
  const fields = contract.prerequisites.map(({ field }) => field);
  assert.deepEqual(fields, ["authority-status", "applicability-window", "party-or-entity-roles", "supersession-links"]);
  assert.match(contract.warning, /acquisition task/i);
  for (const { purpose } of contract.prerequisites) {
    assert.doesNotMatch(purpose, /\blegal\b|\bcontract\b|\bclause\b/i);
  }
});

test("other intents emit no contract", () => {
  assert.equal(buildMetadataPrerequisites({
    schemaVersion: "1.0",
    status: "inferred",
    primaryIntent: "fact-lookup",
    candidateIntents: ["fact-lookup"],
    confidence: "high",
    evidence: []
  }), undefined);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Create `src/core/metadata-prerequisites.ts`**

```ts
import type { TaskIntentInference } from "../../schemas/capabilities.js";

export type MetadataPrerequisite = {
  field: string;
  purpose: string;
};

export type MetadataPrerequisiteContract = {
  schemaVersion: "0.1";
  appliesToIntent: "claim-verification";
  prerequisites: MetadataPrerequisite[];
  warning: string;
};

export function buildMetadataPrerequisites(
  inference: TaskIntentInference
): MetadataPrerequisiteContract | undefined {
  if (inference.primaryIntent !== "claim-verification") return undefined;
  return {
    schemaVersion: "0.1",
    appliesToIntent: "claim-verification",
    prerequisites: [
      {
        field: "authority-status",
        purpose: "Distinguish authoritative versions from non-authoritative ones (for example executed versus draft, filed versus preliminary, published versus preprint) so verification never cites a non-authoritative version."
      },
      {
        field: "applicability-window",
        purpose: "Record effective, expiry, or applicability dates so evidence is matched to the claim's time frame."
      },
      {
        field: "party-or-entity-roles",
        purpose: "Record which parties or entities each statement binds so evidence is scoped to the correct subject."
      },
      {
        field: "supersession-links",
        purpose: "Link amendments, restatements, retractions, and errata to the versions they supersede so a superseded version is never cited as current."
      }
    ],
    warning: "Each field is an ingestion acquisition task: if the corpus cannot supply it, record that gap explicitly before evaluation instead of assuming it exists. The record store's version-lineage requirement depends on these fields."
  };
}
```

- [ ] **Step 4: Attach to the design response**

In `src/tools/register-v02.ts` add the import:

```ts
import { buildMetadataPrerequisites } from "../core/metadata-prerequisites.js";
```

In the `design_rag_implementation` handler, change the return to:

```ts
      const metadataPrerequisites = buildMetadataPrerequisites(analysis.taskIntentInference);
      return {
        architecture,
        blueprint,
        capabilitySelection: buildCapabilitySelection(analysis, architecture, blueprint, kb),
        selections: buildSystemSelections(workload, architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id)),
        ...(metadataPrerequisites ? { metadataPrerequisites } : {})
      };
```

If `summarizeImplementationDesign`'s `DesignResult` type rejects the extra key, add `metadataPrerequisites?: unknown;` to that type in `src/tools/summarize-design.ts`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/metadata-prerequisites.test.js && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/core/metadata-prerequisites.ts src/tools/register-v02.ts src/tools/summarize-design.ts test/metadata-prerequisites.test.ts
git commit -m "Emit metadata-prerequisite contract for claim-verification designs"
```

---

### Task 7: designReview contract, `behavioralContracts` section, compact per-response references

This is the brief's section 2 plus the response-size restructure from section 5. The full `implementationResolution` contract stays in `rag_mcp_info` (the once-per-session bootstrap) and becomes fetchable via `get_rag_section`; every v0.2 tool response replaces the inlined full contract with a compact reference; `design_rag_implementation` additionally carries the compact `designReview` block with the seven-point rubric inline (small and load-bearing). No new tool.

**Files:**
- Create: `src/core/design-review.ts`
- Modify: `src/core/implementation-resolution.ts` (compact reference builder)
- Modify: `src/tools/register.ts` (`get_rag_section` gains `behavioralContracts`)
- Modify: `src/tools/register-v02.ts` (compact reference in envelope; designReview on design result)
- Modify: `src/core/info.ts` (mention the review step + fetch path)
- Test: `test/design-review.test.ts` (create); update `test/tools.test.ts` assertions

**Interfaces:**
- Produces: `designReviewContract` (id `design-review`, schemaVersion `0.1`, `rubric` of 7 `{id, check}` items, `prohibitedShortcuts`); `withContractReferences(result, {designReview}: {designReview?: boolean})` replacing `withImplementationResolution` at the v0.2 call site; `get_rag_section({section: "behavioralContracts"})` returning both full contracts.

- [ ] **Step 1: Write the failing tests**

Create `test/design-review.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { designReviewContract } from "../src/core/design-review.js";
import { withContractReferences } from "../src/core/implementation-resolution.js";

test("design review rubric covers the seven converged findings, domain-neutrally", () => {
  assert.equal(designReviewContract.rubric.length, 7);
  assert.deepEqual(designReviewContract.rubric.map(({ id }) => id), [
    "over-prescription",
    "metric-intent-alignment",
    "scope-boundary-failure-behaviour",
    "authorization-depth",
    "sizing-rigor",
    "citation-integrity",
    "evidence-scoped-claims"
  ]);
  for (const { check } of designReviewContract.rubric) {
    assert.doesNotMatch(check, /\blegal\b|\bcontract law\b|\bclause\b/i);
  }
  assert.ok(designReviewContract.prohibitedShortcuts.some((entry) => entry.includes("tested configuration")));
});

test("withContractReferences emits compact references, not the full contracts", () => {
  const result = withContractReferences({ answer: 1 }, { designReview: true });
  assert.equal(result.implementationResolution.responsibility, "calling-llm");
  assert.match(result.implementationResolution.fetch, /behavioralContracts/);
  assert.ok(!("requiredActions" in result.implementationResolution));
  assert.ok(result.designReview);
  assert.equal(result.designReview.rubric.length, 7);
  const bare = withContractReferences({ answer: 1 });
  assert.ok(!("designReview" in bare));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run build`
Expected: FAIL — modules/exports missing.

- [ ] **Step 3: Create `src/core/design-review.ts`**

```ts
export const designReviewContract = {
  id: "design-review" as const,
  schemaVersion: "0.1" as const,
  responsibility: "calling-llm" as const,
  rule: "Before freezing a resolved design, adversarially review it against this rubric and record a finding or an explicit pass for every item.",
  rubric: [
    { id: "over-prescription", check: "Is any numeric parameter presented as a recommendation when it is actually a default produced by a missing input? Label such numbers as defaults and name the missing input." },
    { id: "metric-intent-alignment", check: "Does every success gate measure the failure mode that matters for the inferred intent, rather than a convenient aggregate that can improve while intent-critical evidence regresses?" },
    { id: "scope-boundary-failure-behaviour", check: "Is the supported/caution/abstain boundary expressed as runtime-detectable conditions with defined behavior, not as a disclaimer?" },
    { id: "authorization-depth", check: "Does the declared access-control strategy survive one level of policy-complexity probing: rules that depend on specific matters, individuals, time windows, or information barriers rather than stable group membership?" },
    { id: "sizing-rigor", check: "Is every derived number labeled as a benchmark target with its assumptions stated, never presented as a measured fact?" },
    { id: "citation-integrity", check: "Is citation anchoring (a data-model property fixed before the first index) distinguished from citation verification (an iterative evaluation property)?" },
    { id: "evidence-scoped-claims", check: "Is every empirical justification scoped to its tested configuration and paired with an independent capability-based argument?" }
  ],
  prohibitedShortcuts: [
    "Do not generalize a benchmark result beyond its tested configuration.",
    "Do not reject or select a candidate on empirical evidence alone; pair every empirical rejection with a capability-based reason.",
    "Do not present the review as complete while any rubric item lacks a recorded finding or an explicit pass."
  ]
};

export type DesignReviewContract = typeof designReviewContract;
```

- [ ] **Step 4: Add the compact reference builder to `src/core/implementation-resolution.ts`**

Keep everything currently exported (info.ts and tests depend on the full policy). Append:

```ts
import { designReviewContract } from "./design-review.js";

const contractFetchInstruction =
  "Fetch the full behavioral contracts once per session with get_rag_section({ section: \"behavioralContracts\" }); they are not repeated in every response.";

export type ContractReferenceOptions = { designReview?: boolean };

export function withContractReferences<T extends object>(
  result: T,
  options: ContractReferenceOptions = {}
): T & {
  implementationResolution: { id: "implementation-resolution"; schemaVersion: string; responsibility: "calling-llm"; rule: string; fetch: string };
  designReview?: { id: "design-review"; schemaVersion: string; responsibility: "calling-llm"; rule: string; rubric: typeof designReviewContract.rubric; fetch: string };
} {
  return {
    ...result,
    implementationResolution: {
      id: "implementation-resolution",
      schemaVersion: implementationResolutionPolicy.schemaVersion,
      responsibility: implementationResolutionPolicy.responsibility,
      rule: implementationResolutionPolicy.rule,
      fetch: contractFetchInstruction
    },
    ...(options.designReview
      ? {
          designReview: {
            id: "design-review",
            schemaVersion: designReviewContract.schemaVersion,
            responsibility: designReviewContract.responsibility,
            rule: designReviewContract.rule,
            rubric: designReviewContract.rubric,
            fetch: contractFetchInstruction
          }
        }
      : {})
  };
}
```

(The import must be placed at the top of the file with the other imports; move it there.)

- [ ] **Step 5: Serve both contracts from `get_rag_section` in `src/tools/register.ts`**

Add `"behavioralContracts"` to the tool's `section` enum. At the top of the handler add:

```ts
      if (section === "behavioralContracts") {
        const contracts = [
          { id: "implementation-resolution", ...implementationResolutionPolicy },
          designReviewContract
        ];
        const selected = ids?.length ? contracts.filter((entry) => ids.includes(entry.id)) : contracts;
        return jsonResult({ section, entries: selected });
      }
```

Add imports for `implementationResolutionPolicy` and `designReviewContract`. The existing `const entries = kb[section]` line must only run for knowledge sections (the early return handles that); adjust the type of `section` handling if TS narrows incorrectly (e.g. `const entries = kb[section as Exclude<typeof section, "behavioralContracts">]`).

- [ ] **Step 6: Switch v0.2 responses to compact references**

In `src/tools/register-v02.ts`:
- Replace the `withImplementationResolution` import with `withContractReferences`.
- In `register(...)`, replace `const resolvedResult = withImplementationResolution(result as object);` with:

```ts
    const resolvedResult = withContractReferences(result as object, { designReview: name === "design_rag_implementation" });
```

(`register` already receives `name`; move the call inside the callback where `name` is in scope — it is, via closure.)

- [ ] **Step 7: Mention the review step in `src/core/info.ts`**

In `recommendedWorkflow`, insert after step 4 (renumber the later steps):

```ts
      { step: 5, tool: "calling LLM", purpose: "Adversarially review the resolved design against the designReview rubric (returned with design_rag_implementation; full contract via get_rag_section section behavioralContracts) and record a finding or explicit pass per item before freezing." },
```

Also add to the info object, next to `implementationResolution`:

```ts
    designReview: designReviewContract,
```

with the import `import { designReviewContract } from "./design-review.js";`.

- [ ] **Step 8: Update existing response-shape assertions**

`test/tools.test.ts:115-116` and `:137` assert the full inlined contract on tool responses. Update them to the compact shape:
- `result.implementationResolution?.responsibility === "calling-llm"` still passes (keep).
- Any assertion on `resolutionRecord`, `requiredActions`, or `appliesTo` **on a tool response** must move to a `get_rag_section`/`rag_mcp_info` assertion or be replaced by `assert.match(result.implementationResolution.fetch, /behavioralContracts/)`.
- Add one new assertion in `test/tools.test.ts`: calling `design_rag_implementation` yields `result.designReview.rubric.length === 7`, and calling `recommend_retrieval_stack` yields no `designReview` key.

Find all affected spots with: `grep -n "resolutionRecord\|requiredActions\|prohibitedShortcuts" test/*.ts`

- [ ] **Step 9: Run the full suite**

Run: `npm test`
Expected: PASS. Also confirm the size direction: the design response must be smaller than before (the full contract block no longer repeats).

- [ ] **Step 10: Commit**

```bash
git add src/core/design-review.ts src/core/implementation-resolution.ts src/core/info.ts src/tools/register.ts src/tools/register-v02.ts test/design-review.test.ts test/tools.test.ts
git commit -m "Add designReview contract and deliver behavioral contracts by reference"
```

---

### Task 8: Per-component capability requirements on demand

**Files:**
- Modify: `src/tools/register-v02.ts` (design tool input + filter)
- Test: `test/tools.test.ts`

**Interfaces:**
- Consumes: `CapabilitySelection` from Task 7's design handler.
- Produces: optional design input `capabilityComponents?: string[]`; when supplied, `capabilitySelection.requirements` contains only the named components and `capabilitySelection.omittedComponents` lists `{component, required, requiredCapabilities}` summaries for the rest.

- [ ] **Step 1: Write the failing test**

Append to `test/tools.test.ts`, following its existing MCP call helper pattern (it already invokes `design_rag_implementation` in-process):

```ts
test("capabilityComponents filters requirements and summarizes the rest", async () => {
  const envelope = await callTool("design_rag_implementation", {
    workload: minimalWorkload(),
    capabilityComponents: ["reranker", "generator"]
  });
  const result = envelope.result as {
    capabilitySelection: {
      requirements: Array<{ component: string }>;
      omittedComponents?: Array<{ component: string; required: boolean; requiredCapabilities: string[] }>;
    };
  };
  assert.deepEqual(
    result.capabilitySelection.requirements.map(({ component }) => component).sort(),
    ["generator", "reranker"]
  );
  assert.ok((result.capabilitySelection.omittedComponents ?? []).length > 0);
  assert.ok(result.capabilitySelection.omittedComponents!.every(({ component }) => !["reranker", "generator"].includes(component)));
});
```

Use the file's actual helper names for `callTool` and a minimal valid workload (it defines one for existing design tests — reuse it verbatim).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && node --test dist/test/tools.test.js`
Expected: FAIL — unknown input key `capabilityComponents` (schema strict) or unfiltered requirements.

- [ ] **Step 3: Implement the filter**

In `src/tools/register-v02.ts`, give `design_rag_implementation` its own input schema instead of the shared `workloadInput`:

```ts
  register(server, "design_rag_implementation", "…same description…", {
    workload: WorkloadSpecificationSchema,
    capabilityComponents: z.array(z.string().min(1)).max(20).optional()
      .describe("Return full capability requirements only for these components; the rest are summarized in capabilitySelection.omittedComponents. Omit for all components inline.")
  },
    ({ workload, capabilityComponents }) => {
      const kb = loadKnowledgeBase();
      const analysis = analyzeWorkloadSpecification(workload, kb);
      const architecture = composeArchitectureFromAnalysis(analysis, kb);
      const blueprint = designImplementationBlueprintFromAnalysis(analysis, architecture, kb);
      const capabilitySelection = buildCapabilitySelection(analysis, architecture, blueprint, kb);
      const requested = new Set(capabilityComponents ?? []);
      const kept = requested.size > 0
        ? capabilitySelection.requirements.filter(({ component }) => requested.has(component))
        : capabilitySelection.requirements;
      const filteredSelection = requested.size > 0 && kept.length > 0
        ? {
            ...capabilitySelection,
            requirements: kept,
            omittedComponents: capabilitySelection.requirements
              .filter(({ component }) => !requested.has(component))
              .map(({ component, required, requiredCapabilities }) => ({ component, required, requiredCapabilities }))
          }
        : capabilitySelection;
      const metadataPrerequisites = buildMetadataPrerequisites(analysis.taskIntentInference);
      return {
        architecture,
        blueprint,
        capabilitySelection: filteredSelection,
        selections: buildSystemSelections(workload, architecture.selectedComponentIds, kb, architecture.retrievalPlan.map(({ id }) => id)),
        ...(metadataPrerequisites ? { metadataPrerequisites } : {})
      };
    },
    (result, { workload }) => summarizeImplementationDesign(result, workload, loadKnowledgeBase()));
```

Notes: an unknown component name that matches nothing falls back to the full selection (never an empty requirements array). `summarizeImplementationDesign` receives the filtered result; it rebuilds the selection itself when `capabilitySelection` is missing, and tolerates the filtered one — verify by running its tests; if it iterates `requirements` for the summary text, pass the **unfiltered** `capabilitySelection` to `summarizeImplementationDesign` instead (change the summarize lambda to close over it).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && node --test dist/test/tools.test.js && npm test`
Expected: PASS.

- [ ] **Step 5: Update `src/core/info.ts` capabilityContract**

Add after the `responsePath` line:

```ts
      onDemand: "Pass capabilityComponents: [\"reranker\", …] to design_rag_implementation to fetch a subset of full component requirements; the rest return as summaries under capabilitySelection.omittedComponents.",
```

- [ ] **Step 6: Commit**

```bash
git add src/tools/register-v02.ts src/core/info.ts test/tools.test.ts
git commit -m "Allow fetching per-component capability requirements on demand"
```

---

### Task 9: Final alignment pass

**Files:**
- Modify: `README.md` (if it documents tool responses/workflow — check)
- Verify: everything

- [ ] **Step 1: Check documentation alignment**

Run: `grep -n "implementationResolution\|workflow\|designReview" README.md`
If README describes the response contract or workflow steps, update it to mention: compact contract references + `get_rag_section` `behavioralContracts`, the designReview rubric step, `capabilityComponents` on-demand fetch, and the `structural-units` trait.

- [ ] **Step 2: Full verification**

Run: `npm run validate:data && npm test`
Expected: both PASS.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "Align documentation with contract-by-reference delivery"
```

---

## Explicitly out of scope (decided in the brief)

- **REJECTED:** a standalone `review_rag_design` tool — the contract block delivers the behavior at near-zero surface area.
- **PUSHED OUT:** caution-tier trigger lexicons — never enter the corpus. When needed, the design emits a capability requirement ("risk-condition detection with domain-appropriate triggers, caution/abstain behavior, trigger-list provenance") and the calling LLM resolves and validates a trigger pack via `validate_component_artifact`. No code change required now; the existing capability mechanism already supports it.
- Benchmark-suite changes live in the companion plan: `docs/superpowers/plans/2026-07-15-converged-lessons-benchmarks.md` (RAG_Benchmarks repo).
