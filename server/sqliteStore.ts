import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type SqliteEntity = 'project' | 'template';

function dataDir(): string {
  const fromEnv = (process.env.VLS_DATA_DIR || '').trim();
  if (fromEnv) return fromEnv;
  return path.join(os.homedir(), '.visual-learning-studio');
}

let db: DatabaseSync | null = null;
let dbPath = '';

export function isSqliteEnabled(): boolean {
  const raw = (process.env.STORAGE_BACKEND || '').trim().toLowerCase();
  if (raw === 'sqlite' || raw === 'file') return true;
  if (raw === 'indexeddb' || raw === 'memory' || raw === 'none') return false;
  return process.env.VLS_DESKTOP === '1';
}

export function getSqlitePath(): string {
  return dbPath || path.join(dataDir(), 'studio.sqlite');
}

export function openSqliteStore(): { path: string } {
  if (db) return { path: dbPath };
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  dbPath = path.join(dir, 'studio.sqlite');
  db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY NOT NULL,
      updated_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY NOT NULL,
      updated_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );
  `);
  return { path: dbPath };
}

function requireDb(): DatabaseSync {
  if (!db) openSqliteStore();
  return db as DatabaseSync;
}

export function listEntities(kind: SqliteEntity): unknown[] {
  const table = kind === 'project' ? 'projects' : 'templates';
  const rows = requireDb()
    .prepare(`SELECT payload FROM ${table} ORDER BY updated_at DESC`)
    .all() as Array<{ payload: string }>;
  return rows.map((r) => JSON.parse(r.payload));
}

export function getEntity(kind: SqliteEntity, id: string): unknown | null {
  const table = kind === 'project' ? 'projects' : 'templates';
  const row = requireDb()
    .prepare(`SELECT payload FROM ${table} WHERE id = ?`)
    .get(id) as { payload: string } | undefined;
  return row ? JSON.parse(row.payload) : null;
}

export function putEntity(kind: SqliteEntity, id: string, payload: unknown, updatedAt: string): void {
  const table = kind === 'project' ? 'projects' : 'templates';
  requireDb()
    .prepare(
      `INSERT INTO ${table} (id, updated_at, payload) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, payload = excluded.payload`
    )
    .run(id, updatedAt, JSON.stringify(payload));
}

export function deleteEntity(kind: SqliteEntity, id: string): void {
  const table = kind === 'project' ? 'projects' : 'templates';
  requireDb().prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
}

export function countEntities(kind: SqliteEntity): number {
  const table = kind === 'project' ? 'projects' : 'templates';
  const row = requireDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return Number(row.n) || 0;
}

export function sqliteUsageBytes(): number {
  try {
    return fs.statSync(getSqlitePath()).size;
  } catch {
    return 0;
  }
}

export function replaceAllEntities(
  kind: SqliteEntity,
  items: Array<{ id: string; updatedAt?: string; payload: unknown }>
): number {
  const table = kind === 'project' ? 'projects' : 'templates';
  const database = requireDb();
  database.exec('BEGIN');
  try {
    database.prepare(`DELETE FROM ${table}`).run();
    const ins = database.prepare(
      `INSERT INTO ${table} (id, updated_at, payload) VALUES (?, ?, ?)`
    );
    for (const item of items) {
      ins.run(item.id, item.updatedAt || new Date().toISOString(), JSON.stringify(item.payload));
    }
    database.exec('COMMIT');
    return items.length;
  } catch (err) {
    database.exec('ROLLBACK');
    throw err;
  }
}
