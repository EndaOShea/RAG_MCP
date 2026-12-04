# Migration to application v0.7

Application v0.7.0 changes one default. `design_rag_implementation` now returns the compact response unless the request asks for full detail. The common envelope stays `schemaVersion: "0.2"`, and no tool was added or removed.

## `design_rag_implementation` defaults to compact detail

Through v0.6 a design call returned every supporting detail: about 177,000 characters for a typical workload, of which 48,000 were summary text that largely restated the structured result. In v0.7 the same call returns about 24,000 characters.

To get the v0.6 response, pass `detailLevel: "full"`:

```json
{ "workload": { "...": "..." }, "detailLevel": "full" }
```

`detailLevel` accepts `"compact"` (the default) and `"full"`, the same values `visualize_rag_implementation` uses. It combines with the existing `include` and `capabilityComponents` inputs.

### What the compact response keeps

- `result.detailLevel` is `"compact"`. The field is absent at full detail.
- `result.architecture`: `selectedComponentIds`; the `mandatory`, `recommended`, `optional`, and `rejected` components with `id`, `name`, `layer`, and `reasons`; `chunkingPlan` and `retrievalPlan` as lists of IDs; `foundationCandidates` with `componentId`, `eligible`, `totalScore`, and `exclusionReasons`; and `confidence` with `score`, `level`, and `openQuestions`.
- `result.blueprint`: `retrievalStages` (`order`, `id`, `action`), `ingestionSteps` (IDs), `indexes` (`id`, `purpose`, `recordType`), and `openDecisions` (`id`, `question`, `impact`).
- `result.capabilitySelection`: `schemaVersion`, `primaryIntent`, `intentConfidence`, and `requirements` with `component`, `required`, and `requiredCapabilities`. Components named in `capabilityComponents` keep their full requirements, as before.
- `result.selections`: the primary `chunking` configuration, the top three `embedding` and `vectorStore` recommendations with scores, `vectorStore.excludedCount`, evaluation gate counts and experiment IDs, and `omissions`.
- `result.implementationResolution`, `result.designReview`, and `result.metadataPrerequisites` are unchanged.
- `result.omittedDetail` says what each section left out and how to fetch it.

### What it leaves out

Provenance, per-dimension foundation scores, triggering requirements and implementation consequences, the architecture graph, the ingestion DAG and record schemas, the authorization, freshness, generation, caching, observability, deployment, and lifecycle policies, preferred and prohibited capabilities, artifact resolution, vector-store capacity notes and excluded stores, and evaluation gates, thresholds, and test slices.

### Summary text

The compact summary keeps these sections word for word: Recommended implementation, Why this is the optimal eligible design, Selected configuration, Mandatory controls, Selected supporting components, Components considered and not selected, Request-time implementation path, Viable alternatives and why they ranked lower, Incompatible alternatives, and Confidence and validation. The remaining sections are replaced by one line naming them under "Omitted at compact detail".

## What clients need to do

- A client that reads only component choices, reasons, and top selections needs no change, apart from the renamed fields above (`foundationCandidates` instead of `candidateEvaluations`, plans as ID lists, and the flattened `blueprint` and `selections`).
- A client that reads any field listed under "What it leaves out", or that validates the full v0.6 shape, must pass `detailLevel: "full"`.
- The application version changes to `0.7.0`.
