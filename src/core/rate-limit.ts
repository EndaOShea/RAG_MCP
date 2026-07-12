export type FixedWindowRateLimiterOptions = {
  maximum: number;
  windowMs: number;
  now?: () => number;
};

type WindowEntry = {
  count: number;
  resetsAt: number;
};

export class FixedWindowRateLimiter {
  private readonly entries = new Map<string, WindowEntry>();
  private readonly now: () => number;

  constructor(private readonly options: FixedWindowRateLimiterOptions) {
    if (!Number.isSafeInteger(options.maximum) || options.maximum < 1) throw new Error("Rate-limit maximum must be a positive integer.");
    if (!Number.isSafeInteger(options.windowMs) || options.windowMs < 1) throw new Error("Rate-limit window must be a positive integer.");
    this.now = options.now ?? Date.now;
  }

  consume(key: string, cost = 1): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    if (!Number.isSafeInteger(cost) || cost < 1) throw new Error("Rate-limit cost must be a positive integer.");
    const now = this.now();
    this.prune(now);
    const current = this.entries.get(key);
    const entry = !current || current.resetsAt <= now
      ? { count: 0, resetsAt: now + this.options.windowMs }
      : current;
    entry.count += cost;
    this.entries.set(key, entry);
    return {
      allowed: entry.count <= this.options.maximum,
      remaining: Math.max(0, this.options.maximum - entry.count),
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetsAt - now) / 1_000))
    };
  }

  private prune(now: number): void {
    for (const [key, entry] of this.entries) if (entry.resetsAt <= now) this.entries.delete(key);
  }
}
