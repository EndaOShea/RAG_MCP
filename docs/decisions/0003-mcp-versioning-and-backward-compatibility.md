# ADR-0003: Evolve MCP tools through additive versioning

- Status: Accepted
- Date: 2026-07-10
- Scope: MCP tool names, inputs, outputs, deprecation, and removal

## Context

The public MCP endpoint is unauthenticated and may have clients that depend on current tool names and JSON-shaped text responses. v0.2 needs narrower tools, structured outputs, missing-value diagnostics, and a compositional blueprint. Replacing existing tools in place would make the migration ambiguous and could break clients without a protocol-level signal.

## Decision

v0.2 will be additive:

- New focused tool names from the improvement plan will expose the v0.2 contracts.
- Existing v0.1 tool names will remain registered and return valid responses throughout the v0.2 and v0.3 release lines.
- Existing tools will become compatibility adapters over the new core where the old output can be represented faithfully.
- Additive optional fields may be introduced to legacy outputs. Existing fields will not change type or meaning during the compatibility window.
- v0.2 outputs will include `contractVersion` and `knowledgeVersion`; HTTP `/version` will continue to report the application and knowledge versions.
- Structured MCP output will be authoritative for v0.2 tools, with compact readable text retained for clients that primarily consume text.

Deprecations will be documented in tool descriptions, the README, and a migration guide. A deprecated v0.1 tool will not be removed before application version 0.4.0. Removal also requires at least one prior minor release that names the exact removal version.

Breaking changes to a v0.2 structured output require either a new tool name or a new major contract version; a knowledge-corpus update alone is not a contract change.

## Consequences

- Tool registration must support old and new surfaces at the same time.
- End-to-end tests must cover legacy wrappers as well as v0.2 structured outputs.
- Compatibility adapters may omit new concepts that have no honest v0.1 representation, but must not fabricate legacy values.
- The migration guide becomes a release requirement rather than optional documentation.
