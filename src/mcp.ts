import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTools } from "./tools/register.js";

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "rag-decision-mcp",
    version: "0.5.0"
  }, {
    instructions: "Start by calling rag_mcp_info with no arguments. Users describe the task in ordinary language; never ask them to choose model families or technical capabilities. The MCP infers intent and returns versioned component-capability requirements. Follow analyze → design → resolve → visualize → evaluate. When an exact artifact is absent, research primary sources, reject candidates missing required capabilities, pin the concrete implementation, and accept no suitable artifact found rather than forcing a generic fallback."
  });

  registerTools(server);
  return server;
}
