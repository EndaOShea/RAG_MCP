import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import {
  renderScenarioReview,
  scenarioReviewDocumentPath,
  scenarioReviewsPath,
  type ScenarioReviews
} from "../test/support/scenario-review.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const reviews = JSON.parse(await readFile(join(repositoryRoot, scenarioReviewsPath), "utf8")) as ScenarioReviews;
await writeFile(join(repositoryRoot, scenarioReviewDocumentPath), renderScenarioReview(reviews), "utf8");
console.log(`Wrote ${scenarioReviewDocumentPath}`);
