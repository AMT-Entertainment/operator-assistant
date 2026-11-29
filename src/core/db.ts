import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getAppDataDir } from "./settings-store.ts";
import type {
  ChatMessageRecord,
  ChatSessionRecord,
  FavoriteCalculationRecord,
  WrongAnswerReport,
} from "./types.ts";
import { logger } from "./logger.ts";

export interface IndexedChunkInput {
  relativePath: string;
  machine: string;
  fileType: string;
  modifiedAt: string;
  chunkIndex: number;
  content: string;
}

export interface SearchChunkHit {
  relativePath: string;
  machine: string;
  fileType: string;
  modifiedAt: string;
  content: string;
  rank: number;
}

/**
 * Clean read-only external SQL database adapter interface.
 * Implement this interface to add MSSQL or Postgres adapters without touching UI or tools.
 */
export interface ExternalSqlAdapter {
  readonly kind: "sqlite" | "mssql" | "postgres";
  testConnection(): Promise<{ ok: boolean; message: string; tables?: string[] }>;
  queryReadOnly(sql: string, params?: unknown[]): Promise<Array<Record<string, unknown>>>;
}

export class ReadOnlySqliteAdapter implements ExternalSqlAdapter {
  readonly kind = "sqlite" as const;
  private readonly filePath: string;
  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async testConnection(): Promise<{ ok: boolean; message: string; tables?: string[] }> {
    try {
      const db = new DatabaseSync(this.filePath, { readOnly: true });
      const rows = db
        .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name")
        .all() as Array<{ name: string }>;
      db.close();
      return {
        ok: true,
        message: `Connected read-only (${rows.length} tables)`,
        tables: rows.map((r) => r.name),
      };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  }

  async queryReadOnly(
    sql: string,
    params: unknown[] = []
  ): Promise<Array<Record<string, unknown>>> {
    const trimmed = sql.trim();
    if (!/^(SELECT|WITH|PRAGMA)\b/i.test(trimmed)) {
      throw new Error("Only read-only SELECT/WITH/PRAGMA statements are permitted.");
    }
    const db = new DatabaseSync(this.filePath, { readOnly: true });
    try {
      const stmt = db.prepare(trimmed);
      return stmt.all(...(params as Array<string | number | null>)) as Array<
        Record<string, unknown>
      >;
    } finally {
      db.close();
    }
  }
}

export class AppDatabase {
  private db: DatabaseSync;

  constructor(dbPath?: string) {
    const target = dbPath ?? path.join(getAppDataDir(), "operator-assistant.db");
    this.db = new DatabaseSync(target);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS indexed_files (
        relative_path TEXT PRIMARY KEY,
        machine TEXT NOT NULL,
        file_type TEXT NOT NULL,
        modified_at TEXT NOT NULL,
        chunk_count INTEGER NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS doc_chunks_fts USING fts5(
        relative_path,
        machine,
        file_type,
        modified_at UNINDEXED,
        chunk_index UNINDEXED,
        content
      );

      CREATE TABLE IF NOT EXISTS chat_sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        machine TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        image_data_url TEXT,
        structured_json TEXT,
        tool_traces_json TEXT,
        model_used TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS favorites (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        machine TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wrong_answer_reports (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        question TEXT NOT NULL,
        answer TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  replaceIndex(
    files: Array<{
      relativePath: string;
      machine: string;
      fileType: string;
      modifiedAt: string;
      chunkCount: number;
    }>,
    chunks: IndexedChunkInput[]
  ): void {
    this.db.exec("BEGIN");
    try {
      this.db.exec("DELETE FROM indexed_files");
      this.db.exec("DELETE FROM doc_chunks_fts");

      const insertFile = this.db.prepare(
        `INSERT INTO indexed_files (relative_path, machine, file_type, modified_at, chunk_count)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const f of files) {
        insertFile.run(f.relativePath, f.machine, f.fileType, f.modifiedAt, f.chunkCount);
      }

      const insertChunk = this.db.prepare(
        `INSERT INTO doc_chunks_fts (relative_path, machine, file_type, modified_at, chunk_index, content)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const c of chunks) {
        insertChunk.run(
          c.relativePath,
          c.machine,
          c.fileType,
          c.modifiedAt,
          c.chunkIndex,
          c.content
        );
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      logger.error("AppDatabase", "Index replacement failed", { error: String(err) });
      throw err;
    }
  }

  searchChunks(query: string, machine?: string, limit = 6): SearchChunkHit[] {
    const cleaned = query
      .trim()
      .replace(/["'*^(){}[\]:]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2)
      .slice(0, 8);

    if (cleaned.length === 0) {
      return [];
    }

    // Build safe FTS5 OR prefix query
    const ftsQuery = cleaned.map((t) => `"${t}"*`).join(" OR ");
    const hasMachineFilter = machine && machine !== "ALL";

    try {
      const sql = hasMachineFilter
        ? `SELECT relative_path, machine, file_type, modified_at, content, bm25(doc_chunks_fts) AS rank
           FROM doc_chunks_fts
           WHERE doc_chunks_fts MATCH ? AND (machine = ? OR machine = 'SHARED' OR machine = 'MATERIALS')
           ORDER BY rank LIMIT ?`
        : `SELECT relative_path, machine, file_type, modified_at, content, bm25(doc_chunks_fts) AS rank
           FROM doc_chunks_fts
           WHERE doc_chunks_fts MATCH ?
           ORDER BY rank LIMIT ?`;

      const stmt = this.db.prepare(sql);
      const rows = (hasMachineFilter
        ? stmt.all(ftsQuery, machine, limit)
        : stmt.all(ftsQuery, limit)) as Array<{
        relative_path: string;
        machine: string;
        file_type: string;
        modified_at: string;
        content: string;
        rank: number;
      }>;

      return rows.map((r) => ({
        relativePath: r.relative_path,
        machine: r.machine,
        fileType: r.file_type,
        modifiedAt: r.modified_at,
        content: r.content,
        rank: r.rank,
      }));
    } catch (err) {
      logger.warn("AppDatabase", "FTS search fallback", { error: String(err) });
      return [];
    }
  }

  getIndexStats(): { fileCount: number; chunkCount: number; machines: string[] } {
    const fileRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM indexed_files")
      .get() as { cnt: number };
    const chunkRow = this.db
      .prepare("SELECT COALESCE(SUM(chunk_count), 0) AS cnt FROM indexed_files")
      .get() as { cnt: number };
    const machineRows = this.db
      .prepare(
        "SELECT DISTINCT machine FROM indexed_files WHERE machine NOT IN ('SHARED','MATERIALS','ROOT') ORDER BY machine"
      )
      .all() as Array<{ machine: string }>;

    return {
      fileCount: fileRow?.cnt ?? 0,
      chunkCount: chunkRow?.cnt ?? 0,
      machines: machineRows.map((m) => m.machine),
    };
  }

  upsertSession(session: ChatSessionRecord): void {
    this.db
      .prepare(
        `INSERT INTO chat_sessions (id, title, machine, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, machine = excluded.machine, updated_at = excluded.updated_at`
      )
      .run(session.id, session.title, session.machine, session.createdAt, session.updatedAt);
  }

  listSessions(limit = 50): ChatSessionRecord[] {
    return this.db
      .prepare(
        `SELECT id, title, machine, created_at AS createdAt, updated_at AS updatedAt
         FROM chat_sessions ORDER BY updated_at DESC LIMIT ?`
      )
      .all(limit) as unknown as ChatSessionRecord[];
  }

  deleteSession(id: string): void {
    this.db.prepare("DELETE FROM chat_sessions WHERE id = ?").run(id);
  }

  clearHistory(): void {
    this.db.exec("DELETE FROM chat_messages; DELETE FROM chat_sessions;");
  }

  /** Remove all locally stored application data (source documents are untouched). */
  clearAllUserData(): void {
    this.db.exec(`
      DELETE FROM chat_messages;
      DELETE FROM chat_sessions;
      DELETE FROM favorites;
      DELETE FROM wrong_answer_reports;
      DELETE FROM indexed_files;
      DELETE FROM doc_chunks_fts;
    `);
  }

  pruneOldHistory(retentionDays: number): void {
    if (retentionDays <= 0) return;
    const cutoff = new Date(Date.now() - retentionDays * 86400_000).toISOString();
    this.db.prepare("DELETE FROM chat_sessions WHERE updated_at < ?").run(cutoff);
  }

  saveMessage(msg: ChatMessageRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO chat_messages
         (id, session_id, role, text, image_data_url, structured_json, tool_traces_json, model_used, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        msg.id,
        msg.sessionId,
        msg.role,
        msg.text,
        msg.imageDataUrl ?? null,
        msg.structured ? JSON.stringify(msg.structured) : null,
        msg.toolTraces ? JSON.stringify(msg.toolTraces) : null,
        msg.modelUsed ?? null,
        msg.createdAt
      );
  }

  getMessages(sessionId: string): ChatMessageRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, session_id, role, text, image_data_url, structured_json, tool_traces_json, model_used, created_at
         FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC`
      )
      .all(sessionId) as Array<{
      id: string;
      session_id: string;
      role: "user" | "assistant";
      text: string;
      image_data_url: string | null;
      structured_json: string | null;
      tool_traces_json: string | null;
      model_used: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      role: r.role,
      text: r.text,
      imageDataUrl: r.image_data_url ?? undefined,
      structured: r.structured_json ? JSON.parse(r.structured_json) : null,
      toolTraces: r.tool_traces_json ? JSON.parse(r.tool_traces_json) : undefined,
      modelUsed: r.model_used ?? undefined,
      createdAt: r.created_at,
    }));
  }

  addFavorite(fav: FavoriteCalculationRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO favorites (id, title, machine, result_json, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(fav.id, fav.title, fav.machine, JSON.stringify(fav.result), fav.createdAt);
  }

  listFavorites(): FavoriteCalculationRecord[] {
    const rows = this.db
      .prepare("SELECT id, title, machine, result_json, created_at FROM favorites ORDER BY created_at DESC")
      .all() as Array<{
      id: string;
      title: string;
      machine: string;
      result_json: string;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      machine: r.machine,
      result: JSON.parse(r.result_json),
      createdAt: r.created_at,
    }));
  }

  deleteFavorite(id: string): void {
    this.db.prepare("DELETE FROM favorites WHERE id = ?").run(id);
  }

  saveWrongAnswerReport(report: WrongAnswerReport): void {
    this.db
      .prepare(
        `INSERT INTO wrong_answer_reports (id, session_id, message_id, question, answer, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        report.id,
        report.sessionId,
        report.messageId,
        report.question,
        report.answer,
        report.reason,
        report.createdAt
      );
  }

  listWrongAnswerReports(): WrongAnswerReport[] {
    return this.db
      .prepare(
        `SELECT id, session_id AS sessionId, message_id AS messageId, question, answer, reason, created_at AS createdAt
         FROM wrong_answer_reports ORDER BY created_at DESC LIMIT 50`
      )
      .all() as unknown as WrongAnswerReport[];
  }
}
