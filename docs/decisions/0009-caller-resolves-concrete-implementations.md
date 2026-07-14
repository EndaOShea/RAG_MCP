# ADR-0009: Calling LLMs resolve abstract recommendations into concrete implementations

- Status: Accepted
- Date: 2026-07-14
- Scope: all recommendation-bearing MCP tools and downstream implementation agents
- Extends: ADR-0004

## Context

The core knowledge intentionally recommends stable capabilities, technology
families, patterns, and strategies instead of attempting to maintain every
current model, product, library, and hosted service. ADR-0004 places concrete
provider examples in an optional, separately versioned catalog.

That boundary can be misread as an instruction to stop. A calling LLM may
receive a clear family recommendation, such as dedicated multilingual
embeddings, but retain the existing model because neither the core result nor
the optional catalog names one exact artifact. The resulting system then does
not implement the recommendation that was evaluated by the MCP.

The MCP cannot and should not enumerate every current implementation. The
calling LLM can research the current ecosystem at implementation time and must
be allowed to exercise bounded judgment within the MCP-selected architecture.

## Decision

Every selected capability, family, pattern, or strategy is actionable. When a
recommendation-bearing MCP result does not identify an exact deployable
artifact, the calling LLM is responsible for resolving it.

The calling LLM must:

1. research current candidates using authoritative primary sources;
2. eliminate candidates that violate required workload constraints;
3. select the best-supported concrete artifact using supplied preferences and
   context;
4. record the recommendation-to-artifact mapping and alternatives considered;
5. pin exact versions, revisions, configuration, preprocessing, and request
   contracts needed for reproduction;
6. freeze the selection before evaluation or deployment outcomes are observed.

This authority applies to embedding models, rerankers, retrievers, fusion and
chunking implementations, parsers, vector stores, generation models, caches,
orchestration, evaluation tooling, and operational components.

External research refines implementation, not architecture. It may not weaken
a hard requirement, remove a selected behavior without disclosure, or use
post-evaluation outcomes to substitute a more favorable artifact. The caller
must not retain an existing component solely because the MCP returned a
provider-neutral recommendation.

The optional provider catalog remains useful evidence and may provide a
concrete candidate. It is not a completeness boundary and its absence does not
make a provider-neutral recommendation non-actionable.

## Consequences

- Bootstrap and recommendation output must state the caller's resolution duty.
- Recommendation-bearing structured results expose a stable implementation
  resolution policy that downstream agents can inspect.
- Detailed designs explain that unresolved product names require research and
  pre-evaluation selection, not omission.
- Evaluation reports must distinguish the MCP recommendation from the concrete
  artifact selected by the calling LLM.
- Reproducibility records now include artifact versions, source evidence,
  constraints, configuration, alternatives, and selection timing.
