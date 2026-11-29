import type { ModelProfileId } from "./models.ts";

export type AppLanguage = "de" | "pl" | "en";
export type VoiceLanguage = "de-DE" | "pl-PL" | "en-US";
export type ThemeMode = "auto" | "light" | "dark" | "blue" | "high-contrast";
export type AccentColor = "#FF7A1A" | "#2563EB" | "#76B900";
export type MotionMode = "full" | "reduced" | "off";
export type FontScale = 100 | 125 | 150;
export type DensityMode = "comfortable" | "compact";
export type SttEngineMode = "auto" | "browser" | "offline";
export type TtsEngineMode = "system" | "piper";
export type TalkInteractionMode = "toggle" | "hold" | "handsfree";
export type SpokenOutputMode = "summary" | "full" | "off";
export type AnswerLength = "short" | "normal" | "detailed";
export type LogLevel = "info" | "warn" | "error" | "debug";

export interface FormulaInputSpec {
  id: string;
  unit: string;
  min: number;
  max: number;
  default?: number;
}

export interface FormulaDefinition {
  name: string;
  machine?: string;
  sourcePath?: string;
  description: Record<AppLanguage, string>;
  inputs: FormulaInputSpec[];
  expression: string;
  output_unit: string;
  enabled?: boolean;
}

export interface CalculationResultData {
  value: number;
  unit: string;
  formula: string;
  formulaName?: string;
  machine: string;
  inputs: Array<{ id: string; value: number; unit: string }>;
  sources: string[];
}

export interface AnswerWarning {
  level: "info" | "warn" | "critical";
  text: string;
}

export interface MissingInputField {
  id: string;
  label: string;
  unit: string;
}

export interface StructuredAssistantResponse {
  lang: AppLanguage;
  display: string;
  spoken: string;
  result: CalculationResultData | null;
  warnings: AnswerWarning[];
  needs_input: MissingInputField[];
}

export interface ToolTraceItem {
  name: string;
  args: Record<string, unknown>;
  status: "running" | "done" | "error";
  summary?: string;
}

export interface ChatMessageRecord {
  id: string;
  sessionId: string;
  role: "user" | "assistant";
  text: string;
  imageDataUrl?: string;
  structured?: StructuredAssistantResponse | null;
  toolTraces?: ToolTraceItem[];
  modelUsed?: string;
  createdAt: string;
}

export interface ChatSessionRecord {
  id: string;
  title: string;
  machine: string;
  createdAt: string;
  updatedAt: string;
}

export interface FavoriteCalculationRecord {
  id: string;
  title: string;
  machine: string;
  result: CalculationResultData;
  createdAt: string;
}

export interface WrongAnswerReport {
  id: string;
  sessionId: string;
  messageId: string;
  question: string;
  answer: string;
  reason: string;
  createdAt: string;
}

export interface AppSettings {
  setupCompleted: boolean;
  general: {
    language: AppLanguage;
    launchOnStartup: boolean;
    kioskFullscreen: boolean;
    autoUpdateCheck: boolean;
    updateManifestUrl: string;
  };
  ai: {
    defaultMode: ModelProfileId;
    autoEscalation: boolean;
    temperatureByProfile: Record<ModelProfileId, number>;
    maxTokens: number;
    timeoutSec: number;
    streaming: boolean;
    answerLength: AnswerLength;
    showFormulaAndSource: boolean;
    shopFloorNotes: string;
  };
  voice: {
    sttEngine: SttEngineMode;
    ttsEngine: TtsEngineMode;
    voiceLanguage: VoiceLanguage;
    voicesByLang: Record<AppLanguage, string>;
    speed: number;
    volume: number;
    interactionMode: TalkInteractionMode;
    hotkey: string;
    autoSendSilenceSec: number; // 0 = disabled
    spokenOutput: SpokenOutputMode;
    bargeIn: boolean;
    earconsEnabled: boolean;
    micDeviceId: string;
    speakerDeviceId: string;
  };
  data: {
    dataFolderPath: string;
    includePatterns: string;
    excludePatterns: string;
    watchForChanges: boolean;
    maxFileSizeMb: number;
    ocrScannedPdfs: boolean;
    externalDbEnabled: boolean;
    externalDbType: "sqlite" | "mssql" | "postgres";
    externalDbPathOrUri: string;
  };
  calculation: {
    defaultMachine: string;
    unitsSystem: "metric" | "imperial";
    decimals: number;
    decimalSeparator: "auto" | "." | ",";
    dateFormat: "DD.MM.YYYY" | "YYYY-MM-DD" | "MM/DD/YYYY";
    safetyLimitWarnings: boolean;
    confirmCriticalResults: boolean;
    disabledFormulas: string[];
  };
  appearance: {
    theme: ThemeMode;
    accentColor: AccentColor;
    fontSizeScale: FontScale;
    highContrast: boolean;
    reduceMotion: boolean;
    motionMode: MotionMode;
    gloveMode: boolean;
    talkButtonSizePx: number;
    touchNumpad: boolean;
    density: DensityMode;
  };
  privacy: {
    saveHistory: boolean;
    retentionDays: number;
    anonymizeLogs: boolean;
    disableImageUpload: boolean;
  };
  shortcuts: {
    talkToggle: string;
    newChat: string;
    cancelGeneration: string;
    focusInput: string;
    openDataBrowser: string;
    openSettings: string;
  };
  network: {
    proxyUrl: string;
    offlineMode: boolean;
  };
  advanced: {
    logLevel: LogLevel;
    devToolsHint: boolean;
  };
}

export interface IndexStatusInfo {
  dataFolderPath: string;
  fileCount: number;
  chunkCount: number;
  machines: string[];
  lastIndexedAt: string | null;
  indexing: boolean;
  watching: boolean;
  error?: string;
}

export interface FileTreeNode {
  name: string;
  relativePath: string;
  kind: "dir" | "file";
  machine?: string;
  ext?: string;
  sizeBytes?: number;
  modifiedAt?: string;
  children?: FileTreeNode[];
}

export interface MachineSpecSummary {
  machine: string;
  fullName: string;
  manufacturer: string;
  limits: Record<string, { min: number; max: number; recommended?: number }>;
  safety: Record<string, string | number>;
}

