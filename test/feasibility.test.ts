import assert from "node:assert/strict";
import test from "node:test";
import { findFeasibilityWarnings } from "../src/core/feasibility.js";
import { analyzeWorkloadSpecification, normalizeWorkloadSpecification } from "../src/core/specification.js";
import type { WorkloadSpecificationInput } from "../schemas/workload.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const warnings = (input: WorkloadSpecificationInput) => findFeasibilityWarnings(normalizeWorkloadSpecification(input));
const codes = (input: WorkloadSpecificationInput) => warnings(input).map(({ code }) => code);

test("a sub-second budget with no streaming target leaves no time to generate", () => {
  const tight = warnings({ latency: { p95Ms: required(50) } });
  assert.equal(tight[0]?.code, "LATENCY_LEAVES_NO_GENERATION_TIME");
  assert.equal(tight[0]?.severity, "high-risk");
  assert.equal(warnings({ latency: { p95Ms: required(800) } })[0]?.severity, "caution");
  assert.deepEqual(codes({ latency: { p95Ms: required(800), streamingFirstTokenMs: required(400) } }), []);
  assert.deepEqual(codes({ latency: { p95Ms: required(2500) } }), []);
});

test("Little's law flags a peak concurrency below the requests in flight", () => {
  const short = warnings({ traffic: { peakQps: required(500), peakConcurrency: required(20) }, latency: { p50Ms: required(1500) } });
  assert.equal(short[0]?.code, "CONCURRENCY_BELOW_ARRIVAL_RATE");
  assert.match(short[0]?.message ?? "", /roughly 750 requests are in flight/);
  assert.deepEqual(codes({ traffic: { peakQps: required(500), peakConcurrency: required(800) }, latency: { p50Ms: required(1500) } }), []);
  // With only a p95, which overstates the mean, half the in-flight estimate is allowed.
  assert.deepEqual(codes({ traffic: { peakQps: required(100), peakConcurrency: required(80) }, latency: { p95Ms: required(1500) } }), []);
  assert.deepEqual(codes({ traffic: { peakQps: required(2000) }, latency: { p95Ms: required(1500) } }), ["HIGH_IN_FLIGHT_REQUESTS"]);
  assert.deepEqual(codes({ traffic: { peakQps: required(20) }, latency: { p95Ms: required(1500) } }), []);
});

test("demanding quality targets state the evaluation set needed to show them", () => {
  const strict = warnings({ quality: { abstentionAccuracy: required(0.99), groundedness: required(0.9) } });
  assert.equal(strict.length, 1, "a 0.9 target is not demanding enough to warn");
  assert.equal(strict[0]?.code, "QUALITY_TARGET_NEEDS_LARGE_EVALUATION_SET");
  assert.match(strict[0]?.message ?? "", /at least 300 labelled questions/);
  const perfect = warnings({ quality: { groundedness: required(1), permissionLeakageRate: required(0) } });
  assert.deepEqual(perfect.map(({ code, severity }) => [code, severity]), [
    ["QUALITY_TARGET_CANNOT_BE_DEMONSTRATED", "high-risk"],
    ["QUALITY_TARGET_CANNOT_BE_DEMONSTRATED", "high-risk"]
  ]);
  assert.match(perfect[1]?.suggestion ?? "", /Enforce access control/);
  assert.match(warnings({ quality: { permissionLeakageRate: required(0.001) } })[0]?.message ?? "", /at least 3000 cross-permission/);
});

test("a recovery time longer than the yearly downtime budget is high risk", () => {
  const long = warnings({ reliability: { availabilityTargetPercent: required(99.95), rtoMs: required(8 * 3_600_000) } });
  assert.equal(long[0]?.code, "RECOVERY_TIME_EXCEEDS_DOWNTIME_BUDGET");
  assert.match(long[0]?.message ?? "", /about 4.4 hours of downtime a year/);
  assert.deepEqual(codes({ reliability: { availabilityTargetPercent: required(99.9), rtoMs: required(1_800_000) } }), []);
});

test("sub-minute freshness or deletion targets need event-driven ingestion", () => {
  assert.deepEqual(codes({ ingestion: { freshnessSlaMs: required(10_000), deletionSlaMs: required(30_000) } }), ["SUB_MINUTE_INDEX_UPDATES", "SUB_MINUTE_INDEX_UPDATES"]);
  assert.deepEqual(codes({ ingestion: { freshnessSlaMs: required(300_000) } }), []);
});

test("every warning carries its basis, a suggestion and a citation", () => {
  const all = warnings({
    latency: { p95Ms: required(50) },
    traffic: { peakQps: required(5000) },
    quality: { abstentionAccuracy: required(0.99), permissionLeakageRate: required(0) },
    reliability: { availabilityTargetPercent: required(99.99), rtoMs: required(3_600_000) },
    ingestion: { freshnessSlaMs: required(5000) }
  });
  assert.equal(new Set(all.map(({ code }) => code)).size, 6);
  for (const warning of all) {
    assert.ok(warning.basis.length > 0 && warning.suggestion.length > 0, warning.code);
    assert.ok(warning.citations.length > 0 && warning.citations.every(({ url }) => url.startsWith("https://")), warning.code);
    assert.ok(warning.fields.length > 0, warning.code);
  }
});

test("feasibility warnings never block architecture selection", () => {
  const analysis = analyzeWorkloadSpecification({
    corpus: { documentCount: required(5000), formats: required(["pdf"]) },
    security: { aclStrategy: required("none") },
    latency: { p95Ms: required(50) },
    quality: { abstentionAccuracy: required(0.99) }
  });
  assert.ok(analysis.feasibilityWarnings.length >= 2);
  assert.deepEqual(analysis.contradictions, []);
  assert.equal(analysis.canSelectArchitecture, true);
});

test("a daily query count above what the peak allows is a contradiction", () => {
  const analysis = analyzeWorkloadSpecification({ traffic: { dailyQueryCount: required(10_000_000), peakQps: required(50) } });
  assert.deepEqual(analysis.contradictions.map(({ code }) => code), ["DAILY_QUERIES_EXCEED_PEAK"]);
  assert.deepEqual(analyzeWorkloadSpecification({ traffic: { dailyQueryCount: required(1_000_000), peakQps: required(50) } }).contradictions, []);
});
