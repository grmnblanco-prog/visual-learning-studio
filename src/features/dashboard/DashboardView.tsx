import { useRef } from 'react';
import {
  BookOpen,
  Download,
  Edit3,
  FolderOpen,
  HardDrive,
  Plus,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { Project, Template } from '../../types';
import { StorageUsageInfo } from '../../services/storage/StorageRepository';
import {
  countKnowledgeStats,
  countProjectProductions,
} from '../../utils/knowledgeHelpers';

interface DashboardViewProps {
  mode: 'dashboard' | 'projects';
  projects: Project[];
  templates: Template[];
  storageInfo: StorageUsageInfo | null;
  onOpenProject: (projectId: string) => void;
  onCreateProject: () => void;
  onEditProject: (project: Project) => void;
  onDeleteProject: (projectId: string) => void;
  onLoadDemoProject: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onOpenTemplates: () => void;
  onApplyTemplate: (tpl: Template) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DashboardView({
  mode,
  projects,
  templates,
  storageInfo,
  onOpenProject,
  onCreateProject,
  onEditProject,
  onDeleteProject,
  onLoadDemoProject,
  onExportBackup,
  onImportBackup,
  onOpenTemplates,
  onApplyTemplate,
}: DashboardViewProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const totalProductions = projects.reduce((acc, p) => acc + countProjectProductions(p), 0);
  const totalSources = projects.reduce((acc, p) => acc + p.sources.length, 0);
  const favoriteTemplates = templates.filter((t) => t.isFavorite);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-6 py-8">
      {/* Header Hero */}
      <div className="flex flex-wrap items-end justify-between gap-6 border-b border-slate-200 pb-6 dark:border-slate-800">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            {mode === 'dashboard'
              ? 'Estudio de Producción Educativa'
              : 'Gestión de Proyectos'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Transforma apuntes, documentos y esquemas en conocimiento estructurado trazable y edita carruseles, mapas mentales, sketchnotes, guiones y evaluaciones directamente en tu navegador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 max-w-full">
          <button
            type="button"
            onClick={onLoadDemoProject}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Cargar proyecto de demostración
          </button>
          <button
            type="button"
            onClick={onCreateProject}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Crear proyecto
          </button>
        </div>
      </div>

      {/* Summary metrics */}
      {mode === 'dashboard' && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-b border-slate-200 pb-6 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Proyectos activos</div>
            <div className="font-mono-tabular mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              {projects.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Fuentes indexadas</div>
            <div className="font-mono-tabular mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              {totalSources}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Producciones creadas</div>
            <div className="font-mono-tabular mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              {totalProductions}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Almacenamiento local</div>
            <div className="font-mono-tabular mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              {storageInfo ? formatBytes(storageInfo.usedBytes) : '—'}
            </div>
          </div>
        </div>
      )}

      {/* Projects list */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            {mode === 'dashboard' ? 'Proyectos recientes' : 'Todos los proyectos'}
          </h2>
          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            {projects.length} en IndexedDB
          </span>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Aún no tienes proyectos guardados.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Crea un nuevo proyecto o carga el proyecto de demostración para explorar todos los editores.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={onLoadDemoProject}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cargar proyecto de demostración
              </button>
              <button
                type="button"
                onClick={onCreateProject}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                Nuevo proyecto
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {projects.map((proj) => {
              const kgStats = countKnowledgeStats(proj.knowledge);
              const prodCount = countProjectProductions(proj);
              return (
                <div
                  key={proj.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                >
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {proj.category} · Nivel {proj.depthLevel} · {proj.outputLanguage}
                    </div>
                    <h3 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-100">
                      {proj.name}
                    </h3>
                    {proj.description && (
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {proj.description}
                      </p>
                    )}

                    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 font-mono-tabular text-xs text-slate-600 dark:text-slate-400">
                      <span>{proj.sources.length} fuentes</span>
                      <span>
                        {kgStats.approvedItems}/{kgStats.totalItems} ítems aprobados
                      </span>
                      <span>{prodCount} producciones</span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditProject(proj)}
                        aria-label={`Configurar proyecto ${proj.name}`}
                        className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteProject(proj.id)}
                        aria-label={`Eliminar proyecto ${proj.name}`}
                        className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Abrir estudio
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Favorite Templates + Storage Backup */}
      {mode === 'dashboard' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 pt-2">
          <section className="lg:col-span-7 space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Plantillas favoritas
              </h2>
              <button
                type="button"
                onClick={onOpenTemplates}
                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
              >
                Ver todas ({templates.length})
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {favoriteTemplates.map((tpl) => (
                <div key={tpl.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Star className="h-3.5 w-3.5 text-amber-500" fill="currentColor" />
                      <span>{tpl.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {tpl.description}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={projects.length === 0}
                    onClick={() => onApplyTemplate(tpl)}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                  >
                    Usar
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-slate-500" />
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Almacenamiento local y respaldo
                </h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Tus proyectos se guardan localmente en IndexedDB. Exporta una copia completa en formato{' '}
                <span className="font-mono-tabular font-semibold">.vls.json</span> para respaldar o migrar tu espacio de trabajo.
              </p>
              {storageInfo && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono-tabular text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                  Uso actual: {formatBytes(storageInfo.usedBytes)}
                  {storageInfo.quotaBytes
                    ? ` · Cuota estimada: ${formatBytes(storageInfo.quotaBytes)}`
                    : ''}
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar .vls.json
              </button>

              <input
                ref={backupInputRef}
                type="file"
                accept=".json,.vls.json"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    onImportBackup(f);
                    e.target.value = '';
                  }
                }}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Importar respaldo
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
