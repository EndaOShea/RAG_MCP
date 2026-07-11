import express, { type NextFunction, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server as HttpServer } from "node:http";
import { pathToFileURL } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createMcpServer } from "./mcp.js";
import { getVersionInfo, loadKnowledgeBase } from "./core/knowledge.js";

type TransportEntry = {
  transport: StreamableHTTPServerTransport;
  server: ReturnType<typeof createMcpServer>;
};

export type RagHttpServer = {
  listen(port?: number, host?: string): Promise<{ port: number; host: string }>;
  close(): Promise<void>;
  activeSessionCount(): number;
};

// /mcp is intentionally public and read-only. The deployment binds the container
// to loopback and uses nginx as its only public entry point.
export function createRagHttpServer(options: { allowedOrigins?: string[] } = {}): RagHttpServer {
  loadKnowledgeBase();
  const allowedOrigins = options.allowedOrigins ?? [];
  const transports = new Map<string, TransportEntry>();
  const app = express();
  let httpServer: HttpServer | undefined;

  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/healthz", (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get("/version", (_req, res) => {
    res.status(200).json(getVersionInfo());
  });

  app.post("/mcp", requireOrigin, async (req, res, next) => {
    try {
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
    listen(port = 4001, host = "0.0.0.0") {
      if (httpServer) throw new Error("HTTP server is already listening");
      return new Promise((resolve, reject) => {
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
