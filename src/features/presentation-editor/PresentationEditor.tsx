import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  Loader2,
  Maximize2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Presentation, PresentationSlide, Project, SlideVisualStyle } from '../../types';
import { getSlideStyleTheme } from '../../utils/slideStyles';
import { SLIDE_VISUAL_STYLES } from '../../utils/visualStyles';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  buildPresentationHtml,
  exportElementsToPdf,
  exportTextFile,
} from '../../services/export/exportService';
import { createUid } from '../../utils/knowledgeHelpers';
import { QualityAndGuidePanel } from '../../components/QualityAndGuidePanel';

interface PresentationEditorProps {
  project: Project;
  onUpdatePresentations: (
    items: Presentation[],
    snapshotLabel?: string,
    aiLog?: Project['aiLogs'][0]
  ) => void;
}

export function PresentationEditor({
  project,
  onUpdatePresentations,
}: PresentationEditorProps) {
  const [selectedPresId, setSelectedPresId] = useState(project.presentations[0]?.id ?? '');
  const activePres =
    project.presentations.find((p) => p.id === selectedPresId) ?? project.presentations[0] ?? null;

  const [selectedSlideId, setSelectedSlideId] = useState(activePres?.slides[0]?.id ?? '');
  const activeSlide =
    activePres?.slides.find((s) => s.id === selectedSlideId) ?? activePres?.slides[0] ?? null;

  const [fullscreenIdx, setFullscreenIdx] = useState<number | null>(null);
  const [genVisualStyle, setGenVisualStyle] = useState<SlideVisualStyle>('editorial');
  const [generating, setGenerating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const slideExportRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    if (fullscreenIdx === null || !activePres) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreenIdx(null);
      if (e.key === 'ArrowRight') {
        setFullscreenIdx((idx) =>
          idx === null ? null : Math.min(activePres.slides.length - 1, idx + 1)
        );
      }
      if (e.key === 'ArrowLeft') {
        setFullscreenIdx((idx) => (idx === null ? null : Math.max(0, idx - 1)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreenIdx, activePres]);

  const updatePres = (updater: (p: Presentation) => Presentation) => {
    if (!activePres) return;
    onUpdatePresentations(
      project.presentations.map((p) =>
        p.id === activePres.id ? { ...updater(p), updatedAt: new Date().toISOString() } : p
      )
    );
  };

  const updateSlide = (patch: Partial<PresentationSlide>) => {
    if (!activePres || !activeSlide) return;
    updatePres((p) => ({
      ...p,
      slides: p.slides.map((s) =>
        s.id === activeSlide.id ? { ...s, ...patch, isManuallyEdited: true } : s
      ),
    }));
  };

  const handleGenerate = async () => {
    if (!project.knowledge) {
      setErrorMsg('Extrae el Motor de Conocimiento antes de crear una presentación.');
      return;
    }
    setErrorMsg(null);
    setGenerating(true);
    try {
      const res = await aiProvider.generatePresentation(
        project.knowledge,
        { theme: activePres?.theme ?? 'estudio_claro', slideCount: 5 },
        aiProvider.buildConfigFromProject(project)
      );
      const createdPres: Presentation = {
        ...res.data,
        visualStyle: genVisualStyle,
      };
      onUpdatePresentations(
        [...project.presentations, createdPres],
        `Presentación generada: ${createdPres.title}`,
        res.log
      );
      setSelectedPresId(createdPres.id);
      setSelectedSlideId(createdPres.slides[0]?.id ?? '');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando presentación.');
    } finally {
      setGenerating(false);
    }
  };

  const moveSlide = (from: number, to: number) => {
    if (!activePres || to < 0 || to >= activePres.slides.length) return;
    const copy = [...activePres.slides];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    updatePres((p) => ({
      ...p,
      slides: copy.map((s, idx) => ({ ...s, order: idx + 1 })),
    }));
  };

  const addSlide = () => {
    if (!activePres) return;
    const ns: PresentationSlide = {
      id: createUid('ps'),
      order: activePres.slides.length + 1,
      layout: 'contenido',
      title: 'Nueva diapositiva',
      bullets: ['Idea clave 1', 'Idea clave 2'],
      speakerNotes: 'Notas para exponer este punto.',
      citations: [],
      isManuallyEdited: true,
    };
    updatePres((p) => ({ ...p, slides: [...p.slides, ns] }));
    setSelectedSlideId(ns.id);
  };

  const handleExportPdf = async () => {
    if (!activePres) return;
    setExportingPdf(true);
    try {
      const els = slideExportRefs.current.filter((e): e is HTMLDivElement => e !== null);
      await exportElementsToPdf(
        els,
        `${activePres.title.toLowerCase().replace(/\s+/g, '-')}.pdf`,
        960,
        540
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error exportando PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const themeColors =
    activePres?.theme === 'pizarra_oscura'
      ? { bg: '#0F172A', card: '#1E293B', text: '#F8FAFC', muted: '#94A3B8', accent: '#38BDF8' }
      : activePres?.theme === 'editorial_marfil'
      ? { bg: '#FAF8F4', card: '#FFFFFF', text: '#1C1917', muted: '#57534E', accent: '#0F766E' }
      : { bg: '#FFFFFF', card: '#F8FAFC', text: '#0F172A', muted: '#475569', accent: '#2563EB' };
  const stageColors = getSlideStyleTheme(activePres?.visualStyle, {
    ...themeColors,
    surface: themeColors.card,
    accentText: '#FFFFFF',
  }).colors;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Presentaciones con Notas y Citas
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Diapositivas con notas del presentador, vista previa en pantalla completa y exportación a PDF y HTML.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Estilo visual al generar presentación"
            value={genVisualStyle}
            onChange={(e) => setGenVisualStyle(e.target.value as SlideVisualStyle)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {SLIDE_VISUAL_STYLES.map((s) => (
              <option key={s.id} value={s.id}>
                Estilo: {s.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={generating || !project.knowledge}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Generar presentación con IA
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {!activePres || !activeSlide ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          Aún no hay presentaciones en este proyecto.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Tema de la presentación"
                value={activePres.theme}
                onChange={(e) =>
                  updatePres((p) => ({ ...p, theme: e.target.value as Presentation['theme'] }))
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="estudio_claro">Tema: Estudio Claro</option>
                <option value="pizarra_oscura">Tema: Pizarra Oscura</option>
                <option value="editorial_marfil">Tema: Editorial Marfil</option>
              </select>

              <select
                aria-label="Estilo visual de la presentación"
                value={activePres.visualStyle ?? 'editorial'}
                onChange={(e) => updatePres((p) => ({ ...p, visualStyle: e.target.value as SlideVisualStyle }))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {SLIDE_VISUAL_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    Estilo: {s.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  const idx = activePres.slides.findIndex((s) => s.id === activeSlide.id);
                  setFullscreenIdx(idx >= 0 ? idx : 0);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Presentar en pantalla completa
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportTextFile(
                    buildPresentationHtml(activePres),
                    `${activePres.title.toLowerCase().replace(/\s+/g, '-')}.html`,
                    'text/html;charset=utf-8'
                  )
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                HTML
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleExportPdf()}
                className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-1 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                {exportingPdf ? 'Exportando...' : 'PDF'}
              </button>
            </div>
          </div>

          {/* Horizontal Slide Strip */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Diapositivas ({activePres.slides.length})
              </span>
              <button
                type="button"
                onClick={addSlide}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium dark:border-slate-700 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                Nueva
              </button>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {activePres.slides.map((sl, idx) => (
                <div
                  key={sl.id}
                  className={`min-w-[195px] max-w-[225px] shrink-0 rounded-lg border p-2.5 ${
                    sl.id === activeSlide.id
                      ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSlideId(sl.id)}
                    className="w-full text-left cursor-pointer"
                  >
                    <div className="font-mono-tabular text-[11px] text-slate-500">
                      {String(sl.order).padStart(2, '0')} · {sl.layout}
                    </div>
                    <div className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {sl.title}
                    </div>
                  </button>
                  <div className="mt-1.5 flex justify-end gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSlide(idx, idx - 1)}
                      aria-label={`Subir diapositiva ${sl.order}`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === activePres.slides.length - 1}
                      onClick={() => moveSlide(idx, idx + 1)}
                      aria-label={`Bajar diapositiva ${sl.order}`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={activePres.slides.length <= 1}
                      onClick={() => {
                        const rem = activePres.slides
                          .filter((x) => x.id !== sl.id)
                          .map((x, i) => ({ ...x, order: i + 1 }));
                        updatePres((p) => ({ ...p, slides: rem }));
                        setSelectedSlideId(rem[0].id);
                      }}
                      aria-label={`Eliminar diapositiva ${sl.order}`}
                      className="rounded p-1 text-slate-500 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* Slide stage + Presenter notes */}
            <div className="xl:col-span-7 space-y-3">
              <div className="aspect-video w-full overflow-hidden rounded-xl border border-slate-200 shadow-sm dark:border-slate-800">
                <PresentationSlideSurface
                  deckTitle={activePres.title}
                  slide={activeSlide}
                  totalSlides={activePres.slides.length}
                  themeColors={themeColors}
                  visualStyle={activePres.visualStyle}
                  variant="stage"
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Notas del presentador
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {activeSlide.speakerNotes || 'Sin notas registradas.'}
                </p>
              </div>
            </div>

            {/* Slide editor */}
            <div className="xl:col-span-5 space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Editar diapositiva
              </h3>
              <div>
                <label htmlFor="ps-layout" className="block text-[11px] text-slate-500">
                  Diseño de diapositiva
                </label>
                <select
                  id="ps-layout"
                  value={activeSlide.layout}
                  onChange={(e) =>
                    updateSlide({ layout: e.target.value as PresentationSlide['layout'] })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="titulo">Portada (Título)</option>
                  <option value="dos_columnas">Dos columnas</option>
                  <option value="contenido">Contenido estructurado</option>
                  <option value="cita">Cita destacada</option>
                  <option value="cierre">Cierre y síntesis</option>
                </select>
              </div>
              <div>
                <label htmlFor="ps-title" className="block text-[11px] text-slate-500">Título</label>
                <input
                  id="ps-title"
                  type="text"
                  value={activeSlide.title}
                  onChange={(e) => updateSlide({ title: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="ps-sub" className="block text-[11px] text-slate-500">Subtítulo</label>
                <input
                  id="ps-sub"
                  type="text"
                  value={activeSlide.subtitle ?? ''}
                  onChange={(e) => updateSlide({ subtitle: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="ps-bullets" className="block text-[11px] text-slate-500">Puntos clave (uno por línea)</label>
                <textarea
                  id="ps-bullets"
                  rows={4}
                  value={activeSlide.bullets.join('\n')}
                  onChange={(e) =>
                    updateSlide({
                      bullets: e.target.value.split('\n').filter((x) => x.trim().length > 0),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="ps-notes" className="block text-[11px] text-slate-500">Notas del presentador</label>
                <textarea
                  id="ps-notes"
                  rows={3}
                  value={activeSlide.speakerNotes}
                  onChange={(e) => updateSlide({ speakerNotes: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>
          </div>

          <QualityAndGuidePanel
            target={{ kind: 'presentation', data: activePres }}
            knowledge={project.knowledge}
            kindLabel="Presentación expositiva"
            title={activePres.title}
            styleOrStructure={`Tema ${activePres.theme}`}
            keyIdeas={activePres.slides.slice(0, 5).map((s) => s.title)}
            targetAudience={project.targetAudience}
          />

          {/* Offscreen PDF containers */}
          <div aria-hidden="true" className="pointer-events-none fixed -left-[9999px] top-0">
            {activePres.slides.map((sl, idx) => (
              <div
                key={sl.id}
                ref={(el) => {
                  slideExportRefs.current[idx] = el;
                }}
                style={{ width: '960px', height: '540px' }}
              >
                <PresentationSlideSurface
                  deckTitle={activePres.title}
                  slide={sl}
                  totalSlides={activePres.slides.length}
                  themeColors={themeColors}
                  visualStyle={activePres.visualStyle}
                  variant="export"
                />
              </div>
            ))}
          </div>

          {/* Fullscreen Presenter Overlay */}
          {fullscreenIdx !== null && activePres.slides[fullscreenIdx] && (
            <div
              className="fixed inset-0 z-50 flex flex-col justify-between p-6 sm:p-10"
              style={{ backgroundColor: stageColors.bg, color: stageColors.text }}
              role="dialog"
              aria-modal="true"
              aria-label="Modo presentación en pantalla completa"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-xs sm:text-sm" style={{ color: stageColors.muted }}>
                  {activePres.title} · {String(fullscreenIdx + 1).padStart(2, '0')} / {String(activePres.slides.length).padStart(2, '0')}
                </span>
                <button
                  type="button"
                  onClick={() => setFullscreenIdx(null)}
                  aria-label="Salir de pantalla completa"
                  className="rounded-lg border border-slate-500/30 p-2 hover:bg-slate-500/10 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mx-auto my-auto w-full max-w-5xl">
                <PresentationSlideSurface
                  deckTitle={activePres.title}
                  slide={activePres.slides[fullscreenIdx]}
                  totalSlides={activePres.slides.length}
                  themeColors={themeColors}
                  visualStyle={activePres.visualStyle}
                  variant="fullscreen"
                />
              </div>

              <div className="flex items-center justify-between border-t border-slate-500/20 pt-4">
                <p className="max-w-2xl text-xs" style={{ color: stageColors.muted }}>
                  Notas: {activePres.slides[fullscreenIdx].speakerNotes}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={fullscreenIdx === 0}
                    onClick={() => setFullscreenIdx((i) => Math.max(0, (i ?? 0) - 1))}
                    aria-label="Diapositiva anterior"
                    className="rounded-lg border border-slate-500/30 p-2 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    disabled={fullscreenIdx === activePres.slides.length - 1}
                    onClick={() =>
                      setFullscreenIdx((i) => Math.min(activePres.slides.length - 1, (i ?? 0) + 1))
                    }
                    aria-label="Siguiente diapositiva"
                    className="rounded-lg border border-slate-500/30 p-2 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface ThemeColors {
  bg: string;
  card: string;
  text: string;
  muted: string;
  accent: string;
}

function PresentationSlideSurface({
  deckTitle,
  slide,
  totalSlides,
  themeColors: baseColors,
  visualStyle,
  variant,
}: {
  deckTitle: string;
  slide: PresentationSlide;
  totalSlides: number;
  themeColors: ThemeColors;
  visualStyle?: SlideVisualStyle;
  variant: 'stage' | 'export' | 'fullscreen';
}) {
  const isFs = variant === 'fullscreen';
  const isExport = variant === 'export';
  const pad = isFs ? 'p-4 sm:p-8' : isExport ? 'p-12' : 'p-4 sm:p-5';
  const style = getSlideStyleTheme(visualStyle, { ...baseColors, surface: baseColors.card, accentText: '#FFFFFF' });
  const themeColors: ThemeColors = { ...style.colors, card: style.colors.surface };
  const headingFont = style.headingClass ?? 'font-display';
  const editorial = style.decorations;

  return (
    <div
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden ${pad}`}
      style={{ backgroundColor: themeColors.bg, color: themeColors.text, ...style.root }}
    >
      {/* Top editorial accent rule & header */}
      {editorial && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1"
          style={{ backgroundColor: themeColors.accent }}
        />
      )}
      {visualStyle === 'tablero' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-2 h-5 w-24 -translate-x-1/2 rounded-md"
          style={{ background: 'linear-gradient(#CBD5E1, #94A3B8)', boxShadow: '0 1px 2px rgba(15,23,42,0.25)' }}
        />
      )}
      {!isFs && (
        <div
          className={`flex items-center justify-between gap-2 ${isExport ? 'pb-2' : 'pb-1.5'}`}
          style={{ borderBottom: `1px solid ${themeColors.muted}22`, color: themeColors.muted }}
        >
          <span className={`truncate ${isExport ? 'text-xs' : 'text-[10px]'} font-medium`}>
            {deckTitle}
          </span>
          <span className={`font-mono-tabular shrink-0 ${isExport ? 'text-xs' : 'text-[10px]'} font-semibold`}>
            {String(slide.order).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')}
          </span>
        </div>
      )}

      {/* Layout-specific Slide Composition */}
      <div className={`my-auto ${isExport ? 'py-2' : 'py-1'} min-h-0`}>
        {slide.layout === 'titulo' && (
          <div className={isExport ? 'space-y-3' : 'space-y-2'}>
            <div className="flex items-center gap-2">
              <span
                className="inline-block h-1 w-8 rounded-full"
                style={{ backgroundColor: themeColors.accent }}
              />
              <span
                className={`font-mono-tabular uppercase tracking-widest ${
                  isFs ? 'text-xs' : isExport ? 'text-[11px]' : 'text-[9px]'
                } font-bold`}
                style={{ color: themeColors.accent }}
              >
                Apertura temática
              </span>
            </div>
            <h2
              className={`${headingFont} font-bold leading-[1.15] tracking-tight ${
                isFs ? 'text-3xl sm:text-5xl' : isExport ? 'text-[36px]' : 'text-lg sm:text-[21px]'
              }`}
            >
              <span style={style.title}>{slide.title}</span>
            </h2>
            {slide.subtitle && (
              <p
                className={`max-w-3xl leading-relaxed ${
                  isFs ? 'text-lg sm:text-xl' : isExport ? 'text-[18px]' : 'text-xs sm:text-[13px]'
                }`}
                style={{ color: themeColors.muted }}
              >
                {slide.subtitle}
              </p>
            )}
          </div>
        )}

        {slide.layout === 'dos_columnas' && (
          <div className={`grid grid-cols-12 items-center ${isExport ? 'gap-4' : 'gap-3'}`}>
            <div className="col-span-5 space-y-2 pr-1">
              <div className="h-1 w-8 rounded-full" style={{ backgroundColor: themeColors.accent }} />
              <h2
                className={`${headingFont} font-bold leading-snug ${
                  isFs ? 'text-2xl sm:text-3xl' : isExport ? 'text-[26px]' : 'text-sm sm:text-base'
                }`}
              >
                <span style={style.title}>{slide.title}</span>
              </h2>
              {slide.subtitle && (
                <p
                  className={`leading-relaxed ${
                    isFs ? 'text-sm sm:text-base' : isExport ? 'text-[14px]' : 'text-[11px]'
                  }`}
                  style={{ color: themeColors.muted }}
                >
                  {slide.subtitle}
                </p>
              )}
            </div>
            <div className="col-span-7 space-y-1.5">
              {slide.bullets.map((b, i) => (
                <div
                  key={i}
                  className={`flex items-start gap-2 rounded-lg ${
                    isFs ? 'p-3.5 text-base' : isExport ? 'p-3 text-[14px]' : 'p-1.5 text-[10.5px]'
                  }`}
                  style={style.card(
                    {
                      backgroundColor: themeColors.card,
                      border: `1px solid ${themeColors.muted}24`,
                    },
                    i
                  )}
                >
                  <span
                    className="font-mono-tabular shrink-0 font-bold"
                    style={
                      editorial
                        ? { color: themeColors.accent }
                        : { ...style.badge(i), padding: '0 0.35em', borderRadius: 6 }
                    }
                  >
                    0{i + 1}
                  </span>
                  <span className="leading-snug">{b}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {slide.layout === 'cita' && (
          <div
            className={`mx-auto rounded-2xl ${isFs ? 'p-8 sm:p-10' : isExport ? 'p-8' : 'p-4'}`}
            style={style.card(
              {
                backgroundColor: themeColors.card,
                border: `1px solid ${themeColors.muted}26`,
              },
              1
            )}
          >
            <div
              className={`font-editorial leading-none ${
                isFs ? 'text-6xl' : isExport ? 'text-5xl' : 'text-3xl'
              }`}
              style={{ color: themeColors.accent }}
            >
              &ldquo;
            </div>
            <blockquote
              className={`font-editorial -mt-1.5 font-semibold leading-[1.24] ${
                isFs ? 'text-2xl sm:text-4xl' : isExport ? 'text-[28px]' : 'text-base sm:text-[17px]'
              }`}
            >
              {slide.title}
            </blockquote>
            <div className="my-2.5 h-0.5 w-14" style={{ backgroundColor: themeColors.accent }} />
            {slide.subtitle && (
              <p
                className={isFs ? 'text-base sm:text-lg' : isExport ? 'text-[15px]' : 'text-[11.5px]'}
                style={{ color: themeColors.muted }}
              >
                {slide.subtitle}
              </p>
            )}
          </div>
        )}

        {(slide.layout === 'contenido' || slide.layout === 'cierre') && (
          <div className={isExport ? 'space-y-3' : 'space-y-2'}>
            <div>
              {slide.layout === 'cierre' && (
                <span
                  className="font-mono-tabular mb-0.5 inline-block text-[9.5px] font-bold uppercase tracking-wider"
                  style={{ color: themeColors.accent }}
                >
                  Síntesis y cierre
                </span>
              )}
              <h2
                className={`${headingFont} font-bold leading-snug ${
                  isFs ? 'text-2xl sm:text-4xl' : isExport ? 'text-[28px]' : 'text-base sm:text-[17px]'
                }`}
              >
                <span style={style.title}>{slide.title}</span>
              </h2>
              {slide.subtitle && (
                <p
                  className={`mt-1 ${isFs ? 'text-base' : isExport ? 'text-[15px]' : 'text-[11px]'}`}
                  style={{ color: themeColors.muted }}
                >
                  {slide.subtitle}
                </p>
              )}
            </div>
            {slide.bullets.length > 0 && (
              <div
                className={`grid gap-1.5 ${
                  slide.bullets.length >= 4 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {slide.bullets.map((b, i) => (
                  <div
                    key={i}
                    className={`flex items-start gap-2 rounded-lg ${
                      isFs ? 'p-3.5 text-base' : isExport ? 'p-3 text-[14px]' : 'p-2 text-[10.5px]'
                    }`}
                    style={style.card(
                      {
                        backgroundColor: themeColors.card,
                        border: `1px solid ${themeColors.muted}22`,
                      },
                      i
                    )}
                  >
                    <span
                      className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold"
                      style={
                        editorial
                          ? { backgroundColor: `${themeColors.accent}20`, color: themeColors.accent }
                          : style.badge(i)
                      }
                    >
                      {slide.layout === 'cierre' ? '✓' : i + 1}
                    </span>
                    <span className="leading-snug">{b}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Citations Footer */}
      {!isFs && (
        <div
          className={`flex items-center justify-between ${
            isExport ? 'pt-2 text-xs' : 'pt-1.5 text-[10px]'
          }`}
          style={{ borderTop: `1px solid ${themeColors.muted}22`, color: themeColors.muted }}
        >
          <span className="truncate">
            {slide.citations.length > 0
              ? `Fuentes: ${slide.citations.join(' · ')}`
              : 'Material elaborado desde Motor de Conocimiento'}
          </span>
        </div>
      )}
    </div>
  );
}
