import type { VectorDatabase } from "../../schemas/knowledge.js";

// Vendor facts drift faster than the rest of the knowledge base: a store adds hybrid search,
// changes its license, or launches a managed tier. The vector-database catalog is the only
// section made of named products, so it is reviewed on the three-month cadence the evidence
// policy sets for official documentation, not the 180 days `report:stale` allows everything.
// This module builds the checklist a reviewer works through; it makes no network calls and
// changes no data.

export const defaultVendorReviewAgeDays = 90;

// The fields a vendor can change with a release, in the order a reviewer checks them.
const driftFields = [
  "deployment", "license", "licenseNotes", "editionNotes", "metadataFiltering", "filteredSearch", "hybridSearch",
  "multiVector", "quantization", "hnsw", "gpuSupport", "builtInInference", "storageTier"
] as const satisfies readonly (keyof VectorDatabase)[];

export interface VendorReviewItem {
  id: string;
  name: string;
  lastReviewed: string;
  ageDays: number;
  // Recorded value of each fact to verify against the vendor's current documentation.
  facts: Array<{ field: string; value: string }>;
  // Facts recorded as "unknown": the review should try to settle these.
  unknownFields: string[];
  sources: Array<{ title: string; url?: string }>;
}

export function vendorReviewItems(
  databases: readonly VectorDatabase[],
  today: Date,
  maxAgeDays = defaultVendorReviewAgeDays
): VendorReviewItem[] {
  return databases
    .map((database) => {
      const ageMs = today.getTime() - new Date(`${database.lastReviewed}T00:00:00Z`).getTime();
      const facts = driftFields
        .filter((field) => database[field] !== undefined)
        .map((field) => {
          const value = database[field];
          return { field, value: Array.isArray(value) ? value.join(", ") : String(value) };
        });
      return {
        id: database.id,
        name: database.name,
        lastReviewed: database.lastReviewed,
        ageDays: Math.floor(ageMs / 86_400_000),
        facts,
        unknownFields: facts.filter(({ value }) => value === "unknown").map(({ field }) => field),
        sources: database.citations.map(({ title, url }) => ({ title, ...(url ? { url } : {}) }))
      };
    })
    .filter(({ ageDays }) => ageDays > maxAgeDays)
    .sort((left, right) => right.ageDays - left.ageDays || left.id.localeCompare(right.id));
}

export function renderVendorReview(items: readonly VendorReviewItem[], total: number, maxAgeDays: number): string {
  if (items.length === 0) return `All ${total} vector-database entries were reviewed within the last ${maxAgeDays} days.`;
  const lines = [
    "# Vendor review checklist",
    "",
    `${items.length} of ${total} vector-database entries were last reviewed more than ${maxAgeDays} days ago.`,
    "For each one, open the sources, compare every recorded fact with the vendor's current documentation,",
    "correct `data/knowledge/vector-databases.json` where it differs, and set `lastReviewed` to today's date.",
    "Set the date even when nothing changed: it records that the entry was checked.",
    ""
  ];
  for (const item of items) {
    lines.push(`## ${item.name} (\`${item.id}\`)`, "", `Last reviewed ${item.lastReviewed}, ${item.ageDays} days ago.`, "");
    for (const { field, value } of item.facts) lines.push(`- [ ] ${field}: ${value}`);
    if (item.unknownFields.length > 0) lines.push("", `Recorded as unknown, settle if the documentation now says: ${item.unknownFields.join(", ")}.`);
    lines.push("", "Sources:");
    for (const { title, url } of item.sources) lines.push(`- ${title}${url ? `: ${url}` : ""}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}
