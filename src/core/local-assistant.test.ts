import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { AppDatabase } from "./db";
import { DataIndexer } from "./indexer";
import { ToolExecutor } from "./tools";
import { createDefaultSettings } from "./settings-store";
import { runLocalAssistantQuery } from "./local-assistant";

test("runLocalAssistantQuery handles deterministic unit conversions offline", async () => {
  const db = new AppDatabase(":memory:");
  const indexer = new DataIndexer(db);
  const settings = createDefaultSettings();
  settings.data.dataFolderPath = path.resolve(process.cwd(), "data-sample");
  await indexer.reindex(settings.data.dataFolderPath);

  const executor = new ToolExecutor(db, indexer, () => settings);
  const out = runLocalAssistantQuery(executor, {
    userMessage: "25.4 mm to in",
    machine: "TBA",
    settings,
    reason: "offline",
  });

  assert.equal(out.response.result?.value, 1);
  assert.equal(out.response.result?.unit, "in");
  assert.equal(out.toolTraces[0]?.name, "convert_units");
});

test("runLocalAssistantQuery evaluates direct math expressions deterministically", async () => {
  const db = new AppDatabase(":memory:");
  const indexer = new DataIndexer(db);
  const settings = createDefaultSettings();
  settings.data.dataFolderPath = path.resolve(process.cwd(), "data-sample");
  await indexer.reindex(settings.data.dataFolderPath);

  const executor = new ToolExecutor(db, indexer, () => settings);
  const out = runLocalAssistantQuery(executor, {
    userMessage: "calc: (24000 / 8) * 1.5 / 60",
    machine: "TBA",
    settings,
    reason: "offline",
  });

  assert.equal(out.response.result?.value, 75);
  assert.equal(out.toolTraces[0]?.name, "calculate");
});

test("runLocalAssistantQuery searches local Mexpol machine manuals and specs", async () => {
  const db = new AppDatabase(":memory:");
  const indexer = new DataIndexer(db);
  const settings = createDefaultSettings();
  settings.data.dataFolderPath = path.resolve(process.cwd(), "data-sample");
  await indexer.reindex(settings.data.dataFolderPath);

  const executor = new ToolExecutor(db, indexer, () => settings);
  const out = runLocalAssistantQuery(executor, {
    userMessage: "PVC sealing temperature",
    machine: "TBA",
    settings,
    reason: "no_key",
  });

  assert.equal(out.toolTraces[0]?.name, "search_data");
  assert.ok(out.response.display.includes("TBA"));
});
