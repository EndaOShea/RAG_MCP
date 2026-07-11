# Evidence and review policy

Every citation is classified as `research`, `standard`, `official-documentation`, `benchmark`, or `operational-judgment`. Explicit classifications take precedence; legacy citations are conservatively inferred from their title and URL when the corpus is loaded. Security, scale, and other high-impact architecture claims must include at least one source beyond operational judgment.

Quantitative values emitted by blueprint code are starting defaults, not universal claims. Their blueprint provenance must identify either the supporting knowledge entry or a named policy default, and evaluation must tune them against release gates.

Review cadence is annual for research and standards, every six months for benchmarks and operational judgment, and every three months for official documentation. `npm run report:stale` remains the offline staleness check. `npm run report:links` is a separate, network-dependent link-health check so ordinary builds and data validation remain deterministic.
