import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { logger } from "./logger.ts";
import { getAppDataDir } from "./settings-store.ts";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "installed"
  | "error";

export interface UpdateManifest {
  version: string;
  notes: string;
  pubDate: string;
  url: string;
  sha256: string;
  sizeBytes?: number;
  critical?: boolean;
  packageType?: "zip" | "installer";
}

export interface UpdateHistoryEntry {
  version: string;
  previousVersion: string;
  installedAt: string;
  notes: string;
  source: "remote" | "bundle" | "rollback";
}

export interface UpdateStateInfo {
  currentVersion: string;
  previousVersion: string | null;
  phase: UpdatePhase;
  manifestUrl: string;
  availableUpdate: UpdateManifest | null;
  downloadedBytes: number;
  totalBytes: number;
  progressPct: number;
  stagedFilePath: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  restartRecommended: boolean;
  history: UpdateHistoryEntry[];
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const MAX_UPDATE_BYTES = 50 * 1024 * 1024; // 50 MB safety cap
const MAX_REDIRECTS = 3;

export function parseSemver(raw: string): {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
} {
  const cleaned = raw.trim().replace(/^v/i, "");
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid semantic version: "${raw}"`);
  }
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    prerelease: match[4] ?? "",
  };
}

/**
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease === pb.prerelease) return 0;
  return pa.prerelease < pb.prerelease ? -1 : 1;
}

function isPrivateOrLoopbackIp(host: string): boolean {
  const lower = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "::1" ||
    lower === "::" ||
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd")
  ) {
    return true;
  }

  // IPv4 literal check
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 0) return true; // 0.0.0.0/8 unspecified
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }
  return false;
}

/**
 * Validates that an update manifest or artifact URL is strictly HTTPS
 * and does not target loopback, private networks, link-local metadata, or embed credentials.
 */
export function validateSafeHttpsUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("Update URL cannot be empty.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid update URL format.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS update URLs are permitted.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Embedded credentials are not permitted in update URLs.");
  }
  if (!parsed.hostname || isPrivateOrLoopbackIp(parsed.hostname)) {
    throw new Error("Update URLs pointing to localhost or private/internal networks are blocked.");
  }
  return parsed;
}

/**
 * Normalizes a GitHub repository URL (e.g. https://github.com/owner/repo or /releases/latest)
 * into the public GitHub Releases API endpoint, while leaving direct manifest URLs untouched.
 */
export function resolveUpdateFeedUrl(rawUrl: string): URL {
  const safe = validateSafeHttpsUrl(rawUrl);
  if (safe.hostname.toLowerCase() === "github.com") {
    const cleanPath = safe.pathname.replace(/\.git$/i, "").replace(/\/+$/, "");
    const repoMatch = /^\/([^/]+)\/([^/]+)(?:\/releases(?:\/latest)?)?$/i.exec(cleanPath);
    if (repoMatch) {
      const [, owner, repo] = repoMatch;
      return new URL(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`
      );
    }
  }
  return safe;
}

export function parseUpdateManifest(raw: unknown): UpdateManifest {
  if (!raw || typeof raw !== "object") {
    throw new Error("Update manifest must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  const versionRaw = typeof obj.version === "string" ? obj.version.trim() : "";
  if (!versionRaw) {
    throw new Error("Update manifest is missing 'version'.");
  }
  parseSemver(versionRaw);

  const urlRaw = typeof obj.url === "string" ? obj.url.trim() : "";
  const safeUrl = validateSafeHttpsUrl(urlRaw);

  const shaRaw = typeof obj.sha256 === "string" ? obj.sha256.trim().toLowerCase() : "";
  if (!/^[a-f0-9]{64}$/.test(shaRaw)) {
    throw new Error("Update manifest must include a valid 64-hex SHA-256 checksum.");
  }

  const notes = typeof obj.notes === "string" ? obj.notes.slice(0, 4000) : "";
  const pubDate =
    typeof obj.pub_date === "string"
      ? obj.pub_date
      : typeof obj.pubDate === "string"
        ? obj.pubDate
        : new Date().toISOString();
  const sizeBytes =
    typeof obj.sizeBytes === "number" && Number.isFinite(obj.sizeBytes) && obj.sizeBytes > 0
      ? Math.floor(obj.sizeBytes)
      : undefined;
  const packageType: "zip" | "installer" =
    obj.packageType === "installer" || /\.(exe|msi)$/i.test(safeUrl.pathname)
      ? "installer"
      : "zip";

  return {
    version: versionRaw.replace(/^v/i, ""),
    notes,
    pubDate,
    url: safeUrl.toString(),
    sha256: shaRaw,
    sizeBytes,
    critical: Boolean(obj.critical),
    packageType,
  };
}

export function readBaseAppVersion(): string {
  // Packaged builds tell the Node core the exact app version via the sidecar
  // environment. This prevents a stale persisted update state from making the
  // freshly installed app think it still needs the update it just installed.
  const fromEnv = process.env.MEXPOL_APP_VERSION?.trim();
  if (fromEnv) {
    try {
      parseSemver(fromEnv);
      return fromEnv.replace(/^v/i, "");
    } catch {
      // Ignore an invalid injected version and fall through.
    }
  }
  try {
    const tauriConfPath = path.resolve(process.cwd(), "src-tauri", "tauri.conf.json");
    if (fs.existsSync(tauriConfPath)) {
      const parsed = JSON.parse(fs.readFileSync(tauriConfPath, "utf8")) as { version?: string };
      if (parsed.version) {
        parseSemver(parsed.version);
        return parsed.version;
      }
    }
  } catch {
    // fallback below
  }
  return "1.0.3";
}

/** Keeps the staged Windows installer runnable by giving it its real extension. */
function installerExtensionForUrl(rawUrl: string): ".exe" | ".msi" {
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    if (pathname.endsWith(".msi")) return ".msi";
  } catch {
    // Fall through to the NSIS executable default.
  }
  return ".exe";
}

function launchInstaller(stagedPath: string): void {
  if (process.platform !== "win32") return;
  const isMsi = path.extname(stagedPath).toLowerCase() === ".msi";
  const child = isMsi
    ? spawn("msiexec", ["/i", stagedPath, "/qb"], {
        detached: true,
        stdio: "ignore",
        windowsHide: false,
      })
    : spawn(stagedPath, [], {
        detached: true,
        stdio: "ignore",
        windowsHide: false,
      });
  child.on("error", () => {
    // The staged installer is kept on disk; the user can run it manually.
  });
  child.unref();
}

function assertSafeChildPath(baseDir: string, relativeEntry: string): string {
  const normalizedInput = relativeEntry.replace(/\\/g, "/").replace(/^\/+/, "");
  if (
    !normalizedInput ||
    normalizedInput.includes("\0") ||
    normalizedInput.split("/").some((seg) => seg === ".." || seg === ".")
  ) {
    throw new Error(`Unsafe archive entry path rejected: ${relativeEntry}`);
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalizedInput);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error(`Path traversal rejected: ${relativeEntry}`);
  }
  return resolvedTarget;
}

export interface PersistedUpdateStore {
  currentVersion: string;
  previousVersion: string | null;
  history: UpdateHistoryEntry[];
}

export class UpdateManager {
  private updatesDir: string;
  private stateFilePath: string;
  private stagingDir: string;
  private releasesDir: string;
  private fetchFn: FetchLike;
  private state: UpdateStateInfo;

  constructor(options?: { updatesDir?: string; fetchFn?: FetchLike; baseVersion?: string }) {
    this.updatesDir = options?.updatesDir ?? path.join(getAppDataDir(), "updates");
    this.stateFilePath = path.join(this.updatesDir, "state.json");
    this.stagingDir = path.join(this.updatesDir, "staging");
    this.releasesDir = path.join(this.updatesDir, "releases");
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));

    fs.mkdirSync(this.stagingDir, { recursive: true });
    fs.mkdirSync(this.releasesDir, { recursive: true });

    const persisted = this.loadPersisted(options?.baseVersion ?? readBaseAppVersion());
    this.state = {
      currentVersion: persisted.currentVersion,
      previousVersion: persisted.previousVersion,
      phase: "idle",
      manifestUrl: "",
      availableUpdate: null,
      downloadedBytes: 0,
      totalBytes: 0,
      progressPct: 0,
      stagedFilePath: null,
      lastCheckedAt: null,
      lastError: null,
      restartRecommended: false,
      history: persisted.history,
    };
  }

  private loadPersisted(fallbackVersion: string): PersistedUpdateStore {
    try {
      if (fs.existsSync(this.stateFilePath)) {
        const parsed = JSON.parse(
          fs.readFileSync(this.stateFilePath, "utf8")
        ) as Partial<PersistedUpdateStore>;
        if (parsed.currentVersion) {
          parseSemver(parsed.currentVersion);
          // Never report a version older than the app that is actually running.
          const currentVersion =
            compareSemver(fallbackVersion, parsed.currentVersion) > 0
              ? fallbackVersion
              : parsed.currentVersion;
          return {
            currentVersion,
            previousVersion: parsed.previousVersion ?? null,
            history: Array.isArray(parsed.history) ? parsed.history : [],
          };
        }
      }
    } catch (err) {
      logger.warn("Updater", "Failed to read persisted update state; using base version", {
        error: String(err),
      });
    }
    return {
      currentVersion: fallbackVersion,
      previousVersion: null,
      history: [],
    };
  }

  private savePersisted(): void {
    fs.mkdirSync(this.updatesDir, { recursive: true });
    const payload: PersistedUpdateStore = {
      currentVersion: this.state.currentVersion,
      previousVersion: this.state.previousVersion,
      history: this.state.history.slice(0, 20),
    };
    fs.writeFileSync(this.stateFilePath, JSON.stringify(payload, null, 2), "utf8");
  }

  getState(): UpdateStateInfo {
    return { ...this.state, history: [...this.state.history] };
  }

  private async safeHttpsFetch(rawUrl: string, timeoutMs = 15000): Promise<Response> {
    let currentUrl = validateSafeHttpsUrl(rawUrl).toString();
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await this.fetchFn(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": `MexpolAI-Updater/${this.state.currentVersion}`,
          Accept: "application/vnd.github+json, application/json, application/octet-stream, */*",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) {
          throw new Error("Update server returned an empty redirect.");
        }
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = validateSafeHttpsUrl(resolved).toString();
        continue;
      }
      if (!res.ok) {
        throw new Error(`Update server responded with HTTP ${res.status}.`);
      }
      return res;
    }
    throw new Error("Too many redirects while fetching update resource.");
  }

  private async resolveManifestFromResponseJson(rawJson: unknown): Promise<UpdateManifest> {
    if (rawJson && typeof rawJson === "object") {
      const obj = rawJson as Record<string, unknown>;
      if (typeof obj.tag_name === "string" && Array.isArray(obj.assets)) {
        const assets = obj.assets as Array<Record<string, unknown>>;
        const manifestAsset = assets.find(
          (a) =>
            (a.name === "latest.json" || a.name === "update-manifest.json") &&
            typeof a.browser_download_url === "string"
        );
        if (manifestAsset) {
          const assetRes = await this.safeHttpsFetch(
            String(manifestAsset.browser_download_url),
            12000
          );
          const assetJson = (await assetRes.json()) as unknown;
          return parseUpdateManifest(assetJson);
        }

        const packageAsset = assets.find((a) => {
          const name = typeof a.name === "string" ? a.name.toLowerCase() : "";
          return (
            typeof a.browser_download_url === "string" &&
            (name.endsWith(".zip") || name.endsWith(".exe") || name.endsWith(".msi"))
          );
        });
        if (!packageAsset) {
          throw new Error("GitHub release has no latest.json or .zip/.exe/.msi asset.");
        }
        const rawDigest = typeof packageAsset.digest === "string" ? packageAsset.digest.trim() : "";
        const shaMatch = /^sha256:([a-f0-9]{64})$/i.exec(rawDigest);
        if (!shaMatch) {
          throw new Error(
            "GitHub release must attach latest.json or a package asset with a SHA-256 digest."
          );
        }
        return parseUpdateManifest({
          version: obj.tag_name,
          notes: typeof obj.body === "string" ? obj.body : "",
          pubDate:
            typeof obj.published_at === "string" ? obj.published_at : new Date().toISOString(),
          url: String(packageAsset.browser_download_url),
          sha256: shaMatch[1],
          sizeBytes: typeof packageAsset.size === "number" ? packageAsset.size : undefined,
        });
      }
    }
    return parseUpdateManifest(rawJson);
  }

  async checkForUpdates(manifestUrl: string): Promise<UpdateStateInfo> {
    const trimmed = manifestUrl.trim();
    if (!trimmed) {
      this.state = {
        ...this.state,
        phase: "up-to-date",
        manifestUrl: "",
        availableUpdate: null,
        lastCheckedAt: new Date().toISOString(),
        lastError: null,
      };
      return this.getState();
    }

    this.state = {
      ...this.state,
      phase: "checking",
      manifestUrl: trimmed,
      lastError: null,
    };

    try {
      const feedUrl = resolveUpdateFeedUrl(trimmed).toString();
      const res = await this.safeHttpsFetch(feedUrl, 12000);
      const rawJson = (await res.json()) as unknown;
      const manifest = await this.resolveManifestFromResponseJson(rawJson);
      const isNewer = compareSemver(manifest.version, this.state.currentVersion) > 0;

      this.state = {
        ...this.state,
        phase: isNewer ? "available" : "up-to-date",
        availableUpdate: isNewer ? manifest : null,
        downloadedBytes: 0,
        totalBytes: isNewer ? (manifest.sizeBytes ?? 0) : 0,
        progressPct: 0,
        stagedFilePath: null,
        lastCheckedAt: new Date().toISOString(),
        lastError: null,
      };
      return this.getState();
    } catch (err) {
      this.state = {
        ...this.state,
        phase: "error",
        lastCheckedAt: new Date().toISOString(),
        lastError: err instanceof Error ? err.message : String(err),
      };
      return this.getState();
    }
  }

  async downloadAvailableUpdate(): Promise<UpdateStateInfo> {
    const target = this.state.availableUpdate;
    if (!target) {
      throw new Error("No available update to download. Run update check first.");
    }

    this.state = {
      ...this.state,
      phase: "downloading",
      downloadedBytes: 0,
      totalBytes: target.sizeBytes ?? 0,
      progressPct: 0,
      lastError: null,
    };

    try {
      const res = await this.safeHttpsFetch(target.url, 60000);
      const headerLen = Number.parseInt(res.headers.get("content-length") ?? "0", 10);
      const expectedTotal = headerLen > 0 ? headerLen : target.sizeBytes ?? 0;

      const chunks: Uint8Array[] = [];
      let received = 0;

      if (res.body) {
        const reader = res.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value) continue;
          received += value.byteLength;
          if (received > MAX_UPDATE_BYTES) {
            throw new Error("Update package exceeds 50 MB maximum size limit.");
          }
          chunks.push(value);
          this.state.downloadedBytes = received;
          this.state.totalBytes = expectedTotal || received;
          this.state.progressPct =
            expectedTotal > 0 ? Math.min(99, Math.round((received / expectedTotal) * 100)) : 50;
        }
      } else {
        const ab = await res.arrayBuffer();
        received = ab.byteLength;
        if (received > MAX_UPDATE_BYTES) {
          throw new Error("Update package exceeds 50 MB maximum size limit.");
        }
        chunks.push(new Uint8Array(ab));
      }

      const fullBuffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      const actualSha = crypto.createHash("sha256").update(fullBuffer).digest("hex").toLowerCase();
      if (actualSha !== target.sha256.toLowerCase()) {
        throw new Error(
          `SHA-256 integrity mismatch (expected ${target.sha256.slice(0, 12)}..., got ${actualSha.slice(0, 12)}...).`
        );
      }

      const ext =
        target.packageType === "installer" ? installerExtensionForUrl(target.url) : ".zip";
      const fileName = `mexpol-ai-${target.version}${ext}`;
      const stagedPath = assertSafeChildPath(this.stagingDir, fileName);
      fs.writeFileSync(stagedPath, fullBuffer);

      this.state = {
        ...this.state,
        phase: "downloaded",
        downloadedBytes: fullBuffer.byteLength,
        totalBytes: fullBuffer.byteLength,
        progressPct: 100,
        stagedFilePath: stagedPath,
        lastError: null,
      };
      return this.getState();
    } catch (err) {
      this.state = {
        ...this.state,
        phase: "error",
        lastError: err instanceof Error ? err.message : String(err),
      };
      return this.getState();
    }
  }

  async installDownloadedUpdate(): Promise<UpdateStateInfo> {
    const target = this.state.availableUpdate;
    const stagedPath = this.state.stagedFilePath;
    if (!target || !stagedPath || !fs.existsSync(stagedPath)) {
      throw new Error("No verified update package is staged for installation.");
    }

    this.state = { ...this.state, phase: "installing", lastError: null };

    try {
      const payload = fs.readFileSync(stagedPath);
      const actualSha = crypto.createHash("sha256").update(payload).digest("hex").toLowerCase();
      if (actualSha !== target.sha256.toLowerCase()) {
        throw new Error("Staged package failed SHA-256 verification before install.");
      }

      if (target.packageType === "zip") {
        const releaseDir = assertSafeChildPath(this.releasesDir, target.version);
        fs.rmSync(releaseDir, { recursive: true, force: true });
        fs.mkdirSync(releaseDir, { recursive: true });
        this.extractZipSafely(payload, releaseDir);
      } else {
        // Installer packages (NSIS .exe / MSI) are launched from their staged
        // file. Keep the verified file on disk so it can be run again if the
        // user dismisses the OS installer dialog.
        launchInstaller(stagedPath);
      }

      const prevVersion = this.state.currentVersion;
      const entry: UpdateHistoryEntry = {
        version: target.version,
        previousVersion: prevVersion,
        installedAt: new Date().toISOString(),
        notes: target.notes,
        source: "remote",
      };

      this.state = {
        ...this.state,
        currentVersion: target.version,
        previousVersion: prevVersion,
        phase: "installed",
        availableUpdate: null,
        stagedFilePath: target.packageType === "installer" ? stagedPath : null,
        restartRecommended: true,
        lastError: null,
        history: [entry, ...this.state.history].slice(0, 20),
      };
      this.savePersisted();
      if (target.packageType === "zip") fs.rmSync(stagedPath, { force: true });
      logger.info("Updater", `Installed Mexpol AI v${target.version} (from v${prevVersion})`);
      return this.getState();
    } catch (err) {
      this.state = {
        ...this.state,
        phase: "error",
        lastError: err instanceof Error ? err.message : String(err),
      };
      return this.getState();
    }
  }

  /**
   * Installs an offline/USB update bundle (.zip) containing update-manifest.json (or manifest.json)
   * and optional app payload files, verifying path confinement & SemVer.
   */
  installOfflineBundle(zipBuffer: Buffer): UpdateStateInfo {
    if (zipBuffer.byteLength === 0 || zipBuffer.byteLength > MAX_UPDATE_BYTES) {
      throw new Error("Update bundle must be between 1 byte and 50 MB.");
    }

    this.state = { ...this.state, phase: "installing", lastError: null };
    try {
      const unzipped = unzipSync(new Uint8Array(zipBuffer));
      const manifestKey = Object.keys(unzipped).find(
        (k) => k === "manifest.json" || k === "update-manifest.json"
      );
      if (!manifestKey) {
        throw new Error("Bundle archive is missing manifest.json.");
      }
      const manifestJson = JSON.parse(Buffer.from(unzipped[manifestKey]).toString("utf8")) as {
        version?: string;
        notes?: string;
      };
      const nextVer = String(manifestJson.version ?? "").trim().replace(/^v/i, "");
      parseSemver(nextVer);
      if (compareSemver(nextVer, this.state.currentVersion) <= 0) {
        throw new Error(
          `Bundle version v${nextVer} is not newer than installed v${this.state.currentVersion}.`
        );
      }

      const releaseDir = assertSafeChildPath(this.releasesDir, nextVer);
      fs.rmSync(releaseDir, { recursive: true, force: true });
      fs.mkdirSync(releaseDir, { recursive: true });
      this.extractZipEntriesSafely(unzipped, releaseDir);

      const prevVersion = this.state.currentVersion;
      const entry: UpdateHistoryEntry = {
        version: nextVer,
        previousVersion: prevVersion,
        installedAt: new Date().toISOString(),
        notes: typeof manifestJson.notes === "string" ? manifestJson.notes.slice(0, 4000) : "",
        source: "bundle",
      };

      this.state = {
        ...this.state,
        currentVersion: nextVer,
        previousVersion: prevVersion,
        phase: "installed",
        availableUpdate: null,
        stagedFilePath: null,
        progressPct: 100,
        restartRecommended: true,
        lastError: null,
        history: [entry, ...this.state.history].slice(0, 20),
      };
      this.savePersisted();
      logger.info("Updater", `Installed offline bundle v${nextVer} (from v${prevVersion})`);
      return this.getState();
    } catch (err) {
      this.state = {
        ...this.state,
        phase: "error",
        lastError: err instanceof Error ? err.message : String(err),
      };
      throw err;
    }
  }

  rollbackToPrevious(): UpdateStateInfo {
    const targetPrev = this.state.previousVersion;
    if (!targetPrev) {
      throw new Error("No previous version is available for rollback.");
    }
    parseSemver(targetPrev);
    const currentBefore = this.state.currentVersion;
    const entry: UpdateHistoryEntry = {
      version: targetPrev,
      previousVersion: currentBefore,
      installedAt: new Date().toISOString(),
      notes: `Rolled back from v${currentBefore} to v${targetPrev}`,
      source: "rollback",
    };

    this.state = {
      ...this.state,
      currentVersion: targetPrev,
      previousVersion: null,
      phase: "idle",
      availableUpdate: null,
      stagedFilePath: null,
      progressPct: 0,
      restartRecommended: true,
      lastError: null,
      history: [entry, ...this.state.history].slice(0, 20),
    };
    this.savePersisted();
    logger.info("Updater", `Rolled back from v${currentBefore} to v${targetPrev}`);
    return this.getState();
  }

  private extractZipSafely(zipBuffer: Buffer, targetDir: string): void {
    const entries = unzipSync(new Uint8Array(zipBuffer));
    this.extractZipEntriesSafely(entries, targetDir);
  }

  private extractZipEntriesSafely(
    entries: Record<string, Uint8Array>,
    targetDir: string
  ): void {
    // Validate every path first before writing anything to disk
    const resolvedEntries: Array<{ dest: string; data: Uint8Array; isDir: boolean }> = [];
    for (const [entryPath, data] of Object.entries(entries)) {
      const isDir = entryPath.endsWith("/");
      const trimmed = isDir ? entryPath.slice(0, -1) : entryPath;
      if (!trimmed) continue;
      const dest = assertSafeChildPath(targetDir, trimmed);
      resolvedEntries.push({ dest, data, isDir });
    }
    for (const item of resolvedEntries) {
      if (item.isDir) {
        fs.mkdirSync(item.dest, { recursive: true });
      } else {
        fs.mkdirSync(path.dirname(item.dest), { recursive: true });
        fs.writeFileSync(item.dest, Buffer.from(item.data));
      }
    }
  }
}
