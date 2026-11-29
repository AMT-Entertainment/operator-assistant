import React, { useEffect, useState } from "react";
import { Calculator, ArrowRightLeft, X, Delete } from "lucide-react";
import { useApp } from "../state/store";

const UNIT_PAIRS = [
  { from: "mm", to: "in" },
  { from: "in", to: "mm" },
  { from: "bar", to: "psi" },
  { from: "psi", to: "bar" },
  { from: "m/min", to: "ft/min" },
  { from: "ft/min", to: "m/min" },
  { from: "kg/h", to: "lb/h" },
  { from: "C", to: "F" },
  { from: "F", to: "C" },
];

export const GuidedFormModal: React.FC = () => {
  const {
    t,
    settings,
    formulas,
    activeMachine,
    guidedFormulaName,
    setGuidedFormulaName,
    unitConverterOpen,
    setUnitConverterOpen,
    runDeterministicFormula,
    runLocalUnitConversion,
  } = useApp();

  const enabledFormulas = formulas.filter((f) => f.enabled !== false);
  const selectedFormula =
    enabledFormulas.find((f) => f.name === guidedFormulaName) ?? enabledFormulas[0];

  const [values, setValues] = useState<Record<string, string>>({});
  const [unitOverrides, setUnitOverrides] = useState<Record<string, string>>({});
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const [convVal, setConvVal] = useState("25");
  const [convPairIdx, setConvPairIdx] = useState(0);

  useEffect(() => {
    if (!selectedFormula) return;
    const init: Record<string, string> = {};
    const uInit: Record<string, string> = {};
    selectedFormula.inputs.forEach((inp, idx) => {
      init[inp.id] = inp.default !== undefined ? String(inp.default) : String(inp.min);
      uInit[inp.id] = inp.unit;
      if (idx === 0) setFocusedField(inp.id);
    });
    setValues(init);
    setUnitOverrides(uInit);
  }, [selectedFormula?.name]);

  if (!guidedFormulaName && !unitConverterOpen) return null;

  const lang = settings.general.language;

  const handleNumpadKey = (k: string) => {
    if (unitConverterOpen) {
      if (k === "CLEAR") setConvVal("");
      else if (k === "BACK") setConvVal((p) => p.slice(0, -1));
      else if (k === ".") setConvVal((p) => (p.includes(".") ? p : p ? p + "." : "0."));
      else setConvVal((p) => p + k);
      return;
    }

    if (!focusedField) return;
    setValues((prev) => {
      const cur = prev[focusedField] ?? "";
      if (k === "CLEAR") return { ...prev, [focusedField]: "" };
      if (k === "BACK") return { ...prev, [focusedField]: cur.slice(0, -1) };
      if (k === ".") return { ...prev, [focusedField]: cur.includes(".") ? cur : cur ? cur + "." : "0." };
      return { ...prev, [focusedField]: cur + k };
    });
  };

  const handleSubmitFormula = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFormula) return;
    const payload: Record<string, { value: number; unit?: string }> = {};
    for (const inp of selectedFormula.inputs) {
      const num = Number(String(values[inp.id] ?? "").replace(",", "."));
      if (!Number.isFinite(num)) return;
      payload[inp.id] = { value: num, unit: unitOverrides[inp.id] ?? inp.unit };
    }
    void runDeterministicFormula(selectedFormula.name, payload);
  };

  const handleSubmitConversion = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(convVal.replace(",", "."));
    if (!Number.isFinite(num)) return;
    const pair = UNIT_PAIRS[convPairIdx] ?? UNIT_PAIRS[0];
    runLocalUnitConversion(num, pair.from, pair.to);
  };

  const compatibleUnits = (baseUnit: string): string[] => {
    if (baseUnit === "mm") return ["mm", "cm", "m", "in"];
    if (baseUnit === "m") return ["m", "mm", "ft"];
    if (baseUnit === "m/min") return ["m/min", "ft/min"];
    if (baseUnit === "kg") return ["kg", "g", "lb"];
    return [baseUnit];
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={unitConverterOpen ? t("guidedForm.unitConverterTitle") : t("guidedForm.title")}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div className="flex items-center gap-3">
            {unitConverterOpen ? (
              <ArrowRightLeft className="h-6 w-6 text-[var(--accent)]" aria-hidden="true" />
            ) : (
              <Calculator className="h-6 w-6 text-[var(--accent)]" aria-hidden="true" />
            )}
            <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
              {unitConverterOpen ? t("guidedForm.unitConverterTitle") : t("guidedForm.title")}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => {
              setGuidedFormulaName(null);
              setUnitConverterOpen(false);
            }}
            className="h-11 w-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          {/* Form Side */}
          <div className={settings.appearance.touchNumpad ? "md:col-span-7" : "md:col-span-12"}>
            {unitConverterOpen ? (
              <form onSubmit={handleSubmitConversion} className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("resultCard.value")}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={convVal}
                    onChange={(e) => setConvVal(e.target.value)}
                    className="w-full min-h-[56px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 font-mono-tabular text-2xl font-bold text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("guidedForm.from")} → {t("guidedForm.to")}
                  </label>
                  <select
                    value={convPairIdx}
                    onChange={(e) => setConvPairIdx(Number(e.target.value))}
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 text-base font-semibold text-[var(--text-primary)]"
                  >
                    {UNIT_PAIRS.map((p, idx) => (
                      <option key={`${p.from}-${p.to}`} value={idx}>
                        {p.from} → {p.to}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[60px] rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-base font-bold cursor-pointer"
                >
                  {t("guidedForm.calculateNow")}
                </button>
              </form>
            ) : (
              selectedFormula && (
                <form onSubmit={handleSubmitFormula} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                      {t("guidedForm.selectFormula")}
                    </label>
                    <select
                      value={selectedFormula.name}
                      onChange={(e) => setGuidedFormulaName(e.target.value)}
                      className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-base font-semibold text-[var(--text-primary)]"
                    >
                      {enabledFormulas
                        .filter((f) => activeMachine === "ALL" || f.machine === activeMachine || !f.machine)
                        .map((f) => (
                          <option key={f.name} value={f.name}>
                            [Mexpol {f.machine}] {f.name}
                          </option>
                        ))}
                    </select>
                    <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                      {selectedFormula.description[lang] ?? selectedFormula.description.en}
                    </p>
                  </div>

                  <div className="space-y-3">
                    {selectedFormula.inputs.map((inp) => {
                      const units = compatibleUnits(inp.unit);
                      const isFocused = focusedField === inp.id;
                      return (
                        <div
                          key={inp.id}
                          className={`rounded-xl border p-3 ${
                            isFocused
                              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-1">
                            <label htmlFor={`gf_${inp.id}`} className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                              {inp.id}
                            </label>
                            <span>
                              {t("guidedForm.rangeHint")}: {inp.min}–{inp.max} {inp.unit}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              id={`gf_${inp.id}`}
                              type="text"
                              inputMode="decimal"
                              value={values[inp.id] ?? ""}
                              onFocus={() => setFocusedField(inp.id)}
                              onChange={(e) =>
                                setValues((prev) => ({ ...prev, [inp.id]: e.target.value }))
                              }
                              className="flex-1 min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 font-mono-tabular text-xl font-bold text-[var(--text-primary)]"
                            />
                            <select
                              aria-label={`${inp.id} unit`}
                              value={unitOverrides[inp.id] ?? inp.unit}
                              onChange={(e) =>
                                setUnitOverrides((prev) => ({ ...prev, [inp.id]: e.target.value }))
                              }
                              className="min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-sm font-semibold text-[var(--text-primary)]"
                            >
                              {units.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[64px] rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-base font-bold cursor-pointer"
                  >
                    {t("guidedForm.calculateNow")}
                  </button>
                </form>
              )
            )}
          </div>

          {/* Touch-friendly On-Screen Numpad */}
          {settings.appearance.touchNumpad && (
            <div className="md:col-span-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3">
              <div className="grid grid-cols-3 gap-2">
                {["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "BACK"].map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-label={k === "BACK" ? t("guidedForm.backspace") : k}
                    onClick={() => handleNumpadKey(k)}
                    className="min-h-[58px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono-tabular text-xl font-bold text-[var(--text-primary)] hover:border-[var(--accent)] active:scale-[0.96] cursor-pointer flex items-center justify-center"
                  >
                    {k === "BACK" ? <Delete className="h-5 w-5" aria-hidden="true" /> : k}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleNumpadKey("CLEAR")}
                className="mt-2 w-full min-h-[48px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {t("guidedForm.clear")}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
