import React from "react";
import {
  Database,
  Settings,
  Wifi,
  WifiOff,
  AlertTriangle,
  Download,
  RotateCw,
} from "lucide-react";
import type { ModelProfileId } from "../../core/models";
import { useApp } from "../state/store";

export const TopBar: React.FC = () => {
  const {
    t,
    machines,
    activeMachine,
    setActiveMachine,
    modelMode,
    setModelMode,
    updateSettings,
    indexStatus,
    modelAvailability,
    keyConfigured,
    keyStatus,
    settings,
    isOffline,
    isGenerating,
    activePage,
    setActivePage,
    updateState,
  } = useApp();

  const modes: Array<{ id: ModelProfileId; label: string }> = [
    { id: "fast", label: t("models.fast") },
    { id: "quality", label: t("models.quality") },
    { id: "vision", label: t("models.vision") },
  ];
  const activeIdx = Math.max(
    0,
    modes.findIndex((m) => m.id === modelMode)
  );

  const apiOffline = settings.network.offlineMode || isOffline || modelAvailability?.reachable === false;
  const keyInvalid = keyConfigured && keyStatus === "invalid";
  const apiStatusText = !keyConfigured
    ? t("topbar.apiNoKey")
    : keyInvalid
      ? t("topbar.apiInvalidKey")
      : apiOffline
        ? t("topbar.apiOffline")
        : t("topbar.apiOnline");

  const handleSelectMode = (id: ModelProfileId) => {
    setModelMode(id);
    void updateSettings({ ai: { ...settings.ai, defaultMode: id } });
  };

  return (
    <header className="relative h-16 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 sm:px-4 flex items-center justify-between gap-2 sm:gap-4 z-20">
      {/* Left: Mexpol AI Brand mark */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
        <div
          className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
            <path
              d="M4 18V6L12 13L20 6V18"
              stroke="var(--accent)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M8.5 18L12 14.5L15.5 18"
              stroke="var(--accent-secondary)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <span className="hidden sm:inline font-display text-lg font-bold tracking-tight whitespace-nowrap text-[var(--text-primary)]">
          {t("appName")}
        </span>
      </div>

      {/* Center: Mexpol Machine selector + 3-way Model Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-4 min-w-0 flex-1 justify-center">
        <label className="flex items-center gap-2 min-w-0 shrink">
          <span className="sr-only">{t("topbar.machineLabel")}</span>
          <select
            aria-label={t("topbar.machineLabel")}
            value={activeMachine}
            onChange={(e) => setActiveMachine(e.target.value)}
            className="h-10 sm:h-11 max-w-[96px] sm:max-w-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 sm:px-3 text-xs sm:text-sm font-semibold text-[var(--text-primary)] cursor-pointer whitespace-nowrap truncate"
          >
            <option value="ALL">{t("topbar.allMachines")}</option>
            {machines.map((m) => (
              <option key={m} value={m}>
                Mexpol {m}
              </option>
            ))}
          </select>
        </label>

        {/* Segmented 3-way model switcher with sliding 240ms indicator */}
        <div
          role="radiogroup"
          aria-label="AI Model Mode"
          className="relative grid grid-cols-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1 w-36 sm:w-56 xl:w-72 shrink-0"
        >
          <div
            aria-hidden="true"
            className="absolute top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-lg bg-[var(--accent)] transition-transform duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)]"
            style={{ transform: `translateX(${activeIdx * 100}%)` }}
          />
          {modes.map((m) => {
            const active = m.id === modelMode;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => handleSelectMode(m.id)}
                className={`relative z-10 h-8 sm:h-9 rounded-lg text-[11px] sm:text-xs xl:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors duration-[240ms] cursor-pointer ${
                  active
                    ? "text-[var(--accent-fg)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Connection & Index status indicators + Settings gear */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div
          className="hidden lg:flex items-center gap-2.5 text-xs font-medium text-[var(--text-secondary)]"
          aria-live="polite"
        >
          <span
            className="flex items-center gap-1.5 whitespace-nowrap"
            title={apiStatusText}
            aria-label={apiStatusText}
          >
            {!keyConfigured || keyInvalid ? (
              <AlertTriangle
                className={`h-4 w-4 ${
                  keyInvalid ? "text-[var(--status-critical)]" : "text-[var(--status-warn)]"
                }`}
                aria-hidden="true"
              />
            ) : apiOffline ? (
              <WifiOff className="h-4 w-4 text-[var(--status-critical)]" aria-hidden="true" />
            ) : (
              <Wifi className="h-4 w-4 text-[var(--status-ok)]" aria-hidden="true" />
            )}
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                keyInvalid || apiOffline
                  ? "bg-[var(--status-critical)]"
                  : !keyConfigured
                    ? "bg-[var(--status-warn)]"
                    : "bg-[var(--status-ok)]"
              }`}
              aria-hidden="true"
            />
            <span className="hidden xl:inline">{apiStatusText}</span>
          </span>

          <span aria-hidden="true" className="text-[var(--border-hairline)]">
            ·
          </span>

          <button
            type="button"
            onClick={() => setActivePage("data")}
            className="flex items-center gap-1.5 whitespace-nowrap hover:text-[var(--text-primary)] cursor-pointer"
            title={`${t("topbar.indexReady")} (${indexStatus.fileCount})`}
            aria-label={`${t("topbar.indexReady")} (${indexStatus.fileCount})`}
          >
            <Database
              className={`h-4 w-4 ${
                indexStatus.indexing
                  ? "text-[var(--accent)]"
                  : indexStatus.error
                    ? "text-[var(--status-critical)]"
                    : "text-[var(--status-ok)]"
              }`}
              aria-hidden="true"
            />
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                indexStatus.indexing
                  ? "bg-[var(--accent)]"
                  : indexStatus.error
                    ? "bg-[var(--status-critical)]"
                    : "bg-[var(--status-ok)]"
              }`}
              aria-hidden="true"
            />
            <span className="tabular-nums hidden xl:inline">
              {indexStatus.indexing
                ? t("topbar.indexing")
                : `${t("topbar.indexReady")} (${indexStatus.fileCount})`}
            </span>
            <span className="tabular-nums xl:hidden">{indexStatus.fileCount}</span>
          </button>
        </div>

        {(updateState?.availableUpdate || updateState?.restartRecommended) && (
          <button
            type="button"
            data-testid="topbar-update-badge"
            onClick={() => {
              if (updateState?.restartRecommended) {
                window.location.reload();
              } else {
                setActivePage("settings");
              }
            }}
            className="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-2.5 text-xs font-bold text-[var(--accent)] hover:brightness-110 whitespace-nowrap cursor-pointer"
          >
            {updateState?.restartRecommended ? (
              <RotateCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {updateState?.restartRecommended
                ? t("settings.updates.badgeRestart", { version: updateState.currentVersion })
                : t("settings.updates.badgeAvailable", {
                    version: updateState?.availableUpdate?.version ?? "",
                  })}
            </span>
          </button>
        )}

        <button
          type="button"
          aria-label={t("topbar.openSettings")}
          aria-pressed={activePage === "settings"}
          onClick={() => setActivePage(activePage === "settings" ? "chat" : "settings")}
          className={`h-11 w-11 rounded-xl border flex items-center justify-center transition-colors duration-[160ms] cursor-pointer ${
            activePage === "settings"
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)]"
          }`}
        >
          <Settings className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* 2px progress shimmer line under top bar while thinking */}
      {isGenerating && (
        <div
          aria-hidden="true"
          className="absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden bg-[var(--bg-elevated)]"
        >
          <div className="h-full w-1/3 bg-[var(--accent)] anim-topbar-shimmer" />
        </div>
      )}
    </header>
  );
};
