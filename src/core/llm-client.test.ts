import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import express from "express";
import { NimLlmClient, parseStructuredResponse, extractPartialJsonStrings } from "./llm-client.ts";
import { AppDatabase } from "./db.ts";
import { DataIndexer } from "./indexer.ts";
import { ToolExecutor } from "./tools.ts";
import { createDefaultSettings, SettingsStore } from "./settings-store.ts";
import { createCommandRouter } from "./command-api.ts";
import { UpdateManager } from "./updater.ts";
import type { StreamEvent } from "./llm-client.ts";

test("parseStructuredResponse strips code fences and validates schema", () => {
  const raw = '```json\n{"lang":"de","display":"Taktzeit: 1,5 s","spoken":"Die Taktzeit beträgt 1,5 Sekunden.","result":{"value":1.5,"unit":"s","formula":"60 / 40","machine":"TBA","inputs":[{"id":"strokes_per_min","value":40,"unit":"1/min"}],"sources":["machines/TBA/formulas.json"]},"warnings":[],"needs_input":[]}\n```';
  const parsed = parseStructuredResponse(raw, "en");
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.data.lang, "de");
    assert.equal(parsed.data.result?.value, 1.5);
  }
});

test("extractPartialJsonStrings detects completed spoken text mid-stream", () => {
  const chunk1 = '{"lang":"en","spoken":"Cycle time is 1.5 seconds.","display":"Cycle';
  const p1 = extractPartialJsonStrings(chunk1);
  assert.equal(p1.lang, "en");
  assert.equal(p1.spokenComplete, true);
  assert.equal(p1.spoken, "Cycle time is 1.5 seconds.");
  assert.equal(p1.display, "Cycle");
});

test("NimLlmClient executes deterministic tool loop against mocked NIM API", async () => {
  const db = new AppDatabase(":memory:");
  const indexer = new DataIndexer(db);
  const settings = createDefaultSettings();
  settings.data.dataFolderPath = path.resolve(process.cwd(), "data-sample");
  settings.ai.streaming = false;
  await indexer.reindex(settings.data.dataFolderPath);

  const executor = new ToolExecutor(db, indexer, () => settings);

  let callCount = 0;
  const mockFetch: typeof fetch = async (_url, init) => {
    callCount++;
    if (callCount === 1) {
      // Model requests run_formula tool
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "tc_1",
                    type: "function",
                    function: {
                      name: "run_formula",
                      arguments: JSON.stringify({
                        name: "tba_cycle_time",
                        inputs: { strokes_per_min: 40, cavities: 8 },
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    // Verify tool output was passed back in messages
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> };
    const toolMsg = body.messages.find((m) => m.role === "tool");
    assert.ok(toolMsg && toolMsg.content.includes("1.5"));

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                lang: "en",
                display: "Cycle time is **1.5 s** (`60 / 40`). Source: `machines/TBA/formulas.json`.",
                spoken: "Cycle time is 1.5 seconds.",
                result: {
                  value: 1.5,
                  unit: "s",
                  formula: "60 / strokes_per_min",
                  machine: "TBA",
                  inputs: [
                    { id: "strokes_per_min", value: 40, unit: "1/min" },
                    { id: "cavities", value: 8, unit: "pcs" },
                  ],
                  sources: ["machines/TBA/formulas.json"],
                },
                warnings: [],
                needs_input: [],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  // Test tool loop with a configured test key
  const client = new NimLlmClient(executor, mockFetch, "nvapi-valid-test-key");
  const events: StreamEvent[] = [];
  await client.runChatTurn({
    userMessage: "Cycle time on TBA at 40 strokes/min?",
    history: [],
    profile: "fast",
    machine: "TBA",
    settings,
    onEvent: (ev) => events.push(ev),
  });

  const finalEv = events.find((e) => e.type === "final");
  assert.ok(finalEv && finalEv.type === "final");
  assert.equal(finalEv.response.result?.value, 1.5);
});

test("NimLlmClient detects missing, invalid (401), and valid (200) API keys", async () => {
  const db = new AppDatabase(":memory:");
  const indexer = new DataIndexer(db);
  const settings = createDefaultSettings();
  settings.data.dataFolderPath = path.resolve(process.cwd(), "data-sample");
  await indexer.reindex(settings.data.dataFolderPath);
  const executor = new ToolExecutor(db, indexer, () => settings);

  // 1. Missing / placeholder key
  const placeholderClient = new NimLlmClient(executor, fetch, "MY_NVIDIA_API_KEY");
  assert.equal(placeholderClient.getKeyStatus(), "missing");
  assert.equal(placeholderClient.isKeyValid(), false);

  const missingClient = new NimLlmClient(executor, fetch, "PASTE_KEY_HERE");
  assert.equal(missingClient.getKeyStatus(), "missing");
  assert.equal(missingClient.isKeyValid(), false);
  const missingEvents: StreamEvent[] = [];
  await missingClient.runChatTurn({
    userMessage: "Hello",
    history: [],
    profile: "fast",
    machine: "TBA",
    settings,
    onEvent: (ev) => missingEvents.push(ev),
  });
  const errEv = missingEvents.find((ev) => ev.type === "error");
  assert.ok(errEv && errEv.type === "error");
  assert.equal(errEv.code, "AUTH_MISSING");

  // 2. Invalid key rejected with 401
  const invalidFetch: typeof fetch = async (url) => {
    if (String(url).endsWith("/models")) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  };
  const invalidClient = new NimLlmClient(executor, invalidFetch, "nvapi-bad-key");
  const invalidConn = await invalidClient.testConnection();
  assert.equal(invalidConn.ok, false);
  assert.equal(invalidConn.status, "AUTH_INVALID");
  assert.equal(invalidConn.keyStatus, "invalid");
  assert.equal(invalidClient.isKeyValid(), false);

  // 3. Valid key accepted with 200
  const validFetch: typeof fetch = async (url) => {
    if (String(url).endsWith("/models")) {
      return new Response(JSON.stringify({ data: [{ id: "nvidia/nemotron-3.5-bolt-e4b" }] }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
      status: 200,
    });
  };
  const validClient = new NimLlmClient(executor, validFetch, "nvapi-good-key");
  const validConn = await validClient.testConnection();
  assert.equal(validConn.ok, true);
  assert.equal(validConn.status, "READY");
  assert.equal(validConn.keyStatus, "valid");
  assert.equal(validClient.isKeyValid(), true);

  // 4. Dynamic process.env lookup without constructor override
  const prevEnv = process.env.NVIDIA_API_KEY;
  try {
    process.env.NVIDIA_API_KEY = "nvapi-dynamic-env-key";
    const dynamicClient = new NimLlmClient(executor, validFetch);
    const dynamicConn = await dynamicClient.testConnection();
    assert.equal(dynamicConn.ok, true);
    assert.equal(dynamicConn.keyConfigured, true);
    assert.equal(dynamicClient.isKeyValid(), true);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.NVIDIA_API_KEY;
    } else {
      process.env.NVIDIA_API_KEY = prevEnv;
    }
  }
});

test("POST /api/chat/stream completes SSE turn without premature req.close abort", async () => {
  const tmpAppData = fs.mkdtempSync(path.join(os.tmpdir(), "mexpol-sse-"));
  const prevAppData = process.env.OPERATOR_APPDATA_DIR;
  const prevEnv = process.env.NVIDIA_API_KEY;
  process.env.OPERATOR_APPDATA_DIR = tmpAppData;
  process.env.NVIDIA_API_KEY = "nvapi-sse-test";

  const db = new AppDatabase(":memory:");
  const indexer = new DataIndexer(db);
  const settingsStore = new SettingsStore();
  settingsStore.update({
    data: {
      ...settingsStore.getAll().data,
      dataFolderPath: path.resolve(process.cwd(), "data-sample"),
    },
    ai: {
      ...settingsStore.getAll().ai,
      streaming: false,
    },
  });
  await indexer.reindex(settingsStore.getAll().data.dataFolderPath);

  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                lang: "en",
                display: "SSE completed cleanly.",
                spoken: "SSE completed cleanly.",
                result: null,
                warnings: [],
                needs_input: [],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  const executor = new ToolExecutor(db, indexer, () => settingsStore.getAll());
  const llmClient = new NimLlmClient(executor, mockFetch);
  const updater = new UpdateManager({ updatesDir: path.join(tmpAppData, "updates") });

  const app = express();
  app.use(
    "/api",
    createCommandRouter({ settingsStore, db, indexer, toolExecutor: executor, llmClient, updater })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const res = await fetch(`http://127.0.0.1:${port}/api/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "sess_sse_test",
        userMessage: "Test connection",
        history: [],
        profile: "fast",
        machine: "TBA",
      }),
    });
    const text = await res.text();
    assert.equal(res.status, 200);
    assert.ok(text.includes('"type":"final"'), `Expected final SSE event, got: ${text}`);
    assert.ok(!text.includes("ABORTED"), `Unexpected ABORTED event in SSE: ${text}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevAppData === undefined) delete process.env.OPERATOR_APPDATA_DIR;
    else process.env.OPERATOR_APPDATA_DIR = prevAppData;
    if (prevEnv === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevEnv;
    fs.rmSync(tmpAppData, { recursive: true, force: true });
  }
});

