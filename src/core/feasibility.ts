import type { WorkloadField, WorkloadSpecification } from "../../schemas/workload.js";

// Feasibility warnings flag targets that are consistent with each other but hard or impossible to
// meet or to demonstrate. Unlike contradictions they never block a design: the workload may be
// right, and the warning says what it will take. Each check is arithmetic on the caller's own
// numbers or a well-established principle, cited, rather than a vendor benchmark.

export type FeasibilityWarning = {
  code: string;
  severity: "caution" | "high-risk";
  message: string;
  fields: string[];
  basis: string;
  suggestion: string;
  citations: Array<{ title: string; url: string }>;
};

const citations = {
  decoding: {
    title: "Fast Inference from Transformers via Speculative Decoding (Leviathan, Kalman and Matias, 2023)",
    url: "https://arxiv.org/abs/2211.17192"
  },
  littlesLaw: {
    title: "A Proof for the Queuing Formula: L = λW (Little, Operations Research, 1961)",
    url: "https://doi.org/10.1287/opre.9.3.383"
  },
  ruleOfThree: {
    title: "If Nothing Goes Wrong, Is Everything All Right? Interpreting Zero Numerators (Hanley and Lippman-Hand, JAMA, 1983)",
    url: "https://doi.org/10.1001/jama.1983.03330370053031"
  },
  errorBudget: {
    title: "Site Reliability Engineering, chapter 3: Embracing Risk (Google)",
    url: "https://sre.google/sre-book/embracing-risk/"
  },
  crontab: {
    title: "crontab: schedule periodic background work (POSIX.1-2017, The Open Group)",
    url: "https://pubs.opengroup.org/onlinepubs/9699919799/utilities/crontab.html"
  }
};

// Below one second there is little room left for generation once retrieval and the model's time to
// first token are paid; below 300 ms a generated answer of any useful length is out of reach.
const generationBudgetMs = 1000;
const tightGenerationBudgetMs = 300;
const inFlightSizingThreshold = 100;
// Targets at or above 97% need more than 100 clean test cases to demonstrate, which is where the
// size of the evaluation set starts to matter.
const demandingFraction = 0.97;
const minuteMs = 60_000;
const yearMs = 365.25 * 24 * 60 * minuteMs;

export function findFeasibilityWarnings(specification: WorkloadSpecification): FeasibilityWarning[] {
  return [
    ...latencyWarnings(specification),
    ...concurrencyWarnings(specification),
    ...evaluationSetWarnings(specification),
    ...recoveryWarnings(specification),
    ...freshnessWarnings(specification)
  ];
}

function latencyWarnings(specification: WorkloadSpecification): FeasibilityWarning[] {
  const latency = specification.latency;
  const budget = [
    { path: "latency.p50Ms", label: "p50", value: known(latency?.p50Ms) },
    { path: "latency.p95Ms", label: "p95", value: known(latency?.p95Ms) },
    { path: "latency.p99Ms", label: "p99", value: known(latency?.p99Ms) }
  ].filter((entry): entry is { path: string; label: string; value: number } => entry.value !== undefined)
    .sort((left, right) => left.value - right.value)[0];
  if (!budget || budget.value >= generationBudgetMs || known(latency?.streamingFirstTokenMs) !== undefined) return [];
  return [{
    code: "LATENCY_LEAVES_NO_GENERATION_TIME",
    severity: budget.value < tightGenerationBudgetMs ? "high-risk" : "caution",
    message: `A ${budget.label} budget of ${budget.value} ms leaves ${budget.value < tightGenerationBudgetMs ? "no" : "little"} time to generate an answer once retrieval and the model's time to first token are paid.`,
    fields: [budget.path, "latency.streamingFirstTokenMs"],
    basis: "Language models generate an answer one token at a time, each needing a full pass through the model, so a complete answer of a few hundred tokens usually takes longer than a second. Retrieval, reranking and the time to the first token come out of the same budget.",
    suggestion: "Say whether this budget covers retrieval only. For generated answers, stream them and set latency.streamingFirstTokenMs; otherwise return extractive answers or cached responses within this budget.",
    citations: [citations.decoding]
  }];
}

// Little's law: requests in flight = arrival rate × time each request spends in the system.
function concurrencyWarnings(specification: WorkloadSpecification): FeasibilityWarning[] {
  const peakQps = known(specification.traffic?.peakQps);
  const p50 = known(specification.latency?.p50Ms);
  const p95 = known(specification.latency?.p95Ms);
  const latencyMs = p50 ?? p95;
  if (peakQps === undefined || latencyMs === undefined || peakQps === 0) return [];
  const latencyPath = p50 !== undefined ? "latency.p50Ms" : "latency.p95Ms";
  const inFlight = peakQps * latencyMs / 1000;
  const stated = known(specification.traffic?.peakConcurrency);
  const basis = "Little's law: the number of requests in flight equals the arrival rate multiplied by the time each request takes. It holds for any stable system, whatever its internals.";
  if (stated !== undefined) {
    // The median is close to the mean; the p95 overstates it, so allow half when only p95 is known.
    const floor = p50 !== undefined ? inFlight : inFlight / 2;
    if (stated >= floor) return [];
    return [{
      code: "CONCURRENCY_BELOW_ARRIVAL_RATE",
      severity: "high-risk",
      message: `At ${peakQps} queries a second and about ${latencyMs} ms each, roughly ${Math.round(inFlight)} requests are in flight at peak, but the stated peak concurrency is ${stated}.`,
      fields: ["traffic.peakQps", latencyPath, "traffic.peakConcurrency"],
      basis,
      suggestion: "Raise traffic.peakConcurrency to the in-flight count, lower the peak rate, or shorten the latency; otherwise requests queue and the latency target is missed.",
      citations: [citations.littlesLaw]
    }];
  }
  if (inFlight < inFlightSizingThreshold) return [];
  return [{
    code: "HIGH_IN_FLIGHT_REQUESTS",
    severity: "caution",
    message: `At ${peakQps} queries a second and about ${latencyMs} ms each, roughly ${Math.round(inFlight)} requests are in flight at peak; retrieval, reranking and generation must each serve that many at once.`,
    fields: ["traffic.peakQps", latencyPath, "traffic.peakConcurrency"],
    basis,
    suggestion: "Size each stage, including model serving, for this concurrency and load-test it, and set traffic.peakConcurrency so capacity planning uses it.",
    citations: [citations.littlesLaw]
  }];
}

// The rule of three: with no failures in n independent cases, the 95% upper bound on the failure
// rate is about 3/n. So demonstrating a failure rate of at most f needs at least 3/f clean cases.
function evaluationSetWarnings(specification: WorkloadSpecification): FeasibilityWarning[] {
  const quality = specification.quality;
  const warnings: FeasibilityWarning[] = [];
  const successTargets = [
    { path: "quality.groundedness", label: "groundedness", cases: "answers checked for support by their sources", value: known(quality?.groundedness) },
    { path: "quality.citationCoverage", label: "citation coverage", cases: "answers checked for citations", value: known(quality?.citationCoverage) },
    { path: "quality.abstentionAccuracy", label: "abstention accuracy", cases: "labelled questions (unanswerable ones included)", value: known(quality?.abstentionAccuracy) }
  ];
  for (const { path, label, cases, value } of successTargets) {
    if (value === undefined || value < demandingFraction) continue;
    warnings.push(value >= 1
      ? {
          code: "QUALITY_TARGET_CANNOT_BE_DEMONSTRATED",
          severity: "high-risk",
          message: `A ${label} target of 1 (no failures at all) cannot be demonstrated by testing: any finite test set leaves a non-zero failure rate possible.`,
          fields: [path],
          basis: ruleOfThreeBasis,
          suggestion: `Set ${path} to the failure rate you can accept, for example 0.99, and decide how many ${cases} you will collect to show it.`,
          citations: [citations.ruleOfThree]
        }
      : {
          code: "QUALITY_TARGET_NEEDS_LARGE_EVALUATION_SET",
          severity: "caution",
          message: `Showing ${label} of at least ${value} with 95% confidence needs at least ${casesFor(1 - value)} ${cases} with no failures, and more if any fail.`,
          fields: [path],
          basis: ruleOfThreeBasis,
          suggestion: `Plan and label an evaluation set of at least ${casesFor(1 - value)} cases for this target before treating it as a release gate.`,
          citations: [citations.ruleOfThree]
        });
  }
  const leakage = known(quality?.permissionLeakageRate);
  if (leakage !== undefined && leakage < 1 - demandingFraction) {
    warnings.push(leakage === 0
      ? {
          code: "QUALITY_TARGET_CANNOT_BE_DEMONSTRATED",
          severity: "high-risk",
          message: "A permission leakage rate of 0 cannot be demonstrated by testing; it has to be guaranteed by design.",
          fields: ["quality.permissionLeakageRate"],
          basis: ruleOfThreeBasis,
          suggestion: "Enforce access control before or inside retrieval (filter in the index or the query, never after generation), test that the filter is applied on every path, and monitor for leaks.",
          citations: [citations.ruleOfThree]
        }
      : {
          code: "QUALITY_TARGET_NEEDS_LARGE_EVALUATION_SET",
          severity: "caution",
          message: `Showing a permission leakage rate of at most ${leakage} with 95% confidence needs at least ${casesFor(leakage)} cross-permission test queries with no leaks.`,
          fields: ["quality.permissionLeakageRate"],
          basis: ruleOfThreeBasis,
          suggestion: "Build that many queries from users who must not see the target documents, and enforce access control inside retrieval rather than relying on the test alone.",
          citations: [citations.ruleOfThree]
        });
  }
  return warnings;
}

const ruleOfThreeBasis = "The rule of three: when none of n independent test cases fails, the 95% upper confidence bound on the true failure rate is about 3/n. Demonstrating a failure rate of at most f therefore needs at least 3/f cases with no failures.";

function casesFor(failureRate: number): number {
  return Math.ceil(3 / failureRate - 1e-9);
}

// An availability target allows a fixed amount of downtime a year (the error budget). A recovery
// time longer than that budget means one full-length outage misses the target for the year.
function recoveryWarnings(specification: WorkloadSpecification): FeasibilityWarning[] {
  const availability = known(specification.reliability?.availabilityTargetPercent);
  const rtoMs = known(specification.reliability?.rtoMs);
  if (availability === undefined || rtoMs === undefined || availability >= 100) return [];
  const budgetMs = (1 - availability / 100) * yearMs;
  if (rtoMs <= budgetMs) return [];
  return [{
    code: "RECOVERY_TIME_EXCEEDS_DOWNTIME_BUDGET",
    severity: "high-risk",
    message: `${availability}% availability allows about ${formatDuration(budgetMs)} of downtime a year, but the recovery time objective is ${formatDuration(rtoMs)}: a single outage that takes the full recovery time misses the target for the year.`,
    fields: ["reliability.availabilityTargetPercent", "reliability.rtoMs"],
    basis: "An availability target is an error budget: (1 − target) of the year may be spent down. Every outage spends it, so the time to recover from one must fit inside it, with room for more than one incident.",
    suggestion: "Shorten the recovery time (warm standby, replicated index, automated failover), or lower the availability target to one the recovery time supports.",
    citations: [citations.errorBudget]
  }];
}

// The finest schedule a cron job can express is one minute, so a sub-minute freshness or deletion
// target rules out scheduled batch re-indexing and needs event-driven, incremental updates.
function freshnessWarnings(specification: WorkloadSpecification): FeasibilityWarning[] {
  const targets = [
    { path: "ingestion.freshnessSlaMs", label: "A freshness target", subject: "a change", value: known(specification.ingestion?.freshnessSlaMs) },
    { path: "ingestion.deletionSlaMs", label: "A deletion target", subject: "a deletion", value: known(specification.ingestion?.deletionSlaMs) }
  ];
  return targets
    .filter((target): target is typeof target & { value: number } => target.value !== undefined && target.value < minuteMs)
    .map(({ path, label, subject, value }) => ({
      code: "SUB_MINUTE_INDEX_UPDATES",
      severity: "caution" as const,
      message: `${label} of ${formatDuration(value)} means ${subject} must reach the index in under a minute, which scheduled batch re-indexing cannot do.`,
      fields: [path],
      basis: "Scheduled jobs run at most once a minute (the finest cron schedule), and a batch run also needs time to extract, chunk, embed and write. Sub-minute targets need each change pushed through the pipeline as it happens.",
      suggestion: "Use event-driven ingestion (change data capture or a queue) with incremental index upserts and deletes, and measure end-to-end lag against the target.",
      citations: [citations.crontab]
    }));
}

function formatDuration(ms: number): string {
  const minutes = ms / minuteMs;
  if (ms < minuteMs) return `${Math.round(ms / 1000)} seconds`;
  if (minutes < 120) return `${Math.round(minutes)} minutes`;
  const hours = minutes / 60;
  return hours < 48 ? `${Math.round(hours * 10) / 10} hours` : `${Math.round(hours / 24)} days`;
}

function known<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}
