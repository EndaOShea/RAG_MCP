import express, { type NextFunction, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createMcpServer } from "./mcp.js";
import { getVersionInfo, loadKnowledgeBase } from "./core/knowledge.js";

const port = Number.parseInt(process.env.PORT ?? "4001", 10);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// This is a public, read-only MCP server: it returns only curated, deterministic
// guidance and holds no secrets, so /mcp is intentionally unauthenticated (the same
// model as the sibling llm-mcp.cora-branch.com). Safety comes from the read-only
// surface plus the deployment topology — the container publishes to 127.0.0.1 only
// and the host nginx reverse proxy is the sole public entry, not from a bearer token.

loadKnowledgeBase();

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

const transports = new Map<string, { transport: StreamableHTTPServerTransport; server: ReturnType<typeof createMcpServer> }>();

app.get("/healthz", (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get("/version", (_req, res) => {
  res.status(200).json(getVersionInfo());
});

app.post("/mcp", requireOrigin, async (req, res, next) => {
  try {
    const transport = await getOrCreateTransport(req, res);
    if (!transport) return;
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    next(error);
  }
});

app.get("/mcp", requireOrigin, async (req, res, next) => {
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
});

app.delete("/mcp", requireOrigin, async (req, res, next) => {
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
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(500).json({ error: "internal_error" });
});

app.listen(port, "0.0.0.0", () => {
  console.error(`rag-decision-mcp listening on 0.0.0.0:${port}`);
});

function requireOrigin(req: Request, res: Response, next: NextFunction): void {
  if (allowedOrigins.length === 0) {
    next();
    return;
  }

  const origin = req.header("origin");
  if (!origin || allowedOrigins.includes(origin)) {
    next();
    return;
  }

  res.status(403).json({ error: "origin_not_allowed" });
}

async function getOrCreateTransport(req: Request, res: Response): Promise<StreamableHTTPServerTransport | undefined> {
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
    if (id) {
      const entry = transports.get(id);
      transports.delete(id);
      entry?.server.close().catch((error: unknown) => {
        console.error("server close failed", error);
      });
    }
  };
  transport.onerror = (error) => {
    console.error("mcp transport error", error);
  };

  await server.connect(transport);
  return transport;
}

function getSessionId(req: Request): string | undefined {
  const value = req.header("mcp-session-id");
  return value && value.trim().length > 0 ? value : undefined;
}

async function closeAllTransports(): Promise<void> {
  const entries = [...transports.entries()];
  transports.clear();
  await Promise.all(
    entries.map(async ([sessionId, entry]) => {
      try {
        await entry.transport.close();
        await entry.server.close();
      } catch (error) {
        console.error(`failed closing MCP session ${sessionId}`, error);
      }
    })
  );
}

process.on("SIGTERM", () => {
  closeAllTransports().finally(() => process.exit(0));
});

process.on("SIGINT", () => {
  closeAllTransports().finally(() => process.exit(0));
});
