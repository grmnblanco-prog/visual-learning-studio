import { useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  FileImage,
  FileSpreadsheet,
  FileText,
  Globe,
  Link2,
  Loader2,
  Plus,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { Project, Source, SourceAccessRole } from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  SOURCE_FILE_ACCEPT,
  SOURCE_FILE_HINT,
  buildPastedSource,
  buildSourceFromFile,
} from '../../services/ingestion/sourceBuilders';
import {
  buildSourceFromUrlIngest,
  validatePublicResourceUrl,
} from '../../utils/urlResource';

interface IngestionPanelProps {
  project: Project;
  onAddSource: (source: Source, logMessage?: string) => void;
  onUpdateSource?: (source: Source) => void;
  onDeleteSource: (sourceId: string) => void;
  onOpenKnowledgeExtractor: () => void;
}

const SOURCE_ROLE_LABELS: Record<SourceAccessRole, string> = {
  contenido_completo: 'Contenido completo / sustancial',
  fragmento_parcial: 'Fragmento o capítulo parcial',
  portada_bibliografica: 'Solo portada / ficha bibliográfica',
};

export function IngestionPanel({
  project,
  onAddSource,
  onUpdateSource,
  onDeleteSource,
  onOpenKnowledgeExtractor,
}: IngestionPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [ingestingUrl, setIngestingUrl] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [processingFile, setProcessingFile] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'error' | 'warning' | 'ok'; text: string } | null>(null);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(
    project.sources[0]?.id ?? null
  );

  const registerSource = (source: Source, warningMessage?: string) => {
    const duplicate = project.sources.find((s) => s.contentHash === source.contentHash);
    if (duplicate) {
      setStatusMessage({
        type: 'warning',
        text: `Fuente duplicada detectada: el contenido coincide con "${duplicate.title}" (${source.contentHash}).`,
      });
      return;
    }
    onAddSource(source);
    setExpandedSourceId(source.id);
    setStatusMessage(
      warningMessage
        ? { type: 'warning', text: warningMessage }
        : { type: 'ok', text: `Fuente "${source.title}" segmentada en ${source.segments.length} fragmentos trazables.` }
    );
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteContent.trim()) {
      setStatusMessage({ type: 'error', text: 'Pega o escribe contenido antes de añadir la fuente.' });
      return;
    }
    const title = pasteTitle.trim() || `Notas manuales (${project.sources.length + 1})`;
    registerSource(buildPastedSource(project.id, title, pasteContent));
    setPasteTitle('');
    setPasteContent('');
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validatePublicResourceUrl(urlInput);
    if (!check.valid || !check.canonicalUrl) {
      setStatusMessage({ type: 'error', text: check.error || 'Ingresa un enlace válido.' });
      return;
    }

    setIngestingUrl(true);
    setStatusMessage(null);
    try {
      const res = await aiProvider.ingestUrlResource(check.canonicalUrl, {
        outputLanguage: project.outputLanguage,
        depthLevel: project.depthLevel,
        targetAudience: project.targetAudience,
      });
      const built = buildSourceFromUrlIngest(project.id, res.data);
      const duplicate = project.sources.find((s) => s.contentHash === built.contentHash);
      if (duplicate) {
        setStatusMessage({
          type: 'warning',
          text: `Este enlace coincide con una fuente ya cargada ("${duplicate.title}").`,
        });
        return;
      }
      onAddSource(built);
      setExpandedSourceId(built.id);
      setUrlInput('');
      setStatusMessage({
        type: 'ok',
        text: `Recurso "${built.title}" importado y segmentado en ${built.segments.length} fragmentos trazables.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo importar el enlace.',
      });
    } finally {
      setIngestingUrl(false);
    }
  };

  const handleFiles = async (files: FileList | File[]) => {
    const fileList = Array.from(files);
    for (const file of fileList) {
      try {
        setProcessingFile(file.name);
        const { source, warning } = await buildSourceFromFile(project.id, file);
        registerSource(source, warning);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error procesando archivo';
        setStatusMessage({ type: 'error', text: `${file.name}: ${msg}` });
      } finally {
        setProcessingFile(null);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Ingesta de Fuentes
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Carga documentos, notas, tablas o imágenes para segmentarlos con trazabilidad estricta.
          </p>
        </div>
        {project.sources.length > 0 && (
          <button
            type="button"
            onClick={onOpenKnowledgeExtractor}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 cursor-pointer whitespace-nowrap"
          >
            Ir al Motor de Conocimiento
          </button>
        )}
      </div>

      {statusMessage && (
        <div
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${
            statusMessage.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
              : statusMessage.type === 'warning'
              ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files.length > 0) {
              void handleFiles(e.dataTransfer.files);
            }
          }}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
            isDragging
              ? 'border-blue-500 bg-blue-50/70 dark:border-blue-400 dark:bg-blue-950/30'
              : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-900/50'
          }`}
        >
          {processingFile ? (
            <div className="flex flex-col items-center gap-2 py-6">
              <Loader2 className="h-8 w-8 animate-spin text-blue-600 dark:text-blue-400" />
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Analizando &ldquo;{processingFile}&rdquo; con IA multimodal...
              </p>
            </div>
          ) : (
            <>
              <Upload className="h-8 w-8 text-slate-400 dark:text-slate-500" />
              <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                Arrastra archivos aquí o selecciónalos desde tu equipo
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {SOURCE_FILE_HINT}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                accept={SOURCE_FILE_ACCEPT}
                onChange={(e) => {
                  if (e.target.files) {
                    void handleFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                Seleccionar archivos
              </button>
            </>
          )}
        </div>

        {/* Paste text form */}
        <form
          onSubmit={handlePasteSubmit}
          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="space-y-3">
            <div>
              <label htmlFor="paste-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Título de la fuente o nota
              </label>
              <input
                id="paste-title"
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="Ej. Apuntes de clase — Unidad 2"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="paste-body" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Pegar texto o Markdown
              </label>
              <textarea
                id="paste-body"
                rows={4}
                value={pasteContent}
                onChange={(e) => setPasteContent(e.target.value)}
                placeholder="Pega artículos, transcripciones, temarios o notas estructuradas con # encabezados..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Añadir texto como fuente
            </button>
          </div>
        </form>
      </div>

      {/* URL / Video source import */}
      <form
        onSubmit={(e) => void handleUrlSubmit(e)}
        className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-end dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex-1">
          <label
            htmlFor="ingest-url-input"
            className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            <Link2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            Importar desde enlace de video o recurso web
          </label>
          <input
            id="ingest-url-input"
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=... o https://..."
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <button
          type="submit"
          disabled={ingestingUrl}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-600 cursor-pointer shrink-0"
        >
          {ingestingUrl ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          {ingestingUrl ? 'Extrayendo enlace...' : 'Importar enlace'}
        </button>
      </form>

      {/* Sources list */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          Fuentes cargadas ({project.sources.length})
        </h3>
        {project.sources.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            Aún no hay fuentes cargadas. Sube un archivo o pega texto arriba para comenzar la extracción de conocimiento.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {project.sources.map((src) => {
              const isExpanded = expandedSourceId === src.id;
              return (
                <div key={src.id} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setExpandedSourceId(isExpanded ? null : src.id)}
                      className="flex items-center gap-3 text-left cursor-pointer"
                    >
                      {src.type === 'image' ? (
                        <FileImage className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      ) : src.type === 'csv' ? (
                        <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : src.type === 'video_url' ? (
                        <Video className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      ) : src.type === 'web_url' ? (
                        <Globe className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      ) : (
                        <FileText className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {src.title}
                        </div>
                        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                          {src.type.toUpperCase()} · {src.segments.length} fragmentos · {src.metadata.wordCount} palabras
                          {src.workLabel && src.workLabel !== src.title ? ` · Obra: ${src.workLabel}` : ''}
                          {src.sourceRole ? ` · ${SOURCE_ROLE_LABELS[src.sourceRole]}` : ''}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2">
                      {src.metadata.sourceUrl && /^https?:\/\//i.test(src.metadata.sourceUrl) && (
                        <a
                          href={src.metadata.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Abrir enlace original de ${src.title}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-300 dark:hover:bg-blue-950/40"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Enlace
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedSourceId(isExpanded ? null : src.id)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {isExpanded ? 'Ocultar fragmentos' : 'Ver fragmentos'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Eliminar fuente ${src.title}`}
                        onClick={() => onDeleteSource(src.id)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-4 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                      {(src.sourceRole === 'portada_bibliografica' ||
                        src.metadata.bibliographicInfo?.isBookCover) && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <div className="font-semibold">
                              Acceso limitado a portada o ficha bibliográfica
                            </div>
                            <p className="mt-0.5 leading-relaxed">
                              {src.metadata.bibliographicInfo?.contentAccessWarning ||
                                'Una portada permite identificar título y autor, pero no equivale a tener acceso al contenido del libro. Carga capítulos o texto completo para un análisis profundo.'}
                            </p>
                          </div>
                        </div>
                      )}

                      {onUpdateSource && (
                        <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950/50">
                          <div>
                            <label
                              htmlFor={`work-label-${src.id}`}
                              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                            >
                              Obra o documento asignado (aislamiento entre obras)
                            </label>
                            <input
                              id={`work-label-${src.id}`}
                              type="text"
                              value={src.workLabel ?? src.title}
                              onChange={(e) =>
                                onUpdateSource({ ...src, workLabel: e.target.value })
                              }
                              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`source-role-${src.id}`}
                              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                            >
                              Alcance real del material disponible
                            </label>
                            <select
                              id={`source-role-${src.id}`}
                              value={src.sourceRole ?? 'contenido_completo'}
                              onChange={(e) =>
                                onUpdateSource({
                                  ...src,
                                  sourceRole: e.target.value as SourceAccessRole,
                                })
                              }
                              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                              <option value="contenido_completo">Contenido completo / sustancial</option>
                              <option value="fragmento_parcial">Fragmento o capítulo parcial</option>
                              <option value="portada_bibliografica">Solo portada / referencia bibliográfica</option>
                            </select>
                          </div>
                        </div>
                      )}

                      {src.mediaDataUrl && (
                        <img
                          src={src.mediaDataUrl}
                          alt={src.title}
                          referrerPolicy="no-referrer"
                          className="max-h-48 rounded-lg border border-slate-200 object-contain dark:border-slate-700"
                        />
                      )}
                      {src.segments.map((seg) => (
                        <div
                          key={seg.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-slate-700 dark:text-slate-300">{seg.label}</span>
                            <span className="font-mono-tabular">{seg.id} · {seg.charCount} car.</span>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                            {seg.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
