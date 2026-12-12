import { useEffect, useRef } from 'react';
import rough from 'roughjs';
import { Download } from 'lucide-react';
import {
  exportSvgElementToPng,
  exportSvgElementToSvg,
} from '../services/export/exportService';
import { WHITEBOARD_COLORS } from '../utils/palettes';
import { wrapSvgTextLines } from '../utils/visualLayout';
import { WhiteboardBoardLayout } from '../utils/whiteboardBoards';

interface WhiteboardBoardCanvasProps {
  layout: WhiteboardBoardLayout;
  exportBaseName: string;
  testId?: string;
}

function roundedPath(x: number, y: number, w: number, h: number, r = 12): string {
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

export function WhiteboardBoardCanvas({
  layout,
  exportBaseName,
  testId,
}: WhiteboardBoardCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const roughRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const svg = svgRef.current;
    const group = roughRef.current;
    if (!svg || !group) return;

    while (group.firstChild) {
      group.removeChild(group.firstChild);
    }

    const rc = rough.svg(svg);

    // Subtle whiteboard header underline
    group.appendChild(
      rc.line(48, 108, 1232, 107, {
        stroke: WHITEBOARD_COLORS.ink,
        strokeWidth: 1.9,
        roughness: 1.0,
        seed: 12,
      })
    );

    if (layout.highlightBanner) {
      const hb = layout.highlightBanner;
      group.appendChild(
        rc.path(roundedPath(hb.x, hb.y, hb.width, hb.height, 12), {
          stroke: WHITEBOARD_COLORS.ink,
          strokeWidth: 1.5,
          fill: '#FFFFFF',
          fillStyle: 'solid',
          roughness: 0.95,
          seed: 31,
        })
      );
    }

    layout.boxes.forEach((box, idx) => {
      group.appendChild(
        rc.path(roundedPath(box.x, box.y, box.width, box.height, 14), {
          stroke: box.strokeColor,
          strokeWidth: 1.85,
          fill: '#FFFFFF',
          fillStyle: 'solid',
          roughness: 1.05,
          bowing: 0.85,
          seed: idx + 100,
        })
      );
    });

    layout.arrows.forEach((arr, idx) => {
      const midX = (arr.x1 + arr.x2) / 2;
      const midY = (arr.y1 + arr.y2) / 2 - (Math.abs(arr.x2 - arr.x1) > Math.abs(arr.y2 - arr.y1) ? 8 : 0);
      group.appendChild(
        rc.curve(
          [
            [arr.x1, arr.y1],
            [midX, midY],
            [arr.x2, arr.y2],
          ],
          {
            stroke: arr.color,
            strokeWidth: 2,
            roughness: 0.9,
            seed: idx + 300,
          }
        )
      );

      const angle = Math.atan2(arr.y2 - midY, arr.x2 - midX);
      const len = 8.5;
      group.appendChild(
        rc.line(
          arr.x2,
          arr.y2,
          arr.x2 - len * Math.cos(angle - Math.PI / 6),
          arr.y2 - len * Math.sin(angle - Math.PI / 6),
          { stroke: arr.color, strokeWidth: 2, roughness: 0.35, seed: idx + 350 }
        )
      );
      group.appendChild(
        rc.line(
          arr.x2,
          arr.y2,
          arr.x2 - len * Math.cos(angle + Math.PI / 6),
          arr.y2 - len * Math.sin(angle + Math.PI / 6),
          { stroke: arr.color, strokeWidth: 2, roughness: 0.35, seed: idx + 380 }
        )
      );
    });
  }, [layout]);

  const safeSlug = exportBaseName
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/(^-|-$)/g, '');

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Pizarra Whiteboard · Trazos sobre fondo blanco real exportables en SVG o PNG
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              svgRef.current && exportSvgElementToSvg(svgRef.current, `${safeSlug}-whiteboard.svg`)
            }
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            SVG
          </button>
          <button
            type="button"
            onClick={() =>
              svgRef.current &&
              void exportSvgElementToPng(
                svgRef.current,
                `${safeSlug}-whiteboard.png`,
                layout.width,
                layout.height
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
          ref={svgRef}
          data-testid={testId}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="h-auto w-full bg-white"
        >
          <rect width={layout.width} height={layout.height} fill={WHITEBOARD_COLORS.paper} />

          {/* Subtle whiteboard margin ticks */}
          <g stroke="#CBD5E1" strokeWidth="1.2" opacity="0.55">
            <line x1="24" y1="24" x2="40" y2="24" />
            <line x1="24" y1="24" x2="24" y2="40" />
            <line x1={layout.width - 24} y1="24" x2={layout.width - 40} y2="24" />
            <line x1={layout.width - 24} y1="24" x2={layout.width - 24} y2="40" />
          </g>

          {/* Yellow highlighter streak behind header title */}
          <path
            d="M 48 44 Q 440 37 860 44 L 850 76 Q 440 81 46 75 Z"
            fill={WHITEBOARD_COLORS.yellowHighlight}
            opacity="0.88"
          />

          <text
            x="50"
            y="30"
            fontSize="11"
            fontWeight="700"
            fontFamily="'JetBrains Mono', monospace"
            fill={WHITEBOARD_COLORS.muted}
            letterSpacing="0.8"
          >
            {layout.headerKicker}
          </text>

          <text
            x="52"
            y="69"
            fontSize="30"
            fontWeight="700"
            fontFamily="'Caveat', 'Plus Jakarta Sans', cursive"
            fill={WHITEBOARD_COLORS.ink}
          >
            {layout.titleLines[0]}
          </text>

          <text
            x="52"
            y="97"
            fontSize="13.5"
            fontWeight="500"
            fontFamily="'DM Sans', sans-serif"
            fill={WHITEBOARD_COLORS.muted}
          >
            {layout.subtitleLine}
          </text>

          <g ref={roughRef} />

          {/* Highlight Banner (Objetivo / Diagnóstico) */}
          {layout.highlightBanner && (
            <g transform={`translate(${layout.highlightBanner.x}, ${layout.highlightBanner.y})`}>
              <path
                d="M 18 14 Q 68 9 124 14 L 120 38 Q 68 41 16 37 Z"
                fill={WHITEBOARD_COLORS.yellowHighlight}
              />
              <text
                x="24"
                y="32"
                fontSize="17"
                fontWeight="700"
                fontFamily="'Caveat', 'Plus Jakarta Sans', cursive"
                fill={WHITEBOARD_COLORS.ink}
              >
                {layout.highlightBanner.label}
              </text>
              <text
                x="136"
                y="30"
                fontSize="13"
                fontWeight="500"
                fontFamily="'DM Sans', sans-serif"
                fill={WHITEBOARD_COLORS.inkStrong}
              >
                {layout.highlightBanner.lines.map((line, i) => (
                  <tspan key={i} x={i === 0 ? 136 : 24} dy={i === 0 ? 0 : 22}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          )}

          {/* Whiteboard Boxes */}
          {layout.boxes.map((box) => {
            const tagText = (box.markerTag || '').slice(0, 46);
            const tagW = Math.min(box.width - 140, Math.max(120, tagText.length * 6.8 + 26));
            const titleMaxChars = Math.max(24, Math.floor((box.width - 42) / 8.0));
            const titleLines = wrapSvgTextLines(box.title, titleMaxChars, 2);
            const bodyStartY = 38 + titleLines.length * 21 + 6;
            const metricLines = box.accentFooter
              ? wrapSvgTextLines(box.accentFooter, Math.floor((box.width - 44) / 6.3), 2)
              : [];
            const footerAllowance = metricLines.length > 0 ? 22 + metricLines.length * 14 : 14;
            const maxBodyLines = Math.max(1, Math.floor((box.height - bodyStartY - footerAllowance) / 18));

            return (
              <g key={box.id} transform={`translate(${box.x}, ${box.y})`}>
                {tagText && (
                  <g transform="translate(16, -11)">
                    <path
                      d={`M 2 5 Q ${tagW * 0.5} 1 ${tagW} 5 L ${tagW - 4} 24 Q ${tagW * 0.5} 27 0 23 Z`}
                      fill={box.highlightColor || WHITEBOARD_COLORS.blueTint}
                    />
                    <text
                      x="10"
                      y="18"
                      fontSize="11.2"
                      fontWeight="700"
                      fontFamily="'JetBrains Mono', monospace"
                      fill={box.strokeColor}
                    >
                      {tagText}
                    </text>
                  </g>
                )}

                {box.badgeText && (
                  <g transform={`translate(${box.width - 110}, -10)`}>
                    <rect
                      x="0"
                      y="2"
                      width="92"
                      height="20"
                      rx="4"
                      fill="#FFFFFF"
                      stroke={box.strokeColor}
                      strokeWidth="1.2"
                    />
                    <text
                      x="46"
                      y="16"
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="700"
                      fontFamily="'DM Sans', sans-serif"
                      fill={box.strokeColor}
                    >
                      {box.badgeText}
                    </text>
                  </g>
                )}

                <text
                  x="20"
                  y="36"
                  fontSize="16"
                  fontWeight="700"
                  fontFamily="'Plus Jakarta Sans', 'DM Sans', sans-serif"
                  fill={WHITEBOARD_COLORS.ink}
                >
                  {titleLines.map((line, i) => (
                    <tspan key={i} x="20" dy={i === 0 ? 0 : 21}>
                      {line}
                    </tspan>
                  ))}
                </text>

                <text
                  x="20"
                  y={bodyStartY}
                  fontSize="12.6"
                  fontWeight="500"
                  fontFamily="'DM Sans', sans-serif"
                  fill={WHITEBOARD_COLORS.inkStrong}
                >
                  {box.lines.slice(0, maxBodyLines).map((line, i) => (
                    <tspan key={i} x="20" dy={i === 0 ? 0 : 18}>
                      {line}
                    </tspan>
                  ))}
                </text>

                {metricLines.length > 0 && (
                  <g
                    transform={`translate(20, ${
                      box.height - (metricLines.length > 1 ? 26 : 14)
                    })`}
                  >
                    <line
                      x1="0"
                      y1="-14"
                      x2={box.width - 40}
                      y2="-14"
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />
                    <text
                      x="0"
                      y="0"
                      fontSize="11.2"
                      fontWeight="700"
                      fontFamily="'DM Sans', sans-serif"
                      fill={WHITEBOARD_COLORS.orange}
                    >
                      {metricLines.map((ml, i) => (
                        <tspan key={i} x="0" dy={i === 0 ? 0 : 14}>
                          {ml}
                        </tspan>
                      ))}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          <text
            x="48"
            y={layout.height - 14}
            fontSize="10.5"
            fontFamily="'DM Sans', sans-serif"
            fill={WHITEBOARD_COLORS.muted}
          >
            {layout.footerNote}
          </text>
        </svg>
      </div>
    </div>
  );
}
