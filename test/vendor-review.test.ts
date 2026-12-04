import assert from "node:assert/strict";
import test from "node:test";
import { loadKnowledgeBase } from "../src/core/knowledge.js";
import { defaultVendorReviewAgeDays, renderVendorReview, vendorReviewItems } from "../src/core/vendor-review.js";

const kb = loadKnowledgeBase();
const daysAfter = (date: string, days: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000);

test("a vector-database entry falls due the day after the review window closes", () => {
  const [database] = kb.vectorDatabases;
  const onTheLimit = vendorReviewItems([database], daysAfter(database.lastReviewed, defaultVendorReviewAgeDays));
  assert.deepEqual(onTheLimit, []);

  const [due] = vendorReviewItems([database], daysAfter(database.lastReviewed, defaultVendorReviewAgeDays + 1));
  assert.equal(due.id, database.id);
  assert.equal(due.ageDays, defaultVendorReviewAgeDays + 1);
  assert.deepEqual(due.sources.map(({ title }) => title), database.citations.map(({ title }) => title));
  assert.ok(due.facts.some(({ field, value }) => field === "hybridSearch" && value === database.hybridSearch));
  assert.ok(due.facts.some(({ field, value }) => field === "deployment" && value === database.deployment.join(", ")));
});

test("the oldest entries come first and unknown facts are called out", () => {
  const farFuture = new Date("2100-01-01T00:00:00Z");
  const items = vendorReviewItems(kb.vectorDatabases, farFuture);
  assert.equal(items.length, kb.vectorDatabases.length);
  for (let index = 1; index < items.length; index += 1) assert.ok(items[index - 1].ageDays >= items[index].ageDays);

  const withUnknown = items.find(({ unknownFields }) => unknownFields.length > 0);
  assert.ok(withUnknown, "expected at least one entry with an unknown fact");
  const rendered = renderVendorReview(items, kb.vectorDatabases.length, defaultVendorReviewAgeDays);
  assert.match(rendered, new RegExp(`Recorded as unknown, settle if the documentation now says: ${withUnknown.unknownFields.join(", ")}\\.`));
  for (const { id } of kb.vectorDatabases) assert.ok(rendered.includes(`(\`${id}\`)`), id);
});

test("an up-to-date catalog renders one line and no checklist", () => {
  const rendered = renderVendorReview([], 28, 90);
  assert.equal(rendered, "All 28 vector-database entries were reviewed within the last 90 days.");
});
