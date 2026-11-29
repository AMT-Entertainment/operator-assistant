import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  FileText,
  Flag,
  Info,
  RefreshCw,
  ShieldAlert,
  Star,
  Volume2,
  XOctagon,
} from "lucide-react";
import { apiFetch } from "../../core/api";
import type { ChatMessageRecord, StructuredAssistantResponse } from "../../core/types";
import { formatNumberLocale } from "../i18n";
import { useApp } from "../state/store";

function renderInlineMarkdown(text: string): React.ReactNode[] {
  return text.split(/\n/).map((line, lineIdx) => {
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <React.Fragment key={lineIdx}>
        {lineIdx > 0 && <br />}
        {tokens.map((tok, i) => {
          if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
            return (
              <strong key={i} className="font-bold text-[var(--text-primary)]">
                {tok.slice(2, -2)}
              </strong>
            );
          }
          if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
            return (
              <code
                key={i}
                className="font-mono-tabular rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-sm text-[var(--text-primary)]"
              >
                {tok.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={i}>{tok}</React.Fragment>;
        })}
      </React.Fragment>
    );
  });
}

interface ResultCardProps {
  message: ChatMessageRecord;
  previousQuestion: string;
  onOpenSource: (relPath: string) => void;
}

export const ResultCard: React.FC<ResultCardProps> = ({
  message,
  previousQuestion,
  onOpenSource,
}) => {
  const {
    t,
    settings,
    formulas,
    addFavorite,
    reportWrongAnswer,
    readAloud,
    pushToast,
    setGuidedFormulaName,
  } = useApp();

  const structured: StructuredAssistantResponse | null = message.structured ?? null;
  const initialResult = structured?.result ?? null;

  const [result, setResult] = useState(initialResult);
  const [warnings, setWarnings] = useState(structured?.warnings ?? []);
  const [editableInputs, setEditableInputs] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    initialResult?.inputs.forEach((inp) => {
      map[inp.id] = String(inp.value);
    });
    return map;
  });
  const [displayRollVal, setDisplayRollVal] = useState<number | null>(
    initialResult ? initialResult.value : null
  );
  const [copied, setCopied] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [criticalRevealed, setCriticalRevealed] = useState(false);

  useEffect(() => {
    if (!result) return;
    const startVal = displayRollVal ?? result.value;
    const targetVal = result.value;
    if (startVal === targetVal) {
      setDisplayRollVal(targetVal);
      return;
    }
    const startTime = performance.now();
    const duration = 400;
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayRollVal(startVal + (targetVal - startVal) * eased);
      if (p < 1) raf = requestAnimationFrame(step);
      else setDisplayRollVal(targetVal);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [result?.value]);

  const hasCritical = warnings.some((w) => w.level === "critical");
  const hasWarn = warnings.some((w) => w.level === "warn");
  const gateCritical =
    hasCritical && settings.calculation.confirmCriticalResults && !criticalRevealed;

  const lang = structured?.lang ?? settings.general.language;

  const handleRecalculate = async () => {
    if (!result) return;
    const matched =
      formulas.find((f) => f.name === result.formulaName) ??
      formulas.find((f) => f.expression === result.formula);

    if (!matched) {
      pushToast("warn", "Direct recalculation requires a named formula from formulas.json.");
      return;
    }

    const numericInputs: Record<string, number> = {};
    for (const inp of result.inputs) {
      const val = Number(String(editableInputs[inp.id] ?? inp.value).replace(",", "."));
      if (!Number.isFinite(val)) {
        pushToast("error", `Invalid number for ${inp.id}`);
        return;
      }
      numericInputs[inp.id] = val;
    }

    const res = await apiFetch("/api/cmd/calc/run-formula", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: matched.name, inputs: numericInputs }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast("error", data.error ?? "Recalculation failed");
      return;
    }

    setResult({
      value: data.value,
      unit: data.unit,
      formula: data.expression,
      formulaName: data.formulaName,
      machine: data.machine,
      inputs: data.inputs,
      sources: data.sources,
    });
    setWarnings(data.warnings ?? []);
  };

  const handleCopy = () => {
    const text = result
      ? `${result.value} ${result.unit} (${result.formula})`
      : message.text;
    void navigator.clipboard?.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const borderTone = hasCritical
    ? "border-[var(--status-critical)] anim-warn-pulse"
    : hasWarn
      ? "border-[var(--status-warn)] anim-warn-pulse"
      : "border-[var(--border-hairline)]";

  return (
    <div
      className={`anim-card-enter rounded-2xl border bg-[var(--bg-surface)] p-5 space-y-4 ${borderTone}`}
    >
      {/* Tool audit line (collapsed 1-line summary) */}
      {message.toolTraces && message.toolTraces.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <Check className="h-3.5 w-3.5 text-[var(--status-ok)] shrink-0" aria-hidden="true" />
          <span>
            {t("chat.usedTools")}:{" "}
            {Array.from(new Set(message.toolTraces.map((tr) => tr.name))).join(" · ")}
          </span>
          {message.modelUsed && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{message.modelUsed}</span>
            </>
          )}
        </div>
      )}

      {/* Warnings */}
      {settings.calculation.safetyLimitWarnings && warnings.length > 0 && (
        <div className="space-y-2">
          {warnings.map((w, i) => (
            <div
              key={i}
              role="alert"
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-medium ${
                w.level === "critical"
                  ? "border-[var(--status-critical)] bg-red-500/10 text-[var(--status-critical)]"
                  : w.level === "warn"
                    ? "border-[var(--status-warn)] bg-amber-500/10 text-[var(--status-warn)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              {w.level === "critical" ? (
                <XOctagon className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              ) : w.level === "warn" ? (
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <Info className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{w.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Critical Confirmation Gate */}
      {gateCritical && result ? (
        <div className="rounded-xl border border-[var(--status-critical)] bg-red-500/10 p-4 space-y-3">
          <div className="flex items-center gap-2 font-bold text-[var(--status-critical)]">
            <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t("chat.criticalConfirmTitle")}</span>
          </div>
          <p className="text-sm text-[var(--text-primary)]">{t("chat.criticalConfirmDesc")}</p>
          <button
            type="button"
            onClick={() => setCriticalRevealed(true)}
            className="min-h-[48px] rounded-xl bg-[var(--status-critical)] px-4 py-2 text-sm font-bold text-white cursor-pointer"
          >
            {t("chat.revealResult")}
          </button>
        </div>
      ) : (
        <>
          {/* Big Result Number + Unit */}
          {result && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
                <div
                  aria-label={`${result.value} ${result.unit}`}
                  className="flex items-baseline gap-3"
                >
                  <span className="font-display font-bold text-[44px] sm:text-[52px] leading-none tracking-tight text-[var(--text-primary)] tabular-nums">
                    {formatNumberLocale(
                      displayRollVal ?? result.value,
                      lang,
                      settings.calculation.decimals,
                      settings.calculation.decimalSeparator
                    )}
                  </span>
                  <span className="font-display text-2xl font-semibold text-[var(--accent)]">
                    {result.unit}
                  </span>
                </div>

                {result.machine && (
                  <span className="text-sm font-semibold text-[var(--accent)]">
                    Mexpol {result.machine}
                  </span>
                )}
              </div>

              {/* Formula & Editable Input Table */}
              {settings.ai.showFormulaAndSource && (
                <div className="space-y-3">
                  {result.formula && (
                    <div className="text-sm text-[var(--text-secondary)]">
                      <span className="font-semibold">{t("resultCard.formula")}: </span>
                      <code className="font-mono-tabular rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-primary)]">
                        {result.formula}
                      </code>
                    </div>
                  )}

                  {result.inputs.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)]">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-[var(--bg-elevated)] text-xs text-[var(--text-muted)]">
                          <tr>
                            <th className="px-3 py-2 font-semibold">{t("resultCard.parameter")}</th>
                            <th className="px-3 py-2 font-semibold">{t("resultCard.value")}</th>
                            <th className="px-3 py-2 font-semibold">{t("resultCard.unit")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-hairline)]">
                          {result.inputs.map((inp) => (
                            <tr key={inp.id}>
                              <td className="px-3 py-2 font-mono-tabular text-[var(--text-primary)]">
                                {inp.id}
                              </td>
                              <td className="px-3 py-1.5">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={inp.id}
                                  value={editableInputs[inp.id] ?? String(inp.value)}
                                  onChange={(e) =>
                                    setEditableInputs((prev) => ({
                                      ...prev,
                                      [inp.id]: e.target.value,
                                    }))
                                  }
                                  className="w-28 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono-tabular text-sm text-[var(--text-primary)]"
                                />
                              </td>
                              <td className="px-3 py-2 text-[var(--text-secondary)]">
                                {inp.unit}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {result.inputs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRecalculate()}
                      className="min-h-[48px] inline-flex items-center gap-2 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-2 text-sm font-bold text-[var(--accent)] hover:brightness-110 cursor-pointer"
                    >
                      <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t("common.recalculate")}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Narrative Markdown/Text Display */}
          <div className="text-base leading-relaxed text-[var(--text-primary)]">
            {renderInlineMarkdown(message.text)}
          </div>

          {/* Missing Input Request Prompt */}
          {structured?.needs_input && structured.needs_input.length > 0 && (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-[var(--text-primary)]">
                <span className="font-semibold">{t("chat.missingInputTitle")}: </span>
                {structured.needs_input.map((n) => `${n.label} (${n.unit})`).join(", ")}
              </div>
              {formulas.length > 0 && (
                <button
                  type="button"
                  onClick={() => setGuidedFormulaName(formulas[0].name)}
                  className="min-h-[44px] rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-sm font-bold text-[var(--accent-fg)] cursor-pointer"
                >
                  {t("chat.fillInForm")}
                </button>
              )}
            </div>
          )}

          {/* Sources */}
          {settings.ai.showFormulaAndSource && result && result.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] pt-1">
              <span className="font-semibold">{t("resultCard.sources")}:</span>
              {result.sources.map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => onOpenSource(src)}
                  className="inline-flex items-center gap-1 underline hover:text-[var(--accent)] cursor-pointer font-mono-tabular"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{src}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* Action Footer */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
        >
          {copied ? <Check className="h-4 w-4 text-[var(--status-ok)]" /> : <Copy className="h-4 w-4" />}
          <span>{copied ? t("common.copied") : t("common.copy")}</span>
        </button>

        <button
          type="button"
          onClick={() => readAloud(structured?.spoken || message.text, lang)}
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          <span>{t("common.readAloud")}</span>
        </button>

        {result && (
          <button
            type="button"
            onClick={() =>
              void addFavorite(
                result.formulaName || `${result.machine} ${result.value} ${result.unit}`,
                result
              )
            }
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
          >
            <Star className="h-4 w-4" aria-hidden="true" />
            <span>{t("chat.saveFavorite")}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setReportOpen(!reportOpen)}
          className="min-h-[44px] ml-auto inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--status-warn)] cursor-pointer"
        >
          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("chat.reportWrong")}</span>
        </button>
      </div>

      {reportOpen && (
        <div className="flex flex-col sm:flex-row gap-2 pt-2">
          <input
            type="text"
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder={t("chat.reportPlaceholder")}
            className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
          />
          <button
            type="button"
            onClick={() => {
              void reportWrongAnswer(message.id, previousQuestion, message.text, reportReason);
              setReportOpen(false);
              setReportReason("");
            }}
            className="min-h-[44px] rounded-xl bg-[var(--status-warn)] px-4 py-2 text-xs font-bold text-[#0B0F14] cursor-pointer"
          >
            {t("common.save")}
          </button>
        </div>
      )}
    </div>
  );
};
