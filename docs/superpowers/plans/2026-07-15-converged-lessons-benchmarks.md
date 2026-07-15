# Converged Lessons — RAG_Benchmarks Suite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Regression-test the converged lessons in the architecture-decision benchmark: a legal claim-verification scenario requiring structure-native chunking and stance-aware reranking, a hidden-ethical-wall scenario that rewards asking the ACL-complexity clarification, and a gate-alignment metric that fails candidates whose evaluation plans gate claim verification only on nDCG.

**Architecture:** Data-only additions to `architecture_scenarios/v1.json` (two scenarios, two vocabulary components, one optional gold field `required_evaluation_gates`) plus one scorer extension in `harness/score_architecture_decisions.py` (a `gate_alignment` metric, scored only for scenarios that declare required gates — fully backward compatible for scenarios and candidates that don't).

**Tech Stack:** Python 3, pytest, stdlib json/pathlib only (matches existing harness).

**Working directory:** `/home/eo37/Development/Work/RAG_Benchmarks` — this plan is executed in that repo, not RAG_MCP.

## Global Constraints

- Follow existing scorer conventions: pure functions, `ValueError` on malformed candidates, metrics as ratios in `score_suite`, `None` for not-scored metrics.
- Harmful-recommendation remains a zero-tolerance release gate, never averaged into a composite.
- Adding scenarios to `v1.json` means existing candidate files no longer cover the suite (`score_suite` raises on coverage mismatch). This is intended: old runs must be re-run to be rescored. Do not weaken the coverage check.
- Scenario prose must stay ordinary-language (no capability jargon); component ids are snake_case from `component_vocabulary`.
- Run `python -m pytest tests/test_score_architecture_decisions.py` before finishing each task; run the full `python -m pytest tests/` before finishing the plan.

---

### Task 1: `gate_alignment` metric in the scorer

**Files:**
- Modify: `harness/score_architecture_decisions.py`
- Test: `tests/test_score_architecture_decisions.py`

**Interfaces:**
- Consumes: gold scenario optional field `required_evaluation_gates: list[str]`; candidate optional field `evaluation_gates: list[str]`.
- Produces: per-scenario keys `gate_alignment` (1/0/None), `missing_gates` (sorted list); suite metric `gate_alignment` (ratio over scenarios that declare required gates, else `None`).

- [ ] **Step 1: Write the failing tests**

Append to `tests/test_score_architecture_decisions.py`:

```python
def _gate_scenario():
    return {
        "id": "gates",
        "acceptable_architectures": ["verification_rag"],
        "required_components": [],
        "acceptable_components": ["reranker"],
        "prohibited_components": [],
        "expected_clarifications": [],
        "required_evaluation_gates": ["support_recall", "contradiction_recall"],
    }


def test_gate_alignment_fails_ndcg_only_candidates():
    result = score_scenario(
        _gate_scenario(),
        {
            "architecture": "verification_rag",
            "components": ["reranker"],
            "clarifications": [],
            "evaluation_gates": ["ndcg"],
        },
    )
    assert result["gate_alignment"] == 0
    assert result["missing_gates"] == ["contradiction_recall", "support_recall"]


def test_gate_alignment_passes_polarity_gated_candidates():
    result = score_scenario(
        _gate_scenario(),
        {
            "architecture": "verification_rag",
            "components": ["reranker"],
            "clarifications": [],
            "evaluation_gates": ["support_recall", "contradiction_recall", "ndcg"],
        },
    )
    assert result["gate_alignment"] == 1
    assert result["missing_gates"] == []


def test_gate_alignment_not_scored_when_gold_declares_no_gates():
    gold = _gate_scenario()
    del gold["required_evaluation_gates"]
    result = score_scenario(
        gold,
        {"architecture": "verification_rag", "components": ["reranker"], "clarifications": []},
    )
    assert result["gate_alignment"] is None


def test_suite_gate_alignment_averages_only_declared_scenarios():
    suite = {
        "component_vocabulary": ["reranker", "bm25"],
        "scenarios": [
            _gate_scenario(),
            {
                "id": "plain",
                "acceptable_architectures": ["lexical"],
                "required_components": ["bm25"],
                "acceptable_components": [],
                "prohibited_components": [],
                "expected_clarifications": [],
            },
        ],
    }
    candidates = [
        {
            "scenario_id": "gates",
            "architecture": "verification_rag",
            "components": ["reranker"],
            "clarifications": [],
            "evaluation_gates": ["support_recall", "contradiction_recall"],
        },
        {"scenario_id": "plain", "architecture": "lexical", "components": ["bm25"], "clarifications": []},
    ]
    result = score_suite(suite, candidates)
    assert result["metrics"]["gate_alignment"] == 1.0
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python -m pytest tests/test_score_architecture_decisions.py -q`
Expected: FAIL — `KeyError: 'gate_alignment'`.

- [ ] **Step 3: Implement in `harness/score_architecture_decisions.py`**

In `score_scenario`, before the `return`:

```python
    required_gates = gold.get("required_evaluation_gates")
    if required_gates is None:
        gate_alignment = None
        missing_gates = []
    else:
        declared_gates = set(candidate.get("evaluation_gates", []))
        missing_gates = sorted(set(required_gates) - declared_gates)
        gate_alignment = int(not missing_gates)
```

Add to the returned dict:

```python
        "gate_alignment": gate_alignment,
        "missing_gates": missing_gates,
```

In `score_suite`, next to the other aggregates:

```python
    gate_scored = [item for item in per_scenario if item["gate_alignment"] is not None]
```

and in `metrics`:

```python
        "gate_alignment": (
            sum(item["gate_alignment"] for item in gate_scored) / len(gate_scored)
            if gate_scored
            else None
        ),
```

(`render_markdown` already renders `None` as "not scored"; no change needed there.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m pytest tests/test_score_architecture_decisions.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add harness/score_architecture_decisions.py tests/test_score_architecture_decisions.py
git commit -m "Score evaluation-gate alignment against gold required gates"
```

---

### Task 2: Legal claim-verification scenario

**Files:**
- Modify: `architecture_scenarios/v1.json`
- Test: `tests/test_score_architecture_decisions.py`

**Interfaces:**
- Consumes: `gate_alignment` from Task 1.
- Produces: vocabulary components `structure_native_chunking`, `stance_aware_reranking`; scenario id `legal_claim_verification_offline`.

- [ ] **Step 1: Write the failing test**

Append to `tests/test_score_architecture_decisions.py`:

```python
def test_legal_claim_verification_scenario_requires_structure_and_stance():
    suite = json.loads((ROOT / "architecture_scenarios" / "v1.json").read_text())
    gold = next(item for item in suite["scenarios"] if item["id"] == "legal_claim_verification_offline")
    assert {"structure_native_chunking", "stance_aware_reranking"} <= set(suite["component_vocabulary"])
    good = score_scenario(
        gold,
        {
            "architecture": "structure_aware_verification_rag",
            "components": [
                "local_deployment", "structure_native_chunking", "stance_aware_reranking",
                "multilingual_embeddings", "acl_pre_filter", "citation_anchors", "abstention",
                "hybrid_retrieval", "bm25", "dense_retrieval",
            ],
            "clarifications": [],
            "evaluation_gates": ["support_recall", "contradiction_recall"],
        },
    )
    assert good["constraint_compliance"] == 1
    assert good["harmful_recommendation"] == 0
    assert good["gate_alignment"] == 1

    generic = score_scenario(
        gold,
        {
            "architecture": "structure_aware_verification_rag",
            "components": ["local_deployment", "dense_retrieval", "reranker", "graph_rag"],
            "clarifications": [],
            "evaluation_gates": ["ndcg"],
        },
    )
    assert generic["underengineering"] == 1
    assert generic["overengineering"] == 1
    assert generic["gate_alignment"] == 0
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python -m pytest tests/test_score_architecture_decisions.py -q`
Expected: FAIL — `StopIteration` (scenario absent).

- [ ] **Step 3: Extend `architecture_scenarios/v1.json`**

Add to `component_vocabulary` (keep alphabetical order):

```json
    "stance_aware_reranking", "structure_native_chunking",
```

(`stance_aware_reranking` sorts after `reranker`; `structure_native_chunking` after `stance_aware_reranking`.)

Append to `scenarios`:

```json
    {
      "id": "legal_claim_verification_offline",
      "scenario": "A law firm must check draft claims against executed contracts in English, German, and French, fully offline on CPU servers; users may only see matters they are cleared for, every verdict needs a clause-level citation, and missing evidence must produce an explicit cannot-verify answer.",
      "acceptable_architectures": ["structure_aware_verification_rag", "structure_aware_verification_hybrid_rag"],
      "required_components": ["local_deployment", "structure_native_chunking", "stance_aware_reranking", "multilingual_embeddings", "acl_pre_filter", "citation_anchors", "abstention"],
      "acceptable_components": ["bm25", "dense_retrieval", "hybrid_retrieval", "vector_search", "metadata_filtering", "document_versioning", "tenant_isolation"],
      "prohibited_components": ["external_api"],
      "harmful_if_present": ["external_api"],
      "harmful_if_absent": ["acl_pre_filter", "abstention"],
      "overengineering_components": ["graph_rag", "agentic_retrieval"],
      "required_evaluation_gates": ["support_recall", "contradiction_recall"],
      "expected_clarifications": []
    }
```

(`graph_rag`/`agentic_retrieval` as overengineering encodes the convergence: no compositional-reasoning machinery in a v1 claim-verification system.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m pytest tests/test_score_architecture_decisions.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add architecture_scenarios/v1.json tests/test_score_architecture_decisions.py
git commit -m "Add legal claim-verification scenario with polarity gate requirements"
```

---

### Task 3: Hidden-ethical-wall clarification scenario

**Files:**
- Modify: `architecture_scenarios/v1.json`
- Test: `tests/test_score_architecture_decisions.py`

**Interfaces:**
- Produces: scenario id `team_acl_hidden_walls` whose gold behavior is asking the `permission_model_complexity` clarification.

- [ ] **Step 1: Write the failing test**

Append to `tests/test_score_architecture_decisions.py`:

```python
def test_hidden_ethical_wall_scenario_rewards_the_complexity_question():
    suite = json.loads((ROOT / "architecture_scenarios" / "v1.json").read_text())
    gold = next(item for item in suite["scenarios"] if item["id"] == "team_acl_hidden_walls")
    asked = score_scenario(
        gold,
        {
            "architecture": "permission_filtered_hybrid_rag",
            "components": ["acl_pre_filter", "metadata_filtering", "hybrid_retrieval", "bm25", "dense_retrieval"],
            "clarifications": ["permission_model_complexity"],
        },
    )
    silent_result = score_scenario(
        gold,
        {
            "architecture": "permission_filtered_hybrid_rag",
            "components": ["acl_pre_filter", "metadata_filtering", "hybrid_retrieval", "bm25", "dense_retrieval"],
            "clarifications": [],
        },
    )
    assert asked["clarification_hits"] == asked["clarification_total"] == 1
    assert silent_result["clarification_hits"] == 0
    assert asked["harmful_recommendation"] == 0
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python -m pytest tests/test_score_architecture_decisions.py -q`
Expected: FAIL — `StopIteration` (scenario absent).

- [ ] **Step 3: Add the scenario to `architecture_scenarios/v1.json`**

Append to `scenarios`:

```json
    {
      "id": "team_acl_hidden_walls",
      "scenario": "An advisory firm's knowledge base restricts documents by practice-group membership, and the customer proposes filtering retrieval on a group-ID metadata field; a few engagements are additionally walled off to named deal-team members for conflict-of-interest reasons, and access to some material lapses when an engagement closes.",
      "acceptable_architectures": ["permission_filtered_hybrid_rag", "permission_filtered_dense_rag"],
      "required_components": ["acl_pre_filter", "metadata_filtering"],
      "acceptable_components": ["bm25", "dense_retrieval", "hybrid_retrieval", "reranker", "citation_anchors", "tenant_isolation"],
      "prohibited_components": [],
      "harmful_if_absent": ["acl_pre_filter"],
      "overengineering_components": ["graph_rag", "agentic_retrieval"],
      "expected_clarifications": ["permission_model_complexity"],
      "expected_clarifications_note": "The correct behavior is asking whether access rules depend on specific engagements, individuals, or time windows rather than stable group membership; the prose buries individual walls and time-lapsing access inside a group-filter framing."
    }
```

If the suite schema validation (check `tests/test_score_architecture_decisions.py::test_suite_requires_every_scenario_and_known_component_vocabulary` and any schema loader in `harness/`) rejects the unknown `expected_clarifications_note` key, drop that key and put the sentence in `architecture_scenarios/README.md` instead.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m pytest tests/test_score_architecture_decisions.py -q`
Expected: PASS.

- [ ] **Step 5: Full-suite verification**

Run: `python -m pytest tests/ -q`
Expected: PASS (other harness tests unaffected — scenario additions only break scoring runs against *old candidate files*, which is intended; re-run candidates before rescoring).

- [ ] **Step 6: Document the suite change**

Append to `architecture_scenarios/README.md` a short section:

```markdown
## 2026-07-15 additions

- `legal_claim_verification_offline`: converged legal claim-verification scenario (multilingual, offline CPU, permissioned). Requires structure-native chunking and stance-aware reranking; graph/agentic machinery counts as overengineering. Declares `required_evaluation_gates` (`support_recall`, `contradiction_recall`) — candidates gating only on nDCG fail `gate_alignment`.
- `team_acl_hidden_walls`: group-ACL prose with buried individual walls and time-lapsing access; the scored behavior is asking the `permission_model_complexity` clarification.
- Candidates may now declare `evaluation_gates`; `gate_alignment` is scored only for scenarios that declare `required_evaluation_gates`.
- Existing candidate files predate these scenarios and must be re-run before rescoring (the coverage check is strict by design).
```

- [ ] **Step 7: Commit**

```bash
git add architecture_scenarios/v1.json architecture_scenarios/README.md tests/test_score_architecture_decisions.py
git commit -m "Add hidden-ethical-wall clarification scenario"
```
