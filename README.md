# RAG Decision MCP

A Docker-first MCP server that gives agents structured, explainable guidance for building RAG systems. It is designed for VPS deployment behind a reverse proxy and uses a curated local knowledge base rather than live scraping or runtime LLM calls.

The goal is to answer engineering questions like:

- Which RAG architecture should I build for this workload?
- How should I chunk PDFs, tables, images, code, pages, and paragraphs?
- What retrieval strategy, vector database, embedding approach, and evaluation setup fit this scale?
- Why should I avoid a more complex pattern like GraphRAG for this case?

## What It Contains

The knowledge base is versioned by the manifest in `data/knowledge.json`. Each top-level section lives in its own file under `data/knowledge/` and is validated with Zod schemas in `schemas/knowledge.ts`.

Current sections:

- `data/knowledge/rag-patterns/basic.json` and `data/knowledge/rag-patterns/advanced.json`: RAG architectures such as naive, hybrid, GraphRAG, adaptive, federated, self-checking, and cache-aware RAG.
- `data/knowledge/chunking-strategies.json`: chunking approaches such as recursive, parent-child, table-aware, image-aware, sentence-window, and document-aware chunking.
- `data/knowledge/processors/documents.json` and `data/knowledge/processors/structured.json`: processing guidance for PDFs, scanned documents, email/tickets, API JSON, slide decks, DOCX, wiki/workspace pages, logs, and chat transcripts.
- `data/knowledge/retrieval-methods.json`: retrieval techniques such as BM25, dense vectors, reranking, RRF, metadata filtering, semantic caching, fielded search, temporal retrieval, graph traversal, and late interaction.
- `data/knowledge/embedding-options.json`: embedding model families by modality, locality, multilingual support, and operational cautions.
- `data/knowledge/vector-databases.json`: vector store capabilities, deployment modes, and operational tradeoffs.
- `data/knowledge/evaluation-metrics.json`: retrieval, answer quality, citation, abstention, latency, cost, freshness, and permission-leakage metrics.
- `data/knowledge/scale-bands.json`: recommended architecture and infrastructure defaults by corpus scale.
- `data/knowledge/modality-guides.json`: modality guidance for images, tables, pages/paragraphs, audio/video, and structured records.
- `data/knowledge/problem-guides.json`: symptom-driven diagnostics for hallucinations, retrieval misses, stale answers, permissions, latency, cost, and citation quality.
- `data/knowledge/decision-rules.json`: deterministic recommendation rules that connect workload traits to RAG patterns and required extras.

Runtime behavior is read-only and deterministic.

## MCP Tools

- `recommend_rag_architecture`: ranked RAG recommendations with scores, reasons, warnings, required extras, chunking, and retrieval guidance.
- `compare_rag_patterns`: compare selected RAG patterns or all known patterns.
- `get_rag_pattern`: fetch one full RAG pattern entry.
- `recommend_chunking`: recommend chunking strategies for file/content traits.
- `document_processing_guide`: parsing and metadata guidance by document format.
- `retrieval_improvement_plan`: diagnose symptoms like hallucinations, poor retrieval, and table misses.
- `compare_vector_databases`: compare vector DB deployment, filtering, hybrid search, indexing, and operations fit.
- `recommend_embedding_model_type`: recommend embedding model families for modality, locality, multilingual, and cost constraints.
- `recommend_vector_database`: recommend vector DB options for scale, deployment, filtering, hybrid search, and quantization needs.
- `rag_evaluation_plan`: build an evaluation plan with quality, retrieval, latency, cost, freshness, and permission metrics.
- `ingestion_pipeline_guide`: combine processor, chunking, retrieval, and evaluation guidance for a source mix.
- `search_rag_knowledge`: keyword/filter search across all curated sections.
- `get_rag_section`: fetch entries from a top-level section.
- `list_rag_categories`: list section names, IDs, and knowledge version metadata.

## HTTP Endpoints

- `POST /mcp`: MCP Streamable HTTP endpoint.
- `GET /mcp`: session stream endpoint for clients that use SSE.
- `DELETE /mcp`: MCP session termination.
- `GET /healthz`: unauthenticated health check.
- `GET /version`: app version and knowledge version.

`/mcp` requires:

```text
Authorization: Bearer <RAG_MCP_TOKEN>
Accept: application/json, text/event-stream
```

## Configuration

Required in production:

```sh
RAG_MCP_TOKEN=replace-with-a-long-random-token
RAG_MCP_BASE_URL=https://rag.example.com
PORT=4001
NODE_ENV=production
```

Optional:

```sh
ALLOWED_ORIGINS=https://rag.example.com
RAG_MCP_DATA_PATH=/app/data/knowledge.json
BUILD_HASH=<git-sha-or-release-id>
```

If `ALLOWED_ORIGINS` is empty, origin checks are disabled. Bearer-token auth still applies to `/mcp`.

## Run With Docker

Build the image:

```sh
docker build -t rag-decision-mcp:local .
```

Run it:

```sh
docker run --rm -p 4001:4001 \
  -e NODE_ENV=production \
  -e PORT=4001 \
  -e RAG_MCP_TOKEN=change-me \
  -e RAG_MCP_BASE_URL=http://localhost:4001 \
  -e ALLOWED_ORIGINS=http://localhost:4001 \
  rag-decision-mcp:local
```

Check health:

```sh
curl http://localhost:4001/healthz
```

Check version:

```sh
curl http://localhost:4001/version
```

## VPS Deployment

Create a `.env` file on the VPS:

```sh
RAG_MCP_TOKEN=replace-with-a-long-random-token
RAG_MCP_BASE_URL=https://rag.example.com
RAG_MCP_HOST=rag.example.com
ALLOWED_ORIGINS=https://rag.example.com
```

Start the stack:

```sh
docker compose up -d --build
```

The compose stack includes:

- `rag-mcp`: the Node MCP server, bound internally on port `4001`.
- `caddy`: reverse proxy and TLS termination.

The app container is configured with a read-only filesystem and a Docker healthcheck.

## Development

Install dependencies:

```sh
npm install
```

Use Node 22 or newer.

Run checks:

```sh
npm run validate:data
npm test
```

Build:

```sh
npm run build
```

Run the TypeScript server directly during development:

```sh
npm run dev
```

Run locally without Docker:

```sh
NODE_ENV=production \
PORT=4001 \
RAG_MCP_TOKEN=change-me \
RAG_MCP_BASE_URL=http://localhost:4001 \
ALLOWED_ORIGINS=http://localhost:4001 \
npm start
```

## Maintaining The Knowledge Base

Edit the relevant section file in `data/knowledge/`. Keep `data/knowledge.json` as the manifest that points to those files. Manifest section entries may be either a single file path or an ordered list of file paths. Then run:

```sh
npm run validate:data
npm test
```

Check for stale entries:

```sh
npm run report:stale
```

Each curated entry should include citations, confidence, and `lastReviewed`. Updates should be reviewed and shipped by rebuilding the Docker image, not by mutating data at runtime.

### Adding Knowledge Entries

Use the existing section file that owns the concept:

- Add a new RAG architecture to `data/knowledge/rag-patterns/basic.json` or `data/knowledge/rag-patterns/advanced.json`.
- Add a new retriever to `data/knowledge/retrieval-methods.json`.
- Add a new source format to `data/knowledge/processors/documents.json` or `data/knowledge/processors/structured.json`.
- Add a new troubleshooting workflow to `data/knowledge/problem-guides.json`.
- Add a new metric to `data/knowledge/evaluation-metrics.json`.
- Add new deterministic recommendation behavior to `data/knowledge/decision-rules.json`.

Keep IDs lowercase and stable, using hyphenated IDs for ordinary entries and the source format name for document processors. RAG pattern fields that reference other entries must use real IDs:

```json
{
  "id": "example-rag",
  "recommendedChunking": ["document-aware", "parent-child"],
  "retrievalFit": ["metadata-filtered-retrieval", "reranker"]
}
```

Decision rules also reference existing RAG pattern IDs:

```json
{
  "id": "example-rule",
  "recommend": ["adaptive-rag"],
  "avoid": ["naive-rag"]
}
```

`npm run validate:data` and `npm test` both load the knowledge base and fail if references point at missing IDs.

## Example MCP Request

Initialize first with an MCP client. Then call:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "recommend_rag_architecture",
    "arguments": {
      "documentCount": 500,
      "fileTypes": ["pdf"],
      "businessCritical": true
    }
  }
}
```

Expected top recommendations for that shape are Hybrid RAG and Parent-Child RAG, with PDF parsing, page metadata, table extraction, BM25, dense retrieval, and optional reranking guidance.

## Project Layout

```text
data/                 Curated RAG knowledge base
deploy/caddy/         VPS reverse proxy config
schemas/              Zod schemas for knowledge entries
src/core/             Knowledge loading, rules, search, validation
src/tools/            MCP tool registration and responses
src/server.ts         HTTP server, auth, MCP transport
test/                 Node test runner coverage
Dockerfile            Production image
docker-compose.yml    VPS stack
```

## Security Notes

- Use a long random `RAG_MCP_TOKEN`.
- Put the service behind HTTPS.
- Keep `/mcp` private unless you add stronger auth and rate limiting.
- Do not commit `.env`.
- Rebuild and redeploy the image when the knowledge base changes.
# RAG_MCP
