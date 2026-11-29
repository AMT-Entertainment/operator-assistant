import fs from "node:fs";
import path from "node:path";
import type { LogLevel } from "./types.ts";

const MAX_LOG_SIZE_BYTES = 1024 * 1024; // 1 MB per rotating file
const MAX_ROTATED_FILES = 3;

export function getLogDir(): string {
  const dir = path.resolve(process.cwd(), "logs");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function redactSecrets(text: string): string {
  return text
    .replace(/nvapi-[A-Za-z0-9_-]{8,}/g, "nvapi-[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/(NVIDIA_API_KEY["']?\s*[:=]\s*["']?)[^"'\s]+/gi, "$1[REDACTED]");
}

class RotatingLogger {
  private level: LogLevel = "info";
  private anonymize = false;

  setConfig(level: LogLevel, anonymize: boolean): void {
    this.level = level;
    this.anonymize = anonymize;
  }

  private shouldLog(target: LogLevel): boolean {
    const order: Record<LogLevel, number> = {
      error: 0,
      warn: 1,
      info: 2,
      debug: 3,
    };
    return order[target] <= order[this.level];
  }

  private rotateIfNeeded(logPath: string): void {
    try {
      if (!fs.existsSync(logPath)) return;
      const stat = fs.statSync(logPath);
      if (stat.size < MAX_LOG_SIZE_BYTES) return;

      for (let i = MAX_ROTATED_FILES - 1; i >= 1; i--) {
        const src = `${logPath}.${i}`;
        const dst = `${logPath}.${i + 1}`;
        if (fs.existsSync(src)) {
          fs.renameSync(src, dst);
        }
      }
      fs.renameSync(logPath, `${logPath}.1`);
    } catch {
      // Never crash app due to log rotation
    }
  }

  write(level: LogLevel, scope: string, message: string, meta?: unknown): void {
    if (!this.shouldLog(level)) return;
    const timestamp = new Date().toISOString();
    let line = `[${timestamp}] [${level.toUpperCase()}] [${scope}] ${message}`;
    if (meta !== undefined) {
      try {
        line += ` ${JSON.stringify(meta)}`;
      } catch {
        line += " [unserializable meta]";
      }
    }
    line = redactSecrets(line);
    if (this.anonymize) {
      line = line.replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[IP]");
    }

    try {
      const logPath = path.join(getLogDir(), "operator-assistant.log");
      this.rotateIfNeeded(logPath);
      fs.appendFileSync(logPath, `${line}\n`, "utf8");
    } catch {
      // Ignore file write failure in read-only env
    }
  }

  info(scope: string, message: string, meta?: unknown): void {
    this.write("info", scope, message, meta);
  }
  warn(scope: string, message: string, meta?: unknown): void {
    this.write("warn", scope, message, meta);
  }
  error(scope: string, message: string, meta?: unknown): void {
    this.write("error", scope, message, meta);
  }
  debug(scope: string, message: string, meta?: unknown): void {
    this.write("debug", scope, message, meta);
  }
}

export const logger = new RotatingLogger();
