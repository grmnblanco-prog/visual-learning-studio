import { Infographic, InfographicBlock, Sketchnote, SketchnoteBlock } from '../types';

export function wrapSvgTextLines(
  text: string,
  maxCharsPerLine: number,
  maxLines = 4
): string[] {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const limit = Math.max(8, Math.floor(maxCharsPerLine));
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (word.length > limit) {
      if (current) {
        lines.push(current);
        current = '';
        if (lines.length >= maxLines) break;
      }
      let remaining = word;
      while (remaining.length > limit && lines.length < maxLines) {
        lines.push(remaining.slice(0, limit - 1) + '-');
        remaining = remaining.slice(limit - 1);
      }
      current = remaining;
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines) {
    const joined = lines.join(' ');
    if (joined.length + 3 < cleaned.length) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] =
        last.length > limit - 2 ? `${last.slice(0, Math.max(4, limit - 3))}…` : `${last}…`;
    }
  }

  return lines;
}

export interface EditorialCardSpec {
  id: string;
  index: number;
  title: string;
  markerText: string;
  markerColor: string;
  strokeColor: string;
  tiltDeg: number;
  x: number;
  y: number;
  width: number;
  height: number;
  icon: SketchnoteBlock['icon'];
  highlight?: string;
  bullets: Array<{ marker: 'dot' | 'check' | 'num' | 'arrow'; label: string; text: string }>;
  keywords: string[];
  doodlePlacement: 'right' | 'bottom-right';
}

export interface EditorialConnectorSpec {
  id: string;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  label: string;
  labelX: number;
  labelY: number;
}

export interface EditorialSketchnoteLayout {
  width: number;
  height: number;
  titleLines: string[];
  titleHighlightWidth: number;
  subtitleLines: string[];
  centralIdeaLines: string[];
  cards: EditorialCardSpec[];
  connectors: EditorialConnectorSpec[];
  conclusionTitle: string;
  conclusionLines: string[];
  takeaways: string[];
}

export function extractBlockBullets(
  block: SketchnoteBlock,
  useCheckmarks: boolean,
  useNumbered: boolean
): EditorialCardSpec['bullets'] {
  const rawParts = (block.summary || '')
    .split(/(?:\n|•|;|\.(?=\s+[A-ZÁÉÍÓÚÑ0-9]))/)
    .map((part) => part.trim().replace(/^[•\-–\d.)\s]+/, '').trim())
    .filter((part) => part.length > 0);

  const pieces =
    rawParts.length >= 2
      ? rawParts.slice(0, 4)
      : (block.summary || '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 4)
          .slice(0, 3);

  const fallbackPieces =
    pieces.length > 0 ? pieces : block.summary ? [block.summary.trim()] : [];

  return fallbackPieces.map((text, idx) => ({
    marker: useCheckmarks ? 'check' : useNumbered ? 'num' : 'dot',
    label: String(idx + 1),
    text,
  }));
}

const LIGHT_MARKER_SWATCHES = [
  { fill: '#DBEAFE', stroke: '#1E3A5F' },
  { fill: '#DCFCE7', stroke: '#15803D' },
  { fill: '#FFEDD5', stroke: '#EA580C' },
  { fill: '#FEF08A', stroke: '#CA8A04' },
  { fill: '#DBEAFE', stroke: '#1D3557' },
  { fill: '#DCFCE7', stroke: '#166534' },
];

const DARK_MARKER_SWATCHES = [
  { fill: '#1E3A5F', stroke: '#60A5FA' },
  { fill: '#14433B', stroke: '#4ADE80' },
  { fill: '#4A2C16', stroke: '#FB923C' },
  { fill: '#423610', stroke: '#FACC15' },
  { fill: '#1E3A5F', stroke: '#93C5FD' },
  { fill: '#14433B', stroke: '#34D399' },
];

export function computeEditorialSketchnoteLayout(
  sketch: Sketchnote,
  isDarkPaper = false
): EditorialSketchnoteLayout {
  const width = 1280;
  const height = 820;
  const swatches = isDarkPaper ? DARK_MARKER_SWATCHES : LIGHT_MARKER_SWATCHES;

  const blocks = sketch.blocks ?? [];
  const mainBlocks = blocks.length > 6 ? blocks.slice(0, 6) : blocks;
  const extraConclusionBlock = blocks.length > 6 ? blocks[6] : null;

  const titleLines = wrapSvgTextLines(sketch.title || 'Apuntes Visuales', 42, 2);
  const longestTitleLen = titleLines.reduce((m, l) => Math.max(m, l.length), 10);
  const titleFontStep = titleLines.length > 1 ? 13.5 : 15;
  const titleHighlightWidth = Math.min(590, Math.max(240, longestTitleLen * titleFontStep + 38));
  const subtitleLines = wrapSvgTextLines(sketch.subtitle || '', 64, 1);

  const inferredCentralIdea =
    sketch.centralIdea?.trim() ||
    mainBlocks
      .map((b) => b.highlight?.trim())
      .filter((h): h is string => Boolean(h))
      .slice(0, 2)
      .join(' · ') ||
    sketch.subtitle ||
    'Síntesis estructurada de los conceptos fundamentales y su aplicación práctica.';

  const centralIdeaLines = wrapSvgTextLines(inferredCentralIdea, 52, 3);

  const count = mainBlocks.length;
  const row1Count = count <= 2 ? count : count <= 4 ? 2 : 3;
  const row2Count = Math.max(0, count - row1Count);

  const marginX = 48;
  const usableWidth = width - marginX * 2; // 1184
  const gapX = 28;
  const hasTwoTitleLines = titleLines.length > 1;
  const row1Y = hasTwoTitleLines ? 170 : 160;
  const row1H = row2Count > 0 ? (hasTwoTitleLines ? 212 : 220) : 464;
  const row2Y = 422;
  const row2H = 212;

  const getRowWidths = (n: number, rowIndex: number): number[] => {
    if (n <= 0) return [];
    if (n === 1) return [usableWidth];
    if (n === 2) {
      return rowIndex === 0
        ? [Math.round(usableWidth * 0.46), usableWidth - gapX - Math.round(usableWidth * 0.46)]
        : [Math.round(usableWidth * 0.52), usableWidth - gapX - Math.round(usableWidth * 0.52)];
    }
    const avail = usableWidth - gapX * 2;
    if (rowIndex === 0) {
      const w1 = Math.round(avail * 0.3);
      const w2 = Math.round(avail * 0.41);
      const w3 = avail - w1 - w2;
      return [w1, w2, w3];
    }
    const w1 = Math.round(avail * 0.32);
    const w2 = Math.round(avail * 0.36);
    const w3 = avail - w1 - w2;
    return [w1, w2, w3];
  };

  const r1Widths = getRowWidths(row1Count, 0);
  const r2Widths = getRowWidths(row2Count, 1);

  const cards: EditorialCardSpec[] = [];

  mainBlocks.forEach((blk, idx) => {
    const isRow1 = idx < row1Count;
    const colIdx = isRow1 ? idx : idx - row1Count;
    const widths = isRow1 ? r1Widths : r2Widths;
    const x =
      marginX +
      widths.slice(0, colIdx).reduce((acc, val) => acc + val + gapX, 0);
    const y = isRow1 ? row1Y : row2Y;
    const w = widths[colIdx] ?? 360;
    const h = isRow1 ? row1H : row2H;

    const sw = swatches[idx % swatches.length];
    const normalizedTitle = blk.title.replace(/^\d+\.\s*/, '').trim();
    const markerText = `${idx + 1}. ${normalizedTitle}`;
    const useCheckmarks = idx % 3 === 2 || blk.icon === 'check';
    const useNumbered = idx === 2 && !useCheckmarks;

    cards.push({
      id: blk.id,
      index: idx,
      title: blk.title,
      markerText,
      markerColor: sw.fill,
      strokeColor: blk.color || sw.stroke,
      tiltDeg: idx % 2 === 0 ? -0.6 : 0.5,
      x,
      y,
      width: w,
      height: h,
      icon: blk.icon,
      highlight: blk.highlight?.trim() || undefined,
      bullets: extractBlockBullets(blk, useCheckmarks, useNumbered),
      keywords: (blk.keywords || []).slice(0, 3),
      doodlePlacement: w >= 420 ? 'right' : 'bottom-right',
    });
  });

  const cardById = new Map(cards.map((c) => [c.id, c]));
  const connectors: EditorialConnectorSpec[] = [];

  (sketch.connectors || []).forEach((conn) => {
    const from = cardById.get(conn.fromBlockId);
    const to = cardById.get(conn.toBlockId);
    if (!from || !to) return;

    const sameRow = Math.abs(from.y - to.y) < 80;
    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    let cx: number;
    let cy: number;
    let labelX: number;
    let labelY: number;

    if (sameRow && to.x > from.x) {
      x1 = from.x + from.width - 22;
      y1 = from.y - 2;
      x2 = to.x + 8;
      y2 = to.y - 2;
      cx = (x1 + x2) / 2;
      cy = from.y - 34;
      labelX = cx;
      labelY = cy + 6;
    } else if (sameRow && to.x < from.x) {
      x1 = from.x + 12;
      y1 = from.y - 2;
      x2 = to.x + to.width - 18;
      y2 = to.y - 2;
      cx = (x1 + x2) / 2;
      cy = from.y - 34;
      labelX = cx;
      labelY = cy + 6;
    } else {
      x1 = from.x + from.width * 0.5;
      y1 = from.y + from.height + 2;
      x2 = to.x + to.width * 0.5;
      y2 = to.y - 4;
      cx = (x1 + x2) / 2 + 12;
      cy = (y1 + y2) / 2;
      labelX = (x1 + 2 * cx + x2) / 4;
      labelY = (y1 + 2 * cy + y2) / 4 - 8;
    }

    connectors.push({
      id: conn.id,
      x1,
      y1,
      cx,
      cy,
      x2,
      y2,
      label: conn.label || '',
      labelX,
      labelY,
    });
  });

  const lastBlock = mainBlocks[mainBlocks.length - 1];
  const lastClauses = (lastBlock?.summary || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join('. ');

  const conclusionSource = extraConclusionBlock
    ? `${extraConclusionBlock.title}: ${extraConclusionBlock.summary.replace(/;\s*/g, ' · ')}`
    : lastBlock?.highlight
    ? `${lastBlock.highlight}. ${lastClauses}${lastClauses.endsWith('.') ? '' : '.'}`
    : sketch.subtitle || 'Conecta estos principios en ciclos cortos de práctica deliberada.';

  const conclusionTitle = extraConclusionBlock
    ? `${mainBlocks.length + 1}. ${extraConclusionBlock.title.replace(/^\d+\.\s*/, '')}`
    : `${mainBlocks.length + 1}. Conclusión`;

  const conclusionLines = wrapSvgTextLines(conclusionSource, 50, 3);

  const explicitTakeaways = (sketch.takeaways || []).map((t) => t.trim()).filter(Boolean);
  const derivedTakeaways =
    explicitTakeaways.length > 0
      ? explicitTakeaways.slice(0, 3)
      : mainBlocks
          .map((b) =>
            b.highlight
              ? `${b.title.replace(/^\d+\.\s*/, '')}: ${b.highlight}`
              : b.summary.split('.')[0]?.trim() || ''
          )
          .filter(Boolean)
          .slice(0, 3);

  return {
    width,
    height,
    titleLines,
    titleHighlightWidth,
    subtitleLines,
    centralIdeaLines,
    cards,
    connectors,
    conclusionTitle,
    conclusionLines,
    takeaways: derivedTakeaways,
  };
}

export interface InfographicBlockSlot {
  block: InfographicBlock;
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  accentIndex: number;
  roleTag?: string;
}

export interface InfographicLayoutGeometry {
  width: number;
  height: number;
  headerHeight: number;
  slots: InfographicBlockSlot[];
  spineLines: Array<{ x1: number; y1: number; x2: number; y2: number; arrow?: boolean }>;
}

export function computeInfographicLayout(infographic: Infographic): InfographicLayoutGeometry {
  const width = 900;
  const height = 1120;
  const headerHeight = 176;
  const blocks = (infographic.blocks || []).slice(0, 6);
  const structure = infographic.structure;
  const slots: InfographicBlockSlot[] = [];
  const spineLines: InfographicLayoutGeometry['spineLines'] = [];

  if (structure === 'comparativa' || structure === 'causa_efecto') {
    const colW = 374;
    const gapX = 44;
    const leftX = 54;
    const rightX = leftX + colW + gapX;
    const rows = Math.ceil(blocks.length / 2);
    const availH = 780;
    const rowGap = 24;
    const cardH = Math.min(240, Math.floor((availH - rowGap * Math.max(0, rows - 1)) / Math.max(1, rows)));

    blocks.forEach((block, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = col === 0 ? leftX : rightX;
      const y = 244 + row * (cardH + rowGap);
      slots.push({
        block,
        index: idx,
        x,
        y,
        width: colW,
        height: cardH,
        accentIndex: col === 0 ? 0 : 1,
        roleTag:
          structure === 'comparativa'
            ? col === 0
              ? 'COLUMNA A'
              : 'COLUMNA B'
            : col === 0
            ? 'CAUSA'
            : 'EFECTO',
      });

      if (structure === 'causa_efecto' && col === 0 && idx + 1 < blocks.length) {
        spineLines.push({
          x1: leftX + colW + 4,
          y1: y + cardH / 2,
          x2: rightX - 6,
          y2: y + cardH / 2,
          arrow: true,
        });
      }
    });

    if (structure === 'comparativa' && blocks.length > 0) {
      spineLines.push({
        x1: leftX + colW + gapX / 2,
        y1: 210,
        x2: leftX + colW + gapX / 2,
        y2: 244 + rows * (cardH + rowGap) - rowGap,
      });
    }

    return { width, height, headerHeight, slots, spineLines };
  }

  if (structure === 'estadistica') {
    if (blocks.length > 0) {
      slots.push({
        block: blocks[0],
        index: 0,
        x: 54,
        y: 204,
        width: 792,
        height: 184,
        accentIndex: 0,
        roleTag: 'INDICADOR CLAVE',
      });
    }
    const rest = blocks.slice(1);
    const cols = 2;
    const colW = 382;
    const gapX = 28;
    const rows = Math.ceil(rest.length / cols);
    const cardH = rows <= 2 ? 240 : 185;
    rest.forEach((block, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      slots.push({
        block,
        index: i + 1,
        x: 54 + col * (colW + gapX),
        y: 414 + row * (cardH + 22),
        width: colW,
        height: cardH,
        accentIndex: (i + 1) % 4,
      });
    });
    return { width, height, headerHeight, slots, spineLines };
  }

  if (structure === 'jerarquica') {
    if (blocks.length > 0) {
      slots.push({
        block: blocks[0],
        index: 0,
        x: 110,
        y: 204,
        width: 680,
        height: 158,
        accentIndex: 0,
        roleTag: 'NIVEL BASE',
      });
    }
    const tier2 = blocks.slice(1, 3);
    tier2.forEach((block, i) => {
      const x = 54 + i * 410;
      const y = 414;
      slots.push({
        block,
        index: i + 1,
        x,
        y,
        width: 382,
        height: 228,
        accentIndex: (i + 1) % 4,
        roleTag: 'PILAR',
      });
      spineLines.push({
        x1: 450,
        y1: 362,
        x2: x + 191,
        y2: y - 4,
        arrow: true,
      });
    });

    const tier3 = blocks.slice(3, 6);
    const t3Count = tier3.length;
    if (t3Count > 0) {
      const gap = 20;
      const t3W = Math.floor((792 - gap * (t3Count - 1)) / t3Count);
      tier3.forEach((block, i) => {
        const x = 54 + i * (t3W + gap);
        const y = 690;
        slots.push({
          block,
          index: i + 3,
          x,
          y,
          width: t3W,
          height: 280,
          accentIndex: (i + 2) % 4,
          roleTag: 'APLICACIÓN',
        });
        const parentX = tier2.length > 0 ? 54 + (i % tier2.length) * 410 + 191 : 450;
        const parentY = tier2.length > 0 ? 642 : 362;
        spineLines.push({
          x1: parentX,
          y1: parentY,
          x2: x + t3W / 2,
          y2: y - 4,
          arrow: true,
        });
      });
    }
    return { width, height, headerHeight, slots, spineLines };
  }

  if (structure === 'cronologica') {
    const axisX = 450;
    const count = Math.max(1, blocks.length);
    const cardH = Math.min(180, Math.floor((800 - (count - 1) * 16) / count));
    blocks.forEach((block, idx) => {
      const isLeft = idx % 2 === 0;
      const y = 204 + idx * (cardH + 16);
      const cardW = 368;
      const x = isLeft ? 54 : 478;
      slots.push({
        block,
        index: idx,
        x,
        y,
        width: cardW,
        height: cardH,
        accentIndex: idx % 4,
      });
      spineLines.push({
        x1: axisX,
        y1: y + cardH / 2,
        x2: isLeft ? x + cardW : x,
        y2: y + cardH / 2,
      });
    });
    if (blocks.length > 1) {
      spineLines.unshift({
        x1: axisX,
        y1: 214,
        x2: axisX,
        y2: 204 + (blocks.length - 1) * (cardH + 16) + cardH / 2,
      });
    }
    return { width, height, headerHeight, slots, spineLines };
  }

  // Default: 'procesos'
  const count = Math.max(1, blocks.length);
  const gapY = 20;
  const availH = 820;
  const cardH = Math.min(176, Math.floor((availH - gapY * (count - 1)) / count));
  blocks.forEach((block, idx) => {
    const y = 204 + idx * (cardH + gapY);
    slots.push({
      block,
      index: idx,
      x: 122,
      y,
      width: 724,
      height: cardH,
      accentIndex: idx % 4,
    });
    if (idx < blocks.length - 1) {
      spineLines.push({
        x1: 82,
        y1: y + cardH / 2 + 22,
        x2: 82,
        y2: y + cardH + gapY + cardH / 2 - 22,
        arrow: true,
      });
    }
  });

  return { width, height, headerHeight, slots, spineLines };
}
