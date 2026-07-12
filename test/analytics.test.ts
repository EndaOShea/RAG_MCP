import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { countToolCalls, UsageAnalyticsStore } from "../src/core/analytics.js";
import { FixedWindowRateLimiter } from "../src/core/rate-limit.js";
import {
  DEFAULT_ANALYTICS_RATE_LIMIT_PER_MINUTE,
  DEFAULT_MCP_TOOL_CALL_RATE_LIMIT_PER_MINUTE
} from "../src/server.js";

test("the public analytics endpoint default is five reads per minute", () => {
  assert.equal(DEFAULT_ANALYTICS_RATE_LIMIT_PER_MINUTE, 5);
});

test("the public MCP default is thirty tool calls per minute", () => {
  assert.equal(DEFAULT_MCP_TOOL_CALL_RATE_LIMIT_PER_MINUTE, 30);
});

test("usage analytics persist UTC daily, rolling weekly, and all-time tool-call counts", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "rag-mcp-analytics-"));
  const filePath = join(directory, "usage.json");
  t.after(() => rm(directory, { recursive: true, force: true }));
  let now = new Date("2026-07-06T12:00:00.000Z");
  const first = new UsageAnalyticsStore(filePath, { now: () => now });
  await first.initialize();
  assert.deepEqual(first.snapshot(), {
    schemaVersion: "0.1",
    metric: "mcp_tool_calls",
    timezone: "UTC",
    daily: { date: "2026-07-06", count: 0 },
    weekly: { startDate: "2026-06-30", endDate: "2026-07-06", count: 0 },
    total: 0,
    lastUpdatedAt: null
  });
  first.recordToolCalls(2);
  await first.close();

  now = new Date("2026-07-12T23:59:00.000Z");
  const restored = new UsageAnalyticsStore(filePath, { now: () => now });
  await restored.initialize();
  restored.recordToolCalls(3);
  assert.deepEqual(restored.snapshot(), {
    schemaVersion: "0.1",
    metric: "mcp_tool_calls",
    timezone: "UTC",
    daily: { date: "2026-07-12", count: 3 },
    weekly: { startDate: "2026-07-06", endDate: "2026-07-12", count: 5 },
    total: 5,
    lastUpdatedAt: "2026-07-12T23:59:00.000Z"
  });
  await restored.close();
  const persisted = JSON.parse(await readFile(filePath, "utf8"));
  assert.equal(persisted.total, 5);
  assert.deepEqual(persisted.days, { "2026-07-06": 2, "2026-07-12": 3 });
});

test("tool-call detection counts single and batched JSON-RPC calls without reading arguments", () => {
  assert.equal(countToolCalls({ jsonrpc: "2.0", method: "tools/call", params: { private: "ignored" } }), 1);
  assert.equal(countToolCalls([
    { jsonrpc: "2.0", method: "tools/call" },
    { jsonrpc: "2.0", method: "tools/list" },
    { jsonrpc: "2.0", method: "tools/call" }
  ]), 2);
  assert.equal(countToolCalls(null), 0);
});

test("fixed-window rate limiting returns a retry interval and resets deterministically", () => {
  let now = 1_000;
  const limiter = new FixedWindowRateLimiter({ maximum: 2, windowMs: 60_000, now: () => now });
  assert.deepEqual(limiter.consume("client"), { allowed: true, remaining: 1, retryAfterSeconds: 60 });
  assert.deepEqual(limiter.consume("client"), { allowed: true, remaining: 0, retryAfterSeconds: 60 });
  assert.deepEqual(limiter.consume("client"), { allowed: false, remaining: 0, retryAfterSeconds: 60 });
  assert.equal(limiter.consume("other").allowed, true);
  assert.deepEqual(limiter.consume("batch", 2), { allowed: true, remaining: 0, retryAfterSeconds: 60 });
  assert.equal(limiter.consume("batch").allowed, false);
  now += 60_000;
  assert.deepEqual(limiter.consume("client"), { allowed: true, remaining: 1, retryAfterSeconds: 60 });
});
