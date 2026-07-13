import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import {
  buildViewerUrl,
  encodeMermaidFragment,
  resolvePublicBaseUrl
} from "../src/core/viewer-url.js";

function decodeFragment(fragment: string): string {
  assert.ok(fragment.startsWith("z:"), `expected z: prefix, got ${fragment.slice(0, 8)}`);
  const b64 = fragment.slice(2).replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  return inflateRawSync(Buffer.from(padded, "base64")).toString("utf8");
}

test("encodeMermaidFragment round-trips ascii and non-ascii mermaid text", () => {
  const samples = [
    "flowchart LR\n  a --> b\n",
    "flowchart LR\n  n1[\"café — résumé ⇒ 索引\"] --> n2\n"
  ];
  for (const sample of samples) {
    assert.equal(decodeFragment(encodeMermaidFragment(sample)), sample);
  }
});

test("encodeMermaidFragment output is base64url (no +, /, =)", () => {
  const fragment = encodeMermaidFragment("flowchart LR\n" + "  x --> y\n".repeat(500));
  assert.doesNotMatch(fragment.slice(2), /[+/=]/);
});

test("buildViewerUrl joins base and fragment", () => {
  const url = buildViewerUrl("https://example.test", "flowchart LR\n  a --> b\n");
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://example.test");
  assert.equal(parsed.pathname, "/viewer");
  assert.equal(decodeFragment(parsed.hash.slice(1)), "flowchart LR\n  a --> b\n");
});

test("buildViewerUrl returns undefined past the 32768-character cap", () => {
  const incompressible = Array.from({ length: 40_000 }, () =>
    Math.floor(Math.random() * 0x10ffff).toString(36)
  ).join(" ");
  assert.equal(buildViewerUrl("https://example.test", incompressible), undefined);
});

test("resolvePublicBaseUrl normalizes and rejects blank values", () => {
  assert.equal(resolvePublicBaseUrl({ RAG_MCP_PUBLIC_BASE_URL: "https://a.test/" }), "https://a.test");
  assert.equal(resolvePublicBaseUrl({ RAG_MCP_PUBLIC_BASE_URL: "  https://a.test  " }), "https://a.test");
  assert.equal(resolvePublicBaseUrl({ RAG_MCP_PUBLIC_BASE_URL: "   " }), undefined);
  assert.equal(resolvePublicBaseUrl({}), undefined);
});

test("resolvePublicBaseUrl rejects scheme-less values instead of throwing", () => {
  assert.equal(
    resolvePublicBaseUrl({ RAG_MCP_PUBLIC_BASE_URL: "rag-mcp.cora-branch.com" }),
    undefined
  );
});

test("resolvePublicBaseUrl still returns valid https values", () => {
  assert.equal(
    resolvePublicBaseUrl({ RAG_MCP_PUBLIC_BASE_URL: "https://rag-mcp.cora-branch.com" }),
    "https://rag-mcp.cora-branch.com"
  );
});
