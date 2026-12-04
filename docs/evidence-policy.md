# Evidence and review policy

Every citation is classified as `research`, `standard`, `official-documentation`, `benchmark`, or `operational-judgment`. Explicit classifications take precedence; legacy citations are conservatively inferred from their title and URL when the corpus is loaded. Security, scale, and other high-impact architecture claims must include at least one source beyond operational judgment.

Quantitative values emitted by blueprint code are starting defaults, not universal claims. Their blueprint provenance must identify either the supporting knowledge entry or a named policy default, and evaluation must tune them against release gates.

Review cadence is annual for research and standards, every six months for benchmarks and operational judgment, and every three months for official documentation. `npm run report:stale` remains the offline staleness check, with one 180-day window for every section. `npm run report:vendor-review` applies the three-month cadence to the vector-database catalog, the one section made of named products, and prints each due entry's recorded facts and sources as a checklist for the reviewer. `npm run report:links` is a separate, network-dependent link-health check so ordinary builds and data validation remain deterministic.
