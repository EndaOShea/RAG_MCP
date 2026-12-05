# Repository Guidelines

## Project Structure & Module Organization

This is a TypeScript MCP server for RAG decision guidance. Main source code lives in `src/`.

- `src/server.ts`: HTTP server and MCP Streamable HTTP transport for the public read-only endpoint.
- `src/core/analytics.ts`: aggregate-only MCP tool-call counting and bounded persistent UTC buckets.
- `src/core/info.ts`: MCP/HTTP bootstrap guide, workload format, examples, and tool-selection help.
- `src/core/feasibility.ts`: non-blocking feasibility warnings for targets that are hard or impossible to meet or demonstrate, each with its basis and a citation.
- `src/core/rate-limit.ts`: in-memory fixed-window limiting for the public analytics endpoint.
- `src/mcp.ts`: MCP server creation.
- `src/tools/`: v0.2, additive v0.3, and compatibility MCP tool registration plus response helpers.
- `src/core/`: knowledge loading, workload normalization, compositional planning, blueprint generation, selectors, search, and validation scripts.
- `src/core/visualization/`: renderer-neutral visual-guidance orchestration, six focused views, walkthrough generation, and option comparison.
- `schemas/`: Zod schemas for curated knowledge data, workloads, blueprints, and visual guidance.
- `data/knowledge.json`: versioned manifest for the curated RAG knowledge base.
- `data/knowledge/`: section files for architectures, rules, vocabularies, processors, retrieval, evaluation, and other curated guidance.
- `data/knowledge/task-intent-profiles.json`: versioned ordinary-language intent signals and component capability/prohibition policy.
- `schemas/capabilities.ts`: task-intent inference, component-specific capability requirements, candidate evidence, and compatibility schemas.
- `test/`: Node test runner tests.
- `nginx/`: host nginx reverse proxy vhost for VPS deployment.

Generated output goes to `dist/` and should not be edited directly.

## Build, Test, and Development Commands

- `npm install`: install dependencies.
- `npm run dev`: run the TypeScript server directly with `tsx` for local development.
- `npm run build`: compile TypeScript to `dist/`.
- `npm test`: build and run all tests in `dist/test/*.test.js`.
- `npm run validate:data`: build and validate `data/knowledge.json` against Zod schemas.
- `npm run lint`: run Biome's linter over `src`, `schemas`, `test`, and `scripts` (rules in `biome.json`; formatting is not enforced). Warnings fail the run.
- `npm run report:stale`: report entries whose `lastReviewed` date is too old.
- `npm run report:links`: perform the separate, network-dependent citation link-health check.
- `npm run report:vendor-review`: print the checklist of vector-database entries not reviewed in the last 90 days. `.github/workflows/vendor-review.yml` runs it monthly and opens or refreshes the "Vendor review due" issue.
- `npm start`: run the compiled server from `dist/src/server.js`.
- `npm run docker:build`: build the local Docker image.
- `npm run benchmark`: run the 25-question benchmark in `benchmark/questions.json` against a local server, or a deployed one with `-- --url <endpoint>/mcp`. Run it after changing recommendations, and against the live server after a deploy.

For VPS-style local execution, prefer Docker or Docker Compose.

## Coding Style & Naming Conventions

Use strict TypeScript with ES modules. Keep code readable and explicit.

- Use 2-space indentation.
- Target Node.js 22.12 or newer.
- Use `camelCase` for variables/functions and `PascalCase` for exported types/schemas.
- Name schema exports with a `Schema` suffix, for example `RagPatternSchema`.
- Keep MCP tools small and delegate logic to `src/core/`.
- Do not hand-edit `dist/`.

No formatter or linter is currently configured; keep edits consistent with existing files.

## Testing Guidelines

Tests use Node’s built-in test runner with `node:test` and `node:assert/strict`.

- Place tests in `test/`.
- Use `*.test.ts` naming.
- Add tests for schema changes, rule behavior, and search/category coverage.
- Keep `rag_mcp_info`, `GET /info`, the MCP initialization instruction, README configuration/deployment guidance, Docker Compose defaults, and their tests aligned whenever tools, minimum workload inputs, workload fields, examples, workflows, or operational limits change.
- Always run `npm run lint`, `npm run validate:data`, and `npm test` before finishing changes. GitHub Actions runs the same three on every pull request and push to `main` (`.github/workflows/ci.yml`).
- Run `npm run report:links` when citation URLs change; keep it separate from deterministic validation because it depends on network availability.

## Adding Knowledge Entries

Every curated entry needs `citations`, `confidence`, and `lastReviewed`. Costed sections also require a qualitative `costProfile` with `indexing`, `query`, `infra`, and `notes`; use only `low`, `medium`, or `high`, with no dollar figures. The costed sections are RAG patterns, chunking strategies, retrieval methods, embedding options, and vector databases.

Evaluation metrics require `concernTags`, and retrieval methods require `traitTags`; keep those tags aligned with the controlled vocabularies used by the advisory selectors. RAG pattern `recommendedChunking` and `retrievalFit` values, plus decision rule `recommend` and `avoid` values, must reference real existing IDs.

A RAG pattern is selectable by the planner only through an architecture component in `data/knowledge/architecture-components.json`; the pattern's classification names that component. Conflicts between components must be declared on both sides. A retrieval foundation that builds no chunk or embedding index must also be listed in `src/core/planner/foundations.ts` and must declare no chunking strategies.

`test/fixtures/review-scenarios.ts` holds realistic workloads whose recommendations a person reviews. `docs/scenario-review.md` is generated from them by `npm run generate:scenario-review`; regenerate it whenever a planner change alters an outcome, and read the diff. Verdicts live in `test/fixtures/scenario-reviews.json` and are recorded only by a human reviewer: never add, change, or carry forward an `approved` or `disputed` entry yourself. A verdict is tied to the outcome the reviewer saw, and the tests fail if an approved outcome changes.

The decision rules in `data/knowledge/decision-rules.json` are loaded and validated, but no MCP tool evaluates them; the planner in `src/core/planner/` produces every recommendation. `test/rule-planner-agreement.test.ts` turns each rule into a planner workload and fails when the two disagree. When you add or change a rule or a planner trigger, bring the other side in line, or record an intended difference in `test/fixtures/rule-planner-divergences.ts` with the reason. The planner must never select or offer a pattern that a matching rule says to avoid.

The `ingestion_pipeline_guide` tool advertises `contentTraits` from `data/knowledge/vocabularies.json`, and every trait there must be used by a decision rule or a retrieval method. Keep rule traits stable and deliberate. Architecture hard-fit filtering should only exclude true incompatibilities such as above-maximum scale, local-only conflicts, or declared content a specialised foundation cannot serve (structured retrieval over formats with no structured records, multimodal retrieval over text-only content); below-minimum scale is a soft penalty so required security, freshness, or governance patterns can still surface for small corpora.

## Commit & Pull Request Guidelines

This directory has no Git history, so no existing commit convention is available. Use concise imperative commits such as:

- `Add vector database guidance`
- `Fix MCP session handling`
- `Expand chunking strategy schema`

Pull requests should include a short summary, validation commands run, and any knowledge-base version changes. Link issues when available.

## Security & Configuration Tips

`/mcp` is public and unauthenticated by design — the MCP surface is read-only and holds no secrets. Keep it that way: do not add secrets, user data, or public mutation operations without also adding auth. Aggregate usage analytics may persist counts only; never persist IPs, sessions, tool names, arguments, workloads, or documents. Keep `/analytics` and MCP `tools/call` requests rate limited while leaving session initialization and discovery available. Never commit `.env`. The container binds `127.0.0.1:8083` only; the host nginx reverse proxy terminates TLS and is the sole public entry. Knowledge updates should be reviewed, validated, rebuilt into the Docker image, and redeployed rather than changed live on the VPS.
