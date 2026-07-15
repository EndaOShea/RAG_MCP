# Component-capability selection contract 1.0

Application version 0.5.0 adds a canonical capability-selection layer to the existing RAG architecture planner. Users describe the useful-result relationship in ordinary language under `workload.task.description` and may add representative strings under `workload.task.examples`. They do not select task labels, model families, reranker objectives, or embedding architectures.

The end-to-end response remains in the existing v0.2 MCP envelope. The new contract is additive at:

```text
structuredContent.result.capabilitySelection
```

`capabilitySelection.schemaVersion` is `1.0`. It contains the inferred task intent, inference evidence and confidence, component-specific requirements, compatibility policy, exact-artifact resolution policy, and caller instructions. The knowledge manifest version `2026.07.15-capabilities-1` adds `data/knowledge/task-intent-profiles.json`; the profiles are curated semantics, not a fast-changing model catalogue.

## Inference and clarification

The initial typed intents are `fact-lookup`, `semantic-similarity`, `counterargument-retrieval`, `claim-verification`, `exact-identifier-lookup`, `multi-hop-relationship`, and `conversational-followup`. These labels are output, never required user input.

When wording names a high-impact relationship, the MCP returns `status: inferred` with the matching intent and evidence. When ordinary language does not distinguish the relationship, analysis returns `status: clarification-required` and asks:

> Should a useful result answer, support, contradict, oppose, match exactly, or simply discuss the query?

The question is intentionally about useful behavior. It never asks the user to choose a cross-encoder, NLI model, embedding architecture, or vendor.

If no task evidence is supplied, the capability contract remains `unresolved` for backward compatibility with existing typed workloads. A selected architecture may still be returned, but intent-sensitive requirements have `resolutionStatus: unresolved-intent`, no neutral training objective, and `genericFallbackAllowed: false`.

## Component coverage

Every design returns requirements for document processing, OCR, record storage, query processing, embeddings, chunking, sparse retrieval, dense retrieval, vector/search storage, fusion, reranking, context packing, generation, judging, and operations. `required` states whether the composed architecture needs that slot. Shared fields cover inferred intent, capabilities, prohibitions, constraints, artifact resolution, and a success gate. The `metadata` object is component-specific—for example, rerankers expose the required training objective and supported/unsuitable intents, while stores expose lexical/dense support, pre-retrieval ACL behavior, isolation, update mode, and fusion.

All requirements are rendered in the text explanation as well as returned in structured content.

## Counterargument regression example

Input:

```json
{
  "workload": {
    "task": {
      "description": {
        "strength": "required",
        "value": "Retrieve the best counterargument addressing the same issue from an opposing stance."
      }
    },
    "corpus": {
      "documentCount": { "strength": "context", "value": 5000 },
      "languages": { "strength": "required", "value": ["en"] }
    },
    "security": { "aclStrategy": { "strength": "required", "value": "none" } },
    "reliability": { "localOnly": { "strength": "required", "value": true } },
    "operational": { "existingInfrastructure": { "strength": "context", "value": ["cpu"] } }
  }
}
```

The reranker portion of the response is:

```json
{
  "component": "reranker",
  "required": true,
  "resolutionStatus": "requirements-defined",
  "taskIntent": "counterargument-retrieval",
  "inferenceConfidence": "high",
  "inferenceEvidence": [
    "Retrieve the best counterargument addressing the same issue from an opposing stance."
  ],
  "requiredCapabilities": [
    "topic-alignment",
    "documented-training-objective",
    "opposing-stance-awareness"
  ],
  "preferredCapabilities": [],
  "prohibitedCapabilities": ["external-only-service"],
  "unsuitableFamilies": [
    {
      "family": "question-passage-relevance",
      "reason": "Topical question-passage relevance does not establish an opposing stance."
    },
    {
      "family": "ms-marco-style-question-passage",
      "reason": "MS MARCO-style relevance evidence alone does not demonstrate opposing-stance awareness."
    }
  ],
  "constraints": {
    "languages": ["en"],
    "modalities": ["text"],
    "deployment": ["local"],
    "devices": ["cpu"],
    "offlineRequired": false,
    "externalServicesAllowed": false,
    "privacy": ["no-external-processing"],
    "licensing": ["record license identifier and commercial-use constraints"]
  },
  "artifactResolution": {
    "responsibility": "calling-llm",
    "exactArtifactRequired": true,
    "genericFallbackAllowed": false,
    "noSuitableArtifactIsValid": true,
    "primarySourceEvidenceRequired": true,
    "versionAndRevisionRequired": true
  },
  "successGate": {
    "baseline": "same architecture without reranking",
    "metric": "ndcg@10-uplift",
    "operator": ">",
    "value": 0
  },
  "metadata": {
    "trainingObjective": "topic-aligned opposing-stance relevance",
    "supportedIntents": ["counterargument-retrieval"],
    "unsuitableIntents": ["fact-lookup"],
    "domains": [],
    "inputContract": "query plus bounded candidate passage; preserve task intent and candidate provenance",
    "resourceRequirements": ["cpu"]
  }
}
```

A generic MS MARCO-style question-passage reranker fails because its objective and primary evidence do not establish `opposing-stance-awareness`. English support and CPU feasibility cannot make it compatible.

## Ambiguous workload response

For `"Find the most relevant passage about the query."`, `analyze_rag_specification` includes:

```json
{
  "taskIntentInference": {
    "schemaVersion": "1.0",
    "status": "clarification-required",
    "candidateIntents": [],
    "confidence": "low",
    "evidence": [
      "The task wording does not identify what relationship makes a result useful."
    ],
    "clarification": {
      "question": "Should a useful result answer, support, contradict, oppose, match exactly, or simply discuss the query?",
      "reason": "That distinction changes retrieval, reranking, and evaluation requirements.",
      "plainLanguageOptions": [
        "answer it",
        "support it",
        "contradict it",
        "oppose it",
        "match exact terms",
        "simply discuss it"
      ]
    }
  },
  "canSelectArchitecture": false
}
```

## Exact-artifact validation

After researching a candidate, call `validate_component_artifact` with one returned requirement and a candidate record. Compatibility is ordered by task objective and required-capability evidence, then prohibitions, deployment/privacy/language/resource constraints, reproducibility, and finally performance or convenience. Required capabilities need primary-source evidence. Exact version and immutable revision are mandatory.

The literal candidate value `"no-suitable-artifact-found"` is an accepted resolution. It is preferable to an unevidenced generic fallback.
