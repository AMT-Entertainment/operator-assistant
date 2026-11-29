import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import chokidar, { type FSWatcher } from "chokidar";
import { unzipSync, strFromU8 } from "fflate";
import { resolveSandboxedPath } from "./calculator.ts";
import { AppDatabase, type IndexedChunkInput } from "./db.ts";
import { logger } from "./logger.ts";
import type {
  FileTreeNode,
  FormulaDefinition,
  IndexStatusInfo,
  MachineSpecSummary,
} from "./types.ts";

const SUPPORTED_EXTS = new Set([".json", ".csv", ".xlsx", ".md", ".txt", ".pdf"]);

function inferMachineFromRelPath(relPath: string): string {
  const parts = relPath.split("/");
  if (parts[0] === "machines" && parts[1]) {
    return parts[1].toUpperCase();
  }
  if (parts[0] === "materials") return "MATERIALS";
  if (parts[0] === "shared") return "SHARED";
  return "ROOT";
}

function extractCsvText(raw: string): string {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return "";
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines
    .map((line, idx) => {
      if (idx === 0) return `Columns: ${headers.join(" | ")}`;
      const cols = line.split(",").map((c) => c.trim());
      return headers
        .map((h, i) => `${h}=${cols[i] ?? ""}`)
        .join(", ");
    })
    .join("\n");
}

function extractXlsxText(buffer: Buffer): string {
  try {
    const zip = unzipSync(new Uint8Array(buffer));
    const sharedStringsXml = zip["xl/sharedStrings.xml"]
      ? strFromU8(zip["xl/sharedStrings.xml"])
      : "";
    const sharedStrings: string[] = [];
    if (sharedStringsXml) {
      const siMatches = sharedStringsXml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g);
      for (const m of siMatches) {
        sharedStrings.push(m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
      }
    }

    const sheetNames = Object.keys(zip)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
      .sort();

    const sections: string[] = [];
    for (const sheetName of sheetNames) {
      const xml = strFromU8(zip[sheetName]);
      const rows: string[] = [];
      for (const rowMatch of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
        const vals: string[] = [];
        for (const cellMatch of rowMatch[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
          const attrs = cellMatch[1];
          const body = cellMatch[2];
          const isShared = /\bt="s"/.test(attrs);
          const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
          const inlineMatch = body.match(/<t[^>]*>([\s\S]*?)<\/t>/);
          if (inlineMatch) {
            vals.push(inlineMatch[1]);
          } else if (vMatch) {
            if (isShared) {
              const idx = Number(vMatch[1]);
              vals.push(sharedStrings[idx] ?? vMatch[1]);
            } else {
              vals.push(vMatch[1]);
            }
          }
        }
        if (vals.length > 0) rows.push(vals.join(" | "));
      }
      if (rows.length > 0) {
        sections.push(`[${path.basename(sheetName, ".xml")}]\n${rows.join("\n")}`);
      }
    }
    return sections.join("\n\n");
  } catch (err) {
    logger.warn("Indexer", "Failed to parse XLSX file", { error: String(err) });
    return "";
  }
}

/**
 * Lightweight zero-native-dependency PDF text extractor:
 * extracts literal text from uncompressed & FlateDecode PDF streams.
 */
function extractPdfText(buffer: Buffer): string {
  const latin = buffer.toString("latin1");
  const texts: string[] = [];

  const collectTextOperators = (streamText: string) => {
    for (const m of streamText.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g)) {
      texts.push(m[1].replace(/\\([()\\])/g, "$1"));
    }
    for (const arr of streamText.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
      const parts: string[] = [];
      for (const seg of arr[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)) {
        parts.push(seg[1].replace(/\\([()\\])/g, "$1"));
      }
      if (parts.length) texts.push(parts.join(""));
    }
  };

  for (const m of latin.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const rawSlice = m[1];
    try {
      const inflated = zlib.inflateSync(Buffer.from(rawSlice, "latin1")).toString("latin1");
      collectTextOperators(inflated);
    } catch {
      collectTextOperators(rawSlice);
    }
  }

  if (texts.length === 0) {
    collectTextOperators(latin);
  }
  return texts.join(" ").replace(/\s+/g, " ").trim();
}

export function extractFileContent(filePath: string, ext: string): string {
  const buf = fs.readFileSync(filePath);
  if (ext === ".json" || ext === ".md" || ext === ".txt") {
    return buf.toString("utf8");
  }
  if (ext === ".csv") {
    return extractCsvText(buf.toString("utf8"));
  }
  if (ext === ".xlsx") {
    return extractXlsxText(buf);
  }
  if (ext === ".pdf") {
    return extractPdfText(buf);
  }
  return "";
}

function chunkText(text: string, maxChars = 900): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < normalized.length) {
    let end = Math.min(cursor + maxChars, normalized.length);
    if (end < normalized.length) {
      const lastBreak = normalized.lastIndexOf("\n", end);
      if (lastBreak > cursor + maxChars * 0.4) {
        end = lastBreak;
      }
    }
    chunks.push(normalized.slice(cursor, end).trim());
    cursor = end;
  }
  return chunks.filter(Boolean);
}

export class DataIndexer {
  private watcher: FSWatcher | null = null;
  private status: IndexStatusInfo = {
    dataFolderPath: "",
    fileCount: 0,
    chunkCount: 0,
    machines: [],
    lastIndexedAt: null,
    indexing: false,
    watching: false,
  };
  private reindexTimer: NodeJS.Timeout | null = null;
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  getStatus(): IndexStatusInfo {
    return { ...this.status };
  }

  private walkFiles(
    rootDir: string,
    currentDir: string,
    maxBytes: number,
    outFiles: Array<{ fullPath: string; relativePath: string; ext: string; modifiedAt: string; sizeBytes: number }>
  ): void {
    if (!fs.existsSync(currentDir)) return;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        this.walkFiles(rootDir, fullPath, maxBytes, outFiles);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!SUPPORTED_EXTS.has(ext)) continue;
        const stat = fs.statSync(fullPath);
        if (stat.size > maxBytes) continue;
        const relativePath = path.relative(rootDir, fullPath).replace(/\\/g, "/");
        outFiles.push({
          fullPath,
          relativePath,
          ext,
          modifiedAt: stat.mtime.toISOString(),
          sizeBytes: stat.size,
        });
      }
    }
  }

  async reindex(dataFolderPath: string, maxFileSizeMb = 25): Promise<IndexStatusInfo> {
    this.status.indexing = true;
    this.status.dataFolderPath = dataFolderPath;
    this.status.error = undefined;

    try {
      if (!fs.existsSync(dataFolderPath)) {
        this.status.indexing = false;
        this.status.error = "Data folder not found";
        return this.getStatus();
      }

      const maxBytes = Math.max(1, maxFileSizeMb) * 1024 * 1024;
      const discovered: Array<{
        fullPath: string;
        relativePath: string;
        ext: string;
        modifiedAt: string;
        sizeBytes: number;
      }> = [];
      this.walkFiles(dataFolderPath, dataFolderPath, maxBytes, discovered);

      const filesMeta: Array<{
        relativePath: string;
        machine: string;
        fileType: string;
        modifiedAt: string;
        chunkCount: number;
      }> = [];
      const chunks: IndexedChunkInput[] = [];

      for (const f of discovered) {
        const machine = inferMachineFromRelPath(f.relativePath);
        let text = "";
        try {
          text = extractFileContent(f.fullPath, f.ext);
        } catch (err) {
          logger.warn("Indexer", `Skipping unreadable file ${f.relativePath}`, {
            error: String(err),
          });
        }
        const fileChunks = chunkText(text);
        filesMeta.push({
          relativePath: f.relativePath,
          machine,
          fileType: f.ext.slice(1),
          modifiedAt: f.modifiedAt,
          chunkCount: fileChunks.length,
        });
        fileChunks.forEach((content, idx) => {
          chunks.push({
            relativePath: f.relativePath,
            machine,
            fileType: f.ext.slice(1),
            modifiedAt: f.modifiedAt,
            chunkIndex: idx,
            content,
          });
        });
      }

      this.db.replaceIndex(filesMeta, chunks);
      const stats = this.db.getIndexStats();
      this.status = {
        ...this.status,
        fileCount: stats.fileCount,
        chunkCount: stats.chunkCount,
        machines: stats.machines,
        lastIndexedAt: new Date().toISOString(),
        indexing: false,
      };
      logger.info("Indexer", "Re-indexed data folder", {
        files: stats.fileCount,
        chunks: stats.chunkCount,
        machines: stats.machines,
      });
      return this.getStatus();
    } catch (err) {
      this.status.indexing = false;
      this.status.error = String(err);
      logger.error("Indexer", "Failed to index data folder", { error: String(err) });
      return this.getStatus();
    }
  }

  startWatcher(dataFolderPath: string, enabled: boolean, maxFileSizeMb = 25): void {
    this.stopWatcher();
    if (!enabled || !fs.existsSync(dataFolderPath)) return;

    this.watcher = chokidar.watch(dataFolderPath, {
      ignoreInitial: true,
      ignored: /(^|[/\\])(\.|node_modules)/,
      awaitWriteFinish: { stabilityThreshold: 350, pollInterval: 100 },
    });

    const scheduleReindex = () => {
      if (this.reindexTimer) clearTimeout(this.reindexTimer);
      this.reindexTimer = setTimeout(() => {
        void this.reindex(dataFolderPath, maxFileSizeMb);
      }, 450);
    };

    this.watcher.on("add", scheduleReindex);
    this.watcher.on("change", scheduleReindex);
    this.watcher.on("unlink", scheduleReindex);
    this.status.watching = true;
  }

  stopWatcher(): void {
    if (this.reindexTimer) {
      clearTimeout(this.reindexTimer);
      this.reindexTimer = null;
    }
    if (this.watcher) {
      void this.watcher.close();
      this.watcher = null;
    }
    this.status.watching = false;
  }

  listFileTree(dataFolderPath: string): FileTreeNode[] {
    if (!fs.existsSync(dataFolderPath)) return [];

    const buildNode = (dir: string): FileTreeNode[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
        if (a.isDirectory() && !b.isDirectory()) return -1;
        if (!a.isDirectory() && b.isDirectory()) return 1;
        return a.name.localeCompare(b.name);
      });

      const nodes: FileTreeNode[] = [];
      for (const entry of entries) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        const full = path.join(dir, entry.name);
        const rel = path.relative(dataFolderPath, full).replace(/\\/g, "/");
        if (entry.isDirectory()) {
          nodes.push({
            name: entry.name,
            relativePath: rel,
            kind: "dir",
            children: buildNode(full),
          });
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (!SUPPORTED_EXTS.has(ext)) continue;
          const stat = fs.statSync(full);
          nodes.push({
            name: entry.name,
            relativePath: rel,
            kind: "file",
            machine: inferMachineFromRelPath(rel),
            ext: ext.slice(1),
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          });
        }
      }
      return nodes;
    };

    return buildNode(dataFolderPath);
  }

  readDataFile(dataFolderPath: string, relativePath: string, startLine?: number, endLine?: number): {
    relativePath: string;
    content: string;
    totalLines: number;
  } {
    const { resolvedPath, relativePath: safeRel } = resolveSandboxedPath(
      dataFolderPath,
      relativePath
    );
    if (!fs.existsSync(resolvedPath) || fs.statSync(resolvedPath).isDirectory()) {
      throw new Error(`File not found: ${relativePath}`);
    }
    const ext = path.extname(resolvedPath).toLowerCase();
    const raw = extractFileContent(resolvedPath, ext);
    const lines = raw.split(/\r?\n/);
    if (startLine !== undefined || endLine !== undefined) {
      const s = Math.max(1, startLine ?? 1) - 1;
      const e = Math.min(lines.length, endLine ?? lines.length);
      return {
        relativePath: safeRel,
        content: lines.slice(s, e).join("\n"),
        totalLines: lines.length,
      };
    }
    return {
      relativePath: safeRel,
      content: raw,
      totalLines: lines.length,
    };
  }

  listMachines(dataFolderPath: string): string[] {
    const machinesDir = path.join(dataFolderPath, "machines");
    if (!fs.existsSync(machinesDir)) return [];
    return fs
      .readdirSync(machinesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  }

  getMachineSpec(dataFolderPath: string, machine: string): Record<string, unknown> {
    const safeMachine = machine.replace(/[^A-Za-z0-9_-]/g, "");
    const { resolvedPath } = resolveSandboxedPath(
      dataFolderPath,
      `machines/${safeMachine}/specs.json`
    );
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`No specs.json found for machine '${machine}'.`);
    }
    return JSON.parse(fs.readFileSync(resolvedPath, "utf8")) as Record<string, unknown>;
  }

  listMachineSpecs(dataFolderPath: string): MachineSpecSummary[] {
    const out: MachineSpecSummary[] = [];
    for (const m of this.listMachines(dataFolderPath)) {
      try {
        const raw = this.getMachineSpec(dataFolderPath, m);
        out.push({
          machine: String(raw.machine ?? m),
          fullName: String(raw.fullName ?? `Mexpol ${m}`),
          manufacturer: String(raw.manufacturer ?? "Mexpol"),
          limits: (raw.limits as MachineSpecSummary["limits"]) ?? {},
          safety: (raw.safety as MachineSpecSummary["safety"]) ?? {},
        });
      } catch {
        // Ignore machines without specs.json
      }
    }
    return out;
  }

  listFormulas(dataFolderPath: string, disabledNames: string[] = []): FormulaDefinition[] {
    const formulas: FormulaDefinition[] = [];
    const machines = this.listMachines(dataFolderPath);
    for (const m of machines) {
      try {
        const rel = `machines/${m}/formulas.json`;
        const { resolvedPath } = resolveSandboxedPath(dataFolderPath, rel);
        if (!fs.existsSync(resolvedPath)) continue;
        const parsed = JSON.parse(fs.readFileSync(resolvedPath, "utf8")) as FormulaDefinition[];
        for (const f of parsed) {
          formulas.push({
            ...f,
            machine: f.machine ?? m,
            sourcePath: rel,
            enabled: !disabledNames.includes(f.name),
          });
        }
      } catch (err) {
        logger.warn("Indexer", `Invalid formulas.json for machine ${m}`, {
          error: String(err),
        });
      }
    }
    return formulas;
  }
}
