import { Project, Template, WorkspaceBackupFile } from '../../types';

export interface StorageUsageInfo {
  usedBytes: number;
  quotaBytes: number | null;
  projectCount: number;
  templateCount: number;
}

export interface StorageRepository {
  listProjects(): Promise<Project[]>;
  getProject(id: string): Promise<Project | null>;
  saveProject(project: Project): Promise<void>;
  deleteProject(id: string): Promise<void>;

  listTemplates(): Promise<Template[]>;
  saveTemplate(template: Template): Promise<void>;
  deleteTemplate(id: string): Promise<void>;

  getStorageUsage(): Promise<StorageUsageInfo>;
  exportBackup(): Promise<WorkspaceBackupFile>;
  importBackup(backup: WorkspaceBackupFile): Promise<{ projectsImported: number; templatesImported: number }>;

  getPreference<T>(key: string, fallback: T): T;
  setPreference<T>(key: string, value: T): void;
}
