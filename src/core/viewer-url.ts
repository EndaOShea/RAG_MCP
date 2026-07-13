import { deflateRawSync } from "node:zlib";

const MAX_VIEWER_URL_LENGTH = 32_768;

export function encodeMermaidFragment(mermaid: string): string {
  const compressed = deflateRawSync(Buffer.from(mermaid, "utf8"));
  return `z:${compressed.toString("base64url")}`;
}

export function buildViewerUrl(publicBaseUrl: string, mermaid: string): string | undefined {
  const url = `${publicBaseUrl}/viewer#${encodeMermaidFragment(mermaid)}`;
  return url.length > MAX_VIEWER_URL_LENGTH ? undefined : url;
}

export function resolvePublicBaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env.RAG_MCP_PUBLIC_BASE_URL?.trim();
  if (!raw) return undefined;
  const candidate = raw.replace(/\/+$/, "");
  try {
    new URL(candidate);
  } catch {
    return undefined;
  }
  return candidate;
}
