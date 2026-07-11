# ADR-0001: Compose RAG architectures from layers

- Status: Accepted
- Date: 2026-07-10
- Scope: v0.2 architecture recommendation and implementation blueprint

## Context

The v0.1 engine ranks each RAG pattern as if permission enforcement, freshness, hybrid retrieval, parent-child context, caching, and orchestration were mutually exclusive architectures. Real systems commonly need several of these responsibilities at once. Ranking a security or freshness pattern against a retrieval pattern can also displace a mandatory behavior with an unrelated higher-scoring candidate.

The v0.2 contract must return one coherent design, make component responsibilities explicit, and trace downstream recommendations to selected components.

## Decision

The decision engine will compose an architecture graph in this order:

1. Mandatory controls: authorization, tenant isolation, residency, locality, audit, freshness, and deletion.
2. Retrieval foundation: dense, lexical, hybrid, structured, graph, multimodal, or federated retrieval.
3. Context construction: chunking, parent-child expansion, table/image handling, compression, and context budgeting.
4. Query-time enhancements: rewriting, routing, fusion, reranking, caching, and multi-hop orchestration.
5. Generation policy: citations, abstention, conflict handling, structured tools, and safety boundaries.
6. Operations: ingestion, evaluation, observability, deployment, recovery, and migration.

Components will declare their layer, responsibilities, prerequisites, compatibility, and conflicts. A plan may contain multiple compatible components but only one owner for a responsibility unless the relationship is explicitly a fallback or staged handoff.

The planner will return mandatory, recommended, optional, and rejected components. Every downstream chunking, retrieval, evaluation, and deployment recommendation will carry the source component or policy ID that introduced it.

## Consequences

- Existing RAG pattern entries must be classified as foundations, controls, enhancements, orchestration strategies, or documented combinations.
- Mandatory controls are selected before retrieval candidates are ranked.
- The selected graph, rather than every hard-fit candidate, becomes the source of derived plans.
- Compatibility and conflict data become validated knowledge references.
- Existing v0.1 tools can still render a primary pattern for compatibility, but the v0.2 implementation blueprint is the authoritative model.
