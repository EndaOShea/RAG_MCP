# Planner policy v0.2

The compositional planner applies decisions in this order: specification validation, mandatory-control derivation, hard-constraint filtering, foundation scoring, component composition, and confidence calculation. A soft score can never restore a candidate rejected by a hard constraint.

## Hard-constraint policy

- Local or offline requirements reject patterns declared with no local support. Partial support lowers capability certainty and must be resolved during implementation planning.
- Authorization requirements admit only foundations with metadata-filtered retrieval or a validated compatibility relationship with the permission control.
- Explicit `hybrid`, `structured`, `graph`, and `multimodal` constraints require the corresponding capability. Required structured query types, relationship traits, and non-text modalities derive the same hard requirements.
- Document and estimated chunk counts are checked against curated maximum capacity declarations.
- A required `low_latency` constraint or p95 target of 500 ms or less rejects patterns with a high qualitative latency declaration.
- Page-image retrieval satisfies a multimodal requirement only for PDF, scanned, or slide pages, and is rejected when audio or video is required.
- Full-context prompting is rejected when the estimated corpus exceeds 1,000,000 tokens, in addition to its curated limit of 200 documents. It has no authorization-aware filtering relationship, so any authorization requirement rejects it.
- The structured retrieval foundation is rejected when the workload declares formats and none of them holds structured records (`api_json`, `csv`, `spreadsheet`, `xml`), and nothing else points to structured data: no `sql-structured` or `tables` trait, no table or structured-data modality, no structured-lookup or aggregation query type, and no structured share in the content mix.
- The multimodal foundation is rejected when the workload declares formats or modalities and all of them are text only: no image, video, slide, scanned, PDF, Word, financial-report, or academic-paper format, no non-text modality, no `multimodal-content` or `scanned` trait, and no visual question answering. A workload that declares neither formats nor modalities keeps both foundations eligible, because a missing declaration is not evidence.
- Residency is provider-neutral at this phase and is enforced through the mandatory residency component. Provider-region filtering belongs to the provider catalog and implementation selector.

Every applicable exclusion is returned; evaluation does not stop after the first failure.

## Foundation scoring policy

Eligible foundations are scored from 0 to 100 in seven dimensions:

| Dimension | Weight |
| --- | ---: |
| Quality fit | 0.30 |
| Latency | 0.15 |
| Cost | 0.15 |
| Operational burden | 0.15 |
| Migration effort | 0.10 |
| Team familiarity | 0.05 |
| Evidence confidence | 0.10 |

The result returns each raw score, weight, weighted score, and explanation. Equal totals use this explicit policy priority: hybrid, naive dense, multimodal, structured, graph, late interaction, federated, page-image, full-context, then agentic search. This order is a conservative default for unresolved ties and is not derived from source order or names.

Three foundations have quality-fit rules of their own:

- Page-image retrieval scores highest when the corpus is scanned or slide pages and a requirement says the visual content carries the answer (a visual question type, an image modality, or a table or multimodal trait). Scanned or slide pages alone give a partial score.
- Full-context prompting scores highest only when the corpus is shown to be at most 200,000 tokens and does not change. The token estimate uses `totalTokens` first, then document count times average document tokens, then page counts at 500 tokens per page, then document count times maximum document tokens as an upper bound. With no size signal the fit is unproven and receives the neutral score.
- Agentic search scores highest for code corpora and code-search queries, and partially for exact-term or log lookup.

Full-context prompting and agentic search build no chunk or embedding index. A design that selects either one omits the chunking, embedding, and vector-store selections and states why.

## Component selection policy

Context and enhancement components are added from declared formats, traits, and query types, then checked against the selected components. A component is rejected, with the reason returned, when it conflicts with a selected component or duplicates a responsibility that one already owns. Optional components that would be rejected this way are not offered. The design summary lists every rejected context or enhancement component, with its reason, under "Components considered and not selected".

- A required `temporal` trait makes the freshness and deletion control mandatory, the same as a required `freshness` trait.
- The `routing` and `federated` traits and the `api_json` format add routing orchestration.
- The `agent-memory` trait adds the agent memory enhancement.
- The `deep-research` trait adds deep research orchestration.
- The `synthesis` trait adds the summary hierarchy (RAPTOR) when the document count is unknown or inside the range the pattern was reviewed for, 1,000 to 1,000,000 documents. Outside that range it is rejected with the count in the reason. A `synthesis` query type without the trait offers the summary hierarchy as an optional component instead.
- The `self_checking` trait adds the evidence critique enhancement (Self-RAG).
- The `parallel-evidence` trait adds the speculative answer enhancement.
- The `agentic-workflow` trait adds agentic orchestration. It is evaluated after routing, adaptive retrieval, and deep research, so when one of those is selected the agent is rejected with the conflict or duplicate-responsibility reason.
- Under a strict latency requirement (a required `low_latency` constraint or a required p95 of 500 ms or less), every enhancement whose source pattern declares high latency is rejected with that reason. This is the same rule the hard constraints apply to foundations. Today it covers corrective retrieval, multi-hop orchestration, agentic orchestration, evidence critique, and deep research. The abstention policy is still selected when the workload asks for abstention.

## Confidence policy

Confidence combines specification completeness (35%), evidence confidence (25%), capability certainty (20%), and separation between the top candidates (20%). Scores of 80 or greater are high confidence, scores of 60–79.99 are medium, and lower scores are low.

Candidate-separation scores are 100 for a gap of at least 20 points, 80 for at least 10, 60 for at least 5, and 40 for closer candidates. Missing clarification groups reduce completeness according to their decision impact. The result returns the highest-impact unresolved questions as information gains.
