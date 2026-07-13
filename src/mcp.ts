import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTools } from "./tools/register.js";

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "rag-decision-mcp",
    version: "0.3.4"
  }, {
    instructions: "Start by calling rag_mcp_info with no arguments. It explains which tool to use, the required { strength, value } workload format, minimum inputs, page distributions, examples, common mistakes, and the recommended analyze → design → visualize → evaluate workflow."
  });

  registerTools(server);
  return server;
}
