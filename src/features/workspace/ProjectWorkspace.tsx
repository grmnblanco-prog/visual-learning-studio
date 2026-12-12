import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  BrainCircuit,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  History,
  Layers,
  LayoutGrid,
  Loader2,
  Network,
  PenTool,
  Presentation as PresentationIcon,
  RotateCcw,
  Scale,
  Settings,
  UploadCloud,
} from 'lucide-react';
import {
  ApprovalState,
  KnowledgeGraph,
  ProductionKind,
  Project,
  Source,
  StudioGenerationTask,
  StudioOptionKey,
  VersionSnapshot,
} from '../../types';
import { createUid } from '../../utils/knowledgeHelpers';
import { IngestionPanel } from '../ingestion/IngestionPanel';
import {
  KnowledgeEngineView,
  SelectedKnowledgeRef,
} from '../knowledge/KnowledgeEngineView';
import { CarouselEditor } from '../carousel-editor/CarouselEditor';
import { MindMapEditor } from '../mindmap-editor/MindMapEditor';
import { VisualSynthesisStudio } from '../sketchnote-infographic/VisualSynthesisStudio';
import { PresentationEditor } from '../presentation-editor/PresentationEditor';
import { AudiovisualPlanner } from '../audiovisual-planner/AudiovisualPlanner';
import { AssessmentStudio } from '../assessment-studio/AssessmentStudio';
import { CriticalActionStudio } from '../analysis-studio/CriticalActionStudio';

export type WorkspaceTab =
  | 'ingestion'
  | 'knowledge'
  | 'carousel'
  | 'mindmap'
  | 'visual'
  | 'presentation'
  | 'audiovisual'
  | 'assessment'
  | 'analysis';

interface ProjectWorkspaceProps {
  project: Project;
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  onBackToDashboard: () => void;
  onEditProjectConfig: () => void;
  onSaveProject: (updated: Project) => void;
  generationTasks?: StudioGenerationTask[];
  onRetryStudioOptions?: (failedKeys: StudioOptionKey[]) => void;
  onDismissGenerationTasks?: () => void;
}

export function ProjectWorkspace({
  project,
  activeTab,
  onChangeTab,
  onBackToDashboard,
  onEditProjectConfig,
  onSaveProject,
  generationTasks = [],
  onRetryStudioOptions,
  onDismissGenerationTasks,
}: ProjectWorkspaceProps) {
  const [selectedKnowledgeRef, setSelectedKnowledgeRef] =
    useState<SelectedKnowledgeRef | null>(null);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [showAiLogs, setShowAiLogs] = useState(false);

  const pushSnapshot = (
    proj: Project,
    productKind: ProductionKind | 'knowledge',
    productId: string,
    label: string,
    payload: unknown
  ): VersionSnapshot[] => {
    const snap: VersionSnapshot = {
      id: createUid('ver'),
      projectId: proj.id,
      productKind,
      productId,
      label,
      createdAt: new Date().toISOString(),
      payload: JSON.parse(JSON.stringify(payload)),
    };
    return [snap, ...proj.versions].slice(0, 20);
  };

  const handleAddSource = (source: Source) => {
    onSaveProject({
      ...project,
      sources: [...project.sources, source],
    });
  };

  const handleUpdateSource = (updatedSource: Source) => {
    onSaveProject({
      ...project,
      sources: project.sources.map((s) => (s.id === updatedSource.id ? updatedSource : s)),
    });
  };

  const handleDeleteSource = (sourceId: string) => {
    onSaveProject({
      ...project,
      sources: project.sources.filter((s) => s.id !== sourceId),
    });
  };

  const handleUpdateKnowledge = (
    kg: KnowledgeGraph,
    label?: string,
    aiLog?: Project['aiLogs'][0]
  ) => {
    const versions = label
      ? pushSnapshot(project, 'knowledge', kg.id, label, kg)
      : project.versions;
    onSaveProject({
      ...project,
      knowledge: kg,
      versions,
      aiLogs: aiLog ? [aiLog, ...project.aiLogs].slice(0, 30) : project.aiLogs,
    });
  };

  const getActiveProductMeta = (): {
    kind: ProductionKind | 'knowledge';
    id: string;
    title: string;
    approval: ApprovalState;
    payload: unknown;
  } | null => {
    if (activeTab === 'knowledge' && project.knowledge) {
      return {
        kind: 'knowledge',
        id: project.knowledge.id,
        title: 'Motor de Conocimiento',
        approval: 'pendiente',
        payload: project.knowledge,
      };
    }
    if (activeTab === 'carousel' && project.carousels[0]) {
      return {
        kind: 'carousel',
        id: project.carousels[0].id,
        title: project.carousels[0].title,
        approval: project.carousels[0].approval,
        payload: project.carousels,
      };
    }
    if (activeTab === 'mindmap' && project.mindMaps[0]) {
      return {
        kind: 'mindmap',
        id: project.mindMaps[0].id,
        title: project.mindMaps[0].title,
        approval: project.mindMaps[0].approval,
        payload: project.mindMaps,
      };
    }
    if (activeTab === 'visual' && project.sketchnotes[0]) {
      return {
        kind: 'sketchnote',
        id: project.sketchnotes[0].id,
        title: project.sketchnotes[0].title,
        approval: project.sketchnotes[0].approval,
        payload: project.sketchnotes,
      };
    }
    if (activeTab === 'presentation' && project.presentations[0]) {
      return {
        kind: 'presentation',
        id: project.presentations[0].id,
        title: project.presentations[0].title,
        approval: project.presentations[0].approval,
        payload: project.presentations,
      };
    }
    if (activeTab === 'audiovisual' && project.storyboards[0]) {
      return {
        kind: 'audiovisual',
        id: project.storyboards[0].id,
        title: project.storyboards[0].title,
        approval: project.storyboards[0].approval,
        payload: project.storyboards,
      };
    }
    if (activeTab === 'assessment' && project.assessments[0]) {
      return {
        kind: 'assessment',
        id: project.assessments[0].id,
        title: project.assessments[0].title,
        approval: project.assessments[0].approval,
        payload: project.assessments,
      };
    }
    if (activeTab === 'analysis' && (project.criticalAnalyses ?? [])[0]) {
      const analyses = project.criticalAnalyses ?? [];
      return {
        kind: 'analysis',
        id: analyses[0].id,
        title: analyses[0].title,
        approval: analyses[0].approval,
        payload: analyses,
      };
    }
    return null;
  };

  const activeMeta = getActiveProductMeta();

  const updateProductApproval = (next: ApprovalState) => {
    if (!activeMeta) return;
    if (activeMeta.kind === 'carousel') {
      onSaveProject({
        ...project,
        carousels: project.carousels.map((c, idx) =>
          idx === 0 ? { ...c, approval: next } : c
        ),
      });
    } else if (activeMeta.kind === 'mindmap') {
      onSaveProject({
        ...project,
        mindMaps: project.mindMaps.map((m, idx) =>
          idx === 0 ? { ...m, approval: next } : m
        ),
      });
    } else if (activeMeta.kind === 'sketchnote') {
      onSaveProject({
        ...project,
        sketchnotes: project.sketchnotes.map((s, idx) =>
          idx === 0 ? { ...s, approval: next } : s
        ),
      });
    } else if (activeMeta.kind === 'presentation') {
      onSaveProject({
        ...project,
        presentations: project.presentations.map((p, idx) =>
          idx === 0 ? { ...p, approval: next } : p
        ),
      });
    } else if (activeMeta.kind === 'audiovisual') {
      onSaveProject({
        ...project,
        storyboards: project.storyboards.map((s, idx) =>
          idx === 0 ? { ...s, approval: next } : s
        ),
      });
    } else if (activeMeta.kind === 'assessment') {
      onSaveProject({
        ...project,
        assessments: project.assessments.map((a, idx) =>
          idx === 0 ? { ...a, approval: next } : a
        ),
      });
    } else if (activeMeta.kind === 'analysis') {
      onSaveProject({
        ...project,
        criticalAnalyses: (project.criticalAnalyses ?? []).map((a, idx) =>
          idx === 0 ? { ...a, approval: next } : a
        ),
      });
    }
  };

  const handleSaveManualSnapshot = () => {
    if (!activeMeta) return;
    const label =
      snapshotLabel.trim() ||
      `Instantánea (${activeMeta.title.slice(0, 22)})`;
    const versions = pushSnapshot(
      project,
      activeMeta.kind,
      activeMeta.id,
      label,
      activeMeta.payload
    );
    onSaveProject({ ...project, versions });
    setSnapshotLabel('');
  };

  const handleRestoreVersion = (snap: VersionSnapshot) => {
    if (!snap.payload) return;
    if (snap.productKind === 'knowledge') {
      onSaveProject({ ...project, knowledge: snap.payload as KnowledgeGraph });
      onChangeTab('knowledge');
    } else if (snap.productKind === 'carousel' && Array.isArray(snap.payload)) {
      onSaveProject({ ...project, carousels: snap.payload });
      onChangeTab('carousel');
    } else if (snap.productKind === 'mindmap' && Array.isArray(snap.payload)) {
      onSaveProject({ ...project, mindMaps: snap.payload });
      onChangeTab('mindmap');
    } else if (snap.productKind === 'sketchnote' && Array.isArray(snap.payload)) {
      onSaveProject({ ...project, sketchnotes: snap.payload });
      onChangeTab('visual');
    } else if (snap.productKind === 'infographic' && Array.isArray(snap.payload)) {
      onSaveProject({ ...project, infographics: snap.payload });
      onChangeTab('visual');
    } else if (snap.productKind === 'presentation' && Array.isArray(snap.payload)) {
      onSaveProject({ ...project, presentations: snap.payload });
      onChangeTab('presentation');
    } else if (snap.productKind === 'audiovisual' && Array.isArray(snap.payload)) {
      onSaveProject({ ...project, storyboards: snap.payload });
      onChangeTab('audiovisual');
    } else if (snap.productKind === 'assessment' && Array.isArray(snap.payload)) {
      onSaveProject({ ...project, assessments: snap.payload });
      onChangeTab('assessment');
    } else if (snap.productKind === 'analysis' && Array.isArray(snap.payload)) {
      onSaveProject({ ...project, criticalAnalyses: snap.payload });
      onChangeTab('analysis');
    }
  };

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    count?: number;
    icon: typeof BrainCircuit;
  }> = [
    { id: 'ingestion', label: 'Fuentes e Ingesta', count: project.sources.length, icon: UploadCloud },
    { id: 'knowledge', label: 'Motor de Conocimiento', icon: BrainCircuit },
    { id: 'carousel', label: 'Carruseles', count: project.carousels.length, icon: LayoutGrid },
    { id: 'mindmap', label: 'Mapas Mentales', count: project.mindMaps.length, icon: Network },
    {
      id: 'visual',
      label: 'Sketchnotes e Infografías',
      count: project.sketchnotes.length + project.infographics.length,
      icon: PenTool,
    },
    {
      id: 'presentation',
      label: 'Presentaciones',
      count: project.presentations.length,
      icon: PresentationIcon,
    },
    {
      id: 'audiovisual',
      label: 'Guion y Storyboard',
      count: project.storyboards.length,
      icon: Film,
    },
    {
      id: 'assessment',
      label: 'Manuales y Evaluación',
      count: project.manuals.length + project.assessments.length,
      icon: BookOpenCheck,
    },
    {
      id: 'analysis',
      label: 'Análisis y Acción',
      count: (project.criticalAnalyses ?? []).length,
      icon: Scale,
    },
  ];

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] flex-col">
      {/* Workspace Project Sub-Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToDashboard}
            aria-label="Volver al panel principal"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Panel
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {project.name}
            </h1>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
              {project.category} · Nivel {project.depthLevel} · {project.targetAudience}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAiLogs((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Clock className="h-3.5 w-3.5" />
            Registro IA ({project.aiLogs.length})
          </button>
          <button
            type="button"
            onClick={onEditProjectConfig}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" />
            Configurar
          </button>
        </div>
      </div>

      {showAiLogs && (
        <div className="border-b border-slate-200 bg-slate-50 px-6 py-3 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>Registro de ejecuciones de IA</span>
            <button
              type="button"
              onClick={() => setShowAiLogs(false)}
              className="text-blue-600 hover:underline cursor-pointer"
            >
              Cerrar
            </button>
          </div>
          {project.aiLogs.length === 0 ? (
            <p className="mt-1 text-xs text-slate-500">Sin ejecuciones registradas aún en esta sesión.</p>
          ) : (
            <div className="mt-2 max-h-32 overflow-y-auto space-y-1 font-mono-tabular text-[11px] text-slate-600 dark:text-slate-400">
              {project.aiLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-4">
                  <span>
                    {log.capability} · {log.model} · {log.status}
                  </span>
                  <span>
                    {log.durationMs} ms · {new Date(log.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3-Panel Studio Grid */}
      <div className="flex flex-1 flex-col lg:flex-row">
        {/* LEFT PANEL: Sources & Products Navigation */}
        <aside
          aria-label="Navegación del proyecto"
          className="border-b border-slate-200 bg-white p-4 lg:w-[238px] lg:shrink-0 lg:border-b-0 lg:border-r dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="space-y-1">
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Producción del estudio
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeTab(item.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.count !== undefined && (
                    <span className="font-mono-tabular shrink-0 text-[11px] text-slate-400">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center justify-between px-2 pb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Fuentes ({project.sources.length})
              </span>
              <button
                type="button"
                onClick={() => onChangeTab('ingestion')}
                className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
              >
                Gestionar
              </button>
            </div>
            {project.sources.length === 0 ? (
              <p className="px-2 text-xs text-slate-500">Sin fuentes cargadas.</p>
            ) : (
              <ul className="space-y-1">
                {project.sources.map((src) => (
                  <li key={src.id}>
                    <button
                      type="button"
                      onClick={() => onChangeTab('ingestion')}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{src.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* CENTER PANEL: Specialized Editor Stage */}
        <main className="flex-1 min-w-0 bg-slate-50 p-5 overflow-y-auto dark:bg-slate-950">
          {generationTasks.length > 0 && (
            <section
              aria-label="Progreso de generación del estudio"
              className="mb-5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {generationTasks.some((t) => t.status === 'running' || t.status === 'pending')
                      ? 'Generando opciones de Studio desde tu enlace...'
                      : 'Producción automática desde enlace finalizada'}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {generationTasks.filter((t) => t.status === 'done').length} de{' '}
                    {generationTasks.length} completadas
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {generationTasks.some((t) => t.status === 'error') &&
                    !generationTasks.some((t) => t.status === 'running') &&
                    onRetryStudioOptions && (
                      <button
                        type="button"
                        onClick={() => {
                          const failedKeys = generationTasks
                            .filter((t) => t.status === 'error' && t.key !== 'knowledge')
                            .map((t) => t.key as StudioOptionKey);
                          onRetryStudioOptions(failedKeys);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reintentar fallidas
                      </button>
                    )}
                  {!generationTasks.some((t) => t.status === 'running' || t.status === 'pending') &&
                    onDismissGenerationTasks && (
                      <button
                        type="button"
                        onClick={onDismissGenerationTasks}
                        className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                      >
                        Ocultar
                      </button>
                    )}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {generationTasks.map((task) => (
                  <div
                    key={task.key}
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                      task.status === 'done'
                        ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                        : task.status === 'error'
                        ? 'border-red-200 bg-red-50/70 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200'
                        : task.status === 'running'
                        ? 'border-blue-200 bg-blue-50/70 text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                    }`}
                  >
                    {task.status === 'running' ? (
                      <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-blue-600 dark:text-blue-400" />
                    ) : task.status === 'done' ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : task.status === 'error' ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                    ) : (
                      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold truncate">{task.label}</div>
                      {task.error && (
                        <div className="mt-0.5 max-h-24 overflow-y-auto break-words text-[11px] leading-tight opacity-90">
                          {task.error}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {activeTab === 'ingestion' && (
            <IngestionPanel
              project={project}
              onAddSource={handleAddSource}
              onUpdateSource={handleUpdateSource}
              onDeleteSource={handleDeleteSource}
              onOpenKnowledgeExtractor={() => onChangeTab('knowledge')}
            />
          )}

          {activeTab === 'knowledge' && (
            <KnowledgeEngineView
              project={project}
              onUpdateKnowledge={handleUpdateKnowledge}
              onSelectItem={setSelectedKnowledgeRef}
              selectedItemId={selectedKnowledgeRef?.id ?? null}
            />
          )}

          {activeTab === 'carousel' && (
            <CarouselEditor
              project={project}
              onUpdateCarousels={(carousels, label, aiLog) => {
                const versions = label
                  ? pushSnapshot(project, 'carousel', carousels[0]?.id ?? 'car', label, carousels)
                  : project.versions;
                onSaveProject({
                  ...project,
                  carousels,
                  versions,
                  aiLogs: aiLog ? [aiLog, ...project.aiLogs] : project.aiLogs,
                });
              }}
            />
          )}

          {activeTab === 'mindmap' && (
            <MindMapEditor
              project={project}
              onUpdateMindMaps={(mindMaps, label, aiLog) => {
                const versions = label
                  ? pushSnapshot(project, 'mindmap', mindMaps[0]?.id ?? 'mm', label, mindMaps)
                  : project.versions;
                onSaveProject({
                  ...project,
                  mindMaps,
                  versions,
                  aiLogs: aiLog ? [aiLog, ...project.aiLogs] : project.aiLogs,
                });
              }}
            />
          )}

          {activeTab === 'visual' && (
            <VisualSynthesisStudio
              project={project}
              onUpdateSketchnotes={(sketchnotes, label, aiLog) => {
                const versions = label
                  ? pushSnapshot(project, 'sketchnote', sketchnotes[0]?.id ?? 'sk', label, sketchnotes)
                  : project.versions;
                onSaveProject({
                  ...project,
                  sketchnotes,
                  versions,
                  aiLogs: aiLog ? [aiLog, ...project.aiLogs] : project.aiLogs,
                });
              }}
              onUpdateInfographics={(infographics, label, aiLog) => {
                const versions = label
                  ? pushSnapshot(project, 'infographic', infographics[0]?.id ?? 'inf', label, infographics)
                  : project.versions;
                onSaveProject({
                  ...project,
                  infographics,
                  versions,
                  aiLogs: aiLog ? [aiLog, ...project.aiLogs] : project.aiLogs,
                });
              }}
            />
          )}

          {activeTab === 'presentation' && (
            <PresentationEditor
              project={project}
              onUpdatePresentations={(presentations, label, aiLog) => {
                const versions = label
                  ? pushSnapshot(
                      project,
                      'presentation',
                      presentations[0]?.id ?? 'pres',
                      label,
                      presentations
                    )
                  : project.versions;
                onSaveProject({
                  ...project,
                  presentations,
                  versions,
                  aiLogs: aiLog ? [aiLog, ...project.aiLogs] : project.aiLogs,
                });
              }}
            />
          )}

          {activeTab === 'audiovisual' && (
            <AudiovisualPlanner
              project={project}
              onUpdateStoryboards={(storyboards, label, aiLog) => {
                const versions = label
                  ? pushSnapshot(
                      project,
                      'audiovisual',
                      storyboards[0]?.id ?? 'sb',
                      label,
                      storyboards
                    )
                  : project.versions;
                onSaveProject({
                  ...project,
                  storyboards,
                  versions,
                  aiLogs: aiLog ? [aiLog, ...project.aiLogs] : project.aiLogs,
                });
              }}
            />
          )}

          {activeTab === 'assessment' && (
            <AssessmentStudio
              project={project}
              onUpdateManualsAndAssessments={(manuals, assessments, label, aiLog) => {
                const versions = label
                  ? pushSnapshot(
                      project,
                      'assessment',
                      assessments[0]?.id ?? 'ass',
                      label,
                      assessments
                    )
                  : project.versions;
                onSaveProject({
                  ...project,
                  manuals,
                  assessments,
                  versions,
                  aiLogs: aiLog ? [aiLog, ...project.aiLogs] : project.aiLogs,
                });
              }}
            />
          )}

          {activeTab === 'analysis' && (
            <CriticalActionStudio
              project={project}
              onUpdateAnalyses={(criticalAnalyses, label, aiLog) => {
                const versions = label
                  ? pushSnapshot(
                      project,
                      'analysis',
                      criticalAnalyses[0]?.id ?? 'ca',
                      label,
                      criticalAnalyses
                    )
                  : project.versions;
                onSaveProject({
                  ...project,
                  criticalAnalyses,
                  versions,
                  aiLogs: aiLog ? [aiLog, ...project.aiLogs] : project.aiLogs,
                });
              }}
            />
          )}
        </main>

        {/* RIGHT PANEL: Contextual Inspector, Citations, Versions & Approval */}
        <aside
          aria-label="Panel contextual"
          className="border-t border-slate-200 bg-white p-4 lg:w-[270px] lg:shrink-0 lg:border-t-0 lg:border-l dark:border-slate-800 dark:bg-slate-900 space-y-6"
        >
          {/* Contextual Citations / Properties */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Inspección y Trazabilidad
            </h3>

            {selectedKnowledgeRef && activeTab === 'knowledge' ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 dark:border-slate-800 dark:bg-slate-950">
                <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                  {selectedKnowledgeRef.section} · {selectedKnowledgeRef.origin}
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {selectedKnowledgeRef.title}
                </div>
                {selectedKnowledgeRef.citations.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin cita textual vinculada.</p>
                ) : (
                  <div className="space-y-2 pt-1">
                    {selectedKnowledgeRef.citations.map((cit) => (
                      <div
                        key={cit.id}
                        className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {cit.sourceTitle}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-500">
                          {cit.segmentLabel} ({cit.segmentId})
                        </div>
                        <p className="mt-1.5 italic text-slate-600 dark:text-slate-400">
                          &ldquo;{cit.excerpt}&rdquo;
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                {activeMeta ? (
                  <>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {activeMeta.title}
                    </div>
                    <p className="mt-1">
                      Reglas activas:{' '}
                      {project.automationRules.preserveManualEditsByDefault
                        ? 'Ediciones manuales protegidas'
                        : 'Sobrescritura permitida'}
                    </p>
                  </>
                ) : (
                  'Selecciona un ítem de conocimiento (icono ojo) o abre una producción para inspeccionar su trazabilidad.'
                )}
              </div>
            )}
          </section>

          {/* Human Approval Controls */}
          {activeMeta && activeMeta.kind !== 'knowledge' && (
            <section className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Revisión y Aprobación
              </h3>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['aprobado', 'Aprobado'],
                    ['pendiente', 'Pendiente'],
                    ['revisar', 'Revisar'],
                  ] as const
                ).map(([state, label]) => (
                  <button
                    key={state}
                    type="button"
                    onClick={() => updateProductApproval(state)}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                      activeMeta.approval === state
                        ? state === 'aprobado'
                          ? 'bg-emerald-600 text-white'
                          : state === 'revisar'
                          ? 'bg-amber-600 text-white'
                          : 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {activeMeta.approval === state && <Check className="h-3 w-3" />}
                    {label}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Version History */}
          <section className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <History className="h-3.5 w-3.5" />
              <span>Historial de versiones</span>
            </div>

            {activeMeta && (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.target.value)}
                  placeholder="Etiqueta de versión..."
                  aria-label="Etiqueta para nueva versión"
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleSaveManualSnapshot}
                  className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 cursor-pointer shrink-0"
                >
                  Guardar
                </button>
              </div>
            )}

            {project.versions.length === 0 ? (
              <p className="text-xs text-slate-500">Sin instantáneas guardadas todavía.</p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {project.versions.map((ver) => (
                  <div
                    key={ver.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {ver.label}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-mono-tabular">
                        {ver.productKind} · {new Date(ver.createdAt).toLocaleTimeString()}
                      </span>
                      {Boolean(ver.payload) && (
                        <button
                          type="button"
                          onClick={() => handleRestoreVersion(ver)}
                          className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restaurar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Quick Project Objectives */}
          {project.learningObjectives.length > 0 && (
            <section className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Layers className="h-3.5 w-3.5" />
                <span>Objetivos del proyecto</span>
              </div>
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                {project.learningObjectives.map((obj, i) => (
                  <li key={i}>• {obj}</li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
