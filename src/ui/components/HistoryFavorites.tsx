import React from "react";
import { apiFetch } from "../../core/api";
import { Download, Printer, Trash2, Star, MessageSquare, Calculator } from "lucide-react";
import { formatDateLocale, formatNumberLocale } from "../i18n";
import { useApp } from "../state/store";

export const HistoryView: React.FC = () => {
  const {
    t,
    sessions,
    loadSession,
    deleteSession,
    clearAllHistory,
    settings,
    messages,
  } = useApp();

  const handleExportTxt = async (sessionId: string, title: string) => {
    const res = await apiFetch(`/api/cmd/history/messages/${encodeURIComponent(sessionId)}`);
    const data = await res.json();
    const msgs = (data.messages ?? []) as typeof messages;
    const text = msgs
      .map((m) => `[${m.createdAt}] ${m.role.toUpperCase()}:\n${m.text}\n`)
      .join("\n---\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^a-z0-9_-]/gi, "_")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = async (sessionId: string) => {
    await loadSession(sessionId);
    window.setTimeout(() => window.print(), 250);
  };

  return (
    <div className="h-full overflow-y-auto p-6 pb-24 space-y-5 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
          {t("history.sessionsTitle")}
        </h1>
        {sessions.length > 0 && (
          <button
            type="button"
            onClick={() => void clearAllHistory()}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[var(--status-critical)] px-4 py-2 text-sm font-semibold text-[var(--status-critical)] cursor-pointer"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t("history.clearAll")}</span>
          </button>
        )}
      </div>

      {sessions.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-base text-[var(--text-muted)]">
          {t("history.emptyHistory")}
        </div>
      ) : (
        <div className="space-y-3">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-[var(--accent)] shrink-0" />
                  <span className="font-semibold text-base text-[var(--text-primary)] truncate">
                    {s.title}
                  </span>
                </div>
                <div className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                  <span>{s.machine}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {formatDateLocale(s.updatedAt, settings.general.language, settings.calculation.dateFormat)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadSession(s.id)}
                  className="min-h-[44px] rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--accent-fg)] cursor-pointer"
                >
                  {t("history.loadSession")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportTxt(s.id, s.title)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>{t("history.exportTxt")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportPdf(s.id)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  <span>{t("history.exportPdf")}</span>
                </button>
                <button
                  type="button"
                  aria-label={`${t("common.delete")} ${s.title}`}
                  onClick={() => void deleteSession(s.id)}
                  className="min-h-[44px] w-11 rounded-xl border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-critical)] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const FavoritesView: React.FC = () => {
  const { t, favorites, removeFavorite, settings, setGuidedFormulaName, setActivePage } = useApp();

  return (
    <div className="h-full overflow-y-auto p-6 pb-24 space-y-5 max-w-4xl mx-auto">
      <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
        {t("history.favoritesTitle")}
      </h1>

      {favorites.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-base text-[var(--text-muted)]">
          {t("history.emptyFavorites")}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {favorites.map((fav) => (
            <div
              key={fav.id}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-secondary)]">
                    <Star className="h-4 w-4 text-[var(--accent)] fill-current" />
                    <span>{fav.title}</span>
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {fav.machine} ·{" "}
                    {formatDateLocale(
                      fav.createdAt,
                      settings.general.language,
                      settings.calculation.dateFormat
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`${t("common.delete")} ${fav.title}`}
                  onClick={() => void removeFavorite(fav.id)}
                  className="h-10 w-10 rounded-xl border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-critical)] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-baseline gap-2">
                <span className="font-display text-3xl font-bold text-[var(--text-primary)] tabular-nums">
                  {formatNumberLocale(
                    fav.result.value,
                    settings.general.language,
                    settings.calculation.decimals,
                    settings.calculation.decimalSeparator
                  )}
                </span>
                <span className="text-lg font-semibold text-[var(--accent)]">
                  {fav.result.unit}
                </span>
              </div>

              <div className="font-mono-tabular text-xs text-[var(--text-muted)] truncate">
                {fav.result.formula}
              </div>

              {fav.result.formulaName && (
                <button
                  type="button"
                  onClick={() => {
                    setActivePage("chat");
                    setGuidedFormulaName(fav.result.formulaName ?? null);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
                >
                  <Calculator className="h-4 w-4" />
                  <span>{t("history.runAgain")}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
