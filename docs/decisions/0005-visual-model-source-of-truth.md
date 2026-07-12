# ADR-0005: Make structured visual guidance the source of truth

- Status: Accepted
- Date: 2026-07-11
- Scope: v0.3 visual-guidance contract, renderers, and versioning

## Context

The decision engine needs architecture diagrams, focused flows, walkthroughs, and comparisons. If Mermaid text or a browser-specific graph becomes authoritative, other clients must reverse-engineer semantics from labels, layout, or renderer directives. That would also allow textual, structured, and visual recommendations to diverge.

Existing v0.1 and v0.2 tools are already public contracts and cannot acquire required visualization fields without a breaking change.

## Decision

The server will produce a renderer-neutral structured visual model from the same normalized workload, architecture plan, implementation blueprint, and evaluation plan used for textual guidance. The structured model is authoritative. Mermaid and React are renderers of that model and must not select components, infer controls from labels, or introduce planner defaults.

The additive `visualize_rag_implementation` tool will use a v0.3 tool envelope and contain `visualizationSchemaVersion: "0.1"`. Application, knowledge-corpus, tool-envelope, and visualization-model versions remain separate fields with separate meanings. Existing v0.1 and v0.2 tool names, inputs, and outputs remain unchanged.

Stable semantic IDs and relationships are contractual. Layout hints are optional, renderer-neutral suggestions; pixel coordinates and renderer-specific markup are not authoritative server data. Mermaid output is a deterministic text-safe fallback derived from the validated structured result.

## Consequences

- A visual result must validate independently of MCP transport and any renderer.
- All views and walkthroughs must share one orchestration result rather than rerunning selection logic.
- Renderer snapshots may change without changing the semantic contract; semantic schema changes require explicit visualization-schema versioning.
- Clients can ignore unknown optional presentation hints, but must negotiate or reject unsupported required semantic kinds.
