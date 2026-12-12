import { CriticalAnalysis, Flashcard } from '../types';
import { WHITEBOARD_COLORS } from './palettes';
import { wrapSvgTextLines } from './visualLayout';

export type WhiteboardBoardKind = 'flashcards' | 'actionplan' | 'critique';

export interface WhiteboardBoxSpec {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  highlightColor?: string;
  markerTag?: string;
  title: string;
  subtitle?: string;
  lines: string[];
  badgeText?: string;
  accentFooter?: string;
}

export interface WhiteboardArrowSpec {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  label?: string;
}

export interface WhiteboardBoardLayout {
  kind: WhiteboardBoardKind;
  width: number;
  height: number;
  headerKicker: string;
  titleLines: string[];
  subtitleLine: string;
  highlightBanner?: {
    label: string;
    lines: string[];
    x: number;
    y: number;
    width: number;
    height: number;
  };
  boxes: WhiteboardBoxSpec[];
  arrows: WhiteboardArrowSpec[];
  footerNote: string;
}

export function buildFlashcardsBoardLayout(
  title: string,
  cards: Flashcard[],
  revealAnswers = true
): WhiteboardBoardLayout {
  const visible = cards.slice(0, 6);
  const cols = visible.length <= 2 ? visible.length || 1 : visible.length <= 4 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(visible.length / cols));
  const marginX = 48;
  const gapX = 24;
  const gapY = 24;
  const startY = 148;
  const availW = 1280 - marginX * 2;
  const availH = 770 - startY;
  const boxW = Math.floor((availW - gapX * (cols - 1)) / cols);
  const boxH = Math.floor((availH - gapY * (rows - 1)) / rows);

  const accents = [
    { stroke: WHITEBOARD_COLORS.ink, highlight: WHITEBOARD_COLORS.blueTint },
    { stroke: WHITEBOARD_COLORS.green, highlight: WHITEBOARD_COLORS.greenTint },
    { stroke: WHITEBOARD_COLORS.orange, highlight: WHITEBOARD_COLORS.orangeTint },
    { stroke: WHITEBOARD_COLORS.ink, highlight: WHITEBOARD_COLORS.yellowHighlight },
  ];

  const boxes: WhiteboardBoxSpec[] = visible.map((card, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = marginX + col * (boxW + gapX);
    const y = startY + row * (boxH + gapY);
    const palette = accents[idx % accents.length];
    const maxChars = Math.max(24, Math.floor((boxW - 48) / 7.1));
    const aLines = revealAnswers
      ? wrapSvgTextLines(`→ ${card.back}`, maxChars, 3)
      : ['[Respuesta oculta para repaso activo]'];

    return {
      id: card.id,
      x,
      y,
      width: boxW,
      height: boxH,
      strokeColor: card.mastered ? WHITEBOARD_COLORS.green : palette.stroke,
      highlightColor: card.mastered ? WHITEBOARD_COLORS.greenTint : palette.highlight,
      markerTag: `${String(idx + 1).padStart(2, '0')} · ${card.tag}`,
      title: card.front,
      lines: aLines,
      badgeText: card.mastered ? '✓ Dominada' : 'Por repasar',
    };
  });

  const masteredCount = cards.filter((c) => c.mastered).length;
  return {
    kind: 'flashcards',
    width: 1280,
    height: 820,
    headerKicker: 'WHITEBOARD LEARNING · TARJETAS DE RECUPERACIÓN ACTIVA',
    titleLines: wrapSvgTextLines(title || 'Mazo de Flashcards', 68, 1),
    subtitleLine: `${cards.length} tarjetas totales · ${masteredCount} dominadas · Trazos listos para repaso e impresión`,
    boxes,
    arrows: [],
    footerNote: 'Síntesis basada en el material disponible; no sustituye la obra.',
  };
}

function cleanBoardTopic(rawTitle: string): string {
  return (rawTitle || '')
    .replace(/^Evaluación Crítica,\s*Comparativa y\s*/i, '')
    .trim();
}

export function buildActionPlanBoardLayout(
  analysis: CriticalAnalysis
): WhiteboardBoardLayout {
  const steps = analysis.actionPlan.steps.slice(0, 4);
  const marginX = 48;
  const gapX = 28;
  const topBandY = 124;
  const topBandH = 68;
  const stepsY = 216;
  const cols = Math.min(2, Math.max(1, steps.length));
  const rows = Math.max(1, Math.ceil(steps.length / 2));
  const boxW = cols === 1 ? 1184 : Math.floor((1184 - gapX) / 2);
  const boxH = rows === 1 ? 390 : 206;
  const gapY = 22;

  const boxes: WhiteboardBoxSpec[] = steps.map((step, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = marginX + col * (boxW + gapX);
    const y = stepsY + row * (boxH + gapY);
    const isAuthor = step.origin === 'autor_en_texto';
    const maxChars = Math.max(38, Math.floor((boxW - 44) / 6.7));
    const actionLines = wrapSvgTextLines(step.action, maxChars, 2);
    const outcomeLines = wrapSvgTextLines(`Resultado: ${step.expectedOutcome}`, maxChars, 1);

    return {
      id: step.id,
      x,
      y,
      width: boxW,
      height: boxH,
      strokeColor: isAuthor ? WHITEBOARD_COLORS.ink : WHITEBOARD_COLORS.green,
      highlightColor: isAuthor ? WHITEBOARD_COLORS.yellowHighlight : WHITEBOARD_COLORS.greenTint,
      markerTag: `PASO ${String(step.stepNumber).padStart(2, '0')} · ${
        isAuthor ? 'En el texto' : 'Propuesta aplicada'
      }`,
      title: step.title,
      lines: [...actionLines, ...outcomeLines],
      accentFooter: `Métrica: ${step.indicator}`,
    };
  });

  const arrows: WhiteboardArrowSpec[] = [];
  if (steps.length >= 2) {
    arrows.push({
      id: 'ap-arr-1',
      x1: marginX + boxW + 2,
      y1: stepsY + boxH / 2,
      x2: marginX + boxW + gapX - 4,
      y2: stepsY + boxH / 2,
      color: WHITEBOARD_COLORS.ink,
    });
  }
  if (steps.length >= 3) {
    arrows.push({
      id: 'ap-arr-2',
      x1: marginX + boxW + boxW / 2,
      y1: stepsY + boxH + 2,
      x2: marginX + boxW / 2,
      y2: stepsY + boxH + gapY - 4,
      color: WHITEBOARD_COLORS.orange,
    });
  }
  if (steps.length >= 4) {
    arrows.push({
      id: 'ap-arr-3',
      x1: marginX + boxW + 2,
      y1: stepsY + boxH + gapY + boxH / 2,
      x2: marginX + boxW + gapX - 4,
      y2: stepsY + boxH + gapY + boxH / 2,
      color: WHITEBOARD_COLORS.green,
    });
  }

  const completed = analysis.checklist.filter((c) => c.checked).length;
  const checklistPreview = analysis.checklist
    .slice(0, 2)
    .map((c) => `${c.checked ? '☑' : '☐'} ${c.item}`);

  boxes.push({
    id: 'ap-checklist-summary',
    x: marginX,
    y: 668,
    width: 1184,
    height: 110,
    strokeColor: WHITEBOARD_COLORS.orange,
    highlightColor: WHITEBOARD_COLORS.orangeTint,
    markerTag: `CHECKLIST OPERATIVO · ${completed}/${analysis.checklist.length} COMPLETADOS`,
    title: analysis.onePager.firstStepToday || 'Primer paso inmediato',
    lines: checklistPreview,
  });

  const cleanTopic = cleanBoardTopic(analysis.title);
  return {
    kind: 'actionplan',
    width: 1280,
    height: 820,
    headerKicker: 'WHITEBOARD LEARNING · PLAN DE ACCIÓN Y MÉTRICAS',
    titleLines: wrapSvgTextLines(
      cleanTopic ? `Plan de Acción: ${cleanTopic}` : 'Plan de Acción y Métricas',
      68,
      1
    ),
    subtitleLine: `Objetivos verificables, secuencia de ejecución e indicadores de logro`,
    highlightBanner: {
      label: 'Objetivo:',
      lines: wrapSvgTextLines(analysis.actionPlan.purpose, 118, 2),
      x: marginX,
      y: topBandY,
      width: 1184,
      height: topBandH,
    },
    boxes,
    arrows,
    footerNote: 'Síntesis basada en el material disponible; no sustituye la obra.',
  };
}

export function buildCritiqueBoardLayout(
  analysis: CriticalAnalysis
): WhiteboardBoardLayout {
  const marginX = 48;
  const gapX = 28;
  const boxW = Math.floor((1184 - gapX) / 2);
  const topY = 124;
  const topH = 82;
  const q1Y = 230;
  const qH = 256;
  const q2Y = q1Y + qH + 22;

  const diagnosticItems = [
    `Claridad: ${analysis.critique.thesisClarity}`,
    `Consistencia: ${analysis.critique.logicalConsistency}`,
  ];

  const boxes: WhiteboardBoxSpec[] = [
    {
      id: 'cr-strengths',
      x: marginX,
      y: q1Y,
      width: boxW,
      height: qH,
      strokeColor: WHITEBOARD_COLORS.green,
      highlightColor: WHITEBOARD_COLORS.greenTint,
      markerTag: '+ FORTALEZAS ARGUMENTALES',
      title: 'Lo que está sólidamente respaldado',
      lines: (analysis.critique.strengths.length > 0
        ? analysis.critique.strengths
        : ['Claridad expositiva sobre los mecanismos centrales.']
      )
        .slice(0, 4)
        .flatMap((s) => wrapSvgTextLines(`+ ${s}`, 66, 2)),
    },
    {
      id: 'cr-weaknesses',
      x: marginX + boxW + gapX,
      y: q1Y,
      width: boxW,
      height: qH,
      strokeColor: WHITEBOARD_COLORS.orange,
      highlightColor: WHITEBOARD_COLORS.orangeTint,
      markerTag: '! DEBILIDADES Y LÍMITES',
      title: 'Vacíos o alcances acotados',
      lines: (analysis.critique.weaknesses.length > 0
        ? analysis.critique.weaknesses
        : ['Requiere contraste adicional con casos disciplinares.']
      )
        .slice(0, 4)
        .flatMap((w) => wrapSvgTextLines(`! ${w}`, 66, 2)),
    },
    {
      id: 'cr-assumptions',
      x: marginX,
      y: q2Y,
      width: boxW,
      height: qH,
      strokeColor: WHITEBOARD_COLORS.ink,
      highlightColor: WHITEBOARD_COLORS.blueTint,
      markerTag: '~ SUPUESTOS IMPLÍCITOS',
      title: 'Condiciones asumidas por la obra',
      lines: (analysis.critique.implicitAssumptions.length > 0
        ? analysis.critique.implicitAssumptions
        : ['Presupone contexto base de aplicación sin detallar restricciones.']
      )
        .slice(0, 4)
        .flatMap((a) => wrapSvgTextLines(`• ${a}`, 66, 2)),
    },
    {
      id: 'cr-questions',
      x: marginX + boxW + gapX,
      y: q2Y,
      width: boxW,
      height: qH,
      strokeColor: WHITEBOARD_COLORS.yellow,
      highlightColor: WHITEBOARD_COLORS.yellowHighlight,
      markerTag: '? PREGUNTAS Y CONTRAPESOS',
      title: 'Perspectivas omitidas y debate abierto',
      lines: (analysis.critique.omittedPerspectives.length > 0
        ? analysis.critique.omittedPerspectives
        : ['¿Cómo varía el resultado en contextos con restricciones de tiempo o recursos?']
      )
        .slice(0, 4)
        .flatMap((q) => wrapSvgTextLines(`? ${q}`, 66, 2)),
    },
  ];

  const cleanTopic = cleanBoardTopic(analysis.title);
  return {
    kind: 'critique',
    width: 1280,
    height: 820,
    headerKicker: 'WHITEBOARD LEARNING · LECTURA CRÍTICA ANOTADA',
    titleLines: wrapSvgTextLines(
      cleanTopic ? `Crítica y Preguntas: ${cleanTopic}` : 'Crítica, Supuestos y Preguntas',
      68,
      1
    ),
    subtitleLine: 'Evaluación en pizarra de fortalezas, límites, supuestos y preguntas abiertas',
    highlightBanner: {
      label: 'Diagnóstico:',
      lines: diagnosticItems.map((d) => wrapSvgTextLines(d, 124, 1)[0] ?? d),
      x: marginX,
      y: topY,
      width: 1184,
      height: topH,
    },
    boxes,
    arrows: [],
    footerNote: 'Síntesis basada en el material disponible; no sustituye la obra.',
  };
}
