# Recommendation scenario review

Each scenario below is a realistic workload and the design the planner recommends for it. A person reviews each one and records whether the recommendation is right.

This file is generated. Do not edit it by hand:

1. Change scenarios in `test/fixtures/review-scenarios.ts` and verdicts in `test/fixtures/scenario-reviews.json`.
2. Run `npm run generate:scenario-review`.

A verdict has a `status` (`approved` or `disputed`), a `reviewer`, a `date`, an optional `note`, and the `outcome` line the reviewer saw. If the planner's outcome later changes, the test suite fails until the scenario is reviewed again.

**Status:** 0 approved, 0 disputed, 14 awaiting review, of 14.

## HR policy assistant for a mid-sized company

`hr-policy-handbook`

About 800 policy documents (PDF and Word) that change a few times a year. Staff ask factual questions such as how much parental leave they get. Everyone may read everything. Answers must cite the policy.

**Verdict:** Awaiting review.

**Outcome:** `hybrid-rag + parent-child-rag + contextual-retrieval-rag + reranking-enhancement + citation-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 77.63). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Supporting components:**

- Parent-Child Context Construction: Document structure and answer provenance benefit from retrieval-sized children with parent context.
- Contextualized Chunk Construction: Chunks require stable document and section context before indexing.
- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** recursive, parent-child, document-aware, table-aware, contextual-headers

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, auto-merging, reranker

**Other options offered:** simpler-baseline naive-rag; runner-up colbert-rag

**Foundations ruled out:** Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (pdf, docx) contain none.); Full-Context Prompting Foundation (Full-Context Prompting Foundation supports at most 200 documents, below the required 800.)

**Planner confidence:** medium (65.74)

## Customer support chatbot over a help centre

`support-chatbot`

20,000 help-centre articles in HTML, edited daily. Customers chat with follow-up questions, and the same questions come up again and again. Peak load is about 80 questions per second.

**Verdict:** Awaiting review.

**Outcome:** `freshness-aware-rag + hybrid-rag + reranking-enhancement + cache-aware-rag + conversational-rag + citation-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 77.63). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Mandatory controls:**

- Freshness and Deletion Control: Fresh content must reach the serving indexes within the required update window.

**Supporting components:**

- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Semantic Cache Enhancement: Repeated or high-throughput queries justify tenant- and freshness-aware caching.
- Conversational Query Enhancement: Follow-up queries require session-scoped history-aware rewriting.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** recursive, parent-child, document-aware, table-aware

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, metadata-filtered-retrieval, reranker, semantic-caching, source-deduplication, query-decomposition

**Other options offered:** runner-up colbert-rag

**Foundations ruled out:** Dense Retrieval Foundation (Dense Retrieval Foundation supports at most 10000 documents, below the required 20000.); Multimodal Retrieval Foundation (Multimodal Retrieval Foundation retrieves images, audio, or video, and the declared content (html_markdown) is text only.); Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (html_markdown) contain none.); Full-Context Prompting Foundation (Full-Context Prompting Foundation supports at most 200 documents, below the required 20000.)

**Planner confidence:** medium (78.4)

## Contract search for a law firm

`law-firm-contracts`

60,000 client contracts as PDFs, organised by clause. Lawyers may only see their own clients' documents, every lookup must be auditable, and each answer must point to the exact clause.

**Verdict:** Awaiting review.

**Outcome:** `permissioned-rag + audit-control + hybrid-rag + parent-child-rag + contextual-retrieval-rag + reranking-enhancement + citation-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 77.63). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Mandatory controls:**

- Authorization and Tenant Control: Authorization must use document-filter.
- Audit Control: Architecture decisions and retrieval events must be auditable.

**Supporting components:**

- Parent-Child Context Construction: Document structure and answer provenance benefit from retrieval-sized children with parent context.
- Contextualized Chunk Construction: Chunks require stable document and section context before indexing.
- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** parent-child, document-aware, recursive, table-aware, contextual-headers

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, metadata-filtered-retrieval, auto-merging, reranker

**Other options offered:** runner-up agentic-search-rag

**Foundations ruled out:** Dense Retrieval Foundation (Dense Retrieval Foundation lacks a validated authorization-aware filtering relationship.); Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (pdf, legal_contract) contain none.); Late-Interaction Retrieval Foundation (Late-Interaction Retrieval Foundation lacks a validated authorization-aware filtering relationship.); Full-Context Prompting Foundation (Full-Context Prompting Foundation lacks a validated authorization-aware filtering relationship.)

**Planner confidence:** medium (78.25)

## Code assistant for an engineering team

`engineering-codebase`

A 30,000-file code repository. Engineers ask where a function is defined, how a module works, and which code calls a given API. Exact identifiers matter.

**Verdict:** Awaiting review.

**Outcome:** `hybrid-rag + reranking-enhancement + citation-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 77.63). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Supporting components:**

- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** recursive, parent-child, document-aware, table-aware

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, reranker

**Other options offered:** runner-up agentic-search-rag

**Foundations ruled out:** Dense Retrieval Foundation (Dense Retrieval Foundation supports at most 10000 documents, below the required 30000.); Multimodal Retrieval Foundation (Multimodal Retrieval Foundation retrieves images, audio, or video, and the declared content (code) is text only.); Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (code) contain none.); Full-Context Prompting Foundation (Full-Context Prompting Foundation supports at most 200 documents, below the required 30000.)

**Planner confidence:** medium (75.3)

## Question answering over scanned invoices

`scanned-invoice-archive`

200,000 scanned invoices and statements, mostly tables and stamps with little clean text. Finance staff ask what a specific invoice says, and the answer is often in a table cell or a figure.

**Verdict:** Awaiting review.

**Outcome:** `visual-document-rag + citation-policy + operations-baseline`

**Retrieval foundation:** Page-Image Retrieval Foundation (score 69.88). Scanned or visually rich pages are retrieved as page images so layout, tables, and figures survive without text extraction.

**Supporting components:**

- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Considered and not selected:**

- Parent-Child Context Construction: Conflicts with selected component visual-document-rag.

**Chunking:** page-based, image-aware

**Retrieval methods:** page-image-retrieval, late-interaction, reranker

**Other options offered:** runner-up multimodal-rag

**Foundations ruled out:** Hybrid Retrieval Foundation (Hybrid Retrieval Foundation does not provide required multimodal retrieval capability.); Dense Retrieval Foundation (Dense Retrieval Foundation does not provide required multimodal retrieval capability.); Structured Retrieval Foundation (Structured Retrieval Foundation does not provide required multimodal retrieval capability.); Graph Retrieval Foundation (Graph Retrieval Foundation does not provide required multimodal retrieval capability.); Late-Interaction Retrieval Foundation (Late-Interaction Retrieval Foundation does not provide required multimodal retrieval capability.); Federated Retrieval Foundation (Federated Retrieval Foundation does not provide required multimodal retrieval capability.); Full-Context Prompting Foundation (Full-Context Prompting Foundation does not provide required multimodal retrieval capability.); Agentic Search Foundation (Agentic Search Foundation does not provide required multimodal retrieval capability.)

**Planner confidence:** medium (62.45)

## Clinical guideline lookup on a hospital network

`hospital-guidelines-offline`

3,000 clinical guideline PDFs. Nothing may leave the hospital network, so everything runs locally. A wrong answer is worse than no answer, so the assistant must decline when the guidelines do not cover the question.

**Verdict:** Awaiting review.

**Outcome:** `local-execution-control + hybrid-rag + parent-child-rag + contextual-retrieval-rag + reranking-enhancement + corrective-rag + citation-policy + abstention-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 77.63). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Mandatory controls:**

- Local Execution Control: All runtime dependencies must remain inside the local or offline boundary.

**Supporting components:**

- Parent-Child Context Construction: Document structure and answer provenance benefit from retrieval-sized children with parent context.
- Contextualized Chunk Construction: Chunks require stable document and section context before indexing.
- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Corrective Retrieval Enhancement: Abstention-sensitive workflows need retrieval grading and bounded recovery.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Abstention Policy: Quality requirements need explicit empty, conflicting, and low-confidence behavior.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** recursive, parent-child, document-aware, table-aware, contextual-headers

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, auto-merging, reranker, multi-query

**Other options offered:** simpler-baseline naive-rag; runner-up colbert-rag

**Foundations ruled out:** Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (pdf) contain none.); Full-Context Prompting Foundation (Full-Context Prompting Foundation supports at most 200 documents, below the required 3000.)

**Planner confidence:** medium (70.4)

## Literature review assistant for researchers

`literature-review`

500,000 academic papers. Researchers ask open-ended questions that need findings from many papers pulled together into a cited report. They are happy to wait a few minutes for a thorough answer.

**Verdict:** Awaiting review.

**Outcome:** `hybrid-rag + parent-child-rag + contextual-retrieval-rag + raptor + reranking-enhancement + deep-research-rag + citation-policy + operations-baseline + abstention-policy`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 77.63). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Supporting components:**

- Parent-Child Context Construction: Document structure and answer provenance benefit from retrieval-sized children with parent context.
- Contextualized Chunk Construction: Chunks require stable document and section context before indexing.
- Hierarchical Context Construction: Questions that summarize across many related documents need a hierarchy of source-grounded summaries above the passages.
- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Deep Research Orchestration: Open-ended research questions justify a planned, budgeted search loop that ends in a cited report.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.
- Abstention Policy: Required by selected component deep-research-rag.

**Chunking:** recursive, parent-child, document-aware, table-aware, contextual-headers

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, auto-merging, hierarchical-retrieval, reranker, query-decomposition, multi-query, active-retrieval, listwise-llm-rerank

**Other options offered:** runner-up colbert-rag

**Foundations ruled out:** Dense Retrieval Foundation (Dense Retrieval Foundation supports at most 10000 documents, below the required 500000.); Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (academic_paper, pdf) contain none.); Full-Context Prompting Foundation (Full-Context Prompting Foundation supports at most 200 documents, below the required 500000.); Agentic Search Foundation (Agentic Search Foundation supports at most 100000 documents, below the required 500000.)

**Planner confidence:** medium (72.18)

## Sales questions over a product database

`sales-analytics`

Orders and products live in a SQL database with about 5 million rows. Managers ask for totals and comparisons, such as revenue by region last quarter. Each manager may only see their own region.

**Verdict:** Awaiting review.

**Outcome:** `permissioned-rag + sql-structured-rag + router-rag + citation-policy + operations-baseline + structured-tool-policy`

**Retrieval foundation:** Structured Retrieval Foundation (score 69.88). Structured lookup or aggregation requires a governed structured retrieval path.

**Mandatory controls:**

- Authorization and Tenant Control: Authorization must use database-row-level-security.

**Supporting components:**

- Routing Orchestration: API and JSON records need routing between passage retrieval and structured lookup.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.
- Structured Tool Policy: Required by selected component sql-structured-rag.

**Chunking:** table-aware, document-aware

**Retrieval methods:** self-query, fielded-search, metadata-filtered-retrieval, bm25, reciprocal-rank-fusion

**Other options offered:** none

**Foundations ruled out:** Hybrid Retrieval Foundation (Hybrid Retrieval Foundation does not provide required structured retrieval capability.); Dense Retrieval Foundation (Dense Retrieval Foundation lacks a validated authorization-aware filtering relationship.); Multimodal Retrieval Foundation (Multimodal Retrieval Foundation does not provide required structured retrieval capability.); Graph Retrieval Foundation (Graph Retrieval Foundation does not provide required structured retrieval capability.); Late-Interaction Retrieval Foundation (Late-Interaction Retrieval Foundation lacks a validated authorization-aware filtering relationship.); Federated Retrieval Foundation (Federated Retrieval Foundation does not provide required structured retrieval capability.); Page-Image Retrieval Foundation (Page-Image Retrieval Foundation does not provide required structured retrieval capability.); Full-Context Prompting Foundation (Full-Context Prompting Foundation lacks a validated authorization-aware filtering relationship.); Agentic Search Foundation (Agentic Search Foundation does not provide required structured retrieval capability.)

**Planner confidence:** medium (74.53)

## Internal wiki for a ten-person startup

`startup-wiki`

About 40 wiki pages, roughly 120,000 tokens in total, that rarely change. The team wants the simplest thing that answers questions about how the company works.

**Verdict:** Awaiting review.

**Outcome:** `full-context-rag + citation-policy + operations-baseline`

**Retrieval foundation:** Full-Context Prompting Foundation (score 79.25). The whole corpus fits one cached prompt, so the model reads all of it and no retrieval step can miss evidence.

**Supporting components:**

- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** none (no chunk index)

**Retrieval methods:** none

**Other options offered:** runner-up naive-rag

**Foundations ruled out:** Multimodal Retrieval Foundation (Multimodal Retrieval Foundation retrieves images, audio, or video, and the declared content (confluence_notion_wiki) is text only.); Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (confluence_notion_wiki) contain none.)

**Planner confidence:** medium (62.45)

## Search inside a multi-tenant SaaS product

`multi-tenant-saas`

2 million documents across 500 customer accounts in a shared index. One customer must never see another's data. Answers must come back within 300 ms at the 95th percentile, at up to 200 questions per second.

**Verdict:** Awaiting review.

**Outcome:** `permissioned-rag + hybrid-rag + parent-child-rag + reranking-enhancement + cache-aware-rag + citation-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 76.13). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Mandatory controls:**

- Authorization and Tenant Control: Authorization must use metadata-filter. Tenant isolation must be enforced during retrieval and context assembly.

**Supporting components:**

- Parent-Child Context Construction: Document structure and answer provenance benefit from retrieval-sized children with parent context.
- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Semantic Cache Enhancement: Repeated or high-throughput queries justify tenant- and freshness-aware caching.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** recursive, parent-child, document-aware, table-aware

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, metadata-filtered-retrieval, auto-merging, reranker, semantic-caching, source-deduplication

**Other options offered:** runner-up multimodal-rag

**Foundations ruled out:** Dense Retrieval Foundation (Dense Retrieval Foundation lacks a validated authorization-aware filtering relationship.); Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (html_markdown, pdf) contain none.); Graph Retrieval Foundation (Graph Retrieval Foundation has high declared latency and cannot satisfy the strict latency requirement.); Late-Interaction Retrieval Foundation (Late-Interaction Retrieval Foundation lacks a validated authorization-aware filtering relationship.); Federated Retrieval Foundation (Federated Retrieval Foundation has high declared latency and cannot satisfy the strict latency requirement.); Page-Image Retrieval Foundation (Page-Image Retrieval Foundation supports at most 1000000 documents, below the required 2000000.); Full-Context Prompting Foundation (Full-Context Prompting Foundation lacks a validated authorization-aware filtering relationship.); Agentic Search Foundation (Agentic Search Foundation supports at most 100000 documents, below the required 2000000.)

**Planner confidence:** high (85.05)

## Fraud investigation across people and companies

`fraud-investigation`

100,000 case files, emails, and company records. Investigators ask how two people or companies are connected, which usually means following several links across different documents.

**Verdict:** Awaiting review.

**Outcome:** `graph-rag + parent-child-rag + multi-hop-rag + citation-policy + operations-baseline + abstention-policy`

**Retrieval foundation:** Graph Retrieval Foundation (score 67.13). Relationship-heavy questions require graph-backed retrieval.

**Supporting components:**

- Parent-Child Context Construction: Document structure and answer provenance benefit from retrieval-sized children with parent context.
- Multi-Hop Orchestration: Multi-hop questions require traceable intermediate evidence.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.
- Abstention Policy: Required by selected component multi-hop-rag.

**Chunking:** document-aware, parent-child, recursive

**Retrieval methods:** graph-traversal, bm25, dense-vector, community-summary, auto-merging, query-decomposition, reranker

**Other options offered:** none

**Foundations ruled out:** Hybrid Retrieval Foundation (Hybrid Retrieval Foundation does not provide required graph retrieval capability.); Dense Retrieval Foundation (Dense Retrieval Foundation does not provide required graph retrieval capability.); Multimodal Retrieval Foundation (Multimodal Retrieval Foundation does not provide required graph retrieval capability.); Structured Retrieval Foundation (Structured Retrieval Foundation does not provide required graph retrieval capability.); Late-Interaction Retrieval Foundation (Late-Interaction Retrieval Foundation does not provide required graph retrieval capability.); Federated Retrieval Foundation (Federated Retrieval Foundation does not provide required graph retrieval capability.); Page-Image Retrieval Foundation (Page-Image Retrieval Foundation does not provide required graph retrieval capability.); Full-Context Prompting Foundation (Full-Context Prompting Foundation does not provide required graph retrieval capability.); Agentic Search Foundation (Agentic Search Foundation does not provide required graph retrieval capability.)

**Planner confidence:** medium (76.62)

## Product documentation in twelve languages

`multilingual-support`

80,000 documentation pages in twelve languages. A customer may ask in one language when the best answer exists only in another.

**Verdict:** Awaiting review.

**Outcome:** `hybrid-rag + reranking-enhancement + citation-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 77.63). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Supporting components:**

- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** recursive, parent-child, document-aware, table-aware

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, reranker

**Other options offered:** runner-up colbert-rag

**Foundations ruled out:** Dense Retrieval Foundation (Dense Retrieval Foundation supports at most 10000 documents, below the required 80000.); Multimodal Retrieval Foundation (Multimodal Retrieval Foundation retrieves images, audio, or video, and the declared content (html_markdown) is text only.); Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (html_markdown) contain none.); Full-Context Prompting Foundation (Full-Context Prompting Foundation supports at most 200 documents, below the required 80000.)

**Planner confidence:** medium (75.3)

## Personal assistant that remembers the user

`personal-assistant-memory`

An assistant that should remember what each user told it in earlier conversations, such as preferences and ongoing projects, and update those facts when they change. About 5,000 reference documents sit alongside the memories.

**Verdict:** Awaiting review.

**Outcome:** `permissioned-rag + hybrid-rag + reranking-enhancement + conversational-rag + agent-memory-rag + citation-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 76.13). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Mandatory controls:**

- Authorization and Tenant Control: Authorization must use metadata-filter. Tenant isolation must be enforced during retrieval and context assembly.

**Supporting components:**

- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Conversational Query Enhancement: Follow-up queries require session-scoped history-aware rewriting.
- Agent Memory Enhancement: Facts that must persist and change across sessions need a memory store the assistant reads and updates.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** recursive, parent-child, document-aware, table-aware

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, metadata-filtered-retrieval, reranker, query-decomposition, temporal-retrieval

**Other options offered:** runner-up sql-structured-rag

**Foundations ruled out:** Dense Retrieval Foundation (Dense Retrieval Foundation lacks a validated authorization-aware filtering relationship.); Late-Interaction Retrieval Foundation (Late-Interaction Retrieval Foundation lacks a validated authorization-aware filtering relationship.); Full-Context Prompting Foundation (Full-Context Prompting Foundation lacks a validated authorization-aware filtering relationship.)

**Planner confidence:** medium (79.6)

## Market intelligence over a news feed

`market-news`

1 million news articles with about 2,000 new ones an hour. Analysts ask what happened to a company this week, so the answer must use the newest articles and respect when each event took place.

**Verdict:** Awaiting review.

**Outcome:** `freshness-aware-rag + hybrid-rag + reranking-enhancement + citation-policy + operations-baseline`

**Retrieval foundation:** Hybrid Retrieval Foundation (score 77.63). Hybrid dense and lexical retrieval is the general foundation for mixed business documents.

**Mandatory controls:**

- Freshness and Deletion Control: Fresh content must reach the serving indexes within the required update window. Time-dependent answers need source event times, validity windows, and recency-aware filtering.

**Supporting components:**

- Reranking Enhancement: A bounded reranker improves precision over fused retrieval candidates.
- Citation Policy: Answers should preserve stable claim-to-source citations.
- Operations Baseline: Every selected design needs ingestion, evaluation, recovery, and migration operations.

**Chunking:** recursive, parent-child, document-aware, table-aware

**Retrieval methods:** bm25, dense-vector, reciprocal-rank-fusion, metadata-filtered-retrieval, reranker

**Other options offered:** runner-up colbert-rag

**Foundations ruled out:** Dense Retrieval Foundation (Dense Retrieval Foundation supports at most 10000 documents, below the required 1000000.); Multimodal Retrieval Foundation (Multimodal Retrieval Foundation retrieves images, audio, or video, and the declared content (html_markdown) is text only.); Structured Retrieval Foundation (Structured Retrieval Foundation queries structured records, and the declared formats (html_markdown) contain none.); Full-Context Prompting Foundation (Full-Context Prompting Foundation supports at most 200 documents, below the required 1000000.); Agentic Search Foundation (Agentic Search Foundation supports at most 100000 documents, below the required 1000000.)

**Planner confidence:** medium (78.1)
