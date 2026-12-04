import type { ProblemGuide } from "../../schemas/knowledge.js";

const guideAliases: Partial<Record<string, string[]>> = {
  hallucinations: [
    "hallucinate", "hallucinated", "made up answer", "fabricated answer", "unsupported claim", "makes things up", "made up",
    "makes up", "invents", "invented", "not in the documents", "confidently wrong"
  ],
  "poor-retrieval": [
    "low recall", "poor recall", "missing relevant document", "relevant source not retrieved", "cannot find document",
    "vocabulary mismatch", "domain vocabulary", "domain terms", "jargon", "acronym", "ranked badly", "poor ranking",
    "irrelevant results", "wrong documents retrieved", "misses obvious document", "return nothing", "no results"
  ],
  "tables-not-retrieved": ["table miss", "table cell miss", "missing table value", "table not retrieved", "spreadsheet value missing"],
  "stale-answers": ["stale answer", "outdated answer", "old document cited", "superseded document", "updates not reflected", "out of date", "wrong year", "old version"],
  "permission-leakage": [
    "permission leak", "unauthorized document", "cross tenant", "data leakage", "access control failure", "other customer data",
    "other user data", "another tenant", "should not see", "see other customer", "other customer document",
    "other user document", "wrong user sees"
  ],
  "duplicate-context": [
    "duplicate context", "repeated chunk", "same source repeated", "duplicate", "same paragraph", "same passage", "shows up twice",
    "same chunk", "appears twice", "appears three times", "appears multiple times", "repeated"
  ],
  "missing-abstention": ["missing abstention", "will not abstain", "answers without evidence", "answers when evidence is missing"],
  "latency-too-high": ["slow answer", "high latency", "takes too long", "response too slow", "slow", "latency", "timeout", "times out"],
  "cost-too-high": ["too expensive", "high cost", "cost per answer", "token cost", "expensive", "cost", "bill", "budget"],
  "bad-citations": [
    "bad citation", "wrong citation", "broken citation", "citation does not support answer", "cites wrong document",
    "cites wrong source", "citation points to wrong source"
  ],
  "permissions-reducing-recall": [
    "acl reduces recall", "permission filter hides", "authorized document missing", "allowed document not retrieved",
    "access cannot find", "cannot find own document"
  ],
  "lost-in-the-middle": ["lost in the middle", "middle of context ignored", "middle evidence missed"],
  "chunk-boundary-loss": ["chunk boundary", "split across chunks", "adjacent chunk missing", "chunk cut", "cut in half", "cut off mid sentence", "chunk split"],
  "multilingual-miss": [
    "multilingual miss", "cross language retrieval", "non english retrieval", "language retrieval failure", "multilingual", "other language",
    "japanese", "chinese", "korean", "arabic", "french", "german", "spanish", "translation"
  ],
  "embedding-version-drift": ["embedding drift", "embedding version mismatch", "mixed embedding versions"],
  "conflicting-sources": ["conflicting sources", "sources disagree", "contradictory sources", "contradict", "contradiction", "disagree", "conflicting"],
  "prompt-injection-via-docs": ["prompt injection", "indirect prompt injection", "document instructions override policy"],
  "numeric-aggregation-fail": ["wrong calculation", "numeric aggregation", "incorrect total", "wrong units", "total wrong", "sum wrong", "number wrong", "math wrong", "count wrong"],
  "multi-hop-fail": ["multi hop failure", "missing evidence hop", "cannot connect evidence", "link facts", "connect facts", "facts across documents", "combine documents"],
  "over-retrieval-noise": ["too much context", "over retrieval", "retrieval noise", "higher top k makes answers worse"],
  "corpus-poisoning": ["corpus poisoning", "poisoned document", "malicious document", "knowledge base poisoning", "planted content"],
  "sensitive-data-leakage": ["sensitive data leak", "pii in answers", "personal data exposed", "right to erasure", "deleted data still retrievable", "deleted data still", "embedding inversion"],
  "missing-evaluation-set": [
    "no evaluation set", "no test set", "no golden questions", "judge not validated", "cannot measure quality", "measure quality",
    "no benchmark", "getting better", "getting worse", "is it improving", "no way to measure", "know if it works", "how good"
  ],
  "parsing-ocr-errors": ["ocr error", "parsing error", "garbled text", "wrong reading order", "extraction error", "table flattened", "garbled", "ocr", "scrambled"],
  "filtered-search-recall-collapse": [
    "filtered search returns few results", "filter kills recall", "filtered vector search", "post filtering", "too few results with filter",
    "filter return nothing", "filter no results", "filter few results"
  ],
  "runaway-agent-loops": ["agent loop", "agent keeps searching", "runaway agent", "too many tool calls", "unbounded retries", "looping", "keeps searching"],
  "conversational-drift": ["conversation drift", "follow up misunderstood", "loses context in conversation", "multi turn degradation", "later turns worse"],
  "over-refusal": [
    "refuses too often", "over refusal", "declines answerable question", "too cautious", "says it does not know when it should answer",
    "refuses", "refuse to answer", "will not answer", "declines"
  ]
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
  cite: "citation",
  cited: "citation",
  cites: "citation",
  citing: "citation",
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
  ranked: "rank",
  ranking: "rank",
  rankings: "rank",
  ranks: "rank",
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
  return matchProblemGuides(guides, symptoms).guides;
}

// Also reports which symptoms matched no guide, so a caller is told instead of silently
// receiving fewer guides than the symptoms it sent.
export function matchProblemGuides(guides: ProblemGuide[], symptoms: string[]): { guides: ProblemGuide[]; unmatchedSymptoms: string[] } {
  const queries = symptoms.map((symptom) => symptom.trim()).filter(Boolean);
  if (queries.length === 0) return { guides, unmatchedSymptoms: [] };
  const unmatchedSymptoms: string[] = [];

  const documents = guides.map(buildSearchDocument);
  const generic = genericTokens(documents);
  const selectedIds = new Set<string>();

  for (const query of queries) {
    const phrase = normalizePhrase(query);
    const queryTokens = new Set(tokenize(query));
    if (queryTokens.size === 0) {
      unmatchedSymptoms.push(query);
      continue;
    }

    const ranked = documents
      .map((document) => scoreDocument(document, phrase, queryTokens, generic))
      .sort((left, right) => right.score - left.score || left.document.guide.id.localeCompare(right.document.guide.id));
    const explicit = ranked.filter(({ exactId, aliasMatch, phraseMatch }) => exactId || aliasMatch || phraseMatch);

    if (explicit.length > 0) {
      for (const { document } of explicit) selectedIds.add(document.guide.id);
      continue;
    }

    // Without an alias or phrase match, accept the best guide only when the symptom shares a
    // word with that guide's own ID or symptom text. Overlap with its causes and fixes alone
    // is too weak: unrelated guides mention common words such as "ranked" or "retrieval".
    const [best] = ranked;
    const minimumMatches = queryTokens.size === 1 ? 1 : 2;
    if (best && best.matchedTokens >= minimumMatches && best.primaryMatches >= 1 && best.score >= 6) selectedIds.add(best.document.guide.id);
    else unmatchedSymptoms.push(query);
  }

  return { guides: guides.filter(({ id }) => selectedIds.has(id)), unmatchedSymptoms };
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

// Words that appear in the ID or symptom text of several guides ("answer", "document",
// "retrieve") say nothing about which guide a symptom belongs to.
function genericTokens(documents: SearchDocument[]): Set<string> {
  const counts = new Map<string, number>();
  for (const { primary } of documents) for (const token of primary) counts.set(token, (counts.get(token) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count >= 3).map(([token]) => token));
}

function scoreDocument(document: SearchDocument, queryPhrase: string, queryTokens: Set<string>, generic: Set<string>) {
  const idPhrase = normalizePhrase(document.guide.id);
  const exactId = queryPhrase === idPhrase;
  const phraseMatch = queryPhrase.length >= 5 && document.searchableText.includes(queryPhrase);
  const aliasMatch = document.aliasTokenSets.some((aliasTokens) =>
    aliasTokens.size > 0 && [...aliasTokens].every((token) => queryTokens.has(token))
  );
  let score = exactId ? 100 : aliasMatch ? 40 : phraseMatch ? 30 : 0;
  let matchedTokens = 0;
  let primaryMatches = 0;

  for (const token of queryTokens) {
    if (document.primary.has(token)) {
      score += 4;
      matchedTokens += 1;
      if (!generic.has(token)) primaryMatches += 1;
    } else if (document.secondary.has(token)) {
      score += 2;
      matchedTokens += 1;
    } else if (document.supporting.has(token)) {
      score += 1;
      matchedTokens += 1;
    }
  }
  score += matchedTokens / queryTokens.size * 4;
  return { document, score, matchedTokens, primaryMatches, exactId, aliasMatch, phraseMatch };
}

function tokenize(value: string): string[] {
  return normalizePhrase(value)
    .split(" ")
    .filter((token) => token.length > 1 && !stopWords.has(token))
    .map((token) => canonicalTerms[token] ?? singular(token));
}

// Plural forms not listed in canonicalTerms: "acronyms" matches "acronym", "totals" matches "total".
function singular(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss") && !token.endsWith("us") && !token.endsWith("is")) return token.slice(0, -1);
  return token;
}

function normalizePhrase(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
