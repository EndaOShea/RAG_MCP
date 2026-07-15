import { loadKnowledgeBase } from "./knowledge.js";

const maxAgeDays = Number.parseInt(process.env.MAX_REVIEW_AGE_DAYS ?? "180", 10);
const now = new Date();
const stale: string[] = [];
const kb = loadKnowledgeBase();

const check = (label: string, id: string, lastReviewed: string) => {
  const ageMs = now.getTime() - new Date(`${lastReviewed}T00:00:00Z`).getTime();
  const ageDays = Math.floor(ageMs / 86_400_000);
  if (ageDays > maxAgeDays) {
    stale.push(`${label}:${id} last reviewed ${ageDays} days ago`);
  }
};

for (const item of kb.ragPatterns) check("rag", item.id, item.lastReviewed);
for (const item of kb.chunkingStrategies) check("chunking", item.id, item.lastReviewed);
for (const item of kb.documentProcessors) check("processor", item.format, item.lastReviewed);
for (const item of kb.problemGuides) check("problem", item.id, item.lastReviewed);
for (const item of kb.retrievalMethods) check("retrieval", item.id, item.lastReviewed);
for (const item of kb.embeddingOptions) check("embedding", item.id, item.lastReviewed);
for (const item of kb.vectorDatabases) check("vector-db", item.id, item.lastReviewed);
for (const item of kb.evaluationMetrics) check("evaluation", item.id, item.lastReviewed);
for (const item of kb.scaleBands) check("scale", item.id, item.lastReviewed);
for (const item of kb.modalityGuides) check("modality", item.id, item.lastReviewed);
for (const item of kb.taskIntentProfiles) check("task-intent", item.id, item.lastReviewed);

if (stale.length === 0) {
  console.error(`No stale entries older than ${maxAgeDays} days.`);
} else {
  console.error(stale.join("\n"));
  process.exitCode = 1;
}
