import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  FileDown,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Carousel,
  CarouselFormat,
  CarouselLayout,
  CarouselPalette,
  CarouselRole,
  CarouselSlide,
  Project,
  SlideVisualStyle,
} from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  exportElementToPng,
  exportElementsToPdf,
  getCarouselDimensions,
} from '../../services/export/exportService';
import { createUid } from '../../utils/knowledgeHelpers';
import { CAROUSEL_PALETTES } from '../../utils/palettes';
import { getSlideStyleTheme } from '../../utils/slideStyles';
import { SLIDE_VISUAL_STYLES } from '../../utils/visualStyles';
import { QualityAndGuidePanel } from '../../components/QualityAndGuidePanel';

interface CarouselEditorProps {
  project: Project;
  onUpdateCarousels: (
    carousels: Carousel[],
    snapshotLabel?: string,
    aiLog?: Project['aiLogs'][0]
  ) => void;
}

export function CarouselEditor({ project, onUpdateCarousels }: CarouselEditorProps) {
  const [selectedCarouselId, setSelectedCarouselId] = useState<string>(
    project.carousels[0]?.id ?? ''
  );
  const activeCarousel =
    project.carousels.find((c) => c.id === selectedCarouselId) ?? project.carousels[0] ?? null;

  const [selectedSlideId, setSelectedSlideId] = useState<string>(
    activeCarousel?.slides[0]?.id ?? ''
  );
  const activeSlide =
    activeCarousel?.slides.find((s) => s.id === selectedSlideId) ??
    activeCarousel?.slides[0] ??
    null;

  const [generating, setGenerating] = useState(false);
  const [regeneratingSlide, setRegeneratingSlide] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [slideCountInput, setSlideCountInput] = useState(6);
  const [genVisualStyle, setGenVisualStyle] = useState<SlideVisualStyle>('editorial');
  const [partialInstruction, setPartialInstruction] = useState('');
  const [allowOverwriteEdited, setAllowOverwriteEdited] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewRef = useRef<HTMLDivElement | null>(null);
  const batchSlideRefs = useRef<Array<HTMLDivElement | null>>([]);

  const updateActiveCarousel = (updater: (c: Carousel) => Carousel, snapshotLabel?: string) => {
    if (!activeCarousel) return;
    const next = project.carousels.map((c) =>
      c.id === activeCarousel.id
        ? { ...updater(c), updatedAt: new Date().toISOString() }
        : c
    );
    onUpdateCarousels(next, snapshotLabel);
  };

  const updateActiveSlide = (patch: Partial<CarouselSlide>, markManual = true) => {
    if (!activeCarousel || !activeSlide) return;
    updateActiveCarousel((c) => ({
      ...c,
      slides: c.slides.map((s) =>
        s.id === activeSlide.id
          ? { ...s, ...patch, isManuallyEdited: markManual ? true : s.isManuallyEdited }
          : s
      ),
    }));
  };

  const handleGenerateCarousel = async () => {
    if (!project.knowledge) {
      setErrorMsg('Extrae o carga el Motor de Conocimiento antes de generar un carrusel.');
      return;
    }
    setErrorMsg(null);
    setGenerating(true);
    try {
      const result = await aiProvider.generateCarousel(
        project.knowledge,
        {
          format: activeCarousel?.format ?? '1080x1350',
          palette: activeCarousel?.palette ?? CAROUSEL_PALETTES[0],
          fontStyle: activeCarousel?.fontStyle ?? 'moderno',
          slideCount: slideCountInput,
        },
        aiProvider.buildConfigFromProject(project)
      );
      const createdCarousel: Carousel = {
        ...result.data,
        visualStyle: genVisualStyle,
      };
      const updatedList = [...project.carousels, createdCarousel];
      onUpdateCarousels(updatedList, `Carrusel generado: ${createdCarousel.title}`, result.log);
      setSelectedCarouselId(createdCarousel.id);
      setSelectedSlideId(createdCarousel.slides[0]?.id ?? '');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando carrusel.');
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerateCurrentSlide = async () => {
    if (!activeCarousel || !activeSlide || !project.knowledge) return;
    if (activeSlide.isManuallyEdited && !allowOverwriteEdited) {
      setErrorMsg(
        'Esta diapositiva tiene ediciones manuales protegidas. Marca "Autorizar sobrescritura" si deseas regenerarla con IA.'
      );
      return;
    }
    setErrorMsg(null);
    setRegeneratingSlide(true);
    try {
      const result = await aiProvider.regeneratePartial<CarouselSlide>(
        'carousel_slide',
        activeSlide,
        project.knowledge,
        partialInstruction || 'Haz el mensaje más claro, concreto y memorable.',
        aiProvider.buildConfigFromProject(project)
      );
      const merged: CarouselSlide = {
        ...activeSlide,
        ...result.data,
        id: activeSlide.id,
        order: activeSlide.order,
        isManuallyEdited: false,
      };
      const nextList = project.carousels.map((c) =>
        c.id === activeCarousel.id
          ? {
              ...c,
              slides: c.slides.map((s) => (s.id === activeSlide.id ? merged : s)),
              updatedAt: new Date().toISOString(),
            }
          : c
      );
      onUpdateCarousels(nextList, `Regenerada diapositiva ${activeSlide.order}`, result.log);
      setPartialInstruction('');
      setAllowOverwriteEdited(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error regenerando diapositiva.');
    } finally {
      setRegeneratingSlide(false);
    }
  };

  const moveSlide = (fromIdx: number, toIdx: number) => {
    if (!activeCarousel || toIdx < 0 || toIdx >= activeCarousel.slides.length) return;
    const copy = [...activeCarousel.slides];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    const reindexed = copy.map((s, idx) => ({ ...s, order: idx + 1 }));
    updateActiveCarousel((c) => ({ ...c, slides: reindexed }));
  };

  const duplicateSlide = (slide: CarouselSlide) => {
    if (!activeCarousel) return;
    const clone: CarouselSlide = {
      ...slide,
      id: createUid('sl'),
      title: `${slide.title} (copia)`,
      isManuallyEdited: true,
    };
    const idx = activeCarousel.slides.findIndex((s) => s.id === slide.id);
    const copy = [...activeCarousel.slides];
    copy.splice(idx + 1, 0, clone);
    const reindexed = copy.map((s, i) => ({ ...s, order: i + 1 }));
    updateActiveCarousel((c) => ({ ...c, slides: reindexed }));
    setSelectedSlideId(clone.id);
  };

  const addEmptySlide = () => {
    if (!activeCarousel) return;
    const newSlide: CarouselSlide = {
      id: createUid('sl'),
      order: activeCarousel.slides.length + 1,
      role: 'desarrollo',
      layout: 'tarjeta',
      eyebrow: project.category.toUpperCase(),
      title: 'Nueva idea clave',
      subtitle: 'Añade aquí el desarrollo principal para esta tarjeta.',
      bullets: ['Punto de apoyo 1', 'Punto de apoyo 2'],
      footerAuthor: project.name,
      citationIds: [],
      isManuallyEdited: true,
    };
    updateActiveCarousel((c) => ({ ...c, slides: [...c.slides, newSlide] }));
    setSelectedSlideId(newSlide.id);
  };

  const deleteSlide = (slideId: string) => {
    if (!activeCarousel || activeCarousel.slides.length <= 1) return;
    const remaining = activeCarousel.slides
      .filter((s) => s.id !== slideId)
      .map((s, i) => ({ ...s, order: i + 1 }));
    updateActiveCarousel((c) => ({ ...c, slides: remaining }));
    if (activeSlide?.id === slideId) {
      setSelectedSlideId(remaining[0].id);
    }
  };

  const handleExportCurrentPng = async () => {
    if (!previewRef.current || !activeCarousel || !activeSlide) return;
    setExporting('png');
    try {
      await exportElementToPng(
        previewRef.current,
        `${activeCarousel.title.toLowerCase().replace(/\s+/g, '-')}-slide-${activeSlide.order}.png`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error exportando PNG.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportAllPng = async () => {
    if (!activeCarousel) return;
    setExporting('batch-png');
    try {
      const elements = batchSlideRefs.current.filter((el): el is HTMLDivElement => el !== null);
      for (let i = 0; i < elements.length; i++) {
        await exportElementToPng(
          elements[i],
          `${activeCarousel.title.toLowerCase().replace(/\s+/g, '-')}-${String(i + 1).padStart(2, '0')}.png`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error exportando lote PNG.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async () => {
    if (!activeCarousel) return;
    setExporting('pdf');
    try {
      const dims = getCarouselDimensions(activeCarousel.format);
      const elements = batchSlideRefs.current.filter((el): el is HTMLDivElement => el !== null);
      await exportElementsToPdf(
        elements,
        `${activeCarousel.title.toLowerCase().replace(/\s+/g, '-')}.pdf`,
        dims.width,
        dims.height
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error exportando PDF.');
    } finally {
      setExporting(null);
    }
  };

  const aspectClass =
    activeCarousel?.format === '1080x1080'
      ? 'aspect-square max-w-[440px]'
      : activeCarousel?.format === '1080x1920'
      ? 'aspect-[9/16] max-w-[340px]'
      : 'aspect-[4/5] max-w-[400px]';

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Editor de Carruseles Educativos
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Edición directa por diapositiva, reordenamiento, protección de cambios manuales y exportación real PNG / PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {project.carousels.length > 0 && (
            <select
              aria-label="Seleccionar carrusel"
              value={activeCarousel?.id ?? ''}
              onChange={(e) => {
                setSelectedCarouselId(e.target.value);
                const found = project.carousels.find((c) => c.id === e.target.value);
                setSelectedSlideId(found?.slides[0]?.id ?? '');
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {project.carousels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}

          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
            <span>Slides:</span>
            <input
              type="number"
              min={4}
              max={12}
              value={slideCountInput}
              onChange={(e) => setSlideCountInput(Number(e.target.value) || 6)}
              className="w-14 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-mono-tabular dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>

          <select
            aria-label="Estilo visual al generar carrusel"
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
            onClick={() => void handleGenerateCarousel()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600 cursor-pointer whitespace-nowrap"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {generating ? 'Generando...' : 'Generar carrusel con IA'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {!activeCarousel || !activeSlide ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No hay carruseles en este proyecto todavía.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Genera uno automáticamente desde el Motor de Conocimiento usando el botón superior.
          </p>
        </div>
      ) : (
        <>
          {/* Style & Export Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-3">
              {/* Format */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-950">
                {(['1080x1350', '1080x1080', '1080x1920'] as CarouselFormat[]).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => updateActiveCarousel((c) => ({ ...c, format: fmt }))}
                    className={`rounded-md px-2 py-1 text-xs font-mono-tabular transition-colors cursor-pointer ${
                      activeCarousel.format === fmt
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {fmt === '1080x1350' ? '4:5' : fmt === '1080x1080' ? '1:1' : '9:16'}
                  </button>
                ))}
              </div>

              <select
                aria-label="Estilo visual del carrusel"
                value={activeCarousel.visualStyle ?? 'editorial'}
                onChange={(e) =>
                  updateActiveCarousel((c) => ({ ...c, visualStyle: e.target.value as SlideVisualStyle }))
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {SLIDE_VISUAL_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    Estilo: {s.label}
                  </option>
                ))}
              </select>

              {/* Palette */}
              <select
                disabled={(activeCarousel.visualStyle ?? 'editorial') !== 'editorial'}
                title={
                  (activeCarousel.visualStyle ?? 'editorial') !== 'editorial'
                    ? 'El estilo visual define su propia paleta'
                    : undefined
                }
                aria-label="Paleta de color del carrusel"
                value={activeCarousel.palette.id}
                onChange={(e) => {
                  const pal =
                    CAROUSEL_PALETTES.find((p) => p.id === e.target.value) ?? CAROUSEL_PALETTES[0];
                  updateActiveCarousel((c) => ({ ...c, palette: pal }));
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {CAROUSEL_PALETTES.map((p) => (
                  <option key={p.id} value={p.id}>
                    Paleta: {p.name}
                  </option>
                ))}
              </select>

              {/* Font style */}
              <select
                aria-label="Tipografía del carrusel"
                value={activeCarousel.fontStyle}
                onChange={(e) =>
                  updateActiveCarousel((c) => ({
                    ...c,
                    fontStyle: e.target.value as Carousel['fontStyle'],
                  }))
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="moderno">Tipografía: Moderna</option>
                <option value="editorial">Tipografía: Editorial</option>
                <option value="tecnico">Tipografía: Técnica</option>
              </select>

              <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeCarousel.showSlideNumbers}
                  onChange={(e) =>
                    updateActiveCarousel((c) => ({ ...c, showSlideNumbers: e.target.checked }))
                  }
                />
                <span>Numeración</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExportCurrentPng()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting === 'png' ? 'Exportando...' : 'PNG actual'}
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExportAllPng()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting === 'batch-png' ? 'Exportando lote...' : 'Todos en PNG'}
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExportPdf()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                {exporting === 'pdf' ? 'Generando PDF...' : 'PDF multipágina'}
              </button>
            </div>
          </div>

          {/* Horizontal Slide Strip */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 whitespace-nowrap dark:text-slate-200">
                Diapositivas ({activeCarousel.slides.length})
              </span>
              <button
                type="button"
                onClick={addEmptySlide}
                aria-label="Añadir diapositiva"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <Plus className="h-3 w-3" />
                Añadir
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1">
              {activeCarousel.slides.map((slide, idx) => {
                const isCurrent = slide.id === activeSlide.id;
                return (
                  <div
                    key={slide.id}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex !== null && dragIndex !== idx) {
                        moveSlide(dragIndex, idx);
                      }
                      setDragIndex(null);
                    }}
                    className={`min-w-[188px] max-w-[215px] shrink-0 rounded-lg border p-2.5 transition-colors ${
                      isCurrent
                        ? 'border-blue-500 bg-blue-50/60 dark:border-blue-500 dark:bg-blue-950/30'
                        : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSlideId(slide.id)}
                      className="w-full text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono-tabular font-semibold">
                          {String(slide.order).padStart(2, '0')} · {slide.role}
                        </span>
                        {slide.isManuallyEdited && <span>Editado</span>}
                      </div>
                      <div className="mt-1 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {slide.title}
                      </div>
                    </button>

                    <div className="mt-1.5 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSlide(idx, idx - 1)}
                        aria-label={`Subir diapositiva ${slide.order}`}
                        className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === activeCarousel.slides.length - 1}
                        onClick={() => moveSlide(idx, idx + 1)}
                        aria-label={`Bajar diapositiva ${slide.order}`}
                        className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateSlide(slide)}
                        aria-label={`Duplicar diapositiva ${slide.order}`}
                        className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={activeCarousel.slides.length <= 1}
                        onClick={() => deleteSlide(slide.id)}
                        aria-label={`Eliminar diapositiva ${slide.order}`}
                        className="rounded p-1 text-slate-500 hover:bg-red-100 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/50 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2-Column Carousel Stage + Editor */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Live Scaled Slide Canvas (7 cols) */}
            <div className="xl:col-span-7 flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-100/80 p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-950/70">
              <div
                ref={previewRef}
                data-testid="carousel-slide-canvas"
                className={`w-full ${aspectClass} overflow-hidden rounded-xl shadow-lg`}
              >
                <SlideSurface
                  slide={activeSlide}
                  totalSlides={activeCarousel.slides.length}
                  palette={activeCarousel.palette}
                  fontStyle={activeCarousel.fontStyle}
                  visualStyle={activeCarousel.visualStyle}
                  showNumbers={activeCarousel.showSlideNumbers}
                />
              </div>
              <p className="mt-3 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                Previsualización escalada · Salida {activeCarousel.format} px
              </p>
            </div>

            {/* Direct Slide Editor (5 cols) */}
            <div className="xl:col-span-5 space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Contenido de diapositiva {String(activeSlide.order).padStart(2, '0')}
                </h3>
                {activeSlide.isManuallyEdited && (
                  <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    Edición manual protegida
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="sl-role" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Rol narrativo
                  </label>
                  <select
                    id="sl-role"
                    value={activeSlide.role}
                    onChange={(e) => updateActiveSlide({ role: e.target.value as CarouselRole })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="portada">Portada</option>
                    <option value="desarrollo">Desarrollo</option>
                    <option value="resumen">Resumen</option>
                    <option value="cta">Llamada a la acción (CTA)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="sl-layout" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Diseño visual
                  </label>
                  <select
                    id="sl-layout"
                    value={activeSlide.layout}
                    onChange={(e) => updateActiveSlide({ layout: e.target.value as CarouselLayout })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="centrado">Centrado</option>
                    <option value="dividido">Dividido</option>
                    <option value="tarjeta">Tarjeta destacada</option>
                    <option value="cita">Cita</option>
                    <option value="pasos">Pasos numerados</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="sl-eyebrow" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Etiqueta superior
                </label>
                <input
                  id="sl-eyebrow"
                  type="text"
                  value={activeSlide.eyebrow}
                  onChange={(e) => updateActiveSlide({ eyebrow: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="sl-title" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Título principal
                </label>
                <textarea
                  id="sl-title"
                  rows={3}
                  value={activeSlide.title}
                  onChange={(e) => updateActiveSlide({ title: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="sl-subtitle" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Subtítulo / texto de apoyo
                </label>
                <textarea
                  id="sl-subtitle"
                  rows={3}
                  value={activeSlide.subtitle}
                  onChange={(e) => updateActiveSlide({ subtitle: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="sl-bullets" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Viñetas (una por línea)
                </label>
                <textarea
                  id="sl-bullets"
                  rows={3}
                  value={activeSlide.bullets.join('\n')}
                  onChange={(e) =>
                    updateActiveSlide({
                      bullets: e.target.value.split('\n').filter((b) => b.trim().length > 0),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="sl-footer" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Pie / Autor
                </label>
                <input
                  id="sl-footer"
                  type="text"
                  value={activeSlide.footerAuthor}
                  onChange={(e) => updateActiveSlide({ footerAuthor: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {/* Partial AI Regeneration */}
              <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <label htmlFor="sl-regen-prompt" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Regeneración parcial de esta diapositiva
                </label>
                <input
                  id="sl-regen-prompt"
                  type="text"
                  value={partialInstruction}
                  onChange={(e) => setPartialInstruction(e.target.value)}
                  placeholder="Ej. Hazlo más breve y añade un ejemplo práctico"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                {activeSlide.isManuallyEdited && (
                  <label className="flex items-center gap-2 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowOverwriteEdited}
                      onChange={(e) => setAllowOverwriteEdited(e.target.checked)}
                    />
                    <span>Autorizar sobrescritura de cambios manuales</span>
                  </label>
                )}
                <button
                  type="button"
                  disabled={regeneratingSlide || !project.knowledge}
                  onClick={() => void handleRegenerateCurrentSlide()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 cursor-pointer"
                >
                  {regeneratingSlide ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Regenerar solo esta diapositiva
                </button>
              </div>
            </div>
          </div>

          <QualityAndGuidePanel
            target={{ kind: 'carousel', data: activeCarousel }}
            knowledge={project.knowledge}
            kindLabel="Carrusel educativo"
            title={activeCarousel.title}
            styleOrStructure={`Formato ${activeCarousel.format} · Tipografía ${activeCarousel.fontStyle}`}
            keyIdeas={activeCarousel.slides.slice(0, 5).map((s) => s.title)}
            targetAudience={project.targetAudience}
          />

          {/* Offscreen full-resolution render container for real batch PNG & PDF export */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed -left-[9999px] top-0 opacity-100"
          >
            {activeCarousel.slides.map((slide, idx) => {
              const dims = getCarouselDimensions(activeCarousel.format);
              return (
                <div
                  key={slide.id}
                  ref={(el) => {
                    batchSlideRefs.current[idx] = el;
                  }}
                  style={{ width: `${dims.width / 2}px`, height: `${dims.height / 2}px` }}
                >
                  <SlideSurface
                    slide={slide}
                    totalSlides={activeCarousel.slides.length}
                    palette={activeCarousel.palette}
                    fontStyle={activeCarousel.fontStyle}
                    visualStyle={activeCarousel.visualStyle}
                    showNumbers={activeCarousel.showSlideNumbers}
                    exportScale
                  />
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function SlideSurface({
  slide,
  totalSlides,
  palette: basePalette,
  fontStyle,
  visualStyle,
  showNumbers,
  exportScale = false,
}: {
  slide: CarouselSlide;
  totalSlides: number;
  palette: CarouselPalette;
  fontStyle: Carousel['fontStyle'];
  visualStyle?: SlideVisualStyle;
  showNumbers: boolean;
  exportScale?: boolean;
}) {
  const theme = getSlideStyleTheme(visualStyle, basePalette);
  const palette = theme.colors;
  const headingFont =
    theme.headingClass ??
    (fontStyle === 'editorial'
      ? 'font-editorial'
      : fontStyle === 'tecnico'
      ? 'font-mono-tabular'
      : 'font-display');

  const pad = exportScale ? 'p-10' : 'p-5';
  const isCover = slide.role === 'portada';
  const isCta = slide.role === 'cta';
  const surfaceFill = isCover ? palette.bg : palette.surface;
  const titleSize = isCover
    ? exportScale
      ? 'text-[30px]'
      : 'text-lg sm:text-[21px]'
    : exportScale
    ? 'text-[25px]'
    : 'text-base sm:text-[18px]';

  return (
    <div
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden ${pad} select-none`}
      style={{ backgroundColor: palette.bg, color: palette.text, ...theme.root }}
    >
      {theme.decorations && (
        <>
          {/* Subtle architectural accent geometry */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-14 -top-14 h-44 w-44 rounded-full"
            style={{
              background: `radial-gradient(circle, ${palette.accent}22 0%, transparent 72%)`,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-16 -left-16 h-48 w-48 rounded-full"
            style={{
              background: `radial-gradient(circle, ${palette.accent}14 0%, transparent 72%)`,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
            style={{ backgroundColor: palette.accent }}
          />
        </>
      )}
      {visualStyle === 'tablero' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-2 h-5 w-20 -translate-x-1/2 rounded-md"
          style={{ background: 'linear-gradient(#CBD5E1, #94A3B8)', boxShadow: '0 1px 2px rgba(15,23,42,0.25)' }}
        />
      )}

      {/* Top Editorial Header + Progress Segments */}
      <div className="relative z-10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: palette.accent }}
            />
            <span
              className="truncate font-mono-tabular text-[10px] font-bold tracking-[0.14em] uppercase"
              style={{ color: palette.accent }}
            >
              {slide.eyebrow}
            </span>
          </div>
          {showNumbers && (
            <span
              className="font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
              style={{
                backgroundColor: `${palette.accent}18`,
                color: palette.accent,
              }}
            >
              {String(slide.order).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')}
            </span>
          )}
        </div>

        {/* Slide progress track */}
        <div className="flex gap-1">
          {Array.from({ length: totalSlides }).map((_, idx) => (
            <div
              key={idx}
              className="h-0.5 flex-1 rounded-full"
              style={{
                backgroundColor:
                  idx + 1 <= slide.order ? palette.accent : `${palette.muted}33`,
                opacity: idx + 1 === slide.order ? 1 : idx + 1 < slide.order ? 0.55 : 0.45,
              }}
            />
          ))}
        </div>
      </div>

      {/* Main Content by Role & Layout */}
      <div className={`relative z-10 my-auto ${exportScale ? 'py-3' : 'py-1.5'} min-h-0`}>
        {slide.layout === 'centrado' && (
          <div
            className={`flex flex-col ${
              isCover || isCta ? 'items-start text-left' : 'items-center text-center'
            }`}
          >
            {isCover && (
              <div
                className="mb-2.5 h-0.5 w-12"
                style={{ backgroundColor: palette.accent }}
              />
            )}
            <h3 className={`${headingFont} ${titleSize} font-bold leading-[1.16] tracking-tight text-balance`}>
              <span style={theme.title}>{slide.title}</span>
            </h3>
            {slide.subtitle && (
              <p
                className={`mt-2.5 ${isCover ? 'max-w-[95%]' : 'max-w-[92%]'} ${
                  exportScale ? 'text-[13.5px]' : 'text-xs'
                } leading-relaxed`}
                style={{ color: palette.muted }}
              >
                {slide.subtitle}
              </p>
            )}
            {slide.bullets.length > 0 && (
              <ul
                className={`mt-3 w-full space-y-1.5 rounded-xl ${
                  exportScale ? 'p-3.5' : 'p-2.5'
                } text-left text-xs`}
                style={theme.card({
                  backgroundColor: surfaceFill,
                  border: `1px solid ${palette.muted}2A`,
                })}
              >
                {slide.bullets.map((b, i) => (
                  <li key={i} className="flex items-start gap-2 leading-snug">
                    <span
                      className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold"
                      style={theme.badge(i)}
                    >
                      ✓
                    </span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
            {isCta && (
              <div
                className="mt-4 inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold"
                style={{ backgroundColor: palette.accent, color: palette.accentText }}
              >
                <span>Aplica este método hoy</span>
                <span>→</span>
              </div>
            )}
          </div>
        )}

        {slide.layout === 'tarjeta' && (
          <div
            className="overflow-hidden rounded-2xl shadow-xs"
            style={theme.card({
              backgroundColor: palette.surface,
              border: `1px solid ${palette.muted}33`,
            })}
          >
            {theme.decorations && <div className="h-1.5 w-full" style={{ backgroundColor: palette.accent }} />}
            <div className={exportScale ? 'p-5' : 'p-3.5 sm:p-4'}>
              <div className="flex items-start justify-between gap-2">
                <h3
                  className={`${headingFont} ${
                    exportScale ? 'text-[19px]' : 'text-base sm:text-[17px]'
                  } font-bold leading-snug`}
                >
                  <span style={theme.pill(0) ?? theme.title}>{slide.title}</span>
                </h3>
                <span
                  className="font-mono-tabular shrink-0 text-base font-bold opacity-35"
                  style={{ color: palette.accent }}
                >
                  {String(slide.order).padStart(2, '0')}
                </span>
              </div>
              {slide.subtitle && (
                <p className="mt-1.5 text-xs leading-relaxed" style={{ color: palette.muted }}>
                  {slide.subtitle}
                </p>
              )}
              {slide.bullets.length > 0 && (
                <ul className="mt-3 space-y-1.5 border-t pt-2.5 text-xs" style={{ borderColor: `${palette.muted}24` }}>
                  {slide.bullets.map((b, i) => (
                    <li key={i} className="flex items-start gap-2 leading-snug">
                      <span className="font-bold" style={{ color: palette.accent }}>
                        →
                      </span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {slide.layout === 'cita' && (
          <div
            className={`rounded-2xl ${exportScale ? 'p-5' : 'p-4'}`}
            style={theme.card(
              {
                backgroundColor: palette.surface,
                border: `1px solid ${palette.muted}2A`,
              },
              1
            )}
          >
            <div
              className="font-editorial text-4xl leading-none"
              style={{ color: palette.accent }}
            >
              &ldquo;
            </div>
            <blockquote
              className={`${headingFont} -mt-1.5 ${
                exportScale ? 'text-[21px]' : 'text-base sm:text-[18px]'
              } font-bold leading-[1.24]`}
            >
              {slide.title}
            </blockquote>
            <div
              className="my-3 h-0.5 w-14"
              style={{ backgroundColor: palette.accent }}
            />
            {slide.subtitle && (
              <p className="text-xs leading-relaxed" style={{ color: palette.muted }}>
                {slide.subtitle}
              </p>
            )}
          </div>
        )}

        {slide.layout === 'pasos' && (
          <div className="space-y-2.5">
            <div>
              <h3
                className={`${headingFont} ${
                  exportScale ? 'text-[19px]' : 'text-base sm:text-[17px]'
                } font-bold leading-snug`}
              >
                <span style={theme.title}>{slide.title}</span>
              </h3>
              {slide.subtitle && (
                <p className="mt-1 text-xs leading-relaxed" style={{ color: palette.muted }}>
                  {slide.subtitle}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              {slide.bullets.map((b, i) => (
                <div
                  key={i}
                  className={`flex items-start gap-2.5 rounded-xl ${
                    exportScale ? 'p-3 text-xs' : 'p-2.5 text-[11.5px]'
                  } shadow-2xs`}
                  style={theme.card(
                    {
                      backgroundColor: palette.surface,
                      border: `1px solid ${palette.muted}26`,
                    },
                    i
                  )}
                >
                  <span
                    className="font-mono-tabular flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold"
                    style={theme.badge(i)}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="leading-snug font-medium">{b.replace(/^\d+\.\s*/, '')}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {slide.layout === 'dividido' && (
          <div className="space-y-2.5">
            <div
              className={`rounded-xl ${exportScale ? 'p-4' : 'p-3.5'}`}
              style={{ backgroundColor: palette.accent, color: palette.accentText }}
            >
              <h3 className={`${headingFont} text-base sm:text-[17px] font-bold leading-snug`}>
                {slide.title}
              </h3>
              {slide.subtitle && (
                <p className="mt-1 text-xs leading-relaxed opacity-90">
                  {slide.subtitle}
                </p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {slide.bullets.map((b, i) => (
                <div
                  key={i}
                  className={`flex items-start gap-2.5 rounded-xl ${
                    exportScale ? 'p-3 text-xs' : 'p-2.5 text-[11.5px]'
                  }`}
                  style={theme.card(
                    {
                      backgroundColor: palette.surface,
                      border: `1px solid ${palette.muted}2A`,
                    },
                    i
                  )}
                >
                  <span
                    className="font-mono-tabular text-[11px] font-bold"
                    style={{ color: palette.accent }}
                  >
                    0{i + 1}
                  </span>
                  <span className="leading-snug">{b}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Editorial Footer */}
      <div
        className="relative z-10 flex items-center justify-between gap-2 pt-2 text-[10.5px]"
        style={{ borderTop: `1px solid ${palette.muted}2A`, color: palette.muted }}
      >
        <span className="truncate font-medium">{slide.footerAuthor}</span>
        <span className="font-mono-tabular shrink-0 text-[10px] uppercase tracking-wider opacity-80">
          {slide.role === 'cta' ? 'Guardar guía →' : 'Desliza →'}
        </span>
      </div>
    </div>
  );
}
