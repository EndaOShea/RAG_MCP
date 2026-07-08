# Repository Guidelines

## Project Structure & Module Organization

This is a TypeScript MCP server for RAG decision guidance. Main source code lives in `src/`.

- `src/server.ts`: HTTP server, auth, and MCP Streamable HTTP transport.
- `src/mcp.ts`: MCP server creation.
- `src/tools/`: MCP tool registration and response helpers.
- `src/core/`: knowledge loading, deterministic rules, search, and validation scripts.
- `schemas/`: Zod schemas for curated knowledge data.
- `data/knowledge.json`: versioned, curated RAG knowledge base.
- `test/`: Node test runner tests.
- `deploy/caddy/`: VPS reverse proxy config.

Generated output goes to `dist/` and should not be edited directly.

## Build, Test, and Development Commands

- `npm install`: install dependencies.
- `npm run dev`: run the TypeScript server directly with `tsx` for local development.
- `npm run build`: compile TypeScript to `dist/`.
- `npm test`: build and run all tests in `dist/test/*.test.js`.
- `npm run validate:data`: build and validate `data/knowledge.json` against Zod schemas.
- `npm run report:stale`: report entries whose `lastReviewed` date is too old.
- `npm start`: run the compiled server from `dist/src/server.js`.
- `npm run docker:build`: build the local Docker image.

For VPS-style local execution, prefer Docker or Docker Compose.

## Coding Style & Naming Conventions

Use strict TypeScript with ES modules. Keep code readable and explicit.

- Use 2-space indentation.
- Target Node.js 22 or newer.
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
- Always run `npm run validate:data` and `npm test` before finishing changes.

## Commit & Pull Request Guidelines

This directory has no Git history, so no existing commit convention is available. Use concise imperative commits such as:

- `Add vector database guidance`
- `Fix MCP session handling`
- `Expand chunking strategy schema`

Pull requests should include a short summary, validation commands run, and any knowledge-base version changes. Link issues when available.

## Security & Configuration Tips

Never commit `.env` or real tokens. Production requires `RAG_MCP_TOKEN`. Keep `/mcp` behind HTTPS and a reverse proxy. Knowledge updates should be reviewed, validated, rebuilt into the Docker image, and redeployed rather than changed live on the VPS.
