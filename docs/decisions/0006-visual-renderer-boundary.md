# ADR-0006: Keep planning on the MCP server and interaction in the companion renderer

- Status: Accepted
- Date: 2026-07-11
- Scope: MCP server, renderer contract, companion interface, privacy, and portability

## Context

The MCP server is a public, unauthenticated, stateless, read-only decision service. The companion interface needs responsive layout, keyboard navigation, animation controls, view switching, and detail panels. Moving browser concerns into the MCP contract would couple the server to one UI. Moving planning into React would duplicate domain logic and could display a design different from the server recommendation.

## Decision

The MCP server owns workload normalization, selection, blueprint and evaluation generation, semantic visual models, walkthrough steps, safe alternatives, comparisons, deterministic ordering, validation, and text-safe fallbacks.

The companion renderer owns layout, viewport adaptation, theme, icons, accessible interaction, animation timing, stage controls, focus, and local export. It renders server-provided node, edge, group, step, alternative, comparison, configuration, and provenance semantics without reconstructing planner decisions.

The server will not persist workloads, visual plans, queries, or documents. The renderer must not place sensitive workload details in public or shareable URLs. A future share or export action is an explicit client-side concern. Binary SVG or raster snapshots are optional renderer products and are not part of the v0.3 server contract.

## Consequences

- Contract fixtures can drive renderer development without importing server internals.
- The server remains provider-neutral, stateless, read-only, and usable by clients without a browser.
- Accessibility and responsive behavior are renderer acceptance criteria, while equivalent ordered text remains a server output.
- Unknown optional presentation hints degrade gracefully; unknown required semantics require an explicit compatibility response.
