import type { BlueprintProvenance, IngestionStep, PolicyContract, RecordContract } from "../../../schemas/blueprint.js";
import type { WorkloadSpecification } from "../../../schemas/workload.js";
import { knownValue, policy, policyProvenance, requirementProvenance } from "./shared.js";

const recordProvenance = policyProvenance("blueprint-record-contract-v0.2", "Canonical records preserve stable identity, versions, and source lineage.");

export interface IngestionBlueprint {
  dag: IngestionStep[];
  records: RecordContract[];
  lineagePolicy: PolicyContract;
  deletionPolicy: PolicyContract;
  failedDocumentPolicy: PolicyContract;
}

// Step names for foundations that publish something other than chunk indexes. The step
// identifiers, inputs, and outputs are unchanged so every design keeps one ingestion contract.
const foundationStepNames: Record<string, Record<string, string>> = {
  "visual-document-rag": {
    "derive-content": "Render page images and modality records",
    "write-indexes": "Write the versioned page-image index"
  },
  "full-context-rag": {
    "derive-content": "Create citable sections and modality records",
    "write-indexes": "Write the versioned corpus snapshot",
    "publish-version": "Atomically publish the snapshot version"
  },
  "agentic-search-rag": {
    "derive-content": "Create addressable file records and modality records",
    "write-indexes": "Write the permitted file catalog",
    "publish-version": "Atomically publish the catalog version"
  }
};

export function generateIngestionBlueprint(specification: WorkloadSpecification, foundationId?: string): IngestionBlueprint {
  const stepNames = foundationId ? foundationStepNames[foundationId] ?? {} : {};
  const formats = knownValue(specification.corpus?.formats) ?? [];
  const hasTables = formats.some((format) => ["csv", "spreadsheet", "database"].includes(format));
  const hasImages = formats.some((format) => ["image", "scanned_pdf", "pdf"].includes(format));
  const freshnessSla = knownValue(specification.ingestion?.freshnessSlaMs);
  const steps: IngestionStep[] = [
    step("receive-source", 1, "Receive and fingerprint source", [], ["source"], ["source-record"], ["Source URI is present", "Content hash is reproducible"]),
    step("extract-document", 2, "Extract normalized document", ["receive-source"], ["source-record"], ["document-record"], ["Extraction completed", "Text or supported modality is non-empty"]),
    step("quality-gate", 3, "Validate extraction quality", ["extract-document"], ["document-record"], ["validated-document"], ["Encoding is valid", "Page and section coverage meets the configured threshold"]),
    step("derive-content", 4, "Create chunks and modality records", ["quality-gate"], ["validated-document"], ["chunk-record", ...(hasTables ? ["table-record"] : []), ...(hasImages ? ["image-record"] : [])], ["Every derived record has source lineage", "Chunk boundaries are deterministic"]),
    step("attach-acl", 5, "Resolve and attach authorization metadata", ["derive-content"], ["source-record", "chunk-record"], ["authorized-records"], ["ACL snapshot is present", "Denied-by-default policy is testable"]),
    step("write-indexes", 6, "Write versioned indexes", ["attach-acl"], ["authorized-records"], ["search-index-version"], ["Record and index versions match", "A read-after-write probe succeeds"]),
    step("publish-version", 7, "Atomically publish index version", ["write-indexes"], ["search-index-version"], ["active-index-version"], ["Manifest is complete", "Previous version remains rollback-safe"])
  ];
  return {
    dag: steps,
    records: records(hasTables, hasImages),
    lineagePolicy: policy("lineage", "Store sourceId, documentId, version, extractorVersion, and offsets on every derived record.", "Quarantine records whose lineage cannot be resolved.", recordProvenance, "required"),
    deletionPolicy: policy("deletion-tombstones", "Write a source-version tombstone, remove all lineage descendants, invalidate caches, then publish a new index manifest.", "Keep the tombstone and retry idempotently until every derived store acknowledges deletion.", specification.ingestion?.deletionSlaMs ? requirementProvenance("ingestion.deletionSlaMs", "The deletion SLA requires observable propagation.") : recordProvenance, "required"),
    failedDocumentPolicy: policy("failed-documents", "Quarantine failures with stage, error class, attempts, source version, and retry eligibility.", "After bounded retries, route to a dead-letter queue and alert without publishing partial records.", policyProvenance("failed-document-policy", "Partial or untraceable documents must not enter retrieval."), "required")
  };

  function step(id: string, order: number, name: string, dependsOn: string[], inputs: string[], outputs: string[], qualityGates: string[]): IngestionStep {
    return {
      id, order, name: stepNames[id] ?? name, dependsOn, inputs, outputs, qualityGates,
      failureAction: "Record the failed stage, quarantine partial output, and retry idempotently through the failed-document policy.",
      disposition: "required",
      provenance: freshnessSla !== undefined
        ? requirementProvenance("ingestion.freshnessSlaMs", `The ${freshnessSla} ms freshness SLA requires an ordered, measurable ingestion path.`)
        : policyProvenance("ordered-ingestion-dag", "Deterministic publication prevents partial index visibility.")
    };
  }
}

function records(hasTables: boolean, hasImages: boolean): RecordContract[] {
  const base = [
    record("source-record", [field("sourceId", "string", false, "Stable hash of tenant, connector, and source-native ID."), field("sourceUri", "string", false, "Canonical source location."), field("contentHash", "string", false, "Hash of source bytes."), field("version", "string", false, "Monotonic or content-addressed source version."), field("deletedAt", "timestamp", true, "Deletion tombstone time.")]),
    record("document-record", [field("documentId", "string", false, "Stable ID derived from sourceId."), field("sourceId", "string", false, "Owning source."), field("version", "string", false, "Document extraction version."), field("text", "string", false, "Normalized extracted text."), field("extractorVersion", "string", false, "Reproducible extraction implementation."), field("aclSnapshotId", "string", false, "Authorization metadata version.")]),
    record("chunk-record", [field("chunkId", "string", false, "Stable hash of documentId, version, boundary policy, and ordinal."), field("documentId", "string", false, "Parent document."), field("parentChunkId", "string", true, "Optional parent context record."), field("text", "string", false, "Retrievable text."), field("startOffset", "integer", false, "Inclusive normalized-text offset."), field("endOffset", "integer", false, "Exclusive normalized-text offset."), field("sectionPath", "string[]", false, "Document hierarchy."), field("aclSnapshotId", "string", false, "Authorization filter key.")]),
    record("acl-record", [field("aclSnapshotId", "string", false, "Stable authorization snapshot ID."), field("tenantId", "string", false, "Tenant security boundary."), field("principals", "string[]", false, "Users, groups, or roles allowed by the snapshot."), field("policyVersion", "string", false, "Policy used to compute access.")])
  ];
  if (hasTables) base.push(record("table-record", [field("tableId", "string", false, "Stable table identity."), field("documentId", "string", false, "Source document."), field("schema", "json", false, "Normalized columns and types."), field("rows", "json[]", false, "Structured row values."), field("aclSnapshotId", "string", false, "Authorization filter key.")]));
  if (hasImages) base.push(record("image-record", [field("imageId", "string", false, "Stable image identity."), field("documentId", "string", false, "Source document."), field("page", "integer", true, "Source page."), field("caption", "string", true, "Extracted or generated description."), field("assetUri", "string", false, "Immutable asset location."), field("aclSnapshotId", "string", false, "Authorization filter key.")]));
  return base;
}

function record(id: string, fields: ReturnType<typeof field>[]): RecordContract {
  return { id, stableIdPolicy: "Derive IDs from immutable source identity, record kind, and deterministic location; never use array position alone.", versionPolicy: "Create a new immutable version for content or policy changes and atomically switch the active manifest.", fields, disposition: "required", provenance: recordProvenance };
}

function field(name: string, type: string, nullable: boolean, description: string) {
  return { name, type, nullable, description, disposition: nullable ? "optional" as const : "required" as const, provenance: recordProvenance as BlueprintProvenance[] };
}
