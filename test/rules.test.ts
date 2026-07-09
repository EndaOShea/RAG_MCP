import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { recommendArchitecture } from "../src/core/rules.js";

test("small low-latency corpora avoid GraphRAG", () => {
  const result = recommendArchitecture(
    {
      documentCount: 500,
      fileTypes: ["markdown"],
      constraints: ["low_latency"],
      localOnly: true
    },
    loadKnowledgeBase()
  );

  assert.equal(result.recommendations[0]?.pattern.id, "naive-rag");
  assert.ok(result.excluded.some((item) => item.id === "graph-rag"));
});

test("PDF collections prefer hybrid and parent-child patterns", () => {
  const result = recommendArchitecture(
    {
      documentCount: 500,
      fileTypes: ["pdf"],
      businessCritical: true
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.pattern.id);
  assert.ok(ids.includes("hybrid-rag"));
  assert.ok(ids.includes("parent-child-rag"));
  assert.ok(result.suggestedChunking.includes("table-aware"));
});

test("relationship-heavy corpora rank GraphRAG highly", () => {
  const result = recommendArchitecture(
    {
      documentCount: 25000,
      fileTypes: ["pdf"],
      contentTraits: ["relationships"],
      businessCritical: true
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.pattern.id);
  assert.ok(ids.includes("graph-rag"));
});

test("scanned PDFs require OCR and layout extras", () => {
  const result = recommendArchitecture(
    {
      documentCount: 2000,
      fileTypes: ["scanned_pdf"],
      contentTraits: ["scanned"]
    },
    loadKnowledgeBase()
  );

  const extras = result.recommendations.flatMap((item) => item.requiredExtras);
  assert.ok(extras.includes("OCR"));
  assert.ok(extras.includes("layout analysis"));
  assert.ok(result.excluded.some((item) => item.id === "naive-rag"));
});

test("permissioned corpora require authorization-aware retrieval", () => {
  const result = recommendArchitecture(
    {
      documentCount: 25000,
      fileTypes: ["pdf"],
      contentTraits: ["permissions"],
      businessCritical: true
    },
    loadKnowledgeBase()
  );

  assert.equal(result.recommendations[0]?.pattern.id, "permissioned-rag");
  const extras = result.recommendations.flatMap((item) => item.requiredExtras);
  assert.ok(extras.includes("ACL metadata"));
  assert.ok(extras.includes("pre-generation authorization"));
  assert.ok(result.excluded.some((item) => item.id === "naive-rag"));
});

test("freshness-sensitive corpora prefer freshness-aware RAG", () => {
  const result = recommendArchitecture(
    {
      documentCount: 50000,
      fileTypes: ["html_markdown"],
      contentTraits: ["freshness"]
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.pattern.id);
  assert.ok(ids.includes("freshness-aware-rag"));
  const extras = result.recommendations.flatMap((item) => item.requiredExtras);
  assert.ok(extras.includes("incremental ingestion"));
  assert.ok(extras.includes("deletion handling"));
});

test("multi-domain corpora prefer router RAG", () => {
  const result = recommendArchitecture(
    {
      documentCount: 15000,
      fileTypes: ["pdf", "html_markdown"],
      contentTraits: ["routing"],
      businessCritical: true
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.pattern.id);
  assert.ok(ids.includes("router-rag"));
  const extras = result.recommendations.flatMap((item) => item.requiredExtras);
  assert.ok(extras.includes("query classifier"));
  assert.ok(extras.includes("fallback route"));
});

test("abstention-sensitive corpora prefer corrective RAG", () => {
  const result = recommendArchitecture(
    {
      documentCount: 15000,
      fileTypes: ["pdf"],
      contentTraits: ["abstention"],
      businessCritical: true
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.pattern.id);
  assert.ok(ids.includes("corrective-rag"));
  const extras = result.recommendations.flatMap((item) => item.requiredExtras);
  assert.ok(extras.includes("retrieval quality grader"));
  assert.ok(extras.includes("abstention threshold"));
});

test("API JSON records require structured lookup guidance", () => {
  const result = recommendArchitecture(
    {
      documentCount: 20000,
      fileTypes: ["api_json"],
      contentTraits: ["routing"],
      businessCritical: true
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.pattern.id);
  assert.ok(ids.includes("router-rag"));
  const extras = result.recommendations.flatMap((item) => item.requiredExtras);
  assert.ok(extras.includes("schema-aware normalization"));
  assert.ok(extras.includes("structured lookup for aggregations"));
});

test("offline local constraints avoid heavyweight architectures", () => {
  const result = recommendArchitecture(
    {
      documentCount: 500,
      fileTypes: ["markdown"],
      constraints: ["offline"],
      localOnly: true
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.pattern.id);
  assert.ok(ids.includes("naive-rag"));
  assert.ok(ids.includes("hybrid-rag"));
  assert.ok(result.excluded.some((item) => item.id === "graph-rag"));
  assert.ok(result.excluded.some((item) => item.id === "agentic-rag"));
});

test("latency and cost constraints prefer cache-aware RAG", () => {
  const result = recommendArchitecture(
    {
      documentCount: 20000,
      fileTypes: ["html_markdown"],
      constraints: ["low_latency", "low_cost"],
      contentTraits: ["repeated_questions"]
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 3).map((item) => item.pattern.id);
  assert.ok(ids.includes("cache-aware-rag"));
  assert.ok(result.retrievalPlan.includes("semantic-caching"));
});

test("federated and adaptive workloads surface matching extras", () => {
  const result = recommendArchitecture(
    {
      documentCount: 100000,
      fileTypes: ["confluence_notion_wiki", "logs"],
      contentTraits: ["federated", "dynamic"],
      businessCritical: true
    },
    loadKnowledgeBase()
  );

  const ids = result.recommendations.slice(0, 5).map((item) => item.pattern.id);
  assert.ok(ids.includes("federated-rag"));
  assert.ok(ids.includes("adaptive-rag"));
  const extras = result.recommendations.flatMap((item) => item.requiredExtras);
  assert.ok(extras.includes("source router"));
  assert.ok(extras.includes("policy-based retriever selection"));
});

test("hard-fit filter excludes local-incompatible patterns with a reason", () => {
  const kb = loadKnowledgeBase();
  const result = recommendArchitecture({ documentCount: 2000, localOnly: true }, kb);
  const excludedIds = result.excluded.map((c) => c.id);
  const localNo = kb.ragPatterns.filter((p) => p.localSupport === "no").map((p) => p.id);
  for (const id of localNo) assert.ok(excludedIds.includes(id), `expected ${id} excluded`);
  for (const c of result.excluded) assert.ok(c.excludedBecause.length > 0);
});

test("result is advisory and shaped as primary + alternatives with pros/cons", () => {
  const kb = loadKnowledgeBase();
  const result = recommendArchitecture({ documentCount: 500, fileTypes: ["pdf"], businessCritical: true }, kb);
  assert.match(result.advisory, /advisory|prior|override/i);
  assert.ok(result.primary);
  assert.ok(result.primary.pros.length > 0 && result.primary.cons.length > 0);
  assert.equal(result.primary.fitStatus, "fits");
  assert.ok(Array.isArray(result.alternatives));
});

test("cost sensitivity lowers the score of very high complexity patterns", () => {
  const kb = loadKnowledgeBase();
  const neutral = recommendArchitecture({ documentCount: 200000, contentTraits: ["relationships"] }, kb);
  const averse = recommendArchitecture({ documentCount: 200000, contentTraits: ["relationships"], costSensitivity: "high" }, kb);
  const find = (result: ReturnType<typeof recommendArchitecture>, id: string) =>
    [result.primary, ...result.alternatives, ...result.excluded].find((c) => c?.id === id);
  const graphNeutral = find(neutral, "graph-rag")?.score ?? 0;
  const graphAverse = find(averse, "graph-rag")?.score ?? 0;
  assert.ok(graphAverse < graphNeutral);
});
