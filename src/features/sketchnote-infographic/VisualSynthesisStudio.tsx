import { useEffect, useMemo, useRef, useState } from 'react';
import rough from 'roughjs';
import { Download, Loader2, Sparkles } from 'lucide-react';
import {
  Infographic,
  InfographicStructure,
  Project,
  Sketchnote,
  SketchnoteBlock,
  SketchnoteStyle,
} from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  exportSvgElementToPng,
  exportSvgElementToSvg,
} from '../../services/export/exportService';
import { SKETCH_PALETTES, WHITEBOARD_COLORS } from '../../utils/palettes';
import {
  computeEditorialSketchnoteLayout,
  computeInfographicLayout,
  wrapSvgTextLines,
} from '../../utils/visualLayout';
import { SCOPE_FOOTER_DISCLAIMER } from '../../utils/editorialQuality';
import { QualityAndGuidePanel } from '../../components/QualityAndGuidePanel';
import { SketchnoteDoodle } from './doodles';

interface VisualSynthesisStudioProps {
  project: Project;
  onUpdateSketchnotes: (
    items: Sketchnote[],
    snapshotLabel?: string,
    aiLog?: Project['aiLogs'][0]
  ) => void;
  onUpdateInfographics: (
    items: Infographic[],
    snapshotLabel?: string,
    aiLog?: Project['aiLogs'][0]
  ) => void;
}

const STRUCTURE_LABELS: Record<InfographicStructure, string> = {
  procesos: 'Procesos',
  cronologica: 'Cronológica',
  comparativa: 'Comparativa',
  jerarquica: 'Jerárquica',
  estadistica: 'Estadística',
  causa_efecto: 'Causa y efecto',
};

function roundedRectPath(x: number, y: number, w: number, h: number, r = 14): string {
  const rad = Math.min(r, w / 2, h / 2);
  return [
    `M ${x + rad} ${y}`,
    `L ${x + w - rad} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + rad}`,
    `L ${x + w} ${y + h - rad}`,
    `Q ${x + w} ${y + h} ${x + w - rad} ${y + h}`,
    `L ${x + rad} ${y + h}`,
    `Q ${x} ${y + h} ${x} ${y + h - rad}`,
    `L ${x} ${y + rad}`,
    `Q ${x} ${y} ${x + rad} ${y}`,
    'Z',
  ].join(' ');
}

function normalizeSketchStroke(color: string, fallback: string): string {
  const lower = (color || '').toLowerCase();
  if (lower === '#6d28d9' || lower === '#4f46e5' || lower === '#c084fc') {
    return WHITEBOARD_COLORS.ink;
  }
  if (lower === '#2563eb' || lower === '#0369a1') {
    return WHITEBOARD_COLORS.ink;
  }
  if (lower === '#0d9488' || lower === '#059669') {
    return WHITEBOARD_COLORS.green;
  }
  if (lower === '#c2410c') {
    return WHITEBOARD_COLORS.orange;
  }
  if (lower === '#d97706') {
    return WHITEBOARD_COLORS.yellow;
  }
  return color || fallback;
}

export function VisualSynthesisStudio({
  project,
  onUpdateSketchnotes,
  onUpdateInfographics,
}: VisualSynthesisStudioProps) {
  const [mode, setMode] = useState<'sketchnote' | 'infographic'>('sketchnote');
  const [selectedSketchId, setSelectedSketchId] = useState(project.sketchnotes[0]?.id ?? '');
  const [selectedInfoId, setSelectedInfoId] = useState(project.infographics[0]?.id ?? '');

  const activeSketch =
    project.sketchnotes.find((s) => s.id === selectedSketchId) ?? project.sketchnotes[0] ?? null;
  const activeInfo =
    project.infographics.find((i) => i.id === selectedInfoId) ?? project.infographics[0] ?? null;

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const sketchSvgRef = useRef<SVGSVGElement | null>(null);
  const infoSvgRef = useRef<SVGSVGElement | null>(null);
  const roughGroupRef = useRef<SVGGElement | null>(null);
  const infoRoughGroupRef = useRef<SVGGElement | null>(null);

  const sketchPalette =
    SKETCH_PALETTES.find((p) => p.id === (activeSketch?.paletteId ?? 'whiteboard-clasico')) ??
    SKETCH_PALETTES[0];
  const infoPalette =
    SKETCH_PALETTES.find((p) => p.id === (activeInfo?.paletteId ?? 'whiteboard-clasico')) ??
    SKETCH_PALETTES[0];

  const isDarkSketch = sketchPalette.id === 'pizarra-estudio';
  const isDarkInfo = infoPalette.id === 'pizarra-estudio';

  const sketchLayout = useMemo(() => {
    if (!activeSketch) return null;
    return computeEditorialSketchnoteLayout(activeSketch, isDarkSketch);
  }, [activeSketch, isDarkSketch]);

  const infoGeometry = useMemo(() => {
    if (!activeInfo) return null;
    return computeInfographicLayout(activeInfo);
  }, [activeInfo]);

  // RoughJS rendering for Sketchnote Whiteboard
  useEffect(() => {
    const group = roughGroupRef.current;
    const svg = sketchSvgRef.current;
    if (!group || !svg || !activeSketch || !sketchLayout || mode !== 'sketchnote') return;

    while (group.firstChild) {
      group.removeChild(group.firstChild);
    }

    const rc = rough.svg(svg);
    const roughness =
      activeSketch.style === 'manuscrito'
        ? 1.35
        : activeSketch.style === 'whiteboard' || activeSketch.style === 'cuaderno'
        ? 1.0
        : activeSketch.style === 'editorial'
        ? 0.7
        : 0.55;

    const hasTwoTitleLines = sketchLayout.titleLines.length > 1;
    const underlineY = hasTwoTitleLines ? 102 : 88;
    group.appendChild(
      rc.line(54, underlineY, Math.min(620, 56 + sketchLayout.titleHighlightWidth), underlineY + 1, {
        stroke: sketchPalette.ink,
        strokeWidth: 2.1,
        roughness: roughness * 0.9,
        seed: 14,
      })
    );

    group.appendChild(
      rc.line(836, 128, 1140, 126, {
        stroke: isDarkSketch ? '#FACC15' : WHITEBOARD_COLORS.yellow,
        strokeWidth: 2.1,
        roughness: 1.0,
        seed: 22,
      })
    );

    sketchLayout.cards.forEach((card, idx) => {
      const cardPath = roundedRectPath(card.x, card.y, card.width, card.height, 14);
      const cardFill = isDarkSketch ? '#162235' : '#FFFFFF';
      const strokeCol = isDarkSketch
        ? card.strokeColor
        : normalizeSketchStroke(card.strokeColor, sketchPalette.accents[idx % sketchPalette.accents.length]);
      group.appendChild(
        rc.path(cardPath, {
          stroke: strokeCol,
          strokeWidth: activeSketch.style === 'minimalista' ? 1.35 : 1.8,
          fill: cardFill,
          fillStyle: 'solid',
          roughness,
          bowing: 0.85,
          seed: idx + 100,
        })
      );
    });

    group.appendChild(
      rc.path(roundedRectPath(52, 654, 382, 138, 14), {
        stroke: isDarkSketch ? '#FB923C' : WHITEBOARD_COLORS.orange,
        strokeWidth: 1.85,
        fill: isDarkSketch ? '#1C2230' : '#FFFFFF',
        fillStyle: 'solid',
        roughness,
        seed: 301,
      })
    );

    group.appendChild(
      rc.path(roundedRectPath(456, 654, 634, 138, 14), {
        stroke: isDarkSketch ? '#4ADE80' : WHITEBOARD_COLORS.green,
        strokeWidth: 1.85,
        fill: isDarkSketch ? '#162925' : '#FFFFFF',
        fillStyle: 'solid',
        roughness,
        seed: 302,
      })
    );

    sketchLayout.connectors.forEach((conn, idx) => {
      group.appendChild(
        rc.curve(
          [
            [conn.x1, conn.y1],
            [conn.cx, conn.cy],
            [conn.x2, conn.y2],
          ],
          {
            stroke: sketchPalette.ink,
            strokeWidth: 1.8,
            roughness: roughness + 0.1,
            bowing: 1.05,
            seed: idx + 400,
          }
        )
      );

      const angle = Math.atan2(conn.y2 - conn.cy, conn.x2 - conn.cx);
      const headLen = 8.5;
      group.appendChild(
        rc.line(
          conn.x2,
          conn.y2,
          conn.x2 - headLen * Math.cos(angle - Math.PI / 6),
          conn.y2 - headLen * Math.sin(angle - Math.PI / 6),
          { stroke: sketchPalette.ink, strokeWidth: 1.8, roughness: 0.3, seed: idx + 450 }
        )
      );
      group.appendChild(
        rc.line(
          conn.x2,
          conn.y2,
          conn.x2 - headLen * Math.cos(angle + Math.PI / 6),
          conn.y2 - headLen * Math.sin(angle + Math.PI / 6),
          { stroke: sketchPalette.ink, strokeWidth: 1.8, roughness: 0.3, seed: idx + 480 }
        )
      );
    });

    group.appendChild(
      rc.curve(
        [
          [1086, 764],
          [1112, 768],
          [1138, 744],
        ],
        {
          stroke: sketchPalette.ink,
          strokeWidth: 2,
          roughness: 0.9,
          seed: 510,
        }
      )
    );
    group.appendChild(
      rc.line(1138, 744, 1127, 743, { stroke: sketchPalette.ink, strokeWidth: 2, roughness: 0.3, seed: 511 })
    );
    group.appendChild(
      rc.line(1138, 744, 1136, 755, { stroke: sketchPalette.ink, strokeWidth: 2, roughness: 0.3, seed: 512 })
    );
  }, [activeSketch, isDarkSketch, mode, sketchLayout, sketchPalette]);

  // RoughJS rendering for Infographic Whiteboard
  useEffect(() => {
    const group = infoRoughGroupRef.current;
    const svg = infoSvgRef.current;
    if (!group || !svg || !activeInfo || !infoGeometry || mode !== 'infographic') return;

    while (group.firstChild) {
      group.removeChild(group.firstChild);
    }

    const rc = rough.svg(svg);
    const headerStroke = isDarkInfo ? '#60A5FA' : WHITEBOARD_COLORS.ink;

    // Hand-drawn header baseline divider (replaces corporate dark masthead)
    group.appendChild(
      rc.line(54, 166, 846, 165, {
        stroke: headerStroke,
        strokeWidth: 2.1,
        roughness: 1.0,
        seed: 20,
      })
    );

    if (activeInfo.structure === 'comparativa' || activeInfo.structure === 'causa_efecto') {
      group.appendChild(
        rc.line(54, 228, 428, 227, {
          stroke: infoPalette.accents[0],
          strokeWidth: 2.2,
          roughness: 0.95,
          seed: 31,
        })
      );
      group.appendChild(
        rc.line(472, 228, 846, 227, {
          stroke: infoPalette.accents[1],
          strokeWidth: 2.2,
          roughness: 0.95,
          seed: 32,
        })
      );
    }

    // Hand-drawn structural spine & flow arrows
    infoGeometry.spineLines.forEach((line, idx) => {
      const col = infoPalette.accents[idx % infoPalette.accents.length];
      group.appendChild(
        rc.line(line.x1, line.y1, line.x2, line.y2, {
          stroke: col,
          strokeWidth: 2.1,
          roughness: 0.9,
          strokeLineDash: activeInfo.structure === 'comparativa' ? [7, 6] : undefined,
          seed: idx + 60,
        })
      );
      if (line.arrow) {
        const angle = Math.atan2(line.y2 - line.y1, line.x2 - line.x1);
        const len = 9;
        group.appendChild(
          rc.line(
            line.x2,
            line.y2,
            line.x2 - len * Math.cos(angle - Math.PI / 6),
            line.y2 - len * Math.sin(angle - Math.PI / 6),
            { stroke: col, strokeWidth: 2.1, roughness: 0.35, seed: idx + 90 }
          )
        );
        group.appendChild(
          rc.line(
            line.x2,
            line.y2,
            line.x2 - len * Math.cos(angle + Math.PI / 6),
            line.y2 - len * Math.sin(angle + Math.PI / 6),
            { stroke: col, strokeWidth: 2.1, roughness: 0.35, seed: idx + 110 }
          )
        );
      }
    });

    // Hand-drawn card frames, underlines & process circles
    infoGeometry.slots.forEach((slot, idx) => {
      const accent = infoPalette.accents[slot.accentIndex % infoPalette.accents.length];
      const cardFill = isDarkInfo ? '#162235' : '#FFFFFF';
      group.appendChild(
        rc.path(roundedRectPath(slot.x, slot.y, slot.width, slot.height, 12), {
          stroke: accent,
          strokeWidth: 1.85,
          fill: cardFill,
          fillStyle: 'solid',
          roughness: 1.0,
          bowing: 0.85,
          seed: idx + 200,
        })
      );

      // Subtle hand-drawn underline under block kicker/header
      group.appendChild(
        rc.line(slot.x + 22, slot.y + 38, slot.x + Math.min(slot.width - 24, 240), slot.y + 38, {
          stroke: accent,
          strokeWidth: 1.5,
          roughness: 0.85,
          seed: idx + 250,
        })
      );

      if (activeInfo.structure === 'procesos') {
        group.appendChild(
          rc.circle(82, slot.y + slot.height / 2, 40, {
            stroke: accent,
            strokeWidth: 2.1,
            fill: isDarkInfo ? '#1E293B' : WHITEBOARD_COLORS.yellowHighlight,
            fillStyle: 'solid',
            roughness: 1.0,
            seed: idx + 320,
          })
        );
      }

      if (activeInfo.structure === 'cronologica') {
        group.appendChild(
          rc.circle(450, slot.y + slot.height / 2, 18, {
            stroke: accent,
            strokeWidth: 2.4,
            fill: '#FFFFFF',
            fillStyle: 'solid',
            roughness: 0.9,
            seed: idx + 360,
          })
        );
      }

      if (activeInfo.structure === 'estadistica' && slot.index === 0 && slot.block.metricOrTag) {
        group.appendChild(
          rc.path(roundedRectPath(slot.x + slot.width - 210, slot.y + 22, 186, slot.height - 44, 10), {
            stroke: WHITEBOARD_COLORS.orange,
            strokeWidth: 1.8,
            fill: isDarkInfo ? '#3B2314' : WHITEBOARD_COLORS.orangeTint,
            fillStyle: 'solid',
            roughness: 0.95,
            seed: 410,
          })
        );
      }
    });

    // Footer hand-drawn rule
    group.appendChild(
      rc.line(54, 1044, 846, 1044, {
        stroke: infoPalette.muted,
        strokeWidth: 1.4,
        roughness: 0.9,
        seed: 500,
      })
    );
  }, [activeInfo, infoGeometry, infoPalette, isDarkInfo, mode]);

  const handleGenerate = async () => {
    if (!project.knowledge) {
      setErrorMsg('Extrae conocimiento antes de generar láminas visuales.');
      return;
    }
    setErrorMsg(null);
    setGenerating(true);
    try {
      if (mode === 'sketchnote') {
        const res = await aiProvider.generateVisualSynthesis(
          'sketchnote',
          project.knowledge,
          {
            sketchnoteStyle: activeSketch?.style ?? 'whiteboard',
            paletteId: activeSketch?.paletteId ?? 'whiteboard-clasico',
          },
          aiProvider.buildConfigFromProject(project)
        );
        const sk = res.data as Sketchnote;
        onUpdateSketchnotes([...project.sketchnotes, sk], `Sketchnote generado: ${sk.title}`, res.log);
        setSelectedSketchId(sk.id);
      } else {
        const res = await aiProvider.generateVisualSynthesis(
          'infographic',
          project.knowledge,
          {
            infographicStructure: activeInfo?.structure ?? 'procesos',
            paletteId: activeInfo?.paletteId ?? 'whiteboard-clasico',
          },
          aiProvider.buildConfigFromProject(project)
        );
        const inf = res.data as Infographic;
        onUpdateInfographics([...project.infographics, inf], `Infografía generada: ${inf.title}`, res.log);
        setSelectedInfoId(inf.id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando lámina.');
    } finally {
      setGenerating(false);
    }
  };

  const updateSketch = (updater: (s: Sketchnote) => Sketchnote) => {
    if (!activeSketch) return;
    onUpdateSketchnotes(
      project.sketchnotes.map((s) =>
        s.id === activeSketch.id ? { ...updater(s), updatedAt: new Date().toISOString() } : s
      )
    );
  };

  const updateInfo = (updater: (i: Infographic) => Infographic) => {
    if (!activeInfo) return;
    onUpdateInfographics(
      project.infographics.map((i) =>
        i.id === activeInfo.id ? { ...updater(i), updatedAt: new Date().toISOString() } : i
      )
    );
  };

  const sketchHeadingFont =
    activeSketch?.style === 'manuscrito' ||
    activeSketch?.style === 'cuaderno' ||
    activeSketch?.style === 'whiteboard'
      ? 'Caveat, Plus Jakarta Sans, cursive'
      : activeSketch?.style === 'editorial'
      ? 'Playfair Display, serif'
      : 'Plus Jakarta Sans, sans-serif';

  const sketchBodyFont =
    activeSketch?.style === 'manuscrito'
      ? 'Caveat, DM Sans, cursive'
      : 'DM Sans, sans-serif';

  const showRuledLines =
    activeSketch &&
    (activeSketch.style === 'cuaderno' || activeSketch.style === 'manuscrito') &&
    sketchPalette.id !== 'whiteboard-clasico' &&
    sketchPalette.id !== 'whiteboard-consultoria';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMode('sketchnote')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'sketchnote'
                  ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Sketchnotes
            </button>
            <button
              type="button"
              onClick={() => setMode('infographic')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'infographic'
                  ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Infografías
            </button>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {mode === 'sketchnote'
              ? 'Apuntes manuscritos ilustrados sobre pizarra blanca real con trazos de marcador'
              : 'Bloques explicativos sobre la pizarra con jerarquía visual dibujada a mano'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'sketchnote' && project.sketchnotes.length > 1 && (
            <select
              aria-label="Seleccionar sketchnote"
              value={activeSketch?.id ?? ''}
              onChange={(e) => setSelectedSketchId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {project.sketchnotes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
          {mode === 'infographic' && project.infographics.length > 1 && (
            <select
              aria-label="Seleccionar infografía"
              value={activeInfo?.id ?? ''}
              onChange={(e) => setSelectedInfoId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {project.infographics.map((inf) => (
                <option key={inf.id} value={inf.id}>
                  {inf.title}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={generating || !project.knowledge}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#152a45] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Generar {mode === 'sketchnote' ? 'Sketchnote' : 'Infografía'} con IA
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {mode === 'sketchnote' ? (
        !activeSketch || !sketchLayout ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            No hay sketchnotes creados en este proyecto.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-8 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Estilo de sketchnote"
                    value={activeSketch.style}
                    onChange={(e) =>
                      updateSketch((s) => ({ ...s, style: e.target.value as SketchnoteStyle }))
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="whiteboard">Pizarra Whiteboard</option>
                    <option value="manuscrito">Notas manuscritas</option>
                    <option value="cuaderno">Cuaderno ilustrado</option>
                    <option value="editorial">Editorial</option>
                    <option value="tecnico">Plano técnico</option>
                    <option value="minimalista">Minimalista</option>
                  </select>

                  <select
                    aria-label="Paleta del sketchnote"
                    value={activeSketch.paletteId}
                    onChange={(e) => updateSketch((s) => ({ ...s, paletteId: e.target.value }))}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {SKETCH_PALETTES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      sketchSvgRef.current &&
                      exportSvgElementToSvg(
                        sketchSvgRef.current,
                        `${activeSketch.title.toLowerCase().replace(/\s+/g, '-')}-sketchnote.svg`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    SVG
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      sketchSvgRef.current &&
                      void exportSvgElementToPng(
                        sketchSvgRef.current,
                        `${activeSketch.title.toLowerCase().replace(/\s+/g, '-')}-sketchnote.png`,
                        1280,
                        820
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#152a45] cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    PNG
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800">
                <svg
                  ref={sketchSvgRef}
                  data-testid="sketchnote-svg-canvas"
                  viewBox="0 0 1280 820"
                  className="h-auto w-full"
                >
                  <defs>
                    <pattern id="notebook-ruled" width="32" height="28" patternUnits="userSpaceOnUse">
                      <line
                        x1="0"
                        y1="27"
                        x2="32"
                        y2="27"
                        stroke={sketchPalette.muted}
                        strokeWidth="0.7"
                        opacity="0.14"
                      />
                    </pattern>
                    <pattern id="tech-dots" width="24" height="24" patternUnits="userSpaceOnUse">
                      <circle cx="2" cy="2" r="1" fill={sketchPalette.muted} opacity="0.18" />
                    </pattern>
                  </defs>

                  <rect width="1280" height="820" fill={sketchPalette.paper} />
                  {showRuledLines && (
                    <rect width="1280" height="820" fill="url(#notebook-ruled)" />
                  )}
                  {activeSketch.style === 'tecnico' && (
                    <rect width="1280" height="820" fill="url(#tech-dots)" />
                  )}

                  {/* Subtle whiteboard registration corners */}
                  <g stroke="#CBD5E1" strokeWidth="1.2" opacity="0.55">
                    <line x1="22" y1="20" x2="36" y2="20" />
                    <line x1="22" y1="20" x2="22" y2="34" />
                    <line x1="1258" y1="20" x2="1244" y2="20" />
                    <line x1="1258" y1="20" x2="1258" y2="34" />
                  </g>

                  {/* Whiteboard marker emphasis ticks */}
                  <g
                    stroke={sketchPalette.ink}
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    opacity="0.82"
                  >
                    <line x1="24" y1="36" x2="40" y2="48" />
                    <line x1="18" y1="58" x2="38" y2="62" />
                    <line x1="26" y1="82" x2="42" y2="74" />
                  </g>

                  {/* Title yellow marker highlighter swash */}
                  <path
                    d={
                      sketchLayout.titleLines.length > 1
                        ? `M 52 30 Q ${52 + sketchLayout.titleHighlightWidth * 0.5} 23 ${52 + sketchLayout.titleHighlightWidth} 31 L ${48 + sketchLayout.titleHighlightWidth} 96 Q ${52 + sketchLayout.titleHighlightWidth * 0.5} 101 49 95 Z`
                        : `M 52 35 Q ${52 + sketchLayout.titleHighlightWidth * 0.5} 27 ${52 + sketchLayout.titleHighlightWidth} 36 L ${48 + sketchLayout.titleHighlightWidth} 82 Q ${52 + sketchLayout.titleHighlightWidth * 0.5} 87 49 81 Z`
                    }
                    fill={isDarkSketch ? '#854D0E' : WHITEBOARD_COLORS.yellowHighlight}
                    opacity={isDarkSketch ? '0.68' : '0.9'}
                  />

                  {/* Top-right Central Idea Curly Brace & Yellow Highlighter */}
                  <path
                    d="M 696 24 C 680 24, 683 56, 668 74 C 683 92, 680 124, 696 124"
                    fill="none"
                    stroke={sketchPalette.ink}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M 708 26 Q 776 22 844 26 L 840 50 Q 776 53 706 49 Z"
                    fill={isDarkSketch ? '#854D0E' : WHITEBOARD_COLORS.yellowHighlight}
                    opacity={isDarkSketch ? '0.72' : '0.9'}
                  />
                  <text
                    x="714"
                    y="44"
                    fontSize="19"
                    fontWeight="700"
                    fontFamily={sketchHeadingFont}
                    fill={sketchPalette.ink}
                  >
                    Idea central:
                  </text>

                  <text
                    x="714"
                    y="44"
                    fontSize="16"
                    fontWeight="500"
                    fontFamily={sketchBodyFont}
                    fill={sketchPalette.ink}
                  >
                    {sketchLayout.centralIdeaLines.map((line, i, arr) => (
                      <tspan
                        key={i}
                        x={i === 0 ? 850 : 714}
                        dy={i === 0 ? 0 : 25}
                      >
                        {i < arr.length - 1 ? `${line} ` : line}
                      </tspan>
                    ))}
                  </text>

                  {/* Organic hand-drawn roughjs card outlines, underlines and connectors */}
                  <g ref={roughGroupRef} />

                  {/* Main Title & Subtitle */}
                  <text
                    x="58"
                    y={sketchLayout.titleLines.length > 1 ? 58 : 72}
                    fontSize={sketchLayout.titleLines.length > 1 ? '31' : '37'}
                    fontWeight="700"
                    fontFamily={sketchHeadingFont}
                    fill={sketchPalette.ink}
                  >
                    {sketchLayout.titleLines.map((line, i, arr) => (
                      <tspan key={i} x="58" dy={i === 0 ? 0 : 33}>
                        {i < arr.length - 1 ? `${line} ` : line}
                      </tspan>
                    ))}
                  </text>
                  {sketchLayout.subtitleLines.length > 0 && (
                    <text
                      x="58"
                      y={sketchLayout.titleLines.length > 1 ? 123 : 111}
                      fontSize="14.5"
                      fontWeight="500"
                      fontFamily="DM Sans, sans-serif"
                      fill={sketchPalette.muted}
                    >
                      {sketchLayout.subtitleLines[0]}
                    </text>
                  )}

                  {/* Connector Labels */}
                  {sketchLayout.connectors.map((conn) => {
                    if (!conn.label) return null;
                    const pillW = Math.max(44, Math.round(conn.label.length * 6.0 + 16));
                    return (
                      <g key={conn.id} transform={`translate(${conn.labelX}, ${conn.labelY})`}>
                        <rect
                          x={-pillW / 2}
                          y="-10"
                          width={pillW}
                          height="16"
                          rx="3"
                          fill={sketchPalette.paper}
                          opacity="0.96"
                        />
                        <text
                          x="0"
                          y="1.5"
                          textAnchor="middle"
                          fontSize="12"
                          fontWeight="700"
                          fontFamily="Caveat, cursive"
                          fill={sketchPalette.ink}
                        >
                          {conn.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Whiteboard Card Contents */}
                  {sketchLayout.cards.map((card, idx) => {
                    const headerLabel = card.markerText.slice(0, 32);
                    const markerW = Math.min(card.width - 28, Math.max(150, headerLabel.length * 9.5 + 34));
                    const strokeCol = isDarkSketch
                      ? card.strokeColor
                      : normalizeSketchStroke(
                          card.strokeColor,
                          sketchPalette.accents[idx % sketchPalette.accents.length]
                        );
                    let cursorY = 44;

                    return (
                      <g key={card.id} transform={`translate(${card.x}, ${card.y})`}>
                        {/* Marker highlight strip across top edge */}
                        <g transform={`translate(16, -12) rotate(${card.tiltDeg})`}>
                          <path
                            d={`M 2 6 Q ${markerW * 0.5} 1 ${markerW} 5 L ${markerW - 4} 29 Q ${markerW * 0.5} 32 0 28 Z`}
                            fill={card.markerColor}
                            opacity="0.96"
                          />
                          <text
                            x="11"
                            y="22"
                            fontSize="18"
                            fontWeight="700"
                            fontFamily={sketchHeadingFont}
                            fill={sketchPalette.ink}
                          >
                            {headerLabel}
                          </text>
                        </g>

                        {/* Highlight banner inside card */}
                        {card.highlight && (() => {
                          const hlLines = wrapSvgTextLines(
                            card.highlight,
                            Math.max(26, Math.floor((card.width - 36) / 7)),
                            1
                          );
                          const blockY = cursorY;
                          cursorY += 23;
                          return (
                            <g transform={`translate(16, ${blockY})`}>
                              <line
                                x1="0"
                                y1="5"
                                x2={Math.min(card.width - 36, (hlLines[0]?.length ?? 10) * 6.8 + 14)}
                                y2="5"
                                stroke={card.markerColor}
                                strokeWidth="3.5"
                                strokeLinecap="round"
                              />
                              <text
                                x="0"
                                y="0"
                                fontSize="12.5"
                                fontWeight="700"
                                fontFamily="Plus Jakarta Sans, sans-serif"
                                fill={strokeCol}
                              >
                                {hlLines[0]}
                              </text>
                            </g>
                          );
                        })()}

                        {/* Structured bullets */}
                        {card.bullets.slice(0, 3).map((b, bIdx) => {
                          const nearDoodle = cursorY + 26 > card.height - 86;
                          const availW = nearDoodle ? card.width - 108 : card.width - 42;
                          const maxChars = Math.max(22, Math.floor(availW / 6.7));
                          const maxLinesPerBullet = card.bullets.length <= 2 ? 3 : 2;
                          const lines = wrapSvgTextLines(b.text, maxChars, maxLinesPerBullet);
                          if (cursorY + lines.length * 16 > card.height - 24) return null;
                          const startY = cursorY;
                          cursorY += lines.length * 16 + 6;

                          return (
                            <g key={bIdx} transform={`translate(16, ${startY})`}>
                              {b.marker === 'check' ? (
                                <path
                                  d="M 1 1 L 5 5 L 12 -3"
                                  fill="none"
                                  stroke={strokeCol}
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              ) : b.marker === 'num' ? (
                                <>
                                  <circle
                                    cx="6"
                                    cy="-1"
                                    r="7.5"
                                    fill="none"
                                    stroke={strokeCol}
                                    strokeWidth="1.5"
                                  />
                                  <text
                                    x="6"
                                    y="2.5"
                                    textAnchor="middle"
                                    fontSize="9.5"
                                    fontWeight="700"
                                    fontFamily="JetBrains Mono, monospace"
                                    fill={strokeCol}
                                  >
                                    {b.label}
                                  </text>
                                </>
                              ) : (
                                <circle cx="5" cy="-1" r="2.8" fill={sketchPalette.ink} />
                              )}

                              <text
                                x="19"
                                y="3"
                                fontSize="12.5"
                                fontWeight="500"
                                fontFamily="DM Sans, sans-serif"
                                fill={sketchPalette.ink}
                              >
                                {lines.map((line, lIdx, arr) => (
                                  <tspan key={lIdx} x="19" dy={lIdx === 0 ? 0 : 16}>
                                    {lIdx < arr.length - 1 ? `${line} ` : line}
                                  </tspan>
                                ))}
                              </text>
                            </g>
                          );
                        })}

                        {/* Keywords line */}
                        {card.keywords.length > 0 && (
                          <text
                            x="16"
                            y={card.height - 13}
                            fontSize="10.5"
                            fontWeight="600"
                            fontFamily="JetBrains Mono, monospace"
                            fill={sketchPalette.muted}
                          >
                            {card.keywords.join(' · ').slice(0, Math.floor((card.width - 108) / 6.3))}
                          </text>
                        )}

                        <SketchnoteDoodle
                          icon={card.icon}
                          inkColor={sketchPalette.ink}
                          accentColor={strokeCol}
                          x={card.width - 86}
                          y={card.height - 76}
                          scale={1.04}
                        />
                      </g>
                    );
                  })}

                  {/* Bottom Left Conclusion Card */}
                  <g transform="translate(52, 654)">
                    <g transform="translate(14, -10) rotate(-0.4)">
                      <path
                        d="M 2 5 Q 88 1 174 5 L 170 28 Q 88 31 0 27 Z"
                        fill={isDarkSketch ? '#854D0E' : WHITEBOARD_COLORS.orangeTint}
                      />
                      <text
                        x="10"
                        y="21"
                        fontSize="17"
                        fontWeight="700"
                        fontFamily={sketchHeadingFont}
                        fill={isDarkSketch ? sketchPalette.ink : WHITEBOARD_COLORS.orange}
                      >
                        {sketchLayout.conclusionTitle.slice(0, 22)}
                      </text>
                    </g>
                    <text
                      x="18"
                      y="44"
                      fontSize="13"
                      fontWeight="600"
                      fontFamily="DM Sans, sans-serif"
                      fill={sketchPalette.ink}
                    >
                      {sketchLayout.conclusionLines.map((line, i, arr) => (
                        <tspan key={i} x="18" dy={i === 0 ? 0 : 21}>
                          {i < arr.length - 1 ? `${line} ` : line}
                        </tspan>
                      ))}
                    </text>
                  </g>

                  {/* Bottom Center Takeaways Box ("Para recordar:") in Whiteboard Green */}
                  <g transform="translate(456, 654)">
                    <g transform="translate(18, -10) rotate(-0.3)">
                      <path
                        d="M 2 5 Q 84 1 168 5 L 164 28 Q 84 31 0 27 Z"
                        fill={isDarkSketch ? '#14433B' : WHITEBOARD_COLORS.greenTint}
                      />
                      <text
                        x="12"
                        y="21"
                        fontSize="17"
                        fontWeight="700"
                        fontFamily={sketchHeadingFont}
                        fill={isDarkSketch ? sketchPalette.ink : WHITEBOARD_COLORS.green}
                      >
                        Para recordar:
                      </text>
                    </g>
                    {sketchLayout.takeaways.slice(0, 3).map((item, idx) => {
                      const wrapped = wrapSvgTextLines(item, 86, 1)[0] ?? item;
                      const ty = 42 + idx * 30;
                      return (
                        <g key={idx} transform={`translate(22, ${ty})`}>
                          <path
                            d="M 0 0 L 5 5 L 13 -4"
                            fill="none"
                            stroke={isDarkSketch ? '#4ADE80' : WHITEBOARD_COLORS.green}
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <text
                            x="22"
                            y="3"
                            fontSize="13"
                            fontWeight="500"
                            fontFamily="DM Sans, sans-serif"
                            fill={sketchPalette.ink}
                          >
                            {wrapped}
                          </text>
                        </g>
                      );
                    })}
                  </g>

                  <SketchnoteDoodle
                    icon="glow-bulb"
                    inkColor={sketchPalette.ink}
                    accentColor={WHITEBOARD_COLORS.yellowStrong}
                    x={1126}
                    y={668}
                    scale={1.5}
                  />

                  <text
                    x="54"
                    y="810"
                    fontSize="10.5"
                    fontFamily="DM Sans, sans-serif"
                    fill={sketchPalette.muted}
                    opacity="0.88"
                  >
                    {SCOPE_FOOTER_DISCLAIMER}
                  </text>
                </svg>
              </div>
              <QualityAndGuidePanel
                target={{ kind: 'sketchnote', data: activeSketch }}
                knowledge={project.knowledge}
                kindLabel="Sketchnote Whiteboard"
                title={activeSketch.title}
                styleOrStructure={activeSketch.style}
                keyIdeas={[
                  activeSketch.centralIdea ?? '',
                  ...(activeSketch.takeaways ?? []),
                  ...activeSketch.blocks.map((b) => b.title),
                ]}
                targetAudience={project.targetAudience}
              />
            </div>

            {/* Sketchnote Editor Panel */}
            <div className="xl:col-span-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 max-h-[680px] overflow-y-auto">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Editar apuntes visuales
              </h3>
              <div>
                <label htmlFor="sk-title" className="block text-[11px] font-medium text-slate-500">
                  Título principal
                </label>
                <input
                  id="sk-title"
                  type="text"
                  value={activeSketch.title}
                  onChange={(e) => updateSketch((s) => ({ ...s, title: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="sk-central" className="block text-[11px] font-medium text-slate-500">
                  Idea central (llave superior)
                </label>
                <textarea
                  id="sk-central"
                  rows={2}
                  value={activeSketch.centralIdea ?? ''}
                  placeholder="Tesis principal en 1 o 2 frases claras..."
                  onChange={(e) => updateSketch((s) => ({ ...s, centralIdea: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="sk-takeaways" className="block text-[11px] font-medium text-slate-500">
                  Para recordar (una línea por punto)
                </label>
                <textarea
                  id="sk-takeaways"
                  rows={3}
                  value={(activeSketch.takeaways ?? []).join('\n')}
                  placeholder="Conclusión clave 1&#10;Conclusión clave 2&#10;Conclusión clave 3"
                  onChange={(e) =>
                    updateSketch((s) => ({
                      ...s,
                      takeaways: e.target.value
                        .split('\n')
                        .map((line) => line.trim())
                        .filter(Boolean),
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="space-y-2.5 pt-2">
                {activeSketch.blocks.map((blk, idx) => (
                  <div key={blk.id} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">Bloque {idx + 1}</span>
                      <select
                        aria-label={`Ilustración bloque ${idx + 1}`}
                        value={blk.icon}
                        onChange={(e) =>
                          updateSketch((s) => ({
                            ...s,
                            blocks: s.blocks.map((b) =>
                              b.id === blk.id
                                ? { ...b, icon: e.target.value as SketchnoteBlock['icon'], isManuallyEdited: true }
                                : b
                            ),
                          }))
                        }
                        className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        <option value="layers">Gráfica barras</option>
                        <option value="target">Cono alerta</option>
                        <option value="zap">Equipo / Personas</option>
                        <option value="compass">Brújula</option>
                        <option value="git-branch">Conexiones</option>
                        <option value="check">Laptop / Éxito</option>
                        <option value="book">Cuaderno</option>
                        <option value="lightbulb">Bombilla idea</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      value={blk.title}
                      aria-label={`Título bloque ${idx + 1}`}
                      onChange={(e) =>
                        updateSketch((s) => ({
                          ...s,
                          blocks: s.blocks.map((b) =>
                            b.id === blk.id ? { ...b, title: e.target.value, isManuallyEdited: true } : b
                          ),
                        }))
                      }
                      className="w-full rounded border border-slate-200 px-2 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={blk.highlight ?? ''}
                      placeholder="Frase destacada (opcional)"
                      aria-label={`Destacado bloque ${idx + 1}`}
                      onChange={(e) =>
                        updateSketch((s) => ({
                          ...s,
                          blocks: s.blocks.map((b) =>
                            b.id === blk.id ? { ...b, highlight: e.target.value, isManuallyEdited: true } : b
                          ),
                        }))
                      }
                      className="w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <textarea
                      rows={2}
                      value={blk.summary}
                      placeholder="Separa viñetas con punto y coma (;)"
                      aria-label={`Resumen bloque ${idx + 1}`}
                      onChange={(e) =>
                        updateSketch((s) => ({
                          ...s,
                          blocks: s.blocks.map((b) =>
                            b.id === blk.id ? { ...b, summary: e.target.value, isManuallyEdited: true } : b
                          ),
                        }))
                      }
                      className="w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      ) : !activeInfo || !infoGeometry ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          No hay infografías creadas en este proyecto.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Estructura de la infografía"
                  value={activeInfo.structure}
                  onChange={(e) =>
                    updateInfo((i) => ({ ...i, structure: e.target.value as InfographicStructure }))
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="procesos">Procesos</option>
                  <option value="cronologica">Cronológica</option>
                  <option value="comparativa">Comparativa</option>
                  <option value="jerarquica">Jerárquica</option>
                  <option value="estadistica">Estadística</option>
                  <option value="causa_efecto">Causa y efecto</option>
                </select>
                <select
                  aria-label="Paleta de infografía"
                  value={activeInfo.paletteId}
                  onChange={(e) => updateInfo((i) => ({ ...i, paletteId: e.target.value }))}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {SKETCH_PALETTES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    infoSvgRef.current &&
                    exportSvgElementToSvg(
                      infoSvgRef.current,
                      `${activeInfo.title.toLowerCase().replace(/\s+/g, '-')}-infografia.svg`
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  SVG
                </button>
                <button
                  type="button"
                  onClick={() =>
                    infoSvgRef.current &&
                    void exportSvgElementToPng(
                      infoSvgRef.current,
                      `${activeInfo.title.toLowerCase().replace(/\s+/g, '-')}-infografia.png`,
                      900,
                      1120
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#152a45] cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  PNG
                </button>
              </div>
            </div>

            <div className="flex justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4 dark:border-slate-800 dark:bg-slate-950/70">
              <svg
                ref={infoSvgRef}
                data-testid="infographic-svg-canvas"
                viewBox="0 0 900 1120"
                className="h-auto w-full max-w-[560px] rounded-xl border border-slate-200 bg-white dark:border-slate-800"
              >
                <rect width="900" height="1120" fill={infoPalette.paper} />

                {/* Subtle whiteboard registration corners */}
                <g stroke="#CBD5E1" strokeWidth="1.2" opacity="0.55">
                  <line x1="26" y1="24" x2="42" y2="24" />
                  <line x1="26" y1="24" x2="26" y2="40" />
                  <line x1="874" y1="24" x2="858" y2="24" />
                  <line x1="874" y1="24" x2="874" y2="40" />
                </g>

                {/* Whiteboard Header: real white paper + yellow highlighter swash + dark blue ink */}
                <text
                  x="54"
                  y="44"
                  fontSize="11.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill={infoPalette.muted}
                  letterSpacing="0.8"
                >
                  WHITEBOARD LEARNING · INFOGRAFÍA {STRUCTURE_LABELS[activeInfo.structure].toUpperCase()}
                </text>

                <path
                  d="M 52 60 Q 340 52 680 61 L 672 104 Q 340 110 50 103 Z"
                  fill={isDarkInfo ? '#854D0E' : WHITEBOARD_COLORS.yellowHighlight}
                  opacity={isDarkInfo ? '0.65' : '0.9'}
                />

                <text
                  x="56"
                  y="93"
                  fontSize="31"
                  fontWeight="700"
                  fontFamily="Caveat, Plus Jakarta Sans, cursive"
                  fill={infoPalette.ink}
                >
                  {wrapSvgTextLines(activeInfo.title, 42, 2).map((line, i) => (
                    <tspan key={i} x="56" dy={i === 0 ? 0 : 32}>
                      {line}
                    </tspan>
                  ))}
                </text>

                <text
                  x="56"
                  y="148"
                  fontSize="14.5"
                  fontWeight="500"
                  fontFamily="DM Sans, sans-serif"
                  fill={infoPalette.muted}
                >
                  {wrapSvgTextLines(activeInfo.subtitle, 76, 1)[0] ?? ''}
                </text>

                {/* RoughJS Hand-drawn Whiteboard Layer */}
                <g ref={infoRoughGroupRef} />

                {/* Column Titles for Comparativa / Causa-Efecto */}
                {(activeInfo.structure === 'comparativa' || activeInfo.structure === 'causa_efecto') && (
                  <g>
                    <text
                      x="54"
                      y="217"
                      fontSize="16"
                      fontWeight="700"
                      fontFamily="Caveat, Plus Jakarta Sans, cursive"
                      fill={infoPalette.accents[0]}
                    >
                      {activeInfo.structure === 'comparativa' ? 'Dimensión A · Enfoque' : 'Causas / Factores'}
                    </text>
                    <text
                      x="472"
                      y="217"
                      fontSize="16"
                      fontWeight="700"
                      fontFamily="Caveat, Plus Jakarta Sans, cursive"
                      fill={infoPalette.accents[1]}
                    >
                      {activeInfo.structure === 'comparativa' ? 'Dimensión B · Contraste' : 'Efectos / Impacto'}
                    </text>
                  </g>
                )}

                {/* Whiteboard Block Contents */}
                {infoGeometry.slots.map((slot) => {
                  const accent = infoPalette.accents[slot.accentIndex % infoPalette.accents.length];
                  const isHeroStat = activeInfo.structure === 'estadistica' && slot.index === 0;
                  const titleFill = infoPalette.ink;
                  const bodyFill = isDarkInfo ? '#CBD5E1' : WHITEBOARD_COLORS.inkStrong;
                  const bodyMaxChars = Math.max(24, Math.floor((slot.width - (isHeroStat ? 240 : 48)) / 7));
                  const titleMaxChars = Math.max(18, Math.floor((slot.width - (isHeroStat ? 240 : 140)) / 9.8));
                  const titleLines = wrapSvgTextLines(slot.block.title, titleMaxChars, 2);
                  const maxBodyLines = slot.height >= 220 ? 5 : slot.height >= 170 ? 3 : 2;
                  const bodyLines = wrapSvgTextLines(slot.block.body, bodyMaxChars, maxBodyLines);

                  return (
                    <g key={slot.block.id}>
                      {activeInfo.structure === 'procesos' && (
                        <text
                          x="82"
                          y={slot.y + slot.height / 2 + 6}
                          textAnchor="middle"
                          fontSize="16"
                          fontWeight="700"
                          fontFamily="Caveat, JetBrains Mono, cursive"
                          fill={infoPalette.ink}
                        >
                          {String(slot.index + 1).padStart(2, '0')}
                        </text>
                      )}

                      <g transform={`translate(${slot.x}, ${slot.y})`}>
                        <text
                          x="22"
                          y="28"
                          fontSize="11"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          fill={accent}
                        >
                          {slot.block.kicker.slice(0, 34)}
                        </text>

                        {slot.block.metricOrTag && !isHeroStat && (
                          <g transform={`translate(${slot.width - 20}, 14)`}>
                            <path
                              d={`M ${-Math.min(180, Math.max(82, slot.block.metricOrTag.length * 7.6 + 18))} 2 L -2 1 L -5 21 L ${-Math.min(180, Math.max(82, slot.block.metricOrTag.length * 7.6 + 18)) + 2} 22 Z`}
                              fill={isDarkInfo ? '#1E3A5F' : WHITEBOARD_COLORS.yellowHighlight}
                              opacity="0.92"
                            />
                            <text
                              x={-Math.min(180, Math.max(82, slot.block.metricOrTag.length * 7.6 + 18)) / 2}
                              y="15"
                              textAnchor="middle"
                              fontSize="11"
                              fontWeight="700"
                              fontFamily="JetBrains Mono, monospace"
                              fill={infoPalette.ink}
                            >
                              {slot.block.metricOrTag.slice(0, 20)}
                            </text>
                          </g>
                        )}

                        {isHeroStat && slot.block.metricOrTag && (
                          <g transform={`translate(${slot.width - 210}, 22)`}>
                            <text
                              x="93"
                              y={(slot.height - 44) / 2 + 8}
                              textAnchor="middle"
                              fontSize="24"
                              fontWeight="800"
                              fontFamily="JetBrains Mono, monospace"
                              fill={WHITEBOARD_COLORS.orange}
                            >
                              {wrapSvgTextLines(slot.block.metricOrTag, 13, 2).map((line, i) => (
                                <tspan key={i} x="93" dy={i === 0 ? -4 : 26}>
                                  {line}
                                </tspan>
                              ))}
                            </text>
                          </g>
                        )}

                        <text
                          x="22"
                          y="64"
                          fontSize={isHeroStat ? '22' : '18.5'}
                          fontWeight="700"
                          fontFamily="Plus Jakarta Sans, sans-serif"
                          fill={titleFill}
                        >
                          {titleLines.map((line, i, arr) => (
                            <tspan key={i} x="22" dy={i === 0 ? 0 : 22}>
                              {i < arr.length - 1 ? `${line} ` : line}
                            </tspan>
                          ))}
                        </text>

                        <text
                          x="22"
                          y={64 + titleLines.length * 22 + 8}
                          fontSize="13.5"
                          fontFamily="DM Sans, sans-serif"
                          fill={bodyFill}
                        >
                          {bodyLines.map((line, i, arr) => (
                            <tspan key={i} x="22" dy={i === 0 ? 0 : 19}>
                              {i < arr.length - 1 ? `${line} ` : line}
                            </tspan>
                          ))}
                        </text>

                        {activeInfo.structure === 'estadistica' && !isHeroStat && (
                          <g transform={`translate(22, ${slot.height - 20})`}>
                            <line
                              x1="0"
                              y1="3"
                              x2={slot.width - 44}
                              y2="3"
                              stroke="#E2E8F0"
                              strokeWidth="6"
                              strokeLinecap="round"
                            />
                            <line
                              x1="0"
                              y1="3"
                              x2={Math.round((slot.width - 44) * (0.48 + ((slot.index * 17) % 45) / 100))}
                              y2="3"
                              stroke={accent}
                              strokeWidth="6"
                              strokeLinecap="round"
                            />
                          </g>
                        )}
                      </g>
                    </g>
                  );
                })}

                <text
                  x="54"
                  y="1072"
                  fontSize="12"
                  fontFamily="DM Sans, sans-serif"
                  fill={infoPalette.muted}
                >
                  {wrapSvgTextLines(activeInfo.footerSourceNote, 96, 2).map((line, i) => (
                    <tspan key={i} x="54" dy={i === 0 ? 0 : 16}>
                      {line}
                    </tspan>
                  ))}
                </text>
                <text
                  x="54"
                  y="1107"
                  fontSize="10.5"
                  fontFamily="DM Sans, sans-serif"
                  fill={infoPalette.muted}
                  opacity="0.88"
                >
                  {SCOPE_FOOTER_DISCLAIMER}
                </text>
              </svg>
            </div>
            <QualityAndGuidePanel
              target={{ kind: 'infographic', data: activeInfo }}
              knowledge={project.knowledge}
              kindLabel="Infografía Whiteboard"
              title={activeInfo.title}
              styleOrStructure={STRUCTURE_LABELS[activeInfo.structure]}
              keyIdeas={activeInfo.blocks.map((b) => `${b.title}: ${b.body}`)}
              targetAudience={project.targetAudience}
            />
          </div>

          {/* Infographic Editor */}
          <div className="xl:col-span-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 max-h-[700px] overflow-y-auto">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Editar bloques de infografía
            </h3>
            <div>
              <label htmlFor="inf-title" className="block text-[11px] text-slate-500">
                Título
              </label>
              <input
                id="inf-title"
                type="text"
                value={activeInfo.title}
                onChange={(e) => updateInfo((i) => ({ ...i, title: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="inf-sub" className="block text-[11px] text-slate-500">
                Subtítulo
              </label>
              <input
                id="inf-sub"
                type="text"
                value={activeInfo.subtitle}
                onChange={(e) => updateInfo((i) => ({ ...i, subtitle: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            {activeInfo.blocks.map((blk, idx) => (
              <div key={blk.id} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500">Bloque {idx + 1}</div>
                <input
                  type="text"
                  value={blk.title}
                  aria-label={`Título bloque infografía ${idx + 1}`}
                  onChange={(e) =>
                    updateInfo((i) => ({
                      ...i,
                      blocks: i.blocks.map((b) =>
                        b.id === blk.id ? { ...b, title: e.target.value, isManuallyEdited: true } : b
                      ),
                    }))
                  }
                  className="w-full rounded border border-slate-200 px-2 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={blk.metricOrTag ?? ''}
                  placeholder="Dato o etiqueta"
                  aria-label={`Dato bloque infografía ${idx + 1}`}
                  onChange={(e) =>
                    updateInfo((i) => ({
                      ...i,
                      blocks: i.blocks.map((b) =>
                        b.id === blk.id ? { ...b, metricOrTag: e.target.value, isManuallyEdited: true } : b
                      ),
                    }))
                  }
                  className="w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <textarea
                  rows={2}
                  value={blk.body}
                  aria-label={`Contenido bloque infografía ${idx + 1}`}
                  onChange={(e) =>
                    updateInfo((i) => ({
                      ...i,
                      blocks: i.blocks.map((b) =>
                        b.id === blk.id ? { ...b, body: e.target.value, isManuallyEdited: true } : b
                      ),
                    }))
                  }
                  className="w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
