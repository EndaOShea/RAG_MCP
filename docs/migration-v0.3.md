# MCP migration from v0.2 to v0.3 visual guidance

v0.3 is additive. It introduces `visualize_rag_implementation` without changing the names, inputs, or structured output contracts of any v0.1 or v0.2 tool. Application `0.3.4` expands `design_rag_implementation` with requirement-to-decision traces, per-stage rationale, numerical chunk derivation, comparative embedding/vector-store scoring, and explicit provisional-selection language; it retains the 30-per-minute default MCP tool-call allowance introduced in 0.3.3. Clients should continue treating `structuredContent.result` as its machine-readable contract. The v0.1 compatibility tools remain scheduled for removal in **v1.0**, unchanged from the v0.2 migration policy.

## Version fields

The visual tool returns a short text summary and a strict `structuredContent` envelope with four independent versions:

```json
{
  "toolContractVersion": "0.3",
  "visualizationSchemaVersion": "0.1",
  "knowledgeVersion": "2026.07.15-capabilities-1",
  "applicationVersion": "0.3.4",
  "detailLevel": "compact",
  "guidance": {},
  "fallbacks": { "mermaid": [], "walkthroughs": [] },
  "omissions": {}
}
```

- `toolContractVersion` versions the MCP input and output envelope for `visualize_rag_implementation`.
- `visualizationSchemaVersion` versions the renderer-neutral graph, alternatives, comparisons, and walkthrough model.
- `knowledgeVersion` identifies the curated corpus used for the recommendation.
- `applicationVersion` identifies the deployed server build. It changes independently of the tool and visualization contracts.

Clients should validate the tool contract before reading the envelope and then negotiate the nested visualization schema separately. Mermaid and plain text are fallbacks derived from `guidance`; they are not authoritative contracts.

The `guidance.claimStatus` object is mandatory. It marks the result as unvalidated architectural guidance, distinguishes targets and qualitative estimates from measurements, exposes planner confidence and information-gain questions, and provides the disclaimer clients must display. Schema `0.1` always sets `measuredResultsPresent` to `false`.

The tool is stateless and read-only: workload specifications and visual plans are not persisted. Avoid sending secrets or unnecessarily sensitive workload descriptions to the public endpoint, and do not encode workload inputs into public/shareable URLs. Any share or export flow belongs in the client and must be an explicit user action.

## Inputs and response controls

The tool accepts the existing typed `workload` used by `design_rag_implementation`, plus:

- `views`: any unique subset of `system`, `ingestion`, `query`, `deployment`, `lifecycle`, and `validation`.
- `scenarios`: any unique subset of the declared visualization walkthrough scenarios. A supported scenario that does not apply to the workload is reported under `omissions.unavailableRequestedScenarios`.
- `alternatives.max`: one to four complete deployable options.
- `alternatives.roles`: requested deployable roles. The recommended option is always retained.
- `detailLevel`: `compact` or `full`.

Compact mode is the default. Unless overridden, it returns system and query views, the normal-query walkthrough, and at most two options. Its Mermaid and plain-text fallbacks use smaller character budgets. Full mode defaults to all six views and all applicable scenarios. Both modes use the same planner result, preserve hard requirements, and report omitted views, scenarios, alternatives, compacted diagrams, and truncated walkthrough text explicitly.

## Example

```json
{
  "name": "visualize_rag_implementation",
  "arguments": {
    "workload": {
      "corpus": { "documentCount": { "strength": "required", "value": 5000 } },
      "security": { "aclStrategy": { "strength": "required", "value": "none" } }
    },
    "views": ["system", "query"],
    "scenarios": ["normal-query", "retriever-timeout"],
    "alternatives": { "max": 2, "roles": ["simpler-baseline"] },
    "detailLevel": "compact"
  }
}
```

Clients that already consume v0.2 tools do not need to migrate unless they want visual guidance. Do not add visual fields to assumptions about the strict v0.2 envelopes; call the additive v0.3 tool instead.
