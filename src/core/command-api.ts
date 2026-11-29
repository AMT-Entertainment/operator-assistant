import { execFile, spawn } from "node:child_process";
import express, { type RequestHandler, type Router } from "express";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { executeFormula } from "./calculator.ts";
import { AppDatabase, ReadOnlySqliteAdapter } from "./db.ts";
import { DataIndexer } from "./indexer.ts";
import { NimLlmClient, isApiKeyConfigured } from "./llm-client.ts";
import { logger, getLogDir } from "./logger.ts";
import { MODEL_PROFILES, type ModelProfileId } from "./models.ts";
import { BASE_SYSTEM_PROMPT } from "./prompts.ts";
import {
  DEFAULT_UPDATE_MANIFEST_URL,
  SettingsStore,
  getDefaultDataFolder,
} from "./settings-store.ts";
import {
  inspectOfflineVoiceStatus,
  synthesizeWithOfflinePiper,
  transcribeWithOfflineWhisper,
} from "./stt-fallback.ts";
import { ToolExecutor } from "./tools.ts";
import { UpdateManager, readBaseAppVersion } from "./updater.ts";
import type {
  FirewallFixResult,
  FirewallRuleStatus,
  StartupDiagnostics,
} from "./diagnostics-types.ts";
import type {
  AppLanguage,
  AppSettings,
  ChatMessageRecord,
  FavoriteCalculationRecord,
  WrongAnswerReport,
} from "./types.ts";

const execFileAsync = promisify(execFile);
const FIREWALL_RULE_NAME = "Mexpol AI Local Core";
const CORE_PORT = Number.parseInt(process.env.PORT || "3000", 10) || 3000;

export type { FirewallFixResult, FirewallRuleStatus, StartupDiagnostics } from "./diagnostics-types.ts";

async function canReachLoopback(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const finish = (value: boolean): void => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(1200);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function readCoreHealth(port: number): Promise<StartupDiagnostics["health"]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/cmd/health`, {
      signal: controller.signal,
    });
    if (!response.ok) return "unreachable";
    const body = (await response.json().catch(() => ({}))) as { status?: string };
    return body.status === "ready" || body.status === "starting" ? body.status : "unknown";
  } catch {
    return "unreachable";
  } finally {
    clearTimeout(timer);
  }
}

export async function inspectFirewallRule(
  name = FIREWALL_RULE_NAME
): Promise<FirewallRuleStatus> {
  const checkedAt = new Date().toISOString();
  if (process.platform !== "win32") {
    return {
      name,
      supported: false,
      present: false,
      enabled: null,
      profile: null,
      raw: "Windows-only check",
      checkedAt,
    };
  }
  try {
    const { stdout, stderr } = await execFileAsync(
      "netsh",
      ["advfirewall", "firewall", "show", "rule", `name=${name}`],
      { windowsHide: true, timeout: 6000 }
    );
    const raw = `${stdout}\n${stderr}`.slice(0, 2000);
    if (/no rules match/i.test(raw)) {
      return { name, supported: true, present: false, enabled: null, profile: null, raw, checkedAt };
    }
    const enabled = /(enabled|aktiviert|włączone)\s*:\s*(yes|ja|tak)/i.test(raw);
    const profile = raw.match(/\bprofile\s*:\s*([^\r\n]+)/i)?.[1]?.trim() ?? null;
    return { name, supported: true, present: true, enabled, profile, raw, checkedAt };
  } catch (err) {
    return {
      name,
      supported: true,
      present: false,
      enabled: null,
      profile: null,
      raw: String(err).slice(0, 2000),
      checkedAt,
    };
  }
}

export async function addLocalCoreFirewallRule(): Promise<FirewallFixResult> {
  const rule = await inspectFirewallRule();
  if (process.platform !== "win32") {
    return {
      ok: false,
      method: "unsupported",
      message: "Windows Firewall setup is only available on Windows.",
      detail: rule.raw,
      rule,
    };
  }

  const args = [
    "advfirewall",
    "firewall",
    "add",
    "rule",
    `name=${FIREWALL_RULE_NAME}`,
    "dir=in",
    "action=allow",
    "protocol=TCP",
    `localport=${CORE_PORT}`,
    "profile=domain,private",
  ];

  try {
    const { stdout, stderr } = await execFileAsync("netsh", args, {
      windowsHide: true,
      timeout: 15000,
    });
    return {
      ok: true,
      method: "netsh",
      message: "Windows Firewall rule is now configured.",
      detail: `${stdout}\n${stderr}`.trim().slice(0, 1000),
      rule: await inspectFirewallRule(),
    };
  } catch (directError) {
    const psScript = [
      "$args = @('advfirewall','firewall','add','rule','name=Mexpol AI Local Core',",
      "'dir=in','action=allow','protocol=TCP','localport=" +
        String(CORE_PORT) +
        "','profile=domain,private')",
      "$p = Start-Process -FilePath 'netsh.exe' -ArgumentList $args -Verb RunAs -Wait -PassThru",
      "if ($p.ExitCode -ne 0) { exit $p.ExitCode }",
    ].join(" ");
    try {
      const { stdout, stderr } = await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript],
        { windowsHide: true, timeout: 180000 }
      );
      return {
        ok: true,
        method: "powershell-runas",
        message: "Windows Firewall rule is now configured (administrator approved).",
        detail: `${stdout}\n${stderr}`.trim().slice(0, 1000),
        rule: await inspectFirewallRule(),
      };
    } catch (elevatedError) {
      return {
        ok: false,
        method: "powershell-runas",
        message:
          "Windows Firewall could not be configured. Approve the administrator prompt or run Mexpol AI as administrator.",
        detail: `${String(directError)}\n${String(elevatedError)}`.slice(0, 2000),
        rule: await inspectFirewallRule(),
      };
    }
  }
}

export async function collectStartupDiagnostics(
  manifestUrl: string,
  appVersion = readBaseAppVersion()
): Promise<StartupDiagnostics> {
  const [loopbackReachable, health, firewallRule] = await Promise.all([
    canReachLoopback(CORE_PORT),
    readCoreHealth(CORE_PORT),
    inspectFirewallRule(),
  ]);
  const suggestions: string[] = [];
  if (!loopbackReachable) {
    suggestions.push("The local core is not listening on port " + CORE_PORT + ".");
  } else if (health === "unreachable") {
    suggestions.push("The local core port is open but its health endpoint is not responding.");
  }
  if (firewallRule.supported && !firewallRule.present) {
    suggestions.push('The Windows Firewall rule "' + FIREWALL_RULE_NAME + '" is missing.');
  }
  return {
    appVersion,
    platform: process.platform,
    port: CORE_PORT,
    loopbackReachable,
    health,
    firewallRule,
    manifestUrl,
    suggestions,
  };
}

export function createDiagnosticsRouter(getManifestUrl: () => string): Router {
  const router = express.Router();

  router.get("/cmd/diagnostics", async (_req, res) => {
    try {
      res.json(await collectStartupDiagnostics(getManifestUrl()));
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  router.post("/cmd/network/fix-firewall", async (_req, res) => {
    try {
      res.json(await addLocalCoreFirewallRule());
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  return router;
}

export interface CoreContext {
  settingsStore: SettingsStore;
  db: AppDatabase;
  indexer: DataIndexer;
  toolExecutor: ToolExecutor;
  llmClient: NimLlmClient;
  updater: UpdateManager;
}

export async function initializeCore(): Promise<CoreContext> {
  const settingsStore = new SettingsStore();
  const settings = settingsStore.getAll();
  const db = new AppDatabase();
  db.pruneOldHistory(settings.privacy.retentionDays);

  const indexer = new DataIndexer(db);
  await indexer.reindex(settings.data.dataFolderPath, settings.data.maxFileSizeMb);
  indexer.startWatcher(
    settings.data.dataFolderPath,
    settings.data.watchForChanges,
    settings.data.maxFileSizeMb
  );

  const toolExecutor = new ToolExecutor(db, indexer, () => settingsStore.getAll());
  const llmClient = new NimLlmClient(toolExecutor);
  const updater = new UpdateManager();

  // Check model catalog and key validity asynchronously so startup stays < 2s.
  // Update checks are intentionally triggered by the UI after the app (and the
  // first-run setup wizard) is visible, never during core startup.
  void llmClient.checkModels(6000).then(() => llmClient.verifyApiKey(6000));

  return { settingsStore, db, indexer, toolExecutor, llmClient, updater };
}

export function createCommandRouter(ctx: CoreContext): Router {
  const router = express.Router();
  router.use(express.json({ limit: "32mb" }));

  // Bootstrap state (never exposes NVIDIA_API_KEY)
  router.get("/cmd/bootstrap", (_req, res) => {
    const settings = ctx.settingsStore.getAll();
    const indexStatus = ctx.indexer.getStatus();
    const machines = ctx.indexer.listMachines(settings.data.dataFolderPath);
    const machineSpecs = ctx.indexer.listMachineSpecs(settings.data.dataFolderPath);
    const formulas = ctx.indexer.listFormulas(
      settings.data.dataFolderPath,
      settings.calculation.disabledFormulas
    );
    const sessions = ctx.db.listSessions();
    const favorites = ctx.db.listFavorites();
    const modelAvailability = ctx.llmClient.getModelAvailability();
    const offlineVoice = inspectOfflineVoiceStatus();

    res.json({
      settings,
      indexStatus,
      machines,
      machineSpecs,
      formulas,
      sessions,
      favorites,
      modelAvailability,
      modelProfiles: MODEL_PROFILES,
      basePrompt: BASE_SYSTEM_PROMPT,
      keyConfigured: isApiKeyConfigured(),
      keyStatus: ctx.llmClient.getKeyStatus(),
      keyValid: ctx.llmClient.isKeyValid(),
      offlineVoice,
      logDir: getLogDir(),
      sampleDataPath: getDefaultDataFolder(),
      updateState: ctx.updater.getState(),
    });
  });

  router.post("/cmd/settings/update", async (req, res) => {
    const patch = req.body as Partial<AppSettings>;
    const prevFolder = ctx.settingsStore.getAll().data.dataFolderPath;
    const prevWatch = ctx.settingsStore.getAll().data.watchForChanges;
    const next = ctx.settingsStore.update(patch);

    if (
      next.data.dataFolderPath !== prevFolder ||
      next.data.watchForChanges !== prevWatch
    ) {
      await ctx.indexer.reindex(next.data.dataFolderPath, next.data.maxFileSizeMb);
      ctx.indexer.startWatcher(
        next.data.dataFolderPath,
        next.data.watchForChanges,
        next.data.maxFileSizeMb
      );
    }

    res.json({
      settings: next,
      indexStatus: ctx.indexer.getStatus(),
      machines: ctx.indexer.listMachines(next.data.dataFolderPath),
      machineSpecs: ctx.indexer.listMachineSpecs(next.data.dataFolderPath),
      formulas: ctx.indexer.listFormulas(
        next.data.dataFolderPath,
        next.calculation.disabledFormulas
      ),
    });
  });

  router.post("/cmd/settings/reset-section", (req, res) => {
    const { section } = req.body as { section: keyof AppSettings };
    const next = ctx.settingsStore.resetSection(section);
    res.json({ settings: next });
  });

  router.post("/cmd/settings/reset", async (_req, res) => {
    const next = ctx.settingsStore.resetSettingsPreservingLanguage();
    await ctx.indexer.reindex(next.data.dataFolderPath, next.data.maxFileSizeMb);
    ctx.indexer.startWatcher(
      next.data.dataFolderPath,
      next.data.watchForChanges,
      next.data.maxFileSizeMb
    );
    res.json({
      settings: next,
      indexStatus: ctx.indexer.getStatus(),
      machines: ctx.indexer.listMachines(next.data.dataFolderPath),
      machineSpecs: ctx.indexer.listMachineSpecs(next.data.dataFolderPath),
      formulas: ctx.indexer.listFormulas(
        next.data.dataFolderPath,
        next.calculation.disabledFormulas
      ),
    });
  });

  const factoryReset: RequestHandler = async (_req, res) => {
    const next = ctx.settingsStore.resetAll();
    ctx.db.clearAllUserData();
    await ctx.indexer.reindex(next.data.dataFolderPath, next.data.maxFileSizeMb);
    ctx.indexer.startWatcher(
      next.data.dataFolderPath,
      next.data.watchForChanges,
      next.data.maxFileSizeMb
    );
    res.json({
      settings: next,
      indexStatus: ctx.indexer.getStatus(),
      sessions: ctx.db.listSessions(),
      favorites: ctx.db.listFavorites(),
      machines: ctx.indexer.listMachines(next.data.dataFolderPath),
      machineSpecs: ctx.indexer.listMachineSpecs(next.data.dataFolderPath),
      formulas: ctx.indexer.listFormulas(
        next.data.dataFolderPath,
        next.calculation.disabledFormulas
      ),
    });
  };

  router.post("/cmd/factory-reset", factoryReset);
  // Legacy endpoint kept for older clients; it now performs a full factory reset too.
  router.post("/cmd/settings/reset-all", factoryReset);

  router.post("/cmd/data/reindex", async (_req, res) => {
    const settings = ctx.settingsStore.getAll();
    const status = await ctx.indexer.reindex(
      settings.data.dataFolderPath,
      settings.data.maxFileSizeMb
    );
    const machines = ctx.indexer.listMachines(settings.data.dataFolderPath);
    const machineSpecs = ctx.indexer.listMachineSpecs(settings.data.dataFolderPath);
    const formulas = ctx.indexer.listFormulas(
      settings.data.dataFolderPath,
      settings.calculation.disabledFormulas
    );
    res.json({ indexStatus: status, machines, machineSpecs, formulas });
  });

  router.get("/cmd/data/tree", (_req, res) => {
    const dataPath = ctx.settingsStore.getAll().data.dataFolderPath;
    res.json({ tree: ctx.indexer.listFileTree(dataPath), rootPath: dataPath });
  });

  router.post("/cmd/data/search", (req, res) => {
    const { query, machine } = req.body as { query: string; machine?: string };
    const hits = ctx.db.searchChunks(String(query ?? ""), machine, 15);
    res.json({ hits });
  });

  router.post("/cmd/data/read-file", (req, res) => {
    try {
      const { path: relPath, startLine, endLine } = req.body as {
        path: string;
        startLine?: number;
        endLine?: number;
      };
      const dataPath = ctx.settingsStore.getAll().data.dataFolderPath;
      const result = ctx.indexer.readDataFile(dataPath, relPath, startLine, endLine);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: String(err) });
    }
  });

  router.post("/cmd/data/test-external-db", async (req, res) => {
    const { type, pathOrUri } = req.body as {
      type: "sqlite" | "mssql" | "postgres";
      pathOrUri: string;
    };
    if (type !== "sqlite") {
      res.json({
        ok: false,
        message: `Adapter interface registered for '${type}'. Only SQLite read-only driver is bundled by default.`,
      });
      return;
    }
    if (!pathOrUri || !fs.existsSync(pathOrUri)) {
      res.json({ ok: false, message: "SQLite file path not found." });
      return;
    }
    const adapter = new ReadOnlySqliteAdapter(path.resolve(pathOrUri));
    const result = await adapter.testConnection();
    res.json(result);
  });

  router.post("/cmd/calc/run-formula", (req, res) => {
    try {
      const { name, inputs } = req.body as {
        name: string;
        inputs: Record<string, number | { value: number; unit?: string }>;
      };
      const settings = ctx.settingsStore.getAll();
      const formulas = ctx.indexer.listFormulas(
        settings.data.dataFolderPath,
        settings.calculation.disabledFormulas
      );
      const formula = formulas.find((f) => f.name === name);
      if (!formula) {
        res.status(404).json({ error: `Formula '${name}' not found.` });
        return;
      }
      const output = executeFormula(formula, inputs, settings.calculation.decimals);
      res.json(output);
    } catch (err) {
      res.status(400).json({ error: String(err) });
    }
  });

  router.get("/cmd/history/sessions", (_req, res) => {
    res.json({ sessions: ctx.db.listSessions() });
  });

  router.get("/cmd/history/messages/:sessionId", (req, res) => {
    res.json({ messages: ctx.db.getMessages(req.params.sessionId) });
  });

  router.post("/cmd/history/save-message", (req, res) => {
    const settings = ctx.settingsStore.getAll();
    if (!settings.privacy.saveHistory) {
      res.json({ saved: false });
      return;
    }
    const { sessionTitle, machine, message } = req.body as {
      sessionTitle: string;
      machine: string;
      message: ChatMessageRecord;
    };
    const now = new Date().toISOString();
    ctx.db.upsertSession({
      id: message.sessionId,
      title: sessionTitle || "Operator Session",
      machine: machine || "ALL",
      createdAt: message.createdAt || now,
      updatedAt: now,
    });
    ctx.db.saveMessage(message);
    res.json({ saved: true, sessions: ctx.db.listSessions() });
  });

  router.delete("/cmd/history/session/:id", (req, res) => {
    ctx.db.deleteSession(req.params.id);
    res.json({ sessions: ctx.db.listSessions() });
  });

  router.post("/cmd/history/clear", (_req, res) => {
    ctx.db.clearHistory();
    res.json({ sessions: [] });
  });

  router.post("/cmd/favorites/add", (req, res) => {
    const fav = req.body as FavoriteCalculationRecord;
    ctx.db.addFavorite(fav);
    res.json({ favorites: ctx.db.listFavorites() });
  });

  router.delete("/cmd/favorites/:id", (req, res) => {
    ctx.db.deleteFavorite(req.params.id);
    res.json({ favorites: ctx.db.listFavorites() });
  });

  router.post("/cmd/report-wrong-answer", (req, res) => {
    const report = req.body as WrongAnswerReport;
    ctx.db.saveWrongAnswerReport(report);
    logger.warn("Feedback", "Operator reported answer for review", {
      messageId: report.messageId,
      reason: report.reason,
    });
    res.json({ ok: true });
  });

  router.get("/cmd/reports", (_req, res) => {
    res.json({ reports: ctx.db.listWrongAnswerReports() });
  });

  router.post("/cmd/network/test", async (_req, res) => {
    const result = await ctx.llmClient.testConnection();
    const modelAvailability = ctx.llmClient.getModelAvailability();
    res.json({ ...result, modelAvailability });
  });

  // Application auto-update endpoints
  router.get("/cmd/updates/status", (_req, res) => {
    res.json({ updateState: ctx.updater.getState() });
  });

  router.post("/cmd/updates/check", async (req, res) => {
    try {
      const { manifestUrl } = (req.body ?? {}) as { manifestUrl?: string };
      const settings = ctx.settingsStore.getAll();
      const targetUrl =
        typeof manifestUrl === "string" && manifestUrl.trim()
          ? manifestUrl
          : settings.general.updateManifestUrl ||
            process.env.MEXPOL_UPDATE_MANIFEST_URL ||
            DEFAULT_UPDATE_MANIFEST_URL;
      const updateState = await ctx.updater.checkForUpdates(targetUrl);
      res.json({ updateState });
    } catch (err) {
      res.status(400).json({ error: String(err), updateState: ctx.updater.getState() });
    }
  });

  router.post("/cmd/updates/download", async (_req, res) => {
    try {
      const updateState = await ctx.updater.downloadAvailableUpdate();
      res.json({ updateState });
    } catch (err) {
      res.status(400).json({ error: String(err), updateState: ctx.updater.getState() });
    }
  });

  router.post("/cmd/updates/install", async (_req, res) => {
    try {
      const updateState = await ctx.updater.installDownloadedUpdate();
      res.json({ updateState });
    } catch (err) {
      res.status(400).json({ error: String(err), updateState: ctx.updater.getState() });
    }
  });

  router.post("/cmd/updates/upload-bundle", (req, res) => {
    try {
      const { zipBase64 } = (req.body ?? {}) as { zipBase64?: string };
      if (!zipBase64 || typeof zipBase64 !== "string") {
        res.status(400).json({ error: "Missing zipBase64 payload." });
        return;
      }
      const cleanB64 = zipBase64.replace(/^data:[^;]+;base64,/, "");
      const buf = Buffer.from(cleanB64, "base64");
      const updateState = ctx.updater.installOfflineBundle(buf);
      res.json({ updateState });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err), updateState: ctx.updater.getState() });
    }
  });

  router.post("/cmd/updates/rollback", (_req, res) => {
    try {
      const updateState = ctx.updater.rollbackToPrevious();
      res.json({ updateState });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err), updateState: ctx.updater.getState() });
    }
  });

  router.post("/cmd/voice/offline-stt", async (req, res) => {
    try {
      const { audioBase64, lang } = req.body as {
        audioBase64: string;
        lang: AppLanguage;
      };
      const buf = Buffer.from(audioBase64, "base64");
      const out = await transcribeWithOfflineWhisper(buf, lang);
      res.json(out);
    } catch (err) {
      res.status(400).json({ error: String(err) });
    }
  });

  router.post("/cmd/voice/offline-tts", async (req, res) => {
    try {
      const { text, lang, voice } = req.body as {
        text: string;
        lang: AppLanguage;
        voice?: string;
      };
      const wav = await synthesizeWithOfflinePiper(text, lang, voice);
      res.setHeader("Content-Type", "audio/wav");
      res.send(wav);
    } catch (err) {
      res.status(400).json({ error: String(err) });
    }
  });

  // Streaming SSE endpoint for NIM AI Chat + deterministic tool loop
  router.post("/chat/stream", async (req, res) => {
    const {
      sessionId,
      userMessage,
      imageDataUrl,
      history,
      profile,
      machine,
    } = req.body as {
      sessionId: string;
      userMessage: string;
      imageDataUrl?: string;
      history: Array<{ role: "user" | "assistant"; content: string }>;
      profile: ModelProfileId;
      machine: string;
    };

    const settings = ctx.settingsStore.getAll();
    if (settings.privacy.disableImageUpload && imageDataUrl) {
      res.status(400).json({ error: "Image upload is disabled in Privacy settings." });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    const abortCtrl = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        abortCtrl.abort();
      }
    });

    const sendSse = (payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    if (!settings.network.offlineMode) {
      if (!isApiKeyConfigured()) {
        sendSse({
          type: "error",
          code: "AUTH_MISSING",
          message: "NVIDIA API key is missing. Configure a valid key to send chat messages.",
        });
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
      if (ctx.llmClient.getKeyStatus() === "invalid") {
        sendSse({
          type: "error",
          code: "AUTH_INVALID",
          message: "NVIDIA API key is invalid or rejected (401/403).",
        });
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
    }

    await ctx.llmClient.runChatTurn({
      userMessage,
      imageDataUrl,
      history: history ?? [],
      profile: profile ?? settings.ai.defaultMode,
      machine: machine ?? settings.calculation.defaultMachine,
      settings,
      signal: abortCtrl.signal,
      onEvent: (ev) => {
        sendSse(ev);
        if (ev.type === "final" && settings.privacy.saveHistory) {
          const now = new Date().toISOString();
          ctx.db.upsertSession({
            id: sessionId,
            title: userMessage.slice(0, 60) || "Operator Session",
            machine: machine || "ALL",
            createdAt: now,
            updatedAt: now,
          });
          ctx.db.saveMessage({
            id: `msg_${Date.now()}_a`,
            sessionId,
            role: "assistant",
            text: ev.response.display,
            structured: ev.response,
            toolTraces: ev.toolTraces,
            modelUsed: ev.modelId,
            createdAt: now,
          });
        }
      },
    });

    if (!res.writableEnded) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  });

  return router;
}
