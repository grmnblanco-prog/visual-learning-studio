import { Project, Template, WorkspaceBackupFile } from '../../types';
import { DEFAULT_TEMPLATES } from '../../utils/demoData';
import { normalizeProject } from '../../utils/knowledgeHelpers';
import { StorageRepository, StorageUsageInfo } from './StorageRepository';

const DB_NAME = 'visual-learning-studio-db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_TEMPLATES = 'templates';
const PREF_PREFIX = 'vls_pref_';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TEMPLATES)) {
        db.createObjectStore(STORE_TEMPLATES, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error abriendo IndexedDB'));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('Error en operación IndexedDB'));
        tx.oncomplete = () => db.close();
      })
  );
}

export class IndexedDBStorageRepository implements StorageRepository {
  async listProjects(): Promise<Project[]> {
    const projects = await runTx<Project[]>(STORE_PROJECTS, 'readonly', (store) => store.getAll());
    return projects.map(normalizeProject).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getProject(id: string): Promise<Project | null> {
    const item = await runTx<Project | undefined>(STORE_PROJECTS, 'readonly', (store) => store.get(id));
    return item ? normalizeProject(item) : null;
  }

  async saveProject(project: Project): Promise<void> {
    const updated: Project = {
      ...project,
      updatedAt: new Date().toISOString(),
    };
    await runTx(STORE_PROJECTS, 'readwrite', (store) => store.put(updated));
  }

  async deleteProject(id: string): Promise<void> {
    await runTx(STORE_PROJECTS, 'readwrite', (store) => store.delete(id));
  }

  async listTemplates(): Promise<Template[]> {
    const items = await runTx<Template[]>(STORE_TEMPLATES, 'readonly', (store) => store.getAll());
    if (items.length === 0) {
      for (const tpl of DEFAULT_TEMPLATES) {
        await runTx(STORE_TEMPLATES, 'readwrite', (store) => store.put(tpl));
      }
      return [...DEFAULT_TEMPLATES];
    }
    return items.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
  }

  async saveTemplate(template: Template): Promise<void> {
    await runTx(STORE_TEMPLATES, 'readwrite', (store) => store.put(template));
  }

  async deleteTemplate(id: string): Promise<void> {
    await runTx(STORE_TEMPLATES, 'readwrite', (store) => store.delete(id));
  }

  async getStorageUsage(): Promise<StorageUsageInfo> {
    const [projects, templates] = await Promise.all([
      this.listProjects(),
      this.listTemplates(),
    ]);
    const serialized = JSON.stringify({ projects, templates });
    const fallbackBytes = new Blob([serialized]).size;

    let quotaBytes: number | null = null;
    let usedBytes = fallbackBytes;

    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        if (typeof est.quota === 'number') quotaBytes = est.quota;
        if (typeof est.usage === 'number' && est.usage > 0) {
          usedBytes = Math.max(fallbackBytes, est.usage);
        }
      } catch {
        // Fallback to serialized payload size
      }
    }

    return {
      usedBytes,
      quotaBytes,
      projectCount: projects.length,
      templateCount: templates.length,
    };
  }

  async exportBackup(): Promise<WorkspaceBackupFile> {
    const [projects, templates] = await Promise.all([
      this.listProjects(),
      this.listTemplates(),
    ]);
    return {
      format: 'visual-learning-studio-v1',
      exportedAt: new Date().toISOString(),
      projects,
      templates,
    };
  }

  async importBackup(
    backup: WorkspaceBackupFile
  ): Promise<{ projectsImported: number; templatesImported: number }> {
    if (backup.format !== 'visual-learning-studio-v1' || !Array.isArray(backup.projects)) {
      throw new Error('El archivo no corresponde a una copia de seguridad válida (.vls.json).');
    }
    let projectsImported = 0;
    let templatesImported = 0;

    for (const p of backup.projects) {
      await runTx(STORE_PROJECTS, 'readwrite', (store) => store.put(p));
      projectsImported += 1;
    }

    if (Array.isArray(backup.templates)) {
      for (const t of backup.templates) {
        await runTx(STORE_TEMPLATES, 'readwrite', (store) => store.put(t));
        templatesImported += 1;
      }
    }

    return { projectsImported, templatesImported };
  }

  getPreference<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`${PREF_PREFIX}${key}`);
      if (raw === null) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  setPreference<T>(key: string, value: T): void {
    try {
      localStorage.setItem(`${PREF_PREFIX}${key}`, JSON.stringify(value));
    } catch {
      // Ignore quota errors on preferences
    }
  }
}
