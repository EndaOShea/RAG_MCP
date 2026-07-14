# Architecture decision records

The decision-engine and visual-guidance contracts are governed by these accepted decisions:

- [ADR-0001: Compose RAG architectures from layers](0001-compositional-architecture-model.md)
- [ADR-0002: Separate hard requirements from preferences](0002-hard-constraints-and-preferences.md)
- [ADR-0003: Evolve MCP tools through additive versioning](0003-mcp-versioning-and-backward-compatibility.md)
- [ADR-0004: Keep concrete provider examples in an optional catalog](0004-optional-provider-catalog.md)
- [ADR-0005: Make structured visual guidance the source of truth](0005-visual-model-source-of-truth.md)
- [ADR-0006: Keep planning on the MCP server and interaction in the companion renderer](0006-visual-renderer-boundary.md)
- [ADR-0007: Display only complete alternatives that pass hard constraints](0007-constraint-safe-alternatives.md)
- [ADR-0008: Separate architectural walkthroughs from corpus-backed simulation](0008-guidance-versus-simulation.md)
- [ADR-0009: Calling LLMs resolve abstract recommendations into concrete implementations](0009-caller-resolves-concrete-implementations.md)

An ADR is immutable after acceptance except for typo fixes and clarifications that do not change the decision. A changed decision gets a new ADR that supersedes the old one.
