import { Project, Template, WorkspaceBackupFile } from '../../types';
import { getStorageRepository, storageRepositorySync } from './createStorageRepository';
import type { StorageRepository, StorageUsageInfo } from './StorageRepository';

/** Facade: awaits SQLite/IndexedDB detection for async ops; prefs use the resolved (or IndexedDB) backend. */
class StorageFacade implements StorageRepository {
  listProjects(): Promise<Project[]> {
    return getStorageRepository().then((r) => r.listProjects());
  }

  getProject(id: string): Promise<Project | null> {
    return getStorageRepository().then((r) => r.getProject(id));
  }

  saveProject(project: Project): Promise<void> {
    return getStorageRepository().then((r) => r.saveProject(project));
  }

  deleteProject(id: string): Promise<void> {
    return getStorageRepository().then((r) => r.deleteProject(id));
  }

  listTemplates(): Promise<Template[]> {
    return getStorageRepository().then((r) => r.listTemplates());
  }

  saveTemplate(template: Template): Promise<void> {
    return getStorageRepository().then((r) => r.saveTemplate(template));
  }

  deleteTemplate(id: string): Promise<void> {
    return getStorageRepository().then((r) => r.deleteTemplate(id));
  }

  getStorageUsage(): Promise<StorageUsageInfo> {
    return getStorageRepository().then((r) => r.getStorageUsage());
  }

  exportBackup(): Promise<WorkspaceBackupFile> {
    return getStorageRepository().then((r) => r.exportBackup());
  }

  importBackup(
    backup: WorkspaceBackupFile
  ): Promise<{ projectsImported: number; templatesImported: number }> {
    return getStorageRepository().then((r) => r.importBackup(backup));
  }

  getPreference<T>(key: string, fallback: T): T {
    return storageRepositorySync().getPreference(key, fallback);
  }

  setPreference<T>(key: string, value: T): void {
    storageRepositorySync().setPreference(key, value);
  }
}

export const storageRepository: StorageRepository = new StorageFacade();
