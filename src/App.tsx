import { useCallback, useEffect, useRef, useState } from 'react';
import { AppRoute, TopBar } from './components/TopBar';
import { ProjectFormModal, ProjectFormValues } from './components/ProjectFormModal';
import { DashboardView } from './features/dashboard/DashboardView';
import { TemplatesView } from './features/templates/TemplatesView';
import {
  ProjectWorkspace,
  WorkspaceTab,
} from './features/workspace/ProjectWorkspace';
import { storageRepository } from './services/storage/activeStorage';
import { StorageUsageInfo } from './services/storage/StorageRepository';
import { exportJsonFile } from './services/export/exportService';
import { runStudioOptionsPipeline } from './services/ai/projectFromUrlOrchestrator';
import {
  Project,
  StudioGenerationTask,
  StudioOptionKey,
  Template,
  WorkspaceBackupFile,
} from './types';
import { createDemoProject } from './utils/demoData';
import { createUid } from './utils/knowledgeHelpers';
import { CAROUSEL_PALETTES } from './utils/palettes';
import { buildSourceFromUrlIngest } from './utils/urlResource';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    storageRepository.getPreference<boolean>('darkMode', false)
  );
  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [projects, setProjects] = useState<Project[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [storageInfo, setStorageInfo] = useState<StorageUsageInfo | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('knowledge');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [generationTasksByProject, setGenerationTasksByProject] = useState<
    Record<string, StudioGenerationTask[]>
  >({});
  const mutationQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    storageRepository.setPreference('darkMode', darkMode);
  }, [darkMode]);

  const refreshData = useCallback(async () => {
    const [loadedProjects, loadedTemplates, usage] = await Promise.all([
      storageRepository.listProjects(),
      storageRepository.listTemplates(),
      storageRepository.getStorageUsage(),
    ]);

    // Preload demo project automatically on very first visit so editors are ready
    const seededFlag = storageRepository.getPreference<boolean>('demoSeeded', false);
    if (loadedProjects.length === 0 && !seededFlag) {
      const demo = createDemoProject();
      await storageRepository.saveProject(demo);
      storageRepository.setPreference('demoSeeded', true);
      const updatedProjects = await storageRepository.listProjects();
      const updatedUsage = await storageRepository.getStorageUsage();
      setProjects(updatedProjects);
      setTemplates(loadedTemplates);
      setStorageInfo(updatedUsage);
      setActiveProjectId(demo.id);
    } else {
      setProjects(loadedProjects);
      setTemplates(loadedTemplates);
      setStorageInfo(usage);
      if (!activeProjectId && loadedProjects[0]) {
        setActiveProjectId(loadedProjects[0].id);
      }
    }
    setLoading(false);
  }, [activeProjectId]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  // Support ?autostart=1 to jump straight into workspace
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' && activeProjectId) {
      setRoute('workspace');
    }
  }, [activeProjectId]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const handleSaveProject = async (updated: Project) => {
    await storageRepository.saveProject(updated);
    const list = await storageRepository.listProjects();
    const usage = await storageRepository.getStorageUsage();
    setProjects(list);
    setStorageInfo(usage);
  };

  const mutateProject = useCallback(
    async (projectId: string, updater: (current: Project) => Project) => {
      const nextTask = mutationQueueRef.current.then(async () => {
        const latest = await storageRepository.getProject(projectId);
        if (!latest) return;
        const updated = updater(latest);
        await storageRepository.saveProject(updated);
        const [list, usage] = await Promise.all([
          storageRepository.listProjects(),
          storageRepository.getStorageUsage(),
        ]);
        setProjects(list);
        setStorageInfo(usage);
      });
      mutationQueueRef.current = nextTask.catch(() => {});
      return nextTask;
    },
    []
  );

  const launchStudioPipeline = useCallback(
    (project: Project, options: StudioOptionKey[]) => {
      void runStudioOptionsPipeline(project, options, {
        mutateProject,
        onTasksChange: (tasks) => {
          setGenerationTasksByProject((prev) => ({
            ...prev,
            [project.id]: tasks,
          }));
        },
      });
    },
    [mutateProject]
  );

  const handleSubmitProjectModal = async (values: ProjectFormValues) => {
    const now = new Date().toISOString();
    if (editingProject) {
      const updated: Project = {
        ...editingProject,
        name: values.name,
        description: values.description,
        category: values.category,
        outputLanguage: values.outputLanguage,
        targetAudience: values.targetAudience,
        depthLevel: values.depthLevel,
        learningObjectives: values.learningObjectives,
        automationRules: values.automationRules,
        updatedAt: now,
      };
      await handleSaveProject(updated);
      setBanner({ type: 'ok', text: `Proyecto "${updated.name}" actualizado.` });
    } else {
      const projectId = createUid('proj');
      const initialSources = values.sources?.length
        ? values.sources.map((s) => ({ ...s, projectId }))
        : values.urlIngest
        ? [buildSourceFromUrlIngest(projectId, values.urlIngest)]
        : [];

      const created: Project = {
        id: projectId,
        name: values.name,
        description: values.description,
        category: values.category,
        outputLanguage: values.outputLanguage,
        targetAudience: values.targetAudience,
        depthLevel: values.depthLevel,
        learningObjectives: values.learningObjectives,
        automationRules: values.automationRules,
        sources: initialSources,
        knowledge: null,
        carousels: [],
        mindMaps: [],
        sketchnotes: [],
        infographics: [],
        presentations: [],
        storyboards: [],
        manuals: [],
        assessments: [],
        versions: [],
        aiLogs: [],
        createdAt: now,
        updatedAt: now,
      };
      await handleSaveProject(created);
      setActiveProjectId(created.id);
      setRoute('workspace');

      if (initialSources.length > 0) {
        setWorkspaceTab('knowledge');
        const options = values.selectedStudioOptions ?? [];
        const origin = values.sources?.length
          ? `con ${initialSources.length} fuente${initialSources.length === 1 ? '' : 's'}`
          : 'desde enlace';
        setBanner({
          type: 'ok',
          text: `Proyecto "${created.name}" creado ${origin}. Generando Motor de Conocimiento${
            options.length > 0 ? ` y ${options.length} opciones de Studio` : ''
          }...`,
        });
        launchStudioPipeline(created, options);
      } else {
        setWorkspaceTab('ingestion');
        setBanner({ type: 'ok', text: `Proyecto "${created.name}" creado.` });
      }
    }
    setModalOpen(false);
    setEditingProject(null);
  };

  const handleDeleteProject = async (id: string) => {
    await storageRepository.deleteProject(id);
    const list = await storageRepository.listProjects();
    const usage = await storageRepository.getStorageUsage();
    setProjects(list);
    setStorageInfo(usage);
    if (activeProjectId === id) {
      setActiveProjectId(list[0]?.id ?? null);
      if (route === 'workspace') setRoute('dashboard');
    }
    setBanner({ type: 'ok', text: 'Proyecto eliminado del almacenamiento local.' });
  };

  const handleLoadDemo = async () => {
    const demo = createDemoProject();
    demo.id = createUid('demo');
    demo.name = 'Neuroplasticidad y Aprendizaje Activo (Demo)';
    await storageRepository.saveProject(demo);
    const list = await storageRepository.listProjects();
    const usage = await storageRepository.getStorageUsage();
    setProjects(list);
    setStorageInfo(usage);
    setActiveProjectId(demo.id);
    setWorkspaceTab('knowledge');
    setRoute('workspace');
    setBanner({ type: 'ok', text: 'Proyecto de demostración cargado en el estudio.' });
  };

  const handleExportBackup = async () => {
    const backup = await storageRepository.exportBackup();
    exportJsonFile(
      backup,
      `visual-learning-studio-respaldo-${new Date().toISOString().slice(0, 10)}.vls.json`
    );
    setBanner({ type: 'ok', text: 'Copia de seguridad .vls.json exportada.' });
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WorkspaceBackupFile;
      const res = await storageRepository.importBackup(parsed);
      await refreshData();
      setBanner({
        type: 'ok',
        text: `Respaldo importado: ${res.projectsImported} proyectos y ${res.templatesImported} plantillas.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo importar el archivo .vls.json.',
      });
    }
  };

  const handleSaveTemplate = async (tpl: Template) => {
    await storageRepository.saveTemplate(tpl);
    setTemplates(await storageRepository.listTemplates());
  };

  const handleDeleteTemplate = async (id: string) => {
    await storageRepository.deleteTemplate(id);
    setTemplates(await storageRepository.listTemplates());
  };

  const handleApplyTemplate = async (tpl: Template) => {
    const target = activeProject ?? projects[0];
    if (!target) return;
    const updated = { ...target };

    if (tpl.kind === 'carousel' && updated.carousels[0]) {
      const pal =
        CAROUSEL_PALETTES.find((p) => p.id === tpl.config.paletteId) ?? updated.carousels[0].palette;
      updated.carousels = updated.carousels.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              palette: pal,
              format: (tpl.config.format as typeof c.format) ?? c.format,
              fontStyle: (tpl.config.fontStyle as typeof c.fontStyle) ?? c.fontStyle,
            }
          : c
      );
      setWorkspaceTab('carousel');
    } else if (tpl.kind === 'sketchnote' && updated.sketchnotes[0]) {
      updated.sketchnotes = updated.sketchnotes.map((s, idx) =>
        idx === 0
          ? {
              ...s,
              style: (tpl.config.style as typeof s.style) ?? s.style,
              paletteId: (tpl.config.paletteId as string) ?? s.paletteId,
            }
          : s
      );
      setWorkspaceTab('visual');
    } else if (tpl.kind === 'infographic' && updated.infographics[0]) {
      updated.infographics = updated.infographics.map((inf, idx) =>
        idx === 0
          ? {
              ...inf,
              structure: (tpl.config.structure as typeof inf.structure) ?? inf.structure,
              paletteId: (tpl.config.paletteId as string) ?? inf.paletteId,
            }
          : inf
      );
      setWorkspaceTab('visual');
    } else if (tpl.kind === 'presentation' && updated.presentations[0]) {
      updated.presentations = updated.presentations.map((pr, idx) =>
        idx === 0
          ? {
              ...pr,
              theme: (tpl.config.theme as typeof pr.theme) ?? pr.theme,
            }
          : pr
      );
      setWorkspaceTab('presentation');
    }

    await handleSaveProject(updated);
    setActiveProjectId(updated.id);
    setRoute('workspace');
    setBanner({ type: 'ok', text: `Plantilla "${tpl.name}" aplicada a "${updated.name}".` });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <TopBar
        activeRoute={route}
        hasActiveProject={Boolean(activeProject)}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onNavigate={(next) => {
          if (next === 'workspace' && !activeProject) return;
          setRoute(next);
        }}
        onCreateProject={() => {
          setEditingProject(null);
          setModalOpen(true);
        }}
      />

      {banner && (
        <div
          role="status"
          className={`flex items-center justify-between px-6 py-2 text-xs font-medium border-b ${
            banner.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="underline cursor-pointer"
          >
            Ocultar
          </button>
        </div>
      )}

      {loading ? (
        <div className="mx-auto max-w-6xl px-6 py-16 text-sm text-slate-500">
          Cargando estudio local...
        </div>
      ) : route === 'workspace' && activeProject ? (
        <ProjectWorkspace
          project={activeProject}
          activeTab={workspaceTab}
          onChangeTab={setWorkspaceTab}
          onBackToDashboard={() => setRoute('dashboard')}
          onEditProjectConfig={() => {
            setEditingProject(activeProject);
            setModalOpen(true);
          }}
          onSaveProject={(updated) => void handleSaveProject(updated)}
          generationTasks={generationTasksByProject[activeProject.id] ?? []}
          onRetryStudioOptions={(failedKeys) => {
            launchStudioPipeline(activeProject, failedKeys);
          }}
          onDismissGenerationTasks={() => {
            setGenerationTasksByProject((prev) => {
              const next = { ...prev };
              delete next[activeProject.id];
              return next;
            });
          }}
        />
      ) : route === 'templates' ? (
        <TemplatesView
          templates={templates}
          hasActiveProject={projects.length > 0}
          onSaveTemplate={(tpl) => void handleSaveTemplate(tpl)}
          onDeleteTemplate={(id) => void handleDeleteTemplate(id)}
          onApplyTemplate={(tpl) => void handleApplyTemplate(tpl)}
        />
      ) : (
        <DashboardView
          mode={route === 'projects' ? 'projects' : 'dashboard'}
          projects={projects}
          templates={templates}
          storageInfo={storageInfo}
          onOpenProject={(id) => {
            setActiveProjectId(id);
            const p = projects.find((x) => x.id === id);
            setWorkspaceTab(p?.knowledge ? 'knowledge' : 'ingestion');
            setRoute('workspace');
          }}
          onCreateProject={() => {
            setEditingProject(null);
            setModalOpen(true);
          }}
          onEditProject={(proj) => {
            setEditingProject(proj);
            setModalOpen(true);
          }}
          onDeleteProject={(id) => void handleDeleteProject(id)}
          onLoadDemoProject={() => void handleLoadDemo()}
          onExportBackup={() => void handleExportBackup()}
          onImportBackup={(file) => void handleImportBackup(file)}
          onOpenTemplates={() => setRoute('templates')}
          onApplyTemplate={(tpl) => void handleApplyTemplate(tpl)}
        />
      )}

      <ProjectFormModal
        isOpen={modalOpen}
        initialProject={editingProject}
        onClose={() => {
          setModalOpen(false);
          setEditingProject(null);
        }}
        onSubmit={(vals) => void handleSubmitProjectModal(vals)}
      />
    </div>
  );
}
