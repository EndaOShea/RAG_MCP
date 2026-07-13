import express, { type NextFunction, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server as HttpServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createMcpServer } from "./mcp.js";
import { countToolCalls, UsageAnalyticsStore } from "./core/analytics.js";
import { getVersionInfo, loadKnowledgeBase } from "./core/knowledge.js";
import { getRagMcpInfo } from "./core/info.js";
import { FixedWindowRateLimiter } from "./core/rate-limit.js";

type TransportEntry = {
  transport: StreamableHTTPServerTransport;
  server: ReturnType<typeof createMcpServer>;
};

export type RagHttpServer = {
  listen(port?: number, host?: string): Promise<{ port: number; host: string }>;
  close(): Promise<void>;
  activeSessionCount(): number;
};

export type RagHttpServerOptions = {
  allowedOrigins?: string[];
  analyticsPath?: string;
  analyticsRateLimitPerMinute?: number;
  mcpToolCallRateLimitPerMinute?: number;
  now?: () => Date;
};

export const DEFAULT_ANALYTICS_RATE_LIMIT_PER_MINUTE = 5;
export const DEFAULT_MCP_TOOL_CALL_RATE_LIMIT_PER_MINUTE = 30;

const MERMAID_VERSION = mermaidVersion();
const MERMAID_VENDOR_PATH = `/vendor/mermaid-${MERMAID_VERSION}.min.js`;
const VIEWER_CSP =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'";
let cachedViewerHtml: string | undefined;

// /mcp is intentionally public and read-only. The deployment binds the container
// to loopback and uses nginx as its only public entry point.
export function createRagHttpServer(options: RagHttpServerOptions = {}): RagHttpServer {
  loadKnowledgeBase();
  const allowedOrigins = options.allowedOrigins ?? [];
  const analytics = new UsageAnalyticsStore(
    options.analyticsPath ?? process.env.RAG_MCP_ANALYTICS_PATH ?? "/tmp/rag-mcp-analytics.json",
    { now: options.now }
  );
  const analyticsReady = analytics.initialize();
  const analyticsRateLimit = options.analyticsRateLimitPerMinute ?? environmentLimit(
    "RAG_MCP_ANALYTICS_RATE_LIMIT_PER_MINUTE",
    DEFAULT_ANALYTICS_RATE_LIMIT_PER_MINUTE
  );
  const mcpToolCallRateLimit = options.mcpToolCallRateLimitPerMinute ?? environmentLimit(
    "RAG_MCP_TOOL_CALL_RATE_LIMIT_PER_MINUTE",
    DEFAULT_MCP_TOOL_CALL_RATE_LIMIT_PER_MINUTE
  );
  const analyticsRateLimiter = new FixedWindowRateLimiter({
    maximum: analyticsRateLimit,
    windowMs: 60_000,
    now: options.now ? () => options.now!().getTime() : undefined
  });
  const mcpToolCallRateLimiter = new FixedWindowRateLimiter({
    maximum: mcpToolCallRateLimit,
    windowMs: 60_000,
    now: options.now ? () => options.now!().getTime() : undefined
  });
  const transports = new Map<string, TransportEntry>();
  const app = express();
  let httpServer: HttpServer | undefined;

  app.disable("x-powered-by");
  // Only the loopback nginx proxy may supply the public client address.
  app.set("trust proxy", "loopback");
  app.use(express.json({ limit: "1mb" }));

  app.get("/healthz", (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get("/version", (_req, res) => {
    res.status(200).json(getVersionInfo());
  });

  app.get("/info", (_req, res) => {
    res.setHeader("cache-control", "public, max-age=300");
    res.status(200).json(getRagMcpInfo());
  });

  app.get("/viewer", (_req, res) => {
    res.setHeader("cache-control", "public, max-age=3600");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-security-policy", VIEWER_CSP);
    res.type("html").send(viewerHtml());
  });

  app.get(MERMAID_VENDOR_PATH, (_req, res) => {
    res.setHeader("cache-control", "public, max-age=31536000, immutable");
    res.setHeader("x-content-type-options", "nosniff");
    res.type("application/javascript").sendFile(mermaidBundlePath());
  });

  app.get("/analytics", rateLimitAnalytics, async (_req, res, next) => {
    try {
      await analyticsReady;
      res.setHeader("cache-control", "no-store");
      res.status(200).json(analytics.snapshot());
    } catch (error) {
      next(error);
    }
  });

  app.post("/mcp", requireOrigin, rateLimitMcpToolCalls, async (req, res, next) => {
    try {
      await analyticsReady;
      const toolCallCount = countToolCalls(req.body);
      if (toolCallCount > 0) {
        res.once("finish", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) analytics.recordToolCalls(toolCallCount);
        });
      }
      const transport = await getOrCreateTransport(req, res);
      if (transport) await transport.handleRequest(req, res, req.body);
    } catch (error) {
      next(error);
    }
  });

  app.get("/mcp", requireOrigin, handleExistingTransport);
  app.delete("/mcp", requireOrigin, handleExistingTransport);

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(error);
    if (!res.headersSent) res.status(500).json({ error: "internal_error" });
  });

  function rateLimitAnalytics(req: Request, res: Response, next: NextFunction): void {
    const result = analyticsRateLimiter.consume(req.ip ?? req.socket.remoteAddress ?? "unknown");
    res.setHeader("x-ratelimit-limit", analyticsRateLimit);
    res.setHeader("x-ratelimit-remaining", result.remaining);
    if (!result.allowed) {
      res.setHeader("retry-after", result.retryAfterSeconds);
      res.status(429).json({ error: "rate_limit_exceeded", retryAfterSeconds: result.retryAfterSeconds });
      return;
    }
    next();
  }

  function rateLimitMcpToolCalls(req: Request, res: Response, next: NextFunction): void {
    const toolCallCount = countToolCalls(req.body);
    if (toolCallCount === 0) {
      next();
      return;
    }
    const result = mcpToolCallRateLimiter.consume(req.ip ?? req.socket.remoteAddress ?? "unknown", toolCallCount);
    res.setHeader("x-ratelimit-limit", mcpToolCallRateLimit);
    res.setHeader("x-ratelimit-remaining", result.remaining);
    if (!result.allowed) {
      res.setHeader("retry-after", result.retryAfterSeconds);
      res.status(429).json(rateLimitJsonRpcResponse(req.body, result.retryAfterSeconds));
      return;
    }
    next();
  }

  function requireOrigin(req: Request, res: Response, next: NextFunction): void {
    const origin = req.header("origin");
    if (allowedOrigins.length === 0 || !origin || allowedOrigins.includes(origin)) {
      next();
      return;
    }
    res.status(403).json({ error: "origin_not_allowed" });
  }

  async function handleExistingTransport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sessionId = getSessionId(req);
      const entry = sessionId ? transports.get(sessionId) : undefined;
      if (!entry) {
        res.status(400).json({ error: "invalid_or_missing_session" });
        return;
      }
      await entry.transport.handleRequest(req, res);
    } catch (error) {
      next(error);
    }
  }

  async function getOrCreateTransport(
    req: Request,
    res: Response
  ): Promise<StreamableHTTPServerTransport | undefined> {
    const sessionId = getSessionId(req);
    if (sessionId) {
      const existing = transports.get(sessionId);
      if (!existing) {
        res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Session not found" },
          id: null
        });
        return undefined;
      }
      return existing.transport;
    }

    if (!isInitializeRequest(req.body)) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Bad Request: No valid session ID provided" },
        id: null
      });
      return undefined;
    }

    let initializedSessionId: string | undefined;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (newSessionId) => {
        initializedSessionId = newSessionId;
        transports.set(newSessionId, { transport, server });
      }
    });
    const server = createMcpServer();

    transport.onclose = () => {
      const id = initializedSessionId ?? transport.sessionId;
      if (!id) return;
      const entry = transports.get(id);
      transports.delete(id);
      entry?.server.close().catch((error: unknown) => console.error("server close failed", error));
    };
    transport.onerror = (error) => console.error("mcp transport error", error);
    await server.connect(transport);
    return transport;
  }

  async function closeAllTransports(): Promise<void> {
    const entries = [...transports.entries()];
    transports.clear();
    await Promise.all(entries.map(async ([sessionId, entry]) => {
      try {
        await entry.transport.close();
        await entry.server.close();
      } catch (error) {
        console.error(`failed closing MCP session ${sessionId}`, error);
      }
    }));
  }

  return {
    async listen(port = 4001, host = "0.0.0.0") {
      await analyticsReady;
      if (httpServer) throw new Error("HTTP server is already listening");
      return new Promise<{ port: number; host: string }>((resolve, reject) => {
        const listening = app.listen(port, host);
        listening.once("error", reject);
        listening.once("listening", () => {
          httpServer = listening;
          const address = listening.address() as AddressInfo;
          resolve({ port: address.port, host });
        });
      });
    },
    async close() {
      await closeAllTransports();
      await analytics.close();
      const listening = httpServer;
      httpServer = undefined;
      if (!listening) return;
      await new Promise<void>((resolve, reject) => {
        listening.close((error) => error ? reject(error) : resolve());
      });
    },
    activeSessionCount: () => transports.size
  };
}

function getSessionId(req: Request): string | undefined {
  const value = req.header("mcp-session-id");
  return value && value.trim().length > 0 ? value : undefined;
}

function rateLimitJsonRpcResponse(body: unknown, retryAfterSeconds: number): unknown {
  const errorFor = (message: unknown) => ({
    jsonrpc: "2.0",
    error: {
      code: -32029,
      message: "MCP tool-call rate limit exceeded",
      data: { retryAfterSeconds }
    },
    id: typeof message === "object" && message !== null && "id" in message
      ? (message as { id?: unknown }).id ?? null
      : null
  });
  return Array.isArray(body) ? body.map(errorFor) : errorFor(body);
}

function staticAssetPath(name: string): string {
  const cwdPath = join(process.cwd(), "assets", name);
  if (existsSync(cwdPath)) return cwdPath;
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "../../assets", name);
}

function mermaidDir(): string {
  const cwdPath = join(process.cwd(), "node_modules/mermaid");
  if (existsSync(cwdPath)) return cwdPath;
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "../../node_modules/mermaid");
}

function mermaidBundlePath(): string {
  return join(mermaidDir(), "dist/mermaid.min.js");
}

function mermaidVersion(): string {
  const pkgPath = join(mermaidDir(), "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version: string };
  return pkg.version;
}

function viewerHtml(): string {
  if (cachedViewerHtml === undefined) {
    const raw = readFileSync(staticAssetPath("viewer.html"), "utf8");
    cachedViewerHtml = raw.replace("/vendor/mermaid.min.js", MERMAID_VENDOR_PATH);
  }
  return cachedViewerHtml;
}

function environmentLimit(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || String(parsed) !== raw.trim()) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function isMainModule(): boolean {
  return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMainModule()) {
  const port = Number.parseInt(process.env.PORT ?? "4001", 10);
  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const server = createRagHttpServer({ allowedOrigins });
  server.listen(port).then(({ port: listeningPort }) => {
    console.error(`rag-decision-mcp listening on 0.0.0.0:${listeningPort}`);
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
  const shutdown = () => server.close().finally(() => process.exit(0));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
