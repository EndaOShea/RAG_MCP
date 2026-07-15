# Migration to application v0.5 and capability schema 1.0

Application v0.5.0 is additive for existing MCP clients.

- The common recommendation envelope remains `schemaVersion: "0.2"`.
- Existing workload fields and existing `result.architecture`, `result.blueprint`, `result.selections`, and `result.implementationResolution` fields remain present.
- `WorkloadSpecificationSchema` adds optional `task.description` and `task.examples` workload fields. Each uses the existing `{ strength, value }` syntax.
- `analyze_rag_specification.result` adds `taskIntentInference` and may add a blocking `task-intent` clarification when a supplied ordinary-language task is ambiguous.
- `design_rag_implementation.result` adds `capabilitySelection` with independent schema version `1.0`.
- The additive `validate_component_artifact` tool validates researched artifacts or accepts `no-suitable-artifact-found`.
- The knowledge version changes to `2026.07.15-capabilities-1`; application version changes to `0.5.0`.

Old clients may ignore the new additive result field. Clients that resolve exact artifacts should migrate to the new contract: read every required capability and prohibition, enforce task objective before performance or convenience, validate primary-source evidence, and pin the exact artifact version and revision before evaluation.

Clients must not translate an unresolved intent into generic topical relevance. Either ask the returned plain-language clarification or preserve the unresolved requirement.

See [Component-capability selection contract 1.0](capability-selection-v1.md) for complete examples.
