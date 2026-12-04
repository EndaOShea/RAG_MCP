import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/server";

// Every tool reads the bundled knowledge base and computes a deterministic answer: nothing is written,
// repeated calls return the same result, and no external system is contacted.
export function readOnlyTool(title: string): ToolAnnotations {
  return { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
}

// "recommend_vector_store" -> "Recommend Vector Store"; RAG and MCP stay upper case.
export function toolTitle(name: string): string {
  return name.split("_").map((word) => (word === "rag" || word === "mcp" ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1))).join(" ");
}

export function jsonResult(value: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(value, null, 2)
      }
    ]
  };
}

export function structuredResult(summary: string, value: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: summary }],
    structuredContent: value
  };
}
