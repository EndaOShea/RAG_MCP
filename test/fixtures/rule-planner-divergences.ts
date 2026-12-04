// Reviewed differences between the decision rules (data/knowledge/decision-rules.json) and the
// compositional planner (src/core/planner/). test/rule-planner-agreement.test.ts turns each rule
// into a planner workload and compares what the rule recommends with what the planner does.
//
// An entry here means: the rule recommends this pattern, and for the same workload the planner
// neither selects it, offers it as optional, nor keeps it as an eligible alternative foundation.
//   not-considered  no planner trigger adds the component for this workload
//   excluded        the foundation fails a hard constraint for this workload
//   rejected        the component was triggered and then rejected (conflict, scale, or latency)
//
// Keys are the rule ID, with the `any` condition in brackets when the rule has alternatives.
// Remove an entry when the two are brought back in line; add one only for an intended difference.

// Rules whose first, leading recommendation the planner does not act on. These are the
// differences most worth closing, because the rule's main advice never reaches a design.
// There are none today; keep it that way unless a gap is intended.
export const leadingRecommendationGaps: string[] = [];

export const reviewedDivergences: Record<string, string[]> = {
  // The trait is a hard requirement in the planner, so the general-purpose foundation the rule
  // lists as a fallback is excluded rather than kept as an alternative.
  "relationship-heavy": ["hybrid-rag excluded"],
  "sql-structured": ["router-rag not-considered", "hybrid-rag excluded"],
  // Page-image retrieval needs page-based formats, so it is excluded for a plain image corpus.
  "multimodal-content[fileTypes=image]": ["hybrid-rag excluded", "visual-document-rag excluded"],
  "multimodal-content[fileTypes=slide_deck]": ["hybrid-rag excluded"],
  "multimodal-content[fileTypes=scanned_pdf]": ["hybrid-rag excluded"],

  // Parent-child context is added from PDF formats, long documents, or business-critical
  // workloads, not from these traits.
  codebase: ["parent-child-rag not-considered"],
  "table-heavy": ["parent-child-rag not-considered"],
  "offline-local": ["parent-child-rag not-considered"],
  "ambiguous-chunks": ["parent-child-rag not-considered"],
  "citation-sensitive": ["parent-child-rag not-considered"],

  // Corrective retrieval is added only for the `abstention` trait.
  "self-checking-required": ["corrective-rag not-considered"],
  "multi-hop": ["corrective-rag not-considered"],
  "parallel-evidence": ["corrective-rag not-considered"],

  // Adaptive retrieval is added only for the `dynamic` trait.
  "latency-cost-sensitive": ["adaptive-rag not-considered"],
  "high-throughput": ["adaptive-rag not-considered"],
  "temporal-content": ["adaptive-rag not-considered"],

  // Routing is added for the `routing` and `federated` traits and the api_json format.
  "multilingual-content": ["router-rag not-considered"],

  // Mandatory controls come from their own requirement (`permissions`, `freshness`, `temporal`), not from
  // a neighbouring trait.
  "federated-sources": ["permissioned-rag not-considered"],
  "dynamic-complexity": ["freshness-aware-rag not-considered"],

  // The rule lists a second orchestration or session component as a companion; the planner
  // adds only the one the trait names.
  "cross-document-synthesis": ["agentic-rag not-considered"],
  "deep-research": ["agentic-rag not-considered"],
  "agent-memory": ["conversational-rag not-considered"]
};
