import assert from "node:assert/strict";
import test from "node:test";
import { createRagHttpServer } from "../src/server.js";

test("serves the diagram viewer and the mermaid runtime as cacheable static assets", async () => {
  const server = createRagHttpServer();
  const address = await server.listen(0, "127.0.0.1");
  const endpoint = `http://127.0.0.1:${address.port}`;
  try {
    const viewer = await fetch(`${endpoint}/viewer`);
    assert.equal(viewer.status, 200);
    assert.ok(viewer.headers.get("content-type")?.startsWith("text/html"));
    assert.equal(viewer.headers.get("cache-control"), "public, max-age=3600");
    const html = await viewer.text();
    assert.ok(html.includes("/vendor/mermaid.min.js"), "viewer must load mermaid from same origin");
    assert.ok(html.includes("DecompressionStream"), "viewer must decode deflate-raw fragments");

    const runtime = await fetch(`${endpoint}/vendor/mermaid.min.js`);
    assert.equal(runtime.status, 200);
    assert.ok(runtime.headers.get("content-type")?.includes("javascript"));
    assert.equal(runtime.headers.get("cache-control"), "public, max-age=31536000, immutable");
    const body = await runtime.text();
    assert.ok(body.length > 1_000_000, "expected the full mermaid bundle");
  } finally {
    await server.close();
  }
});
