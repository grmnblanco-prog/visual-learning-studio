import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileUp,
  ImageIcon,
  Info,
  Loader2,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Project, Storyboard, StoryboardScene, WhiteboardSceneLayout } from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import { ImageGenerationMode, ImageProviderStatus } from '../../services/ai/AIProviderAdapter';
import {
  buildStoryboardMarkdown,
  exportJsonFile,
  exportTextFile,
} from '../../services/export/exportService';
import { createUid } from '../../utils/knowledgeHelpers';
import { parseScriptText, readScriptFile } from '../../utils/scriptImport';
import { QualityAndGuidePanel } from '../../components/QualityAndGuidePanel';
import { WhiteboardStoryboardCanvas } from '../../components/WhiteboardStoryboardCanvas';
import { WhiteboardVideoStudio } from './WhiteboardVideoStudio';

const VALID_LAYOUTS: WhiteboardSceneLayout[] = [
  'concept-focus',
  'split-diagram',
  'step-flow',
  'comparison',
  'summary-board',
];

interface AudiovisualPlannerProps {
  project: Project;
  onUpdateStoryboards: (
    items: Storyboard[],
    snapshotLabel?: string,
    aiLog?: Project['aiLogs'][0]
  ) => void;
}

export function AudiovisualPlanner({
  project,
  onUpdateStoryboards,
}: AudiovisualPlannerProps) {
  const [selectedId, setSelectedId] = useState(project.storyboards[0]?.id ?? '');
  const activeSb =
    project.storyboards.find((s) => s.id === selectedId) ?? project.storyboards[0] ?? null;

  const [durationMin, setDurationMin] = useState(2);
  const [tone, setTone] = useState<Storyboard['script']['tone']>('didactico');
  const [pacing, setPacing] = useState<Storyboard['script']['pacing']>('dinamico');
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Browser scene sequence preview state
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewSceneIdx, setPreviewSceneIdx] = useState(0);
  const [generatingImageIds, setGeneratingImageIds] = useState<Record<string, boolean>>({});
  const [batchGeneratingImages, setBatchGeneratingImages] = useState(false);
  const [imageStatus, setImageStatus] = useState<ImageProviderStatus | null>(null);
  const [imageMode, setImageMode] = useState<ImageGenerationMode>('auto');
  const [importing, setImporting] = useState(false);
  const scriptInputRef = useRef<HTMLInputElement | null>(null);

  // Async batches (voices, illustrations) must build on the latest storyboards, not the render-time closure.
  const storyboardsRef = useRef(project.storyboards);
  storyboardsRef.current = project.storyboards;
  const onUpdateRef = useRef(onUpdateStoryboards);
  onUpdateRef.current = onUpdateStoryboards;

  const patchStoryboard = (
    sbId: string,
    updater: (s: Storyboard) => Storyboard,
    aiLog?: Project['aiLogs'][0]
  ) => {
    const next = storyboardsRef.current.map((s) =>
      s.id === sbId ? { ...updater(s), updatedAt: new Date().toISOString() } : s
    );
    storyboardsRef.current = next;
    onUpdateRef.current(next, undefined, aiLog);
  };

  useEffect(() => {
    let active = true;
    void aiProvider.getImageProviderStatus().then((st) => {
      if (active) setImageStatus(st);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!previewPlaying || !activeSb || activeSb.scenes.length === 0) return;
    const current = activeSb.scenes[previewSceneIdx] ?? activeSb.scenes[0];
    const timer = window.setTimeout(() => {
      if (previewSceneIdx < activeSb.scenes.length - 1) {
        setPreviewSceneIdx((i) => i + 1);
      } else {
        setPreviewPlaying(false);
      }
    }, Math.min(current.durationSeconds, 8) * 1000);
    return () => window.clearTimeout(timer);
  }, [previewPlaying, previewSceneIdx, activeSb]);

  const updateSb = (updater: (s: Storyboard) => Storyboard) => {
    if (!activeSb) return;
    patchStoryboard(activeSb.id, updater);
  };

  const handleImportScript = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setImporting(true);
    try {
      const parsed = parseScriptText(await readScriptFile(file));
      if (!parsed.scenes.length) {
        throw new Error(
          'No se detectaron escenas. Usa encabezados "Escena 1: Título (0:00 – 0:15)" con líneas "Narración:" y "Visual en pizarra:".'
        );
      }

      let designs: Awaited<ReturnType<typeof aiProvider.designWhiteboardScenes>> | null = null;
      try {
        designs = await aiProvider.designWhiteboardScenes(
          parsed.scenes.map((s) => ({
            sceneNumber: s.sceneNumber,
            title: s.title,
            narration: s.narration,
            visualDirection: s.visualDirection,
          })),
          project.outputLanguage,
          project.id
        );
      } catch {
        designs = null;
      }

      const scenes: StoryboardScene[] = parsed.scenes.map((s, idx) => {
        const design = designs?.data.find((d) => d.sceneNumber === s.sceneNumber) ?? designs?.data[idx];
        const layout = VALID_LAYOUTS.includes(design?.whiteboardLayout as WhiteboardSceneLayout)
          ? (design?.whiteboardLayout as WhiteboardSceneLayout)
          : 'split-diagram';
        const fallbackElements = s.visualDirection
          .split(/[.;]\s+/)
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 3);
        return {
          id: createUid('scn'),
          sceneNumber: idx + 1,
          durationSeconds: s.durationSeconds,
          didacticObjective: design?.didacticObjective || s.title,
          onScreenText: design?.onScreenText || s.title || `Escena ${idx + 1}`,
          narration: s.narration,
          visualDirection: s.visualDirection,
          transition: 'Borrado suave de pizarra',
          visualStyle: 'whiteboard_learning',
          whiteboardLayout: layout,
          whiteboardElements: design?.whiteboardElements?.length ? design.whiteboardElements : fallbackElements,
          imagePrompt: design?.imagePrompt || s.visualDirection,
        };
      });
      const totalSec = scenes.reduce((acc, sc) => acc + sc.durationSeconds, 0);
      const sb: Storyboard = {
        id: createUid('sb'),
        projectId: project.id,
        title: parsed.title || file.name.replace(/\.[^.]+$/, ''),
        approval: 'pendiente',
        updatedAt: new Date().toISOString(),
        script: {
          id: createUid('scr'),
          targetDurationMinutes: Math.max(1, Math.round(totalSec / 60)),
          tone: 'didactico',
          pacing: 'dinamico',
          hook: scenes[0]?.narration.split(/(?<=[.!?])\s/)[0] ?? '',
          fullMarkdown: parsed.rawText.trim(),
        },
        scenes,
      };
      const next = [...storyboardsRef.current, sb];
      storyboardsRef.current = next;
      onUpdateRef.current(next, `Guion importado: ${sb.title}`, designs?.log);
      setSelectedId(sb.id);
      setPreviewSceneIdx(0);
      if (!designs) {
        setErrorMsg(
          'Guion importado sin diseño IA de pizarra (Gemini no respondió). Revisa los bloques de cada escena antes de renderizar.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo importar el guion.');
    } finally {
      setImporting(false);
    }
  };

  const handleGenerate = async () => {
    if (!project.knowledge) {
      setErrorMsg('Extrae conocimiento primero para generar el guion y storyboard.');
      return;
    }
    setErrorMsg(null);
    setGenerating(true);
    try {
      const res = await aiProvider.generateScriptAndStoryboard(
        project.knowledge,
        { targetDurationMinutes: durationMin, tone, pacing },
        aiProvider.buildConfigFromProject(project)
      );
      onUpdateStoryboards(
        [...project.storyboards, res.data],
        `Guion y storyboard generado: ${res.data.title}`,
        res.log
      );
      setSelectedId(res.data.id);
      setPreviewSceneIdx(0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando guion y storyboard.');
    } finally {
      setGenerating(false);
    }
  };

  const addScene = () => {
    if (!activeSb) return;
    const sc: StoryboardScene = {
      id: createUid('scn'),
      sceneNumber: activeSb.scenes.length + 1,
      durationSeconds: 20,
      didacticObjective: 'Reforzar idea clave.',
      onScreenText: 'Texto en pantalla',
      narration: 'Narración de apoyo.',
      visualDirection: 'Diagrama Whiteboard Learning con flechas y bloque central.',
      transition: 'Corte suave',
      visualStyle: 'whiteboard_learning',
      whiteboardLayout: 'split-diagram',
      whiteboardElements: ['Idea principal de la escena', 'Ejemplo o conexión clave'],
      imagePrompt:
        'Educational whiteboard diagram illustrating the key concept with clear hand-drawn arrows and labeled blocks',
      isManuallyEdited: true,
    };
    updateSb((s) => ({ ...s, scenes: [...s.scenes, sc] }));
  };

  const generateImageForScene = async (sc: StoryboardScene) => {
    if (!activeSb) return;
    const sbId = activeSb.id;
    const promptToUse =
      sc.imagePrompt?.trim() ||
      `${sc.onScreenText}. ${sc.visualDirection}. ${sc.didacticObjective}`;
    setGeneratingImageIds((prev) => ({ ...prev, [sc.id]: true }));
    try {
      const res = await aiProvider.generateSceneImage(
        promptToUse,
        { style: 'whiteboard_doodle', mode: imageMode, width: 1024, height: 768 },
        project.id
      );
      patchStoryboard(
        sbId,
        (s) => ({
          ...s,
          scenes: s.scenes.map((item) =>
            item.id === sc.id
              ? {
                  ...item,
                  generatedImageUrl: res.data.imageUrl,
                  imageGeneratorProvider: res.data.provider,
                  imageError: undefined,
                }
              : item
          ),
        }),
        res.log
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Error generando ilustración con Ideogram OSS.';
      patchStoryboard(sbId, (s) => ({
        ...s,
        scenes: s.scenes.map((item) =>
          item.id === sc.id ? { ...item, imageError: message } : item
        ),
      }));
    } finally {
      setGeneratingImageIds((prev) => ({ ...prev, [sc.id]: false }));
    }
  };

  const generateAllSceneImages = async () => {
    if (!activeSb) return;
    setBatchGeneratingImages(true);
    try {
      const pending = activeSb.scenes.filter((sc) => !sc.generatedImageUrl);
      const workers = Array.from({ length: Math.min(2, pending.length) }, async () => {
        while (pending.length) {
          const sc = pending.shift();
          if (sc) await generateImageForScene(sc);
        }
      });
      await Promise.all(workers);
    } finally {
      setBatchGeneratingImages(false);
    }
  };

  const duplicateScene = (sc: StoryboardScene) => {
    if (!activeSb) return;
    const idx = activeSb.scenes.findIndex((x) => x.id === sc.id);
    const copy = [...activeSb.scenes];
    copy.splice(idx + 1, 0, {
      ...sc,
      id: createUid('scn'),
      onScreenText: `${sc.onScreenText} (copia)`,
      isManuallyEdited: true,
    });
    updateSb((s) => ({
      ...s,
      scenes: copy.map((x, i) => ({ ...x, sceneNumber: i + 1 })),
    }));
  };

  const moveScene = (from: number, to: number) => {
    if (!activeSb || to < 0 || to >= activeSb.scenes.length) return;
    const copy = [...activeSb.scenes];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    updateSb((s) => ({
      ...s,
      scenes: copy.map((x, i) => ({ ...x, sceneNumber: i + 1 })),
    }));
  };

  const totalSeconds = activeSb?.scenes.reduce((acc, s) => acc + s.durationSeconds, 0) ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Guiones y Storyboards
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Planifica narración, texto en pantalla e indicaciones visuales con previsualización de secuencia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Duración objetivo"
            value={durationMin}
            onChange={(e) => setDurationMin(Number(e.target.value))}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value={1}>1 min</option>
            <option value={2}>2 min</option>
            <option value={4}>4 min</option>
            <option value={6}>6 min</option>
          </select>
          <select
            aria-label="Tono del guion"
            value={tone}
            onChange={(e) => setTone(e.target.value as Storyboard['script']['tone'])}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="didactico">Tono: Didáctico</option>
            <option value="cercano">Tono: Cercano</option>
            <option value="academico">Tono: Académico</option>
            <option value="ejecutivo">Tono: Ejecutivo</option>
          </select>
          <select
            aria-label="Ritmo del guion"
            value={pacing}
            onChange={(e) => setPacing(e.target.value as Storyboard['script']['pacing'])}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="pausado">Ritmo: Pausado</option>
            <option value="dinamico">Ritmo: Dinámico</option>
            <option value="intenso">Ritmo: Intenso</option>
          </select>
          <button
            type="button"
            disabled={generating || !project.knowledge}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Generar guion y storyboard
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={() => scriptInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />}
            {importing ? 'Diseñando escenas…' : 'Importar guion (.docx/.txt)'}
          </button>
          <input
            ref={scriptInputRef}
            type="file"
            accept=".docx,.txt,.md"
            className="hidden"
            onChange={(e) => {
              void handleImportScript(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Ideogram OSS + Whiteboard Learning Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Línea visual Whiteboard Learning + Ideogram OSS:
            </span>{' '}
            {imageStatus?.reachable
              ? `Conectado a ${imageStatus.model} en ${imageStatus.endpoint}.`
              : imageStatus?.message ||
                'Puedes previsualizar y exportar cada escena en formato Whiteboard Learning (PNG/SVG) y conectar backend/ideogram_oss_server.py para generar ilustraciones con Ideogram 4 open-source.'}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Motor de ilustración"
            value={imageMode}
            onChange={(e) => setImageMode(e.target.value as ImageGenerationMode)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="auto">Motor: Auto (Híbrido)</option>
            <option value="whiteboard-svg">Motor: Whiteboard SVG (Sin GPU)</option>
            <option value="gemini-image">Motor: Gemini Imagen (Cloud)</option>
            <option value="ideogram-oss">Motor: Ideogram OSS (Endpoint)</option>
          </select>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              imageStatus?.reachable || imageStatus?.geminiAvailable
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
            }`}
          >
            <ImageIcon className="h-3 w-3" />
            {imageStatus?.reachable
              ? 'Ideogram OSS activo'
              : imageStatus?.geminiAvailable
                ? 'Modo sin GPU listo'
                : 'Configurar .env'}
          </span>
        </div>
      </div>

      {!activeSb ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          Aún no hay storyboards en este proyecto. Genera uno desde el conocimiento extraído o importa un guion existente.
        </div>
      ) : (
        <>
          {/* Whiteboard Learning Stage + Script */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Whiteboard Visual Sequence Previewer */}
            <div className="lg:col-span-8 space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewPlaying((p) => !p)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                  >
                    {previewPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {previewPlaying ? 'Pausar videotutorial' : 'Reproducir secuencia'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewSceneIdx((i) =>
                        i === 0 ? Math.max(activeSb.scenes.length - 1, 0) : i - 1
                      )
                    }
                    aria-label="Escena anterior"
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewSceneIdx((i) => (i + 1) % Math.max(activeSb.scenes.length, 1))
                    }
                    aria-label="Siguiente escena"
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <span className="font-mono-tabular text-xs text-slate-500">
                    Total: {totalSeconds}s
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={batchGeneratingImages}
                    onClick={() => void generateAllSceneImages()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 cursor-pointer"
                  >
                    {batchGeneratingImages ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Ilustrar todas
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportTextFile(
                        buildStoryboardMarkdown(activeSb),
                        `${activeSb.title.toLowerCase().replace(/\s+/g, '-')}-guion.md`,
                        'text/markdown;charset=utf-8'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Markdown
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportJsonFile(
                        activeSb,
                        `${activeSb.title.toLowerCase().replace(/\s+/g, '-')}-storyboard.json`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    JSON
                  </button>
                </div>
              </div>

              {activeSb.scenes[previewSceneIdx] && (
                <WhiteboardStoryboardCanvas
                  scene={activeSb.scenes[previewSceneIdx]}
                  totalScenes={activeSb.scenes.length}
                  exportBaseName={activeSb.title.toLowerCase().replace(/\s+/g, '-')}
                  onGenerateImage={() => void generateImageForScene(activeSb.scenes[previewSceneIdx])}
                  isGeneratingImage={Boolean(generatingImageIds[activeSb.scenes[previewSceneIdx].id])}
                />
              )}
            </div>

            {/* Script Editor */}
            <div className="lg:col-span-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Gancho y guion maestro
              </h3>
              <div>
                <label htmlFor="sb-hook" className="block text-[11px] text-slate-500">Gancho inicial</label>
                <input
                  id="sb-hook"
                  type="text"
                  value={activeSb.script.hook}
                  onChange={(e) =>
                    updateSb((s) => ({
                      ...s,
                      script: { ...s.script, hook: e.target.value, isManuallyEdited: true },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="sb-md" className="block text-[11px] text-slate-500">Guion completo (Markdown)</label>
                <textarea
                  id="sb-md"
                  rows={6}
                  value={activeSb.script.fullMarkdown}
                  onChange={(e) =>
                    updateSb((s) => ({
                      ...s,
                      script: { ...s.script, fullMarkdown: e.target.value, isManuallyEdited: true },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>
          </div>

          <WhiteboardVideoStudio
            project={project}
            storyboard={activeSb}
            getStoryboard={(id) => storyboardsRef.current.find((s) => s.id === id)}
            patchStoryboard={patchStoryboard}
            onIllustrateMissing={generateAllSceneImages}
            illustrating={batchGeneratingImages}
          />

          {/* Scenes Board */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tablero de escenas ({activeSb.scenes.length})
              </h3>
              <button
                type="button"
                onClick={addScene}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Añadir escena
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeSb.scenes.map((sc, idx) => (
                <div
                  key={sc.id}
                  className={`rounded-xl border p-4 space-y-2.5 ${
                    previewSceneIdx === idx
                      ? 'border-blue-500 bg-blue-50/30 dark:bg-blue-950/20'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setPreviewSceneIdx(idx)}
                      className="font-mono-tabular text-xs font-bold text-slate-900 dark:text-slate-100 cursor-pointer"
                    >
                      Escena {String(sc.sceneNumber).padStart(2, '0')} · {sc.durationSeconds}s
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveScene(idx, idx - 1)}
                        aria-label={`Subir escena ${sc.sceneNumber}`}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === activeSb.scenes.length - 1}
                        onClick={() => moveScene(idx, idx + 1)}
                        aria-label={`Bajar escena ${sc.sceneNumber}`}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateScene(sc)}
                        aria-label={`Duplicar escena ${sc.sceneNumber}`}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={activeSb.scenes.length <= 1}
                        onClick={() =>
                          updateSb((s) => ({
                            ...s,
                            scenes: s.scenes
                              .filter((x) => x.id !== sc.id)
                              .map((x, i) => ({ ...x, sceneNumber: i + 1 })),
                          }))
                        }
                        aria-label={`Eliminar escena ${sc.sceneNumber}`}
                        className="rounded p-1 text-slate-500 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-500">Duración (seg)</label>
                      <input
                        type="number"
                        min={5}
                        max={180}
                        value={sc.durationSeconds}
                        onChange={(e) =>
                          updateSb((s) => ({
                            ...s,
                            scenes: s.scenes.map((x) =>
                              x.id === sc.id
                                ? { ...x, durationSeconds: Number(e.target.value) || 15, isManuallyEdited: true }
                                : x
                            ),
                          }))
                        }
                        className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs font-mono-tabular dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Transición</label>
                      <input
                        type="text"
                        value={sc.transition}
                        onChange={(e) =>
                          updateSb((s) => ({
                            ...s,
                            scenes: s.scenes.map((x) =>
                              x.id === sc.id ? { ...x, transition: e.target.value, isManuallyEdited: true } : x
                            ),
                          }))
                        }
                        className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500">Texto en pantalla</label>
                    <input
                      type="text"
                      value={sc.onScreenText}
                      onChange={(e) =>
                        updateSb((s) => ({
                          ...s,
                          scenes: s.scenes.map((x) =>
                            x.id === sc.id ? { ...x, onScreenText: e.target.value, isManuallyEdited: true } : x
                          ),
                        }))
                      }
                      className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500">Narración</label>
                    <textarea
                      rows={2}
                      value={sc.narration}
                      onChange={(e) =>
                        updateSb((s) => ({
                          ...s,
                          scenes: s.scenes.map((x) =>
                            x.id === sc.id ? { ...x, narration: e.target.value, isManuallyEdited: true } : x
                          ),
                        }))
                      }
                      className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500">Indicaciones visuales y objetivo</label>
                    <input
                      type="text"
                      value={sc.visualDirection}
                      onChange={(e) =>
                        updateSb((s) => ({
                          ...s,
                          scenes: s.scenes.map((x) =>
                            x.id === sc.id ? { ...x, visualDirection: e.target.value, isManuallyEdited: true } : x
                          ),
                        }))
                      }
                      className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] text-slate-500">Composición Whiteboard</label>
                      <select
                        value={sc.whiteboardLayout ?? 'split-diagram'}
                        onChange={(e) =>
                          updateSb((s) => ({
                            ...s,
                            scenes: s.scenes.map((x) =>
                              x.id === sc.id
                                ? {
                                    ...x,
                                    whiteboardLayout: e.target.value as WhiteboardSceneLayout,
                                    isManuallyEdited: true,
                                  }
                                : x
                            ),
                          }))
                        }
                        className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="split-diagram">Notas + Ilustración (Split)</option>
                        <option value="concept-focus">Foco Conceptual</option>
                        <option value="step-flow">Flujo Paso a Paso</option>
                        <option value="comparison">Comparativa (A vs B)</option>
                        <option value="summary-board">Pizarra Resumen</option>
                      </select>
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        disabled={Boolean(generatingImageIds[sc.id])}
                        onClick={() => void generateImageForScene(sc)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 cursor-pointer"
                      >
                        {generatingImageIds[sc.id] ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {sc.generatedImageUrl ? 'Regenerar ilustración' : 'Ilustrar escena'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500">
                      Bloques en pizarra (uno por línea)
                    </label>
                    <textarea
                      rows={2}
                      value={(sc.whiteboardElements ?? []).join('\n')}
                      onChange={(e) =>
                        updateSb((s) => ({
                          ...s,
                          scenes: s.scenes.map((x) =>
                            x.id === sc.id
                              ? {
                                  ...x,
                                  whiteboardElements: e.target.value
                                    .split('\n')
                                    .map((line) => line.trim())
                                    .filter(Boolean),
                                  isManuallyEdited: true,
                                }
                              : x
                          ),
                        }))
                      }
                      className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500">
                      Prompt de ilustración (Ideogram OSS · Whiteboard Learning)
                    </label>
                    <input
                      type="text"
                      value={sc.imagePrompt ?? ''}
                      onChange={(e) =>
                        updateSb((s) => ({
                          ...s,
                          scenes: s.scenes.map((x) =>
                            x.id === sc.id ? { ...x, imagePrompt: e.target.value, isManuallyEdited: true } : x
                          ),
                        }))
                      }
                      placeholder="Ej: Diagram of neural network layers drawn with navy and green markers on white paper"
                      className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <QualityAndGuidePanel
            target={{ kind: 'audiovisual', data: activeSb }}
            knowledge={project.knowledge}
            kindLabel="Guion y storyboard audiovisual"
            title={activeSb.title}
            styleOrStructure={`Tono ${activeSb.script.tone} · Ritmo ${activeSb.script.pacing}`}
            keyIdeas={activeSb.scenes.map((sc) => `Escena ${sc.sceneNumber}: ${sc.didacticObjective}`)}
            targetAudience={project.targetAudience}
          />
        </>
      )}
    </div>
  );
}
