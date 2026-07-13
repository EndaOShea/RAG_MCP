import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { VisualizeRagImplementationOutputSchema, visualizeRagImplementation } from "../src/tools/register-v03.js";
import { phase10Workloads } from "./fixtures/phase10-workloads.js";

type FixtureManifest = {
  contract: string;
  visualizationSchemaVersion: string;
  fixtures: Array<{
    workloadId: string;
    file: string;
    description: string;
    maxAlternatives: number;
  }>;
};

const fixtureDirectory = join(process.cwd(), "test", "fixtures", "visual-guidance");

test("renderer contract fixtures are valid, complete, and reproducible", async (t) => {
  const manifest = JSON.parse(await readFile(join(fixtureDirectory, "manifest.json"), "utf8")) as FixtureManifest;
  assert.equal(manifest.contract, "RagVisualGuidance");
  assert.equal(manifest.visualizationSchemaVersion, "0.1");
  assert.deepEqual(manifest.fixtures.map(({ workloadId }) => workloadId), [
    "baseline-business-documents",
    "secure-fresh-audited-pdfs",
    "multimodal-image-corpus",
    "governed-structured-aggregation",
    "relationship-heavy-multi-hop",
    "federated-routed-authorized-sources",
    "offline-local-low-latency",
    "multilingual-corpus",
    "conversational-multi-hop",
    "high-throughput-repeated-questions"
  ]);

  for (const fixture of manifest.fixtures) {
    await t.test(fixture.workloadId, async () => {
      const raw = JSON.parse(await readFile(join(fixtureDirectory, fixture.file), "utf8"));
      const actual = VisualizeRagImplementationOutputSchema.shape.guidance.parse(raw);
      const workload = phase10Workloads.find(({ id }) => id === fixture.workloadId);
      assert.ok(workload, `Missing workload input for ${fixture.workloadId}`);
      const expected = visualizeRagImplementation({
        workload: workload.input,
        alternatives: { max: fixture.maxAlternatives },
        detailLevel: "full",
        includeGraphs: true,
        includeComparisons: true
      }).guidance;
      assert.deepEqual(actual, expected, "Run npm run generate:visual-fixtures after an intentional contract-output change");
      assert.equal(actual.alternatives.length, fixture.maxAlternatives);
      assert.ok(actual.alternatives.every(({ graph }) =>
        graph && graph.views.map(({ kind }) => kind).join(",") === "system,ingestion,query,deployment,lifecycle,validation"
      ));
    });
  }
});

test("fixture set exercises renderer comparison, grouping, walkthrough, and fallback semantics", async () => {
  const manifest = JSON.parse(await readFile(join(fixtureDirectory, "manifest.json"), "utf8")) as FixtureManifest;
  const fixtures = await Promise.all(manifest.fixtures.map(async ({ file }) =>
    VisualizeRagImplementationOutputSchema.shape.guidance.parse(JSON.parse(await readFile(join(fixtureDirectory, file), "utf8")))
  ));
  assert.ok(fixtures.some(({ comparisons }) => comparisons && comparisons.length > 0));
  assert.ok(fixtures.some(({ alternatives }) => alternatives.some(({ graph }) => graph && graph.groups.length > 0)));
  assert.ok(fixtures.some(({ walkthroughs }) => walkthroughs.some(({ steps }) => steps.some(({ behavior }) => behavior === "fail-closed"))));
  assert.ok(fixtures.some(({ alternatives }) => alternatives.some(({ graph }) => graph && graph.edges.some(({ relationship }) => relationship === "fallback-to"))));
  assert.ok(fixtures.every(({ walkthroughs }) => walkthroughs.length > 0));
});
