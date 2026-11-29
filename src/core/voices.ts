import type { AppLanguage } from "./types.ts";

export interface VoicePresetDefinition {
  id: string;
  name: string;
  lang: AppLanguage;
  locale: string;
  gender: "female" | "male";
  styleLabel: Record<AppLanguage, string>;
  pitch: number;
  rateFactor: number;
  piperModel?: string;
}

export interface SystemVoiceInfo {
  name: string;
  lang: string;
  localService?: boolean;
}

export interface VoiceSelectOption {
  id: string;
  name: string;
  locale: string;
  source: "system" | "preset";
  label: string;
  pitch: number;
  rateFactor: number;
}

export const CURATED_VOICES: Record<AppLanguage, VoicePresetDefinition[]> = {
  pl: [
    {
      id: "Zosia",
      name: "Zosia",
      lang: "pl",
      locale: "pl-PL",
      gender: "female",
      styleLabel: {
        en: "Clear female · Shop floor",
        de: "Klar weiblich · Werkhalle",
        pl: "Wyraźny żeński · Hala",
      },
      pitch: 1.06,
      rateFactor: 1.0,
      piperModel: "pl_PL-gosia-medium.onnx",
    },
    {
      id: "Jacek",
      name: "Jacek",
      lang: "pl",
      locale: "pl-PL",
      gender: "male",
      styleLabel: {
        en: "Deep male · Operator",
        de: "Tief männlich · Bediener",
        pl: "Niski męski · Operator",
      },
      pitch: 0.86,
      rateFactor: 0.98,
      piperModel: "pl_PL-darkman-medium.onnx",
    },
    {
      id: "Gosia",
      name: "Gosia",
      lang: "pl",
      locale: "pl-PL",
      gender: "female",
      styleLabel: {
        en: "Warm female · Neural",
        de: "Warm weiblich · Neural",
        pl: "Ciepły żeński · Neural",
      },
      pitch: 1.03,
      rateFactor: 0.99,
      piperModel: "pl_PL-gosia-medium.onnx",
    },
    {
      id: "Paulina",
      name: "Paulina",
      lang: "pl",
      locale: "pl-PL",
      gender: "female",
      styleLabel: {
        en: "Standard female · Windows",
        de: "Standard weiblich · Windows",
        pl: "Standardowy żeński · Windows",
      },
      pitch: 1.04,
      rateFactor: 1.0,
    },
    {
      id: "Krzysztof",
      name: "Krzysztof",
      lang: "pl",
      locale: "pl-PL",
      gender: "male",
      styleLabel: {
        en: "Calm male · Technical",
        de: "Ruhig männlich · Technik",
        pl: "Spokojny męski · Techniczny",
      },
      pitch: 0.82,
      rateFactor: 0.96,
    },
    {
      id: "Maja",
      name: "Maja",
      lang: "pl",
      locale: "pl-PL",
      gender: "female",
      styleLabel: {
        en: "Crisp female · Fast",
        de: "Präzise weiblich · Schnell",
        pl: "Wyrazisty żeński · Szybki",
      },
      pitch: 1.08,
      rateFactor: 1.03,
    },
    {
      id: "Marek",
      name: "Marek",
      lang: "pl",
      locale: "pl-PL",
      gender: "male",
      styleLabel: {
        en: "Neutral male · Clear",
        de: "Neutral männlich · Klar",
        pl: "Neutralny męski · Wyraźny",
      },
      pitch: 0.91,
      rateFactor: 1.01,
    },
    {
      id: "Agnieszka",
      name: "Agnieszka",
      lang: "pl",
      locale: "pl-PL",
      gender: "female",
      styleLabel: {
        en: "Balanced female · Studio",
        de: "Ausgewogen weiblich · Studio",
        pl: "Zbalansowany żeński · Studio",
      },
      pitch: 1.01,
      rateFactor: 0.98,
    },
  ],
  de: [
    {
      id: "Katja",
      name: "Katja",
      lang: "de",
      locale: "de-DE",
      gender: "female",
      styleLabel: {
        en: "Clear female · Shop floor",
        de: "Klar weiblich · Werkhalle",
        pl: "Wyraźny żeński · Hala",
      },
      pitch: 1.05,
      rateFactor: 1.0,
    },
    {
      id: "Conrad",
      name: "Conrad",
      lang: "de",
      locale: "de-DE",
      gender: "male",
      styleLabel: {
        en: "Deep male · Operator",
        de: "Tief männlich · Bediener",
        pl: "Niski męski · Operator",
      },
      pitch: 0.86,
      rateFactor: 0.98,
      piperModel: "de_DE-thorsten-medium.onnx",
    },
    {
      id: "Hedda",
      name: "Hedda",
      lang: "de",
      locale: "de-DE",
      gender: "female",
      styleLabel: {
        en: "Standard female · Windows",
        de: "Standard weiblich · Windows",
      pl: "Standardowy żeński · Windows",
      },
      pitch: 1.03,
      rateFactor: 1.0,
    },
    {
      id: "Stefan",
      name: "Stefan",
      lang: "de",
      locale: "de-DE",
      gender: "male",
      styleLabel: {
        en: "Technical male · Standard",
        de: "Technisch männlich · Standard",
        pl: "Techniczny męski · Standard",
      },
      pitch: 0.9,
      rateFactor: 1.01,
    },
    {
      id: "Killian",
      name: "Killian",
      lang: "de",
      locale: "de-DE",
      gender: "male",
      styleLabel: {
        en: "Crisp male · Fast",
        de: "Präzise männlich · Schnell",
        pl: "Wyrazisty męski · Szybki",
      },
      pitch: 0.94,
      rateFactor: 1.03,
    },
    {
      id: "Amala",
      name: "Amala",
      lang: "de",
      locale: "de-DE",
      gender: "female",
      styleLabel: {
        en: "Calm female · Neutral",
        de: "Ruhig weiblich · Neutral",
        pl: "Spokojny żeński · Neutralny",
      },
      pitch: 1.0,
      rateFactor: 0.97,
    },
  ],
  en: [
    {
      id: "Jenny",
      name: "Jenny",
      lang: "en",
      locale: "en-US",
      gender: "female",
      styleLabel: {
        en: "Clear female · Shop floor",
        de: "Klar weiblich · Werkhalle",
        pl: "Wyraźny żeński · Hala",
      },
      pitch: 1.05,
      rateFactor: 1.0,
      piperModel: "en_US-lessac-medium.onnx",
    },
    {
      id: "Guy",
      name: "Guy",
      lang: "en",
      locale: "en-US",
      gender: "male",
      styleLabel: {
        en: "Deep male · Operator",
        de: "Tief männlich · Bediener",
        pl: "Niski męski · Operator",
      },
      pitch: 0.87,
      rateFactor: 0.99,
    },
    {
      id: "Aria",
      name: "Aria",
      lang: "en",
      locale: "en-US",
      gender: "female",
      styleLabel: {
        en: "Natural female · Neural",
        de: "Natürlich weiblich · Neural",
        pl: "Naturalny żeński · Neural",
      },
      pitch: 1.08,
      rateFactor: 1.01,
    },
    {
      id: "David",
      name: "David",
      lang: "en",
      locale: "en-US",
      gender: "male",
      styleLabel: {
        en: "Standard male · Windows",
        de: "Standard männlich · Windows",
        pl: "Standardowy męski · Windows",
      },
      pitch: 0.89,
      rateFactor: 1.0,
    },
    {
      id: "Zira",
      name: "Zira",
      lang: "en",
      locale: "en-US",
      gender: "female",
      styleLabel: {
        en: "Crisp female · Fast",
        de: "Präzise weiblich · Schnell",
        pl: "Wyrazisty żeński · Szybki",
      },
      pitch: 1.03,
      rateFactor: 1.03,
    },
    {
      id: "Sonia",
      name: "Sonia",
      lang: "en",
      locale: "en-GB",
      gender: "female",
      styleLabel: {
        en: "Clear UK female",
        de: "Klar UK weiblich",
        pl: "Wyraźny UK żeński",
      },
      pitch: 1.06,
      rateFactor: 1.0,
    },
    {
      id: "Ryan",
      name: "Ryan",
      lang: "en",
      locale: "en-GB",
      gender: "male",
      styleLabel: {
        en: "Crisp UK male",
        de: "Präzise UK männlich",
        pl: "Wyrazisty UK męski",
      },
      pitch: 0.9,
      rateFactor: 1.01,
    },
  ],
};

export function findCuratedPreset(
  lang: AppLanguage,
  voiceIdOrName?: string
): VoicePresetDefinition | undefined {
  if (!voiceIdOrName) return undefined;
  const target = voiceIdOrName.trim().toLowerCase();
  const list = CURATED_VOICES[lang] ?? [];
  return (
    list.find((p) => p.id.toLowerCase() === target) ??
    list.find((p) => target.includes(p.name.toLowerCase()))
  );
}

export function buildVoiceOptionsForLanguage(
  lang: AppLanguage,
  uiLang: AppLanguage,
  systemVoices: SystemVoiceInfo[]
): VoiceSelectOption[] {
  const prefix = lang.toLowerCase();
  const matchingSystem = systemVoices
    .filter((v) => v.lang.toLowerCase().startsWith(prefix))
    .sort((a, b) => Number(Boolean(b.localService)) - Number(Boolean(a.localService)));

  const options: VoiceSelectOption[] = [];
  const seenNames = new Set<string>();

  for (const sys of matchingSystem) {
    const matchedPreset = findCuratedPreset(lang, sys.name);
    seenNames.add(sys.name.toLowerCase());
    if (matchedPreset) {
      seenNames.add(matchedPreset.name.toLowerCase());
    }
    options.push({
      id: sys.name,
      name: sys.name,
      locale: sys.lang,
      source: "system",
      label: `${sys.name} (${sys.lang})`,
      pitch: matchedPreset?.pitch ?? 1.0,
      rateFactor: matchedPreset?.rateFactor ?? 1.0,
    });
  }

  for (const preset of CURATED_VOICES[lang] ?? []) {
    if (seenNames.has(preset.name.toLowerCase())) continue;
    options.push({
      id: preset.id,
      name: preset.name,
      locale: preset.locale,
      source: "preset",
      label: `${preset.name} (${preset.locale}) — ${preset.styleLabel[uiLang] ?? preset.styleLabel.en}`,
      pitch: preset.pitch,
      rateFactor: preset.rateFactor,
    });
  }

  return options;
}

export function resolveVoiceSynthesisConfig<T extends SystemVoiceInfo>(
  lang: AppLanguage,
  preferredVoiceName: string | undefined,
  systemVoices: T[]
): {
  systemVoice: T | null;
  pitch: number;
  rateFactor: number;
  locale: string;
} {
  const prefix = lang.toLowerCase();
  const candidates = systemVoices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  const preset = findCuratedPreset(lang, preferredVoiceName);

  let matchedSystem: T | null = null;
  if (preferredVoiceName && candidates.length > 0) {
    const lower = preferredVoiceName.toLowerCase();
    matchedSystem =
      candidates.find((v) => v.name.toLowerCase() === lower) ??
      candidates.find((v) => v.name.toLowerCase().includes(lower)) ??
      null;
  }

  if (!matchedSystem && candidates.length > 0) {
    matchedSystem = candidates.find((v) => v.localService) ?? candidates[0];
  }

  return {
    systemVoice: matchedSystem,
    pitch: preset?.pitch ?? 1.0,
    rateFactor: preset?.rateFactor ?? 1.0,
    locale:
      matchedSystem?.lang ??
      preset?.locale ??
      (lang === "de" ? "de-DE" : lang === "pl" ? "pl-PL" : "en-US"),
  };
}
