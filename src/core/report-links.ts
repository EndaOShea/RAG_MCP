import { loadKnowledgeBase } from "./knowledge.js";

const kb = loadKnowledgeBase();
const urls = new Set<string>();
for (const section of [
  kb.ragPatterns, kb.chunkingStrategies, kb.documentProcessors, kb.problemGuides,
  kb.retrievalMethods, kb.embeddingOptions, kb.vectorDatabases, kb.evaluationMetrics,
  kb.scaleBands, kb.modalityGuides
]) {
  for (const entry of section) for (const citation of entry.citations) if (citation.url) urls.add(citation.url);
}

let unhealthy = 0;
for (const url of [...urls].sort()) {
  try {
    const response = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(10_000) });
    const healthy = response.ok || response.status === 403 || response.status === 405 || response.status === 429;
    if (!healthy) unhealthy += 1;
    console.log(`${healthy ? "OK" : "FAIL"} ${response.status} ${url}`);
  } catch (error) {
    unhealthy += 1;
    console.log(`FAIL network ${url} (${error instanceof Error ? error.message : String(error)})`);
  }
}
console.error(`Checked ${urls.size} unique citation URLs; ${unhealthy} unhealthy.`);
if (unhealthy) process.exitCode = 1;
