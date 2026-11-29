import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";
import { logger } from "./logger.ts";
import {
  MODEL_PROFILES,
  NIM_BASE_URL,
  type ApiKeyStatus,
  type ModelAvailabilityState,
  type ModelProfileId,
} from "./models.ts";
import { buildSystemPrompt } from "./prompts.ts";
import { runLocalAssistantQuery } from "./local-assistant.ts";
import { ToolExecutor } from "./tools.ts";
import type {
  AppLanguage,
  AppSettings,
  StructuredAssistantResponse,
  ToolTraceItem,
} from "./types.ts";
import { LLM_TOOL_DEFINITIONS } from "./tools.ts";

export function getNvidiaApiKey(): string {
  const fromEnv = process.env.NVIDIA_API_KEY?.trim();
  if (fromEnv) return fromEnv;

  try {
    const envFile = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envFile)) {
      const parsed = dotenv.parse(fs.readFileSync(envFile, "utf8"));
      if (parsed.NVIDIA_API_KEY?.trim()) {
        return parsed.NVIDIA_API_KEY.trim();
      }
    }
  } catch {
    // ignore .env read errors
  }

  return "";
}

export const StructuredResponseSchema = z.object({
  lang: z.enum(["de", "pl", "en"]).catch("en"),
  display: z.string(),
  spoken: z.string().default(""),
  result: z
    .object({
      value: z.number(),
      unit: z.string().default(""),
      formula: z.string().default(""),
      formulaName: z.string().optional(),
      machine: z.string().default(""),
      inputs: z
        .array(
          z.object({
            id: z.string(),
            value: z.number(),
            unit: z.string().default(""),
          })
        )
        .default([]),
      sources: z.array(z.string()).default([]),
    })
    .nullable()
    .default(null),
  warnings: z
    .array(
      z.object({
        level: z.enum(["info", "warn", "critical"]),
        text: z.string(),
      })
    )
    .default([]),
  needs_input: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        unit: z.string().default(""),
      })
    )
    .default([]),
});

export function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function extractPartialJsonStrings(raw: string): {
  display?: string;
  spoken?: string;
  spokenComplete: boolean;
  lang?: AppLanguage;
} {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "");
  const extractField = (key: string): { value?: string; complete: boolean } => {
    const regex = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)(")?`);
    const m = cleaned.match(regex);
    if (!m) return { complete: false };
    const decoded = m[1]
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
    return { value: decoded, complete: Boolean(m[2]) };
  };

  const langMatch = cleaned.match(/"lang"\s*:\s*"(de|pl|en)"/);
  const disp = extractField("display");
  const spk = extractField("spoken");
  return {
    lang: langMatch ? (langMatch[1] as AppLanguage) : undefined,
    display: disp.value,
    spoken: spk.value,
    spokenComplete: spk.complete,
  };
}

export function parseStructuredResponse(
  rawText: string,
  fallbackLang: AppLanguage
): { ok: true; data: StructuredAssistantResponse } | { ok: false; raw: string } {
  try {
    const candidate = stripCodeFences(rawText);
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    const validated = StructuredResponseSchema.parse({
      ...parsed,
      lang: parsed.lang ?? fallbackLang,
    });
    return { ok: true, data: validated };
  } catch {
    return { ok: false, raw: rawText };
  }
}

export type StreamEvent =
  | { type: "model"; profile: ModelProfileId; modelId: string }
  | { type: "tool"; trace: ToolTraceItem }
  | { type: "partial"; displayDelta?: string; displayFull?: string; spoken?: string; lang?: AppLanguage }
  | { type: "final"; response: StructuredAssistantResponse; toolTraces: ToolTraceItem[]; modelId: string }
  | { type: "error"; code: string; message: string };

export class NimApiError extends Error {
  public readonly code:
    | "AUTH_MISSING"
    | "AUTH_INVALID"
    | "RATE_LIMIT"
    | "OFFLINE"
    | "TIMEOUT"
    | "ABORTED"
    | "API_ERROR";
  public readonly status?: number;

  constructor(
    code:
      | "AUTH_MISSING"
      | "AUTH_INVALID"
      | "RATE_LIMIT"
      | "OFFLINE"
      | "TIMEOUT"
      | "ABORTED"
      | "API_ERROR",
    message: string,
    status?: number
  ) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function hasConfiguredApiKey(apiKey: string | undefined = getNvidiaApiKey()): boolean {
  const trimmed = apiKey?.trim() ?? "";
  return (
    trimmed.length > 0 &&
    trimmed !== "PASTE_KEY_HERE" &&
    !/^PASTE_/i.test(trimmed) &&
    !/^YOUR_/i.test(trimmed) &&
    !/^MY_/i.test(trimmed)
  );
}

export function isApiKeyConfigured(): boolean {
  return hasConfiguredApiKey(getNvidiaApiKey());
}

export class NimLlmClient {
  private modelState: ModelAvailabilityState = {
    checkedAt: null,
    reachable: false,
    availableCount: 0,
    profiles: {
      fast: {
        configuredId: MODEL_PROFILES.fast.modelId,
        activeId: MODEL_PROFILES.fast.modelId,
        exists: true,
        usingFallback: false,
      },
      quality: {
        configuredId: MODEL_PROFILES.quality.modelId,
        activeId: MODEL_PROFILES.quality.modelId,
        exists: true,
        usingFallback: false,
      },
      vision: {
        configuredId: MODEL_PROFILES.vision.modelId,
        activeId: MODEL_PROFILES.vision.modelId,
        exists: true,
        usingFallback: false,
      },
    },
  };

  private keyStatus: ApiKeyStatus;
  private readonly toolExecutor: ToolExecutor;
  private readonly fetchImpl: typeof fetch;
  private readonly apiKeyOverride?: string;

  constructor(
    toolExecutor: ToolExecutor,
    fetchImpl: typeof fetch = fetch,
    apiKeyOverride?: string
  ) {
    this.toolExecutor = toolExecutor;
    this.fetchImpl = fetchImpl;
    this.apiKeyOverride = apiKeyOverride;
    this.keyStatus = hasConfiguredApiKey(this.resolveApiKey()) ? "checking" : "missing";
  }

  private resolveApiKey(): string {
    return this.apiKeyOverride !== undefined ? this.apiKeyOverride : getNvidiaApiKey();
  }

  getModelAvailability(): ModelAvailabilityState {
    return this.modelState;
  }

  getKeyStatus(): ApiKeyStatus {
    return hasConfiguredApiKey(this.resolveApiKey()) ? this.keyStatus : "missing";
  }

  isKeyValid(): boolean {
    return hasConfiguredApiKey(this.resolveApiKey()) && this.keyStatus === "valid";
  }

  async checkModels(timeoutMs = 8000): Promise<ModelAvailabilityState> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const apiKey = this.resolveApiKey();
      const headers: Record<string, string> = { Accept: "application/json" };
      if (hasConfiguredApiKey(apiKey)) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      const res = await this.fetchImpl(`${NIM_BASE_URL}/models`, {
        method: "GET",
        headers,
        signal: controller.signal,
      });
      if (res.status === 401 || res.status === 403) {
        this.keyStatus = "invalid";
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = (await res.json()) as { data?: Array<{ id: string }> };
      const available = new Set((payload.data ?? []).map((m) => m.id));

      const profiles = { ...this.modelState.profiles };
      (Object.keys(MODEL_PROFILES) as ModelProfileId[]).forEach((pid) => {
        const cfg = MODEL_PROFILES[pid];
        if (available.has(cfg.modelId)) {
          profiles[pid] = {
            configuredId: cfg.modelId,
            activeId: cfg.modelId,
            exists: true,
            usingFallback: false,
          };
        } else {
          const fallback = cfg.fallbackModelIds.find((f) => available.has(f));
          if (fallback) {
            profiles[pid] = {
              configuredId: cfg.modelId,
              activeId: fallback,
              exists: false,
              usingFallback: true,
              warning: `Configured model '${cfg.modelId}' not in /v1/models; using fallback '${fallback}'.`,
            };
          } else {
            profiles[pid] = {
              configuredId: cfg.modelId,
              activeId: cfg.modelId,
              exists: false,
              usingFallback: false,
              warning: `Configured model '${cfg.modelId}' was not found on NIM catalog.`,
            };
          }
        }
      });

      this.modelState = {
        checkedAt: new Date().toISOString(),
        reachable: true,
        availableCount: available.size,
        profiles,
      };
      return this.modelState;
    } catch (err) {
      logger.warn("NimLlmClient", "Failed to verify NIM /v1/models", { error: String(err) });
      this.modelState = {
        ...this.modelState,
        checkedAt: new Date().toISOString(),
        reachable: false,
      };
      return this.modelState;
    } finally {
      clearTimeout(timer);
    }
  }

  async verifyApiKey(timeoutMs = 6000): Promise<ApiKeyStatus> {
    const apiKey = this.resolveApiKey();
    if (!hasConfiguredApiKey(apiKey)) {
      this.keyStatus = "missing";
      return this.keyStatus;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const probeModel =
        this.modelState.profiles.fast?.activeId || MODEL_PROFILES.fast.modelId;
      const res = await this.fetchImpl(`${NIM_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: probeModel,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
          stream: false,
        }),
        signal: controller.signal,
      });

      if (res.status === 401 || res.status === 403) {
        this.keyStatus = "invalid";
        return this.keyStatus;
      }
      if (res.ok || res.status === 429) {
        this.keyStatus = "valid";
        return this.keyStatus;
      }
      this.keyStatus = "unverified";
      return this.keyStatus;
    } catch {
      this.keyStatus = "unverified";
      return this.keyStatus;
    } finally {
      clearTimeout(timer);
    }
  }

  async testConnection(): Promise<{
    ok: boolean;
    status: string;
    keyConfigured: boolean;
    keyStatus: ApiKeyStatus;
    keyValid: boolean;
    reachable: boolean;
  }> {
    const keyConfigured = hasConfiguredApiKey(this.resolveApiKey());
    const state = await this.checkModels(6000);
    if (!keyConfigured) {
      this.keyStatus = "missing";
      return {
        ok: false,
        status: "AUTH_MISSING",
        keyConfigured: false,
        keyStatus: "missing",
        keyValid: false,
        reachable: state.reachable,
      };
    }
    const verified = await this.verifyApiKey(6000);
    if (verified === "invalid") {
      return {
        ok: false,
        status: "AUTH_INVALID",
        keyConfigured: true,
        keyStatus: "invalid",
        keyValid: false,
        reachable: state.reachable,
      };
    }
    if (!state.reachable) {
      return {
        ok: false,
        status: "OFFLINE",
        keyConfigured: true,
        keyStatus: verified,
        keyValid: verified === "valid",
        reachable: false,
      };
    }
    return {
      ok: verified === "valid",
      status: verified === "valid" ? "READY" : "UNVERIFIED",
      keyConfigured: true,
      keyStatus: verified,
      keyValid: verified === "valid",
      reachable: true,
    };
  }

  private async fetchWithRetry(
    body: Record<string, unknown>,
    timeoutSec: number,
    externalSignal?: AbortSignal
  ): Promise<Response> {
    const apiKey = this.resolveApiKey();
    if (!hasConfiguredApiKey(apiKey)) {
      this.keyStatus = "missing";
      throw new NimApiError(
        "AUTH_MISSING",
        "NVIDIA API key is not configured. Set NVIDIA_API_KEY in workspace Secrets or .env."
      );
    }

    const maxAttempts = 3;
    let lastError: unknown;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (externalSignal?.aborted) {
        throw new NimApiError("ABORTED", "Request cancelled by operator.");
      }

      const timeoutCtrl = new AbortController();
      const timeoutId = setTimeout(
        () => timeoutCtrl.abort(),
        Math.max(5, timeoutSec) * 1000
      );

      const onExternalAbort = () => timeoutCtrl.abort();
      externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

      try {
        const res = await this.fetchImpl(`${NIM_BASE_URL}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: body.stream ? "text/event-stream" : "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(body),
          signal: timeoutCtrl.signal,
        });

        clearTimeout(timeoutId);
        externalSignal?.removeEventListener("abort", onExternalAbort);

        if (res.status === 401 || res.status === 403) {
          this.keyStatus = "invalid";
          throw new NimApiError(
            "AUTH_INVALID",
            "NVIDIA API key was rejected (401/403). Please contact your shop-floor administrator.",
            res.status
          );
        }

        if (res.status === 429 || res.status >= 500) {
          const waitMs = 600 * Math.pow(2, attempt);
          logger.warn("NimLlmClient", `NIM returned HTTP ${res.status}, retrying in ${waitMs}ms`);
          if (attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }
          throw new NimApiError(
            res.status === 429 ? "RATE_LIMIT" : "API_ERROR",
            res.status === 429
              ? "NVIDIA NIM rate limit reached (429). Please wait a moment and retry."
              : `NVIDIA NIM service error (HTTP ${res.status}).`,
            res.status
          );
        }

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          throw new NimApiError(
            "API_ERROR",
            `NVIDIA NIM request failed (HTTP ${res.status}): ${errText.slice(0, 180)}`,
            res.status
          );
        }

        return res;
      } catch (err) {
        clearTimeout(timeoutId);
        externalSignal?.removeEventListener("abort", onExternalAbort);
        if (err instanceof NimApiError) {
          if (err.code === "AUTH_INVALID" || err.code === "AUTH_MISSING" || err.code === "ABORTED") {
            throw err;
          }
          lastError = err;
        } else if ((err as Error)?.name === "AbortError") {
          if (externalSignal?.aborted) {
            throw new NimApiError("ABORTED", "Request cancelled by operator.");
          }
          throw new NimApiError("TIMEOUT", `Request timed out after ${timeoutSec}s.`);
        } else {
          lastError = new NimApiError(
            "OFFLINE",
            "Cannot reach NVIDIA NIM API. Check shop-floor internet connection."
          );
        }

        if (attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
        }
      }
    }

    throw lastError instanceof NimApiError
      ? lastError
      : new NimApiError("OFFLINE", "Failed to reach NVIDIA NIM API.");
  }

  private async readCompletionResponse(
    res: Response,
    streaming: boolean,
    onPartialText?: (fullText: string) => void
  ): Promise<{
    content: string;
    toolCalls: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  }> {
    if (!streaming) {
      const json = (await res.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{
              id: string;
              type: "function";
              function: { name: string; arguments: string };
            }>;
          };
        }>;
      };
      const msg = json.choices?.[0]?.message;
      return {
        content: msg?.content ?? "",
        toolCalls: msg?.tool_calls ?? [],
      };
    }

    const reader = res.body?.getReader();
    if (!reader) {
      return { content: "", toolCalls: [] };
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let fullContent = "";
    const toolMap = new Map<
      number,
      { id: string; type: "function"; function: { name: string; arguments: string } }
    >();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === "[DONE]") continue;
        try {
          const chunk = JSON.parse(dataStr) as {
            choices?: Array<{
              delta?: {
                content?: string | null;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
          };
          const delta = chunk.choices?.[0]?.delta;
          if (delta?.content) {
            fullContent += delta.content;
            onPartialText?.(fullContent);
          }
          if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const existing = toolMap.get(idx) ?? {
                id: tc.id ?? `call_${idx}`,
                type: "function" as const,
                function: { name: "", arguments: "" },
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.function.name += tc.function.name;
              if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
              toolMap.set(idx, existing);
            }
          }
        } catch {
          // Ignore malformed SSE keepalive frames
        }
      }
    }

    return {
      content: fullContent,
      toolCalls: Array.from(toolMap.values()),
    };
  }

  async runChatTurn(params: {
    userMessage: string;
    imageDataUrl?: string;
    history: Array<{ role: "user" | "assistant"; content: string }>;
    profile: ModelProfileId;
    machine: string;
    settings: AppSettings;
    signal?: AbortSignal;
    onEvent: (ev: StreamEvent) => void;
  }): Promise<void> {
    const { settings, onEvent, signal } = params;

    if (settings.network.offlineMode) {
      const local = runLocalAssistantQuery(this.toolExecutor, {
        userMessage: params.userMessage,
        machine: params.machine,
        settings,
        reason: "offline",
      });
      for (const tr of local.toolTraces) {
        onEvent({ type: "tool", trace: tr });
      }
      onEvent({
        type: "final",
        response: local.response,
        toolTraces: local.toolTraces,
        modelId: "local-mexpol-index",
      });
      return;
    }

    const executeWithProfile = async (activeProfile: ModelProfileId): Promise<boolean> => {
      const cfg = MODEL_PROFILES[activeProfile];
      const activeModelId =
        this.modelState.profiles[activeProfile]?.activeId || cfg.modelId;

      onEvent({ type: "model", profile: activeProfile, modelId: activeModelId });

      const systemPrompt = buildSystemPrompt({
        uiLanguage: settings.general.language,
        activeMachine: params.machine,
        answerLength: settings.ai.answerLength,
        unitsSystem: settings.calculation.unitsSystem,
        shopFloorNotes: settings.ai.shopFloorNotes,
      });

      const userContent: unknown =
        params.imageDataUrl && cfg.supportsVision
          ? [
              { type: "text", text: params.userMessage },
              { type: "image_url", image_url: { url: params.imageDataUrl } },
            ]
          : params.userMessage;

      const messages: Array<Record<string, unknown>> = [
        { role: "system", content: systemPrompt },
        ...params.history.slice(-8),
        { role: "user", content: userContent },
      ];

      const toolTraces: ToolTraceItem[] = [];
      let finalRawText = "";
      let spokenDispatched = false;

      // Up to 5 tool-calling iterations before final answer
      for (let step = 0; step < 5; step++) {
        const payload: Record<string, unknown> = {
          model: activeModelId,
          messages,
          temperature: settings.ai.temperatureByProfile[activeProfile] ?? cfg.defaultTemperature,
          max_tokens: settings.ai.maxTokens || cfg.defaultMaxTokens,
          stream: settings.ai.streaming,
        };

        if (cfg.supportsToolCalling) {
          payload.tools = LLM_TOOL_DEFINITIONS;
          payload.tool_choice = "auto";
        }

        const res = await this.fetchWithRetry(payload, settings.ai.timeoutSec, signal);
        const turnResult = await this.readCompletionResponse(
          res,
          settings.ai.streaming,
          (partialRaw) => {
            const partial = extractPartialJsonStrings(partialRaw);
            if (partial.display !== undefined || partial.spoken !== undefined) {
              onEvent({
                type: "partial",
                displayFull: partial.display,
                spoken:
                  !spokenDispatched && partial.spokenComplete
                    ? ((spokenDispatched = true), partial.spoken)
                    : undefined,
                lang: partial.lang,
              });
            }
          }
        );

        if (turnResult.toolCalls.length === 0) {
          finalRawText = turnResult.content;
          break;
        }

        // Record assistant tool call message
        messages.push({
          role: "assistant",
          content: turnResult.content || null,
          tool_calls: turnResult.toolCalls,
        });

        for (const call of turnResult.toolCalls) {
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = call.function.arguments
              ? (JSON.parse(call.function.arguments) as Record<string, unknown>)
              : {};
          } catch {
            parsedArgs = {};
          }

          const trace: ToolTraceItem = {
            name: call.function.name,
            args: parsedArgs,
            status: "running",
          };
          toolTraces.push(trace);
          onEvent({ type: "tool", trace });

          let toolOutput: unknown;
          try {
            toolOutput = this.toolExecutor.execute(call.function.name, parsedArgs);
            trace.status = "done";
            trace.summary =
              call.function.name === "run_formula" || call.function.name === "calculate"
                ? "OK"
                : undefined;
          } catch (err) {
            trace.status = "error";
            trace.summary = String(err);
            toolOutput = { error: String(err) };
          }
          onEvent({ type: "tool", trace: { ...trace } });

          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify(toolOutput),
          });
        }
      }

      // Parse structured JSON, with ONE repair retry on malformed output
      let parsed = parseStructuredResponse(finalRawText, settings.general.language);
      if (!parsed.ok && finalRawText.trim().length > 0) {
        logger.warn("NimLlmClient", "Invalid JSON output, attempting one repair retry");
        const repairRes = await this.fetchWithRetry(
          {
            model: activeModelId,
            messages: [
              ...messages,
              { role: "assistant", content: finalRawText },
              {
                role: "user",
                content:
                  "Your previous reply was not valid JSON matching the required schema. Reply ONLY with the single valid JSON object.",
              },
            ],
            temperature: 0,
            max_tokens: settings.ai.maxTokens,
            stream: false,
          },
          settings.ai.timeoutSec,
          signal
        );
        const repaired = await this.readCompletionResponse(repairRes, false);
        parsed = parseStructuredResponse(repaired.content, settings.general.language);
      }

      if (parsed.ok) {
        onEvent({
          type: "final",
          response: parsed.data,
          toolTraces,
          modelId: activeModelId,
        });
        return true;
      }

      // Fallback to raw text using app language for TTS
      const fallbackText = finalRawText.trim() || "No response returned by model.";
      onEvent({
        type: "final",
        response: {
          lang: settings.general.language,
          display: fallbackText,
          spoken: fallbackText.slice(0, 180).replace(/[#*_`]/g, ""),
          result: null,
          warnings: [
            {
              level: "info",
              text: "Model returned unstructured text; displayed raw response.",
            },
          ],
          needs_input: [],
        },
        toolTraces,
        modelId: activeModelId,
      });
      return false;
    };

    try {
      const ok = await executeWithProfile(params.profile);
      // Optional auto-escalation from fast -> quality if parsing/tool loop produced unstructured fallback
      if (!ok && params.profile === "fast" && settings.ai.autoEscalation) {
        logger.info("NimLlmClient", "Auto-escalating from fast to quality profile");
        await executeWithProfile("quality");
      }
    } catch (err) {
      if (err instanceof NimApiError) {
        onEvent({ type: "error", code: err.code, message: err.message });
      } else {
        onEvent({
          type: "error",
          code: "API_ERROR",
          message: "Unexpected error while querying NVIDIA NIM.",
        });
      }
    }
  }
}
