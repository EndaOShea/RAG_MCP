// Runs the question benchmark in benchmark/questions.json against an MCP endpoint.
//
//   npm run benchmark                          # starts a local server from this checkout
//   npm run benchmark -- --url https://rag-mcp.cora-branch.com/mcp
//   npm run benchmark -- --only q05,q16 --verbose
//   npm run benchmark -- --dump .claude/tmp/benchmark   # also saves each raw response
//
// Exits with status 1 when any check fails, so it can gate a deploy.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createRagHttpServer } from "../src/server.js";

type Operator =
  | "equals" | "oneOf" | "includes" | "excludes" | "matches" | "exists" | "absent"
  | "atLeast" | "atMost" | "lengthAtLeast" | "lengthAtMost" | "every" | "none";

type Check = { why: string; path: string; op: Operator; value?: unknown };

type Question = {
  id: string;
  category: string;
  question: string;
  tool: string;
  arguments: Record<string, unknown>;
  expectError?: boolean;
  checks: Check[];
};

type Benchmark = { version: string; description: string; questions: Question[] };

type CheckOutcome = { why: string; passed: boolean; detail: string };
type QuestionOutcome = { id: string; category: string; question: string; passed: boolean; checks: CheckOutcome[]; error?: string; ms: number };

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const options = parseArguments(process.argv.slice(2));
const benchmark = JSON.parse(await readFile(join(repositoryRoot, "benchmark/questions.json"), "utf8")) as Benchmark;
const questions = options.only ? benchmark.questions.filter(({ id }) => options.only?.includes(id)) : benchmark.questions;

const localServer = options.url ? undefined : createRagHttpServer({ mcpToolCallRateLimitPerMinute: 1000 });
const endpoint = options.url
  ? new URL(options.url)
  : new URL(`http://127.0.0.1:${(await localServer!.listen(0, "127.0.0.1")).port}/mcp`);
// The hosted server allows 30 tool calls a minute; stay under it.
const pauseMs = options.url ? 2100 : 0;

const client = new Client({ name: "rag-mcp-benchmark", version: benchmark.version });
await client.connect(new StreamableHTTPClientTransport(endpoint));
const version = await fetch(new URL("/version", endpoint)).then((response) => response.json()).catch(() => undefined);
console.log(`Benchmark ${benchmark.version}: ${questions.length} question(s) against ${options.url ?? "a local server"}`);
if (version) console.log(`Server: ${JSON.stringify(version)}`);
console.log("");

const outcomes: QuestionOutcome[] = [];
try {
  for (const [index, question] of questions.entries()) {
    if (index > 0 && pauseMs) await new Promise((done) => setTimeout(done, pauseMs));
    const started = Date.now();
    const outcome = await runQuestion(question);
    outcome.ms = Date.now() - started;
    outcomes.push(outcome);
    printOutcome(outcome);
  }
} finally {
  await client.close().catch(() => undefined);
  await localServer?.close();
}

const passedQuestions = outcomes.filter(({ passed }) => passed).length;
const allChecks = outcomes.flatMap(({ checks }) => checks);
const passedChecks = allChecks.filter(({ passed }) => passed).length;
console.log("");
console.log(`Questions: ${passedQuestions}/${outcomes.length} passed. Checks: ${passedChecks}/${allChecks.length} passed.`);
const byCategory = new Map<string, { passed: number; total: number }>();
for (const { category, passed } of outcomes) {
  const entry = byCategory.get(category) ?? { passed: 0, total: 0 };
  entry.total += 1;
  if (passed) entry.passed += 1;
  byCategory.set(category, entry);
}
for (const [category, { passed, total }] of byCategory) console.log(`  ${category}: ${passed}/${total}`);
if (options.report) {
  await mkdir(dirname(resolve(options.report)), { recursive: true });
  await writeFile(resolve(options.report), `${JSON.stringify({ benchmark: benchmark.version, endpoint: options.url ?? "local", server: version, outcomes }, null, 2)}\n`);
  console.log(`Wrote ${options.report}`);
}
process.exitCode = passedQuestions === outcomes.length ? 0 : 1;

async function runQuestion(question: Question): Promise<QuestionOutcome> {
  const base = { id: question.id, category: question.category, question: question.question, ms: 0 };
  let response: Awaited<ReturnType<typeof client.callTool>>;
  try {
    response = await client.callTool({ name: question.tool, arguments: question.arguments });
  } catch (error) {
    return { ...base, passed: false, checks: [], error: `Call failed: ${(error as Error).message}` };
  }
  const document = toDocument(response);
  if (options.dump) {
    await mkdir(resolve(options.dump), { recursive: true });
    await writeFile(join(resolve(options.dump), `${question.id}.json`), `${JSON.stringify(document, null, 2)}\n`);
  }
  const isError = response.isError === true;
  const checks: CheckOutcome[] = [{
    why: question.expectError ? "The server refuses this request." : "The call succeeds.",
    passed: isError === Boolean(question.expectError),
    detail: isError ? `error: ${String(document.$text).slice(0, 200)}` : "ok"
  }];
  for (const check of question.checks) checks.push(evaluate(check, document));
  return { ...base, passed: checks.every(({ passed }) => passed), checks };
}

// One object for every tool: v0.2+ tools wrap their answer in a versioned envelope, and v0.1
// tools return JSON as text. `result` is the answer either way; `$text` is the text content.
function toDocument(response: Awaited<ReturnType<typeof client.callTool>>): Record<string, unknown> {
  const text = ((response.content ?? []) as Array<{ type: string; text?: string }>)
    .filter(({ type }) => type === "text").map(({ text: value }) => value ?? "").join("\n");
  let payload: unknown = response.structuredContent;
  if (payload === undefined) {
    try { payload = JSON.parse(text); } catch { payload = undefined; }
  }
  const envelope = payload as { schemaVersion?: string; result?: unknown } | undefined;
  const result = envelope && typeof envelope === "object" && "result" in envelope && "knowledgeVersion" in envelope ? envelope.result : payload;
  return { result, $text: text };
}

function evaluate(check: Check, document: Record<string, unknown>): CheckOutcome {
  const values = select(document, check.path);
  const actual = values.length === 1 && !check.path.includes("[*]") ? values[0] : values;
  const passed = applyOperator(check.op, actual, values, check.value);
  return { why: check.why, passed, detail: `${check.path} ${check.op}${check.value === undefined ? "" : ` ${JSON.stringify(check.value)}`} → ${preview(actual)}` };
}

function applyOperator(op: Operator, actual: unknown, values: unknown[], expected: unknown): boolean {
  const present = values.length > 0 && values.some((value) => value !== undefined);
  switch (op) {
    case "exists": return present;
    case "absent": return !present;
    case "equals": return JSON.stringify(actual) === JSON.stringify(expected);
    case "oneOf": return (expected as unknown[]).some((option) => JSON.stringify(option) === JSON.stringify(actual));
    case "includes": return contains(actual, expected);
    case "excludes": return present ? !contains(actual, expected) : true;
    case "matches": return flatten(actual).some((value) => new RegExp(String(expected), "i").test(String(value)));
    case "atLeast": return typeof actual === "number" && actual >= Number(expected);
    case "atMost": return typeof actual === "number" && actual <= Number(expected);
    case "lengthAtLeast": return lengthOf(actual) >= Number(expected);
    case "lengthAtMost": return lengthOf(actual) <= Number(expected);
    case "every": return values.length > 0 && values.every((value) => (expected as unknown[]).some((option) => JSON.stringify(option) === JSON.stringify(value)));
    case "none": return values.every((value) => !(expected as unknown[]).some((option) => JSON.stringify(option) === JSON.stringify(value)));
  }
}

// Paths are dot-separated keys with [n] for an index and [*] for every element: result.items[*].id.
function select(root: unknown, path: string): unknown[] {
  let current: unknown[] = [root];
  for (const token of path.match(/[^.[\]]+|\[\d+\]|\[\*\]/g) ?? []) {
    const next: unknown[] = [];
    for (const value of current) {
      if (token === "[*]") {
        if (Array.isArray(value)) next.push(...value);
      } else if (/^\[\d+\]$/.test(token)) {
        if (Array.isArray(value)) next.push(value[Number(token.slice(1, -1))]);
      } else if (value && typeof value === "object") {
        next.push((value as Record<string, unknown>)[token]);
      } else {
        next.push(undefined);
      }
    }
    current = next;
  }
  return current;
}

function contains(actual: unknown, expected: unknown): boolean {
  if (typeof actual === "string") return actual.toLowerCase().includes(String(expected).toLowerCase());
  if (Array.isArray(actual)) return actual.some((value) => JSON.stringify(value) === JSON.stringify(expected));
  return false;
}

function flatten(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(flatten);
  if (value && typeof value === "object") return [JSON.stringify(value)];
  return [value];
}

function lengthOf(value: unknown): number {
  return Array.isArray(value) || typeof value === "string" ? value.length : 0;
}

function preview(value: unknown): string {
  const text = JSON.stringify(value) ?? "undefined";
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

function printOutcome(outcome: QuestionOutcome) {
  console.log(`${outcome.passed ? "PASS" : "FAIL"} ${outcome.id} [${outcome.category}] ${outcome.question} (${outcome.ms} ms)`);
  if (outcome.error) console.log(`     ${outcome.error}`);
  for (const check of outcome.checks) {
    if (!check.passed || options.verbose) console.log(`     ${check.passed ? "ok  " : "FAIL"} ${check.why}\n          ${check.detail}`);
  }
}

function parseArguments(argv: string[]) {
  const value = (flag: string) => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
  return {
    url: value("--url"),
    only: value("--only")?.split(",").map((id) => id.trim()),
    dump: value("--dump"),
    report: value("--report"),
    verbose: argv.includes("--verbose")
  };
}
