import { loadKnowledgeBase } from "./knowledge.js";
import { defaultVendorReviewAgeDays, renderVendorReview, vendorReviewItems } from "./vendor-review.js";

const maxAgeDays = Number.parseInt(process.env.VENDOR_REVIEW_AGE_DAYS ?? String(defaultVendorReviewAgeDays), 10);
const kb = loadKnowledgeBase();
const items = vendorReviewItems(kb.vectorDatabases, new Date(), maxAgeDays);

console.log(renderVendorReview(items, kb.vectorDatabases.length, maxAgeDays));
if (items.length > 0) process.exitCode = 1;
