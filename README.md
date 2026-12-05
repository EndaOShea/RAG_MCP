# RAG Decision MCP

A Docker-first MCP server that gives agents structured, explainable guidance for building RAG systems. Users describe what their application should retrieve in ordinary language; the MCP infers task intent and returns versioned component-capability requirements without asking users to choose model families or infrastructure internals. It is designed for VPS deployment behind a reverse proxy and uses a curated local knowledge base rather than live scraping or runtime LLM calls.

The goal is to answer engineering questions like:

- Which RAG architecture should I build for this workload?
- How should I chunk PDFs, tables, images, code, pages, and paragraphs?
- What retrieval strategy, vector database, embedding approach, and evaluation setup fit this scale?
- Why should I avoid a more complex pattern like GraphRAG for this case?

## Connect an MCP Client

The server is hosted and public at `https://rag-mcp.cora-branch.com/mcp`. It is read-only
and requires no API key or token. This is an [MCP](https://modelcontextprotocol.io) server,
an open standard, so one URL works across tools.

Check it's up:

```sh
curl https://rag-mcp.cora-branch.com/healthz     # {"ok":true}
curl https://rag-mcp.cora-branch.com/version     # app + knowledge version
curl https://rag-mcp.cora-branch.com/info        # usage, format, examples, tool guide
curl https://rag-mcp.cora-branch.com/analytics   # aggregate MCP tool-call counts
```

Then add it to your preferred client:

**Claude Code:**
```bash
claude mcp add --transport http --scope user rag-mcp https://rag-mcp.cora-branch.com/mcp
```

**Gemini CLI:**
```bash
gemini mcp add rag-mcp -t http -s user https://rag-mcp.cora-branch.com/mcp
```

**OpenAI Codex CLI:**
```bash
codex mcp add rag-mcp --url https://rag-mcp.cora-branch.com/mcp
```

No installs, no dependencies — all three use the same URL, protocol, and tools. To run
your own instance instead, see [Run With Docker](#run-with-docker) and
[VPS Deployment](#vps-deployment) below.

After connecting, call `rag_mcp_info` with no arguments. The server also advertises this
as its initialization instruction, so MCP clients can direct an LLM to the guide before
it constructs a workload. The guide explains which tool to call, the typed requirement
format, minimum inputs, all workload field groups, page-distribution fields, complete
examples, common mistakes, the recommended workflow, and operational limits.

## What It Contains

The knowledge base is versioned by the manifest in `data/knowledge.json`. Each top-level section lives in its own file under `data/knowledge/` and is validated with Zod schemas in `schemas/knowledge.ts`.

Current sections:

- `data/knowledge/rag-patterns/basic.json` and `data/knowledge/rag-patterns/advanced.json`: 28 architectures including naive, hybrid, GraphRAG, multimodal, long-context, contextual-retrieval, conversational, SQL/structured, multi-hop, speculative, RAG Fusion, adaptive, federated, self-checking, cache-aware, agentic-search, visual-document, full-context, agent-memory, and deep-research RAG.
- `data/knowledge/chunking-strategies.json`: chunking approaches such as recursive, parent-child, semantic, late, layout-aware, propositional, page-based, table-aware, image-aware, sentence-window, document-aware, and LLM-driven chunking.
- `data/knowledge/processors/documents.json` and `data/knowledge/processors/structured.json`: processing guidance for 21 source formats, including PDFs and scans; HTML/Markdown; spreadsheets and CSV; codebases and Jupyter notebooks; email, tickets, and chat; API JSON and XML; slide decks, wikis, and logs; audio, video, and image documents; and academic, legal, and financial reports.
- `data/knowledge/retrieval-methods.json`: 33 techniques including BM25, learned sparse retrieval, dense vectors, reranking, RRF, metadata filtering, semantic caching, fielded search, temporal retrieval, graph traversal, DRIFT search, late interaction, page-image retrieval, agentic file search, structured query generation, hypothetical question indexing, self-query, auto-merging, contextual compression, step-back retrieval, query expansion, ensemble retrieval, small-to-big retrieval, listwise reranking, active retrieval, and retrieval and generator fine-tuning.
- `data/knowledge/embedding-options.json`: embedding model families by modality, locality, multilingual support, operational cautions, Matryoshka representations, quantization, hosted large-model APIs, late-interaction multi-vector models, open-weight LLM-based models, and unified multimodal and visual-document models.
- `data/knowledge/vector-databases.json`: 34 vector stores and managed retrieval services—including FAISS, Qdrant, pgvector, Pinecone, Redis, MongoDB Atlas Vector Search, Azure AI Search, Vespa, turbopuffer, sqlite-vec, Typesense, SingleStore, ClickHouse, Amazon S3 Vectors, Amazon Bedrock Knowledge Bases, Vertex AI, Databricks, Snowflake Cortex Search, Neo4j, Oracle, Cloudflare Vectorize, Couchbase, MariaDB, OpenAI vector stores, Azure Cosmos DB, SQL Server and Azure SQL, ParadeDB, Meilisearch, and VectorChord—compared by deployment, filtering, hybrid retrieval, indexing, and operational tradeoffs, with optional reviewed fields for multi-vector support, built-in inference, filtered-search strategy, storage tier, licence, and edition-gated features.
- `data/knowledge/evaluation-metrics.json`: 38 metrics covering retrieval quality (Recall@K, Precision@K, MRR, nDCG, MAP, hit rate, and context quality), answer quality (faithfulness, groundedness, relevance, correctness, nugget recall, and context utilization), citation coverage, precision, and recall, abstention, over-refusal and negative rejection, noise robustness, judge-human agreement, attack success rate, latency, time to first token, timeouts, throughput, cost, tokens and cache hits, agent steps and tool calls, freshness and deletion lag, and permission leakage and ACL sync lag.
- `data/knowledge/scale-bands.json`: seven architecture and infrastructure defaults for a single document, tiny local and offline-local deployments, small business, mid-market, large enterprise, and web-scale corpora.
- `data/knowledge/modality-guides.json`: nine modality guides for images, tables, pages/paragraphs, audio/video, structured records, code, mathematical formulas, charts/diagrams, and time series.
- `data/knowledge/vocabularies.json`: canonical file types, modalities, content traits, query types, constraints, and deployment targets with reviewed aliases for deterministic input normalization.
- `data/knowledge/architecture-components.json` and `data/knowledge/architecture-pattern-classifications.json`: 36 typed architecture components with their layers, responsibilities, pattern classifications, compatibility relationships, and traceable chunking/retrieval contributions used by the compositional planner.
- `data/knowledge/task-intent-profiles.json`: versioned ordinary-language signals, task-specific component capabilities, and unsuitable implementation families for fact lookup, semantic similarity, counterarguments, claim verification, exact identifiers, multi-hop relationships, conversational follow-ups, and cross-document synthesis.
- `data/knowledge/problem-guides.json`: 28 symptom-driven diagnostics for hallucinations, retrieval and chunk-boundary misses, long-context failures, multilingual retrieval, embedding drift, source conflicts, indirect prompt injection, numeric aggregation, multi-hop reasoning, stale answers, permissions, latency, cost, citation quality, over-retrieval noise, corpus poisoning, sensitive-data leakage, a missing evaluation set, parsing and OCR errors, filtered-search recall collapse, runaway agent loops, conversational drift, and over-refusal. Guide `metrics` reference evaluation-metric IDs wherever a catalog entry exists. Each guide also carries everyday phrasings in `src/core/problem-guides.ts`, so a plain description such as "the bot is slow" or "answers cite the wrong document" reaches the right guide.
- `data/knowledge/decision-rules.json`: 35 deterministic recommendation rules with explicit `all`, `any`, and `none` conditions that connect workload traits—such as multimodal, conversational, SQL/structured, long-context, and multi-hop requirements—to RAG patterns and required extras.

Runtime behavior is read-only and deterministic.

The server keeps privacy-preserving aggregate usage counts. Each accepted JSON-RPC
`tools/call` message counts as one use; tool discovery, health checks, session setup,
and analytics reads do not count. Only UTC day buckets and an all-time total are
persisted—never IP addresses, sessions, tool names, arguments, workload descriptions,
queries, or documents.

The v0.2 compositional selection thresholds, scoring weights, tie-breaking order, and confidence calculation are documented in [`docs/planner-policy-v0.2.md`](docs/planner-policy-v0.2.md).

## Visual Guidance

The additive v0.3 visual-guidance release is implemented. The renderer-neutral schema and generator produce deterministic system, ingestion, query, deployment, lifecycle, and validation views; conditional normal, control, lifecycle, and failure walkthroughs; and up to four complete architecture options with structural comparisons. Every displayed option is composed and revalidated against the same hard requirements, and mandatory controls remain invariant across alternatives. Text-safe Mermaid diagrams and ordered plain-text walkthroughs provide bounded, deterministic fallbacks for clients without an interactive renderer; see [Visual rendering and text fallbacks](docs/visual-rendering-v0.3.md).

The additive public `visualize_rag_implementation` MCP tool accepts the existing typed workload plus view, scenario, alternative, and detail controls. Its tool contract is `0.3` and its nested visualization schema is `0.1`. Existing v0.1/v0.2 contracts remain unchanged; see [the v0.3 migration guide](docs/migration-v0.3.md).

A compact representative call is:

```json
{
  "workload": {
    "corpus": { "documentCount": { "strength": "required", "value": 5000 } },
    "security": { "aclStrategy": { "strength": "required", "value": "none" } }
  },
  "views": ["system", "query"],
  "scenarios": ["normal-query"],
  "alternatives": { "max": 2 },
  "detailLevel": "compact"
}
```

By default the response omits the per-alternative structural graphs and the
structural comparisons — the two largest sections, ~85% of a typical
payload. Opt back in with `includeGraphs: true` and/or
`includeComparisons: true`; opted-in comparisons are differences-only, with
an `invariantCount` per comparison replacing the elided "unchanged"
records. Omitted sections are named in `omissions.optionalDetail`. The tool
contract version is `0.4`.

The companion `RagArchitectureViewer` in the sibling `RL-Interactive-Labs` repository renders the published contract fixtures with focused SVG views, walkthrough playback, option switching, structural comparisons, accessible textual equivalents, keyboard controls, reduced-motion behavior, and responsive layouts. It consumes server-authored semantics and does not recreate planner decisions in the browser.

Visual guidance remains stateless and read-only. It is explicitly labelled as unvalidated architectural guidance, exposes planner confidence and information-gain questions, and never claims that qualitative targets are measured results. Mermaid output uses fixed syntax, inert text escaping, safe machine IDs, and hard size limits. Because `/mcp` is public, minimize sensitive workload details before sending them; the server does not store workloads or provide server-side sharing/export URLs.

See the [renderer contract and fixtures](docs/visual-guidance-contract.md), [v0.3 implementation plan](docs/superpowers/plans/2026-07-11-rag-visual-guidance-v0.3-implementation-plan.md), [controlled vocabulary](docs/visual-guidance-vocabulary.md), and [visual-guidance ADRs](docs/decisions/README.md) for the active contract and design boundaries. Maintainers can refresh the checked-in renderer fixtures with `npm run generate:visual-fixtures`; fixture freshness is also enforced by `npm test`.

## MCP Tools

- `rag_mcp_info`: zero-input bootstrap guide for humans and LLM callers. Call it first
  to learn the correct `{ strength, value }` requirement syntax, minimum information,
  tool-selection rules, implementation-resolution responsibilities, question template,
  page-aware examples, and common mistakes.
  Its `structuredContent` is the same schema `0.1` guide returned as JSON by `GET /info`.

### Calling-LLM implementation resolution

Provider-neutral recommendations are actionable architecture decisions, not permission
to leave an existing component unchanged. When any recommendation-bearing tool returns
a capability, family, pattern, or strategy without an exact deployable artifact, the
calling LLM must research current candidates from authoritative primary sources, enforce
all required workload constraints, select the best-supported concrete implementation,
and pin its version, revision, configuration, preprocessing, and request contract before
evaluation or deployment.

The caller records the abstract recommendation, concrete artifact, sources and research
date, hard-constraint checks, alternatives and rejection reasons, licensing and resource
implications, and the complete reproducibility configuration. The selection is frozen
before outcomes are observed. External research may refine implementation but may not
weaken a hard requirement or change the MCP-selected architecture layer. This policy
applies to embedding models, rerankers, retrievers, fusion and chunking implementations,
parsers, vector stores, generation models, caches, orchestration, evaluation tooling,
and operational components. The optional provider catalog is useful evidence, not a
completeness boundary.

The additive v0.3 tool returns a compact text summary plus its separately versioned visual `structuredContent` envelope:

- `visualize_rag_implementation`: visual guidance with selected structured views, deployable alternatives, structural comparisons, walkthroughs, deterministic Mermaid, plain-text fallbacks, and explicit omission metadata. Compact mode defaults to system/query views, the normal walkthrough, and at most two alternatives; full mode defaults to all views and applicable scenarios.

The v0.2 tools return LLM-readable text plus MCP `structuredContent` in a common envelope containing `schemaVersion`, `knowledgeVersion`, `applicationVersion`, and `result`. Every response carries a compact `implementationResolution` reference rather than repeating the full behavioral contracts inline; fetch the contracts once per session with `get_rag_section({ section: "behavioralContracts" })` or from the `rag_mcp_info` guide. Focused selectors keep the text compact; `design_rag_implementation` returns an extensive implementation rationale:

- `analyze_rag_specification`: normalize the full workload, infer typed intent from ordinary-language `task.description` and `task.examples`, and return unknowns, contradictions, assumptions, or a short behavior-level clarification question. Each intent is scored by its strongest matching phrase, so one specific signal such as "counterargument" or "part number" outranks several generic fact-lookup phrases; ordinary descriptions such as "Answer customer questions about our product manual" or "How do I reset the device?" are read as fact lookups. When `design_rag_implementation` cannot proceed, its error names each blocking question and the fields that answer it. When a metadata-filter ACL co-occurs with compliance signals it adds a non-blocking `acl-complexity` clarification. It also returns `feasibilityWarnings`: targets that are consistent with each other but hard or impossible to meet or to demonstrate. Each warning gives the finding in the workload's own numbers, its basis, a suggestion, and a citation, and none of them blocks a design. They cover a latency budget under one second with no `streamingFirstTokenMs` (answers are generated one token at a time), requests in flight at peak by Little's law (peak QPS × latency, against `peakConcurrency` when stated), the evaluation-set size a quality target of 0.97 or more needs by the rule of three (3 ÷ failure rate; a target of 1, or a permission leakage rate of 0, cannot be shown by testing), a recovery time longer than the availability target's yearly downtime budget, and freshness or deletion targets under a minute, which scheduled re-indexing cannot meet. `design_rag_implementation` returns the same warnings in `feasibilityWarnings` and lists them in its summary. A daily query count above what the stated peak allows is a contradiction.
- `design_rag_implementation`: compose mandatory controls and a retrieval foundation, then return `result.capabilitySelection` schema `1.0` for all processing, storage, retrieval, generation, judging, and operational components. It also traces supplied requirements to each major decision, explains why it won, derives numerical defaults, compares viable and incompatible alternatives, and returns the complete structured blueprint and system selections. Every structured capability requirement is also rendered in the human-readable explanation. The response adds a compact `designReview` block with a seven-item adversarial rubric, emits `metadataPrerequisites` (authority-status, applicability-window, party-or-entity-roles, supersession-links) for claim-verification intents, and accepts `capabilityComponents: ["reranker", …]` to return full requirements only for the named components while the rest are summarized under `capabilitySelection.omittedComponents`. An optional `include: ["architecture", …]` input returns only the named result sections (dropped ones are listed in `omittedSections`) to keep responses small; at full detail the human-readable summary always covers the complete design. The response is compact by default: every decision and its reason in about 24,000 characters instead of 177,000 for a typical workload. The structured result keeps component choices, reasons, foundation scores, request stages, and top selections, the summary keeps its decision sections, and `omittedDetail` names what was left out. Pass `detailLevel: "full"` for all supporting detail; see [the v0.7 migration guide](docs/migration-v0.7.md).
- `validate_component_artifact`: validate one researched artifact against a returned component requirement. Task objective and primary-source capability evidence are hard gates before language, hardware, benchmark performance, popularity, or convenience. `no-suitable-artifact-found` is valid.

Workload scale can be supplied as documents, total pages, estimated chunks, or tokens.
For mixed document sizes, provide `minimumPagesPerDocument`, `averagePagesPerDocument`,
`p95PagesPerDocument`, and `maximumPagesPerDocument` plus `totalPageCount` when known.
Page volume drives storage and index capacity; document boundaries separately drive
authorization/version fan-out, updates, failure isolation, and retrieval diversity.
- `recommend_retrieval_stack`: return selected retrieval IDs, brief evidence, source components, and confidence.
- `recommend_ingestion_pipeline`: return the ingestion DAG, record contracts, indexes, gates, and open decisions.
- `recommend_chunking_configuration`, `recommend_embedding_configuration`, and `recommend_vector_store`: focused configuration selectors with typed inputs. Cost affects the vector-store and embedding rankings only when the workload states medium or high cost sensitivity, and privacy affects the embedding ranking only when the workload has a local or privacy requirement, so an unstated preference does not favour local options. When several languages are required, embedding families with full multilingual support rank above those with partial support. `recommend_vector_store` treats a store offered only as a managed service as able to scale out, lowers stores that filter after the vector search when filters are selective (more than 100 tenants or under 5% of vectors), gives half credit for partial support of a preferred capability, names stores that share the top score in `tieNote` and orders them by how well established their catalog facts are (reviewed confidence, then fewest unknown capabilities) rather than by a fixed list, lists in `separatingInputs` the unstated inputs on which the tied stores' reviewed facts differ, so stating one would narrow the tie, and lists eligible stores beyond the first five in `otherEligible`; `multiVector: "required"` excludes stores without reviewed multi-vector support, and `deploymentPreferred` raises stores offering a preferred deployment without excluding the rest. `recommend_chunking_configuration` caps chunk and parent sizes at `averageDocumentTokens` so short documents are indexed whole, favours parent-child chunking when the average document is over 8,000 tokens (or the longest over 20,000), and accepts `contentTraits` and inverts to a structure-first strategy when a `structural-units` trait (clause/statute/regulation-structured corpora) is present.
- `build_rag_evaluation_plan`: return explicit gates, monitors, representative slices, experiments, and cadence, including polarity-specific retrieval gates and a `cross-language-directions` test slice for claim-verification workloads.

The v0.5 additions preserve the existing v0.2 envelope and are documented in [the v0.5 migration guide](docs/migration-v0.5.md) and [capability-selection contract](docs/capability-selection-v1.md). Application v0.6 keeps the same envelope but replaces the inline `implementationResolution` with a compact contract reference and adds a `designReview` block, `metadataPrerequisites`, and `capabilitySelection.omittedComponents`; see [the v0.6 migration guide](docs/migration-v0.6.md). Existing clients may ignore the additive fields; artifact-resolving callers should adopt them.

Within the end-to-end design, vector-store hybrid-search support is derived from the
actual composed retrieval plan. A plan that combines BM25, dense-vector retrieval,
and reciprocal-rank fusion therefore requires hybrid-search support even when another
component, such as multimodal retrieval, is the named foundation. The generated
request-time blueprint exposes the lexical and dense branches plus their fusion stage
in one contiguous ordered path.

The planner chooses among ten retrieval foundations. Besides the indexed foundations
(dense, hybrid, graph, late-interaction, multimodal, structured, and federated), it can
select page-image retrieval for scanned or slide pages, full-context prompting for a
small stable corpus that is shown to fit one prompt, and agentic search over source
files. Full-context prompting and agentic search build no chunk or embedding index, so
a design based on either one omits the chunking, embedding, and vector-store selections
and says why. The `agent-memory` and `deep-research` content traits add the matching
memory and research components to whichever foundation is selected. In the same way the
`synthesis` trait adds a summary hierarchy (RAPTOR), `self_checking` adds evidence
critique (Self-RAG), `parallel-evidence` adds speculative drafting, and
`agentic-workflow` adds agentic orchestration. A component is rejected, with the reason
returned, when it conflicts with a selected component or falls outside its reviewed
scale.

Under a strict latency requirement (a required `low_latency` constraint or a required
p95 of 500 ms or less), every enhancement whose pattern is rated high latency is
rejected: corrective retrieval, multi-hop orchestration, agentic orchestration, evidence
critique, and deep research. The abstention policy is still selected when the workload
asks for abstention. The design summary lists each rejected component and its reason
under "Components considered and not selected".

The tools below are the v0.1 knowledge-exploration surface. The five superseded v0.1 recommenders (`recommend_rag_architecture`, `recommend_chunking`, `recommend_embedding_model_type`, `recommend_vector_database`, `rag_evaluation_plan`) were removed in v0.4.0; their replacements are the v0.2 tools above — see [`docs/migration-v0.2.md`](docs/migration-v0.2.md).

- `compare_rag_patterns`: compare selected RAG patterns or all known patterns, including strengths, weaknesses, and qualitative cost profiles.
- `get_rag_pattern`: fetch one full RAG pattern entry.
- `document_processing_guide`: parsing and metadata guidance by document format; accepts canonical file-type IDs and reviewed aliases such as `xlsx`, `.md` and `.eml`; formats that match no processor are listed in `unmatchedFormats`, with a suggested file type when one is close.
- `retrieval_improvement_plan`: diagnose symptoms like hallucinations, poor retrieval, and table misses from either canonical guide IDs or natural-language descriptions; a description matches a guide by its ID, a reviewed everyday phrasing, or a distinctive word from the guide's own name or symptom, with plurals and word forms such as cite/citation treated alike. Words shared by several guides, such as "answer" or "retrieval", do not decide a match. Unrelated descriptions return no guide instead of a weak match, and are listed in `unmatchedSymptoms`.
- `compare_vector_databases`: compare vector DB deployment, filtering, hybrid search, indexing, and operations fit.
- `ingestion_pipeline_guide`: combine processor, chunking, retrieval, and evaluation guidance for a source mix; format inputs use the same reviewed alias normalization as `document_processing_guide`.
- `search_rag_knowledge`: keyword/filter search across all curated sections. Words match after light stemming ("fine-tune" matches "fine-tuning"); a match in an entry's ID or name counts more than one in its summary or body, rare words count more than common ones, and each ID is listed once.
- `get_rag_section`: fetch entries from a top-level section, or the `behavioralContracts` section for the full implementation-resolution and `designReview` contracts referenced compactly by every tool response.
- `list_rag_categories`: list section names, IDs, and knowledge version metadata.

## HTTP Endpoints

- `POST /mcp`: MCP Streamable HTTP endpoint.
- `GET /mcp`: session stream endpoint for clients that use SSE.
- `DELETE /mcp`: MCP session termination.
- `GET /healthz`: unauthenticated health check.
- `GET /version`: app version and knowledge version.
- `GET /info`: JSON version of the schema `0.1` MCP bootstrap and question-format guide,
  cached publicly for five minutes.
- `GET /analytics`: current UTC-day, rolling seven-day, and all-time MCP tool-call counts.

`/analytics` is limited to 5 requests per client per 60-second window. Responses include
`X-RateLimit-Limit` and `X-RateLimit-Remaining`; excess requests receive `429` and a
`Retry-After` header. nginx is the only public proxy, and the application trusts forwarded
client addresses only when they arrive from loopback.

MCP usage is independently limited to 30 `tools/call` invocations per client per
60-second window. Each tool invocation in a JSON-RPC batch consumes one unit. Session
initialization, tool discovery, health checks, version checks, and analytics reads do not
consume this allowance. Excess tool calls receive HTTP `429`, `Retry-After`, and JSON-RPC
error code `-32029`; rejected calls are not included in analytics.

Example response:

```json
{
  "schemaVersion": "0.1",
  "metric": "mcp_tool_calls",
  "timezone": "UTC",
  "daily": { "date": "2026-07-12", "count": 18 },
  "weekly": { "startDate": "2026-07-06", "endDate": "2026-07-12", "count": 91 },
  "total": 427,
  "lastUpdatedAt": "2026-07-12T17:00:00.000Z"
}
```

`/mcp` is public and unauthenticated. Clients only need:

```text
Accept: application/json, text/event-stream
```

This is a read-only server that returns curated, deterministic guidance and holds no
secrets, so `/mcp` is intentionally open — the same access model as the sibling
`llm-mcp.cora-branch.com`. Safety comes from the read-only surface plus the deployment
topology (the container publishes to `127.0.0.1` only; the host nginx reverse proxy is
the sole public entry), not from a bearer token.

## Diagram viewer

`visualize_rag_implementation` adds a `viewerUrl` to every Mermaid view when
`RAG_MCP_PUBLIC_BASE_URL` is set. Each URL opens `GET /viewer`, a self-contained
interactive diagram page (pan, zoom, minimap, lane color-coding, light/dark)
that renders entirely in the browser using the mermaid bundle served at the
versioned path `GET /vendor/mermaid-<version>.min.js` (the version is read
from the installed `mermaid` package at startup, so upgrades get a fresh,
cache-safe URL).

The diagram is carried in the URL fragment as `#z:<base64url(deflate-raw)>`.
Fragments are never transmitted in HTTP requests, so the server never sees,
logs, or stores diagram content — consistent with the analytics policy.
Oversized diagrams (URL beyond 32 KB) omit `viewerUrl` and note it in
`omissions.optionalDetail`.

## Configuration

Required:

```sh
PORT=4001
NODE_ENV=production
```

Optional:

```sh
ALLOWED_ORIGINS=https://rag-mcp.cora-branch.com
RAG_MCP_DATA_PATH=/app/data/knowledge.json
BUILD_HASH=<git-sha-or-release-id>
RAG_MCP_ANALYTICS_PATH=/app/state/usage.json
RAG_MCP_ANALYTICS_RATE_LIMIT_PER_MINUTE=5
RAG_MCP_TOOL_CALL_RATE_LIMIT_PER_MINUTE=30
```

If `ALLOWED_ORIGINS` is empty, origin checks are disabled (the default). Set it to lock
`/mcp` to specific browser origins as optional hardening; it does not affect
non-browser MCP clients.

`RAG_MCP_ANALYTICS_PATH` selects the aggregate counter file. Docker Compose configures
this automatically on the named `usage-data` volume so totals survive image rebuilds and
container replacement. Direct development runs default to `/tmp/rag-mcp-analytics.json`.

The two rate-limit environment variables must be positive integers. The application and
Docker Compose defaults are 5 analytics reads and 30 MCP tool calls per client per
60-second window; either value can be overridden through the corresponding variable.
Limits are enforced per forwarded client address in independent in-memory windows and
reset when the process restarts.

## Run With Docker

Build the image:

```sh
docker build -t rag-decision-mcp:local .
```

Run it (localhost-only publish, matching production):

```sh
docker run --rm -p 127.0.0.1:8083:4001 \
  -e NODE_ENV=production \
  -e PORT=4001 \
  rag-decision-mcp:local
```

Then reach it at `http://127.0.0.1:8083`.

Check health:

```sh
curl http://127.0.0.1:8083/healthz
```

Check version:

```sh
curl http://127.0.0.1:8083/version
```

Check the usage guide:

```sh
curl http://127.0.0.1:8083/info
```

## VPS Deployment

The container binds to `127.0.0.1:8083` only. The host's nginx reverse proxy is the sole
public entry and terminates TLS, matching the sibling `llm-mcp.cora-branch.com` deployment.
No secrets or `.env` are required for the default public read-only configuration.

Bring the container up (passing the git SHA so `GET /version` reports it):

```sh
BUILD_HASH=$(git rev-parse --short HEAD) docker compose up -d --build
```

`docker ps` should show the port as `127.0.0.1:8083->4001/tcp` and the status settle to
`(healthy)`. Nothing binds `0.0.0.0`. (`BUILD_HASH` is optional; it defaults to `dev`.)

Wire up the host reverse proxy and TLS (once per host):

```sh
# DNS: add an A record for rag-mcp.cora-branch.com -> the VPS IP
sudo cp nginx/rag-mcp.cora-branch.com.conf /etc/nginx/sites-available/rag-mcp.cora-branch.com.conf
sudo ln -s /etc/nginx/sites-available/rag-mcp.cora-branch.com.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d rag-mcp.cora-branch.com   # adds the 443 server block + cert
```

Verify:

```sh
curl https://rag-mcp.cora-branch.com/healthz     # {"ok":true}
```

The app container runs as a non-root user with a read-only root filesystem and a Docker
healthcheck. Only `/app/state` is writable through the named analytics volume.

## Development

Install dependencies:

```sh
npm install
```

Use Node 22.12 or newer.

Run checks:

```sh
npm run lint
npm run validate:data
npm test
```

Recommendations are also checked by human review. [`docs/scenario-review.md`](docs/scenario-review.md) shows the design the planner recommends for a set of realistic workloads; a reviewer records `approved` or `disputed` for each in `test/fixtures/scenario-reviews.json`, with their name, the date, and the outcome line they saw. Run `npm run generate:scenario-review` after changing a scenario, a verdict, or the planner. The tests fail when the document is out of date or when an approved outcome changes.

GitHub Actions runs the same three checks on every pull request and push to `main`. The linter is Biome, configured in `biome.json`; it checks code problems only and does not enforce formatting.

### Question benchmark

[`benchmark/questions.json`](benchmark/questions.json) holds 25 realistic questions a RAG builder would ask, across understanding, design, retrieval, chunking, embedding, vector stores, evaluation, knowledge search, troubleshooting, ingestion and visualization. Each question names the tool and arguments to call and the checks a sound answer must pass, with the reason for each check. `npm run benchmark` starts a server from this checkout and runs them; point it at a deployed server to test that instead:

```bash
npm run benchmark
npm run benchmark -- --url https://rag-mcp.cora-branch.com/mcp
npm run benchmark -- --only q05,q16 --verbose
```

`--dump <dir>` saves each raw response and `--report <file>` writes the results as JSON. Against a URL the runner pauses between calls to stay under the hosted limit of 30 tool calls a minute. It exits with status 1 when any check fails. Checks use a small path language (`result.recommendations[*].id`, `result.primary.id`, `$text` for the text content) with operators such as `equals`, `oneOf`, `includes`, `none`, `every`, `matches` and `lengthAtLeast`; see `scripts/run-benchmark.ts`. The benchmark is separate from `npm test`; when a change alters what a sound answer looks like, update the question's checks and its stated reason together.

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

Vendor facts drift fastest, so the vector-database catalog is reviewed every three months. This prints a
checklist of the entries last reviewed more than 90 days ago, with each recorded fact and its sources, and
exits non-zero while any are due (`VENDOR_REVIEW_AGE_DAYS` changes the window):

```sh
npm run report:vendor-review
```

For each entry, compare the facts with the vendor's current documentation, correct
`data/knowledge/vector-databases.json` where it differs, and set `lastReviewed` to the review date even when
nothing changed.

The `Vendor review` GitHub workflow runs this report on the first of each month and opens an issue titled
"Vendor review due" holding the checklist, or refreshes that issue if it is still open. It can also be started
by hand from the Actions tab. It only reports; it never changes the data.

When citation URLs change, run the separate network-dependent link-health check:

```sh
npm run report:links
```

Link health is intentionally excluded from ordinary builds and data validation so those
checks remain deterministic. See [`docs/evidence-policy.md`](docs/evidence-policy.md) for
the citation classifications and review cadence.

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

Costed sections must include a qualitative `costProfile` with `indexing`, `query`, `infra`, and `notes`; use `low`, `medium`, or `high`, never dollar figures. RAG patterns, chunking strategies, retrieval methods, embedding options, and vector databases are costed. Retrieval methods also need `traitTags`, and evaluation metrics need `concernTags`, because advisory selectors use those tags instead of hardcoded ID lists.

The decision rules are reference data: no MCP tool evaluates them, and the planner produces every recommendation. `test/rule-planner-agreement.test.ts` checks each rule against the planner and fails when they drift apart; intended differences are listed, with reasons, in `test/fixtures/rule-planner-divergences.ts`.

The `ingestion_pipeline_guide` tool advertises its `contentTraits` vocabulary from `data/knowledge/vocabularies.json`. When adding a trait there, make sure it is intentional because MCP clients will see it in the tool description. Every trait must be used by a decision rule or a retrieval method's `traitTags`, or data validation fails.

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
    "name": "design_rag_implementation",
    "arguments": {
      "workload": {
        "corpus": { "documentCount": { "strength": "context", "value": 500 } },
        "security": { "aclStrategy": { "strength": "required", "value": "none" } }
      }
    }
  }
}
```

Expected advisory output has `primary` set to Hybrid RAG and `alternatives` including Parent-Child RAG. The response also includes PDF parsing, page metadata, table extraction, BM25, dense retrieval, and optional reranking guidance. Architectures above their maximum scale or incompatible with hard constraints appear in `excluded`; patterns that merely target larger corpora stay eligible with a lower score.

## Project Layout

```text
benchmark/            Question benchmark (npm run benchmark)
data/                 Curated RAG knowledge base
nginx/                Host nginx reverse proxy vhost
schemas/              Zod schemas for knowledge entries
src/core/             Knowledge loading, rules, search, validation
src/tools/            MCP tool registration and responses
src/server.ts         HTTP server, auth, MCP transport
test/                 Node test runner coverage
Dockerfile            Production image
docker-compose.yml    VPS stack
```

## Security Notes

- `/mcp` is intentionally public and unauthenticated — the server is read-only, holds no
  secrets, and only returns curated guidance. Do not add secrets, user data, or write
  operations without also adding authentication.
- `/analytics` exposes aggregate tool-call counts only, is rate limited, and never persists
  client addresses or request content. Client addresses exist only in the in-memory one-minute
  rate-limit window.
- MCP `tools/call` requests are independently limited to 30 per client per minute;
  initialization and discovery remain available.
- Nothing binds `0.0.0.0`: the container publishes to `127.0.0.1:8083` only, and the host
  nginx reverse proxy is the single public entry.
- Put the service behind HTTPS (certbot on the host nginx vhost).
- Optionally set `ALLOWED_ORIGINS` to restrict browser origins.
- Rebuild and redeploy the image when the knowledge base changes.
# RAG_MCP
