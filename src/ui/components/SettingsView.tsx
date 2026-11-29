import React, { useEffect, useState } from "react";
import {
  Search,
  RotateCcw,
  Download,
  Upload,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  PackageOpen,
  Factory,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { apiFetch, isTauriRuntime } from "../../core/api";
import type {
  FirewallFixResult,
  StartupDiagnostics,
} from "../../core/diagnostics-types";
import type {
  AccentColor,
  AnswerLength,
  AppLanguage,
  AppSettings,
  DensityMode,
  FontScale,
  LogLevel,
  MotionMode,
  SpokenOutputMode,
  SttEngineMode,
  TalkInteractionMode,
  ThemeMode,
  TtsEngineMode,
  VoiceLanguage,
} from "../../core/types";
import type { ModelProfileId } from "../../core/models";
import { languageToVoiceLocale } from "../../core/settings-store";
import type { VoiceSelectOption } from "../../core/voices";
import { useApp } from "../state/store";
import { MicLevelMonitor } from "../voice/stt";
import { listVoiceOptionsForLanguage, speakText } from "../voice/tts";

type CategoryId =
  | "general"
  | "ai"
  | "voice"
  | "data"
  | "calculation"
  | "appearance"
  | "privacy"
  | "shortcuts"
  | "network"
  | "advanced";

export const SettingsView: React.FC = () => {
  const {
    t,
    settings,
    updateSettings,
    resetSettingsSection,
    resetSettings,
    factoryReset,
    setShowWizard,
    machines,
    formulas,
    indexStatus,
    reindexData,
    sampleDataPath,
    modelAvailability,
    modelProfiles,
    basePrompt,
    offlineVoice,
    logDir,
    updateState,
    checkForUpdates,
    downloadAndInstallUpdate,
    installOfflineUpdateBundle,
    rollbackUpdate,
    testNimConnection,
    pushToast,
  } = useApp();

  const [category, setCategory] = useState<CategoryId>("general");
  const [search, setSearch] = useState("");
  const [resetConfirm, setResetConfirm] = useState<"settings" | "factory" | null>(null);
  const [resetting, setResetting] = useState(false);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [connResult, setConnResult] = useState<string | null>(null);
  const [connectionDiagnostics, setConnectionDiagnostics] = useState<StartupDiagnostics | null>(null);
  const [connectionChecking, setConnectionChecking] = useState(false);
  const [connectionFixing, setConnectionFixing] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState<string | null>(null);
  const [dbTestResult, setDbTestResult] = useState<string | null>(null);
  const [voicesByLangOptions, setVoicesByLangOptions] = useState<
    Record<AppLanguage, VoiceSelectOption[]>
  >({
    en: [],
    de: [],
    pl: [],
  });
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micMonitor] = useState(() => new MicLevelMonitor());

  useEffect(() => {
    const refreshVoices = () => {
      const uiLang = settings.general.language;
      setVoicesByLangOptions({
        en: listVoiceOptionsForLanguage("en", uiLang),
        de: listVoiceOptionsForLanguage("de", uiLang),
        pl: listVoiceOptionsForLanguage("pl", uiLang),
      });
    };
    refreshVoices();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
    }
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.removeEventListener("voiceschanged", refreshVoices);
      }
      micMonitor.stop();
    };
  }, [settings.general.language, micMonitor]);

  const refreshConnectionDiagnostics = async (): Promise<void> => {
    setConnectionChecking(true);
    setConnectionMessage(null);
    try {
      const data = isTauriRuntime()
        ? await invoke<StartupDiagnostics>("diagnose_startup")
        : ((await (await apiFetch("/api/cmd/diagnostics")).json()) as StartupDiagnostics);
      setConnectionDiagnostics(data);
    } catch (err) {
      setConnectionMessage(String(err));
    } finally {
      setConnectionChecking(false);
    }
  };

  const fixConnectionFirewall = async (): Promise<void> => {
    setConnectionFixing(true);
    setConnectionMessage(null);
    try {
      const result = isTauriRuntime()
        ? await invoke<FirewallFixResult>("fix_firewall")
        : ((await (
            await apiFetch("/api/cmd/network/fix-firewall", { method: "POST" })
          ).json()) as FirewallFixResult);
      await refreshConnectionDiagnostics();
      setConnectionMessage(result.message);
    } catch (err) {
      setConnectionMessage(String(err));
    } finally {
      setConnectionFixing(false);
    }
  };

  const toggleMicTest = async () => {
    if (micTesting) {
      micMonitor.stop();
      setMicTesting(false);
      setMicLevel(0);
    } else {
      try {
        await micMonitor.start(settings.voice.micDeviceId, setMicLevel);
        setMicTesting(true);
      } catch {
        setMicTesting(false);
        pushToast("warn", t("talk.errorNoMic"));
      }
    }
  };

  const flashSaved = (key: string) => {
    setSavedKey(key);
    window.setTimeout(() => setSavedKey((cur) => (cur === key ? null : cur)), 650);
  };

  const patchAndSave = async (key: string, patch: Partial<AppSettings>) => {
    await updateSettings(patch);
    flashSaved(key);
  };

  const categories: Array<{ id: CategoryId; label: string }> = [
    { id: "general", label: t("settings.categories.general") },
    { id: "ai", label: t("settings.categories.ai") },
    { id: "voice", label: t("settings.categories.voice") },
    { id: "data", label: t("settings.categories.data") },
    { id: "calculation", label: t("settings.categories.calculation") },
    { id: "appearance", label: t("settings.categories.appearance") },
    { id: "privacy", label: t("settings.categories.privacy") },
    { id: "shortcuts", label: t("settings.categories.shortcuts") },
    { id: "network", label: t("settings.categories.network") },
    { id: "advanced", label: t("settings.categories.advanced") },
  ];

  const categoryKeywords: Record<CategoryId, string> = {
    general:
      "language startup kiosk update manifest release download install rollback bundle version wizard log deutsch polski english",
    ai: "model fast quality vision nim nemotron temperature tokens streaming prompt notes escalation",
    voice:
      "stt tts whisper piper microphone mic test voice speed volume handsfree barge-in earcons polish jacek zosia gosia paulina katja conrad jenny guy",
    data: "folder path sample reindex watch include exclude file size pdf ocr sql sqlite database machines",
    calculation:
      "machine mexpol tba tub units metric imperial decimals separator comma dot date format safety formula",
    appearance:
      "theme dark light blue orange contrast font motion glove talk button numpad touch density",
    privacy: "history retention anonymize image upload nvidia api notice",
    shortcuts: "hotkey space escape ctrl keyboard footswitch",
    network: "proxy offline nim connection test",
    advanced: "log debug reset factory",
  };

  const visibleCategories = search.trim()
    ? categories.filter(
        (c) =>
          c.label.toLowerCase().includes(search.toLowerCase()) ||
          categoryKeywords[c.id].includes(search.toLowerCase())
      )
    : categories;

  const handleExportSettings = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mexpol-ai-settings.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSettings = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<AppSettings>;
        await updateSettings(parsed);
        pushToast("ok", t("settings.savedToast"));
      } catch {
        pushToast("error", "Invalid settings JSON file.");
      }
    };
    reader.readAsText(file);
  };

  const confirmReset = async () => {
    const kind = resetConfirm;
    if (!kind || resetting) return;
    setResetting(true);
    try {
      if (kind === "settings") {
        await resetSettings();
        pushToast("ok", t("settings.advanced.resetSettingsDone"));
      } else {
        await factoryReset();
        pushToast("ok", t("settings.advanced.factoryResetDone"));
      }
      setResetConfirm(null);
    } catch {
      pushToast("error", t("settings.advanced.resetFailed"));
    } finally {
      setResetting(false);
    }
  };

  const sectionMap: Record<CategoryId, keyof AppSettings> = {
    general: "general",
    ai: "ai",
    voice: "voice",
    data: "data",
    calculation: "calculation",
    appearance: "appearance",
    privacy: "privacy",
    shortcuts: "shortcuts",
    network: "network",
    advanced: "advanced",
  };

  const FieldWrapper: React.FC<{ idKey: string; label: string; children: React.ReactNode }> = ({
    idKey,
    label,
    children,
  }) => (
    <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5 border-b border-[var(--border-hairline)]">
      <span className="text-sm font-semibold text-[var(--text-primary)]">{label}</span>
      <div className="sm:w-72 shrink-0">{children}</div>
      {savedKey === idKey && (
        <div
          aria-hidden="true"
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent)] anim-saved-flash"
        />
      )}
    </div>
  );

  return (
    <div className="h-full flex flex-col overflow-hidden p-5 pb-20 gap-4 max-w-6xl mx-auto">
      {/* Header + Search + Export/Import */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
          {t("settings.title")}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportSettings}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>{t("settings.exportJson")}</span>
          </button>
          <label className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
            <Upload className="h-4 w-4" />
            <span>{t("settings.importJson")}</span>
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => handleImportSettings(e.target.files?.[0])}
            />
          </label>
        </div>
      </div>

      <div className="relative">
        <Search
          className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-[var(--text-muted)]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("settings.searchPlaceholder")}
          aria-label={t("settings.searchPlaceholder")}
          className="w-full min-h-[48px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-11 pr-4 text-sm text-[var(--text-primary)]"
        />
      </div>

      {/* Category Sidebar + Active Group */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 gap-4">
        <nav
          aria-label="Settings Categories"
          className="md:col-span-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 overflow-y-auto space-y-1"
        >
          {visibleCategories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`w-full min-h-[46px] rounded-xl px-3.5 text-left text-sm font-semibold transition-colors duration-[160ms] cursor-pointer ${
                category === c.id
                  ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              }`}
            >
              {c.label}
            </button>
          ))}
        </nav>

        <section
          key={category}
          className="md:col-span-9 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 overflow-y-auto anim-msg-enter"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-2 border-b border-[var(--border-hairline)]">
            <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
              {t(`settings.categories.${category}`)}
            </h2>
            <button
              type="button"
              onClick={() => void resetSettingsSection(sectionMap[category])}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t("settings.resetSection")}</span>
            </button>
          </div>

          {category === "general" && (
            <div>
              <FieldWrapper idKey="lang" label={t("settings.general.language")}>
                <select
                  aria-label={t("settings.general.language")}
                  value={settings.general.language}
                  onChange={(e) => {
                    const lang = e.target.value as AppLanguage;
                    void patchAndSave("lang", {
                      general: { ...settings.general, language: lang },
                      voice: { ...settings.voice, voiceLanguage: languageToVoiceLocale(lang) },
                    });
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="de">Deutsch</option>
                  <option value="pl">Polski</option>
                  <option value="en">English</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="startup" label={t("settings.general.launchOnStartup")}>
                <input
                  type="checkbox"
                  checked={settings.general.launchOnStartup}
                  onChange={(e) =>
                    void patchAndSave("startup", {
                      general: { ...settings.general, launchOnStartup: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="kiosk" label={t("settings.general.kioskFullscreen")}>
                <input
                  type="checkbox"
                  checked={settings.general.kioskFullscreen}
                  onChange={(e) =>
                    void patchAndSave("kiosk", {
                      general: { ...settings.general, kioskFullscreen: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="updates" label={t("settings.general.autoUpdateCheck")}>
                <input
                  type="checkbox"
                  checked={settings.general.autoUpdateCheck}
                  onChange={(e) =>
                    void patchAndSave("updates", {
                      general: { ...settings.general, autoUpdateCheck: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="manifestUrl" label={t("settings.general.updateManifestUrl")}>
                <input
                  type="url"
                  data-testid="update-manifest-url-input"
                  value={settings.general.updateManifestUrl}
                  placeholder={t("settings.updates.manifestPlaceholder")}
                  onChange={(e) =>
                    void patchAndSave("manifestUrl", {
                      general: { ...settings.general, updateManifestUrl: e.target.value },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono-tabular text-xs text-[var(--text-primary)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="wizard" label={t("settings.general.runWizard")}>
                <button
                  type="button"
                  onClick={() => setShowWizard(true)}
                  className="min-h-[44px] rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-fg)] cursor-pointer"
                >
                  {t("settings.general.runWizard")}
                </button>
              </FieldWrapper>

              <FieldWrapper idKey="logdir" label={t("settings.general.logFolder")}>
                <span className="font-mono-tabular text-xs text-[var(--text-muted)] break-all">
                  {logDir}
                </span>
              </FieldWrapper>

              <FieldWrapper idKey="ver" label={t("settings.general.version")}>
                <span
                  data-testid="app-installed-version"
                  className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]"
                >
                  v{updateState?.currentVersion ?? "1.0.5"}
                </span>
              </FieldWrapper>

              {/* Local connection / Windows Firewall diagnostics */}
              <div
                data-testid="connection-diagnostics-panel"
                className="mt-5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                      {t("settings.connection.title")}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {t("settings.connection.subtitle")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="check-connection-button"
                      disabled={connectionChecking || connectionFixing}
                      onClick={() => void refreshConnectionDiagnostics()}
                      className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${connectionChecking ? "anim-thinking-spin" : ""}`}
                        aria-hidden="true"
                      />
                      <span>{t("settings.connection.checkNow")}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="fix-firewall-button"
                      disabled={connectionChecking || connectionFixing}
                      onClick={() => void fixConnectionFirewall()}
                      className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>
                        {connectionFixing
                          ? t("settings.connection.fixing")
                          : t("settings.connection.fixFirewall")}
                      </span>
                    </button>
                  </div>
                </div>

                {connectionDiagnostics && (
                  <div className="space-y-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--text-secondary)]">
                        {t("settings.connection.loopback")}
                      </span>
                      <span
                        className={
                          connectionDiagnostics.loopbackReachable
                            ? "text-[var(--status-ok)]"
                            : "text-[var(--status-critical)]"
                        }
                      >
                        {connectionDiagnostics.loopbackReachable
                          ? t("settings.connection.ok")
                          : t("settings.connection.blocked")}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--text-secondary)]">
                        {t("settings.connection.firewall")}
                      </span>
                      <span
                        className={
                          !connectionDiagnostics.firewallRule.supported
                            ? "text-[var(--text-muted)]"
                            : connectionDiagnostics.firewallRule.present &&
                                connectionDiagnostics.firewallRule.enabled !== false
                              ? "text-[var(--status-ok)]"
                              : "text-[var(--status-critical)]"
                        }
                      >
                        {!connectionDiagnostics.firewallRule.supported
                          ? t("settings.connection.unavailable")
                          : connectionDiagnostics.firewallRule.present &&
                              connectionDiagnostics.firewallRule.enabled !== false
                            ? t("settings.connection.allowed")
                            : t("settings.connection.missing")}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--text-secondary)]">
                        {t("settings.connection.manifest")}
                      </span>
                      <span className="font-mono-tabular text-[var(--text-muted)] break-all text-right">
                        {connectionDiagnostics.manifestUrl ||
                          settings.general.updateManifestUrl ||
                          "—"}
                      </span>
                    </div>
                  </div>
                )}

                {connectionMessage && (
                  <p className="text-xs text-[var(--text-secondary)]">{connectionMessage}</p>
                )}
              </div>

              {/* Software Update Center */}
              <div
                data-testid="software-update-panel"
                className="mt-5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                        {t("settings.updates.title")}
                      </h3>
                      <span className="inline-flex items-center gap-1 text-xs font-mono-tabular text-[var(--status-ok)]">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("settings.updates.shaVerified")}</span>
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {t("settings.updates.subtitle")}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="check-updates-button"
                      disabled={
                        updateState?.phase === "checking" ||
                        updateState?.phase === "downloading" ||
                        updateState?.phase === "installing"
                      }
                      onClick={() => void checkForUpdates(settings.general.updateManifestUrl)}
                      className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          updateState?.phase === "checking" ? "anim-thinking-spin" : ""
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {updateState?.phase === "checking"
                          ? t("settings.updates.checking")
                          : t("settings.updates.checkNow")}
                      </span>
                    </button>

                    <label className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer">
                      <PackageOpen className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                      <span>{t("settings.updates.installOfflineBundle")}</span>
                      <input
                        type="file"
                        accept=".zip,application/zip"
                        data-testid="upload-update-bundle-input"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void installOfflineUpdateBundle(file);
                        }}
                      />
                    </label>
                  </div>
                </div>

                {/* Live status / available update / progress */}
                {updateState && (
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                        {updateState.phase === "error" ? (
                          <AlertTriangle
                            className="h-4 w-4 text-[var(--status-critical)] shrink-0"
                            aria-hidden="true"
                          />
                        ) : updateState.availableUpdate ? (
                          <Download className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                        ) : (
                          <CheckCircle2
                            className="h-4 w-4 text-[var(--status-ok)] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {updateState.phase === "downloading"
                            ? t("settings.updates.downloading", { pct: updateState.progressPct })
                            : updateState.phase === "installing"
                              ? t("settings.updates.installing")
                              : updateState.phase === "installed" || updateState.restartRecommended
                                ? t("settings.updates.installed", {
                                    version: updateState.currentVersion,
                                  })
                                : updateState.availableUpdate
                                  ? t("settings.updates.available", {
                                      version: updateState.availableUpdate.version,
                                    })
                                  : t("settings.updates.upToDate", {
                                      version: updateState.currentVersion,
                                    })}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {updateState.availableUpdate &&
                          updateState.phase !== "downloading" &&
                          updateState.phase !== "installing" && (
                            <button
                              type="button"
                              data-testid="download-install-update-button"
                              onClick={() => void downloadAndInstallUpdate()}
                              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-bold text-[var(--accent-fg)] cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t("settings.updates.downloadInstall")}</span>
                            </button>
                          )}

                        {updateState.restartRecommended && (
                          <button
                            type="button"
                            data-testid="reload-updated-app-button"
                            onClick={() => window.location.reload()}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-bold text-[var(--accent-fg)] cursor-pointer"
                          >
                            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t("settings.updates.reloadNow")}</span>
                          </button>
                        )}

                        {updateState.previousVersion && (
                          <button
                            type="button"
                            data-testid="rollback-update-button"
                            onClick={() => void rollbackUpdate()}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {t("settings.updates.rollback", {
                                version: updateState.previousVersion,
                              })}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {(updateState.phase === "downloading" || updateState.phase === "installing") && (
                      <div className="h-2 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--accent)] transition-all duration-[200ms]"
                          style={{
                            width: `${
                              updateState.phase === "installing" ? 100 : updateState.progressPct
                            }%`,
                          }}
                        />
                      </div>
                    )}

                    {updateState.availableUpdate?.notes && (
                      <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap border-t border-[var(--border-hairline)] pt-2">
                        {updateState.availableUpdate.notes}
                      </p>
                    )}

                    {updateState.lastError && (
                      <p
                        role="alert"
                        data-testid="update-error-message"
                        className="text-xs font-medium text-[var(--status-critical)]"
                      >
                        {updateState.lastError}
                      </p>
                    )}

                    {updateState.lastCheckedAt && (
                      <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                        {t("settings.updates.lastChecked")}:{" "}
                        {new Date(updateState.lastCheckedAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                )}

                {/* Update history */}
                {updateState && updateState.history.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-semibold text-[var(--text-muted)]">
                      {t("settings.updates.historyTitle")}
                    </h4>
                    <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs">
                      {updateState.history.slice(0, 5).map((h, i) => (
                        <div
                          key={`${h.version}_${h.installedAt}_${i}`}
                          className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                            v{h.previousVersion} → v{h.version}{" "}
                            <span className="text-[var(--text-muted)] font-normal">({h.source})</span>
                          </span>
                          <span className="font-mono-tabular text-[var(--text-muted)]">
                            {new Date(h.installedAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {category === "ai" && (
            <div className="space-y-4">
              <FieldWrapper idKey="aimode" label={t("settings.ai.defaultMode")}>
                <select
                  value={settings.ai.defaultMode}
                  onChange={(e) =>
                    void patchAndSave("aimode", {
                      ai: { ...settings.ai, defaultMode: e.target.value as ModelProfileId },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="fast">{t("models.fast")}</option>
                  <option value="quality">{t("models.quality")}</option>
                  <option value="vision">{t("models.vision")}</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="autoesc" label={t("settings.ai.autoEscalation")}>
                <input
                  type="checkbox"
                  checked={settings.ai.autoEscalation}
                  onChange={(e) =>
                    void patchAndSave("autoesc", {
                      ai: { ...settings.ai, autoEscalation: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              {/* Model Profiles read-only catalog & warnings */}
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3.5 space-y-2">
                <div className="text-xs font-bold text-[var(--text-muted)]">
                  {t("settings.ai.modelCatalog")}
                </div>
                {modelProfiles &&
                  (["fast", "quality", "vision"] as ModelProfileId[]).map((pid) => {
                    const avail = modelAvailability?.profiles[pid];
                    return (
                      <div key={pid} className="text-xs flex flex-col gap-0.5 py-1 border-b last:border-b-0 border-[var(--border-hairline)]">
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold uppercase">{pid}</span>
                          <span className="font-mono-tabular text-[var(--text-primary)]">
                            {avail?.activeId ?? modelProfiles[pid].modelId}
                          </span>
                        </div>
                        {avail?.warning && (
                          <div className="flex items-center gap-1.5 text-[var(--status-warn)]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{avail.warning}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>

              <FieldWrapper idKey="timeout" label={t("settings.ai.timeoutSec")}>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={settings.ai.timeoutSec}
                  onChange={(e) =>
                    void patchAndSave("timeout", {
                      ai: { ...settings.ai, timeoutSec: Number(e.target.value) || 30 },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-sm"
                />
              </FieldWrapper>

              <FieldWrapper idKey="maxtok" label={t("settings.ai.maxTokens")}>
                <input
                  type="number"
                  min={256}
                  max={8192}
                  value={settings.ai.maxTokens}
                  onChange={(e) =>
                    void patchAndSave("maxtok", {
                      ai: { ...settings.ai, maxTokens: Number(e.target.value) || 1200 },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-sm"
                />
              </FieldWrapper>

              <FieldWrapper idKey="stream" label={t("settings.ai.streaming")}>
                <input
                  type="checkbox"
                  checked={settings.ai.streaming}
                  onChange={(e) =>
                    void patchAndSave("stream", {
                      ai: { ...settings.ai, streaming: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="anslen" label={t("settings.ai.answerLength")}>
                <select
                  value={settings.ai.answerLength}
                  onChange={(e) =>
                    void patchAndSave("anslen", {
                      ai: { ...settings.ai, answerLength: e.target.value as AnswerLength },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="short">Short</option>
                  <option value="normal">Normal</option>
                  <option value="detailed">Detailed</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="showform" label={t("settings.ai.showFormula")}>
                <input
                  type="checkbox"
                  checked={settings.ai.showFormulaAndSource}
                  onChange={(e) =>
                    void patchAndSave("showform", {
                      ai: { ...settings.ai, showFormulaAndSource: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <div className="space-y-2 pt-2">
                <label className="block text-xs font-bold text-[var(--text-muted)]">
                  {t("settings.ai.shopFloorNotes")}
                </label>
                <textarea
                  rows={3}
                  value={settings.ai.shopFloorNotes}
                  onChange={(e) =>
                    void patchAndSave("notes", {
                      ai: { ...settings.ai, shopFloorNotes: e.target.value },
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] p-3 text-sm"
                />
              </div>

              <div className="space-y-1 pt-2">
                <span className="block text-xs font-bold text-[var(--text-muted)]">
                  {t("settings.ai.basePrompt")}
                </span>
                <pre className="max-h-40 overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3 font-mono-tabular text-xs text-[var(--text-muted)] whitespace-pre-wrap">
                  {basePrompt}
                </pre>
              </div>
            </div>
          )}

          {category === "voice" && (
            <div>
              <FieldWrapper idKey="stt" label={t("settings.voice.sttEngine")}>
                <select
                  value={settings.voice.sttEngine}
                  onChange={(e) =>
                    void patchAndSave("stt", {
                      voice: { ...settings.voice, sttEngine: e.target.value as SttEngineMode },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="auto">Auto (Browser / Whisper fallback)</option>
                  <option value="browser">Browser Web Speech API</option>
                  <option value="offline">Offline Whisper sidecar</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="tts" label={t("settings.voice.ttsEngine")}>
                <select
                  value={settings.voice.ttsEngine}
                  onChange={(e) =>
                    void patchAndSave("tts", {
                      voice: { ...settings.voice, ttsEngine: e.target.value as TtsEngineMode },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="system">System voices (Web Speech)</option>
                  <option value="piper">Offline Piper neural TTS</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="vlang" label={t("settings.voice.voiceLanguage")}>
                <select
                  value={settings.voice.voiceLanguage}
                  onChange={(e) =>
                    void patchAndSave("vlang", {
                      voice: { ...settings.voice, voiceLanguage: e.target.value as VoiceLanguage },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="de-DE">Deutsch (de-DE)</option>
                  <option value="pl-PL">Polski (pl-PL)</option>
                  <option value="en-US">English (en-US)</option>
                </select>
              </FieldWrapper>

              <div className="py-3.5 border-b border-[var(--border-hairline)] space-y-3">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("settings.voice.voicesByLanguageGroup")}
                </div>
                {(
                  [
                    { lang: "en" as AppLanguage, title: "English (en-US / en-GB)" },
                    { lang: "de" as AppLanguage, title: "Deutsch (de-DE)" },
                    { lang: "pl" as AppLanguage, title: "Polski (pl-PL)" },
                  ] as const
                ).map((group) => {
                  const opts = voicesByLangOptions[group.lang] ?? [];
                  const samplePhrase =
                    group.lang === "pl"
                      ? "Czas cyklu TBA wynosi 1,5 sekundy."
                      : group.lang === "de"
                        ? "Die Taktzeit der TBA beträgt 1,5 Sekunden."
                        : "TBA cycle time is 1.5 seconds.";
                  return (
                    <div
                      key={group.lang}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        {group.title}
                      </span>
                      <div className="sm:w-72 flex gap-2 shrink-0">
                        <select
                          aria-label={`${t("settings.voice.voicePerLang")} (${group.lang.toUpperCase()})`}
                          value={settings.voice.voicesByLang[group.lang]}
                          onChange={(e) =>
                            void patchAndSave(`vname_${group.lang}`, {
                              voice: {
                                ...settings.voice,
                                voicesByLang: {
                                  ...settings.voice.voicesByLang,
                                  [group.lang]: e.target.value,
                                },
                              },
                            })
                          }
                          className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-primary)]"
                        >
                          <option value="">System default</option>
                          {opts.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          aria-label={`Test ${group.lang.toUpperCase()} voice`}
                          onClick={() =>
                            void speakText({
                              text: samplePhrase,
                              lang: group.lang,
                              engine: settings.voice.ttsEngine,
                              preferredVoice: settings.voice.voicesByLang[group.lang],
                              rate: settings.voice.speed,
                              volume: settings.voice.volume,
                            })
                          }
                          className="min-h-[44px] rounded-xl border border-[var(--border-hairline)] px-3 text-xs font-semibold hover:border-[var(--accent)] cursor-pointer shrink-0"
                        >
                          Test
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <FieldWrapper idKey="mictest" label={t("settings.voice.micDevice")}>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void toggleMicTest()}
                    className="min-h-[42px] rounded-xl bg-[var(--accent)] px-3.5 text-xs font-bold text-[var(--accent-fg)] cursor-pointer shrink-0"
                  >
                    {micTesting ? t("wizard.stopMicTest") : t("wizard.testMic")}
                  </button>
                  <div className="flex-1 h-3 rounded-full bg-[var(--bg-elevated)] overflow-hidden border border-[var(--border-hairline)]">
                    <div
                      className="h-full bg-[var(--status-ok)] transition-transform duration-[90ms] origin-left"
                      style={{ transform: `scaleX(${Math.max(0.04, micLevel)})` }}
                    />
                  </div>
                </div>
              </FieldWrapper>

              <FieldWrapper idKey="speed" label={t("settings.voice.speed")}>
                <div className="flex items-center gap-3">
                  <input
                    aria-label={t("settings.voice.speed")}
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.1}
                    value={settings.voice.speed}
                    onChange={(e) =>
                      void patchAndSave("speed", {
                        voice: { ...settings.voice, speed: Number(e.target.value) },
                      })
                    }
                    className="flex-1 accent-[var(--accent)]"
                  />
                  <span className="font-mono-tabular text-xs font-semibold w-10 text-right">
                    {settings.voice.speed.toFixed(1)}x
                  </span>
                </div>
              </FieldWrapper>

              <FieldWrapper idKey="volume" label={t("settings.voice.volume")}>
                <div className="flex items-center gap-3">
                  <input
                    aria-label={t("settings.voice.volume")}
                    type="range"
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    value={settings.voice.volume}
                    onChange={(e) =>
                      void patchAndSave("volume", {
                        voice: { ...settings.voice, volume: Number(e.target.value) },
                      })
                    }
                    className="flex-1 accent-[var(--accent)]"
                  />
                  <span className="font-mono-tabular text-xs font-semibold w-10 text-right">
                    {Math.round(settings.voice.volume * 100)}%
                  </span>
                </div>
              </FieldWrapper>

              <FieldWrapper idKey="imode" label={t("settings.voice.interactionMode")}>
                <select
                  value={settings.voice.interactionMode}
                  onChange={(e) =>
                    void patchAndSave("imode", {
                      voice: {
                        ...settings.voice,
                        interactionMode: e.target.value as TalkInteractionMode,
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="toggle">Tap to toggle (Gloves)</option>
                  <option value="hold">Hold to talk</option>
                  <option value="handsfree">Hands-free</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="silence" label={t("settings.voice.autoSendSilence")}>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={settings.voice.autoSendSilenceSec}
                  onChange={(e) =>
                    void patchAndSave("silence", {
                      voice: {
                        ...settings.voice,
                        autoSendSilenceSec: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-sm"
                />
              </FieldWrapper>

              <FieldWrapper idKey="spout" label={t("settings.voice.spokenOutput")}>
                <select
                  value={settings.voice.spokenOutput}
                  onChange={(e) =>
                    void patchAndSave("spout", {
                      voice: {
                        ...settings.voice,
                        spokenOutput: e.target.value as SpokenOutputMode,
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="summary">Summary only</option>
                  <option value="full">Full answer</option>
                  <option value="off">Off</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="barge" label={t("settings.voice.bargeIn")}>
                <input
                  type="checkbox"
                  checked={settings.voice.bargeIn}
                  onChange={(e) =>
                    void patchAndSave("barge", {
                      voice: { ...settings.voice, bargeIn: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="earcon" label={t("settings.voice.earcons")}>
                <input
                  type="checkbox"
                  checked={settings.voice.earconsEnabled}
                  onChange={(e) =>
                    void patchAndSave("earcon", {
                      voice: { ...settings.voice, earconsEnabled: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              {offlineVoice && (
                <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3 text-xs space-y-1">
                  <div className="font-semibold">{t("settings.voice.offlineStatus")}</div>
                  <div className="font-mono-tabular text-[var(--text-muted)]">
                    Whisper: {offlineVoice.whisperInstalled ? "Installed" : "Not installed"} · Piper:{" "}
                    {offlineVoice.piperInstalled ? "Installed" : "Not installed"}
                  </div>
                  <div className="font-mono-tabular text-[var(--text-muted)] break-all">
                    {offlineVoice.voiceModelsDir}
                  </div>
                </div>
              )}
            </div>
          )}

          {category === "data" && (
            <div>
              <FieldWrapper idKey="dfolder" label={t("settings.data.folderPath")}>
                <div className="space-y-2">
                  <input
                    aria-label={t("settings.data.folderPath")}
                    type="text"
                    value={settings.data.dataFolderPath}
                    onChange={(e) =>
                      void patchAndSave("dfolder", {
                        data: { ...settings.data, dataFolderPath: e.target.value },
                      })
                    }
                    className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-xs"
                  />
                  {sampleDataPath && (
                    <button
                      type="button"
                      onClick={() =>
                        void patchAndSave("dfolder", {
                          data: { ...settings.data, dataFolderPath: sampleDataPath },
                        })
                      }
                      className="min-h-[38px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      {t("settings.data.useSampleFolder")}
                    </button>
                  )}
                </div>
              </FieldWrapper>

              <FieldWrapper idKey="reindex" label={t("settings.data.detectedMachines")}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                    <span className="font-bold text-[var(--accent)]">
                      {machines.length > 0 ? machines.join(", ") : "None"}
                    </span>{" "}
                    · {indexStatus.fileCount} {t("dataBrowser.files")} · {indexStatus.chunkCount}{" "}
                    {t("dataBrowser.chunks")}
                  </div>
                  <button
                    type="button"
                    onClick={() => void reindexData()}
                    className="min-h-[42px] rounded-xl bg-[var(--accent)] px-4 text-xs font-bold text-[var(--accent-fg)] cursor-pointer"
                  >
                    {t("dataBrowser.reindex")}
                  </button>
                </div>
              </FieldWrapper>

              <FieldWrapper idKey="incpat" label={t("settings.data.includePatterns")}>
                <input
                  aria-label={t("settings.data.includePatterns")}
                  type="text"
                  value={settings.data.includePatterns}
                  onChange={(e) =>
                    void patchAndSave("incpat", {
                      data: { ...settings.data, includePatterns: e.target.value },
                    })
                  }
                  className="w-full min-h-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-xs"
                />
              </FieldWrapper>

              <FieldWrapper idKey="excpat" label={t("settings.data.excludePatterns")}>
                <input
                  aria-label={t("settings.data.excludePatterns")}
                  type="text"
                  value={settings.data.excludePatterns}
                  onChange={(e) =>
                    void patchAndSave("excpat", {
                      data: { ...settings.data, excludePatterns: e.target.value },
                    })
                  }
                  className="w-full min-h-[42px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-xs"
                />
              </FieldWrapper>

              <FieldWrapper idKey="watch" label={t("settings.data.watchForChanges")}>
                <input
                  type="checkbox"
                  checked={settings.data.watchForChanges}
                  onChange={(e) =>
                    void patchAndSave("watch", {
                      data: { ...settings.data, watchForChanges: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="ocrpdf" label={t("settings.data.ocrScannedPdfs")}>
                <input
                  type="checkbox"
                  checked={settings.data.ocrScannedPdfs}
                  onChange={(e) =>
                    void patchAndSave("ocrpdf", {
                      data: { ...settings.data, ocrScannedPdfs: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="maxsize" label={t("settings.data.maxFileSizeMb")}>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={settings.data.maxFileSizeMb}
                  onChange={(e) =>
                    void patchAndSave("maxsize", {
                      data: { ...settings.data, maxFileSizeMb: Number(e.target.value) || 25 },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-sm"
                />
              </FieldWrapper>

              <FieldWrapper idKey="extdb" label={t("settings.data.externalDb")}>
                <div className="space-y-2">
                  <input
                    type="text"
                    placeholder="/path/to/production.sqlite"
                    value={settings.data.externalDbPathOrUri}
                    onChange={(e) =>
                      void patchAndSave("extdb", {
                        data: { ...settings.data, externalDbPathOrUri: e.target.value },
                      })
                    }
                    className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiFetch("/api/cmd/data/test-external-db", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          type: settings.data.externalDbType,
                          pathOrUri: settings.data.externalDbPathOrUri,
                        }),
                      });
                      const d = await res.json();
                      setDbTestResult(d.message);
                    }}
                    className="min-h-[38px] rounded-xl border border-[var(--border-hairline)] px-3 text-xs font-semibold cursor-pointer"
                  >
                    {t("settings.data.testDb")}
                  </button>
                  {dbTestResult && (
                    <p className="text-xs text-[var(--text-secondary)]">{dbTestResult}</p>
                  )}
                </div>
              </FieldWrapper>
            </div>
          )}

          {category === "calculation" && (
            <div className="space-y-3">
              <FieldWrapper idKey="defmach" label={t("settings.calculation.defaultMachine")}>
                <select
                  aria-label={t("settings.calculation.defaultMachine")}
                  value={settings.calculation.defaultMachine}
                  onChange={(e) =>
                    void patchAndSave("defmach", {
                      calculation: { ...settings.calculation, defaultMachine: e.target.value },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="ALL">{t("topbar.allMachines")}</option>
                  {machines.map((m) => (
                    <option key={m} value={m}>
                      Mexpol {m}
                    </option>
                  ))}
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="units" label={t("settings.calculation.unitsSystem")}>
                <select
                  aria-label={t("settings.calculation.unitsSystem")}
                  value={settings.calculation.unitsSystem}
                  onChange={(e) =>
                    void patchAndSave("units", {
                      calculation: {
                        ...settings.calculation,
                        unitsSystem: e.target.value as "metric" | "imperial",
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="metric">{t("settings.calculation.unitsMetric")}</option>
                  <option value="imperial">{t("settings.calculation.unitsImperial")}</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="decimals" label={t("settings.calculation.decimals")}>
                <input
                  aria-label={t("settings.calculation.decimals")}
                  type="number"
                  min={0}
                  max={6}
                  value={settings.calculation.decimals}
                  onChange={(e) =>
                    void patchAndSave("decimals", {
                      calculation: { ...settings.calculation, decimals: Number(e.target.value) || 2 },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-sm"
                />
              </FieldWrapper>

              <FieldWrapper idKey="decsep" label={t("settings.calculation.decimalSeparator")}>
                <select
                  aria-label={t("settings.calculation.decimalSeparator")}
                  value={settings.calculation.decimalSeparator}
                  onChange={(e) =>
                    void patchAndSave("decsep", {
                      calculation: {
                        ...settings.calculation,
                        decimalSeparator: e.target.value as "auto" | "." | ",",
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="auto">{t("settings.calculation.sepAuto")}</option>
                  <option value=",">{t("settings.calculation.sepComma")}</option>
                  <option value=".">{t("settings.calculation.sepDot")}</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="datefmt" label={t("settings.calculation.dateFormat")}>
                <select
                  aria-label={t("settings.calculation.dateFormat")}
                  value={settings.calculation.dateFormat}
                  onChange={(e) =>
                    void patchAndSave("datefmt", {
                      calculation: {
                        ...settings.calculation,
                        dateFormat: e.target.value as "DD.MM.YYYY" | "YYYY-MM-DD" | "MM/DD/YYYY",
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="DD.MM.YYYY">DD.MM.YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="safewarn" label={t("settings.calculation.safetyWarnings")}>
                <input
                  type="checkbox"
                  checked={settings.calculation.safetyLimitWarnings}
                  onChange={(e) =>
                    void patchAndSave("safewarn", {
                      calculation: {
                        ...settings.calculation,
                        safetyLimitWarnings: e.target.checked,
                      },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="critgate" label={t("settings.calculation.confirmCritical")}>
                <input
                  type="checkbox"
                  checked={settings.calculation.confirmCriticalResults}
                  onChange={(e) =>
                    void patchAndSave("critgate", {
                      calculation: {
                        ...settings.calculation,
                        confirmCriticalResults: e.target.checked,
                      },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <div className="pt-2 space-y-2">
                <div className="text-xs font-bold text-[var(--text-muted)]">
                  {t("settings.calculation.formulaLibrary")}
                </div>
                <div className="space-y-1.5">
                  {formulas.map((f) => {
                    const enabled = !settings.calculation.disabledFormulas.includes(f.name);
                    return (
                      <label
                        key={f.name}
                        className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs cursor-pointer"
                      >
                        <div>
                          <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                            [{f.machine}] {f.name}
                          </span>
                          <span className="ml-2 text-[var(--text-muted)]">
                            = {f.expression} ({f.output_unit})
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => {
                            const disabled = e.target.checked
                              ? settings.calculation.disabledFormulas.filter((x) => x !== f.name)
                              : [...settings.calculation.disabledFormulas, f.name];
                            void patchAndSave("flib", {
                              calculation: { ...settings.calculation, disabledFormulas: disabled },
                            });
                          }}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {category === "appearance" && (
            <div>
              <FieldWrapper idKey="theme" label={t("settings.appearance.theme")}>
                <select
                  aria-label={t("settings.appearance.theme")}
                  value={settings.appearance.theme}
                  onChange={(e) =>
                    void patchAndSave("theme", {
                      appearance: { ...settings.appearance, theme: e.target.value as ThemeMode },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="dark">{t("settings.appearance.themeDark")}</option>
                  <option value="blue">{t("settings.appearance.themeBlue")}</option>
                  <option value="light">{t("settings.appearance.themeLight")}</option>
                  <option value="high-contrast">{t("settings.appearance.themeHighContrast")}</option>
                  <option value="auto">{t("settings.appearance.themeAuto")}</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="accent" label={t("settings.appearance.accentColor")}>
                <select
                  aria-label={t("settings.appearance.accentColor")}
                  value={settings.appearance.accentColor}
                  onChange={(e) =>
                    void patchAndSave("accent", {
                      appearance: {
                        ...settings.appearance,
                        accentColor: e.target.value as AccentColor,
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="#FF7A1A">{t("settings.appearance.accentOrangeBlue")}</option>
                  <option value="#2563EB">{t("settings.appearance.accentBlueOrange")}</option>
                  <option value="#76B900">{t("settings.appearance.accentGreen")}</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="fscale" label={t("settings.appearance.fontScale")}>
                <select
                  value={settings.appearance.fontSizeScale}
                  onChange={(e) =>
                    void patchAndSave("fscale", {
                      appearance: {
                        ...settings.appearance,
                        fontSizeScale: Number(e.target.value) as FontScale,
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value={100}>100%</option>
                  <option value={125}>125%</option>
                  <option value={150}>150%</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="motion" label={t("settings.appearance.motionMode")}>
                <select
                  value={settings.appearance.motionMode}
                  onChange={(e) =>
                    void patchAndSave("motion", {
                      appearance: {
                        ...settings.appearance,
                        motionMode: e.target.value as MotionMode,
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="full">Full</option>
                  <option value="reduced">Reduced (fades only)</option>
                  <option value="off">Off</option>
                </select>
              </FieldWrapper>

              <FieldWrapper idKey="glove" label={t("settings.appearance.gloveMode")}>
                <input
                  aria-label={t("settings.appearance.gloveMode")}
                  type="checkbox"
                  checked={settings.appearance.gloveMode}
                  onChange={(e) =>
                    void patchAndSave("glove", {
                      appearance: { ...settings.appearance, gloveMode: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="numpad" label={t("settings.appearance.touchNumpad")}>
                <input
                  aria-label={t("settings.appearance.touchNumpad")}
                  type="checkbox"
                  checked={settings.appearance.touchNumpad}
                  onChange={(e) =>
                    void patchAndSave("numpad", {
                      appearance: { ...settings.appearance, touchNumpad: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="hc" label={t("settings.appearance.highContrast")}>
                <input
                  aria-label={t("settings.appearance.highContrast")}
                  type="checkbox"
                  checked={settings.appearance.highContrast}
                  onChange={(e) =>
                    void patchAndSave("hc", {
                      appearance: { ...settings.appearance, highContrast: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="tsize" label={t("settings.appearance.talkButtonSize")}>
                <input
                  type="range"
                  min={140}
                  max={280}
                  step={10}
                  value={settings.appearance.talkButtonSizePx}
                  onChange={(e) =>
                    void patchAndSave("tsize", {
                      appearance: {
                        ...settings.appearance,
                        talkButtonSizePx: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </FieldWrapper>

              <FieldWrapper idKey="density" label={t("settings.appearance.density")}>
                <select
                  value={settings.appearance.density}
                  onChange={(e) =>
                    void patchAndSave("density", {
                      appearance: {
                        ...settings.appearance,
                        density: e.target.value as DensityMode,
                      },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="comfortable">Comfortable</option>
                  <option value="compact">Compact</option>
                </select>
              </FieldWrapper>
            </div>
          )}

          {category === "privacy" && (
            <div className="space-y-3">
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3.5 text-sm text-[var(--text-secondary)]">
                {t("settings.privacy.apiNotice")}
              </div>
              <FieldWrapper idKey="savehist" label={t("settings.privacy.saveHistory")}>
                <input
                  type="checkbox"
                  checked={settings.privacy.saveHistory}
                  onChange={(e) =>
                    void patchAndSave("savehist", {
                      privacy: { ...settings.privacy, saveHistory: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>
              <FieldWrapper idKey="ret" label={t("settings.privacy.retentionDays")}>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={settings.privacy.retentionDays}
                  onChange={(e) =>
                    void patchAndSave("ret", {
                      privacy: { ...settings.privacy, retentionDays: Number(e.target.value) || 90 },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-sm"
                />
              </FieldWrapper>
              <FieldWrapper idKey="disimg" label={t("settings.privacy.disableImageUpload")}>
                <input
                  type="checkbox"
                  checked={settings.privacy.disableImageUpload}
                  onChange={(e) =>
                    void patchAndSave("disimg", {
                      privacy: { ...settings.privacy, disableImageUpload: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>
            </div>
          )}

          {category === "shortcuts" && (
            <div>
              {Object.entries(settings.shortcuts).map(([key, val]) => (
                <FieldWrapper key={key} idKey={`sc_${key}`} label={key}>
                  <input
                    type="text"
                    value={val}
                    onChange={(e) =>
                      void patchAndSave(`sc_${key}`, {
                        shortcuts: { ...settings.shortcuts, [key]: e.target.value },
                      })
                    }
                    className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-sm"
                  />
                </FieldWrapper>
              ))}
            </div>
          )}

          {category === "network" && (
            <div>
              <FieldWrapper idKey="offmode" label={t("settings.network.offlineMode")}>
                <input
                  type="checkbox"
                  checked={settings.network.offlineMode}
                  onChange={(e) =>
                    void patchAndSave("offmode", {
                      network: { ...settings.network, offlineMode: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </FieldWrapper>
              <FieldWrapper idKey="proxy" label={t("settings.network.proxyUrl")}>
                <input
                  type="text"
                  placeholder="http://proxy.plant.local:8080"
                  value={settings.network.proxyUrl}
                  onChange={(e) =>
                    void patchAndSave("proxy", {
                      network: { ...settings.network, proxyUrl: e.target.value },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-sm"
                />
              </FieldWrapper>
              <FieldWrapper idKey="conntest" label={t("settings.network.testConnection")}>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await testNimConnection();
                      setConnResult(res.ok ? "READY" : res.status);
                    }}
                    className="min-h-[44px] rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-fg)] cursor-pointer"
                  >
                    {t("settings.network.testConnection")}
                  </button>
                  {connResult && (
                    <div className="flex items-center gap-1.5 text-xs font-mono-tabular">
                      <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" />
                      <span>{connResult}</span>
                    </div>
                  )}
                </div>
              </FieldWrapper>
            </div>
          )}

          {category === "advanced" && (
            <div>
              <FieldWrapper idKey="loglvl" label={t("settings.advanced.logLevel")}>
                <select
                  value={settings.advanced.logLevel}
                  onChange={(e) =>
                    void patchAndSave("loglvl", {
                      advanced: { ...settings.advanced, logLevel: e.target.value as LogLevel },
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm"
                >
                  <option value="error">Error</option>
                  <option value="warn">Warn</option>
                  <option value="info">Info</option>
                  <option value="debug">Debug</option>
                </select>
              </FieldWrapper>
              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 space-y-3">
                  <div className="flex items-start gap-2">
                    <RotateCcw className="h-4 w-4 mt-0.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        {t("settings.advanced.resetSettings")}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {t("settings.advanced.resetSettingsHint")}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="reset-settings-button"
                    onClick={() => setResetConfirm("settings")}
                    className="min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-sm font-bold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
                  >
                    {t("settings.advanced.resetSettings")}
                  </button>
                </div>

                <div className="rounded-xl border border-[var(--status-critical)] bg-[var(--bg-elevated)] p-4 space-y-3">
                  <div className="flex items-start gap-2">
                    <Factory className="h-4 w-4 mt-0.5 text-[var(--status-critical)] shrink-0" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        {t("settings.advanced.factoryReset")}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {t("settings.advanced.factoryResetHint")}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="factory-reset-button"
                    onClick={() => setResetConfirm("factory")}
                    className="min-h-[44px] rounded-xl border border-[var(--status-critical)] bg-[var(--bg-surface)] px-4 text-sm font-bold text-[var(--status-critical)] cursor-pointer"
                  >
                    {t("settings.advanced.factoryReset")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {resetConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => !resetting && setResetConfirm(null)}
            aria-hidden="true"
          />
          <div className="relative w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-2">
              <AlertTriangle
                className={`h-5 w-5 mt-0.5 shrink-0 ${
                  resetConfirm === "factory"
                    ? "text-[var(--status-critical)]"
                    : "text-[var(--accent)]"
                }`}
                aria-hidden="true"
              />
              <div>
                <h2 id="reset-confirm-title" className="font-display text-lg font-bold text-[var(--text-primary)]">
                  {resetConfirm === "factory"
                    ? t("settings.advanced.factoryReset")
                    : t("settings.advanced.resetSettings")}
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mt-1">
                  {resetConfirm === "factory"
                    ? t("settings.advanced.factoryResetConfirmText")
                    : t("settings.advanced.resetSettingsConfirmText")}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetConfirm(null)}
                className="min-h-[44px] rounded-xl border border-[var(--border-hairline)] px-4 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                data-testid="confirm-reset-button"
                disabled={resetting}
                onClick={() => void confirmReset()}
                className={`min-h-[44px] rounded-xl px-4 text-sm font-bold disabled:opacity-50 cursor-pointer ${
                  resetConfirm === "factory"
                    ? "bg-[var(--status-critical)] text-[var(--accent-fg)]"
                    : "bg-[var(--accent)] text-[var(--accent-fg)]"
                }`}
              >
                {resetConfirm === "factory"
                  ? t("settings.advanced.factoryResetConfirm")
                  : t("settings.advanced.resetSettingsConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
