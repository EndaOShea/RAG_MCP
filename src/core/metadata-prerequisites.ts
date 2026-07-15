import type { TaskIntentInference } from "../../schemas/capabilities.js";

export type MetadataPrerequisite = {
  field: string;
  purpose: string;
};

export type MetadataPrerequisiteContract = {
  schemaVersion: "0.1";
  appliesToIntent: "claim-verification";
  prerequisites: MetadataPrerequisite[];
  warning: string;
};

export function buildMetadataPrerequisites(
  inference: TaskIntentInference
): MetadataPrerequisiteContract | undefined {
  if (inference.primaryIntent !== "claim-verification") return undefined;
  return {
    schemaVersion: "0.1",
    appliesToIntent: "claim-verification",
    prerequisites: [
      {
        field: "authority-status",
        purpose: "Distinguish authoritative versions from non-authoritative ones (for example executed versus draft, filed versus preliminary, published versus preprint) so verification never cites a non-authoritative version."
      },
      {
        field: "applicability-window",
        purpose: "Record effective, expiry, or applicability dates so evidence is matched to the claim's time frame."
      },
      {
        field: "party-or-entity-roles",
        purpose: "Record which parties or entities each statement binds so evidence is scoped to the correct subject."
      },
      {
        field: "supersession-links",
        purpose: "Link amendments, restatements, retractions, and errata to the versions they supersede so a superseded version is never cited as current."
      }
    ],
    warning: "Each field is an ingestion acquisition task: if the corpus cannot supply it, record that gap explicitly before evaluation instead of assuming it exists. The record store's version-lineage requirement depends on these fields."
  };
}
