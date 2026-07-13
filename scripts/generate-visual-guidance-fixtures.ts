import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { visualizeRagImplementation } from "../src/tools/register-v03.js";
import { phase10Workloads } from "../test/fixtures/phase10-workloads.js";

export const visualGuidanceContractFixtures = [
  { workloadId: "baseline-business-documents", file: "baseline-business.json", description: "Baseline business documents with a recommended and simpler alternative.", maxAlternatives: 2 },
  { workloadId: "secure-fresh-audited-pdfs", file: "secure-fresh-pdf.json", description: "Permission-filtered, audited PDFs with freshness and deletion controls.", maxAlternatives: 1 },
  { workloadId: "multimodal-image-corpus", file: "multimodal.json", description: "Text and image ingestion with multimodal retrieval.", maxAlternatives: 1 },
  { workloadId: "governed-structured-aggregation", file: "structured.json", description: "Governed structured aggregation with row-level authorization.", maxAlternatives: 1 },
  { workloadId: "relationship-heavy-multi-hop", file: "graph.json", description: "Relationship-heavy, multi-hop graph retrieval.", maxAlternatives: 1 },
  { workloadId: "federated-routed-authorized-sources", file: "federated.json", description: "Federated routed sources with authorization-aware retrieval.", maxAlternatives: 1 },
  { workloadId: "offline-local-low-latency", file: "offline.json", description: "Local-only, offline operation with a strict latency target.", maxAlternatives: 1 },
  { workloadId: "multilingual-corpus", file: "multilingual.json", description: "English, French, and German document retrieval.", maxAlternatives: 1 },
  { workloadId: "conversational-multi-hop", file: "conversational.json", description: "Conversational, multi-hop retrieval with bounded abstention behavior.", maxAlternatives: 1 },
  { workloadId: "high-throughput-repeated-questions", file: "high-throughput.json", description: "High-throughput repeated questions with cache-aware retrieval.", maxAlternatives: 1 }
] as const;

export function generateVisualGuidanceFixture(workloadId: string, maxAlternatives: number) {
  const workload = phase10Workloads.find(({ id }) => id === workloadId);
  if (!workload) throw new Error(`Unknown visual-guidance fixture workload: ${workloadId}`);
  return visualizeRagImplementation({
    workload: workload.input,
    alternatives: { max: maxAlternatives },
    detailLevel: "full",
    includeGraphs: true,
    includeComparisons: true
  }).guidance;
}

async function main(): Promise<void> {
  const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const outputDirectory = join(repositoryRoot, "test", "fixtures", "visual-guidance");
  await mkdir(outputDirectory, { recursive: true });

  for (const fixture of visualGuidanceContractFixtures) {
    const guidance = generateVisualGuidanceFixture(fixture.workloadId, fixture.maxAlternatives);
    await writeFile(join(outputDirectory, fixture.file), `${JSON.stringify(guidance, null, 2)}\n`, "utf8");
  }

  const manifest = {
    contract: "RagVisualGuidance",
    visualizationSchemaVersion: "0.1",
    fixtures: visualGuidanceContractFixtures
  };
  await writeFile(join(outputDirectory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
