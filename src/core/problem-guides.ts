import type { ProblemGuide } from "../../schemas/knowledge.js";

const guideAliases: Partial<Record<string, string[]>> = {
  hallucinations: ["hallucinate", "hallucinated", "made up answer", "fabricated answer", "unsupported claim"],
  "poor-retrieval": ["low recall", "poor recall", "missing relevant document", "relevant source not retrieved", "cannot find document"],
  "tables-not-retrieved": ["table miss", "table cell miss", "missing table value", "table not retrieved", "spreadsheet value missing"],
  "stale-answers": ["stale answer", "outdated answer", "old document cited", "superseded document", "updates not reflected"],
  "permission-leakage": ["permission leak", "unauthorized document", "cross tenant", "data leakage", "access control failure"],
  "duplicate-context": ["duplicate context", "repeated chunk", "same source repeated"],
  "missing-abstention": ["missing abstention", "will not abstain", "answers without evidence", "answers when evidence is missing"],
  "latency-too-high": ["slow answer", "high latency", "takes too long", "response too slow"],
  "cost-too-high": ["too expensive", "high cost", "cost per answer", "token cost"],
  "bad-citations": ["bad citation", "wrong citation", "broken citation", "citation does not support answer"],
  "permissions-reducing-recall": ["acl reduces recall", "permission filter hides", "authorized document missing", "allowed document not retrieved"],
  "lost-in-the-middle": ["lost in the middle", "middle of context ignored", "middle evidence missed"],
  "chunk-boundary-loss": ["chunk boundary", "split across chunks", "adjacent chunk missing"],
  "multilingual-miss": ["multilingual miss", "cross language retrieval", "non english retrieval", "language retrieval failure"],
  "embedding-version-drift": ["embedding drift", "embedding version mismatch", "mixed embedding versions"],
  "conflicting-sources": ["conflicting sources", "sources disagree", "contradictory sources"],
  "prompt-injection-via-docs": ["prompt injection", "indirect prompt injection", "document instructions override policy"],
  "numeric-aggregation-fail": ["wrong calculation", "numeric aggregation", "incorrect total", "wrong units"],
  "multi-hop-fail": ["multi hop failure", "missing evidence hop", "cannot connect evidence"],
  "over-retrieval-noise": ["too much context", "over retrieval", "retrieval noise", "higher top k makes answers worse"],
  "corpus-poisoning": ["corpus poisoning", "poisoned document", "malicious document", "knowledge base poisoning", "planted content"],
  "sensitive-data-leakage": ["sensitive data leak", "pii in answers", "personal data exposed", "right to erasure", "deleted data still retrievable", "embedding inversion"],
  "missing-evaluation-set": ["no evaluation set", "no test set", "no golden questions", "judge not validated", "cannot measure quality"],
  "parsing-ocr-errors": ["ocr error", "parsing error", "garbled text", "wrong reading order", "extraction error", "table flattened"],
  "filtered-search-recall-collapse": ["filtered search returns few results", "filter kills recall", "filtered vector search", "post filtering", "too few results with filter"],
  "runaway-agent-loops": ["agent loop", "agent keeps searching", "runaway agent", "too many tool calls", "unbounded retries"],
  "conversational-drift": ["conversation drift", "follow up misunderstood", "loses context in conversation", "multi turn degradation", "later turns worse"],
  "over-refusal": ["refuses too often", "over refusal", "declines answerable question", "too cautious", "says it does not know when it should answer"]
};

const stopWords = new Set([
  "a", "an", "and", "are", "as", "at", "be", "because", "been", "but", "by", "despite", "do", "does",
  "for", "from", "has", "have", "in", "into", "is", "it", "of", "on", "or", "our", "that", "the", "their",
  "them", "they", "this", "to", "too", "was", "we", "were", "when", "while", "with", "without", "your"
]);

const canonicalTerms: Record<string, string> = {
  answers: "answer",
  boundaries: "boundary",
  cells: "cell",
  citations: "citation",
  cited: "cite",
  cites: "cite",
  documents: "document",
  hallucinate: "hallucination",
  hallucinated: "hallucination",
  hallucinating: "hallucination",
  hallucinations: "hallucination",
  made: "make",
  makes: "make",
  making: "make",
  missed: "miss",
  misses: "miss",
  missing: "miss",
  permissions: "permission",
  repeated: "repeat",
  retrieved: "retrieve",
  retrieves: "retrieve",
  retrieval: "retrieve",
  sources: "source",
  spreadsheets: "spreadsheet",
  tables: "table",
  tenants: "tenant",
  units: "unit",
  updated: "update",
  updates: "update",
  values: "value"
};

type SearchDocument = {
  guide: ProblemGuide;
  primary: Set<string>;
  secondary: Set<string>;
  supporting: Set<string>;
  aliasTokenSets: Set<string>[];
  searchableText: string;
};

export function selectProblemGuides(guides: ProblemGuide[], symptoms: string[]): ProblemGuide[] {
  const queries = symptoms.map((symptom) => symptom.trim()).filter(Boolean);
  if (queries.length === 0) return guides;

  const documents = guides.map(buildSearchDocument);
  const selectedIds = new Set<string>();

  for (const query of queries) {
    const phrase = normalizePhrase(query);
    const queryTokens = new Set(tokenize(query));
    if (queryTokens.size === 0) continue;

    const ranked = documents
      .map((document) => scoreDocument(document, phrase, queryTokens))
      .sort((left, right) => right.score - left.score || left.document.guide.id.localeCompare(right.document.guide.id));
    const explicit = ranked.filter(({ exactId, aliasMatch, phraseMatch }) => exactId || aliasMatch || phraseMatch);

    if (explicit.length > 0) {
      for (const { document } of explicit) selectedIds.add(document.guide.id);
      continue;
    }

    const [best] = ranked;
    const minimumMatches = queryTokens.size === 1 ? 1 : 2;
    if (best && best.matchedTokens >= minimumMatches && best.score >= 6) selectedIds.add(best.document.guide.id);
  }

  return guides.filter(({ id }) => selectedIds.has(id));
}

function buildSearchDocument(guide: ProblemGuide): SearchDocument {
  const aliases = guideAliases[guide.id] ?? [];
  return {
    guide,
    primary: new Set(tokenize(`${guide.id} ${guide.symptom}`)),
    secondary: new Set(tokenize(`${guide.likelyCauses.join(" ")} ${guide.diagnostics.join(" ")} ${guide.fixes.join(" ")}`)),
    supporting: new Set(tokenize(`${guide.tradeoffs.join(" ")} ${guide.metrics.join(" ")}`)),
    aliasTokenSets: aliases.map((alias) => new Set(tokenize(alias))),
    searchableText: normalizePhrase(`${guide.id} ${guide.symptom} ${guide.likelyCauses.join(" ")} ${guide.diagnostics.join(" ")} ${guide.fixes.join(" ")}`)
  };
}

function scoreDocument(document: SearchDocument, queryPhrase: string, queryTokens: Set<string>) {
  const idPhrase = normalizePhrase(document.guide.id);
  const exactId = queryPhrase === idPhrase;
  const phraseMatch = queryPhrase.length >= 5 && document.searchableText.includes(queryPhrase);
  const aliasMatch = document.aliasTokenSets.some((aliasTokens) =>
    aliasTokens.size > 0 && [...aliasTokens].every((token) => queryTokens.has(token))
  );
  let score = exactId ? 100 : aliasMatch ? 40 : phraseMatch ? 30 : 0;
  let matchedTokens = 0;

  for (const token of queryTokens) {
    if (document.primary.has(token)) {
      score += 4;
      matchedTokens += 1;
    } else if (document.secondary.has(token)) {
      score += 2;
      matchedTokens += 1;
    } else if (document.supporting.has(token)) {
      score += 1;
      matchedTokens += 1;
    }
  }
  score += matchedTokens / queryTokens.size * 4;
  return { document, score, matchedTokens, exactId, aliasMatch, phraseMatch };
}

function tokenize(value: string): string[] {
  return normalizePhrase(value)
    .split(" ")
    .filter((token) => token.length > 1 && !stopWords.has(token))
    .map((token) => canonicalTerms[token] ?? token);
}

function normalizePhrase(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
