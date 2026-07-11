# ADR-0004: Keep concrete provider examples in an optional catalog

- Status: Accepted
- Date: 2026-07-10
- Scope: embedding models, hosted services, vector stores, and other product-specific examples

## Context

Concrete model and provider examples help implementers turn a design into a starting configuration. They also change more frequently than architectural guidance, can become unavailable or renamed, and risk making a deterministic recommendation look like an endorsement. Keeping volatile product data in the core corpus would force the core knowledge version and review cadence to follow provider releases.

## Decision

The core corpus will contain provider-neutral capabilities, selection criteria, operational tradeoffs, and implementation contracts. Stable open standards and technology families may remain in core when they are necessary to explain interoperability or a capability boundary.

Concrete model, service, and provider examples will live in an optional versioned catalog with its own review timestamp and evidence. Catalog entries must declare capabilities, deployment and locality, licensing or service constraints, evidence, and provenance. The catalog may refine a core recommendation but may not weaken a hard requirement or change the selected architecture graph.

When the optional catalog is unavailable or stale, the planner will still return a complete provider-neutral blueprint and will say that concrete examples were not evaluated. Catalog results will identify their catalog version separately from the core knowledge and contract versions.

The existing v0.1 product entries remain available during migration. Moving or adapting them is implementation work for later phases and does not block the provider-neutral v0.2 workload and architecture contracts.

## Consequences

- Core schema work can proceed without choosing current commercial products.
- The optional catalog can be reviewed and released more frequently than the core corpus.
- Tests must prove that provider examples cannot override hard constraints.
- Documentation must distinguish a capability recommendation from a time-sensitive product example.
