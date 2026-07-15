# MCP migration from v0.1 to v0.2

The v0.1 tools remain callable throughout the v0.2 release line and the additive v0.3 visual-guidance work. Their removal version is **v1.0**. No legacy tool or field is removed in v0.2 or by the v0.3 visual tool.

## Response contract

New tools return LLM-readable text plus a machine-readable `structuredContent` envelope. Most focused tools keep the text compact. `design_rag_implementation` returns an extensive implementation rationale covering selection scores, controls, viable and incompatible alternatives, processing and chunking, modality handling, retrieval and reranking, embeddings, vector stores, storage contracts, scale, evaluation, and unresolved decisions.

```json
{
  "schemaVersion": "0.2",
  "knowledgeVersion": "2026.07.15-capabilities-1",
  "applicationVersion": "0.3.4",
  "result": {}
}
```

Clients should consume `structuredContent.result`; the text block is LLM-facing guidance and is not a JSON compatibility contract. Most focused tools deliberately keep it compact, while `design_rag_implementation` provides the extensive rationale described above. Legacy tools continue returning their v0.1 JSON text payload.

The additive v0.3 visual tool uses its own strict envelope and does not mutate this one. See [MCP migration from v0.2 to v0.3 visual guidance](migration-v0.3.md).

## Tool mapping

> As of v0.4.0 the v0.1 tool names in this table are removed from the server; the table remains as the migration reference.

| v0.1 tool | v0.2 replacement | Changed behavior |
|---|---|---|
| `recommend_rag_architecture` | `analyze_rag_specification`, then `design_rag_implementation` | Uses typed requirement strengths, reports missing and contradictory inputs, and composes controls separately from the retrieval foundation. |
| `recommend_chunking` | `recommend_chunking_configuration` | Same core selector with a focused v0.2 structured envelope. |
| `recommend_embedding_model_type` | `recommend_embedding_configuration` | Adds language, context, throughput, privacy, licensing, and storage inputs. |
| `recommend_vector_database` | `recommend_vector_store` | Expresses capabilities as required, preferred, or not needed instead of booleans. |
| `ingestion_pipeline_guide` | `recommend_ingestion_pipeline` | Returns an executable DAG and record contracts rather than full knowledge entries. |
| `rag_evaluation_plan` | `build_rag_evaluation_plan` | Accepts explicit targets and separates release gates from monitoring metrics. |

## Example

Old call:

```json
{ "name": "recommend_rag_architecture", "arguments": { "documentCount": 5000, "localOnly": true } }
```

New analysis call:

```json
{
  "name": "analyze_rag_specification",
  "arguments": {
    "workload": {
      "corpus": { "documentCount": { "strength": "required", "value": 5000 } },
      "security": { "aclStrategy": { "strength": "required", "value": "none" } },
      "reliability": { "localOnly": { "strength": "required", "value": true } }
    }
  }
}
```

After `canSelectArchitecture` is true, send the same workload to `design_rag_implementation`. Fields formerly returned by the monolithic recommender are now divided between its `architecture` and `blueprint` results. Unknown values are diagnosed and excluded rather than silently affecting selection.
