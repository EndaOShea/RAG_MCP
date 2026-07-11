# Planner policy v0.2

The compositional planner applies decisions in this order: specification validation, mandatory-control derivation, hard-constraint filtering, foundation scoring, component composition, and confidence calculation. A soft score can never restore a candidate rejected by a hard constraint.

## Hard-constraint policy

- Local or offline requirements reject patterns declared with no local support. Partial support lowers capability certainty and must be resolved during implementation planning.
- Authorization requirements admit only foundations with metadata-filtered retrieval or a validated compatibility relationship with the permission control.
- Explicit `hybrid`, `structured`, `graph`, and `multimodal` constraints require the corresponding capability. Required structured query types, relationship traits, and non-text modalities derive the same hard requirements.
- Document and estimated chunk counts are checked against curated maximum capacity declarations.
- A required `low_latency` constraint or p95 target of 500 ms or less rejects patterns with a high qualitative latency declaration.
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

The result returns each raw score, weight, weighted score, and explanation. Equal totals use this explicit policy priority: hybrid, naive dense, multimodal, structured, graph, late interaction, then federated retrieval. This order is a conservative default for unresolved ties and is not derived from source order or names.

## Confidence policy

Confidence combines specification completeness (35%), evidence confidence (25%), capability certainty (20%), and separation between the top candidates (20%). Scores of 80 or greater are high confidence, scores of 60–79.99 are medium, and lower scores are low.

Candidate-separation scores are 100 for a gap of at least 20 points, 80 for at least 10, 60 for at least 5, and 40 for closer candidates. Missing clarification groups reduce completeness according to their decision impact. The result returns the highest-impact unresolved questions as information gains.
