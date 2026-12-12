import { IndexedDBStorageRepository } from './IndexedDBStorageRepository';
import { HttpSqliteStorageRepository } from './HttpSqliteStorageRepository';
import type { StorageRepository } from './StorageRepository';

let resolved: StorageRepository | null = null;
let resolvePromise: Promise<StorageRepository> | null = null;

async function detectRepository(): Promise<StorageRepository> {
  try {
    const res = await fetch('/api/storage/status', { cache: 'no-store' });
    if (res.ok) {
      const payload = (await res.json()) as { data?: { sqliteEnabled?: boolean; projectCount?: number } };
      if (payload.data?.sqliteEnabled) {
        const sqlite = new HttpSqliteStorageRepository();
        // First desktop launch: migrate browser IndexedDB projects into the SQLite file.
        if ((payload.data.projectCount ?? 0) === 0) {
          try {
            const legacy = new IndexedDBStorageRepository();
            const projects = await legacy.listProjects();
            if (projects.length > 0) {
              const templates = await legacy.listTemplates();
              await sqlite.importBackup({
                format: 'visual-learning-studio-v1',
                exportedAt: new Date().toISOString(),
                projects,
                templates,
              });
            }
          } catch {
            // Keep SQLite empty if migration fails; user can import a .vls.json backup.
          }
        }
        return sqlite;
      }
    }
  } catch {
    // Server not ready or storage API unavailable.
  }
  return new IndexedDBStorageRepository();
}

/** Resolves once: SQLite (desktop) when the server exposes it, otherwise IndexedDB. */
export function getStorageRepository(): Promise<StorageRepository> {
  if (resolved) return Promise.resolve(resolved);
  resolvePromise ??= detectRepository().then((repo) => {
    resolved = repo;
    return repo;
  });
  return resolvePromise;
}

/** Sync accessor used after App bootstrap; falls back to IndexedDB until resolved. */
export function storageRepositorySync(): StorageRepository {
  return resolved ?? new IndexedDBStorageRepository();
}
