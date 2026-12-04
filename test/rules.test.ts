import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { DecisionRuleSchema } from "../schemas/knowledge.js";
import {
  evaluateDecisionRule,
  recommendArchitecture,
  type ArchitectureCandidate,
  type ArchitectureRecommendationResult
} from "../src/core/rules.js";

test("explicit rule groups implement all, any, and none semantics", () => {
  const rule = DecisionRuleSchema.parse({
    id: "explicit-groups",
    when: {
      all: [{ field: "constraints", operator: "includes", value: "low_cost" }],
      any: [
        { field: "fileTypes", operator: "includes", value: "pdf" },
        { field: "fileTypes", operator: "includes", value: "image" }
      ],
      none: [{ field: "constraints", operator: "includes", value: "offline" }]
    },
    recommend: ["hybrid-rag"],
    score: 10,
    explanation: "Test explicit rule groups.",
    requiredExtras: [],
    warnings: []
  });

  assert.equal(
    evaluateDecisionRule(rule, { constraints: ["low_cost"], fileTypes: ["pdf"] }).matched,
    true
  );
  assert.equal(evaluateDecisionRule(rule, { fileTypes: ["pdf"] }).matched, false, "all must match");
  assert.equal(
    evaluateDecisionRule(rule, { constraints: ["low_cost"], fileTypes: ["docx"] }).matched,
    false,
    "one any condition must match"
  );
  assert.equal(
    evaluateDecisionRule(rule, { constraints: ["low_cost", "offline"], fileTypes: ["image"] }).matched,
    false,
    "no none condition may match"
  );
});

test("rule evaluation explains every matched and rejected condition", () => {
  const rule = DecisionRuleSchema.parse({
    id: "explanations",
    when: {
      all: [{ field: "documentCount", operator: "gte", value: 100 }],
      any: [{ field: "contentTraits", operator: "includes", value: "tables" }],
      none: [{ field: "constraints", operator: "includes", value: "offline" }]
    },
    recommend: ["hybrid-rag"],
    score: 10,
    explanation: "Test explanations."
  });
  const evaluation = evaluateDecisionRule(rule, {
    documentCount: 50,
    contentTraits: ["tables"],
    constraints: ["offline"]
  });

  assert.equal(evaluation.matched, false);
  assert.equal(evaluation.conditions.length, 3);
  assert.ok(evaluation.conditions.every(({ explanation }) => explanation.length > 0));
  assert.deepEqual(
    evaluation.conditions.map(({ group, matched, satisfied }) => ({ group, matched, satisfied })),
    [
      { group: "all", matched: false, satisfied: false },
      { group: "any", matched: true, satisfied: true },
      { group: "none", matched: true, satisfied: false }
    ]
  );
});

test("latency-cost-sensitive rule requires both constraints", () => {
  const rule = loadKnowledgeBase().decisionRules.find(({ id }) => id === "latency-cost-sensitive");
  assert.ok(rule);

  assert.equal(evaluateDecisionRule(rule, { constraints: ["low_cost"] }).matched, false);
  assert.equal(evaluateDecisionRule(rule, { constraints: ["low_latency"] }).matched, false);
  assert.equal(evaluateDecisionRule(rule, { constraints: ["low_latency", "low_cost"] }).matched, true);
});

function surfaced(result: ArchitectureRecommendationResult): ArchitectureCandidate[] {
  return [result.primary, ...result.alternatives].filter((candidate): candidate is ArchitectureCandidate => Boolean(candidate));
}

function surfacedIds(result: ArchitectureRecommendationResult): string[] {
  return surfaced(result).map((candidate) => candidate.id);
}

function surfacedExtras(result: ArchitectureRecommendationResult): string[] {
  return surfaced(result).flatMap((candidate) => candidate.requiredExtras);
}

function excludedIds(result: ArchitectureRecommendationResult): string[] {
  return result.excluded.map((candidate) => candidate.id);
}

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

  assert.equal(result.primary?.id, "naive-rag");
  assert.ok(!surfacedIds(result).includes("graph-rag"));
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

  const ids = surfacedIds(result).slice(0, 3);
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

  assert.ok(surfacedIds(result).slice(0, 3).includes("graph-rag"));
});

test("scanned PDFs require a text or page-image extraction path and layout extras", () => {
  const result = recommendArchitecture(
    {
      documentCount: 2000,
      fileTypes: ["scanned_pdf"],
      contentTraits: ["scanned"]
    },
    loadKnowledgeBase()
  );

  const extras = surfacedExtras(result);
  assert.ok(extras.includes("OCR, vision-model parsing, or page-image embeddings"));
  assert.ok(extras.includes("layout analysis"));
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

  assert.equal(result.primary?.id, "permissioned-rag");
  const extras = surfacedExtras(result);
  assert.ok(extras.includes("ACL metadata"));
  assert.ok(extras.includes("pre-generation authorization"));
  assert.ok(excludedIds(result).includes("naive-rag"));
});

test("small permissioned corpora still surface authorization architecture", () => {
  const result = recommendArchitecture(
    {
      documentCount: 500,
      contentTraits: ["permissions"],
      businessCritical: true
    },
    loadKnowledgeBase()
  );

  assert.ok(surfacedIds(result).includes("permissioned-rag"));
  assert.ok(!excludedIds(result).includes("permissioned-rag"));
  const extras = surfacedExtras(result);
  assert.ok(extras.includes("ACL metadata"));
  assert.ok(extras.includes("pre-generation authorization"));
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

  assert.ok(surfacedIds(result).slice(0, 3).includes("freshness-aware-rag"));
  const extras = surfacedExtras(result);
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

  assert.ok(surfacedIds(result).slice(0, 3).includes("router-rag"));
  const extras = surfacedExtras(result);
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

  assert.ok(surfacedIds(result).slice(0, 3).includes("corrective-rag"));
  const extras = surfacedExtras(result);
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

  assert.ok(surfacedIds(result).slice(0, 3).includes("router-rag"));
  const extras = surfacedExtras(result);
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

  const ids = surfacedIds(result).slice(0, 3);
  assert.ok(ids.includes("naive-rag"));
  assert.ok(ids.includes("hybrid-rag"));
  assert.ok(!ids.includes("graph-rag"));
  assert.ok(!ids.includes("agentic-rag"));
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

  assert.equal(result.primary?.id, "cache-aware-rag");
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

  const ids = surfacedIds(result);
  assert.ok(ids.includes("federated-rag"));
  assert.ok(ids.includes("adaptive-rag"));
  const extras = surfacedExtras(result);
  assert.ok(extras.includes("source router"));
  assert.ok(extras.includes("policy-based retriever selection"));
});

test("hard-fit filter excludes local-incompatible patterns with a reason", () => {
  const kb = loadKnowledgeBase();
  const result = recommendArchitecture({ documentCount: 2000, localOnly: true }, kb);
  const excluded = excludedIds(result);
  const localNo = kb.ragPatterns.filter((pattern) => pattern.localSupport === "no").map((pattern) => pattern.id);
  for (const id of localNo) assert.ok(excluded.includes(id), `expected ${id} excluded`);
  for (const candidate of result.excluded) assert.ok(candidate.excludedBecause.length > 0);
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
  const find = (result: ArchitectureRecommendationResult, id: string) =>
    [...surfaced(result), ...result.excluded].find((candidate) => candidate.id === id);
  const graphNeutral = find(neutral, "graph-rag")?.score ?? 0;
  const graphAverse = find(averse, "graph-rag")?.score ?? 0;
  assert.ok(graphAverse < graphNeutral);
});

test("multimodal content surfaces multimodal RAG", () => {
  const result = recommendArchitecture(
    { documentCount: 5000, contentTraits: ["multimodal-content"], fileTypes: ["image"] },
    loadKnowledgeBase()
  );

  assert.ok(surfacedIds(result).includes("multimodal-rag"));
});

test("new content traits surface their dedicated RAG patterns", () => {
  const kb = loadKnowledgeBase();
  const cases = [
    { traits: ["conversational"], fileTypes: ["chat_transcript"], expected: "conversational-rag" },
    { traits: ["sql-structured"], fileTypes: ["api_json"], expected: "sql-structured-rag" },
    { traits: ["long-context"], fileTypes: ["pdf"], expected: "long-context-rag" },
    { traits: ["multi-hop"], fileTypes: ["pdf"], expected: "multi-hop-rag" },
    { traits: ["ambiguous-chunks"], fileTypes: ["financial_report"], expected: "contextual-retrieval-rag" },
    { traits: ["query-ambiguity"], fileTypes: ["html_markdown"], expected: "rag-fusion" },
    { traits: ["parallel-evidence"], fileTypes: ["academic_paper"], expected: "speculative-rag" },
    { traits: ["agentic-workflow"], fileTypes: ["html_markdown"], expected: "agentic-rag" }
  ];

  for (const { traits, fileTypes, expected } of cases) {
    const result = recommendArchitecture({ documentCount: 20000, contentTraits: traits, fileTypes }, kb);
    assert.ok(surfacedIds(result).includes(expected), `${traits[0]} should surface ${expected}`);
  }
});
