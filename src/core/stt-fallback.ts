import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import type { AppLanguage } from "./types.ts";
import { getAppDataDir } from "./settings-store.ts";
import { logger } from "./logger.ts";

const execFileAsync = promisify(execFile);

export interface OfflineVoiceStatus {
  whisperInstalled: boolean;
  whisperBinaryPath: string | null;
  whisperModelPath: string | null;
  piperInstalled: boolean;
  piperBinaryPath: string | null;
  piperModelPath: string | null;
  voiceModelsDir: string;
}

export function getVoiceModelsDir(): string {
  const dir = path.join(getAppDataDir(), "voice-models");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function findFirstExisting(candidates: string[]): string | null {
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

export function inspectOfflineVoiceStatus(): OfflineVoiceStatus {
  const dir = getVoiceModelsDir();
  const isWin = process.platform === "win32";
  const whisperBin = findFirstExisting([
    path.join(dir, isWin ? "whisper-cli.exe" : "whisper-cli"),
    path.join(dir, isWin ? "main.exe" : "main"),
  ]);
  const whisperModel = findFirstExisting([
    path.join(dir, "ggml-base.bin"),
    path.join(dir, "ggml-small.bin"),
    path.join(dir, "ggml-tiny.bin"),
  ]);
  const piperBin = findFirstExisting([
    path.join(dir, isWin ? "piper.exe" : "piper"),
  ]);
  const piperModel = findFirstExisting([
    path.join(dir, "en_US-lessac-medium.onnx"),
    path.join(dir, "de_DE-thorsten-medium.onnx"),
    path.join(dir, "pl_PL-gosia-medium.onnx"),
  ]);

  return {
    whisperInstalled: Boolean(whisperBin && whisperModel),
    whisperBinaryPath: whisperBin,
    whisperModelPath: whisperModel,
    piperInstalled: Boolean(piperBin && piperModel),
    piperBinaryPath: piperBin,
    piperModelPath: piperModel,
    voiceModelsDir: dir,
  };
}

/**
 * Transcribe a recorded WAV audio buffer via local whisper.cpp sidecar.
 * Forces `--language` to the configured app/voice language (de/pl/en).
 */
export async function transcribeWithOfflineWhisper(
  wavBuffer: Buffer,
  lang: AppLanguage
): Promise<{ text: string; engine: "whisper.cpp" }> {
  const status = inspectOfflineVoiceStatus();
  if (!status.whisperInstalled || !status.whisperBinaryPath || !status.whisperModelPath) {
    throw new Error(
      `Offline Whisper sidecar not installed. Place whisper-cli and ggml-base.bin in ${status.voiceModelsDir}`
    );
  }

  const tmpWav = path.join(os.tmpdir(), `op-stt-${Date.now()}.wav`);
  fs.writeFileSync(tmpWav, wavBuffer);
  try {
    const { stdout } = await execFileAsync(
      status.whisperBinaryPath,
      [
        "-m",
        status.whisperModelPath,
        "-l",
        lang,
        "-nt",
        "-f",
        tmpWav,
      ],
      { timeout: 15000 }
    );
    const cleaned = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .join(" ");
    return { text: cleaned, engine: "whisper.cpp" };
  } catch (err) {
    logger.warn("OfflineSTT", "Whisper sidecar failed", { error: String(err) });
    throw new Error("Offline Whisper transcription failed.");
  } finally {
    try {
      fs.unlinkSync(tmpWav);
    } catch {
      // ignore cleanup
    }
  }
}

/**
 * Synthesize spoken text to WAV buffer using local Piper neural TTS sidecar.
 */
export async function synthesizeWithOfflinePiper(
  text: string,
  lang: AppLanguage,
  preferredVoice?: string
): Promise<Buffer> {
  const status = inspectOfflineVoiceStatus();
  const dir = status.voiceModelsDir;
  const voiceSpecificModels: Record<string, string> = {
    jacek: path.join(dir, "pl_PL-darkman-medium.onnx"),
    zosia: path.join(dir, "pl_PL-gosia-medium.onnx"),
    gosia: path.join(dir, "pl_PL-gosia-medium.onnx"),
    conrad: path.join(dir, "de_DE-thorsten-medium.onnx"),
    jenny: path.join(dir, "en_US-lessac-medium.onnx"),
  };
  const langModelMap: Record<AppLanguage, string> = {
    en: path.join(dir, "en_US-lessac-medium.onnx"),
    de: path.join(dir, "de_DE-thorsten-medium.onnx"),
    pl: path.join(dir, "pl_PL-gosia-medium.onnx"),
  };
  const requestedVoiceModel = preferredVoice
    ? voiceSpecificModels[preferredVoice.toLowerCase()]
    : undefined;
  const modelPath =
    requestedVoiceModel && fs.existsSync(requestedVoiceModel)
      ? requestedVoiceModel
      : fs.existsSync(langModelMap[lang])
        ? langModelMap[lang]
        : status.piperModelPath;

  if (!status.piperBinaryPath || !modelPath) {
    throw new Error(
      `Offline Piper TTS not installed. Place piper binary and .onnx voice model in ${dir}`
    );
  }

  const tmpOut = path.join(os.tmpdir(), `op-tts-${Date.now()}.wav`);
  try {
    await new Promise<void>((resolve, reject) => {
      const child = execFile(
        status.piperBinaryPath!,
        ["--model", modelPath, "--output_file", tmpOut],
        { timeout: 15000 },
        (err) => {
          if (err) reject(err);
          else resolve();
        }
      );
      child.stdin?.write(text);
      child.stdin?.end();
    });
    return fs.readFileSync(tmpOut);
  } finally {
    try {
      fs.unlinkSync(tmpOut);
    } catch {
      // ignore cleanup
    }
  }
}
