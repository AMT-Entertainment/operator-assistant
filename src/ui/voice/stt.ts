import { apiFetch } from "../../core/api";
import type { AppLanguage, SttEngineMode, VoiceLanguage } from "../../core/types";

export interface SttCapabilities {
  browserSupported: boolean;
  microphoneApiSupported: boolean;
  offlineWhisperReady: boolean;
}

export interface SttCallbacks {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onLevel: (level: number) => void;
  onError: (code: "no_mic" | "denied" | "unavailable" | "network", message: string) => void;
  onEnd: () => void;
}

export interface SttProvider {
  readonly kind: "browser" | "offline";
  isAvailable(): boolean;
  start(options: {
    lang: VoiceLanguage;
    deviceId?: string;
    autoSendSilenceSec?: number;
  }, callbacks: SttCallbacks): Promise<void>;
  stop(): void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function checkSttCapabilities(offlineWhisperReady: boolean): SttCapabilities {
  return {
    browserSupported: Boolean(getSpeechRecognitionCtor()),
    microphoneApiSupported:
      typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia),
    offlineWhisperReady,
  };
}

/**
 * Live Web Audio microphone level meter (smoothed fast attack ~60ms, slow release ~250ms)
 */
export class MicLevelMonitor {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private rafId: number | null = null;
  private smoothed = 0;

  async start(deviceId: string | undefined, onLevel: (lvl: number) => void): Promise<MediaStream | null> {
    if (!navigator.mediaDevices?.getUserMedia) return null;
    const constraints: MediaStreamConstraints = {
      audio: {
        deviceId: deviceId && deviceId !== "default" ? { exact: deviceId } : undefined,
        noiseSuppression: true,
        echoCancellation: true,
        autoGainControl: true,
      },
    };
    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctx();
    const src = this.ctx.createMediaStreamSource(this.stream);
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 256;
    src.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.min(1, Math.sqrt(sum / data.length) * 3.4);
      // Fast attack (~60ms), slow release (~250ms)
      const alpha = rms > this.smoothed ? 0.35 : 0.1;
      this.smoothed = this.smoothed + (rms - this.smoothed) * alpha;
      onLevel(this.smoothed);
      this.rafId = requestAnimationFrame(tick);
    };
    tick();
    return this.stream;
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close();
    this.ctx = null;
    this.smoothed = 0;
  }
}

export class BrowserSpeechProvider implements SttProvider {
  readonly kind = "browser" as const;
  private recognition: SpeechRecognitionLike | null = null;
  private levelMonitor = new MicLevelMonitor();
  private silenceTimer: number | null = null;
  private finalTranscript = "";
  private stoppedManually = false;

  isAvailable(): boolean {
    return Boolean(getSpeechRecognitionCtor());
  }

  async start(
    options: { lang: VoiceLanguage; deviceId?: string; autoSendSilenceSec?: number },
    callbacks: SttCallbacks
  ): Promise<void> {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      callbacks.onError("unavailable", "Web Speech API not available in this browser/webview.");
      return;
    }

    this.stoppedManually = false;
    this.finalTranscript = "";

    try {
      await this.levelMonitor.start(options.deviceId, callbacks.onLevel);
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        callbacks.onError("denied", "Microphone permission denied.");
        return;
      }
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        callbacks.onError("no_mic", "No microphone device detected.");
        return;
      }
      // Continue if getUserMedia is unavailable in headless mode, SpeechRecognition may still run
    }

    const rec = new Ctor();
    this.recognition = rec;
    rec.lang = options.lang;
    rec.continuous = false;
    rec.interimResults = true;

    const resetSilenceTimer = () => {
      if (this.silenceTimer) window.clearTimeout(this.silenceTimer);
      if (options.autoSendSilenceSec && options.autoSendSilenceSec > 0) {
        this.silenceTimer = window.setTimeout(() => {
          this.stop();
        }, options.autoSendSilenceSec * 1000);
      }
    };

    rec.onresult = (event) => {
      let interim = "";
      let finals = "";
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res[0]?.transcript ?? "";
        if (res.isFinal) finals += txt + " ";
        else interim += txt;
      }
      if (finals.trim()) {
        this.finalTranscript = finals.trim();
      }
      callbacks.onInterim((finals + interim).trim());
      resetSilenceTimer();
    };

    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        callbacks.onError("denied", "Microphone permission denied.");
      } else if (event.error === "audio-capture") {
        callbacks.onError("no_mic", "No microphone detected.");
      } else if (event.error === "network") {
        callbacks.onError("network", "Speech recognition network unavailable.");
      } else if (event.error !== "aborted") {
        callbacks.onError("unavailable", `Speech error: ${event.error}`);
      }
    };

    rec.onend = () => {
      if (this.silenceTimer) window.clearTimeout(this.silenceTimer);
      this.levelMonitor.stop();
      if (this.finalTranscript) {
        callbacks.onFinal(this.finalTranscript);
      }
      if (!this.stoppedManually) {
        callbacks.onEnd();
      }
    };

    resetSilenceTimer();
    rec.start();
  }

  stop(): void {
    this.stoppedManually = true;
    if (this.silenceTimer) window.clearTimeout(this.silenceTimer);
    this.levelMonitor.stop();
    try {
      this.recognition?.stop();
    } catch {
      // ignore
    }
    this.recognition = null;
  }
}

export class OfflineWhisperProvider implements SttProvider {
  readonly kind = "offline" as const;
  private levelMonitor = new MicLevelMonitor();
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private activeLang: AppLanguage = "en";

  constructor(private readonly whisperReady: boolean) {}

  isAvailable(): boolean {
    return this.whisperReady && typeof MediaRecorder !== "undefined";
  }

  async start(
    options: { lang: VoiceLanguage; deviceId?: string },
    callbacks: SttCallbacks
  ): Promise<void> {
    this.activeLang = options.lang.slice(0, 2) as AppLanguage;
    this.chunks = [];
    let stream: MediaStream | null = null;
    try {
      stream = await this.levelMonitor.start(options.deviceId, callbacks.onLevel);
    } catch {
      callbacks.onError("no_mic", "Microphone unavailable.");
      return;
    }
    if (!stream) {
      callbacks.onError("no_mic", "Microphone unavailable.");
      return;
    }

    const recorder = new MediaRecorder(stream);
    this.recorder = recorder;
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) this.chunks.push(ev.data);
    };
    recorder.onstop = async () => {
      this.levelMonitor.stop();
      const blob = new Blob(this.chunks, { type: "audio/wav" });
      const buf = await blob.arrayBuffer();
      const base64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
      try {
        const res = await apiFetch("/api/cmd/voice/offline-stt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audioBase64: base64, lang: this.activeLang }),
        });
        const data = (await res.json()) as { text?: string; error?: string };
        if (data.text) callbacks.onFinal(data.text);
        else callbacks.onError("unavailable", data.error ?? "Whisper failed.");
      } catch {
        callbacks.onError("unavailable", "Offline STT service failed.");
      } finally {
        callbacks.onEnd();
      }
    };
    recorder.start();
  }

  stop(): void {
    if (this.recorder && this.recorder.state !== "inactive") {
      this.recorder.stop();
    } else {
      this.levelMonitor.stop();
    }
  }
}

export function selectSttProvider(
  mode: SttEngineMode,
  offlineWhisperReady: boolean,
  isOffline: boolean
): SttProvider {
  const browser = new BrowserSpeechProvider();
  const offline = new OfflineWhisperProvider(offlineWhisperReady);

  if (mode === "offline") return offline;
  if (mode === "browser") return browser;
  // Auto mode: prefer browser when online & supported, else offline Whisper
  if (!isOffline && browser.isAvailable()) return browser;
  if (offline.isAvailable()) return offline;
  return browser;
}
