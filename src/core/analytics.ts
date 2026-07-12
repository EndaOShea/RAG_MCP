import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const AnalyticsSchemaVersion = 1;
const RetainedDayCount = 90;

type AnalyticsState = {
  schemaVersion: typeof AnalyticsSchemaVersion;
  total: number;
  days: Record<string, number>;
  lastUpdatedAt: string | null;
};

export type UsageAnalytics = {
  schemaVersion: "0.1";
  metric: "mcp_tool_calls";
  timezone: "UTC";
  daily: { date: string; count: number };
  weekly: { startDate: string; endDate: string; count: number };
  total: number;
  lastUpdatedAt: string | null;
};

export type UsageAnalyticsStoreOptions = {
  now?: () => Date;
  onError?: (error: unknown) => void;
};

export class UsageAnalyticsStore {
  private state: AnalyticsState = emptyState();
  private dirty = false;
  private flushing: Promise<void> | undefined;
  private readonly now: () => Date;
  private readonly onError: (error: unknown) => void;

  constructor(
    private readonly filePath: string,
    options: UsageAnalyticsStoreOptions = {}
  ) {
    this.now = options.now ?? (() => new Date());
    this.onError = options.onError ?? ((error) => console.error("analytics persistence failed", error));
  }

  async initialize(): Promise<void> {
    try {
      const parsed = JSON.parse(await readFile(this.filePath, "utf8")) as unknown;
      this.state = parseState(parsed);
      this.prune(this.now());
    } catch (error) {
      if (isMissingFile(error)) return;
      throw new Error(`Cannot load analytics state from ${this.filePath}`, { cause: error });
    }
  }

  recordToolCalls(count = 1): void {
    if (!Number.isSafeInteger(count) || count < 1) return;
    const now = this.now();
    const day = utcDay(now);
    this.state.total += count;
    this.state.days[day] = (this.state.days[day] ?? 0) + count;
    this.state.lastUpdatedAt = now.toISOString();
    this.prune(now);
    this.dirty = true;
    void this.flush().catch(this.onError);
  }

  snapshot(): UsageAnalytics {
    const today = startOfUtcDay(this.now());
    const start = addUtcDays(today, -6);
    const days = dayRange(start, today);
    return {
      schemaVersion: "0.1",
      metric: "mcp_tool_calls",
      timezone: "UTC",
      daily: { date: utcDay(today), count: this.state.days[utcDay(today)] ?? 0 },
      weekly: {
        startDate: utcDay(start),
        endDate: utcDay(today),
        count: days.reduce((sum, day) => sum + (this.state.days[day] ?? 0), 0)
      },
      total: this.state.total,
      lastUpdatedAt: this.state.lastUpdatedAt
    };
  }

  async close(): Promise<void> {
    await this.flush();
  }

  private async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      while (this.dirty) {
        this.dirty = false;
        const serialized = `${JSON.stringify(this.state, null, 2)}\n`;
        const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
        try {
          await mkdir(dirname(this.filePath), { recursive: true });
          await writeFile(temporaryPath, serialized, { encoding: "utf8", mode: 0o600 });
          await rename(temporaryPath, this.filePath);
        } catch (error) {
          this.dirty = true;
          throw error;
        }
      }
    })().finally(() => {
      this.flushing = undefined;
    });
    return this.flushing;
  }

  private prune(now: Date): void {
    const earliest = utcDay(addUtcDays(startOfUtcDay(now), -(RetainedDayCount - 1)));
    for (const day of Object.keys(this.state.days)) {
      if (day < earliest) delete this.state.days[day];
    }
  }
}

export function countToolCalls(body: unknown): number {
  const messages = Array.isArray(body) ? body : [body];
  return messages.filter((message) =>
    typeof message === "object" && message !== null &&
    "method" in message && message.method === "tools/call"
  ).length;
}

function emptyState(): AnalyticsState {
  return { schemaVersion: AnalyticsSchemaVersion, total: 0, days: {}, lastUpdatedAt: null };
}

function parseState(value: unknown): AnalyticsState {
  if (typeof value !== "object" || value === null) throw new Error("Analytics state must be an object.");
  const candidate = value as Partial<AnalyticsState>;
  if (candidate.schemaVersion !== AnalyticsSchemaVersion) throw new Error("Unsupported analytics state version.");
  if (!Number.isSafeInteger(candidate.total) || candidate.total! < 0) throw new Error("Invalid analytics total.");
  if (typeof candidate.days !== "object" || candidate.days === null || Array.isArray(candidate.days)) throw new Error("Invalid analytics day buckets.");
  const days: Record<string, number> = {};
  for (const [day, count] of Object.entries(candidate.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isSafeInteger(count) || count < 0) {
      throw new Error(`Invalid analytics bucket: ${day}`);
    }
    days[day] = count;
  }
  if (candidate.lastUpdatedAt !== null && typeof candidate.lastUpdatedAt !== "string") throw new Error("Invalid analytics timestamp.");
  return {
    schemaVersion: AnalyticsSchemaVersion,
    total: candidate.total!,
    days,
    lastUpdatedAt: candidate.lastUpdatedAt ?? null
  };
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addUtcDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

function dayRange(start: Date, end: Date): string[] {
  const days: string[] = [];
  for (let cursor = start; cursor <= end; cursor = addUtcDays(cursor, 1)) days.push(utcDay(cursor));
  return days;
}

function isMissingFile(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
