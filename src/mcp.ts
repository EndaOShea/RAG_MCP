import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTools } from "./tools/register.js";

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "rag-decision-mcp",
    version: "0.4.1"
  }, {
    instructions: "Start by calling rag_mcp_info with no arguments. It explains the typed workload and analyze → design → resolve → visualize → evaluate workflow. Provider-neutral recommendations are actionable: when an exact artifact is absent, the calling LLM must research current candidates, enforce hard constraints, choose and pin a concrete implementation, and record the rationale before evaluation."
  });

  registerTools(server);
  return server;
}
