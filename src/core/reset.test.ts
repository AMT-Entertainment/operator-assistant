import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createCommandRouter, type CoreContext } from "./command-api";
import { AppDatabase } from "./db";
import { DataIndexer } from "./indexer";
import { NimLlmClient } from "./llm-client";
import { DEFAULT_UPDATE_MANIFEST_URL, SettingsStore } from "./settings-store";
import { ToolExecutor } from "./tools";
import { UpdateManager } from "./updater";
import type { AppSettings, ChatMessageRecord } from "./types";

const noopFetch: typeof fetch = async () => new Response("{}");

async function withApi(
  run: (ctx: CoreContext, port: number) => Promise<void>
): Promise<void> {
  const tmpAppData = fs.mkdtempSync(path.join(os.tmpdir(), "mexpol-reset-"));
  const prevAppData = process.env.OPERATOR_APPDATA_DIR;
  process.env.OPERATOR_APPDATA_DIR = tmpAppData;

  const db = new AppDatabase(path.join(tmpAppData, "operator-assistant.db"));
  const settingsStore = new SettingsStore();
  const settings = settingsStore.getAll();
  settingsStore.update({
    setupCompleted: true,
    general: { ...settings.general, language: "pl", updateManifestUrl: "https://example.test" },
    voice: {
      ...settings.voice,
      voiceLanguage: "pl-PL",
      voicesByLang: { ...settings.voice.voicesByLang, pl: "Jacek" },
    },
    appearance: { ...settings.appearance, theme: "light", accentColor: "#2563EB" },
    data: {
      ...settings.data,
      dataFolderPath: path.resolve(process.cwd(), "data-sample"),
    },
  });

  const indexer = new DataIndexer(db);
  await indexer.reindex(settingsStore.getAll().data.dataFolderPath);
  const toolExecutor = new ToolExecutor(db, indexer, () => settingsStore.getAll());
  const llmClient = new NimLlmClient(toolExecutor, noopFetch);
  const updater = new UpdateManager({ updatesDir: path.join(tmpAppData, "updates") });
  const ctx: CoreContext = { settingsStore, db, indexer, toolExecutor, llmClient, updater };

  const app = express();
  app.use("/api", createCommandRouter(ctx));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  try {
    await run(ctx, port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    indexer.stopWatcher?.();
    if (prevAppData === undefined) delete process.env.OPERATOR_APPDATA_DIR;
    else process.env.OPERATOR_APPDATA_DIR = prevAppData;
    fs.rmSync(tmpAppData, { recursive: true, force: true });
  }
}

function seedUserData(ctx: CoreContext): void {
  const now = new Date().toISOString();
  ctx.db.upsertSession({
    id: "sess_seed",
    title: "Seed chat",
    machine: "TBA",
    createdAt: now,
    updatedAt: now,
  });
  const message: ChatMessageRecord = {
    id: "msg_seed",
    sessionId: "sess_seed",
    role: "user",
    text: "TBA cycle time?",
    createdAt: now,
  };
  ctx.db.saveMessage(message);
  ctx.db.addFavorite({
    id: "fav_seed",
    title: "Seed favorite",
    machine: "TBA",
    result: {
      value: 1.5,
      unit: "s",
      formula: "1 + 0.5",
      formulaName: "cycle_time",
      machine: "TBA",
      inputs: [{ id: "a", value: 1, unit: "s" }],
      sources: ["machines/TBA/formulas.json"],
    },
    createdAt: now,
  });
  ctx.db.saveWrongAnswerReport({
    id: "rep_seed",
    sessionId: "sess_seed",
    messageId: "msg_seed",
    question: "Seed chat",
    answer: "1.5 s",
    reason: "test",
    createdAt: now,
  });
}

async function postReset(port: number, endpoint: string): Promise<AppSettings> {
  const res = await fetch(`http://127.0.0.1:${port}/api${endpoint}`, {
    method: "POST",
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { settings: AppSettings };
  return data.settings;
}

test("settings reset keeps language, chats, favorites, and setup but restores other defaults", async () => {
  await withApi(async (ctx, port) => {
    seedUserData(ctx);

    const settings = await postReset(port, "/cmd/settings/reset");

    assert.equal(settings.general.language, "pl");
    assert.equal(settings.voice.voiceLanguage, "pl-PL");
    assert.equal(settings.voice.voicesByLang.pl, "Jacek");
    assert.equal(settings.setupCompleted, true);
    assert.equal(settings.appearance.theme, "dark");
    assert.equal(settings.appearance.accentColor, "#FF7A1A");
    assert.equal(settings.general.updateManifestUrl, DEFAULT_UPDATE_MANIFEST_URL);
    assert.equal(ctx.db.listSessions().length, 1);
    assert.equal(ctx.db.listFavorites().length, 1);
    assert.equal(ctx.db.listWrongAnswerReports().length, 1);
  });
});

test("factory reset deletes saved app data and restores every setting including language", async () => {
  await withApi(async (ctx, port) => {
    seedUserData(ctx);

    const settings = await postReset(port, "/cmd/factory-reset");

    assert.equal(settings.general.language, "en");
    assert.equal(settings.voice.voiceLanguage, "en-US");
    assert.equal(settings.voice.voicesByLang.pl, "");
    assert.equal(settings.setupCompleted, false);
    assert.equal(settings.appearance.theme, "dark");
    assert.equal(ctx.db.listSessions().length, 0);
    assert.equal(ctx.db.listFavorites().length, 0);
    assert.equal(ctx.db.listWrongAnswerReports().length, 0);
    assert.equal(settings.data.dataFolderPath, path.resolve(process.cwd(), "data-sample"));
    assert.ok(ctx.db.getIndexStats().fileCount > 0, "default data index should be rebuilt");
  });
});

test("clearAllUserData removes chats, favorites, feedback, and the search index", async () => {
  await withApi(async (ctx) => {
    seedUserData(ctx);
    assert.ok(ctx.db.getIndexStats().fileCount > 0);

    ctx.db.clearAllUserData();

    assert.equal(ctx.db.listSessions().length, 0);
    assert.equal(ctx.db.listFavorites().length, 0);
    assert.equal(ctx.db.listWrongAnswerReports().length, 0);
    assert.equal(ctx.db.getIndexStats().fileCount, 0);
    assert.equal(ctx.db.getIndexStats().chunkCount, 0);
  });
});
