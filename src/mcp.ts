import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTools } from "./tools/register.js";

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "rag-decision-mcp",
    version: "0.3.0"
  });

  registerTools(server);
  return server;
}
