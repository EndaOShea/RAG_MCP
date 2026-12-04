import type { CompositionalArchitecturePlan, PlannedComponent } from "../../../schemas/architecture.js";
import {
  SemanticImplementationGraphSchema,
  type BlueprintGraphEdge,
  type BlueprintGraphNode,
  type BlueprintProvenance,
  type ImplementationBlueprint,
  type SemanticGraphEdge,
  type SemanticGraphNode,
  type SemanticImplementationGraph
} from "../../../schemas/blueprint.js";
import type { KnowledgeBase } from "../../../schemas/knowledge.js";
import { assertSemanticImplementationGraphIntegrity } from "../integrity.js";
import { componentProvenance, policyProvenance } from "./shared.js";

const relationshipOrder = ["requires", "feeds", "enforces", "observes", "invalidates"] as const;

export function generateComponentArchitectureGraph(
  architecture: CompositionalArchitecturePlan,
  kb: KnowledgeBase
): { nodes: BlueprintGraphNode[]; edges: BlueprintGraphEdge[] } {
  const selected = [...architecture.mandatory, ...architecture.recommended];
  const selectedById = new Map(selected.map((component) => [component.id, component]));
  const catalog = new Map(kb.architectureComponents.map((component) => [component.id, component]));
  const foundation = selected.find(({ layer }) => layer === "retrieval-foundation");
  if (!foundation) throw new Error("Semantic architecture requires a selected retrieval foundation");

  const nodes = selected.map((component) => ({
    id: component.id,
    name: component.name,
    layer: component.layer,
    disposition: disposition(component),
    provenance: componentProvenance(component.sourcePatternIds[0] ?? component.id, component.reasons.join(" "))
  }));
  const edges = new Map<string, BlueprintGraphEdge>();
  const add = (from: PlannedComponent, to: PlannedComponent, relationship: BlueprintGraphEdge["relationship"], rationale: string) => {
    const key = `${from.id}|${relationship}|${to.id}`;
    edges.set(key, {
      from: from.id,
      to: to.id,
      relationship,
      disposition: disposition(from),
      provenance: componentProvenance(from.sourcePatternIds[0] ?? from.id, rationale)
    });
  };

  for (const component of selected) {
    for (const dependencyId of catalog.get(component.id)?.relationships.requires ?? []) {
      const dependency = selectedById.get(dependencyId);
      if (dependency) add(component, dependency, "requires", `${component.id} declares ${dependency.id} as a curated dependency.`);
    }
  }
  for (const component of selected) {
    if (component.id === foundation.id) continue;
    const responsibilities = new Set(catalog.get(component.id)?.responsibilities ?? []);
    if (component.layer === "mandatory-control") {
      add(component, foundation, responsibilities.has("auditability") ? "observes" : "enforces", `${component.id} applies at the selected retrieval foundation rather than occupying a pipeline position.`);
    } else if (component.layer === "context-construction") {
      add(foundation, component, "feeds", `${component.id} constructs context from evidence returned by ${foundation.id}.`);
    } else if (component.layer === "query-enhancement") {
      if (responsibilities.has("candidate-reranking")) add(foundation, component, "feeds", "The retrieval foundation supplies bounded candidates to the reranker.");
      else add(component, foundation, "requires", `${component.id} orchestrates or augments the selected retrieval foundation.`);
    } else if (component.layer === "generation-policy") {
      add(component, component.id === "structured-tool-policy" ? selectedById.get("sql-structured-rag") ?? foundation : foundation, "enforces", `${component.id} governs evidence use and response behavior.`);
    }
  }
  const operations = selectedById.get("operations-baseline");
  if (operations) {
    for (const component of selected) {
      if (component.id !== operations.id) add(operations, component, "observes", "The operations baseline measures and governs the selected component lifecycle.");
    }
  }

  const nodeIndex = new Map(nodes.map((node, index) => [node.id, index]));
  return {
    nodes,
    edges: [...edges.values()].sort((left, right) =>
      (nodeIndex.get(left.from) ?? 0) - (nodeIndex.get(right.from) ?? 0) ||
      relationshipOrder.indexOf(left.relationship) - relationshipOrder.indexOf(right.relationship) ||
      (nodeIndex.get(left.to) ?? 0) - (nodeIndex.get(right.to) ?? 0)
    )
  };
}

export function generateSemanticImplementationGraph(
  architecture: CompositionalArchitecturePlan,
  blueprint: ImplementationBlueprint,
  _kb: KnowledgeBase
): SemanticImplementationGraph {
  const builder = new SemanticGraphBuilder();
  const recordIds = new Set(blueprint.ingestion.records.map(({ id }) => id));
  const artifactId = (id: string) => `${recordIds.has(id) ? "record" : "artifact"}:${id}`;
  const stepId = (id: string) => `ingestion:${id}`;
  const retrievalId = (id: string) => `retrieval:${id}`;
  const policyId = (category: string, id: string) => `policy:${category}:${id}`;
  const serviceId = (id: string) => `service:${id}`;
  const indexId = (id: string) => `index:${id}`;

  for (const component of [...architecture.mandatory, ...architecture.recommended]) {
    builder.node({
      id: `component:${component.id}`, sourceId: component.id, name: component.name,
      kind: "component", layer: component.layer, disposition: disposition(component),
      provenance: componentProvenance(component.sourcePatternIds[0] ?? component.id, component.reasons.join(" "))
    });
  }

  for (const record of blueprint.ingestion.records) {
    builder.node(fromContract(`record:${record.id}`, record.id, record.id, "record", "ingestion", record));
  }
  const artifactNames = new Set(blueprint.ingestion.dag.flatMap(({ inputs, outputs }) => [...inputs, ...outputs]));
  for (const name of artifactNames) {
    if (recordIds.has(name)) continue;
    builder.node({ id: artifactId(name), sourceId: name, name, kind: "artifact", layer: "ingestion", disposition: "required", provenance: policyProvenance("ingestion-artifact-contract", "The ordered ingestion DAG declares this intermediate artifact.") });
  }
  for (const step of blueprint.ingestion.dag) {
    const kind = step.id === "quality-gate" ? "quality-gate" : step.id === "publish-version" ? "publisher" : "ingestion-step";
    builder.node(fromContract(stepId(step.id), step.id, step.name, kind, "ingestion", step));
    for (const input of step.inputs) builder.edge(artifactId(input), stepId(step.id), "feeds", step.disposition, step.provenance);
    for (const output of step.outputs) builder.edge(stepId(step.id), artifactId(output), "feeds", step.disposition, step.provenance);
    for (const dependency of step.dependsOn) builder.edge(stepId(dependency), stepId(step.id), "requires", step.disposition, step.provenance);
  }
  if (recordIds.has("acl-record")) builder.edge(stepId("attach-acl"), "record:acl-record", "feeds", "required", blueprint.ingestion.records.find(({ id }) => id === "acl-record")!.provenance);
  const foundationId = architecture.recommended.find(({ layer }) => layer === "retrieval-foundation")?.id ?? "";
  const ingestionFunctionProvenance = policyProvenance("semantic-ingestion-responsibilities", "The high-level v0.2 ingestion steps expand into explicit parser, normalization, chunking, and embedding responsibilities.");
  for (const [id, name, kind] of [
    ["parse-source", "Parse source content", "parser"],
    ["normalize-document", "Normalize extracted content", "normalizer"],
    ["chunk-content", ingestionFunctionNames["chunk-content"][foundationId] ?? "Create deterministic retrieval units", "chunker"],
    ["embed-content", ingestionFunctionNames["embed-content"][foundationId] ?? "Create versioned embedding records", "embedder"]
  ] as const) builder.node({ id: stepId(id), sourceId: id, name, kind, layer: "ingestion", disposition: "required", provenance: ingestionFunctionProvenance });
  builder.edge("record:source-record", stepId("parse-source"), "feeds", "required", ingestionFunctionProvenance);
  builder.edge(stepId("parse-source"), stepId("normalize-document"), "feeds", "required", ingestionFunctionProvenance);
  builder.edge(stepId("normalize-document"), stepId("extract-document"), "feeds", "required", ingestionFunctionProvenance);
  builder.edge(artifactId("validated-document"), stepId("chunk-content"), "feeds", "required", ingestionFunctionProvenance);
  builder.edge(stepId("chunk-content"), stepId("derive-content"), "feeds", "required", ingestionFunctionProvenance);
  builder.edge("record:chunk-record", stepId("embed-content"), "feeds", "required", ingestionFunctionProvenance);
  builder.edge(stepId("embed-content"), stepId("write-indexes"), "feeds", "required", ingestionFunctionProvenance);

  for (const index of blueprint.indexes) {
    builder.node({ ...fromContract(indexId(index.id), index.id, index.purpose, "index", "ingestion", index), configuration: { recordType: index.recordType, fields: index.fields, partitioning: index.partitioning, filteringOrder: index.filteringOrder } });
    builder.edge(stepId("write-indexes"), indexId(index.id), "publishes-to", index.disposition, index.provenance);
    builder.edge(indexId(index.id), stepId("publish-version"), "feeds", index.disposition, index.provenance);
  }

  for (const stage of blueprint.retrieval.stages) {
    builder.node({ ...fromContract(retrievalId(stage.id), stage.id, stage.action, "retrieval-stage", "query", stage), configuration: { order: stage.order, ...(stage.candidateCount !== undefined ? { candidateCount: stage.candidateCount } : {}), ...(stage.timeoutMs !== undefined ? { timeoutMs: stage.timeoutMs } : {}) } });
  }
  for (let index = 1; index < blueprint.retrieval.stages.length; index += 1) {
    const previous = blueprint.retrieval.stages[index - 1];
    const current = blueprint.retrieval.stages[index];
    builder.edge(retrievalId(previous.id), retrievalId(current.id), "feeds", current.disposition, current.provenance);
  }
  for (const index of blueprint.indexes.filter(({ id }) => id !== "source-manifest")) {
    builder.edge(indexId(index.id), retrievalId("retrieve-candidates"), "feeds", index.disposition, index.provenance);
  }

  const ingestionPolicies = [blueprint.ingestion.lineagePolicy, blueprint.ingestion.deletionPolicy, blueprint.ingestion.failedDocumentPolicy];
  for (const policy of ingestionPolicies) builder.node(fromContract(policyId("ingestion", policy.id), policy.id, policy.policy, "policy", "ingestion", policy));
  builder.edge(policyId("ingestion", blueprint.ingestion.lineagePolicy.id), stepId("derive-content"), "enforces", blueprint.ingestion.lineagePolicy.disposition, blueprint.ingestion.lineagePolicy.provenance);
  builder.edge(policyId("ingestion", blueprint.ingestion.failedDocumentPolicy.id), stepId("quality-gate"), "enforces", blueprint.ingestion.failedDocumentPolicy.disposition, blueprint.ingestion.failedDocumentPolicy.provenance);

  const retrievalPolicies = [blueprint.retrieval.fusionMethod, blueprint.retrieval.deduplication, blueprint.retrieval.contextBudget];
  for (const policy of retrievalPolicies) builder.node(fromContract(policyId("retrieval", policy.id), policy.id, policy.policy, "policy", "query", policy));
  builder.edge(policyId("retrieval", blueprint.retrieval.fusionMethod.id), retrievalId(blueprint.retrieval.stages.some(({ id }) => id === "fuse-candidates") ? "fuse-candidates" : "retrieve-candidates"), "enforces", blueprint.retrieval.fusionMethod.disposition, blueprint.retrieval.fusionMethod.provenance);
  builder.edge(policyId("retrieval", blueprint.retrieval.deduplication.id), retrievalId("deduplicate"), "enforces", blueprint.retrieval.deduplication.disposition, blueprint.retrieval.deduplication.provenance);
  builder.edge(policyId("retrieval", blueprint.retrieval.contextBudget.id), retrievalId("pack-context"), "enforces", blueprint.retrieval.contextBudget.disposition, blueprint.retrieval.contextBudget.provenance);

  for (const policy of blueprint.authorization.enforcementPoints) {
    builder.node(fromContract(policyId("authorization", policy.id), policy.id, policy.policy, "policy", "governance", policy));
  }
  builder.edge(policyId("authorization", "query-scope"), retrievalId("authorize-query"), "enforces", "required", requirePolicy(blueprint.authorization.enforcementPoints, "query-scope").provenance);
  builder.edge(policyId("authorization", "retriever-filter"), retrievalId("retrieve-candidates"), "filters", "required", requirePolicy(blueprint.authorization.enforcementPoints, "retriever-filter").provenance);
  for (const stage of ["fuse-candidates", "rerank", "deduplicate", "expand-context", "pack-context"].filter((id) => blueprint.retrieval.stages.some((candidate) => candidate.id === id))) {
    builder.edge(policyId("authorization", "retriever-filter"), retrievalId(stage), "enforces", "required", requirePolicy(blueprint.authorization.enforcementPoints, "retriever-filter").provenance);
  }

  for (const policy of blueprint.freshness.policies) builder.node(fromContract(policyId("freshness", policy.id), policy.id, policy.policy, "policy", "governance", policy));
  const supersededProvenance = requirePolicy(blueprint.freshness.policies, "version-publication").provenance;
  builder.node({ id: "artifact:superseded-index-version", sourceId: "superseded-index-version", name: "Superseded index version", kind: "artifact", layer: "lifecycle", disposition: "required", provenance: supersededProvenance });
  for (const index of blueprint.indexes) builder.edge(policyId("freshness", "version-publication"), indexId(index.id), "enforces", "required", requirePolicy(blueprint.freshness.policies, "version-publication").provenance);
  builder.edge(policyId("freshness", "version-publication"), "artifact:superseded-index-version", "invalidates", "required", supersededProvenance);

  for (const policy of blueprint.generation.policies) builder.node(fromContract(policyId("generation", policy.id), policy.id, policy.policy, "policy", "query", policy));
  builder.edge(policyId("generation", "source-conflict"), policyId("generation", "grounded-answer"), "enforces", "required", requirePolicy(blueprint.generation.policies, "source-conflict").provenance);
  builder.edge(policyId("generation", "structured-tools"), policyId("generation", "grounded-answer"), "enforces", requirePolicy(blueprint.generation.policies, "structured-tools").disposition, requirePolicy(blueprint.generation.policies, "structured-tools").provenance);

  for (const policy of blueprint.caching.policies) builder.node(fromContract(policyId("caching", policy.id), policy.id, policy.policy, "policy", "operations", policy));
  for (const service of blueprint.deployment.services) builder.node(fromContract(serviceId(service.id), service.id, service.responsibility, "service", "deployment", service));
  for (const policy of blueprint.caching.policies) builder.edge(policyId("caching", policy.id), serviceId("response-cache"), "enforces", policy.disposition, policy.provenance);
  builder.edge(policyId("freshness", "cache-invalidation"), serviceId("response-cache"), "invalidates", "required", requirePolicy(blueprint.freshness.policies, "cache-invalidation").provenance);
  for (const index of blueprint.indexes) builder.edge(policyId("ingestion", blueprint.ingestion.deletionPolicy.id), indexId(index.id), "invalidates", blueprint.ingestion.deletionPolicy.disposition, blueprint.ingestion.deletionPolicy.provenance);
  builder.edge(policyId("ingestion", blueprint.ingestion.deletionPolicy.id), serviceId("response-cache"), "invalidates", blueprint.ingestion.deletionPolicy.disposition, blueprint.ingestion.deletionPolicy.provenance);
  builder.edge(policyId("ingestion", blueprint.ingestion.deletionPolicy.id), stepId("publish-version"), "enforces", blueprint.ingestion.deletionPolicy.disposition, blueprint.ingestion.deletionPolicy.provenance);

  builder.edge(serviceId("source-store"), serviceId("ingestion-queue"), "feeds", "required", requireService(blueprint, "source-store").provenance);
  builder.edge(serviceId("ingestion-queue"), serviceId("ingestion-workers"), "feeds", "required", requireService(blueprint, "ingestion-queue").provenance);
  for (const index of blueprint.indexes) builder.edge(serviceId("ingestion-workers"), indexId(index.id), "publishes-to", "required", requireService(blueprint, "ingestion-workers").provenance);
  builder.edge(serviceId("query-api"), serviceId("policy-enforcer"), "requires", "required", requireService(blueprint, "query-api").provenance);
  builder.edge(serviceId("query-api"), serviceId("retrieval-indexes"), "requires", "required", requireService(blueprint, "query-api").provenance);
  builder.edge(serviceId("query-api"), serviceId("response-cache"), "requires", requireService(blueprint, "response-cache").disposition, requireService(blueprint, "response-cache").provenance);

  for (const observer of blueprint.observability) {
    const id = `observability:${observer.id}`;
    builder.node(fromContract(id, observer.id, observer.measures.join(", "), "observability", "operations", observer));
    const targets = observer.id === "ingestion-freshness"
      ? [stepId("publish-version"), serviceId("ingestion-workers")]
      : observer.id === "authorization"
        ? [retrievalId("authorize-query"), serviceId("policy-enforcer")]
        : observer.id === "capacity"
          ? [serviceId("retrieval-indexes"), serviceId("ingestion-workers")]
          : observer.id === "availability"
            ? [serviceId("query-api"), serviceId("retrieval-indexes")]
            : [retrievalId("retrieve-candidates"), serviceId("query-api")];
    for (const target of targets) builder.edge(id, target, "observes", observer.disposition, observer.provenance);
  }

  for (const lifecycle of blueprint.lifecycle) {
    const id = `lifecycle:${lifecycle.id}`;
    builder.node(fromContract(id, lifecycle.id, lifecycle.procedure, "lifecycle", "operations", lifecycle));
  }
  builder.edge("lifecycle:backup-restore", serviceId("source-store"), "requires", "required", requireLifecycle(blueprint, "backup-restore").provenance);
  for (const index of blueprint.indexes) builder.edge("lifecycle:reindex", indexId(index.id), "publishes-to", "required", requireLifecycle(blueprint, "reindex").provenance);
  builder.edge("lifecycle:migration", serviceId("query-api"), "observes", "required", requireLifecycle(blueprint, "migration").provenance);
  builder.edge("lifecycle:configuration-rollback", serviceId("response-cache"), "invalidates", "required", requireLifecycle(blueprint, "configuration-rollback").provenance);

  const outcomeProvenance = policyProvenance("request-outcomes-v0.3", "Every request path must end in an explicit result.");
  for (const [id, name, dispositionValue] of [
    ["request-received", "Request received", "required"],
    ["answer", "Verified answer", "recommended-default"],
    ["abstention", "Explicit abstention", "required"],
    ["typed-failure", "Typed failure", "required"],
    ["approved-fallback", "Approved degraded fallback", "recommended-default"]
  ] as const) builder.node({ id: `outcome:${id}`, sourceId: id, name, kind: "outcome", layer: "query", disposition: dispositionValue, provenance: outcomeProvenance });
  builder.edge(policyId("generation", "abstention"), "outcome:abstention", "enforces", requirePolicy(blueprint.generation.policies, "abstention").disposition, requirePolicy(blueprint.generation.policies, "abstention").provenance);
  builder.edge(policyId("generation", "request-timeout"), "outcome:request-received", "enforces", requirePolicy(blueprint.generation.policies, "request-timeout").disposition, requirePolicy(blueprint.generation.policies, "request-timeout").provenance);
  builder.edge(policyId("authorization", "query-scope"), serviceId("response-cache"), "enforces", "required", requirePolicy(blueprint.authorization.enforcementPoints, "query-scope").provenance);
  builder.edge(policyId("authorization", "query-scope"), "observability:request-path", "enforces", "required", requirePolicy(blueprint.authorization.enforcementPoints, "query-scope").provenance);
  builder.edge(policyId("ingestion", blueprint.ingestion.failedDocumentPolicy.id), "outcome:typed-failure", "fallback-to", blueprint.ingestion.failedDocumentPolicy.disposition, blueprint.ingestion.failedDocumentPolicy.provenance, "Parser or quality-gate retries are exhausted");
  builder.edge("outcome:request-received", retrievalId("authorize-query"), "feeds", "required", outcomeProvenance);
  builder.edge(retrievalId("pack-context"), policyId("generation", "grounded-answer"), "feeds", "required", requirePolicy(blueprint.generation.policies, "grounded-answer").provenance);
  builder.edge(policyId("generation", "grounded-answer"), policyId("generation", "citations"), "feeds", "required", requirePolicy(blueprint.generation.policies, "citations").provenance);
  builder.edge(policyId("generation", "citations"), policyId("authorization", "citation-recheck"), "feeds", "required", requirePolicy(blueprint.authorization.enforcementPoints, "citation-recheck").provenance);
  builder.edge(policyId("authorization", "citation-recheck"), "outcome:answer", "feeds", "required", requirePolicy(blueprint.authorization.enforcementPoints, "citation-recheck").provenance);
  builder.edge(retrievalId("authorize-query"), "outcome:typed-failure", "fallback-to", "required", requirePolicy(blueprint.authorization.enforcementPoints, "query-scope").provenance, "Identity or authorization cannot be resolved");
  builder.edge(retrievalId("retrieve-candidates"), "outcome:abstention", "fallback-to", "required", requirePolicy(blueprint.generation.policies, "abstention").provenance, "Authorized retrieval is empty");
  builder.edge(retrievalId("retrieve-candidates"), "outcome:approved-fallback", "fallback-to", "recommended-default", blueprint.retrieval.fusionMethod.provenance, "One authorized retriever times out and the remaining path is explicitly approved");
  if (blueprint.retrieval.stages.some(({ id }) => id === "rerank")) builder.edge(retrievalId("rerank"), "outcome:approved-fallback", "fallback-to", "recommended-default", requireStage(blueprint, "rerank").provenance, "Reranker timeout permits pre-rerank evidence under the configured policy");
  builder.edge(retrievalId("pack-context"), "outcome:abstention", "fallback-to", "required", requirePolicy(blueprint.generation.policies, "abstention").provenance, "Packed evidence is insufficient");
  builder.edge(policyId("generation", "grounded-answer"), "outcome:abstention", "fallback-to", "required", requirePolicy(blueprint.generation.policies, "grounded-answer").provenance, "Evidence cannot support a grounded answer");
  builder.edge("outcome:request-received", "outcome:typed-failure", "fallback-to", requirePolicy(blueprint.generation.policies, "request-timeout").disposition, requirePolicy(blueprint.generation.policies, "request-timeout").provenance, "End-to-end request deadline expires");

  connectComponents(builder, architecture, blueprint);

  const graph = SemanticImplementationGraphSchema.parse(builder.build({
    schemaVersion: "0.1",
    requestPaths: [{
      id: "query-request",
      entryNodeId: "outcome:request-received",
      terminalNodeIds: ["outcome:answer", "outcome:abstention", "outcome:typed-failure", "outcome:approved-fallback"]
    }]
  }));
  assertSemanticImplementationGraphIntegrity(graph, architecture, blueprint);
  return graph;
}

class SemanticGraphBuilder {
  private readonly nodes = new Map<string, SemanticGraphNode>();
  private readonly edges = new Map<string, SemanticGraphEdge>();

  node(node: SemanticGraphNode): void { this.nodes.set(node.id, node); }

  edge(
    from: string,
    to: string,
    relationship: SemanticGraphEdge["relationship"],
    disposition: SemanticGraphEdge["disposition"],
    provenance: BlueprintProvenance[],
    condition?: string
  ): void {
    const id = `${relationship}:${from}->${to}`;
    this.edges.set(id, { id, from, to, relationship, disposition, provenance, ...(condition ? { condition } : {}) });
  }

  build(base: Pick<SemanticImplementationGraph, "schemaVersion" | "requestPaths">): SemanticImplementationGraph {
    return { ...base, nodes: [...this.nodes.values()].sort((a, b) => a.id.localeCompare(b.id)), edges: [...this.edges.values()].sort((a, b) => a.id.localeCompare(b.id)) };
  }
}

// The graph keeps one ingestion shape for every design. Foundations that build no chunk or
// embedding index reuse the same two positions for the work they do instead.
const ingestionFunctionNames: Record<"chunk-content" | "embed-content", Record<string, string>> = {
  "chunk-content": {
    "visual-document-rag": "Render each page as a retrieval unit",
    "full-context-rag": "Split sources into citable sections",
    "agentic-search-rag": "Keep source files addressable by path and line"
  },
  "embed-content": {
    "visual-document-rag": "Create versioned page-image embedding records",
    "full-context-rag": "Assemble the versioned corpus prefix",
    "agentic-search-rag": "Publish the permitted file catalog"
  }
};

function connectComponents(builder: SemanticGraphBuilder, architecture: CompositionalArchitecturePlan, blueprint: ImplementationBlueprint): void {
  for (const component of [...architecture.mandatory, ...architecture.recommended]) {
    const from = `component:${component.id}`;
    const targets = componentTargets(component.id, blueprint);
    for (const target of targets) {
      const relationship = component.layer === "mandatory-control" ? (component.id === "audit-control" ? "observes" : "enforces") : "requires";
      builder.edge(from, target, relationship, disposition(component), componentProvenance(component.sourcePatternIds[0] ?? component.id, `The ${component.id} recommendation is implemented at ${target}.`));
    }
  }
}

function componentTargets(id: string, blueprint: ImplementationBlueprint): string[] {
  const indexIds = blueprint.indexes.map((index) => `index:${index.id}`);
  const serviceIds = blueprint.deployment.services.map((service) => `service:${service.id}`);
  const mappings: Record<string, string[]> = {
    "permissioned-rag": ["policy:authorization:query-scope", "policy:authorization:retriever-filter", "policy:authorization:citation-recheck"],
    "freshness-aware-rag": ["policy:freshness:version-publication", "policy:freshness:cache-invalidation", "policy:ingestion:deletion-tombstones"],
    "local-execution-control": serviceIds,
    "residency-control": [...serviceIds, ...indexIds],
    "audit-control": ["observability:authorization", "observability:request-path"],
    "parent-child-rag": [blueprint.retrieval.stages.some((stage) => stage.id === "expand-context") ? "retrieval:expand-context" : "retrieval:pack-context"],
    "long-context-rag": ["retrieval:pack-context"],
    "contextual-retrieval-rag": ["ingestion:derive-content"],
    "reranking-enhancement": [blueprint.retrieval.stages.some((stage) => stage.id === "rerank") ? "retrieval:rerank" : "retrieval:retrieve-candidates"],
    "cache-aware-rag": ["service:response-cache", "policy:caching:cache-key", "policy:caching:cache-boundaries"],
    "citation-policy": ["policy:generation:citations", "policy:authorization:citation-recheck"],
    "abstention-policy": ["policy:generation:abstention", "outcome:abstention"],
    "structured-tool-policy": ["policy:generation:structured-tools"],
    "operations-baseline": ["observability:request-path", "lifecycle:backup-restore", "lifecycle:reindex", "lifecycle:migration", "lifecycle:configuration-rollback"]
  };
  if (mappings[id]) return mappings[id];
  const foundation = blueprint.architecture.nodes.find((node) => node.id === id)?.layer === "retrieval-foundation";
  if (foundation) return ["retrieval:retrieve-candidates", ...indexIds];
  return ["retrieval:normalize-query"];
}

function fromContract(
  id: string,
  sourceId: string,
  name: string,
  kind: SemanticGraphNode["kind"],
  layer: string,
  contract: { disposition: SemanticGraphNode["disposition"]; provenance: BlueprintProvenance[] }
): SemanticGraphNode {
  return { id, sourceId, name, kind, layer, disposition: contract.disposition, provenance: contract.provenance };
}

function disposition(component: PlannedComponent): BlueprintGraphNode["disposition"] {
  return component.status === "mandatory" ? "required" : "recommended-default";
}

function requirePolicy<T extends { id: string }>(policies: T[], id: string): T {
  const policy = policies.find((candidate) => candidate.id === id);
  if (!policy) throw new Error(`Missing blueprint policy: ${id}`);
  return policy;
}

function requireService(blueprint: ImplementationBlueprint, id: string) {
  return requirePolicy(blueprint.deployment.services, id);
}

function requireLifecycle(blueprint: ImplementationBlueprint, id: string) {
  return requirePolicy(blueprint.lifecycle, id);
}

function requireStage(blueprint: ImplementationBlueprint, id: string) {
  return requirePolicy(blueprint.retrieval.stages, id);
}
