import { useEffect, useMemo, useRef } from 'react';
import rough from 'roughjs';
import { Download, ImageIcon, Sparkles } from 'lucide-react';
import { StoryboardScene, WhiteboardSceneLayout } from '../types';
import {
  exportSvgElementToPng,
  exportSvgElementToSvg,
} from '../services/export/exportService';
import { WHITEBOARD_COLORS } from '../utils/palettes';
import { wrapSvgTextLines } from '../utils/visualLayout';

interface WhiteboardStoryboardCanvasProps {
  scene: StoryboardScene;
  totalScenes: number;
  exportBaseName: string;
  onGenerateImage?: () => void;
  isGeneratingImage?: boolean;
}

const WIDTH = 1280;
const HEIGHT = 720;

function roundedPath(x: number, y: number, w: number, h: number, r = 14): string {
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

interface BoxGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
  stroke: string;
  tint: string;
  label: string;
  lines: string[];
}

export function WhiteboardStoryboardCanvas({
  scene,
  totalScenes,
  exportBaseName,
  onGenerateImage,
  isGeneratingImage = false,
}: WhiteboardStoryboardCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const roughRef = useRef<SVGGElement | null>(null);

  const layout: WhiteboardSceneLayout = scene.whiteboardLayout ?? 'split-diagram';
  const hasImage = Boolean(scene.generatedImageUrl);

  const elements = useMemo(() => {
    if (scene.whiteboardElements && scene.whiteboardElements.length > 0) {
      return scene.whiteboardElements.slice(0, 4);
    }
    const fallback: string[] = [];
    if (scene.didacticObjective) fallback.push(scene.didacticObjective);
    if (scene.visualDirection) fallback.push(scene.visualDirection);
    if (fallback.length === 0) fallback.push(scene.onScreenText || 'Idea clave de la escena');
    return fallback.slice(0, 4);
  }, [scene]);

  const titleLines = useMemo(
    () => wrapSvgTextLines(scene.onScreenText || `Escena ${scene.sceneNumber}`, 44, 2),
    [scene.onScreenText, scene.sceneNumber]
  );

  const narrationLines = useMemo(
    () => wrapSvgTextLines(scene.narration || '', 96, 2),
    [scene.narration]
  );

  const stageGeometry = useMemo(() => {
    const accents = [
      { stroke: WHITEBOARD_COLORS.ink, tint: WHITEBOARD_COLORS.blueTint },
      { stroke: WHITEBOARD_COLORS.green, tint: WHITEBOARD_COLORS.greenTint },
      { stroke: WHITEBOARD_COLORS.orange, tint: WHITEBOARD_COLORS.orangeTint },
      { stroke: WHITEBOARD_COLORS.inkStrong, tint: WHITEBOARD_COLORS.yellowHighlight },
    ];

    const boxes: BoxGeometry[] = [];
    const arrows: Array<{ x1: number; y1: number; x2: number; y2: number; color: string }> = [];
    let mediaFrame: { x: number; y: number; w: number; h: number } | null = null;

    const topY = 148;
    const stageH = 442;

    if (layout === 'step-flow' && !hasImage) {
      const count = Math.max(2, Math.min(elements.length, 4));
      const gap = 28;
      const boxW = Math.floor((1184 - gap * (count - 1)) / count);
      const boxH = 330;
      const y = topY + 40;
      for (let i = 0; i < count; i++) {
        const x = 48 + i * (boxW + gap);
        const palette = accents[i % accents.length];
        boxes.push({
          x,
          y,
          w: boxW,
          h: boxH,
          stroke: palette.stroke,
          tint: palette.tint,
          label: `PASO ${String(i + 1).padStart(2, '0')}`,
          lines: wrapSvgTextLines(elements[i] ?? '', Math.max(18, Math.floor((boxW - 36) / 7.5)), 8),
        });
        if (i < count - 1) {
          arrows.push({
            x1: x + boxW + 4,
            y1: y + boxH / 2,
            x2: x + boxW + gap - 4,
            y2: y + boxH / 2,
            color: WHITEBOARD_COLORS.orange,
          });
        }
      }
    } else if (layout === 'comparison' && !hasImage) {
      const boxW = 564;
      const boxH = 380;
      const y = topY + 20;
      const leftText = elements.filter((_, idx) => idx % 2 === 0).join(' · ') || elements[0] || '';
      const rightText = elements.filter((_, idx) => idx % 2 === 1).join(' · ') || elements[1] || scene.visualDirection;
      boxes.push({
        x: 48,
        y,
        w: boxW,
        h: boxH,
        stroke: WHITEBOARD_COLORS.orange,
        tint: WHITEBOARD_COLORS.orangeTint,
        label: 'ENFOQUE A / ANTES',
        lines: wrapSvgTextLines(leftText, 46, 9),
      });
      boxes.push({
        x: 668,
        y,
        w: boxW,
        h: boxH,
        stroke: WHITEBOARD_COLORS.green,
        tint: WHITEBOARD_COLORS.greenTint,
        label: 'ENFOQUE B / CLAVE',
        lines: wrapSvgTextLines(rightText, 46, 9),
      });
      arrows.push({
        x1: 616,
        y1: y + boxH / 2,
        x2: 664,
        y2: y + boxH / 2,
        color: WHITEBOARD_COLORS.ink,
      });
    } else if (layout === 'summary-board' && !hasImage) {
      const count = Math.max(2, Math.min(elements.length, 4));
      const cols = 2;
      const gapX = 28;
      const gapY = 24;
      const boxW = 578;
      const boxH = count <= 2 ? 360 : 195;
      for (let i = 0; i < count; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const palette = accents[i % accents.length];
        boxes.push({
          x: 48 + col * (boxW + gapX),
          y: topY + 12 + row * (boxH + gapY),
          w: boxW,
          h: boxH,
          stroke: palette.stroke,
          tint: palette.tint,
          label: `IDEA ${i + 1}`,
          lines: wrapSvgTextLines(elements[i] ?? '', 48, count <= 2 ? 8 : 4),
        });
      }
    } else {
      // Default Whiteboard Learning Split-Diagram / Concept-Focus:
      // Left side: structured hand-drawn notes; Right side: Ideogram illustration or visual sketch frame.
      const leftW = 556;
      const count = Math.max(1, Math.min(elements.length, 3));
      const gapY = 18;
      const boxH = Math.floor((stageH - 16 - gapY * (count - 1)) / count);
      for (let i = 0; i < count; i++) {
        const palette = accents[i % accents.length];
        boxes.push({
          x: 48,
          y: topY + 8 + i * (boxH + gapY),
          w: leftW,
          h: boxH,
          stroke: palette.stroke,
          tint: palette.tint,
          label: `PUNTO ${i + 1}`,
          lines: wrapSvgTextLines(elements[i] ?? '', 46, Math.max(2, Math.floor((boxH - 54) / 20))),
        });
        if (i < count - 1) {
          arrows.push({
            x1: 48 + leftW / 2,
            y1: topY + 8 + i * (boxH + gapY) + boxH + 2,
            x2: 48 + leftW / 2,
            y2: topY + 8 + (i + 1) * (boxH + gapY) - 2,
            color: WHITEBOARD_COLORS.ink,
          });
        }
      }

      mediaFrame = {
        x: 636,
        y: topY + 8,
        w: 596,
        h: stageH - 16,
      };
      arrows.push({
        x1: 606,
        y1: topY + stageH / 2,
        x2: 634,
        y2: topY + stageH / 2,
        color: WHITEBOARD_COLORS.orange,
      });
    }

    return { boxes, arrows, mediaFrame };
  }, [layout, elements, hasImage, scene.visualDirection]);

  useEffect(() => {
    const svg = svgRef.current;
    const group = roughRef.current;
    if (!svg || !group) return;

    while (group.firstChild) {
      group.removeChild(group.firstChild);
    }

    const rc = rough.svg(svg);

    // Top whiteboard marker underline
    group.appendChild(
      rc.line(48, 126, WIDTH - 48, 125, {
        stroke: WHITEBOARD_COLORS.ink,
        strokeWidth: 2.1,
        roughness: 1.0,
        seed: scene.sceneNumber * 7 + 3,
      })
    );

    // Highlight stroke under the scene title
    group.appendChild(
      rc.rectangle(46, 48, Math.min(720, (scene.onScreenText?.length || 18) * 14 + 32), 34, {
        stroke: 'none',
        fill: WHITEBOARD_COLORS.yellowHighlight,
        fillStyle: 'solid',
        roughness: 0.7,
        seed: scene.sceneNumber * 11,
      })
    );

    stageGeometry.boxes.forEach((box, idx) => {
      group.appendChild(
        rc.path(roundedPath(box.x, box.y, box.w, box.h, 14), {
          stroke: box.stroke,
          strokeWidth: 2,
          fill: '#FFFFFF',
          fillStyle: 'solid',
          roughness: 1.05,
          bowing: 0.9,
          seed: scene.sceneNumber * 31 + idx,
        })
      );
      // Small marker pill inside top-left of box
      group.appendChild(
        rc.rectangle(box.x + 16, box.y + 14, 112, 22, {
          stroke: box.stroke,
          strokeWidth: 1.2,
          fill: box.tint,
          fillStyle: 'solid',
          roughness: 0.8,
          seed: scene.sceneNumber * 41 + idx,
        })
      );
    });

    if (stageGeometry.mediaFrame) {
      const mf = stageGeometry.mediaFrame;
      group.appendChild(
        rc.path(roundedPath(mf.x, mf.y, mf.w, mf.h, 16), {
          stroke: WHITEBOARD_COLORS.ink,
          strokeWidth: 2.1,
          fill: '#FFFFFF',
          fillStyle: 'solid',
          roughness: 1.1,
          bowing: 0.8,
          seed: scene.sceneNumber * 53,
        })
      );
    }

    stageGeometry.arrows.forEach((arr, idx) => {
      const midX = (arr.x1 + arr.x2) / 2;
      const midY = (arr.y1 + arr.y2) / 2 - (Math.abs(arr.x2 - arr.x1) > 20 ? 6 : 0);
      group.appendChild(
        rc.curve(
          [
            [arr.x1, arr.y1],
            [midX, midY],
            [arr.x2, arr.y2],
          ],
          {
            stroke: arr.color,
            strokeWidth: 2.2,
            roughness: 0.9,
            seed: scene.sceneNumber * 71 + idx,
          }
        )
      );
      const angle = Math.atan2(arr.y2 - midY, arr.x2 - midX);
      const len = 9;
      group.appendChild(
        rc.line(
          arr.x2,
          arr.y2,
          arr.x2 - len * Math.cos(angle - Math.PI / 6),
          arr.y2 - len * Math.sin(angle - Math.PI / 6),
          { stroke: arr.color, strokeWidth: 2.2, roughness: 0.4, seed: scene.sceneNumber * 79 + idx }
        )
      );
      group.appendChild(
        rc.line(
          arr.x2,
          arr.y2,
          arr.x2 - len * Math.cos(angle + Math.PI / 6),
          arr.y2 - len * Math.sin(angle + Math.PI / 6),
          { stroke: arr.color, strokeWidth: 2.2, roughness: 0.4, seed: scene.sceneNumber * 83 + idx }
        )
      );
    });

    // Bottom narration bar
    group.appendChild(
      rc.path(roundedPath(48, 608, WIDTH - 96, 84, 12), {
        stroke: WHITEBOARD_COLORS.muted,
        strokeWidth: 1.5,
        fill: '#F8FAFC',
        fillStyle: 'solid',
        roughness: 0.85,
        seed: scene.sceneNumber * 97,
      })
    );
  }, [scene.sceneNumber, scene.onScreenText, stageGeometry]);

  const visualPromptLines = useMemo(
    () =>
      wrapSvgTextLines(
        scene.imagePrompt || scene.visualDirection || 'Ilustración whiteboard del concepto clave',
        48,
        5
      ),
    [scene.imagePrompt, scene.visualDirection]
  );

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
            Whiteboard Learning
          </span>
          <span className="font-mono-tabular">
            Escena {scene.sceneNumber}/{totalScenes} · {scene.durationSeconds}s
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onGenerateImage && (
            <button
              type="button"
              disabled={isGeneratingImage}
              onClick={onGenerateImage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {isGeneratingImage
                ? 'Generando ilustración...'
                : hasImage
                  ? 'Regenerar ilustración'
                  : 'Ilustrar escena'}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              svgRef.current &&
              void exportSvgElementToPng(
                svgRef.current,
                `${exportBaseName}-escena-${scene.sceneNumber}.png`
              )
            }
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
          <button
            type="button"
            onClick={() =>
              svgRef.current &&
              exportSvgElementToSvg(
                svgRef.current,
                `${exportBaseName}-escena-${scene.sceneNumber}.svg`
              )
            }
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            SVG
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-auto w-full select-none bg-white"
          role="img"
          aria-label={`Escena ${scene.sceneNumber}: ${scene.onScreenText}`}
        >
          <defs>
            <pattern id={`wb-dots-${scene.id}`} width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1" fill="#E2E8F0" />
            </pattern>
          </defs>

          <rect x="0" y="0" width={WIDTH} height={HEIGHT} fill={WHITEBOARD_COLORS.paper} />
          <rect x="0" y="0" width={WIDTH} height={HEIGHT} fill={`url(#wb-dots-${scene.id})`} opacity="0.6" />

          <g ref={roughRef} />

          {/* Header */}
          <text
            x="48"
            y="36"
            fontSize="12"
            fontWeight="700"
            fontFamily="'JetBrains Mono', monospace"
            fill={WHITEBOARD_COLORS.orange}
          >
            {`WHITEBOARD STORYBOARD · ESCENA ${String(scene.sceneNumber).padStart(2, '0')}/${String(totalScenes).padStart(2, '0')} · ${scene.durationSeconds}s`}
          </text>

          <text
            x="52"
            y="74"
            fontSize="26"
            fontWeight="800"
            fontFamily="'Plus Jakarta Sans', 'DM Sans', sans-serif"
            fill={WHITEBOARD_COLORS.inkStrong}
          >
            {titleLines.map((line, i) => (
              <tspan key={i} x="52" dy={i === 0 ? 0 : 28}>
                {line}
              </tspan>
            ))}
          </text>

          <text
            x="48"
            y="116"
            fontSize="13.5"
            fontWeight="600"
            fontFamily="'DM Sans', sans-serif"
            fill={WHITEBOARD_COLORS.green}
          >
            {`Objetivo: ${scene.didacticObjective || 'Explicación visual paso a paso'}`}
          </text>

          {/* Transition tag top-right */}
          <text
            x={WIDTH - 48}
            y="36"
            textAnchor="end"
            fontSize="11.5"
            fontWeight="600"
            fontFamily="'JetBrains Mono', monospace"
            fill={WHITEBOARD_COLORS.muted}
          >
            {`Transición: ${scene.transition || 'Corte suave'}`}
          </text>

          {/* Whiteboard boxes */}
          {stageGeometry.boxes.map((box, idx) => (
            <g key={idx} transform={`translate(${box.x}, ${box.y})`}>
              <text
                x="24"
                y="29"
                fontSize="11.5"
                fontWeight="700"
                fontFamily="'JetBrains Mono', monospace"
                fill={box.stroke}
              >
                {box.label}
              </text>
              <text
                x="20"
                y="62"
                fontSize="16"
                fontWeight="600"
                fontFamily="'DM Sans', sans-serif"
                fill={WHITEBOARD_COLORS.inkStrong}
              >
                {box.lines.map((line, li) => (
                  <tspan key={li} x="20" dy={li === 0 ? 0 : 22}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          ))}

          {/* Right Media / Ideogram Whiteboard Frame */}
          {stageGeometry.mediaFrame && (
            <g
              transform={`translate(${stageGeometry.mediaFrame.x}, ${stageGeometry.mediaFrame.y})`}
            >
              <text
                x="18"
                y="28"
                fontSize="11.5"
                fontWeight="700"
                fontFamily="'JetBrains Mono', monospace"
                fill={WHITEBOARD_COLORS.ink}
              >
                {hasImage
                  ? scene.imageGeneratorProvider === 'ideogram-oss'
                    ? 'ILUSTRACIÓN WHITEBOARD (IDEOGRAM OSS)'
                    : scene.imageGeneratorProvider === 'gemini-image'
                      ? 'ILUSTRACIÓN WHITEBOARD (GEMINI IMAGE)'
                      : 'DIAGRAMA WHITEBOARD VECTORIAL (SVG)'
                  : 'BOCETO VISUAL / PROMPT DE ILUSTRACIÓN'}
              </text>
              {hasImage && scene.generatedImageUrl ? (
                <image
                  href={scene.generatedImageUrl}
                  x="16"
                  y="40"
                  width={stageGeometry.mediaFrame.w - 32}
                  height={stageGeometry.mediaFrame.h - 56}
                  preserveAspectRatio="xMidYMid meet"
                />
              ) : (
                <g transform="translate(24, 58)">
                  <text
                    x="0"
                    y="16"
                    fontSize="14"
                    fontWeight="700"
                    fontFamily="'DM Sans', sans-serif"
                    fill={WHITEBOARD_COLORS.orange}
                  >
                    Guía visual de pizarra:
                  </text>
                  <text
                    x="0"
                    y="44"
                    fontSize="14"
                    fontWeight="500"
                    fontFamily="'DM Sans', sans-serif"
                    fill={WHITEBOARD_COLORS.inkStrong}
                  >
                    {visualPromptLines.map((line, i) => (
                      <tspan key={i} x="0" dy={i === 0 ? 0 : 21}>
                        {line}
                      </tspan>
                    ))}
                  </text>
                  <text
                    x="0"
                    y={stageGeometry.mediaFrame.h - 92}
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="'JetBrains Mono', monospace"
                    fill={WHITEBOARD_COLORS.muted}
                  >
                    Pulsa "Ilustrar escena" para generar el dibujo Whiteboard.
                  </text>
                </g>
              )}
            </g>
          )}

          {/* Bottom narration caption */}
          <text
            x="66"
            y="632"
            fontSize="11"
            fontWeight="700"
            fontFamily="'JetBrains Mono', monospace"
            fill={WHITEBOARD_COLORS.ink}
          >
            LOCUCIÓN EN ESCENA
          </text>
          <text
            x="66"
            y="656"
            fontSize="14.5"
            fontWeight="500"
            fontFamily="'DM Sans', sans-serif"
            fill={WHITEBOARD_COLORS.inkStrong}
          >
            {narrationLines.map((line, i) => (
              <tspan key={i} x="66" dy={i === 0 ? 0 : 20}>
                {line}
              </tspan>
            ))}
          </text>
        </svg>
      </div>

      {scene.imageError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <ImageIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{scene.imageError}</span>
        </div>
      )}
    </div>
  );
}
