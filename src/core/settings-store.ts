import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AppLanguage, AppSettings, VoiceLanguage } from "./types.ts";
import { logger } from "./logger.ts";

/**
 * Public, updates-only repository. The application source stays private;
 * only release assets and latest.json are published here so the shipped app
 * can check for updates without shipping any GitHub credentials.
 */
export const DEFAULT_UPDATE_MANIFEST_URL =
  "https://github.com/AMT-Entertainment/operator-assistant-updates";

export function getAppDataDir(): string {
  const custom = process.env.OPERATOR_APPDATA_DIR;
  if (custom) {
    fs.mkdirSync(custom, { recursive: true });
    return custom;
  }
  // Use workspace .appdata when writable in container/dev, otherwise OS AppData
  const localAppData = path.resolve(process.cwd(), ".appdata");
  try {
    fs.mkdirSync(localAppData, { recursive: true });
    return localAppData;
  } catch {
    const fallback = path.join(os.homedir(), ".operator-assistant");
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

export function getDefaultDataFolder(): string {
  const bundled = process.env.MEXPOL_SAMPLE_DATA_DIR;
  if (bundled && fs.existsSync(bundled)) {
    return path.resolve(bundled);
  }
  return path.resolve(process.cwd(), "data-sample");
}

export function languageToVoiceLocale(lang: AppLanguage): VoiceLanguage {
  if (lang === "de") return "de-DE";
  if (lang === "pl") return "pl-PL";
  return "en-US";
}

export function createDefaultSettings(): AppSettings {
  return {
    setupCompleted: false,
    general: {
      language: "en",
      launchOnStartup: false,
      kioskFullscreen: false,
      autoUpdateCheck: true,
      updateManifestUrl: DEFAULT_UPDATE_MANIFEST_URL,
    },
    ai: {
      defaultMode: "fast",
      autoEscalation: true,
      temperatureByProfile: {
        fast: 0.1,
        quality: 0.15,
        vision: 0.1,
      },
      maxTokens: 1200,
      timeoutSec: 30,
      streaming: true,
      answerLength: "short",
      showFormulaAndSource: true,
      shopFloorNotes: "",
    },
    voice: {
      sttEngine: "auto",
      ttsEngine: "system",
      voiceLanguage: "en-US",
      voicesByLang: {
        de: "",
        pl: "",
        en: "",
      },
      speed: 1.0,
      volume: 1.0,
      interactionMode: "toggle",
      hotkey: "Space",
      autoSendSilenceSec: 0,
      spokenOutput: "summary",
      bargeIn: true,
      earconsEnabled: true,
      micDeviceId: "default",
      speakerDeviceId: "default",
    },
    data: {
      dataFolderPath: getDefaultDataFolder(),
      includePatterns: "*.json,*.csv,*.xlsx,*.md,*.txt,*.pdf",
      excludePatterns: "node_modules/**,.git/**,~*",
      watchForChanges: true,
      maxFileSizeMb: 25,
      ocrScannedPdfs: false,
      externalDbEnabled: false,
      externalDbType: "sqlite",
      externalDbPathOrUri: "",
    },
    calculation: {
      defaultMachine: "ALL",
      unitsSystem: "metric",
      decimals: 2,
      decimalSeparator: "auto",
      dateFormat: "DD.MM.YYYY",
      safetyLimitWarnings: true,
      confirmCriticalResults: true,
      disabledFormulas: [],
    },
    appearance: {
      theme: "dark",
      accentColor: "#FF7A1A",
      fontSizeScale: 100,
      highContrast: false,
      reduceMotion: false,
      motionMode: "full",
      gloveMode: true,
      talkButtonSizePx: 180,
      touchNumpad: true,
      density: "comfortable",
    },
    privacy: {
      saveHistory: true,
      retentionDays: 90,
      anonymizeLogs: false,
      disableImageUpload: false,
    },
    shortcuts: {
      talkToggle: "Space",
      newChat: "Ctrl+N",
      cancelGeneration: "Escape",
      focusInput: "Ctrl+L",
      openDataBrowser: "Ctrl+D",
      openSettings: "Ctrl+,",
    },
    network: {
      proxyUrl: "",
      offlineMode: false,
    },
    advanced: {
      logLevel: "info",
      devToolsHint: false,
    },
  };
}

function deepMerge<T extends Record<string, unknown>>(base: T, patch: Partial<T>): T {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      typeof out[key] === "object" &&
      out[key] !== null &&
      !Array.isArray(out[key])
    ) {
      out[key] = deepMerge(
        out[key] as Record<string, unknown>,
        value as Record<string, unknown>
      );
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out as T;
}

export class SettingsStore {
  private filePath: string;
  private settings: AppSettings;

  constructor() {
    this.filePath = path.join(getAppDataDir(), "settings.json");
    this.settings = this.load();
  }

  private load(): AppSettings {
    const defaults = createDefaultSettings();
    try {
      if (!fs.existsSync(this.filePath)) {
        this.saveToDisk(defaults);
        return defaults;
      }
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      const merged = deepMerge(
        defaults as unknown as Record<string, unknown>,
        parsed as unknown as Record<string, unknown>
      ) as unknown as AppSettings;
      // Ensure data folder exists; fallback to sample data if configured folder vanished
      if (!merged.data.dataFolderPath || !fs.existsSync(merged.data.dataFolderPath)) {
        merged.data.dataFolderPath = getDefaultDataFolder();
      }
      logger.setConfig(merged.advanced.logLevel, merged.privacy.anonymizeLogs);
      return merged;
    } catch (err) {
      logger.warn("SettingsStore", "Failed to read settings.json; using defaults", {
        error: String(err),
      });
      return defaults;
    }
  }

  private saveToDisk(data: AppSettings): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), "utf8");
  }

  getAll(): AppSettings {
    return this.settings;
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this.settings = deepMerge(
      this.settings as unknown as Record<string, unknown>,
      patch as unknown as Record<string, unknown>
    ) as unknown as AppSettings;
    logger.setConfig(this.settings.advanced.logLevel, this.settings.privacy.anonymizeLogs);
    this.saveToDisk(this.settings);
    return this.settings;
  }

  /**
   * Language choices are preserved by every non-factory reset so that resetting
   * settings never switches the interface or voice back to English unexpectedly.
   */
  private preserveLanguagePrefs(next: AppSettings, previous: AppSettings): AppSettings {
    next.general.language = previous.general.language;
    next.voice.voiceLanguage = previous.voice.voiceLanguage;
    next.voice.voicesByLang = { ...previous.voice.voicesByLang };
    return next;
  }

  resetSection(section: keyof AppSettings): AppSettings {
    const defaults = createDefaultSettings();
    const previous = this.settings;
    const next = { ...previous, [section]: defaults[section] };
    this.settings = this.preserveLanguagePrefs(next, previous);
    logger.setConfig(this.settings.advanced.logLevel, this.settings.privacy.anonymizeLogs);
    this.saveToDisk(this.settings);
    return this.settings;
  }

  /** Reset settings only: keeps language preferences, setup state, chats, and favorites. */
  resetSettingsPreservingLanguage(): AppSettings {
    const previous = this.settings;
    const next = createDefaultSettings();
    next.setupCompleted = previous.setupCompleted;
    this.settings = this.preserveLanguagePrefs(next, previous);
    logger.setConfig(this.settings.advanced.logLevel, this.settings.privacy.anonymizeLogs);
    this.saveToDisk(this.settings);
    return this.settings;
  }

  /** Full factory reset: every setting, including language, goes back to defaults. */
  resetAll(): AppSettings {
    this.settings = createDefaultSettings();
    logger.setConfig(this.settings.advanced.logLevel, this.settings.privacy.anonymizeLogs);
    this.saveToDisk(this.settings);
    return this.settings;
  }
}
