import React, { useEffect, useRef, useState } from "react";
import { ChevronUp, Terminal } from "lucide-react";
import type { StartupDiagnostics } from "../../core/diagnostics-types";

export type LoadingStage = "core" | "health" | "bootstrap" | "data" | "ready";

interface LoadingScreenProps {
  stage: LoadingStage;
  progress: number;
  componentLabel: string;
  error: string | null;
  diagnostics: StartupDiagnostics | null;
  firewallMessage: string | null;
  firewallFixing: boolean;
  logs: string[];
  t: (key: string, vars?: Record<string, string | number>) => string;
  onRecheck: () => void;
  onFixFirewall: () => void;
  onRetry: () => void;
}

function logColor(line: string): string {
  if (line.includes("[ok]")) return "text-[var(--status-ok)]";
  if (line.includes("[warn]")) return "text-[var(--status-warn)]";
  if (line.includes("[err]")) return "text-[var(--status-critical)]";
  return "text-[var(--text-secondary)]";
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  stage,
  progress,
  componentLabel,
  error,
  diagnostics,
  firewallMessage,
  firewallFixing,
  logs,
  t,
  onRecheck,
  onFixFirewall,
  onRetry,
}) => {
  const [terminalOpen, setTerminalOpen] = useState(false);
  const terminalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (terminalOpen && terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [terminalOpen, logs.length]);

  const firewallOk =
    diagnostics?.firewallRule.supported &&
    diagnostics.firewallRule.present &&
    diagnostics.firewallRule.enabled !== false;

  return (
    <div className="relative flex h-screen items-center justify-center bg-[var(--bg-canvas)] px-6 py-10 text-[var(--text-primary)]">
      <div className="w-full max-w-xl">
        <div className="mb-5 flex justify-center">
          <div className={error ? "h-24 w-24" : "anim-logo-pulse h-24 w-24"}>
            <img src="/mexpol-logo.svg" alt="" className="h-full w-full" />
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 shadow-xl">
          <div className="flex items-center justify-between gap-4 text-xs uppercase tracking-wide text-[var(--text-muted)]">
            <span>{t("loading.title")}</span>
            <span className="font-mono-tabular">{progress}%</span>
          </div>

          <div
            className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-label={t("loading.loadingComponent", { component: componentLabel })}
          >
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>

          <p className="mt-4 text-center text-base font-semibold text-[var(--text-primary)]">
            {t("loading.loadingComponent", { component: componentLabel })}
          </p>
          <p className="mt-1 text-center text-xs text-[var(--text-muted)]">
            {t(`loading.stageDetail.${stage}`)}
          </p>

          {terminalOpen && (
            <div className="mt-4 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[#070c14]">
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-[11px] uppercase tracking-wide text-white/50">
                <span>{t("loading.terminal")}</span>
                <span className="font-mono-tabular">127.0.0.1:3000</span>
              </div>
              <div
                ref={terminalRef}
                role="log"
                aria-live="polite"
                className="font-mono-tabular max-h-40 overflow-y-auto px-3 py-2 text-[11px] leading-5"
              >
                {logs.length === 0 ? (
                  <p className="text-white/40">{t("loading.log.waiting")}</p>
                ) : (
                  logs.map((line, index) => (
                    <p key={`${index}-${line}`} className={logColor(line)}>
                      {line}
                    </p>
                  ))
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="mt-5 space-y-3 border-t border-[var(--border-hairline)] pt-5 text-center">
              <h1 className="font-display text-lg font-bold text-[var(--status-critical)]">
                {t("loading.failed")}
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">{error}</p>
              <p className="text-xs text-[var(--text-muted)]">{t("loading.hint")}</p>

              {diagnostics && (
                <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 text-left text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[var(--text-secondary)]">{t("loading.loopback")}</span>
                    <span
                      className={
                        diagnostics.loopbackReachable
                          ? "text-[var(--status-ok)]"
                          : "text-[var(--status-critical)]"
                      }
                    >
                      {diagnostics.loopbackReachable ? t("loading.ok") : t("loading.missing")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[var(--text-secondary)]">{t("loading.firewall")}</span>
                    <span
                      className={
                        !diagnostics.firewallRule.supported
                          ? "text-[var(--text-muted)]"
                          : firewallOk
                            ? "text-[var(--status-ok)]"
                            : "text-[var(--status-critical)]"
                      }
                    >
                      {!diagnostics.firewallRule.supported
                        ? t("loading.unavailable")
                        : firewallOk
                          ? t("loading.allowed")
                          : t("loading.missing")}
                    </span>
                  </div>
                  {typeof diagnostics.serverBundleExists === "boolean" && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--text-secondary)]">{t("loading.bundle")}</span>
                      <span
                        className={
                          diagnostics.serverBundleExists
                            ? "text-[var(--status-ok)]"
                            : "text-[var(--status-critical)]"
                        }
                      >
                        {diagnostics.serverBundleExists ? t("loading.ok") : t("loading.missing")}
                      </span>
                    </div>
                  )}
                  {diagnostics.suggestions?.map((suggestion) => (
                    <p key={suggestion} className="text-[var(--text-muted)]">
                      • {suggestion}
                    </p>
                  ))}
                </div>
              )}

              {firewallMessage && (
                <p className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  {firewallMessage}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onRecheck}
                  className="min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  {t("loading.recheck")}
                </button>
                <button
                  type="button"
                  disabled={firewallFixing}
                  onClick={onFixFirewall}
                  className="min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
                >
                  {firewallFixing ? t("loading.fixing") : t("loading.firewallFix")}
                </button>
                <button
                  type="button"
                  onClick={onRetry}
                  className="min-h-[44px] rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-fg)] cursor-pointer"
                >
                  {t("loading.retry")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setTerminalOpen((open) => !open)}
        aria-label={terminalOpen ? t("loading.terminalClose") : t("loading.terminalOpen")}
        title={terminalOpen ? t("loading.terminalClose") : t("loading.terminalOpen")}
        className="fixed bottom-6 right-6 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] shadow-lg cursor-pointer hover:text-[var(--accent)]"
      >
        {terminalOpen ? <ChevronUp size={22} /> : <Terminal size={22} />}
      </button>
    </div>
  );
};
