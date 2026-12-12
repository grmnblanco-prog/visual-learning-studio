import rough from 'roughjs';
import type {
  Storyboard,
  StoryboardScene,
  StoryboardVideoSettings,
  VideoOrientation,
  VisualStyleId,
} from '../../types';
import { visualStyleDef } from '../../utils/visualStyles';

// Design space; swapped to 720x1280 for vertical (Shorts) output by setDesign().
let DESIGN_W = 1280;
let DESIGN_H = 720;
export const HAND_FONT = '"Patrick Hand", "Caveat", "Segoe Print", "Comic Sans MS", cursive';
const SUBTITLE_FONT = '"DM Sans", "Segoe UI", sans-serif';

const INK = '#1E3A5F';
const INK_SOFT = '#334E68';
const ACCENT = '#EA580C';
const BOX_COLORS = ['#2563EB', '#0D9488', '#9333EA', '#EA580C', '#16A34A'];
const BOX_TINTS = ['#DBEAFE', '#CCFBF1', '#F3E8FF', '#FFEDD5', '#DCFCE7'];

const VOICE_LEAD_SEC = 0.45;
const VOICE_TAIL_SEC = 0.9;
const FINAL_TAIL_SEC = 1.6;
const FADE_OUT_SEC = 0.45;
let PEN_OFFSCREEN = { x: DESIGN_W + 140, y: DESIGN_H + 120 };

const BOARD_SCALE = 1.5;
const CELL = 8;
let GW = DESIGN_W / CELL;
let GH = DESIGN_H / CELL;
const MAX_BOARD_REGIONS = 12;

function setDesign(orientation: VideoOrientation | undefined): void {
  const portrait = orientation === 'portrait';
  DESIGN_W = portrait ? 720 : 1280;
  DESIGN_H = portrait ? 1280 : 720;
  PEN_OFFSCREEN = { x: DESIGN_W + 140, y: DESIGN_H + 120 };
  GW = DESIGN_W / CELL;
  GH = DESIGN_H / CELL;
}

export const designSize = (orientation: VideoOrientation | undefined) =>
  orientation === 'portrait' ? { width: 720, height: 1280 } : { width: 1280, height: 720 };

export const DEFAULT_VIDEO_SETTINGS: StoryboardVideoSettings = {
  visualStyle: 'pizarra',
  orientation: 'landscape',
  visualMode: 'full-board',
  voiceName: 'Charon',
  voiceStyle: 'profesional',
  resolution: '1080p',
  musicMode: 'generated',
  musicVolume: 0.35,
  markerSfx: false,
  transitionSfx: true,
  showSubtitles: false,
};

/** Fills fields added after a storyboard's settings were saved. */
export function normalizeVideoSettings(raw: Partial<StoryboardVideoSettings> & { sfxEnabled?: boolean } | undefined): StoryboardVideoSettings {
  const merged = { ...DEFAULT_VIDEO_SETTINGS, ...(raw ?? {}) };
  if (raw && raw.transitionSfx === undefined && raw.sfxEnabled === false) merged.transitionSfx = false;
  delete (merged as { sfxEnabled?: boolean }).sfxEnabled;
  return merged;
}

export const boardKey = (style: VisualStyleId, orientation: VideoOrientation) => `${style}|${orientation}`;

/** Board for the requested style/orientation; vertical falls back to the horizontal board (letterboxed). */
export function getSceneBoard(
  scene: StoryboardScene,
  style: VisualStyleId,
  orientation: VideoOrientation
): string | undefined {
  const exact = (o: VideoOrientation) =>
    scene.boardImages?.[boardKey(style, o)] ?? (style === 'pizarra' && o === 'landscape' ? scene.boardImageUrl : undefined);
  return exact(orientation) ?? (orientation === 'portrait' ? exact('landscape') : undefined);
}

export const hasExactBoard = (scene: StoryboardScene, style: VisualStyleId, orientation: VideoOrientation) =>
  Boolean(
    scene.boardImages?.[boardKey(style, orientation)] ??
      (style === 'pizarra' && orientation === 'landscape' ? scene.boardImageUrl : undefined)
  );

interface Pt {
  x: number;
  y: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface StrokeSegment {
  path: Path2D;
  length: number;
  samples: Float32Array;
}

interface TextLine {
  text: string;
  x: number;
  y: number;
  width: number;
}

interface TimedBase {
  start: number;
  end: number;
  natural: number;
}

interface StrokeItem extends TimedBase {
  kind: 'stroke';
  color: string;
  width: number;
  segments: StrokeSegment[];
  total: number;
  fill?: { path: Path2D; color: string; alpha: number };
}

interface TextItem extends TimedBase {
  kind: 'text';
  color: string;
  font: string;
  size: number;
  bold: boolean;
  lines: TextLine[];
  total: number;
}

interface ImageItem extends TimedBase {
  kind: 'image';
  img: HTMLCanvasElement;
  rect: Rect;
  /** Source crop inside `img` (pixels); the whole image when omitted. */
  src?: Rect;
  color?: string;
  brush: Float32Array;
  brushCum: Float32Array;
  brushLength: number;
  brushWidth: number;
}

type DrawItem = StrokeItem | TextItem | ImageItem;

interface SubtitleChunk {
  text: string;
  start: number;
  end: number;
}

interface CameraKey {
  t: number;
  cx: number;
  cy: number;
  z: number;
}

export interface TimelineScene {
  scene: StoryboardScene;
  start: number;
  duration: number;
  voiceStart: number | null;
  voiceDuration: number;
  items: DrawItem[];
  camera: CameraKey[] | null;
  plate: HTMLCanvasElement | null;
  /** Blocks fade/slide in without a pen (flat styles). */
  motion: boolean;
  subtitles: SubtitleChunk[];
  isLast: boolean;
}

export interface VideoTimeline {
  scenes: TimelineScene[];
  totalDuration: number;
  whooshTimes: number[];
  voiceClips: Array<{ startSec: number; audioDataUrl: string }>;
  showSubtitles: boolean;
  orientation: VideoOrientation;
  visualStyle: VisualStyleId;
  animation: 'draw' | 'motion';
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const fontFor = (size: number) => `${Math.round(size * 10) / 10}px ${HAND_FONT}`;

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

let measurePathEl: SVGPathElement | null = null;

function getMeasurePath(): SVGPathElement {
  if (measurePathEl && measurePathEl.isConnected) return measurePathEl;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none';
  const p = document.createElementNS(ns, 'path');
  svg.appendChild(p);
  document.body.appendChild(svg);
  measurePathEl = p;
  return p;
}

function buildSegments(d: string): StrokeSegment[] {
  const el = getMeasurePath();
  return d
    .split(/(?=M)/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((sub) => {
      el.setAttribute('d', sub);
      const length = el.getTotalLength();
      const n = Math.max(2, Math.ceil(length / 6) + 1);
      const samples = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const pt = el.getPointAtLength((length * i) / (n - 1));
        samples[2 * i] = pt.x;
        samples[2 * i + 1] = pt.y;
      }
      return { path: new Path2D(sub), length, samples };
    })
    .filter((seg) => seg.length > 0.5);
}

function pointOnSegment(seg: StrokeSegment, l: number): Pt {
  const n = seg.samples.length / 2;
  const f = clamp(l / seg.length) * (n - 1);
  const i = Math.min(n - 2, Math.floor(f));
  const r = f - i;
  return {
    x: seg.samples[2 * i] + (seg.samples[2 * i + 2] - seg.samples[2 * i]) * r,
    y: seg.samples[2 * i + 1] + (seg.samples[2 * i + 3] - seg.samples[2 * i + 1]) * r,
  };
}

const generator = rough.generator();

function roughSegments(drawable: ReturnType<typeof generator.line>): StrokeSegment[] {
  return generator
    .toPaths(drawable)
    .filter((p) => p.stroke && p.stroke !== 'none')
    .flatMap((p) => buildSegments(p.d));
}

function roundedRectPath(r: Rect, rad = 16): string {
  const k = Math.min(rad, r.w / 2, r.h / 2);
  const { x, y, w, h } = r;
  return [
    `M ${x + k} ${y}`,
    `L ${x + w - k} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + k}`,
    `L ${x + w} ${y + h - k}`,
    `Q ${x + w} ${y + h} ${x + w - k} ${y + h}`,
    `L ${x + k} ${y + h}`,
    `Q ${x} ${y + h} ${x} ${y + h - k}`,
    `L ${x} ${y + k}`,
    `Q ${x} ${y} ${x + k} ${y}`,
  ].join(' ');
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxW || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function makeTextItem(
  ctx: CanvasRenderingContext2D,
  rawLines: string[],
  size: number,
  color: string,
  bold: boolean,
  anchorX: number,
  firstBaseline: number,
  lineHeight: number,
  align: 'left' | 'center'
): TextItem {
  ctx.font = fontFor(size);
  const lines: TextLine[] = rawLines.map((text, i) => {
    const width = ctx.measureText(text).width;
    return {
      text,
      width,
      x: align === 'center' ? anchorX - width / 2 : anchorX,
      y: firstBaseline + i * lineHeight,
    };
  });
  const chars = rawLines.join(' ').length;
  return {
    kind: 'text',
    color,
    font: fontFor(size),
    size,
    bold,
    lines,
    total: lines.reduce((acc, l) => acc + l.width, 0),
    natural: clamp(chars * 0.045, 0.35, 2.6),
    start: 0,
    end: 0,
  };
}

function strokeItem(segments: StrokeSegment[], color: string, width: number, pxPerSec: number): StrokeItem {
  const total = segments.reduce((acc, s) => acc + s.length, 0);
  return {
    kind: 'stroke',
    color,
    width,
    segments,
    total,
    natural: clamp(total / pxPerSec, 0.35, 1.6),
    start: 0,
    end: 0,
  };
}

function arrowItem(from: Pt, to: Pt, color: string, seed: number): StrokeItem {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(18, len * 0.12);
  const mid = { x: (from.x + to.x) / 2 - (dy / len) * bend, y: (from.y + to.y) / 2 + (dx / len) * bend };
  const body = roughSegments(
    generator.curve(
      [
        [from.x, from.y],
        [mid.x, mid.y],
        [to.x, to.y],
      ],
      { stroke: color, strokeWidth: 3, roughness: 0.8, seed, disableMultiStroke: true }
    )
  );
  const angle = Math.atan2(to.y - mid.y, to.x - mid.x);
  const head = 16;
  const heads = [-1, 1].flatMap((sgn) =>
    roughSegments(
      generator.line(
        to.x,
        to.y,
        to.x - head * Math.cos(angle + (sgn * Math.PI) / 6),
        to.y - head * Math.sin(angle + (sgn * Math.PI) / 6),
        { stroke: color, strokeWidth: 3, roughness: 0.5, seed: seed + sgn + 3, disableMultiStroke: true }
      )
    )
  );
  const item = strokeItem([...body, ...heads], color, 3.4, 700);
  item.natural = clamp(item.natural, 0.35, 0.7);
  return item;
}

function splitElement(raw: string): { heading: string; detail: string } {
  const text = raw.replace(/\s+/g, ' ').trim();
  const m = /^([^:]{1,48}):\s*(.+)$/.exec(text);
  if (m) return { heading: m[1].trim(), detail: m[2].trim() };
  if (text.length <= 30) return { heading: text, detail: '' };
  return { heading: '', detail: text };
}

function boxItems(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  raw: string,
  colorIdx: number,
  seed: number
): DrawItem[] {
  const color = BOX_COLORS[colorIdx % BOX_COLORS.length];
  const tint = BOX_TINTS[colorIdx % BOX_TINTS.length];
  const outline = strokeItem(
    roughSegments(
      generator.path(roundedRectPath(rect, 18), {
        stroke: color,
        strokeWidth: 3,
        roughness: 1.1,
        bowing: 1,
        seed,
      })
    ),
    color,
    3.2,
    2600
  );
  outline.fill = { path: new Path2D(roundedRectPath(rect, 18)), color: tint, alpha: 0.42 };

  const { heading, detail } = splitElement(raw);
  const pad = 20;
  const innerW = rect.w - pad * 2;
  const innerH = rect.h - pad * 2;
  const highlightHeading = /\d/.test(heading);

  let hs = 34;
  let ds = 26;
  let headingLines: string[] = [];
  let detailLines: string[] = [];
  let blockH = 0;
  for (let scale = 1; scale >= 0.5; scale -= 0.05) {
    hs = Math.max(18, 34 * scale);
    ds = Math.max(15, 26 * scale);
    ctx.font = fontFor(hs);
    headingLines = heading ? wrapLines(ctx, heading, innerW) : [];
    ctx.font = fontFor(ds);
    detailLines = detail ? wrapLines(ctx, detail, innerW) : [];
    blockH =
      headingLines.length * hs * 1.1 +
      (headingLines.length && detailLines.length ? 14 : 0) +
      detailLines.length * ds * 1.18;
    if (blockH <= innerH) break;
  }

  const items: DrawItem[] = [outline];
  const cx = rect.x + rect.w / 2;
  let cursor = rect.y + pad + Math.max(0, (innerH - blockH) / 2);

  if (headingLines.length) {
    const headingItem = makeTextItem(
      ctx,
      headingLines,
      hs,
      highlightHeading ? color : INK,
      true,
      cx,
      cursor + hs * 0.82,
      hs * 1.1,
      'center'
    );
    items.push(headingItem);
    cursor += headingLines.length * hs * 1.1;
    if (detailLines.length) {
      const widest = Math.max(...headingItem.lines.map((l) => l.width));
      const underline = strokeItem(
        roughSegments(
          generator.line(cx - widest / 2, cursor + 3, cx + widest / 2, cursor + 1, {
            stroke: color,
            strokeWidth: 2.4,
            roughness: 0.9,
            seed: seed + 7,
            disableMultiStroke: true,
          })
        ),
        color,
        2.6,
        900
      );
      underline.natural = 0.3;
      items.push(underline);
      cursor += 14;
    }
  }
  if (detailLines.length) {
    items.push(
      makeTextItem(ctx, detailLines, ds, INK_SOFT, false, cx, cursor + ds * 0.85, ds * 1.18, 'center')
    );
  }
  return items;
}

function imageItem(img: HTMLCanvasElement, area: Rect): ImageItem {
  const ar = img.width / Math.max(1, img.height) || 4 / 3;
  let w = area.w;
  let h = w / ar;
  if (h > area.h) {
    h = area.h;
    w = h * ar;
  }
  const rect = { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
  const brushWidth = Math.max(46, h / 5);
  const rows = Math.max(2, Math.ceil(h / (brushWidth * 0.72)));
  const pts: number[] = [];
  for (let r = 0; r < rows; r++) {
    const y = rect.y + brushWidth * 0.4 + ((h - brushWidth * 0.8) * r) / (rows - 1);
    const leftToRight = r % 2 === 0;
    const x0 = leftToRight ? rect.x - 6 : rect.x + w + 6;
    const x1 = leftToRight ? rect.x + w + 6 : rect.x - 6;
    pts.push(x0, y - brushWidth * 0.12, x1, y + brushWidth * 0.12);
  }
  const brush = new Float32Array(pts);
  const cum = new Float32Array(pts.length / 2);
  for (let i = 1; i < cum.length; i++) {
    cum[i] = cum[i - 1] + Math.hypot(brush[2 * i] - brush[2 * i - 2], brush[2 * i + 1] - brush[2 * i - 1]);
  }
  return {
    kind: 'image',
    img,
    rect,
    brush,
    brushCum: cum,
    brushLength: cum[cum.length - 1],
    brushWidth,
    natural: clamp(1.4 + rows * 0.28, 1.8, 3.2),
    start: 0,
    end: 0,
  };
}

function brushPointAt(item: ImageItem, l: number): Pt {
  const cum = item.brushCum;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < l) i++;
  const segLen = cum[i] - cum[i - 1] || 1;
  const r = clamp((l - cum[i - 1]) / segLen);
  return {
    x: item.brush[2 * i - 2] + (item.brush[2 * i] - item.brush[2 * i - 2]) * r,
    y: item.brush[2 * i - 1] + (item.brush[2 * i + 1] - item.brush[2 * i - 1]) * r,
  };
}

// ---------------------------------------------------------------------------
// Scene layout
// ---------------------------------------------------------------------------

function sceneElements(scene: StoryboardScene): string[] {
  const fromScene = (scene.whiteboardElements ?? []).map((e) => e.trim()).filter(Boolean);
  if (fromScene.length) return fromScene.slice(0, 4);
  const fallback = [scene.didacticObjective, scene.visualDirection].map((e) => (e || '').trim()).filter(Boolean);
  return (fallback.length ? fallback : [scene.onScreenText || 'Idea clave']).slice(0, 3);
}

function buildSceneItems(
  ctx: CanvasRenderingContext2D,
  scene: StoryboardScene,
  img: HTMLCanvasElement | null,
  showSubtitles: boolean
): DrawItem[] {
  const seedBase = scene.sceneNumber * 101;
  const items: DrawItem[] = [];

  // Title + marker underline
  const portrait = DESIGN_H > DESIGN_W;
  const title = (scene.onScreenText || `Escena ${scene.sceneNumber}`).trim();
  const maxTitleW = DESIGN_W - 160;
  let titleSize = 54;
  ctx.font = fontFor(titleSize);
  while (titleSize > 36 && ctx.measureText(title).width > maxTitleW) {
    titleSize -= 2;
    ctx.font = fontFor(titleSize);
  }
  const titleLines =
    ctx.measureText(title).width > maxTitleW ? wrapLines(ctx, title, maxTitleW).slice(0, portrait ? 3 : 2) : [title];
  const titleTop = portrait ? 110 : 74;
  const titleItem = makeTextItem(ctx, titleLines, titleSize, INK, true, DESIGN_W / 2, titleTop, titleSize * 1.05, 'center');
  items.push(titleItem);
  const lastTitle = titleItem.lines[titleItem.lines.length - 1];
  const widest = Math.max(...titleItem.lines.map((l) => l.width));
  const underlineY = lastTitle.y + 16;
  const underline = strokeItem(
    roughSegments(
      generator.line(DESIGN_W / 2 - widest / 2 - 12, underlineY + 2, DESIGN_W / 2 + widest / 2 + 12, underlineY, {
        stroke: ACCENT,
        strokeWidth: 4,
        roughness: 1.2,
        bowing: 2,
        seed: seedBase + 1,
        disableMultiStroke: true,
      })
    ),
    ACCENT,
    4.4,
    1800
  );
  items.push(underline);

  const top = underlineY + 34;
  const bottom = DESIGN_H - (showSubtitles ? (portrait ? 220 : 120) : portrait ? 90 : 40);
  const left = portrait ? 48 : 56;
  const right = DESIGN_W - left;
  const areaH = bottom - top;
  const elements = sceneElements(scene);
  const layout = scene.whiteboardLayout ?? 'split-diagram';
  let seed = seedBase + 10;
  const nextSeed = () => (seed += 13);

  const pushBoxes = (rects: Rect[], connect: 'row' | 'column' | 'none', arrowColor = INK) => {
    rects.forEach((r, i) => {
      items.push(...boxItems(ctx, r, elements[i] ?? '', i, nextSeed()));
      const next = rects[i + 1];
      if (connect !== 'none' && next) {
        const from =
          connect === 'row' ? { x: r.x + r.w + 6, y: r.y + r.h / 2 } : { x: r.x + r.w / 2, y: r.y + r.h + 4 };
        const to =
          connect === 'row' ? { x: next.x - 8, y: next.y + next.h / 2 } : { x: next.x + next.w / 2, y: next.y - 6 };
        items.push(arrowItem(from, to, arrowColor, nextSeed()));
      }
    });
  };

  const rowRects = (count: number, y: number, h: number, gap: number, x0 = left, x1 = right): Rect[] => {
    const w = (x1 - x0 - gap * (count - 1)) / count;
    return Array.from({ length: count }, (_, i) => ({ x: x0 + i * (w + gap), y, w, h }));
  };

  if (portrait) {
    // Vertical: illustration on top, blocks stacked below and linked top to bottom.
    const count = Math.max(1, Math.min(elements.length, img ? 3 : 4));
    let y = top;
    if (img) {
      const imgH = areaH * 0.36;
      items.push(imageItem(img, { x: left, y, w: right - left, h: imgH }));
      y += imgH + 34;
    }
    const gap = 48;
    const h = (bottom - y - gap * (count - 1)) / count;
    const rects = Array.from({ length: count }, (_, i) => ({ x: left, y: y + i * (h + gap), w: right - left, h }));
    pushBoxes(rects, layout === 'step-flow' || layout === 'split-diagram' ? 'column' : 'none', ACCENT);
    return items;
  }

  if (img) {
    if (layout === 'concept-focus' || layout === 'step-flow') {
      const count = Math.min(elements.length, layout === 'step-flow' ? 4 : 3);
      const imgH = count ? areaH * 0.6 : areaH;
      items.push(imageItem(img, { x: left + 120, y: top, w: right - left - 240, h: imgH }));
      if (count) {
        const boxTop = top + imgH + 22;
        pushBoxes(rowRects(count, boxTop, bottom - boxTop, 46), layout === 'step-flow' ? 'row' : 'none', ACCENT);
      }
    } else if (layout === 'comparison' && elements.length >= 2) {
      const boxW = 380;
      const imgArea = { x: left + boxW + 60, y: top, w: right - left - 2 * boxW - 120, h: areaH };
      const leftBox = { x: left, y: top + 20, w: boxW, h: areaH - 40 };
      const rightBox = { x: right - boxW, y: top + 20, w: boxW, h: areaH - 40 };
      items.push(...boxItems(ctx, leftBox, elements[0], 3, nextSeed()));
      items.push(arrowItem({ x: leftBox.x + boxW + 8, y: top + areaH / 2 }, { x: imgArea.x - 4, y: top + areaH / 2 }, INK, nextSeed()));
      items.push(imageItem(img, imgArea));
      items.push(arrowItem({ x: imgArea.x + imgArea.w + 4, y: top + areaH / 2 }, { x: rightBox.x - 8, y: top + areaH / 2 }, ACCENT, nextSeed()));
      items.push(...boxItems(ctx, rightBox, elements.slice(1).join(' · '), 4, nextSeed()));
    } else {
      const count = Math.min(elements.length, 3);
      const colW = 520;
      const imgArea = { x: left + colW + 70, y: top, w: right - left - colW - 70, h: areaH };
      items.push(imageItem(img, imgArea));
      if (count) {
        const gap = 34;
        const h = (areaH - gap * (count - 1)) / count;
        const rects = Array.from({ length: count }, (_, i) => ({ x: left, y: top + i * (h + gap), w: colW, h }));
        pushBoxes(rects, 'column');
        items.push(
          arrowItem({ x: left + colW + 10, y: top + areaH / 2 }, { x: imgArea.x - 6, y: top + areaH / 2 }, ACCENT, nextSeed())
        );
      }
    }
    return items;
  }

  // Vector-only layouts
  if (layout === 'step-flow') {
    const count = Math.max(1, Math.min(elements.length, 4));
    pushBoxes(rowRects(count, top + 30, areaH - 60, 56), 'row', ACCENT);
  } else if (layout === 'comparison' && elements.length >= 2) {
    const rects = rowRects(2, top + 10, areaH - 20, 110);
    items.push(...boxItems(ctx, rects[0], elements[0], 3, nextSeed()));
    items.push(
      arrowItem({ x: rects[0].x + rects[0].w + 12, y: top + areaH / 2 }, { x: rects[1].x - 12, y: top + areaH / 2 }, INK, nextSeed())
    );
    items.push(...boxItems(ctx, rects[1], elements.slice(1).join(' · '), 4, nextSeed()));
  } else if (layout === 'concept-focus' && elements.length > 1) {
    const mainH = areaH * 0.46;
    const main = { x: left + 200, y: top, w: right - left - 400, h: mainH };
    items.push(...boxItems(ctx, main, elements[0], 0, nextSeed()));
    const rest = elements.slice(1, 4);
    const boxTop = top + mainH + 56;
    const rects = rowRects(rest.length, boxTop, bottom - boxTop, 40);
    rects.forEach((r, i) => {
      items.push(arrowItem({ x: main.x + main.w / 2, y: main.y + main.h + 6 }, { x: r.x + r.w / 2, y: r.y - 8 }, ACCENT, nextSeed()));
      items.push(...boxItems(ctx, r, rest[i], i + 1, nextSeed()));
    });
  } else {
    const count = Math.max(1, elements.length);
    if (count <= 2) {
      pushBoxes(rowRects(count, top + 10, areaH - 20, 60), count === 2 ? 'row' : 'none', ACCENT);
    } else {
      const gapY = 30;
      const h = (areaH - gapY) / 2;
      const rects = [...rowRects(2, top, h, 40), ...rowRects(count - 2, top + h + gapY, h, 40)];
      pushBoxes(rects, 'none');
    }
  }
  return items;
}

function scheduleItems(items: DrawItem[], duration: number): void {
  const startAt = 0.3;
  const gap = 0.14;
  const windowEnd = Math.max(startAt + 1.2, Math.min(duration * 0.8, duration - 0.9));
  const natural = items.reduce((acc, it) => acc + it.natural + gap, 0);
  const factor = clamp((windowEnd - startAt) / Math.max(0.1, natural), 0.3, 1.3);
  let t = startAt;
  for (const it of items) {
    it.start = t;
    it.end = t + it.natural * factor;
    t = it.end + gap * factor;
  }
}

function buildSubtitles(text: string, start: number, duration: number): SubtitleChunk[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean || duration <= 0) return [];
  const pieces = clean.split(/(?<=[.!?;:,])\s+/);
  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    const candidate = current ? `${current} ${piece}` : piece;
    if (candidate.length > 86 && current) {
      chunks.push(current);
      current = piece;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  const totalChars = chunks.reduce((acc, c) => acc + c.length, 0) || 1;
  let t = start;
  return chunks.map((c) => {
    const d = (c.length / totalChars) * duration;
    const chunk = { text: c, start: t, end: t + d };
    t += d;
    return chunk;
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la ilustración de la escena.'));
    img.src = src;
  });
}

/** Rasterizes the illustration and crops the surrounding white margin so it fills its layout area. */
async function loadIllustration(src: string): Promise<HTMLCanvasElement> {
  const img = await loadImage(src);
  let w = img.naturalWidth || 1024;
  let h = img.naturalHeight || 768;
  const scale = Math.min(1, 1600 / Math.max(w, h));
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));
  const full = document.createElement('canvas');
  full.width = w;
  full.height = h;
  const fctx = full.getContext('2d', { willReadFrequently: true });
  if (!fctx) return full;
  fctx.fillStyle = '#FFFFFF';
  fctx.fillRect(0, 0, w, h);
  fctx.drawImage(img, 0, 0, w, h);

  const data = fctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const o = (y * w + x) * 4;
      if (data[o] < 235 || data[o + 1] < 235 || data[o + 2] < 235) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0 || (x1 - x0) * (y1 - y0) > w * h * 0.9) return full;
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w, x1 + pad + 2);
  y1 = Math.min(h, y1 + pad + 2);
  const crop = document.createElement('canvas');
  crop.width = x1 - x0;
  crop.height = y1 - y0;
  crop.getContext('2d')?.drawImage(full, x0, y0, crop.width, crop.height, 0, 0, crop.width, crop.height);
  return crop;
}

// ---------------------------------------------------------------------------
// Full-board mode: segment a composed slide into regions and reveal them in reading order
// ---------------------------------------------------------------------------

interface CellBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  ink: number;
  r: number;
  g: number;
  b: number;
  colored: number;
  dark: number;
}

interface BoardRegion {
  rect: Rect;
  ink: number;
  color: string;
}

interface CellGrid {
  ink: Uint8Array;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  colored: Float32Array;
  dark: Float32Array;
}

const boxArea = (b: CellBox) => (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1);

function boxGap(a: CellBox, b: CellBox): number {
  const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1) - 1);
  const dy = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1) - 1);
  return dx + dy;
}

function mergeBoxes(a: CellBox, b: CellBox): CellBox {
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
    ink: a.ink + b.ink,
    r: a.r + b.r,
    g: a.g + b.g,
    b: a.b + b.b,
    colored: a.colored + b.colored,
    dark: a.dark + b.dark,
  };
}

function boxFromCells(grid: CellGrid, x0: number, y0: number, x1: number, y1: number): CellBox | null {
  let box: CellBox | null = null;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * GW + x;
      if (!grid.ink[i]) continue;
      if (!box) box = { x0: x, y0: y, x1: x, y1: y, ink: 0, r: 0, g: 0, b: 0, colored: 0, dark: 0 };
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.y0 = Math.min(box.y0, y);
      box.y1 = Math.max(box.y1, y);
      box.ink++;
      box.r += grid.r[i];
      box.g += grid.g[i];
      box.b += grid.b[i];
      box.colored += grid.colored[i];
      box.dark += grid.dark[i];
    }
  }
  return box;
}

/** Recursive XY-cut along near-empty rows/columns so oversized blocks reveal in smaller chunks. */
function xyCut(grid: CellGrid, box: CellBox, depth: number): CellBox[] {
  if (depth > 4 || boxArea(box) <= GW * GH * 0.09) return [box];
  const w = box.x1 - box.x0 + 1;
  const h = box.y1 - box.y0 + 1;

  const findCut = (horizontal: boolean): { mid: number; len: number } | null => {
    const n = horizontal ? h : w;
    // Tolerates arrows/connectors crossing the gap between two blocks.
    const tol = Math.max(2, Math.floor((horizontal ? w : h) * 0.22));
    let best: { mid: number; len: number } | null = null;
    let runStart = -1;
    for (let k = 0; k <= n; k++) {
      let count = tol + 1;
      if (k < n) {
        count = 0;
        for (let j = 0; j < (horizontal ? w : h); j++) {
          const x = horizontal ? box.x0 + j : box.x0 + k;
          const y = horizontal ? box.y0 + k : box.y0 + j;
          count += grid.ink[y * GW + x];
        }
      }
      if (count <= tol) {
        if (runStart < 0) runStart = k;
      } else if (runStart >= 0) {
        const len = k - runStart;
        if (runStart > 0 && k < n && len >= 2 && (!best || len > best.len)) {
          best = { mid: runStart + Math.floor(len / 2), len };
        }
        runStart = -1;
      }
    }
    return best;
  };

  const split = (horizontal: boolean, cut: number): CellBox[] | null => {
    const a = horizontal
      ? boxFromCells(grid, box.x0, box.y0, box.x1, box.y0 + cut - 1)
      : boxFromCells(grid, box.x0, box.y0, box.x0 + cut - 1, box.y1);
    const b = horizontal
      ? boxFromCells(grid, box.x0, box.y0 + cut, box.x1, box.y1)
      : boxFromCells(grid, box.x0 + cut, box.y0, box.x1, box.y1);
    if (!a || !b) return null;
    return [...xyCut(grid, a, depth + 1), ...xyCut(grid, b, depth + 1)];
  };

  const hCut = findCut(true);
  const vCut = findCut(false);
  const order: Array<[boolean, { mid: number; len: number } | null]> =
    (vCut?.len ?? 0) > (hCut?.len ?? 0) ? [[false, vCut], [true, hCut]] : [[true, hCut], [false, vCut]];
  for (const [horizontal, cut] of order) {
    const parts = cut ? split(horizontal, cut.mid) : null;
    if (parts) return parts;
  }
  return [box];
}

function segmentBoard(grid: CellGrid): CellBox[] {
  const dil = new Uint8Array(GW * GH);
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      if (!grid.ink[y * GW + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= GH) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < GW) dil[yy * GW + xx] = 1;
        }
      }
    }
  }

  const label = new Int32Array(GW * GH).fill(-1);
  let count = 0;
  const stack: number[] = [];
  for (let i = 0; i < dil.length; i++) {
    if (!dil[i] || label[i] >= 0) continue;
    label[i] = count;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop() as number;
      const x = j % GW;
      const y = (j - x) / GW;
      const nbrs = [x > 0 ? j - 1 : -1, x < GW - 1 ? j + 1 : -1, y > 0 ? j - GW : -1, y < GH - 1 ? j + GW : -1];
      for (const k of nbrs) {
        if (k >= 0 && dil[k] && label[k] < 0) {
          label[k] = count;
          stack.push(k);
        }
      }
    }
    count++;
  }

  const comps: Array<CellBox | null> = Array.from({ length: count }, () => null);
  for (let i = 0; i < grid.ink.length; i++) {
    if (!grid.ink[i]) continue;
    const x = i % GW;
    const y = (i - x) / GW;
    const l = label[i];
    const cell: CellBox = {
      x0: x,
      y0: y,
      x1: x,
      y1: y,
      ink: 1,
      r: grid.r[i],
      g: grid.g[i],
      b: grid.b[i],
      colored: grid.colored[i],
      dark: grid.dark[i],
    };
    comps[l] = comps[l] ? mergeBoxes(comps[l] as CellBox, cell) : cell;
  }
  let boxes = comps.filter((b): b is CellBox => Boolean(b));

  const mergeOverlaps = () => {
    let changed = true;
    while (changed) {
      changed = false;
      outer: for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const iw = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
          const ih = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1;
          if (iw > 0 && ih > 0 && iw * ih > 0.25 * Math.min(boxArea(a), boxArea(b))) {
            boxes[i] = mergeBoxes(a, b);
            boxes.splice(j, 1);
            changed = true;
            break outer;
          }
        }
      }
    }
  };
  mergeOverlaps();
  boxes = boxes.flatMap((b) => (boxArea(b) > GW * GH * 0.15 ? xyCut(grid, b, 0) : [b]));

  const mergeInto = (idx: number) => {
    const src = boxes[idx];
    let best = -1;
    let bestGap = Infinity;
    boxes.forEach((b, k) => {
      if (k === idx) return;
      const g = boxGap(src, b);
      if (g < bestGap) {
        bestGap = g;
        best = k;
      }
    });
    if (best < 0) return false;
    boxes[best] = mergeBoxes(boxes[best], src);
    boxes.splice(idx, 1);
    return true;
  };
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    const thin = Math.min(b.x1 - b.x0, b.y1 - b.y0) <= 3;
    if (boxes.length > 1 && (b.ink < 5 || thin)) mergeInto(i);
  }

  // Everything in the top band is the slide header (title, subtitle, title doodles).
  const headerBand = GH > GW ? 0.13 : 0.22;
  const headerIdx = boxes.map((b, i) => (b.y1 <= GH * headerBand ? i : -1)).filter((i) => i >= 0);
  if (headerIdx.length > 1) {
    const header = headerIdx.map((i) => boxes[i]).reduce(mergeBoxes);
    boxes = [header, ...boxes.filter((_, i) => !headerIdx.includes(i))];
  }

  // Re-join words of one text line that the dilation left apart.
  let joined = true;
  while (joined) {
    joined = false;
    outer: for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const ha = a.y1 - a.y0 + 1;
        const hb = b.y1 - b.y0 + 1;
        const vOverlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1;
        const hGap = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1) - 1;
        if (Math.max(ha, hb) <= 16 && vOverlap >= 0.6 * Math.min(ha, hb) && hGap <= 5) {
          boxes[i] = mergeBoxes(a, b);
          boxes.splice(j, 1);
          joined = true;
          break outer;
        }
      }
    }
  }
  while (boxes.length > MAX_BOARD_REGIONS) {
    let bi = 0;
    let bj = 1;
    let bestCost = Infinity;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const cost = boxGap(boxes[i], boxes[j]) + Math.sqrt(boxArea(mergeBoxes(boxes[i], boxes[j]))) * 0.25;
        if (cost < bestCost) {
          bestCost = cost;
          bi = i;
          bj = j;
        }
      }
    }
    boxes[bi] = mergeBoxes(boxes[bi], boxes[bj]);
    boxes.splice(bj, 1);
  }

  // Reading order: rows of vertically overlapping blocks, each row left to right.
  const remaining = [...boxes].sort((a, b) => a.y0 - b.y0);
  const ordered: CellBox[] = [];
  while (remaining.length) {
    const lead = remaining[0];
    const row = remaining.filter((b) => (b.y0 + b.y1) / 2 <= lead.y1);
    row.sort((a, b) => a.x0 - b.x0);
    ordered.push(...row);
    for (const b of row) remaining.splice(remaining.indexOf(b), 1);
  }
  return ordered;
}

const toHex = (v: number) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');

interface LoadedBoard {
  canvas: HTMLCanvasElement;
  regions: BoardRegion[];
  /** Motion styles: the board's own background (gradient, paper, clipboard) with the content removed. */
  plate: HTMLCanvasElement | null;
}

/**
 * Flat designs keep tinted cards and gradients, so instead of flattening the paper to white the
 * background is found by flooding from the edges, and everything it can't reach becomes content.
 */
function motionBackground(
  meanRgb: Float32Array,
  minLum: Float32Array,
  maxLum: Float32Array,
  maxSat: Float32Array
): { reached: Uint8Array; plate: HTMLCanvasElement } {
  const n = GW * GH;
  const reached = new Uint8Array(n);
  const lowVar = (i: number) => maxLum[i] - minLum[i] < 14 && maxSat[i] < 60;
  const dist = (i: number, r: number, g: number, b: number) =>
    Math.max(Math.abs(meanRgb[3 * i] - r), Math.abs(meanRgb[3 * i + 1] - g), Math.abs(meanRgb[3 * i + 2] - b));
  const queue: number[] = [];
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      if ((x === 0 || y === 0 || x === GW - 1 || y === GH - 1) && lowVar(i)) {
        reached[i] = 1;
        queue.push(i);
      }
    }
  }
  while (queue.length) {
    const j = queue.pop() as number;
    const x = j % GW;
    const y = (j - x) / GW;
    for (const k of [x > 0 ? j - 1 : -1, x < GW - 1 ? j + 1 : -1, y > 0 ? j - GW : -1, y < GH - 1 ? j + GW : -1]) {
      if (k < 0 || reached[k] || !lowVar(k)) continue;
      if (dist(k, meanRgb[3 * j], meanRgb[3 * j + 1], meanRgb[3 * j + 2]) > 6) continue;
      reached[k] = 1;
      queue.push(k);
    }
  }

  // A large enclosed surface (clipboard paper, a big panel) is background too, so its rows animate on it.
  const label = new Int32Array(n).fill(-1);
  for (let s = 0; s < n; s++) {
    if (reached[s] || label[s] >= 0) continue;
    const comp: number[] = [s];
    label[s] = s;
    for (let q = 0; q < comp.length; q++) {
      const j = comp[q];
      const x = j % GW;
      const y = (j - x) / GW;
      for (const k of [x > 0 ? j - 1 : -1, x < GW - 1 ? j + 1 : -1, y > 0 ? j - GW : -1, y < GH - 1 ? j + GW : -1]) {
        if (k >= 0 && !reached[k] && label[k] < 0) {
          label[k] = s;
          comp.push(k);
        }
      }
    }
    if (comp.length < n * 0.25) continue;
    const bins = new Map<number, { c: number; r: number; g: number; b: number }>();
    for (const i of comp) {
      if (!lowVar(i)) continue;
      const key = (Math.round(meanRgb[3 * i] / 12) << 10) | (Math.round(meanRgb[3 * i + 1] / 12) << 5) | Math.round(meanRgb[3 * i + 2] / 12);
      const bin = bins.get(key) ?? { c: 0, r: 0, g: 0, b: 0 };
      bin.c++;
      bin.r += meanRgb[3 * i];
      bin.g += meanRgb[3 * i + 1];
      bin.b += meanRgb[3 * i + 2];
      bins.set(key, bin);
    }
    const top = [...bins.values()].sort((a, b) => b.c - a.c)[0];
    if (!top || top.c < comp.length * 0.2) continue;
    for (const i of comp) {
      if (lowVar(i) && dist(i, top.r / top.c, top.g / top.c, top.b / top.c) <= 12) reached[i] = 1;
    }
  }

  // Inpaint content cells from the surrounding background, then soften.
  const rgb = new Float32Array(n * 3);
  const known = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!reached[i]) continue;
    known[i] = 1;
    rgb.set(meanRgb.subarray(3 * i, 3 * i + 3), 3 * i);
  }
  if (!known.some(Boolean)) {
    known.fill(1);
    rgb.fill(250);
  }
  for (let pass = 0; pass < GW + GH && known.some((v) => !v); pass++) {
    const next = known.slice();
    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const i = y * GW + x;
        if (known[i]) continue;
        let c = 0, r = 0, g = 0, b = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue;
            const k = yy * GW + xx;
            if (!known[k]) continue;
            c++;
            r += rgb[3 * k];
            g += rgb[3 * k + 1];
            b += rgb[3 * k + 2];
          }
        }
        if (c) {
          rgb[3 * i] = r / c;
          rgb[3 * i + 1] = g / c;
          rgb[3 * i + 2] = b / c;
          next[i] = 1;
        }
      }
    }
    known.set(next);
  }
  const small = document.createElement('canvas');
  small.width = GW;
  small.height = GH;
  const sctx = small.getContext('2d');
  if (sctx) {
    const id = sctx.createImageData(GW, GH);
    for (let i = 0; i < n; i++) {
      id.data[4 * i] = rgb[3 * i];
      id.data[4 * i + 1] = rgb[3 * i + 1];
      id.data[4 * i + 2] = rgb[3 * i + 2];
      id.data[4 * i + 3] = 255;
    }
    sctx.putImageData(id, 0, 0);
  }
  const plate = document.createElement('canvas');
  plate.width = DESIGN_W;
  plate.height = DESIGN_H;
  const pctx = plate.getContext('2d');
  if (pctx) {
    pctx.imageSmoothingEnabled = true;
    pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(small, 0, 0, DESIGN_W, DESIGN_H);
    pctx.filter = `blur(${CELL * 1.5}px)`;
    pctx.drawImage(small, -CELL, -CELL, DESIGN_W + 2 * CELL, DESIGN_H + 2 * CELL);
  }
  return { reached, plate };
}

async function loadBoard(src: string, mode: 'draw' | 'motion'): Promise<LoadedBoard> {
  const img = await loadImage(src);
  const iw = img.naturalWidth || DESIGN_W;
  const ih = img.naturalHeight || DESIGN_H;
  const fit = Math.min(DESIGN_W / iw, DESIGN_H / ih);
  const dw = iw * fit;
  const dh = ih * fit;
  const dx = (DESIGN_W - dw) / 2;
  const dy = (DESIGN_H - dh) / 2;

  const sub = 4;
  const analysis = document.createElement('canvas');
  analysis.width = GW * sub;
  analysis.height = GH * sub;
  const actx = analysis.getContext('2d', { willReadFrequently: true });
  if (!actx) throw new Error('El navegador no soporta Canvas 2D.');
  const k = (GW * sub) / DESIGN_W;
  actx.fillStyle = '#FFFFFF';
  actx.fillRect(0, 0, analysis.width, analysis.height);
  actx.drawImage(img, dx * k, dy * k, dw * k, dh * k);
  const px = actx.getImageData(0, 0, analysis.width, analysis.height).data;

  const n = GW * GH;
  const meanLum = new Float32Array(n);
  const minLum = new Float32Array(n);
  const maxLum = new Float32Array(n);
  const maxSat = new Float32Array(n);
  const meanRgb = new Float32Array(n * 3);
  const grid: CellGrid = {
    ink: new Uint8Array(n),
    r: new Float32Array(n),
    g: new Float32Array(n),
    b: new Float32Array(n),
    colored: new Float32Array(n),
    dark: new Float32Array(n),
  };
  for (let cy = 0; cy < GH; cy++) {
    for (let cx = 0; cx < GW; cx++) {
      const ci = cy * GW + cx;
      let sum = 0;
      let mn = 255;
      let mx = 0;
      let ms = 0;
      for (let y = 0; y < sub; y++) {
        for (let x = 0; x < sub; x++) {
          const o = ((cy * sub + y) * analysis.width + cx * sub + x) * 4;
          const r = px[o];
          const g = px[o + 1];
          const b = px[o + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          sum += lum;
          meanRgb[3 * ci] += r / (sub * sub);
          meanRgb[3 * ci + 1] += g / (sub * sub);
          meanRgb[3 * ci + 2] += b / (sub * sub);
          if (lum > mx) mx = lum;
          if (lum < mn) mn = lum;
          if (sat > ms) ms = sat;
          if (sat > 70) {
            grid.r[ci] += r;
            grid.g[ci] += g;
            grid.b[ci] += b;
            grid.colored[ci]++;
          }
        }
      }
      meanLum[ci] = sum / (sub * sub);
      minLum[ci] = mn;
      maxLum[ci] = mx;
      maxSat[ci] = ms;
    }
  }

  // Background brightness: local max of cell means (paper is the brightest thing around), then smoothed.
  const maxed = new Float32Array(n);
  const R = 5;
  for (let cy = 0; cy < GH; cy++) {
    for (let cx = 0; cx < GW; cx++) {
      let m = 0;
      for (let y = Math.max(0, cy - R); y <= Math.min(GH - 1, cy + R); y++) {
        for (let x = Math.max(0, cx - R); x <= Math.min(GW - 1, cx + R); x++) {
          m = Math.max(m, meanLum[y * GW + x]);
        }
      }
      maxed[cy * GW + cx] = m;
    }
  }
  const bg = new Float32Array(n);
  for (let cy = 0; cy < GH; cy++) {
    for (let cx = 0; cx < GW; cx++) {
      let s = 0;
      let c = 0;
      for (let y = Math.max(0, cy - 3); y <= Math.min(GH - 1, cy + 3); y++) {
        for (let x = Math.max(0, cx - 3); x <= Math.min(GW - 1, cx + 3); x++) {
          s += maxed[y * GW + x];
          c++;
        }
      }
      bg[cy * GW + cx] = Math.max(120, s / c);
    }
  }

  const motion = mode === 'motion' ? motionBackground(meanRgb, minLum, maxLum, maxSat) : null;
  for (let cy = 2; cy < GH - 2; cy++) {
    for (let cx = 2; cx < GW - 2; cx++) {
      const ci = cy * GW + cx;
      const darkInk = bg[ci] - minLum[ci] > 48;
      if (motion ? !motion.reached[ci] : darkInk || maxSat[ci] > 70) {
        grid.ink[ci] = 1;
        if (darkInk) grid.dark[ci] = sub * sub - grid.colored[ci];
      }
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(DESIGN_W * BOARD_SCALE);
  canvas.height = Math.round(DESIGN_H * BOARD_SCALE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('El navegador no soporta Canvas 2D.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, dx * BOARD_SCALE, dy * BOARD_SCALE, dw * BOARD_SCALE, dh * BOARD_SCALE);

  if (motion) {
    const regions = segmentBoard(grid).map((b) => ({ rect: cellBoxRect(b, 8), ink: b.ink, color: INK }));
    if (!regions.length) throw new Error('La lámina no tiene contenido visible.');
    return { canvas, regions, plate: motion.plate };
  }

  // Flat-field: divide by the background estimate so the board paper becomes pure white (no seams).
  const full = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = full.data;
  const cellPx = CELL * BOARD_SCALE;
  for (let y = 0; y < canvas.height; y++) {
    const gy = clamp(y / cellPx - 0.5, 0, GH - 1);
    const y0 = Math.floor(gy);
    const y1 = Math.min(GH - 1, y0 + 1);
    const fy = gy - y0;
    for (let x = 0; x < canvas.width; x++) {
      const gx = clamp(x / cellPx - 0.5, 0, GW - 1);
      const x0 = Math.floor(gx);
      const x1 = Math.min(GW - 1, x0 + 1);
      const fx = gx - x0;
      const b =
        (bg[y0 * GW + x0] * (1 - fx) + bg[y0 * GW + x1] * fx) * (1 - fy) +
        (bg[y1 * GW + x0] * (1 - fx) + bg[y1 * GW + x1] * fx) * fy;
      const kk = 255 / b;
      const o = (y * canvas.width + x) * 4;
      const r = Math.min(255, d[o] * kk);
      const g = Math.min(255, d[o + 1] * kk);
      const bl = Math.min(255, d[o + 2] * kk);
      if (r > 238 && g > 238 && bl > 238) {
        d[o] = d[o + 1] = d[o + 2] = 255;
      } else {
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = bl;
      }
    }
  }
  ctx.putImageData(full, 0, 0);

  const regions = segmentBoard(grid).map((b) => {
    const color =
      b.colored > b.dark * 0.6 && b.colored > 0
        ? `#${toHex(b.r / b.colored)}${toHex(b.g / b.colored)}${toHex(b.b / b.colored)}`
        : INK;
    return { rect: cellBoxRect(b, 6), ink: b.ink, color };
  });
  if (!regions.length) throw new Error('La lámina no tiene contenido visible.');
  return { canvas, regions, plate: null };
}

function cellBoxRect(b: CellBox, pad: number): Rect {
  const x = Math.max(0, b.x0 * CELL - pad);
  const y = Math.max(0, b.y0 * CELL - pad);
  return {
    x,
    y,
    w: Math.min(DESIGN_W, (b.x1 + 1) * CELL + pad) - x,
    h: Math.min(DESIGN_H, (b.y1 + 1) * CELL + pad) - y,
  };
}

function boardRegionItem(board: HTMLCanvasElement, region: BoardRegion): ImageItem {
  const { rect } = region;
  const rows = Math.max(1, Math.ceil(rect.h / 64));
  const rowH = rect.h / rows;
  const pts: number[] = [];
  for (let r = 0; r < rows; r++) {
    const y = rect.y + rowH * (r + 0.5);
    const leftToRight = r % 2 === 0;
    const x0 = leftToRight ? rect.x - 6 : rect.x + rect.w + 6;
    const x1 = leftToRight ? rect.x + rect.w + 6 : rect.x - 6;
    pts.push(x0, y - rowH * 0.08, x1, y + rowH * 0.08);
  }
  const brush = new Float32Array(pts);
  const cum = new Float32Array(pts.length / 2);
  for (let i = 1; i < cum.length; i++) {
    cum[i] = cum[i - 1] + Math.hypot(brush[2 * i] - brush[2 * i - 2], brush[2 * i + 1] - brush[2 * i - 1]);
  }
  return {
    kind: 'image',
    img: board,
    rect,
    src: { x: rect.x * BOARD_SCALE, y: rect.y * BOARD_SCALE, w: rect.w * BOARD_SCALE, h: rect.h * BOARD_SCALE },
    color: region.color,
    brush,
    brushCum: cum,
    brushLength: cum[cum.length - 1],
    brushWidth: rowH * 1.1,
    natural: clamp(0.5 + region.ink * 0.01, 0.6, 2.8),
    start: 0,
    end: 0,
  };
}

/** Camera drifts toward each block while it is drawn, then pulls back to the full board. */
function boardCameraKeys(items: DrawItem[], duration: number): CameraKey[] {
  const full = { cx: DESIGN_W / 2, cy: DESIGN_H / 2, z: 1 };
  const keys: CameraKey[] = [{ t: 0, ...full }];
  let last = full;
  for (const it of items) {
    if (it.kind !== 'image') continue;
    const r = it.rect;
    const z = clamp(Math.min(DESIGN_W / (r.w + 320), DESIGN_H / (r.h + 240)), 1, 1.12);
    const cam = {
      cx: DESIGN_W / 2 + (r.x + r.w / 2 - DESIGN_W / 2) * 0.55,
      cy: DESIGN_H / 2 + (r.y + r.h / 2 - DESIGN_H / 2) * 0.55,
      z,
    };
    keys.push({ t: it.start + Math.min(0.6, (it.end - it.start) * 0.5), ...cam });
    last = cam;
  }
  const lastEnd = items.length ? items[items.length - 1].end : 0;
  keys.push({ t: lastEnd + 0.3, ...last });
  keys.push({ t: Math.min(duration - 0.2, lastEnd + 1.7), ...full });
  return keys.filter((k, i) => i === 0 || k.t > keys[i - 1].t);
}

function cameraAt(keys: CameraKey[], rel: number): { cx: number; cy: number; z: number } {
  if (rel <= keys[0].t) return keys[0];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (rel <= b.t) {
      const k = easeInOut(clamp((rel - a.t) / Math.max(0.001, b.t - a.t)));
      return { cx: a.cx + (b.cx - a.cx) * k, cy: a.cy + (b.cy - a.cy) * k, z: a.z + (b.z - a.z) * k };
    }
  }
  return keys[keys.length - 1];
}

/** Bump the suffix when the TTS prompt changes so previously generated narration is regenerated. */
export const narrationVoiceKey = (settings: StoryboardVideoSettings) =>
  `${settings.voiceName}:${settings.voiceStyle}:v2`;

export function isNarrationAudioCurrent(scene: StoryboardScene, settings: StoryboardVideoSettings): boolean {
  return Boolean(
    scene.narrationAudioUrl &&
      scene.narrationAudioText === scene.narration &&
      scene.narrationAudioVoice === narrationVoiceKey(settings)
  );
}

export async function ensureWhiteboardFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  await Promise.all([
    document.fonts.load(`40px "Patrick Hand"`),
    document.fonts.load(`24px "DM Sans"`),
  ]).catch(() => undefined);
}

export async function buildVideoTimeline(
  storyboard: Storyboard,
  settings: StoryboardVideoSettings
): Promise<VideoTimeline> {
  await ensureWhiteboardFonts();
  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) throw new Error('El navegador no soporta Canvas 2D.');
  const orientation = settings.orientation ?? 'landscape';
  const visualStyle = settings.visualStyle ?? 'pizarra';
  const animation = visualStyleDef(visualStyle).animation;
  setDesign(orientation);
  const useBoards = visualStyle !== 'pizarra' || settings.visualMode === 'full-board';

  const scenes: TimelineScene[] = [];
  const whooshTimes: number[] = [];
  const voiceClips: Array<{ startSec: number; audioDataUrl: string }> = [];
  let cursor = 0;

  for (let i = 0; i < storyboard.scenes.length; i++) {
    const scene = storyboard.scenes[i];
    const isLast = i === storyboard.scenes.length - 1;
    const boardUrl = useBoards ? getSceneBoard(scene, visualStyle, orientation) : undefined;
    const board = boardUrl ? await loadBoard(boardUrl, animation).catch(() => null) : null;
    const img =
      !board && scene.generatedImageUrl ? await loadIllustration(scene.generatedImageUrl).catch(() => null) : null;
    const hasVoice = Boolean(scene.narrationAudioUrl && scene.narrationAudioDurationSec);
    const voiceDuration = hasVoice ? Number(scene.narrationAudioDurationSec) : 0;
    const duration = hasVoice
      ? VOICE_LEAD_SEC + voiceDuration + (isLast ? FINAL_TAIL_SEC : VOICE_TAIL_SEC)
      : Math.max(4, Number(scene.durationSeconds) || 10) + (isLast ? 0.8 : 0);

    const items: DrawItem[] = board
      ? board.regions.map((r) => boardRegionItem(board.canvas, r))
      : buildSceneItems(measure, scene, img, settings.showSubtitles);
    if (board && animation === 'motion') {
      for (const it of items) it.natural = 0.85;
    }
    scheduleItems(items, duration);
    const camera = board && items.length ? boardCameraKeys(items, duration) : null;

    if (i > 0) whooshTimes.push(cursor);
    if (hasVoice && scene.narrationAudioUrl) {
      voiceClips.push({ startSec: cursor + VOICE_LEAD_SEC, audioDataUrl: scene.narrationAudioUrl });
    }

    scenes.push({
      scene,
      start: cursor,
      duration,
      voiceStart: hasVoice ? VOICE_LEAD_SEC : null,
      voiceDuration,
      items,
      camera,
      plate: board?.plate ?? null,
      motion: Boolean(board && animation === 'motion'),
      subtitles: settings.showSubtitles
        ? buildSubtitles(scene.narration, hasVoice ? VOICE_LEAD_SEC : 0.3, hasVoice ? voiceDuration : duration - 0.8)
        : [],
      isLast,
    });
    cursor += duration;
  }

  return {
    scenes,
    totalDuration: cursor,
    whooshTimes,
    voiceClips,
    showSubtitles: settings.showSubtitles,
    orientation,
    visualStyle,
    animation,
  };
}

/**
 * Pen-tip speed (0..1) per frame while the marker is in contact with the board, so the
 * writing sound follows the drawing instead of playing as a fixed loop.
 */
export function computePenEnvelope(timeline: VideoTimeline, fps: number): number[] {
  const frames = Math.ceil(timeline.totalDuration * fps);
  const env = new Array<number>(frames).fill(0);
  if (timeline.animation !== 'draw') return env;
  setDesign(timeline.orientation);
  const tipAt = (t: number): Pt | null => {
    const sc = timeline.scenes[findSceneAt(timeline, t)];
    if (sc.motion) return null;
    const rel = t - sc.start;
    const item = sc.items.find((it) => rel >= it.start && rel <= it.end);
    if (!item) return null;
    const p = (rel - item.start) / Math.max(0.001, item.end - item.start);
    return itemPointAt(item, p, rel);
  };
  const dt = 1 / fps;
  for (let f = 0; f < frames; f++) {
    const t = f * dt;
    const a = tipAt(t);
    const b = tipAt(t + dt * 0.5);
    if (!a || !b) continue;
    const speed = Math.hypot(b.x - a.x, b.y - a.y) / (dt * 0.5);
    // Board reveals sweep long rows quickly; compress so they don't sound louder than handwriting.
    env[f] = Math.round(Math.min(1, Math.sqrt(speed / 1400)) * 100) / 100;
  }
  return env;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

let scratch: HTMLCanvasElement | null = null;

function drawBackground(ctx: CanvasRenderingContext2D, style: VisualStyleId): void {
  if (style === 'cuaderno') {
    ctx.fillStyle = '#FBF6EA';
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 46; y < DESIGN_H; y += 38) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(DESIGN_W, y + 0.5);
    }
    ctx.stroke();
    return;
  }
  if (style === 'infografia' || style === 'tablero') {
    const g = ctx.createLinearGradient(0, 0, DESIGN_W, DESIGN_H);
    g.addColorStop(0, style === 'tablero' ? '#F1F5F9' : '#F8FAFC');
    g.addColorStop(1, style === 'tablero' ? '#E2E8F0' : '#E8EEF6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    return;
  }
  drawBoard(ctx);
}

function drawBoard(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  const g = ctx.createRadialGradient(DESIGN_W * 0.45, DESIGN_H * 0.4, 120, DESIGN_W / 2, DESIGN_H / 2, DESIGN_W * 0.75);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(226,232,240,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  const sheen = ctx.createLinearGradient(0, 0, DESIGN_W, DESIGN_H);
  sheen.addColorStop(0.18, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.26, 'rgba(255,255,255,0.35)');
  sheen.addColorStop(0.34, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
}

function drawBoardFrame(ctx: CanvasRenderingContext2D): void {
  const t = 10;
  const g = ctx.createLinearGradient(0, 0, 0, DESIGN_H);
  g.addColorStop(0, '#E2E8F0');
  g.addColorStop(0.5, '#CBD5E1');
  g.addColorStop(1, '#B8C2CF');
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.rect(0, 0, DESIGN_W, DESIGN_H);
  ctx.rect(t, t, DESIGN_W - 2 * t, DESIGN_H - 2 * t);
  ctx.fill('evenodd');
  ctx.strokeStyle = 'rgba(100,116,139,0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(t, t, DESIGN_W - 2 * t, DESIGN_H - 2 * t);
  ctx.restore();
}

function drawStroke(ctx: CanvasRenderingContext2D, item: StrokeItem, p: number, rel: number): void {
  if (item.fill && rel > item.end) {
    const a = clamp((rel - item.end) / 0.35) * item.fill.alpha;
    if (a > 0) {
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = item.fill.color;
      ctx.fill(item.fill.path);
      ctx.restore();
    }
  }
  ctx.save();
  ctx.strokeStyle = item.color;
  ctx.lineWidth = item.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let remaining = p * item.total;
  for (const seg of item.segments) {
    if (remaining <= 0) break;
    if (remaining >= seg.length) {
      ctx.setLineDash([]);
    } else {
      ctx.setLineDash([remaining, seg.length + 20]);
    }
    ctx.stroke(seg.path);
    remaining -= seg.length;
  }
  ctx.restore();
}

function drawText(ctx: CanvasRenderingContext2D, item: TextItem, p: number): void {
  ctx.save();
  ctx.font = item.font;
  ctx.fillStyle = item.color;
  ctx.strokeStyle = item.color;
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.lineWidth = item.size * 0.035;
  let remaining = p * item.total;
  for (const line of item.lines) {
    if (remaining <= 0) break;
    const visible = Math.min(line.width, remaining);
    ctx.save();
    ctx.beginPath();
    ctx.rect(line.x - 6, line.y - item.size * 1.1, visible + (visible >= line.width ? 12 : 0), item.size * 1.6);
    ctx.clip();
    ctx.fillText(line.text, line.x, line.y);
    if (item.bold) ctx.strokeText(line.text, line.x, line.y);
    ctx.restore();
    remaining -= line.width;
  }
  ctx.restore();
}

function drawImageItem(ctx: CanvasRenderingContext2D, item: ImageItem, p: number, deviceScale: number): void {
  const { rect } = item;
  const src = item.src ?? { x: 0, y: 0, w: item.img.width, h: item.img.height };
  ctx.save();
  // Board regions may overlap; 'darken' keeps overlapping ink from doubling up.
  ctx.globalCompositeOperation = item.src ? 'darken' : 'multiply';
  if (p >= 1) {
    ctx.drawImage(item.img, src.x, src.y, src.w, src.h, rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
    return;
  }
  if (!scratch) scratch = document.createElement('canvas');
  const sw = Math.max(1, Math.ceil(rect.w * deviceScale));
  const sh = Math.max(1, Math.ceil(rect.h * deviceScale));
  if (scratch.width !== sw || scratch.height !== sh) {
    scratch.width = sw;
    scratch.height = sh;
  }
  const sctx = scratch.getContext('2d');
  if (!sctx) {
    ctx.restore();
    return;
  }
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.globalCompositeOperation = 'source-over';
  sctx.clearRect(0, 0, sw, sh);
  sctx.setTransform(deviceScale, 0, 0, deviceScale, -rect.x * deviceScale, -rect.y * deviceScale);
  sctx.strokeStyle = '#000';
  sctx.lineCap = 'round';
  sctx.lineJoin = 'round';
  sctx.lineWidth = item.brushWidth * 1.3;
  const target = p * item.brushLength;
  sctx.beginPath();
  sctx.moveTo(item.brush[0], item.brush[1]);
  for (let i = 1; i < item.brushCum.length; i++) {
    if (item.brushCum[i] <= target) {
      sctx.lineTo(item.brush[2 * i], item.brush[2 * i + 1]);
    } else {
      const pt = brushPointAt(item, target);
      sctx.lineTo(pt.x, pt.y);
      break;
    }
  }
  sctx.stroke();
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.globalCompositeOperation = 'source-in';
  sctx.drawImage(item.img, src.x, src.y, src.w, src.h, 0, 0, sw, sh);
  ctx.drawImage(scratch, rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

function drawMotionItem(ctx: CanvasRenderingContext2D, item: ImageItem, p: number): void {
  const { rect } = item;
  const src = item.src ?? { x: 0, y: 0, w: item.img.width, h: item.img.height };
  const e = 1 - Math.pow(1 - p, 3);
  const scale = 0.94 + 0.06 * e;
  ctx.save();
  ctx.globalAlpha *= e;
  ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2 + (1 - e) * 22);
  ctx.scale(scale, scale);
  ctx.drawImage(item.img, src.x, src.y, src.w, src.h, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
  ctx.restore();
}

function itemPointAt(item: DrawItem, p: number, rel: number): Pt {
  if (item.kind === 'stroke') {
    let remaining = clamp(p) * item.total;
    for (const seg of item.segments) {
      if (remaining <= seg.length) return pointOnSegment(seg, remaining);
      remaining -= seg.length;
    }
    const last = item.segments[item.segments.length - 1];
    return last ? pointOnSegment(last, last.length) : PEN_OFFSCREEN;
  }
  if (item.kind === 'text') {
    let remaining = clamp(p) * item.total;
    for (const line of item.lines) {
      if (remaining <= line.width) {
        return {
          x: line.x + remaining,
          y: line.y - item.size * 0.32 + Math.sin(rel * 48) * item.size * 0.14,
        };
      }
      remaining -= line.width;
    }
    const last = item.lines[item.lines.length - 1];
    return last ? { x: last.x + last.width, y: last.y - item.size * 0.3 } : PEN_OFFSCREEN;
  }
  return brushPointAt(item, clamp(p) * item.brushLength);
}

const itemColor = (item: DrawItem) => (item.kind === 'image' ? item.color ?? INK : item.color);

function penState(items: DrawItem[], rel: number): { pos: Pt; color: string } | null {
  const lerp = (a: Pt, b: Pt, k: number) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
  let prev: DrawItem | null = null;
  for (const item of items) {
    if (rel >= item.start && rel <= item.end) {
      const p = (rel - item.start) / Math.max(0.001, item.end - item.start);
      return { pos: itemPointAt(item, p, rel), color: itemColor(item) };
    }
    if (rel < item.start) {
      const next = item;
      const nextPos = itemPointAt(next, 0, next.start);
      if (!prev) {
        const k = clamp(1 - (next.start - rel) / 0.5);
        return k > 0 ? { pos: lerp(PEN_OFFSCREEN, nextPos, easeInOut(k)), color: itemColor(next) } : null;
      }
      const prevPos = itemPointAt(prev, 1, prev.end);
      const gap = next.start - prev.end;
      if (gap <= 1) {
        return { pos: lerp(prevPos, nextPos, easeInOut(clamp((rel - prev.end) / gap))), color: itemColor(next) };
      }
      const out = clamp((rel - prev.end) / 0.45);
      const back = clamp(1 - (next.start - rel) / 0.45);
      if (back > 0) return { pos: lerp(PEN_OFFSCREEN, nextPos, easeInOut(back)), color: itemColor(next) };
      return out < 1 ? { pos: lerp(prevPos, PEN_OFFSCREEN, easeInOut(out)), color: itemColor(prev) } : null;
    }
    prev = item;
  }
  if (!prev) return null;
  const out = clamp((rel - prev.end) / 0.6);
  if (out >= 1) return null;
  return { pos: lerp(itemPointAt(prev, 1, prev.end), PEN_OFFSCREEN, easeInOut(out)), color: itemColor(prev) };
}

function drawMarker(ctx: CanvasRenderingContext2D, tip: Pt, color: string): void {
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(0.62);
  const body = (dx: number, dy: number, fill: string | null) => {
    ctx.beginPath();
    ctx.moveTo(dx, dy);
    ctx.lineTo(dx + 16, dy - 6);
    ctx.lineTo(dx + 16, dy + 6);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.roundRect(dx + 16, dy - 9, 14, 18, 3);
    ctx.roundRect(dx + 28, dy - 13, 150, 26, 9);
    if (fill) ctx.fill();
  };

  ctx.save();
  ctx.translate(8, 12);
  ctx.fillStyle = 'rgba(15,23,42,0.16)';
  ctx.filter = 'blur(5px)';
  body(0, 0, 'rgba(15,23,42,0.16)');
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(17, -6.5);
  ctx.lineTo(17, 6.5);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();

  ctx.beginPath();
  ctx.roundRect(16, -9, 14, 18, 3);
  ctx.fillStyle = '#94A3B8';
  ctx.fill();

  const g = ctx.createLinearGradient(0, -13, 0, 13);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.55, '#E2E8F0');
  g.addColorStop(1, '#B6C2D1');
  ctx.beginPath();
  ctx.roundRect(28, -13, 150, 26, 9);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(71,85,105,0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.fillRect(56, -13, 44, 26);
  ctx.beginPath();
  ctx.roundRect(148, -14, 34, 28, 9);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(34, -9, 140, 4);
  ctx.restore();
}

function drawSubtitle(ctx: CanvasRenderingContext2D, text: string, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  const portrait = DESIGN_H > DESIGN_W;
  const size = portrait ? 30 : 25;
  ctx.font = `500 ${size}px ${SUBTITLE_FONT}`;
  const lines = wrapLines(ctx, text, DESIGN_W - (portrait ? 110 : 240)).slice(0, portrait ? 3 : 2);
  const lineH = Math.round(size * 1.28);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 48;
  const h = lines.length * lineH + 22;
  const x = (DESIGN_W - w) / 2;
  // Vertical: above the area Shorts/Reels overlay with captions and buttons.
  const y = (portrait ? DESIGN_H - 230 : DESIGN_H - 26) - h;
  ctx.fillStyle = 'rgba(15,23,42,0.78)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((l, i) => ctx.fillText(l, DESIGN_W / 2, y + 11 + lineH * (i + 1) - 8));
  ctx.restore();
}

export function findSceneAt(timeline: VideoTimeline, t: number): number {
  for (let i = timeline.scenes.length - 1; i >= 0; i--) {
    if (t >= timeline.scenes[i].start) return i;
  }
  return 0;
}

export function renderTimelineFrame(
  ctx: CanvasRenderingContext2D,
  timeline: VideoTimeline,
  t: number,
  pixelWidth: number
): void {
  setDesign(timeline.orientation);
  const framed = timeline.visualStyle === 'pizarra';
  const s = pixelWidth / DESIGN_W;
  ctx.setTransform(s, 0, 0, s, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  drawBackground(ctx, timeline.visualStyle);

  if (!timeline.scenes.length) {
    if (framed) drawBoardFrame(ctx);
    return;
  }
  const sc = timeline.scenes[findSceneAt(timeline, t)];
  const rel = clamp(t - sc.start, 0, sc.duration);
  const fadeWindow = sc.isLast ? 1 : FADE_OUT_SEC;
  const alpha = clamp((sc.duration - rel) / fadeWindow);
  ctx.save();
  ctx.globalAlpha = alpha;
  let zoom: number;
  if (sc.camera) {
    const cam = cameraAt(sc.camera, rel);
    zoom = cam.z * (1 + 0.02 * easeInOut(clamp(rel / sc.duration)));
    const hw = DESIGN_W / (2 * zoom);
    const hh = DESIGN_H / (2 * zoom);
    ctx.translate(DESIGN_W / 2, DESIGN_H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-clamp(cam.cx, hw, DESIGN_W - hw), -clamp(cam.cy, hh, DESIGN_H - hh));
  } else {
    zoom = 1 + 0.035 * easeInOut(clamp(rel / sc.duration));
    ctx.translate(DESIGN_W / 2, DESIGN_H * 0.52);
    ctx.scale(zoom, zoom);
    ctx.translate(-DESIGN_W / 2, -DESIGN_H * 0.52);
  }

  if (sc.plate) ctx.drawImage(sc.plate, 0, 0, DESIGN_W, DESIGN_H);
  for (const item of sc.items) {
    if (rel < item.start) continue;
    const p = clamp((rel - item.start) / Math.max(0.001, item.end - item.start));
    if (item.kind === 'stroke') drawStroke(ctx, item, p, rel);
    else if (item.kind === 'text') drawText(ctx, item, p);
    else if (sc.motion) drawMotionItem(ctx, item, p);
    else drawImageItem(ctx, item, p, s * zoom);
  }

  if (alpha > 0.6 && !sc.motion) {
    const pen = penState(sc.items, rel);
    if (pen) drawMarker(ctx, pen.pos, pen.color);
  }
  ctx.restore();

  if (timeline.showSubtitles) {
    const chunk = sc.subtitles.find((c) => rel >= c.start && rel < c.end);
    if (chunk) {
      const a = clamp(Math.min((rel - chunk.start) / 0.2, (chunk.end - rel) / 0.2)) * alpha;
      drawSubtitle(ctx, chunk.text, a);
    }
  }

  if (framed) drawBoardFrame(ctx);
}
