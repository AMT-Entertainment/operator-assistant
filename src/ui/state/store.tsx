import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type {
  ApiKeyStatus,
  ModelAvailabilityState,
  ModelProfileConfig,
  ModelProfileId,
} from "../../core/models";
import { invoke } from "@tauri-apps/api/core";
import { apiFetch, apiJson, isTauriRuntime } from "../../core/api";
import type {
  FirewallFixResult,
  StartupDiagnostics,
} from "../../core/diagnostics-types";
import type { OfflineVoiceStatus } from "../../core/stt-fallback";
import type { UpdateStateInfo } from "../../core/updater";
import type {
  AppLanguage,
  AppSettings,
  ChatMessageRecord,
  ChatSessionRecord,
  FavoriteCalculationRecord,
  FormulaDefinition,
  IndexStatusInfo,
  MachineSpecSummary,
  StructuredAssistantResponse,
  ToolTraceItem,
} from "../../core/types";
import { translate } from "../i18n";
import { pickNextGreetingIndex } from "../i18n/greetings";
import { resolveEffectiveMotion } from "../motion/tokens";
import { playEarcon } from "../voice/earcons";
import {
  checkSttCapabilities,
  selectSttProvider,
  type SttCapabilities,
  type SttProvider,
} from "../voice/stt";
import { speakText, stopSpeaking } from "../voice/tts";
import { LoadingScreen, type LoadingStage } from "../components/LoadingScreen";

interface BootstrapPayload {
  settings: AppSettings;
  machines?: string[];
  machineSpecs?: MachineSpecSummary[];
  formulas?: FormulaDefinition[];
  indexStatus?: IndexStatusInfo;
  sessions?: ChatSessionRecord[];
  favorites?: FavoriteCalculationRecord[];
  modelAvailability?: ModelAvailabilityState | null;
  modelProfiles?: Record<ModelProfileId, ModelProfileConfig> | null;
  basePrompt?: string;
  keyConfigured?: boolean;
  keyStatus?: ApiKeyStatus;
  offlineVoice?: OfflineVoiceStatus | null;
  logDir?: string;
  sampleDataPath?: string;
  updateState?: UpdateStateInfo;
}

interface NetworkCheckPayload {
  ok?: boolean;
  modelAvailability?: ModelAvailabilityState;
  keyConfigured?: boolean;
  keyStatus?: ApiKeyStatus;
}

export type ActivePage = "chat" | "tools" | "history" | "favorites" | "data" | "settings";
export type TalkState = "idle" | "listening" | "thinking" | "speaking" | "error";

export interface ToastItem {
  id: string;
  level: "info" | "warn" | "error" | "ok";
  text: string;
}

interface AppContextValue {
  loaded: boolean;
  settings: AppSettings;
  showWizard: boolean;
  setShowWizard: (show: boolean) => void;
  activePage: ActivePage;
  setActivePage: (page: ActivePage) => void;
  railExpanded: boolean;
  setRailExpanded: (v: boolean) => void;
  activeMachine: string;
  setActiveMachine: (m: string) => void;
  modelMode: ModelProfileId;
  setModelMode: (m: ModelProfileId) => void;
  machines: string[];
  machineSpecs: MachineSpecSummary[];
  formulas: FormulaDefinition[];
  indexStatus: IndexStatusInfo;
  modelAvailability: ModelAvailabilityState | null;
  modelProfiles: Record<ModelProfileId, ModelProfileConfig> | null;
  basePrompt: string;
  keyConfigured: boolean;
  keyStatus: ApiKeyStatus;
  keyValid: boolean;
  canSendChat: boolean;
  offlineVoice: OfflineVoiceStatus | null;
  logDir: string;
  sampleDataPath: string;
  updateState: UpdateStateInfo | null;
  sttCaps: SttCapabilities;
  isOffline: boolean;

  sessions: ChatSessionRecord[];
  favorites: FavoriteCalculationRecord[];
  activeSessionId: string;
  messages: ChatMessageRecord[];
  streamingText: string;
  activeToolTraces: ToolTraceItem[];
  isGenerating: boolean;

  talkState: TalkState;
  talkErrorReason: string;
  micLevel: number;
  interimTranscript: string;
  composerText: string;
  setComposerText: (v: string) => void;
  attachedImage: string | null;
  setAttachedImage: (v: string | null) => void;

  guidedFormulaName: string | null;
  setGuidedFormulaName: (name: string | null) => void;
  unitConverterOpen: boolean;
  setUnitConverterOpen: (v: boolean) => void;

  toasts: ToastItem[];
  pushToast: (level: ToastItem["level"], text: string) => void;
  dismissToast: (id: string) => void;

  t: (key: string, vars?: Record<string, string | number>) => string;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  resetSettingsSection: (section: keyof AppSettings) => Promise<void>;
  resetSettings: () => Promise<void>;
  factoryReset: () => Promise<void>;
  reindexData: () => Promise<void>;
  testNimConnection: () => Promise<{ ok: boolean; status: string }>;
  checkForUpdates: (manifestUrl?: string) => Promise<UpdateStateInfo | null>;
  downloadAndInstallUpdate: () => Promise<UpdateStateInfo | null>;
  installOfflineUpdateBundle: (file: File) => Promise<UpdateStateInfo | null>;
  rollbackUpdate: () => Promise<UpdateStateInfo | null>;

  newChat: () => void;
  greetingIndex: number;
  loadSession: (sessionId: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  clearAllHistory: () => Promise<void>;
  sendMessage: (textOverride?: string) => Promise<void>;
  cancelGeneration: () => void;
  runDeterministicFormula: (
    formulaName: string,
    inputs: Record<string, number | { value: number; unit?: string }>
  ) => Promise<void>;
  runLocalUnitConversion: (value: number, from: string, to: string) => void;
  addFavorite: (title: string, result: NonNullable<StructuredAssistantResponse["result"]>) => Promise<void>;
  removeFavorite: (id: string) => Promise<void>;
  reportWrongAnswer: (msgId: string, question: string, answer: string, reason: string) => Promise<void>;

  handleTalkButtonPress: () => void;
  handleTalkButtonRelease: () => void;
  readAloud: (text: string, lang: AppLanguage) => void;
  stopTts: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loaded, setLoaded] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const [loadingStage, setLoadingStage] = useState<LoadingStage>("core");
  const [loadingProgress, setLoadingProgress] = useState(8);
  const [startupLogs, setStartupLogs] = useState<string[]>([]);
  const [startupDiagnostics, setStartupDiagnostics] = useState<StartupDiagnostics | null>(null);
  const [firewallFixing, setFirewallFixing] = useState(false);
  const [firewallMessage, setFirewallMessage] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [activePage, setActivePage] = useState<ActivePage>("chat");
  const [railExpanded, setRailExpanded] = useState(false);
  const [activeMachine, setActiveMachine] = useState("ALL");
  const [modelMode, setModelMode] = useState<ModelProfileId>("fast");

  const [machines, setMachines] = useState<string[]>([]);
  const [machineSpecs, setMachineSpecs] = useState<MachineSpecSummary[]>([]);
  const [formulas, setFormulas] = useState<FormulaDefinition[]>([]);
  const [indexStatus, setIndexStatus] = useState<IndexStatusInfo>({
    dataFolderPath: "",
    fileCount: 0,
    chunkCount: 0,
    machines: [],
    lastIndexedAt: null,
    indexing: false,
    watching: false,
  });
  const [modelAvailability, setModelAvailability] = useState<ModelAvailabilityState | null>(null);
  const [modelProfiles, setModelProfiles] = useState<Record<ModelProfileId, ModelProfileConfig> | null>(null);
  const [basePrompt, setBasePrompt] = useState("");
  const [keyConfigured, setKeyConfigured] = useState(false);
  const [keyStatus, setKeyStatus] = useState<ApiKeyStatus>("missing");
  const [offlineVoice, setOfflineVoice] = useState<OfflineVoiceStatus | null>(null);
  const [logDir, setLogDir] = useState("");
  const [sampleDataPath, setSampleDataPath] = useState("");
  const [updateState, setUpdateState] = useState<UpdateStateInfo | null>(null);
  const [isOffline, setIsOffline] = useState(typeof navigator !== "undefined" ? !navigator.onLine : false);

  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [favorites, setFavorites] = useState<FavoriteCalculationRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState(() => `sess_${Date.now()}`);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [streamingText, setStreamingText] = useState("");
  const [activeToolTraces, setActiveToolTraces] = useState<ToolTraceItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [greetingIndex, setGreetingIndex] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem("mexpol_last_greeting_idx");
      const prev = raw !== null ? Number.parseInt(raw, 10) : null;
      const next = pickNextGreetingIndex(Number.isFinite(prev) ? prev : null, 50);
      window.localStorage.setItem("mexpol_last_greeting_idx", String(next));
      return next;
    } catch {
      return 0;
    }
  });

  const [talkState, setTalkState] = useState<TalkState>("idle");
  const [talkErrorReason, setTalkErrorReason] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [composerText, setComposerText] = useState("");
  const [attachedImage, setAttachedImage] = useState<string | null>(null);

  const [guidedFormulaName, setGuidedFormulaName] = useState<string | null>(null);
  const [unitConverterOpen, setUnitConverterOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const sttRef = useRef<SttProvider | null>(null);
  const lastTapRef = useRef<number>(0);
  const backgroundUpdateStartedRef = useRef(false);
  const retryDelayTimerRef = useRef<number | undefined>(undefined);
  const bootstrapRetryTimerRef = useRef<number | undefined>(undefined);

  const pushToast = useCallback((level: ToastItem["level"], text: string) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, level, text }]);
    if (level !== "error") {
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) =>
      translate(settings?.general.language ?? "en", key, vars),
    [settings?.general.language]
  );
  // Startup callbacks stay stable while the language changes, so use a ref for
  // translated terminal lines instead of restarting the bootstrap effect.
  const tRef = useRef(t);
  tRef.current = t;

  const appendStartupLog = useCallback(
    (level: "info" | "ok" | "warn" | "err", message: string) => {
      const stamp = new Date().toLocaleTimeString([], { hour12: false });
      setStartupLogs((prev) => [...prev, `[${level}] ${stamp} ${message}`].slice(-80));
    },
    []
  );

  useEffect(
    () => () => {
      if (retryDelayTimerRef.current !== undefined) {
        window.clearTimeout(retryDelayTimerRef.current);
      }
    },
    []
  );

  const retryBootstrap = useCallback(
    (options?: { keepMessage?: boolean; delayMs?: number; logRetry?: boolean }) => {
      if (!options?.keepMessage) setFirewallMessage(null);
      setBootstrapError(null);
      setLoaded(false);
      setLoadingStage("core");
      setLoadingProgress(8);
      if (options?.logRetry !== false) {
        appendStartupLog("info", tRef.current("loading.log.retry"));
      }
      const advance = () => setBootstrapAttempt((n) => n + 1);
      if (options?.delayMs) {
        if (retryDelayTimerRef.current !== undefined) {
          window.clearTimeout(retryDelayTimerRef.current);
        }
        if (bootstrapRetryTimerRef.current !== undefined) {
          window.clearTimeout(bootstrapRetryTimerRef.current);
        }
        retryDelayTimerRef.current = window.setTimeout(advance, options.delayMs);
      } else {
        advance();
      }
    },
    [appendStartupLog]
  );

  const runStartupDiagnostics = useCallback(async (): Promise<StartupDiagnostics | null> => {
    appendStartupLog("info", tRef.current("loading.log.recheck"));
    try {
      const data = isTauriRuntime()
        ? await invoke<StartupDiagnostics>("diagnose_startup")
        : await apiJson<StartupDiagnostics>("/api/cmd/diagnostics");
      setStartupDiagnostics(data);
      const firewallOk =
        data.firewallRule.supported &&
        data.firewallRule.present &&
        data.firewallRule.enabled !== false;
      const loopbackLabel = data.loopbackReachable
        ? tRef.current("loading.ok")
        : tRef.current("loading.missing");
      const firewallLabel = !data.firewallRule.supported
        ? tRef.current("loading.unavailable")
        : firewallOk
          ? tRef.current("loading.allowed")
          : tRef.current("loading.missing");
      appendStartupLog(
        firewallOk && data.loopbackReachable ? "ok" : "warn",
        `${tRef.current("loading.loopback")}: ${loopbackLabel} | ${tRef.current("loading.firewall")}: ${firewallLabel}`
      );
      return data;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setFirewallMessage(message);
      appendStartupLog("err", message);
      return null;
    }
  }, [appendStartupLog]);

  const fixWindowsFirewall = useCallback(async (): Promise<void> => {
    setFirewallFixing(true);
    setFirewallMessage(null);
    appendStartupLog("warn", tRef.current("loading.log.firewall"));
    try {
      const result = isTauriRuntime()
        ? await invoke<FirewallFixResult>("fix_firewall")
        : await apiJson<FirewallFixResult>("/api/cmd/network/fix-firewall", {
            method: "POST",
          });
      setFirewallMessage(result.message);
      appendStartupLog(result.ok ? "ok" : "err", result.message);
      if (result.rule) {
        setStartupDiagnostics((prev) =>
          prev ? { ...prev, firewallRule: result.rule as StartupDiagnostics["firewallRule"] } : prev
        );
      }
      if (result.ok) {
        appendStartupLog("ok", tRef.current("loading.log.firewallDone"));
        // Keep the success message on screen long enough to read it before the
        // loading view is replaced by the retry attempt.
        retryBootstrap({ keepMessage: true, delayMs: 1400, logRetry: false });
      } else {
        void runStartupDiagnostics();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setFirewallMessage(message);
      appendStartupLog("err", message);
    } finally {
      setFirewallFixing(false);
    }
  }, [appendStartupLog, retryBootstrap, runStartupDiagnostics]);

  // Load bootstrap state. The local core now binds port 3000 before indexing,
  // so these retries only cover sidecar startup, not a long indexing pass.
  // If it still cannot connect, show a retry screen instead of an endless spinner.
  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;
    let readyTimer: number | undefined;
    let healthLogged = false;
    let bootstrapLogged = false;
    let dataLogged = false;
    let invalidJsonLogged = false;
    let finished = false;

    const checkHealth = (): void => {
      void apiJson<{ status?: string }>("/api/cmd/health")
        .then((health) => {
          if (!active || finished || healthLogged) return;
          healthLogged = true;
          setLoadingStage("health");
          setLoadingProgress(24);
          if (health.status === "ready") {
            appendStartupLog("ok", tRef.current("loading.log.healthReady"));
          } else {
            appendStartupLog("info", tRef.current("loading.log.healthStarting"));
          }
        })
        .catch(() => {
          // No listener yet; the bootstrap retry below will keep probing.
        });
    };

    const loadBootstrap = (attempt = 0): void => {
      checkHealth();
      apiJson<BootstrapPayload>("/api/cmd/bootstrap")
        .then((data) => {
          if (!active || finished) return;
          finished = true;
          setLoadingStage("bootstrap");
          setLoadingProgress(48);
          if (!bootstrapLogged) {
            bootstrapLogged = true;
            appendStartupLog("info", tRef.current("loading.log.loadingSettings"));
          }

          const s = data.settings;
          setSettings(s);
          setMachines(data.machines ?? []);
          setMachineSpecs(data.machineSpecs ?? []);
          setFormulas(data.formulas ?? []);
          if (data.indexStatus) setIndexStatus(data.indexStatus);
          setSessions(data.sessions ?? []);
          setFavorites(data.favorites ?? []);
          setModelAvailability(data.modelAvailability ?? null);
          setModelProfiles(data.modelProfiles ?? null);
          setBasePrompt(data.basePrompt ?? "");
          const configured = Boolean(data.keyConfigured);
          const initialKeyStatus: ApiKeyStatus =
            data.keyStatus ?? (configured ? "checking" : "missing");
          setKeyConfigured(configured);
          setKeyStatus(initialKeyStatus);
          setOfflineVoice(data.offlineVoice ?? null);
          setLogDir(data.logDir ?? "");
          setSampleDataPath(data.sampleDataPath ?? "");

          if (data.updateState) setUpdateState(data.updateState);
          setBootstrapError(null);

          setActiveMachine(s.calculation.defaultMachine || "ALL");
          setModelMode(s.ai.defaultMode || "fast");

          setLoadingStage("data");
          setLoadingProgress(82);
          if (!dataLogged) {
            dataLogged = true;
            appendStartupLog("ok", tRef.current("loading.log.loadedData"));
          }

          const params = new URLSearchParams(window.location.search);
          const autoStart = params.get("autostart") === "1";
          setShowWizard(!s.setupCompleted && !autoStart);

          setLoadingStage("ready");
          setLoadingProgress(100);
          readyTimer = window.setTimeout(() => {
            if (active) setLoaded(true);
          }, 180);

          if (configured && initialKeyStatus === "checking") {
            void apiJson<NetworkCheckPayload>("/api/cmd/network/test", { method: "POST" })
              .then((net) => {
                if (!active) return;
                if (net.modelAvailability) setModelAvailability(net.modelAvailability);
                setKeyConfigured(Boolean(net.keyConfigured));
                setKeyStatus(
                  net.keyStatus ?? (net.keyConfigured ? (net.ok ? "valid" : "invalid") : "missing")
                );
              })
              .catch(() => {});
          }
        })
        .catch((err: unknown) => {
          if (!active || finished) return;
          const detail = err instanceof Error ? err.message : String(err);
          if (
            !invalidJsonLogged &&
            (detail.includes("Expected JSON") || detail.includes("Invalid JSON"))
          ) {
            invalidJsonLogged = true;
            appendStartupLog("err", tRef.current("loading.log.invalidJson"));
          }
          if (attempt % 10 === 0) {
            appendStartupLog(
              "warn",
              tRef.current("loading.log.healthFailed", { attempt: attempt + 1 })
            );
          }
          if (attempt < 80) {
            retryTimer = window.setTimeout(
              () => loadBootstrap(attempt + 1),
              attempt < 10 ? 250 : 500
            );
            bootstrapRetryTimerRef.current = retryTimer;
          } else {
            const friendly =
              detail.includes("fetch failed") || detail.includes("Failed to fetch")
                ? tRef.current("loading.log.healthFailed", { attempt: attempt + 1 })
                : detail;
            setBootstrapError(friendly);
            appendStartupLog("err", friendly);
            void runStartupDiagnostics();
          }
        });
    };

    loadBootstrap();

    return () => {
      active = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      bootstrapRetryTimerRef.current = undefined;
      if (readyTimer !== undefined) window.clearTimeout(readyTimer);
    };
  }, [appendStartupLog, bootstrapAttempt, runStartupDiagnostics]);

  // Apply theme, accent color, font scale, motion mode, and window visibility pause
  useEffect(() => {
    if (!settings) return;
    const html = document.documentElement;
    const osDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true;
    const theme = settings.appearance.theme;
    const useHighContrast = settings.appearance.highContrast || theme === "high-contrast";
    const useBlue = !useHighContrast && theme === "blue";
    const useDark = !useHighContrast && !useBlue && (theme === "dark" || (theme === "auto" && osDark));
    const isDarkSurface = useDark || useBlue || useHighContrast;

    html.classList.toggle("dark", useDark);
    html.classList.toggle("blue", useBlue);
    html.classList.toggle("high-contrast", useHighContrast);

    const effMotion = resolveEffectiveMotion(
      settings.appearance.motionMode,
      settings.appearance.reduceMotion
    );
    html.classList.toggle("motion-reduced", effMotion === "reduced");
    html.classList.toggle("motion-off", effMotion === "off");

    const accent = settings.appearance.accentColor || "#FF7A1A";
    if (accent === "#2563EB") {
      const primaryBlue = isDarkSurface ? "#3B82F6" : "#2563EB";
      html.style.setProperty("--accent", primaryBlue);
      html.style.setProperty("--accent-fg", "#FFFFFF");
      html.style.setProperty("--accent-soft", "rgba(59, 130, 246, 0.18)");
      html.style.setProperty("--accent-secondary", isDarkSurface ? "#60A5FA" : "#1D4ED8");
      html.style.setProperty("--accent-secondary-soft", "rgba(59, 130, 246, 0.14)");
    } else if (accent === "#76B900") {
      html.style.setProperty("--accent", "#76B900");
      html.style.setProperty("--accent-fg", "#09101B");
      html.style.setProperty("--accent-soft", "rgba(118, 185, 0, 0.18)");
      html.style.setProperty("--accent-secondary", isDarkSurface ? "#84CC16" : "#4D7C0F");
      html.style.setProperty("--accent-secondary-soft", "rgba(118, 185, 0, 0.14)");
    } else {
      html.style.setProperty("--accent", "#FF7A1A");
      html.style.setProperty("--accent-fg", "#09101B");
      html.style.setProperty("--accent-soft", "rgba(255, 122, 26, 0.18)");
      html.style.setProperty("--accent-secondary", isDarkSurface ? "#FB923C" : "#EA580C");
      html.style.setProperty("--accent-secondary-soft", "rgba(255, 122, 26, 0.14)");
    }
    html.style.fontSize = `${(18 * settings.appearance.fontSizeScale) / 100}px`;
    html.lang = settings.general.language;
  }, [settings]);

  // Pause ambient loops when window is hidden or minimized
  useEffect(() => {
    const onVis = () => {
      document.documentElement.classList.toggle("window-paused", document.hidden);
    };
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const res = await apiFetch("/api/cmd/settings/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      setSettings(data.settings);
      if (data.indexStatus) setIndexStatus(data.indexStatus);
      if (data.machines) setMachines(data.machines);
      if (data.machineSpecs) setMachineSpecs(data.machineSpecs);
      if (data.formulas) setFormulas(data.formulas);
    },
    []
  );

  const resetSettingsSection = useCallback(async (section: keyof AppSettings) => {
    const res = await apiFetch("/api/cmd/settings/reset-section", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section }),
    });
    const data = await res.json();
    setSettings(data.settings);
  }, []);

  const resetSettings = useCallback(async () => {
    const res = await apiFetch("/api/cmd/settings/reset", { method: "POST" });
    const data = await res.json();
    setSettings(data.settings);
    if (data.indexStatus) setIndexStatus(data.indexStatus);
    if (data.machines) setMachines(data.machines);
    if (data.machineSpecs) setMachineSpecs(data.machineSpecs);
    if (data.formulas) setFormulas(data.formulas);
    setActiveMachine(data.settings.calculation.defaultMachine || "ALL");
    setModelMode(data.settings.ai.defaultMode || "fast");
  }, []);

  const factoryReset = useCallback(async () => {
    abortRef.current?.abort();
    stopSpeaking();
    const res = await apiFetch("/api/cmd/factory-reset", { method: "POST" });
    const data = await res.json();
    setSettings(data.settings);
    setSessions(data.sessions ?? []);
    setFavorites(data.favorites ?? []);
    if (data.indexStatus) setIndexStatus(data.indexStatus);
    if (data.machines) setMachines(data.machines);
    if (data.machineSpecs) setMachineSpecs(data.machineSpecs);
    if (data.formulas) setFormulas(data.formulas);
    setActiveMachine("ALL");
    setModelMode("fast");
    setActiveSessionId(`sess_${Date.now()}`);
    setMessages([]);
    setStreamingText("");
    setActiveToolTraces([]);
    setComposerText("");
    setAttachedImage(null);
    setIsGenerating(false);
    setTalkState("idle");
    setActivePage("chat");
    setShowWizard(true);
    try {
      for (const key of Object.keys(window.localStorage)) {
        if (key.startsWith("mexpol_")) window.localStorage.removeItem(key);
      }
    } catch {
      // ignore storage restrictions
    }
    setGreetingIndex(0);
  }, []);

  const reindexData = useCallback(async () => {
    setIndexStatus((prev) => ({ ...prev, indexing: true }));
    const res = await apiFetch("/api/cmd/data/reindex", { method: "POST" });
    const data = await res.json();
    setIndexStatus(data.indexStatus);
    if (data.machines) setMachines(data.machines);
    if (data.machineSpecs) setMachineSpecs(data.machineSpecs);
    if (data.formulas) setFormulas(data.formulas);
  }, []);

  const testNimConnection = useCallback(async () => {
    const res = await apiFetch("/api/cmd/network/test", { method: "POST" });
    const data = await res.json();
    if (data.modelAvailability) setModelAvailability(data.modelAvailability);
    setKeyConfigured(Boolean(data.keyConfigured));
    setKeyStatus(
      data.keyStatus ?? (data.keyConfigured ? (data.ok ? "valid" : "invalid") : "missing")
    );
    return { ok: Boolean(data.ok), status: String(data.status) };
  }, []);

  const checkForUpdates = useCallback(
    async (manifestUrl?: string, quiet = false): Promise<UpdateStateInfo | null> => {
      setUpdateState((prev) => (prev ? { ...prev, phase: "checking", lastError: null } : prev));
      const res = await apiFetch("/api/cmd/updates/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(manifestUrl !== undefined ? { manifestUrl } : {}),
      });
      const data = await res.json();
      if (data.updateState) setUpdateState(data.updateState as UpdateStateInfo);
      if (!quiet) {
        if (!res.ok) {
          pushToast("error", String(data.error ?? "Update check failed."));
        } else if (data.updateState?.phase === "error" && data.updateState?.lastError) {
          pushToast("error", String(data.updateState.lastError));
        } else if (data.updateState?.availableUpdate) {
          pushToast(
            "info",
            translate(settings?.general.language ?? "en", "settings.updates.available", {
              version: data.updateState.availableUpdate.version,
            })
          );
        }
      }
      return (data.updateState as UpdateStateInfo) ?? null;
    },
    [pushToast, settings?.general.language]
  );

  // Start the app first (including the first-run setup wizard). Only once the
  // wizard is out of the way do we quietly probe the network and check the
  // public update feed in the background. Nothing here blocks the UI.
  useEffect(() => {
    if (
      !loaded ||
      showWizard ||
      !settings?.general.autoUpdateCheck ||
      backgroundUpdateStartedRef.current
    ) {
      return;
    }
    backgroundUpdateStartedRef.current = true;

    void apiFetch("/api/cmd/network/test", { method: "POST" })
      .then((r) => r.json())
      .then((net) => {
        if (net.modelAvailability) setModelAvailability(net.modelAvailability);
      })
      .catch(() => {});

    void checkForUpdates(undefined, true).then((state) => {
      if (state?.phase === "error") {
        pushToast(
          "warn",
          translate(settings?.general.language ?? "en", "updater.backgroundError")
        );
      }
    });
  }, [
    loaded,
    showWizard,
    settings?.general.autoUpdateCheck,
    settings?.general.language,
    checkForUpdates,
    pushToast,
  ]);

  const downloadAndInstallUpdate = useCallback(async (): Promise<UpdateStateInfo | null> => {
    setUpdateState((prev) =>
      prev ? { ...prev, phase: "downloading", progressPct: 10, lastError: null } : prev
    );
    const dlRes = await apiFetch("/api/cmd/updates/download", { method: "POST" });
    const dlData = await dlRes.json();
    if (dlData.updateState) setUpdateState(dlData.updateState as UpdateStateInfo);
    if (!dlRes.ok || dlData.updateState?.phase === "error") {
      pushToast("error", String(dlData.error ?? dlData.updateState?.lastError ?? "Download failed."));
      return (dlData.updateState as UpdateStateInfo) ?? null;
    }

    setUpdateState((prev) => (prev ? { ...prev, phase: "installing" } : prev));
    const instRes = await apiFetch("/api/cmd/updates/install", { method: "POST" });
    const instData = await instRes.json();
    if (instData.updateState) setUpdateState(instData.updateState as UpdateStateInfo);
    if (!instRes.ok || instData.updateState?.phase === "error") {
      pushToast("error", String(instData.error ?? instData.updateState?.lastError ?? "Install failed."));
    } else if (instData.updateState?.currentVersion) {
      pushToast(
        "ok",
        translate(settings?.general.language ?? "en", "settings.updates.installed", {
          version: instData.updateState.currentVersion,
        })
      );
    }
    return (instData.updateState as UpdateStateInfo) ?? null;
  }, [pushToast, settings?.general.language]);

  const installOfflineUpdateBundle = useCallback(
    async (file: File): Promise<UpdateStateInfo | null> => {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const zipBase64 = btoa(binary);

      setUpdateState((prev) => (prev ? { ...prev, phase: "installing", lastError: null } : prev));
      const res = await apiFetch("/api/cmd/updates/upload-bundle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zipBase64 }),
      });
      const data = await res.json();
      if (data.updateState) setUpdateState(data.updateState as UpdateStateInfo);
      if (!res.ok) {
        pushToast("error", String(data.error ?? "Offline bundle install failed."));
        return (data.updateState as UpdateStateInfo) ?? null;
      }
      pushToast(
        "ok",
        translate(settings?.general.language ?? "en", "settings.updates.installed", {
          version: data.updateState?.currentVersion ?? "",
        })
      );
      return (data.updateState as UpdateStateInfo) ?? null;
    },
    [pushToast, settings?.general.language]
  );

  const rollbackUpdate = useCallback(async (): Promise<UpdateStateInfo | null> => {
    const res = await apiFetch("/api/cmd/updates/rollback", { method: "POST" });
    const data = await res.json();
    if (data.updateState) setUpdateState(data.updateState as UpdateStateInfo);
    if (!res.ok) {
      pushToast("error", String(data.error ?? "Rollback failed."));
      return null;
    }
    pushToast("info", `v${data.updateState?.currentVersion ?? ""}`);
    return (data.updateState as UpdateStateInfo) ?? null;
  }, [pushToast]);

  const keyValid = keyConfigured && keyStatus === "valid";
  const canSendChat = keyValid;

  const stopTts = useCallback(() => {
    stopSpeaking();
    setTalkState((prev) => (prev === "speaking" ? "idle" : prev));
  }, []);

  const readAloud = useCallback(
    (text: string, lang: AppLanguage) => {
      if (!settings || settings.voice.spokenOutput === "off") return;
      setTalkState("speaking");
      void speakText({
        text,
        lang,
        engine: settings.voice.ttsEngine,
        preferredVoice: settings.voice.voicesByLang[lang],
        rate: settings.voice.speed,
        volume: settings.voice.volume,
        onStart: () => setTalkState("speaking"),
        onEnd: () => {
          setTalkState((prev) => (prev === "speaking" ? "idle" : prev));
        },
        onMissingVoice: (missingLang) => {
          pushToast("warn", translate(missingLang, "wizard.noVoiceHint"));
        },
      });
    },
    [settings, pushToast]
  );

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    stopTts();
    setActiveSessionId(`sess_${Date.now()}`);
    setMessages([]);
    setStreamingText("");
    setActiveToolTraces([]);
    setIsGenerating(false);
    setActivePage("chat");
    setGreetingIndex((prev) => {
      const next = pickNextGreetingIndex(prev, 50);
      try {
        window.localStorage.setItem("mexpol_last_greeting_idx", String(next));
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, [stopTts]);

  const loadSession = useCallback(async (sessionId: string) => {
    const res = await apiFetch(`/api/cmd/history/messages/${encodeURIComponent(sessionId)}`);
    const data = await res.json();
    setActiveSessionId(sessionId);
    setMessages(data.messages ?? []);
    setActivePage("chat");
  }, []);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      const res = await apiFetch(`/api/cmd/history/session/${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      setSessions(data.sessions ?? []);
      if (sessionId === activeSessionId) {
        newChat();
      }
    },
    [activeSessionId, newChat]
  );

  const clearAllHistory = useCallback(async () => {
    await apiFetch("/api/cmd/history/clear", { method: "POST" });
    setSessions([]);
    newChat();
  }, [newChat]);

  const cancelGeneration = useCallback(() => {
    abortRef.current?.abort();
    setIsGenerating(false);
    setTalkState("idle");
  }, []);

  const sendMessage = useCallback(
    async (textOverride?: string) => {
      if (!settings) return;
      if (!canSendChat) {
        pushToast(
          "warn",
          !keyConfigured
            ? t("chat.sendBlockedNoKey")
            : keyStatus === "checking"
              ? t("chat.sendBlockedCheckingKey")
              : t("chat.sendBlockedInvalidKey")
        );
        return;
      }
      const text = (textOverride ?? composerText).trim();
      if (!text && !attachedImage) return;

      const userMsg: ChatMessageRecord = {
        id: `msg_${Date.now()}_u`,
        sessionId: activeSessionId,
        role: "user",
        text,
        imageDataUrl: attachedImage ?? undefined,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, userMsg]);
      if (!textOverride) setComposerText("");
      const imgCopy = attachedImage;
      setAttachedImage(null);
      setActivePage("chat");
      setIsGenerating(true);
      setTalkState("thinking");
      setStreamingText("");
      setActiveToolTraces([]);

      // Persist user message immediately
      void apiFetch("/api/cmd/history/save-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionTitle: text.slice(0, 60) || "Image Query",
          machine: activeMachine,
          message: userMsg,
        }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.sessions) setSessions(d.sessions);
        })
        .catch(() => {});

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      let spokenStarted = false;

      try {
        const res = await apiFetch("/api/chat/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: activeSessionId,
            userMessage: text,
            imageDataUrl: imgCopy ?? undefined,
            history: messages.slice(-8).map((m) => ({ role: m.role, content: m.text })),
            profile: modelMode,
            machine: activeMachine,
          }),
          signal: ctrl.signal,
        });

        const reader = res.body?.getReader();
        if (!reader) throw new Error("No stream body");

        const decoder = new TextDecoder();
        let buf = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const dataStr = trimmed.slice(5).trim();
            if (dataStr === "[DONE]") continue;
            try {
              const ev = JSON.parse(dataStr) as {
                type: string;
                trace?: ToolTraceItem;
                displayFull?: string;
                spoken?: string;
                lang?: AppLanguage;
                response?: StructuredAssistantResponse;
                toolTraces?: ToolTraceItem[];
                modelId?: string;
                code?: string;
                message?: string;
              };

              if (ev.type === "tool" && ev.trace) {
                setActiveToolTraces((prev) => {
                  const idx = prev.findIndex((p) => p.name === ev.trace!.name && p.status === "running");
                  if (idx >= 0) {
                    const next = [...prev];
                    next[idx] = ev.trace!;
                    return next;
                  }
                  return [...prev, ev.trace!];
                });
              } else if (ev.type === "partial") {
                if (ev.displayFull !== undefined) {
                  setStreamingText(ev.displayFull);
                }
                if (
                  ev.spoken &&
                  !spokenStarted &&
                  settings.voice.spokenOutput !== "off"
                ) {
                  spokenStarted = true;
                  readAloud(ev.spoken, ev.lang ?? settings.general.language);
                }
              } else if (ev.type === "final" && ev.response) {
                const assistantMsg: ChatMessageRecord = {
                  id: `msg_${Date.now()}_a`,
                  sessionId: activeSessionId,
                  role: "assistant",
                  text: ev.response.display,
                  structured: ev.response,
                  toolTraces: ev.toolTraces ?? [],
                  modelUsed: ev.modelId,
                  createdAt: new Date().toISOString(),
                };
                setMessages((prev) => [...prev, assistantMsg]);
                setStreamingText("");
                setActiveToolTraces([]);
                setIsGenerating(false);

                if (!spokenStarted && settings.voice.spokenOutput !== "off") {
                  const textToRead =
                    settings.voice.spokenOutput === "full"
                      ? ev.response.display
                      : ev.response.spoken;
                  if (textToRead) {
                    readAloud(textToRead, ev.response.lang ?? settings.general.language);
                  } else {
                    setTalkState("idle");
                  }
                } else if (!spokenStarted) {
                  setTalkState("idle");
                }
              } else if (ev.type === "error") {
                if (ev.code === "AUTH_MISSING") setKeyStatus("missing");
                if (ev.code === "AUTH_INVALID") setKeyStatus("invalid");
                setIsGenerating(false);
                setStreamingText("");
                setTalkState("error");
                setTalkErrorReason(ev.message ?? "Error");
                pushToast("error", ev.message ?? "API Error");
                const errMsg: ChatMessageRecord = {
                  id: `msg_${Date.now()}_err`,
                  sessionId: activeSessionId,
                  role: "assistant",
                  text: ev.message ?? "Request failed.",
                  structured: {
                    lang: settings.general.language,
                    display: ev.message ?? "Request failed.",
                    spoken: "",
                    result: null,
                    warnings: [{ level: "warn", text: ev.message ?? "Request failed." }],
                    needs_input: [],
                  },
                  createdAt: new Date().toISOString(),
                };
                setMessages((prev) => [...prev, errMsg]);
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          pushToast("error", t("topbar.apiOffline"));
        }
        setTalkState("idle");
      } finally {
        setIsGenerating(false);
        abortRef.current = null;
        void apiFetch("/api/cmd/history/sessions")
          .then((r) => r.json())
          .then((d) => d.sessions && setSessions(d.sessions))
          .catch(() => {});
      }
    },
    [
      settings,
      canSendChat,
      keyConfigured,
      keyStatus,
      composerText,
      attachedImage,
      activeSessionId,
      activeMachine,
      messages,
      modelMode,
      readAloud,
      pushToast,
      t,
    ]
  );

  const runDeterministicFormula = useCallback(
    async (
      formulaName: string,
      inputs: Record<string, number | { value: number; unit?: string }>
    ) => {
      if (!settings) return;
      const res = await apiFetch("/api/cmd/calc/run-formula", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: formulaName, inputs }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error ?? "Calculation error");
        return;
      }

      const lang = settings.general.language;
      const formulaObj = formulas.find((f) => f.name === formulaName);
      const label = formulaObj?.description[lang] ?? formulaName;
      const displayStr = `**${data.value} ${data.unit}** (${formulaName}) — \`${data.expression}\``;
      const spokenStr = `${data.value} ${data.unit}.`;

      const userPrompt = `${label} (${Object.entries(inputs)
        .map(([k, v]) => `${k}: ${typeof v === "number" ? v : v.value}`)
        .join(", ")})`;

      const userMsg: ChatMessageRecord = {
        id: `msg_${Date.now()}_u`,
        sessionId: activeSessionId,
        role: "user",
        text: userPrompt,
        createdAt: new Date().toISOString(),
      };
      const assistantMsg: ChatMessageRecord = {
        id: `msg_${Date.now() + 1}_a`,
        sessionId: activeSessionId,
        role: "assistant",
        text: displayStr,
        toolTraces: [{ name: "run_formula", args: { name: formulaName, inputs }, status: "done", summary: "OK" }],
        structured: {
          lang,
          display: displayStr,
          spoken: spokenStr,
          result: {
            value: data.value,
            unit: data.unit,
            formula: data.expression,
            formulaName: data.formulaName,
            machine: data.machine,
            inputs: data.inputs,
            sources: data.sources,
          },
          warnings: data.warnings ?? [],
          needs_input: [],
        },
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setActivePage("chat");
      setGuidedFormulaName(null);

      // Persist both messages
      for (const m of [userMsg, assistantMsg]) {
        void apiFetch("/api/cmd/history/save-message", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionTitle: formulaName,
            machine: data.machine || activeMachine,
            message: m,
          }),
        })
          .then((r) => r.json())
          .then((d) => d.sessions && setSessions(d.sessions))
          .catch(() => {});
      }

      if (settings.voice.spokenOutput !== "off") {
        readAloud(spokenStr, lang);
      }
    },
    [settings, formulas, activeSessionId, activeMachine, pushToast, readAloud]
  );

  const runLocalUnitConversion = useCallback(
    (value: number, from: string, to: string) => {
      if (!settings) return;
      const factors: Record<string, number> = {
        "mm->in": 0.0393700787,
        "in->mm": 25.4,
        "bar->psi": 14.5037738,
        "psi->bar": 0.0689475729,
        "m/min->ft/min": 3.2808399,
        "ft/min->m/min": 0.3048,
        "kg/h->lb/h": 2.20462262,
        "lb/h->kg/h": 0.45359237,
      };
      let converted = value;
      let expr = `${value} ${from}`;
      if (from === "C" && to === "F") {
        converted = (value * 9) / 5 + 32;
        expr = `(${value} * 9/5) + 32`;
      } else if (from === "F" && to === "C") {
        converted = ((value - 32) * 5) / 9;
        expr = `(${value} - 32) * 5/9`;
      } else if (from !== to) {
        const factor = factors[`${from}->${to}`];
        if (!factor) {
          pushToast("error", `Cannot convert ${from} → ${to}`);
          return;
        }
        converted = value * factor;
        expr = `${value} * ${factor}`;
      }
      const rounded = Number(converted.toFixed(settings.calculation.decimals));
      const lang = settings.general.language;

      const userMsg: ChatMessageRecord = {
        id: `msg_${Date.now()}_u`,
        sessionId: activeSessionId,
        role: "user",
        text: `${value} ${from} → ${to}`,
        createdAt: new Date().toISOString(),
      };
      const assistantMsg: ChatMessageRecord = {
        id: `msg_${Date.now() + 1}_a`,
        sessionId: activeSessionId,
        role: "assistant",
        text: `**${rounded} ${to}** (${expr})`,
        toolTraces: [{ name: "convert_units", args: { value, from, to }, status: "done", summary: "OK" }],
        structured: {
          lang,
          display: `**${rounded} ${to}** (\`${expr}\`)`,
          spoken: `${rounded} ${to}`,
          result: {
            value: rounded,
            unit: to,
            formula: expr,
            machine: "SHARED",
            inputs: [{ id: "input", value, unit: from }],
            sources: ["shared/conversions.json"],
          },
          warnings: [],
          needs_input: [],
        },
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setUnitConverterOpen(false);
      setActivePage("chat");
      if (settings.voice.spokenOutput !== "off") {
        readAloud(`${rounded} ${to}`, lang);
      }
    },
    [settings, activeSessionId, pushToast, readAloud]
  );

  const addFavorite = useCallback(
    async (title: string, result: NonNullable<StructuredAssistantResponse["result"]>) => {
      const fav: FavoriteCalculationRecord = {
        id: `fav_${Date.now()}`,
        title,
        machine: result.machine || activeMachine,
        result,
        createdAt: new Date().toISOString(),
      };
      const res = await apiFetch("/api/cmd/favorites/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fav),
      });
      const data = await res.json();
      setFavorites(data.favorites ?? []);
      pushToast("ok", t("chat.savedFavorite"));
    },
    [activeMachine, pushToast, t]
  );

  const removeFavorite = useCallback(async (id: string) => {
    const res = await apiFetch(`/api/cmd/favorites/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const data = await res.json();
    setFavorites(data.favorites ?? []);
  }, []);

  const reportWrongAnswer = useCallback(
    async (msgId: string, question: string, answer: string, reason: string) => {
      await apiFetch("/api/cmd/report-wrong-answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: `rep_${Date.now()}`,
          sessionId: activeSessionId,
          messageId: msgId,
          question,
          answer,
          reason,
          createdAt: new Date().toISOString(),
        }),
      });
      pushToast("info", t("chat.reportSubmitted"));
    },
    [activeSessionId, pushToast, t]
  );

  const startListening = useCallback(() => {
    if (!settings) return;
    const provider = selectSttProvider(
      settings.voice.sttEngine,
      Boolean(offlineVoice?.whisperInstalled),
      isOffline || settings.network.offlineMode
    );
    sttRef.current = provider;

    if (!provider.isAvailable()) {
      playEarcon("error", settings.voice.earconsEnabled);
      setTalkState("error");
      setTalkErrorReason(t("talk.errorSttUnavailable"));
      pushToast("warn", t("talk.errorSttUnavailable"));
      window.setTimeout(() => setTalkState("idle"), 2600);
      return;
    }

    playEarcon("start", settings.voice.earconsEnabled);
    setTalkState("listening");
    setTalkErrorReason("");
    setInterimTranscript("");

    let latestTranscript = "";
    void provider.start(
      {
        lang: settings.voice.voiceLanguage,
        deviceId: settings.voice.micDeviceId,
        autoSendSilenceSec: settings.voice.autoSendSilenceSec,
      },
      {
        onInterim: (txt) => {
          latestTranscript = txt;
          setInterimTranscript(txt);
        },
        onFinal: (txt) => {
          latestTranscript = txt;
          setInterimTranscript("");
          setMicLevel(0);
          playEarcon("stop", settings.voice.earconsEnabled);
          void sendMessage(txt);
        },
        onLevel: (lvl) => setMicLevel(lvl),
        onError: (code, message) => {
          playEarcon("error", settings.voice.earconsEnabled);
          setMicLevel(0);
          setTalkState("error");
          const label =
            code === "no_mic"
              ? t("talk.errorNoMic")
              : code === "denied"
                ? t("talk.errorDenied")
                : message;
          setTalkErrorReason(label);
          window.setTimeout(() => setTalkState("idle"), 3000);
        },
        onEnd: () => {
          setMicLevel(0);
          if (!latestTranscript) {
            setTalkState((prev) => (prev === "listening" ? "idle" : prev));
          }
        },
      }
    );
  }, [settings, offlineVoice, isOffline, t, pushToast, sendMessage]);

  const stopListeningAndSend = useCallback(() => {
    if (!settings) return;
    playEarcon("stop", settings.voice.earconsEnabled);
    sttRef.current?.stop();
    setMicLevel(0);
    const pending = interimTranscript.trim();
    setInterimTranscript("");
    if (pending) {
      void sendMessage(pending);
    } else {
      setTalkState("idle");
    }
  }, [settings, interimTranscript, sendMessage]);

  const handleTalkButtonPress = useCallback(() => {
    if (!settings) return;
    // Debounce accidental double taps (250ms)
    const now = Date.now();
    if (now - lastTapRef.current < 250) return;
    lastTapRef.current = now;

    if (talkState === "speaking") {
      if (settings.voice.bargeIn) {
        stopTts();
        if (settings.voice.interactionMode === "handsfree") {
          startListening();
        }
      }
      return;
    }

    if (talkState === "thinking") {
      cancelGeneration();
      return;
    }

    if (talkState === "listening") {
      stopListeningAndSend();
      return;
    }

    startListening();
  }, [
    settings,
    talkState,
    stopTts,
    startListening,
    cancelGeneration,
    stopListeningAndSend,
  ]);

  const handleTalkButtonRelease = useCallback(() => {
    if (!settings) return;
    if (settings.voice.interactionMode === "hold" && talkState === "listening") {
      stopListeningAndSend();
    }
  }, [settings, talkState, stopListeningAndSend]);

  // Global keyboard & USB footswitch shortcuts
  useEffect(() => {
    if (!settings || showWizard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";

      if (e.key === "Escape" && isGenerating) {
        e.preventDefault();
        cancelGeneration();
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        newChat();
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        setActivePage("data");
        return;
      }
      if (e.ctrlKey && e.key === ",") {
        e.preventDefault();
        setActivePage("settings");
        return;
      }
      if (!isTyping && e.code === settings.shortcuts.talkToggle) {
        e.preventDefault();
        handleTalkButtonPress();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    settings,
    showWizard,
    isGenerating,
    cancelGeneration,
    newChat,
    handleTalkButtonPress,
  ]);

  const sttCaps = checkSttCapabilities(Boolean(offlineVoice?.whisperInstalled));

  if (!loaded || !settings) {
    return (
      <LoadingScreen
        stage={loadingStage}
        progress={loadingProgress}
        componentLabel={t(`loading.step.${loadingStage}`)}
        error={bootstrapError}
        diagnostics={startupDiagnostics}
        firewallMessage={firewallMessage}
        firewallFixing={firewallFixing}
        logs={startupLogs}
        t={t}
        onRecheck={() => {
          void runStartupDiagnostics();
        }}
        onFixFirewall={() => {
          void fixWindowsFirewall();
        }}
        onRetry={() => {
          retryBootstrap();
        }}
      />
    );
  }

  return (
    <AppContext.Provider
      value={{
        loaded,
        settings,
        showWizard,
        setShowWizard,
        activePage,
        setActivePage,
        railExpanded,
        setRailExpanded,
        activeMachine,
        setActiveMachine,
        modelMode,
        setModelMode,
        machines,
        machineSpecs,
        formulas,
        indexStatus,
        modelAvailability,
        modelProfiles,
        basePrompt,
        keyConfigured,
        keyStatus,
        keyValid,
        canSendChat,
        offlineVoice,
        logDir,
        sampleDataPath,
        updateState,
        sttCaps,
        isOffline,
        sessions,
        favorites,
        activeSessionId,
        messages,
        streamingText,
        activeToolTraces,
        isGenerating,
        talkState,
        talkErrorReason,
        micLevel,
        interimTranscript,
        composerText,
        setComposerText,
        attachedImage,
        setAttachedImage,
        guidedFormulaName,
        setGuidedFormulaName,
        unitConverterOpen,
        setUnitConverterOpen,
        toasts,
        pushToast,
        dismissToast,
        t,
        updateSettings,
        resetSettingsSection,
        resetSettings,
        factoryReset,
        reindexData,
        testNimConnection,
        checkForUpdates,
        downloadAndInstallUpdate,
        installOfflineUpdateBundle,
        rollbackUpdate,
        newChat,
        greetingIndex,
        loadSession,
        deleteSession,
        clearAllHistory,
        sendMessage,
        cancelGeneration,
        runDeterministicFormula,
        runLocalUnitConversion,
        addFavorite,
        removeFavorite,
        reportWrongAnswer,
        handleTalkButtonPress,
        handleTalkButtonRelease,
        readAloud,
        stopTts,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
