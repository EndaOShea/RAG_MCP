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
    assert.equal(viewer.headers.get("x-content-type-options"), "nosniff");
    assert.ok(viewer.headers.get("content-security-policy")?.includes("default-src 'none'"));
    const html = await viewer.text();
    const scriptSrcMatch = html.match(/\/vendor\/mermaid-[0-9.]+\.min\.js/);
    assert.ok(scriptSrcMatch, "viewer must reference a versioned mermaid bundle path");
    const vendorPath = scriptSrcMatch![0];
    assert.ok(html.includes("DecompressionStream"), "viewer must decode deflate-raw fragments");

    const runtime = await fetch(`${endpoint}${vendorPath}`);
    assert.equal(runtime.status, 200);
    assert.ok(runtime.headers.get("content-type")?.includes("javascript"));
    assert.equal(runtime.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(runtime.headers.get("x-content-type-options"), "nosniff");
    const body = await runtime.text();
    assert.ok(body.length > 1_000_000, "expected the full mermaid bundle");

    const unversioned = await fetch(`${endpoint}/vendor/mermaid.min.js`);
    assert.equal(unversioned.status, 404);
  } finally {
    await server.close();
  }
});
