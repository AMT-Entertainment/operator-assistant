import assert from "node:assert/strict";
import test from "node:test";
import { apiJson, apiUrl, isTauriRuntime } from "./api.ts";

type MutableGlobal = { window?: unknown };

function withWindow(
  location: { protocol: string; hostname: string },
  internals: unknown,
  fn: () => void | Promise<void>
): Promise<void> {
  const g = globalThis as unknown as MutableGlobal;
  const previousWindow = g.window;
  const previousFetch = globalThis.fetch;
  g.window = { location, __TAURI_INTERNALS__: internals };
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      g.window = previousWindow;
      globalThis.fetch = previousFetch;
    });
}

test("detects Tauri WebView origins on macOS and Windows", async () => {
  await withWindow({ protocol: "tauri:", hostname: "localhost" }, undefined, () => {
    assert.equal(isTauriRuntime(), true);
    assert.equal(apiUrl("/api/cmd/bootstrap"), "http://127.0.0.1:3000/api/cmd/bootstrap");
  });

  await withWindow({ protocol: "https:", hostname: "tauri.localhost" }, undefined, () => {
    assert.equal(isTauriRuntime(), true);
    assert.equal(apiUrl("/api/cmd/bootstrap"), "http://127.0.0.1:3000/api/cmd/bootstrap");
  });

  await withWindow({ protocol: "http:", hostname: "localhost" }, undefined, () => {
    assert.equal(isTauriRuntime(), false);
    assert.equal(apiUrl("/api/cmd/bootstrap"), "/api/cmd/bootstrap");
  });
});

test("apiJson reports an HTML app-shell response instead of a JSON syntax error", async () => {
  await withWindow({ protocol: "https:", hostname: "tauri.localhost" }, undefined, async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      assert.equal(String(input), "http://127.0.0.1:3000/api/cmd/bootstrap");
      return new Response("<!DOCTYPE html><html><body>Mexpol AI</body></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }) as typeof fetch;

    await assert.rejects(
      () => apiJson("/api/cmd/bootstrap"),
      /Expected JSON from \/api\/cmd\/bootstrap, received text\/html.*Mexpol AI/
    );
  });
});
