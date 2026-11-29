import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Mic,
  Palette,
  Volume2,
  Sliders,
} from "lucide-react";
import type { AccentColor, AppLanguage, FontScale, ThemeMode } from "../../core/types";
import type { ModelProfileId } from "../../core/models";
import { languageToVoiceLocale } from "../../core/settings-store";
import { useApp } from "../state/store";
import { MicLevelMonitor } from "../voice/stt";
import { listVoiceOptionsForLanguage, speakText } from "../voice/tts";
import type { VoiceSelectOption } from "../../core/voices";

const TOTAL_STEPS = 7;

export const SetupWizard: React.FC = () => {
  const {
    t,
    settings,
    updateSettings,
    setShowWizard,
    machines,
    indexStatus,
    reindexData,
    sampleDataPath,
    setActiveMachine,
    setModelMode,
  } = useApp();

  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState<"next" | "back">("next");
  const [tourSlide, setTourSlide] = useState<number | null>(null);

  const [folderInput, setFolderInput] = useState(settings.data.dataFolderPath || sampleDataPath);
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micMonitor] = useState(() => new MicLevelMonitor());
  const [voices, setVoices] = useState<VoiceSelectOption[]>([]);

  useEffect(() => {
    const loadVoices = () => {
      setVoices(
        listVoiceOptionsForLanguage(settings.general.language, settings.general.language)
      );
    };
    loadVoices();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    }
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      }
      micMonitor.stop();
    };
  }, [settings.general.language, micMonitor]);

  const goStep = (nextStep: number) => {
    setDirection(nextStep >= step ? "next" : "back");
    setStep(Math.max(1, Math.min(TOTAL_STEPS, nextStep)));
  };

  const handleSelectLanguage = (lang: AppLanguage) => {
    void updateSettings({
      general: { ...settings.general, language: lang },
      voice: { ...settings.voice, voiceLanguage: languageToVoiceLocale(lang) },
    });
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
      }
    }
  };

  const finishWizard = async () => {
    await updateSettings({ setupCompleted: true });
    setActiveMachine(settings.calculation.defaultMachine || "ALL");
    setModelMode(settings.ai.defaultMode || "fast");
    setTourSlide(1);
  };

  const closeTour = () => {
    micMonitor.stop();
    setTourSlide(null);
    setShowWizard(false);
  };

  if (tourSlide !== null) {
    const slides = [
      { title: t("wizard.tour1Title"), desc: t("wizard.tour1Desc"), icon: Mic },
      { title: t("wizard.tour2Title"), desc: t("wizard.tour2Desc"), icon: Cpu },
      { title: t("wizard.tour3Title"), desc: t("wizard.tour3Desc"), icon: Sliders },
    ];
    const current = slides[tourSlide - 1] ?? slides[0];
    const SlideIcon = current.icon;

    return (
      <div className="fixed inset-0 z-50 bg-[var(--bg-canvas)] flex items-center justify-center p-6">
        <div className="w-full max-w-xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 space-y-6 text-center anim-card-enter">
          <div className="mx-auto h-16 w-16 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <SlideIcon className="h-9 w-9" aria-hidden="true" />
          </div>
          <p className="text-xs font-semibold text-[var(--text-muted)]">
            {t("wizard.tourTitle")} · {tourSlide} / 3
          </p>
          <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            {current.title}
          </h2>
          <p className="text-base text-[var(--text-secondary)]">{current.desc}</p>

          <div className="flex items-center justify-center gap-3 pt-4">
            {tourSlide < 3 ? (
              <button
                type="button"
                onClick={() => setTourSlide(tourSlide + 1)}
                className="min-h-[56px] rounded-xl bg-[var(--accent)] px-8 py-3 text-base font-bold text-[var(--accent-fg)] cursor-pointer"
              >
                {t("common.next")}
              </button>
            ) : (
              <button
                type="button"
                onClick={closeTour}
                className="min-h-[56px] rounded-xl bg-[var(--accent)] px-8 py-3 text-base font-bold text-[var(--accent-fg)] cursor-pointer"
              >
                {t("wizard.finishTour")}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("wizard.welcomeTitle")}
      className="fixed inset-0 z-50 bg-[var(--bg-canvas)] flex flex-col overflow-y-auto"
    >
      {/* Top Progress Bar */}
      <div className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-4">
        <div className="mx-auto max-w-4xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" aria-hidden="true">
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
            <span className="font-display text-lg font-bold text-[var(--text-primary)]">
              {t("appName")}
            </span>
          </div>
          <span className="text-sm font-medium text-[var(--text-secondary)] tabular-nums">
            {t("wizard.stepOf", { step, total: TOTAL_STEPS })}
          </span>
        </div>
        <div className="mx-auto max-w-4xl mt-3 h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-[300ms] ease-[cubic-bezier(0.2,0,0,1)]"
            style={{ width: `${(step / TOTAL_STEPS) * 100}%` }}
          />
        </div>
      </div>

      {/* Step Body */}
      <div className="flex-1 flex items-center justify-center p-6">
        <div
          key={`${step}-${direction}`}
          className="w-full max-w-3xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6 anim-msg-enter"
        >
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-3xl font-bold text-[var(--text-primary)]">
                  {t("wizard.welcomeTitle")}
                </h1>
                <p className="mt-2 text-base text-[var(--text-secondary)]">
                  {t("wizard.welcomeSubtitle")}
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-semibold text-[var(--text-muted)]">
                  {t("wizard.chooseLang")}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {(
                    [
                      { code: "de", flag: "🇩🇪", native: "Deutsch" },
                      { code: "pl", flag: "🇵🇱", native: "Polski" },
                      { code: "en", flag: "🇬🇧", native: "English" },
                    ] as const
                  ).map((item) => {
                    const selected = settings.general.language === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => handleSelectLanguage(item.code)}
                        className={`min-h-[88px] rounded-2xl border-2 p-4 flex flex-col items-center justify-center gap-2 transition-transform duration-[160ms] cursor-pointer ${
                          selected
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] scale-[1.02]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:border-[var(--accent)]"
                        }`}
                      >
                        <span className="text-3xl" aria-hidden="true">
                          {item.flag}
                        </span>
                        <span className="font-display text-lg font-bold text-[var(--text-primary)]">
                          {item.native}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <Database className="h-7 w-7 text-[var(--accent)]" />
                <div>
                  <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                    {t("wizard.dataTitle")}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {t("wizard.dataSubtitle")}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <label className="block text-sm font-semibold text-[var(--text-secondary)]">
                  {t("wizard.customFolder")}
                </label>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={folderInput}
                    onChange={(e) => setFolderInput(e.target.value)}
                    className="flex-1 min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 font-mono-tabular text-sm text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({
                        data: { ...settings.data, dataFolderPath: folderInput },
                      })
                    }
                    className="min-h-[52px] rounded-xl bg-[var(--accent)] px-5 font-bold text-sm text-[var(--accent-fg)] cursor-pointer"
                  >
                    {t("wizard.indexNow")}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setFolderInput(sampleDataPath);
                    void updateSettings({
                      data: { ...settings.data, dataFolderPath: sampleDataPath },
                    });
                  }}
                  className="min-h-[48px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  {t("wizard.useSampleData")}
                </button>
              </div>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {t("wizard.detectedMachines")}:{" "}
                  </span>
                  <span className="font-mono-tabular text-[var(--accent)] font-bold">
                    {machines.length > 0 ? machines.join(", ") : "None"}
                  </span>
                </div>
                <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                  {indexStatus.fileCount} {t("dataBrowser.files")} · {indexStatus.chunkCount}{" "}
                  {t("dataBrowser.chunks")}
                </span>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                {t("wizard.machineUnitsTitle")}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                {t("wizard.machineUnitsSubtitle")}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.calculation.defaultMachine")}
                  </label>
                  <select
                    value={settings.calculation.defaultMachine}
                    onChange={(e) =>
                      void updateSettings({
                        calculation: {
                          ...settings.calculation,
                          defaultMachine: e.target.value,
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--text-primary)]"
                  >
                    <option value="ALL">{t("topbar.allMachines")}</option>
                    {machines.map((m) => (
                      <option key={m} value={m}>
                        Mexpol {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.calculation.unitsSystem")}
                  </label>
                  <select
                    value={settings.calculation.unitsSystem}
                    onChange={(e) =>
                      void updateSettings({
                        calculation: {
                          ...settings.calculation,
                          unitsSystem: e.target.value as "metric" | "imperial",
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--text-primary)]"
                  >
                    <option value="metric">Metric (mm, bar, °C, kg)</option>
                    <option value="imperial">Imperial (in, psi, °F, lb)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.calculation.decimalSeparator")}
                  </label>
                  <select
                    value={settings.calculation.decimalSeparator}
                    onChange={(e) =>
                      void updateSettings({
                        calculation: {
                          ...settings.calculation,
                          decimalSeparator: e.target.value as "auto" | "." | ",",
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--text-primary)]"
                  >
                    <option value="auto">Auto (Locale)</option>
                    <option value=",">Comma (3,5)</option>
                    <option value=".">Dot (3.5)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.calculation.dateFormat")}
                  </label>
                  <select
                    value={settings.calculation.dateFormat}
                    onChange={(e) =>
                      void updateSettings({
                        calculation: {
                          ...settings.calculation,
                          dateFormat: e.target.value as "DD.MM.YYYY" | "YYYY-MM-DD" | "MM/DD/YYYY",
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--text-primary)]"
                  >
                    <option value="DD.MM.YYYY">DD.MM.YYYY</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <Mic className="h-7 w-7 text-[var(--accent)]" />
                <div>
                  <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                    {t("wizard.voiceTitle")}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {t("wizard.voiceSubtitle")}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void toggleMicTest()}
                    className="min-h-[48px] rounded-xl bg-[var(--accent)] px-4 font-bold text-sm text-[var(--accent-fg)] cursor-pointer"
                  >
                    {micTesting ? t("wizard.stopMicTest") : t("wizard.testMic")}
                  </button>
                  <div className="flex-1 h-4 rounded-full bg-[var(--bg-surface)] overflow-hidden border border-[var(--border-hairline)]">
                    <div
                      className="h-full bg-[var(--status-ok)] transition-transform duration-[90ms] origin-left"
                      style={{ transform: `scaleX(${Math.max(0.04, micLevel)})` }}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.voice.voicePerLang")}
                  </label>
                  <select
                    aria-label={t("settings.voice.voicePerLang")}
                    value={settings.voice.voicesByLang[settings.general.language]}
                    onChange={(e) =>
                      void updateSettings({
                        voice: {
                          ...settings.voice,
                          voicesByLang: {
                            ...settings.voice.voicesByLang,
                            [settings.general.language]: e.target.value,
                          },
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    <option value="">System default</option>
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() =>
                      void speakText({
                        text: t("wizard.sampleTtsText"),
                        lang: settings.general.language,
                        engine: settings.voice.ttsEngine,
                        preferredVoice: settings.voice.voicesByLang[settings.general.language],
                      })
                    }
                    className="w-full min-h-[52px] inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 font-semibold text-sm text-[var(--text-primary)] cursor-pointer"
                  >
                    <Volume2 className="h-5 w-5 text-[var(--accent)]" />
                    <span>{t("wizard.testTts")}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.voice.interactionMode")}
                  </label>
                  <select
                    value={settings.voice.interactionMode}
                    onChange={(e) =>
                      void updateSettings({
                        voice: {
                          ...settings.voice,
                          interactionMode: e.target.value as "toggle" | "hold" | "handsfree",
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    <option value="toggle">Tap to talk (Gloves)</option>
                    <option value="hold">Hold to talk</option>
                    <option value="handsfree">Hands-free loop</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.voice.spokenOutput")}
                  </label>
                  <select
                    value={settings.voice.spokenOutput}
                    onChange={(e) =>
                      void updateSettings({
                        voice: {
                          ...settings.voice,
                          spokenOutput: e.target.value as "summary" | "full" | "off",
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    <option value="summary">Summary only</option>
                    <option value="full">Full answer</option>
                    <option value="off">Off (text only)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <Palette className="h-7 w-7 text-[var(--accent)]" />
                <div>
                  <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                    {t("wizard.appearanceTitle")}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {t("wizard.appearanceSubtitle")}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.appearance.theme")}
                  </label>
                  <select
                    aria-label={t("settings.appearance.theme")}
                    value={settings.appearance.theme}
                    onChange={(e) =>
                      void updateSettings({
                        appearance: {
                          ...settings.appearance,
                          theme: e.target.value as ThemeMode,
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--text-primary)]"
                  >
                    <option value="dark">{t("settings.appearance.themeDark")}</option>
                    <option value="blue">{t("settings.appearance.themeBlue")}</option>
                    <option value="light">{t("settings.appearance.themeLight")}</option>
                    <option value="high-contrast">{t("settings.appearance.themeHighContrast")}</option>
                    <option value="auto">{t("settings.appearance.themeAuto")}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.appearance.accentColor")}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        { color: "#FF7A1A", label: "Orange" },
                        { color: "#2563EB", label: "Blue" },
                        { color: "#76B900", label: "Green" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.color}
                        type="button"
                        onClick={() =>
                          void updateSettings({
                            appearance: {
                              ...settings.appearance,
                              accentColor: opt.color as AccentColor,
                            },
                          })
                        }
                        className={`min-h-[52px] rounded-xl border-2 px-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer ${
                          settings.appearance.accentColor === opt.color
                            ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                            : "border-[var(--border-hairline)]"
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: opt.color }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-secondary)] mb-1.5">
                    {t("settings.appearance.fontScale")}
                  </label>
                  <select
                    value={settings.appearance.fontSizeScale}
                    onChange={(e) =>
                      void updateSettings({
                        appearance: {
                          ...settings.appearance,
                          fontSizeScale: Number(e.target.value) as FontScale,
                        },
                      })
                    }
                    className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--text-primary)]"
                  >
                    <option value={100}>100%</option>
                    <option value={125}>125%</option>
                    <option value={150}>150%</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <label className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 flex items-center justify-between cursor-pointer">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {t("settings.appearance.touchNumpad")}
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.appearance.touchNumpad}
                      onChange={(e) =>
                        void updateSettings({
                          appearance: {
                            ...settings.appearance,
                            touchNumpad: e.target.checked,
                          },
                        })
                      }
                      className="h-5 w-5 accent-[var(--accent)]"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-5">
              <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                {t("wizard.modelTitle")}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                {t("wizard.modelSubtitle")}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(["fast", "quality", "vision"] as ModelProfileId[]).map((mode) => {
                  const selected = settings.ai.defaultMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        void updateSettings({
                          ai: { ...settings.ai, defaultMode: mode },
                        })
                      }
                      className={`min-h-[84px] rounded-2xl border-2 p-4 text-left cursor-pointer ${
                        selected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
                      }`}
                    >
                      <div className="font-display text-lg font-bold text-[var(--text-primary)]">
                        {t(`models.${mode}`)}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] mt-1">
                        {mode === "fast"
                          ? "Nemotron Bolt · <2s"
                          : mode === "quality"
                            ? "Nemotron 30B · Deep"
                            : "Nemotron VL · Photos"}
                      </div>
                    </button>
                  );
                })}
              </div>

              <label className="min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 flex items-center justify-between cursor-pointer">
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("settings.ai.autoEscalation")}
                </span>
                <input
                  type="checkbox"
                  checked={settings.ai.autoEscalation}
                  onChange={(e) =>
                    void updateSettings({
                      ai: { ...settings.ai, autoEscalation: e.target.checked },
                    })
                  }
                  className="h-5 w-5 accent-[var(--accent)]"
                />
              </label>
            </div>
          )}

          {step === 7 && (
            <div className="space-y-5">
              <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                {t("wizard.summaryTitle")}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                {t("wizard.summarySubtitle")}
              </p>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-hairline)] text-sm">
                <div className="px-4 py-3 flex justify-between">
                  <span className="text-[var(--text-muted)]">{t("settings.general.language")}</span>
                  <span className="font-semibold uppercase">{settings.general.language}</span>
                </div>
                <div className="px-4 py-3 flex justify-between">
                  <span className="text-[var(--text-muted)]">{t("wizard.detectedMachines")}</span>
                  <span className="font-mono-tabular font-semibold">
                    {machines.join(", ") || "TBA, TUB"}
                  </span>
                </div>
                <div className="px-4 py-3 flex justify-between">
                  <span className="text-[var(--text-muted)]">{t("settings.calculation.unitsSystem")}</span>
                  <span className="font-semibold">{settings.calculation.unitsSystem}</span>
                </div>
                <div className="px-4 py-3 flex justify-between">
                  <span className="text-[var(--text-muted)]">{t("settings.ai.defaultMode")}</span>
                  <span className="font-semibold">{t(`models.${settings.ai.defaultMode}`)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Wizard Navigation Footer */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-[var(--border-hairline)]">
            <div className="flex items-center gap-2">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => goStep(step - 1)}
                  className="min-h-[52px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-5 font-semibold text-sm text-[var(--text-primary)] cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>{t("common.back")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void finishWizard()}
                className="min-h-[52px] rounded-xl px-4 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {t("common.skip")}
              </button>
            </div>

            {step < TOTAL_STEPS ? (
              <button
                type="button"
                onClick={() => {
                  if (step === 2) void reindexData();
                  goStep(step + 1);
                }}
                className="min-h-[52px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-6 font-bold text-sm text-[var(--accent-fg)] cursor-pointer"
              >
                <span>{t("common.next")}</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void finishWizard()}
                className="min-h-[52px] inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-6 font-bold text-sm text-[var(--accent-fg)] cursor-pointer"
              >
                <Check className="h-5 w-5" />
                <span>{t("common.start")}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
