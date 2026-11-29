import React from "react";
import {
  Clock,
  Timer,
  Layers,
  Gauge,
  ArrowRightLeft,
  BookOpen,
  Calculator,
} from "lucide-react";
import { useApp } from "../state/store";

interface ToolsViewProps {
  onOpenSourceInBrowser: (relPath: string) => void;
}

export const ToolsView: React.FC<ToolsViewProps> = ({ onOpenSourceInBrowser }) => {
  const {
    t,
    settings,
    activeMachine,
    machineSpecs,
    formulas,
    setGuidedFormulaName,
    setUnitConverterOpen,
    setActivePage,
  } = useApp();

  const lang = settings.general.language;

  const findFormulaForMachine = (suffixList: string[]): string => {
    const preferredPrefix = activeMachine !== "ALL" ? activeMachine.toLowerCase() : "tba";
    const exact = formulas.find(
      (f) =>
        f.enabled !== false &&
        f.name.startsWith(preferredPrefix) &&
        suffixList.some((s) => f.name.includes(s))
    );
    if (exact) return exact.name;
    const any = formulas.find(
      (f) => f.enabled !== false && suffixList.some((s) => f.name.includes(s))
    );
    return any?.name ?? formulas[0]?.name ?? "";
  };

  const quickActions = [
    {
      id: "cycle",
      title: t("quickActions.cycleTime"),
      desc: t("quickActions.cycleTimeDesc"),
      icon: Clock,
      onClick: () => setGuidedFormulaName(findFormulaForMachine(["cycle_time"])),
    },
    {
      id: "batch",
      title: t("quickActions.batchDuration"),
      desc: t("quickActions.batchDurationDesc"),
      icon: Timer,
      onClick: () => setGuidedFormulaName(findFormulaForMachine(["batch_duration", "cut_cycle"])),
    },
    {
      id: "material",
      title: t("quickActions.materialNeeded"),
      desc: t("quickActions.materialNeededDesc"),
      icon: Layers,
      onClick: () =>
        setGuidedFormulaName(
          findFormulaForMachine(["foil_length", "material_needed", "foil_weight"])
        ),
    },
    {
      id: "throughput",
      title: t("quickActions.throughput"),
      desc: t("quickActions.throughputDesc"),
      icon: Gauge,
      onClick: () => setGuidedFormulaName(findFormulaForMachine(["throughput", "foil_weight"])),
    },
    {
      id: "convert",
      title: t("quickActions.convertUnits"),
      desc: t("quickActions.convertUnitsDesc"),
      icon: ArrowRightLeft,
      onClick: () => setUnitConverterOpen(true),
    },
    {
      id: "manual",
      title: t("quickActions.openManual"),
      desc: t("quickActions.openManualDesc"),
      icon: BookOpen,
      onClick: () => setActivePage("data"),
    },
  ];

  const visibleSpecs =
    activeMachine === "ALL"
      ? machineSpecs
      : machineSpecs.filter((s) => s.machine === activeMachine);

  const visibleFormulas = formulas.filter(
    (f) => f.enabled !== false && (activeMachine === "ALL" || f.machine === activeMachine)
  );

  const specLimitLabels: Record<string, { label: string; unit: string }> = {
    formingTempC: { label: "Forming", unit: "°C" },
    sealingTempC: { label: "Sealing", unit: "°C" },
    sealingPressureBar: { label: "Seal", unit: "bar" },
    vacuumTimeSec: { label: "Vacuum", unit: "s" },
    foilThicknessMm: { label: "Foil", unit: "mm" },
    webWidthMm: { label: "Web", unit: "mm" },
    cycleTimeSec: { label: "Cycle", unit: "s" },
    meltTempC: { label: "Melt", unit: "°C" },
    diePressureBar: { label: "Die", unit: "bar" },
    outerDiameterMm: { label: "OD", unit: "mm" },
    wallThicknessMm: { label: "Wall", unit: "mm" },
    pullerSpeedMMin: { label: "Puller", unit: "m/min" },
    coolingBathTempC: { label: "Bath", unit: "°C" },
  };

  const formatSpecHighlight = (spec: (typeof machineSpecs)[number]): string => {
    const entries = Object.entries(spec.limits).slice(0, 3);
    if (entries.length === 0) return spec.manufacturer;
    return entries
      .map(([k, lim]) => {
        const meta = specLimitLabels[k];
        if (meta) {
          return `${meta.label} ${lim.min}–${lim.max} ${meta.unit}`;
        }
        const cleanKey = k.replace(/([A-Z])/g, " $1").trim();
        return `${cleanKey} ${lim.min}–${lim.max}`;
      })
      .join(" · ");
  };

  const padClass = settings.appearance.density === "compact" ? "p-4 pb-24" : "p-6 pb-24";
  const tileMinH = settings.appearance.gloveMode ? "min-h-[86px]" : "min-h-[76px]";

  return (
    <div className={`h-full overflow-y-auto ${padClass}`}>
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            {t("tools.title")}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">{t("tools.subtitle")}</p>
        </div>

        {/* Quick Shop-Floor Calculators */}
        <section className="space-y-3">
          <h2 className="text-xs font-semibold text-[var(--text-muted)] tracking-wide">
            {t("tools.calculatorsSection")}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {quickActions.map((qa, idx) => {
              const Icon = qa.icon;
              return (
                <button
                  key={qa.id}
                  type="button"
                  onClick={qa.onClick}
                  style={{ animationDelay: `${idx * 35}ms` }}
                  className={`anim-msg-enter rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--accent)] active:scale-[0.98] transition-[transform,border-color] duration-[160ms] cursor-pointer flex flex-col justify-between gap-2 ${tileMinH}`}
                >
                  <Icon className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
                  <div>
                    <div className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] leading-snug">
                      {qa.title}
                    </div>
                    <div className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
                      {qa.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Mexpol Machine Specs */}
        {visibleSpecs.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold text-[var(--text-muted)] tracking-wide">
              {t("tools.machinesSection")}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleSpecs.map((spec) => (
                <button
                  key={spec.machine}
                  type="button"
                  onClick={() => onOpenSourceInBrowser(`machines/${spec.machine}/specs.json`)}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-left hover:border-[var(--accent)] transition-colors duration-[160ms] cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-[var(--text-primary)] truncate">
                      {spec.fullName}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-[var(--accent)] shrink-0">
                      {spec.machine}
                    </span>
                  </div>
                  <p className="font-mono-tabular text-xs text-[var(--text-muted)] truncate">
                    {formatSpecHighlight(spec)}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Formula Directory */}
        {visibleFormulas.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold text-[var(--text-muted)] tracking-wide">
              {t("tools.formulasSection")}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleFormulas.map((formula) => (
                <button
                  key={formula.name}
                  type="button"
                  onClick={() => setGuidedFormulaName(formula.name)}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-left hover:border-[var(--accent)] transition-colors duration-[160ms] cursor-pointer flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <Calculator className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                      <span className="font-display text-sm font-bold text-[var(--text-primary)] truncate">
                        {formula.description[lang] ?? formula.name}
                      </span>
                    </div>
                    <p className="font-mono-tabular text-xs text-[var(--text-muted)] truncate">
                      {formula.expression} ({formula.output_unit})
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--accent)] shrink-0">
                    {formula.machine}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
