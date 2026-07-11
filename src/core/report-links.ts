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

type LinkResult = {
  healthy: boolean;
  message: string;
};

async function checkLink(url: string): Promise<LinkResult> {
  try {
    const response = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(10_000) });
    const healthy = response.ok || response.status === 403 || response.status === 405 || response.status === 429;
    return { healthy, message: `${healthy ? "OK" : "FAIL"} ${response.status} ${url}` };
  } catch (error) {
    return {
      healthy: false,
      message: `FAIL network ${url} (${error instanceof Error ? error.message : String(error)})`
    };
  }
}

const sortedUrls = [...urls].sort();
const results = new Array<LinkResult>(sortedUrls.length);
let nextIndex = 0;

async function runWorker(): Promise<void> {
  while (nextIndex < sortedUrls.length) {
    const index = nextIndex;
    nextIndex += 1;
    results[index] = await checkLink(sortedUrls[index]);
  }
}

await Promise.all(Array.from({ length: Math.min(8, sortedUrls.length) }, () => runWorker()));

let unhealthy = 0;
for (const result of results) {
  if (!result.healthy) unhealthy += 1;
  console.log(result.message);
}
console.error(`Checked ${urls.size} unique citation URLs; ${unhealthy} unhealthy.`);
if (unhealthy) process.exitCode = 1;
