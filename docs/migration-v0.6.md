# Migration to application v0.6

Application v0.6.0 is additive for existing MCP clients: the common recommendation envelope stays `schemaVersion: "0.2"`, and existing workload and `result` fields (`result.architecture`, `result.blueprint`, `result.selections`, `result.capabilitySelection`) remain present. The one shape change is to `result.implementationResolution`, described first below.

## Compact contract references replace the inline `implementationResolution`

Through v0.5, every v0.2 tool response carried the full behavioral policy inline on `result.implementationResolution`, including `requiredActions`, `prohibitedShortcuts`, `appliesTo`, and `resolutionRecord`. In v0.6 those responses instead carry a compact reference:

```json
"implementationResolution": {
  "id": "implementation-resolution",
  "schemaVersion": "0.1",
  "responsibility": "calling-llm",
  "rule": "Treat every selected capability, family, pattern, or strategy as an actionable implementation direction...",
  "fetch": "Fetch the full behavioral contracts once per session with get_rag_section({ section: \"behavioralContracts\" }); they are not repeated in every response."
}
```

The `id`, `schemaVersion`, `responsibility`, and `rule` keys identify the contract and state its obligation; `fetch` names how to retrieve the full text. Full contracts are no longer repeated in every response. Retrieve them once per session with either:

- `rag_mcp_info` (no arguments), or
- `get_rag_section({ section: "behavioralContracts" })`, which returns the full `implementationResolution` policy (`requiredActions`, `prohibitedShortcuts`, `appliesTo`, `resolutionRecord`) and the `designReview` contract.

Clients that previously read `implementationResolution.requiredActions` (or the other inline arrays) directly off a tool response must fetch the full contract once and cache it. The obligation is unchanged: resolve every abstract recommendation into a pinned concrete artifact, read every required capability and prohibition, enforce task objective before performance or convenience, validate primary-source evidence, and return no suitable artifact found rather than forcing a generic fallback.

## `designReview` compact block on `design_rag_implementation`

`design_rag_implementation.result` adds a `designReview` compact block alongside `implementationResolution`, using the same reference shape plus a `rubric`:

```json
"designReview": {
  "id": "design-review",
  "schemaVersion": "0.1",
  "responsibility": "calling-llm",
  "rule": "Before freezing a resolved design, adversarially review it against this rubric and record a finding or an explicit pass for every item.",
  "rubric": [ { "id": "over-prescription", "check": "..." }, ... ],
  "fetch": "Fetch the full behavioral contracts once per session with get_rag_section({ section: \"behavioralContracts\" }); they are not repeated in every response."
}
```

The rubric items ship inline so the review can be run from the design response; the accompanying `prohibitedShortcuts` are in the full `behavioralContracts` section.

## New optional response keys

- `metadataPrerequisites` appears on `design_rag_implementation.result` only when the inferred `primaryIntent` is `claim-verification`. It is a versioned contract (`schemaVersion: "0.1"`, `appliesToIntent: "claim-verification"`) listing ingestion-acquisition fields (`authority-status`, `applicability-window`, `party-or-entity-roles`, `supersession-links`) that verification depends on, each with a `purpose`, plus a `warning` that unavailable fields must be recorded as explicit gaps before evaluation. Absent for all other intents.
- `capabilitySelection.omittedComponents` appears on `design_rag_implementation.result` only when the request supplies the optional `capabilityComponents` input (an allowlist of components to return in full). Components outside the allowlist are summarized here as `{ component, required, requiredCapabilities }` instead of dropped, so callers keep the full component roster while receiving detailed requirements only for the requested subset. Absent when `capabilityComponents` is omitted (all components are returned inline), and also absent when the supplied allowlist matches no components — the response then falls back to the full unfiltered selection rather than an empty requirements list.
- `design_rag_implementation` also accepts an optional `include` input (`["architecture", "blueprint", "capabilitySelection", "selections"]`): only the named result sections are returned, dropped sections are listed under `result.omittedSections`, and contracts plus `metadataPrerequisites` are always included. Omit `include` for the full response. The human-readable summary always describes the complete design regardless of filtering.
- For `structural-units` corpora the architecture `chunkingPlan` now leads with a structure-native strategy (`parent-child`/`document-aware`), so the plan, the chunking selection, and the derived chunking experiment name the same primary strategy.

Old clients may ignore any new additive key. Clients that resolve exact artifacts should keep enforcing the resolution contract fetched from `behavioralContracts`.

- The application version changes to `0.6.0`.
