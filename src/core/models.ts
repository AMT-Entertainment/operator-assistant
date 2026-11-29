/**
 * NVIDIA NIM Model Profiles (build.nvidia.com)
 *
 * Verified against live GET https://integrate.api.nvidia.com/v1/models.
 * Edit these constants if NVIDIA updates or retires model identifiers.
 */
export type ModelProfileId = "fast" | "quality" | "vision";

export interface ModelProfileConfig {
  id: ModelProfileId;
  modelId: string;
  fallbackModelIds: string[];
  labelKey: string;
  supportsVision: boolean;
  supportsToolCalling: boolean;
  supportsJsonMode: boolean;
  defaultTemperature: number;
  defaultMaxTokens: number;
}

export const NIM_BASE_URL = "https://integrate.api.nvidia.com/v1";

export const MODEL_PROFILES: Record<ModelProfileId, ModelProfileConfig> = {
  fast: {
    id: "fast",
    // "Nemotron Bolt" — low-latency instruction & tool-calling model
    modelId: "nvidia/nemotron-3.5-bolt-e4b",
    fallbackModelIds: [
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "google/gemma-3-4b-it",
    ],
    labelKey: "models.fast",
    supportsVision: false,
    supportsToolCalling: true,
    supportsJsonMode: true,
    defaultTemperature: 0.1,
    defaultMaxTokens: 1024,
  },
  quality: {
    id: "quality",
    // Larger NIM instruct model for multi-step machine diagnostics & calculations
    modelId: "nvidia/nemotron-3.5-lightning-30b-a3b",
    fallbackModelIds: [
      "nvidia/nemotron-3-ultra-550b-a55b",
      "google/gemma-3-12b-it",
    ],
    labelKey: "models.quality",
    supportsVision: false,
    supportsToolCalling: true,
    supportsJsonMode: true,
    defaultTemperature: 0.15,
    defaultMaxTokens: 2048,
  },
  vision: {
    id: "vision",
    // NIM multimodal vision-language model for shop-floor photos, gauges, labels & drawings
    modelId: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    fallbackModelIds: [
      "nvidia/cosmos-reason2-8b",
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    ],
    labelKey: "models.vision",
    supportsVision: true,
    supportsToolCalling: true,
    supportsJsonMode: false,
    defaultTemperature: 0.1,
    defaultMaxTokens: 1536,
  },
};

export interface ModelAvailabilityState {
  checkedAt: string | null;
  reachable: boolean;
  availableCount: number;
  profiles: Record<
    ModelProfileId,
    {
      configuredId: string;
      activeId: string;
      exists: boolean;
      usingFallback: boolean;
      warning?: string;
    }
  >;
}

export type ApiKeyStatus = "missing" | "checking" | "valid" | "invalid" | "unverified";

