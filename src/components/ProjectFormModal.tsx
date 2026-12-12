import { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  ClipboardPaste,
  FileText,
  Globe,
  Layers,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  AutomationRules,
  DepthLevel,
  Project,
  Source,
  StudioOptionKey,
  UrlIngestResult,
} from '../types';
import { aiProvider } from '../services/ai/GeminiAIProvider';
import {
  SOURCE_FILE_ACCEPT,
  SOURCE_FILE_HINT,
  buildPastedSource,
  buildSourceFromFile,
} from '../services/ingestion/sourceBuilders';
import {
  ALL_STUDIO_OPTIONS,
  DEFAULT_STUDIO_OPTIONS,
  STUDIO_OPTION_DEFINITIONS,
  buildSourceFromUrlIngest,
  validatePublicResourceUrl,
} from '../utils/urlResource';

/** Sources collected before the project exists; App re-binds them to the new project id. */
export const PENDING_PROJECT_ID = 'pending';

interface PendingSource {
  source: Source;
  origin: 'link' | 'file' | 'text';
  warning?: string;
}

export interface ProjectFormValues {
  name: string;
  description: string;
  category: string;
  outputLanguage: string;
  targetAudience: string;
  depthLevel: DepthLevel;
  learningObjectives: string[];
  automationRules: AutomationRules;
  urlIngest?: UrlIngestResult;
  /** Files, links and notes collected in the "archivo" and "manual" modes. */
  sources?: Source[];
  selectedStudioOptions?: StudioOptionKey[];
}

interface ProjectFormModalProps {
  isOpen: boolean;
  initialProject?: Project | null;
  onClose: () => void;
  onSubmit: (values: ProjectFormValues) => void | Promise<void>;
}

type CreationMode = 'url' | 'file' | 'manual';

const ORIGIN_ICON = { link: Link2, file: FileText, text: ClipboardPaste } as const;

export function ProjectFormModal({
  isOpen,
  initialProject,
  onClose,
  onSubmit,
}: ProjectFormModalProps) {
  const [creationMode, setCreationMode] = useState<CreationMode>('url');
  const [sourceUrl, setSourceUrl] = useState('');
  const [analyzingUrl, setAnalyzingUrl] = useState(false);
  const [analyzedResult, setAnalyzedResult] = useState<UrlIngestResult | null>(null);
  const [selectedStudioOptions, setSelectedStudioOptions] =
    useState<StudioOptionKey[]>(DEFAULT_STUDIO_OPTIONS);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Educación y Didáctica');
  const [outputLanguage, setOutputLanguage] = useState('Español');
  const [targetAudience, setTargetAudience] = useState('');
  const [depthLevel, setDepthLevel] = useState<DepthLevel>('intermedio');
  const [objectivesText, setObjectivesText] = useState('');
  const [requireApprovalAfterExtraction, setRequireApprovalAfterExtraction] = useState(true);
  const [requireApprovalBeforeExport, setRequireApprovalBeforeExport] = useState(false);
  const [preserveManualEditsByDefault, setPreserveManualEditsByDefault] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingSources, setPendingSources] = useState<PendingSource[]>([]);
  const [collecting, setCollecting] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [extraUrl, setExtraUrl] = useState('');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [showPaste, setShowPaste] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setPendingSources([]);
    setCollecting(null);
    setExtraUrl('');
    setPasteTitle('');
    setPasteText('');
    setShowPaste(false);
    if (initialProject) {
      setCreationMode('manual');
      setSourceUrl('');
      setAnalyzedResult(null);
      setName(initialProject.name);
      setDescription(initialProject.description);
      setCategory(initialProject.category);
      setOutputLanguage(initialProject.outputLanguage);
      setTargetAudience(initialProject.targetAudience);
      setDepthLevel(initialProject.depthLevel);
      setObjectivesText(initialProject.learningObjectives.join('\n'));
      setRequireApprovalAfterExtraction(initialProject.automationRules.requireApprovalAfterExtraction);
      setRequireApprovalBeforeExport(initialProject.automationRules.requireApprovalBeforeExport);
      setPreserveManualEditsByDefault(initialProject.automationRules.preserveManualEditsByDefault);
    } else {
      setCreationMode('url');
      setSourceUrl('');
      setAnalyzedResult(null);
      setSelectedStudioOptions(DEFAULT_STUDIO_OPTIONS);
      setName('');
      setDescription('');
      setCategory('Educación y Didáctica');
      setOutputLanguage('Español');
      setTargetAudience('Estudiantes y profesionales');
      setDepthLevel('intermedio');
      setObjectivesText('');
      setRequireApprovalAfterExtraction(true);
      setRequireApprovalBeforeExport(false);
      setPreserveManualEditsByDefault(true);
    }
    setAnalyzingUrl(false);
    setErrorMsg('');
  }, [isOpen, initialProject]);

  if (!isOpen) return null;

  const urlPreviewValidation = sourceUrl.trim() ? validatePublicResourceUrl(sourceUrl) : null;

  const toggleStudioOption = (key: StudioOptionKey) => {
    setSelectedStudioOptions((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const applySuggestions = (ingest: UrlIngestResult) => {
    if (!name.trim()) setName(ingest.suggestedProjectName);
    if (!description.trim()) setDescription(ingest.suggestedDescription);
    if (category === 'Educación y Didáctica' && ingest.suggestedCategory) {
      setCategory(ingest.suggestedCategory);
    }
    if (!objectivesText.trim() && ingest.suggestedObjectives.length > 0) {
      setObjectivesText(ingest.suggestedObjectives.join('\n'));
    }
  };

  const addPending = (item: PendingSource) => {
    setPendingSources((prev) =>
      prev.some((p) => p.source.contentHash === item.source.contentHash) ? prev : [...prev, item]
    );
  };

  const handleAddFiles = async (files: FileList | File[]) => {
    setErrorMsg('');
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      setCollecting(file.name);
      try {
        const { source, warning } = await buildSourceFromFile(PENDING_PROJECT_ID, file);
        addPending({ source, origin: 'file', warning });
        if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
      } catch (err) {
        errors.push(err instanceof Error ? err.message : `No se pudo leer "${file.name}".`);
      }
    }
    setCollecting(null);
    if (errors.length) setErrorMsg(errors.join(' '));
  };

  const handleAddLink = async () => {
    const check = validatePublicResourceUrl(extraUrl);
    if (!check.valid || !check.canonicalUrl) {
      setErrorMsg(check.error || 'Ingresa un enlace válido.');
      return;
    }
    setErrorMsg('');
    setCollecting(check.canonicalUrl);
    try {
      const res = await aiProvider.ingestUrlResource(check.canonicalUrl, {
        outputLanguage,
        depthLevel,
        targetAudience: targetAudience.trim() || 'Estudiantes y profesionales',
      });
      addPending({ source: buildSourceFromUrlIngest(PENDING_PROJECT_ID, res.data), origin: 'link' });
      applySuggestions(res.data);
      setExtraUrl('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo analizar el enlace.');
    } finally {
      setCollecting(null);
    }
  };

  const handleAddText = () => {
    if (!pasteText.trim()) {
      setErrorMsg('Pega o escribe el contenido antes de añadirlo.');
      return;
    }
    setErrorMsg('');
    const title = pasteTitle.trim() || `Notas (${pendingSources.length + 1})`;
    addPending({ source: buildPastedSource(PENDING_PROJECT_ID, title, pasteText), origin: 'text' });
    setPasteTitle('');
    setPasteText('');
    setShowPaste(false);
  };

  const handleAnalyzeUrl = async (): Promise<UrlIngestResult | null> => {
    const check = validatePublicResourceUrl(sourceUrl);
    if (!check.valid || !check.canonicalUrl) {
      setErrorMsg(check.error || 'Ingresa un enlace válido.');
      return null;
    }

    setErrorMsg('');
    setAnalyzingUrl(true);
    try {
      const res = await aiProvider.ingestUrlResource(check.canonicalUrl, {
        outputLanguage,
        depthLevel,
        targetAudience: targetAudience.trim() || 'Estudiantes y profesionales',
      });
      const ingest = res.data;
      setAnalyzedResult(ingest);
      applySuggestions(ingest);
      return ingest;
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo analizar el enlace proporcionado.'
      );
      return null;
    } finally {
      setAnalyzingUrl(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!targetAudience.trim()) {
      setErrorMsg('Indica el público objetivo para ajustar el tono educativo.');
      return;
    }

    if (!initialProject && creationMode === 'url') {
      const check = validatePublicResourceUrl(sourceUrl);
      if (!check.valid || !check.canonicalUrl) {
        setErrorMsg(check.error || 'Ingresa un enlace válido a un video o recurso.');
        return;
      }

      let ingest = analyzedResult;
      if (!ingest || ingest.url !== check.canonicalUrl) {
        ingest = await handleAnalyzeUrl();
        if (!ingest) return;
      }

      const finalName = name.trim() || ingest.suggestedProjectName || ingest.sourceTitle;
      const finalDescription = description.trim() || ingest.suggestedDescription;
      const finalCategory = category.trim() || ingest.suggestedCategory || 'Educación y Didáctica';
      const parsedObjectives = objectivesText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const finalObjectives =
        parsedObjectives.length > 0 ? parsedObjectives : ingest.suggestedObjectives;

      await onSubmit({
        name: finalName,
        description: finalDescription,
        category: finalCategory,
        outputLanguage: outputLanguage.trim() || 'Español',
        targetAudience: targetAudience.trim(),
        depthLevel,
        learningObjectives: finalObjectives,
        automationRules: {
          requireApprovalAfterExtraction,
          requireApprovalBeforeExport,
          preserveManualEditsByDefault,
        },
        urlIngest: ingest,
        selectedStudioOptions,
      });
      return;
    }

    const collected = initialProject ? [] : pendingSources.map((p) => p.source);
    if (!initialProject && creationMode === 'file' && collected.length === 0) {
      setErrorMsg('Carga al menos un archivo para crear el proyecto.');
      return;
    }
    const finalName = name.trim() || (creationMode === 'file' ? collected[0]?.title ?? '' : '');
    if (!finalName) {
      setErrorMsg('El nombre del proyecto es obligatorio.');
      return;
    }

    const objectives = objectivesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    await onSubmit({
      name: finalName,
      description: description.trim(),
      category: category.trim() || 'General',
      outputLanguage: outputLanguage.trim() || 'Español',
      targetAudience: targetAudience.trim(),
      depthLevel,
      learningObjectives: objectives,
      automationRules: {
        requireApprovalAfterExtraction,
        requireApprovalBeforeExport,
        preserveManualEditsByDefault,
      },
      sources: collected.length ? collected : undefined,
      selectedStudioOptions: collected.length ? selectedStudioOptions : undefined,
    });
  };

  const busy = analyzingUrl || Boolean(collecting);

  const sourceCollector = (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
          {creationMode === 'file' ? 'Archivos del proyecto *' : 'Fuentes del proyecto (opcional, combinables)'}
        </div>
        {pendingSources.length > 0 && (
          <span className="text-[11px] text-slate-500">{pendingSources.length} fuente(s)</span>
        )}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files.length) void handleAddFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-4 text-center transition-colors ${
          isDragging
            ? 'border-blue-500 bg-blue-50/70 dark:border-blue-400 dark:bg-blue-950/30'
            : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900/50'
        }`}
      >
        <Upload className="h-5 w-5 text-slate-400" />
        <p className="mt-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
          Arrastra archivos o{' '}
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="font-semibold text-blue-600 hover:underline disabled:opacity-50 dark:text-blue-400 cursor-pointer"
          >
            selecciónalos desde tu equipo
          </button>
        </p>
        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{SOURCE_FILE_HINT}</p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={SOURCE_FILE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            if (e.target.files?.length) void handleAddFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {creationMode === 'manual' && (
        <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={extraUrl}
              onChange={(e) => setExtraUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddLink();
                }
              }}
              placeholder="Añadir enlace: video, artículo, documento público…"
              aria-label="Enlace a añadir como fuente"
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              disabled={busy || !extraUrl.trim()}
              onClick={() => void handleAddLink()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Añadir enlace
            </button>
          </div>
          {showPaste ? (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900">
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="Título de las notas (opcional)"
                aria-label="Título del texto pegado"
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="Pega aquí texto, transcripciones, apuntes o un guion…"
                aria-label="Texto a añadir como fuente"
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPaste(false)}
                  className="rounded-md px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleAddText}
                  className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 cursor-pointer"
                >
                  Añadir texto
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowPaste(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
            >
              <ClipboardPaste className="h-3.5 w-3.5" /> Pegar texto o notas
            </button>
          )}
        </>
      )}

      {collecting && (
        <p className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" /> Procesando «{collecting}»…
        </p>
      )}

      {pendingSources.length > 0 && (
        <ul className="space-y-1.5">
          {pendingSources.map((p) => {
            const Icon = ORIGIN_ICON[p.origin];
            return (
              <li
                key={p.source.id}
                className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-900 dark:text-slate-100">{p.source.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {p.source.metadata.wordCount.toLocaleString('es')} palabras · {p.source.segments.length} fragmentos
                  </div>
                  {p.warning && <div className="text-[11px] text-amber-700 dark:text-amber-300">{p.warning}</div>}
                </div>
                <button
                  type="button"
                  aria-label={`Quitar ${p.source.title}`}
                  onClick={() => setPendingSources((prev) => prev.filter((x) => x.source.id !== p.source.id))}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
          <h2
            id="project-modal-title"
            className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
          >
            {initialProject ? 'Configuración del proyecto' : 'Crear nuevo proyecto educativo'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar ventana"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!initialProject && (
          <div
            role="tablist"
            aria-label="Modo de creación del proyecto"
            className="mt-4 grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
          >
            {(
              [
                { id: 'url', icon: Link2, label: 'Desde enlace', hint: 'Video o recurso web' },
                { id: 'file', icon: Upload, label: 'Desde archivo', hint: 'PDF, Word, texto, imagen' },
                { id: 'manual', icon: Layers, label: 'Manual', hint: 'Combina varias fuentes' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={creationMode === tab.id}
                disabled={busy}
                onClick={() => {
                  setCreationMode(tab.id);
                  setErrorMsg('');
                }}
                className={`flex flex-col items-center justify-center rounded-md px-2 py-1.5 text-center transition-colors disabled:opacity-60 cursor-pointer ${
                  creationMode === tab.id
                    ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-900 dark:text-blue-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                  <tab.icon className="h-3.5 w-3.5 shrink-0" />
                  {tab.label}
                </span>
                <span className="text-[10px] font-normal opacity-80">{tab.hint}</span>
              </button>
            ))}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {!initialProject && creationMode === 'url' && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <label
                  htmlFor="proj-source-url"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Enlace al video o recurso web *
                </label>
                <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                  <input
                    id="proj-source-url"
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => {
                      setSourceUrl(e.target.value);
                      if (analyzedResult) setAnalyzedResult(null);
                    }}
                    placeholder="https://www.youtube.com/watch?v=... o https://..."
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={analyzingUrl || !sourceUrl.trim()}
                    onClick={() => void handleAnalyzeUrl()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    {analyzingUrl ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    )}
                    {analyzingUrl ? 'Analizando...' : 'Analizar enlace'}
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {urlPreviewValidation?.valid ? (
                    <span className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-300">
                      {urlPreviewValidation.resourceType === 'video' ? (
                        <Video className="h-3.5 w-3.5" />
                      ) : (
                        <Globe className="h-3.5 w-3.5" />
                      )}
                      Detectado: {urlPreviewValidation.resourceType === 'video' ? 'Video' : 'Recurso web'} ({urlPreviewValidation.provider})
                    </span>
                  ) : (
                    <span>
                      Compatible con YouTube, Vimeo, artículos, documentación y recursos públicos.
                    </span>
                  )}
                </div>
              </div>

              {analyzedResult && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                  <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Recurso analizado: {analyzedResult.sourceTitle}
                  </div>
                  <p className="mt-1 text-emerald-800 dark:text-emerald-300">
                    {analyzedResult.detectedConcepts.slice(0, 5).join(' · ')}
                  </p>
                </div>
              )}

            </div>
          )}

          {!initialProject && (creationMode === 'file' || creationMode === 'manual') && sourceCollector}

          {!initialProject && (creationMode === 'url' || pendingSources.length > 0) && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Opciones de Studio a generar automáticamente
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Incluye la extracción base en el Motor de Conocimiento a partir de{' '}
                      {creationMode === 'url' ? 'el enlace' : 'todas las fuentes cargadas'}.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedStudioOptions(ALL_STUDIO_OPTIONS)}
                      className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                    >
                      Todas
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedStudioOptions(DEFAULT_STUDIO_OPTIONS)}
                      className="text-[11px] font-medium text-slate-600 hover:underline dark:text-slate-400 cursor-pointer"
                    >
                      Esenciales
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedStudioOptions([])}
                      className="text-[11px] font-medium text-slate-600 hover:underline dark:text-slate-400 cursor-pointer"
                    >
                      Solo conocimiento
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {STUDIO_OPTION_DEFINITIONS.map((opt) => {
                    const checked = selectedStudioOptions.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                          checked
                            ? 'border-blue-300 bg-blue-50/70 dark:border-blue-800 dark:bg-blue-950/30'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleStudioOption(opt.key)}
                          className="sr-only"
                        />
                        {checked ? (
                          <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        ) : (
                          <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {opt.label}
                          </div>
                          <div className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                            {opt.description}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="proj-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {creationMode === 'url' && !initialProject
                  ? 'Nombre del proyecto (opcional: se autocompleta del enlace)'
                  : creationMode === 'file' && !initialProject
                  ? 'Nombre del proyecto (opcional: se toma del archivo)'
                  : 'Nombre del proyecto *'}
              </label>
              <input
                id="proj-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  creationMode === 'url' && !initialProject
                    ? 'Se detectará automáticamente del recurso si lo dejas vacío'
                    : 'Ej. Arquitectura de Microservicios para Equipos'
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {(creationMode !== 'url' || initialProject || analyzedResult) && (
              <>
                <div className="sm:col-span-2">
                  <label htmlFor="proj-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Descripción
                  </label>
                  <textarea
                    id="proj-desc"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Alcance del material y propósito pedagógico..."
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="proj-cat" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Categoría
                  </label>
                  <input
                    id="proj-cat"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="proj-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Idioma de salida
              </label>
              <select
                id="proj-lang"
                value={outputLanguage}
                onChange={(e) => setOutputLanguage(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="Español">Español</option>
                <option value="Inglés">Inglés</option>
                <option value="Portugués">Portugués</option>
                <option value="Francés">Francés</option>
              </select>
            </div>

            <div>
              <label htmlFor="proj-audience" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Público objetivo *
              </label>
              <input
                id="proj-audience"
                type="text"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="Docentes, desarrolladores junior, directivos..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="proj-depth" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nivel de profundidad
              </label>
              <select
                id="proj-depth"
                value={depthLevel}
                onChange={(e) => setDepthLevel(e.target.value as DepthLevel)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="basico">Básico</option>
                <option value="intermedio">Intermedio</option>
                <option value="avanzado">Avanzado</option>
              </select>
            </div>

            {(creationMode !== 'url' || initialProject || analyzedResult) && (
              <div className="sm:col-span-2">
                <label htmlFor="proj-obj" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Objetivos de aprendizaje (uno por línea)
                </label>
                <textarea
                  id="proj-obj"
                  rows={3}
                  value={objectivesText}
                  onChange={(e) => setObjectivesText(e.target.value)}
                  placeholder="Comprender los fundamentos del tema&#10;Aplicar el procedimiento en casos reales"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            )}
          </div>

          <fieldset className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
            <legend className="px-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reglas de automatización guiada
            </legend>
            <div className="mt-2 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireApprovalAfterExtraction}
                  onChange={(e) => setRequireApprovalAfterExtraction(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <span>Requerir revisión humana del Motor de Conocimiento antes de generar producciones.</span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireApprovalBeforeExport}
                  onChange={(e) => setRequireApprovalBeforeExport(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <span>Advertir si un producto aún no está aprobado antes de exportarlo.</span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveManualEditsByDefault}
                  onChange={(e) => setPreserveManualEditsByDefault(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <span>Preservar ediciones manuales por defecto durante regeneraciones parciales con IA.</span>
              </label>
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-600 cursor-pointer"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {initialProject
                ? 'Guardar cambios'
                : analyzingUrl
                ? 'Analizando enlace...'
                : collecting
                ? 'Procesando fuentes...'
                : creationMode === 'url' || pendingSources.length > 0
                ? selectedStudioOptions.length > 0
                  ? `Crear y generar Studio (${selectedStudioOptions.length})`
                  : creationMode === 'url'
                  ? 'Crear desde enlace'
                  : `Crear con ${pendingSources.length} fuente(s)`
                : 'Crear proyecto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
