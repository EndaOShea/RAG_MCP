# ADR-0008: Separate architectural walkthroughs from corpus-backed simulation

- Status: Accepted
- Date: 2026-07-11
- Scope: visual claims, walkthrough data, representative corpora, and future simulation

## Context

An architectural walkthrough can explain configured stages and failure behavior without executing a retrieval system. Visualized chunks, embedding projections, rankings, scores, latency, cost, or answer quality look empirical even when invented. The public MCP does not accept or persist a representative private corpus and therefore cannot honestly produce those observations.

## Decision

v0.3 walkthroughs show architectural control flow: active nodes and edges, configured inputs and outputs, policy decisions, fallbacks, and explicit outcomes. Values are labeled by provenance as requirements, knowledge guidance, policy defaults, or unresolved decisions.

The server will not display simulated chunks, embeddings, ranked documents, scores, latency, cost, or quality outcomes unless they were computed from caller-supplied representative data under a separately approved contract. Qualitative expectations remain guidance and must be paired with validation experiments when they justify added complexity.

Corpus-backed interactive simulation is deferred to a separate design. It must define bounded input, privacy and authentication, execution location, retention, measurement provenance, and clear labels for observed, configured, estimated, and illustrative values before implementation.

## Consequences

- A walkthrough demonstrates intended behavior, not production fitness.
- Normal and failure scenarios end in configured answer, abstention, typed failure, retry, or fallback outcomes without fabricated result quality.
- The public unauthenticated MCP remains free of document upload and persistence.
- Renderer copy and documentation must not imply that a diagram proves workload validation.
