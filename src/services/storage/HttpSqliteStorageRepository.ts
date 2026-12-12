import { Project, Template, WorkspaceBackupFile } from '../../types';
import { DEFAULT_TEMPLATES } from '../../utils/demoData';
import { normalizeProject } from '../../utils/knowledgeHelpers';
import { StorageRepository, StorageUsageInfo } from './StorageRepository';

const PREF_PREFIX = 'vls_pref_';

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let payload: { data?: T; error?: string } | null = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!res.ok || !payload || payload.data === undefined) {
    throw new Error(payload?.error || `Error de almacenamiento (${res.status}).`);
  }
  return payload.data;
}

/** Projects/templates live in the desktop SQLite file; UI prefs stay in localStorage. */
export class HttpSqliteStorageRepository implements StorageRepository {
  async listProjects(): Promise<Project[]> {
    const projects = await api<Project[]>('/api/storage/projects');
    return projects.map(normalizeProject).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getProject(id: string): Promise<Project | null> {
    try {
      const item = await api<Project>(`/api/storage/projects/${encodeURIComponent(id)}`);
      return normalizeProject(item);
    } catch {
      return null;
    }
  }

  async saveProject(project: Project): Promise<void> {
    const updated: Project = { ...project, updatedAt: new Date().toISOString() };
    await api(`/api/storage/projects/${encodeURIComponent(updated.id)}`, {
      method: 'PUT',
      body: JSON.stringify(updated),
    });
  }

  async deleteProject(id: string): Promise<void> {
    await api(`/api/storage/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async listTemplates(): Promise<Template[]> {
    let items = await api<Template[]>('/api/storage/templates');
    if (items.length === 0) {
      for (const tpl of DEFAULT_TEMPLATES) {
        await this.saveTemplate(tpl);
      }
      items = [...DEFAULT_TEMPLATES];
    }
    return items.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
  }

  async saveTemplate(template: Template): Promise<void> {
    await api(`/api/storage/templates/${encodeURIComponent(template.id)}`, {
      method: 'PUT',
      body: JSON.stringify(template),
    });
  }

  async deleteTemplate(id: string): Promise<void> {
    await api(`/api/storage/templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async getStorageUsage(): Promise<StorageUsageInfo> {
    const status = await api<{
      usedBytes: number;
      projectCount: number;
      templateCount: number;
    }>('/api/storage/status');
    return {
      usedBytes: status.usedBytes,
      quotaBytes: null,
      projectCount: status.projectCount,
      templateCount: status.templateCount,
    };
  }

  async exportBackup(): Promise<WorkspaceBackupFile> {
    const [projects, templates] = await Promise.all([this.listProjects(), this.listTemplates()]);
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
    return api('/api/storage/import-backup', {
      method: 'POST',
      body: JSON.stringify(backup),
    });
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
      // ignore
    }
  }
}
