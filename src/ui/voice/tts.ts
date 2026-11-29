import { apiFetch } from "../../core/api";
import type { AppLanguage, TtsEngineMode } from "../../core/types";
import {
  buildVoiceOptionsForLanguage,
  findCuratedPreset,
  resolveVoiceSynthesisConfig,
  type VoiceSelectOption,
} from "../../core/voices";

const UNIT_SPOKEN_MAP: Record<AppLanguage, Record<string, string>> = {
  en: {
    mm: "millimeters",
    cm: "centimeters",
    m: "meters",
    in: "inches",
    s: "seconds",
    min: "minutes",
    h: "hours",
    kg: "kilograms",
    "kg/h": "kilograms per hour",
    "m/min": "meters per minute",
    "ft/min": "feet per minute",
    bar: "bar",
    psi: "PSI",
    "°C": "degrees Celsius",
    "°F": "degrees Fahrenheit",
    pcs: "pieces",
  },
  de: {
    mm: "Millimeter",
    cm: "Zentimeter",
    m: "Meter",
    in: "Zoll",
    s: "Sekunden",
    min: "Minuten",
    h: "Stunden",
    kg: "Kilogramm",
    "kg/h": "Kilogramm pro Stunde",
    "m/min": "Meter pro Minute",
    "ft/min": "Fuß pro Minute",
    bar: "Bar",
    psi: "PSI",
    "°C": "Grad Celsius",
    "°F": "Grad Fahrenheit",
    pcs: "Stück",
  },
  pl: {
    mm: "milimetry",
    cm: "centymetry",
    m: "metry",
    in: "cale",
    s: "sekundy",
    min: "minuty",
    h: "godziny",
    kg: "kilogramy",
    "kg/h": "kilogramy na godzinę",
    "m/min": "metry na minutę",
    "ft/min": "stopy na minutę",
    bar: "bar",
    psi: "PSI",
    "°C": "stopnie Celsjusza",
    "°F": "stopnie Fahrenheita",
    pcs: "sztuk",
  },
};

export function formatTextForSpeech(text: string, lang: AppLanguage): string {
  let out = text.replace(/[#*_`]/g, "").trim();

  // Format decimal separators naturally for DE/PL ("3,5") vs EN ("3.5")
  if (lang === "de" || lang === "pl") {
    out = out.replace(/(\d+)\.(\d+)/g, "$1,$2");
  } else {
    out = out.replace(/(\d+),(\d+)/g, "$1.$2");
  }

  // Expand unit abbreviations into spoken words
  const unitMap = UNIT_SPOKEN_MAP[lang] ?? UNIT_SPOKEN_MAP.en;
  for (const [abbr, spokenWord] of Object.entries(unitMap)) {
    const escaped = abbr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(\\d)\\s*${escaped}\\b`, "g");
    out = out.replace(regex, `$1 ${spokenWord}`);
  }
  return out;
}

export function listVoicesForLanguage(lang: AppLanguage): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const all = window.speechSynthesis.getVoices();
  const prefix = lang.toLowerCase();
  return all.filter((v) => v.lang.toLowerCase().startsWith(prefix));
}

export function listVoiceOptionsForLanguage(
  lang: AppLanguage,
  uiLang: AppLanguage = lang
): VoiceSelectOption[] {
  const sysVoices =
    typeof window !== "undefined" && "speechSynthesis" in window
      ? window.speechSynthesis.getVoices()
      : [];
  return buildVoiceOptionsForLanguage(lang, uiLang, sysVoices);
}

export function pickBestVoice(
  lang: AppLanguage,
  preferredVoiceName?: string
): SpeechSynthesisVoice | null {
  const sysVoices =
    typeof window !== "undefined" && "speechSynthesis" in window
      ? window.speechSynthesis.getVoices()
      : [];
  return resolveVoiceSynthesisConfig(lang, preferredVoiceName, sysVoices).systemVoice;
}

let activeAudioEl: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl = null;
  }
}

export async function speakText(options: {
  text: string;
  lang: AppLanguage;
  engine: TtsEngineMode;
  preferredVoice?: string;
  rate?: number;
  volume?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onMissingVoice?: (lang: AppLanguage) => void;
}): Promise<void> {
  stopSpeaking();
  const prepared = formatTextForSpeech(options.text, options.lang);
  if (!prepared) {
    options.onEnd?.();
    return;
  }

  if (options.engine === "piper") {
    try {
      const res = await apiFetch("/api/cmd/voice/offline-tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: prepared,
          lang: options.lang,
          voice: options.preferredVoice || undefined,
        }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.volume = options.volume ?? 1;
        audio.playbackRate = options.rate ?? 1;
        activeAudioEl = audio;
        audio.onplay = () => options.onStart?.();
        audio.onended = () => {
          URL.revokeObjectURL(url);
          activeAudioEl = null;
          options.onEnd?.();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          activeAudioEl = null;
          options.onEnd?.();
        };
        await audio.play();
        return;
      }
    } catch {
      // Fallback to system synthesis if Piper is not installed
    }
  }

  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    options.onMissingVoice?.(options.lang);
    options.onEnd?.();
    return;
  }

  const allSystemVoices = window.speechSynthesis.getVoices();
  const resolved = resolveVoiceSynthesisConfig(
    options.lang,
    options.preferredVoice,
    allSystemVoices
  );
  const preset = findCuratedPreset(options.lang, options.preferredVoice);
  if (!resolved.systemVoice && allSystemVoices.length > 0 && !preset) {
    options.onMissingVoice?.(options.lang);
  }

  const utter = new SpeechSynthesisUtterance(prepared);
  utter.lang = resolved.locale;
  if (resolved.systemVoice) utter.voice = resolved.systemVoice;
  utter.pitch = resolved.pitch;
  utter.rate = Math.max(0.5, Math.min(2.0, (options.rate ?? 1.0) * resolved.rateFactor));
  utter.volume = options.volume ?? 1.0;

  utter.onstart = () => options.onStart?.();
  utter.onend = () => options.onEnd?.();
  utter.onerror = () => options.onEnd?.();

  window.speechSynthesis.speak(utter);
}
