import {
  Assessment,
  Carousel,
  CriticalAnalysis,
  EvidenceLevel,
  Infographic,
  KnowledgeGraph,
  KnowledgeOrigin,
  MindMap,
  Presentation,
  Sketchnote,
  Source,
  Storyboard,
  StudyManual,
} from '../types';

export const EVIDENCE_LEVEL_META: Record<
  EvidenceLevel,
  { label: string; shortLabel: string; description: string; toneClass: string }
> = {
  en_el_texto: {
    label: 'En el texto',
    shortLabel: 'En el texto',
    description: 'Afirmación respaldada directamente por fragmentos cargados.',
    toneClass: 'text-emerald-700 dark:text-emerald-300',
  },
  interpretacion: {
    label: 'Interpretación',
    shortLabel: 'Interpretación',
    description: 'Lectura o conexión pedagógica razonada derivada del texto.',
    toneClass: 'text-blue-700 dark:text-blue-300',
  },
  contexto_externo: {
    label: 'Contexto externo',
    shortLabel: 'Contexto externo',
    description: 'Marco conceptual externo al material provisto para situar la idea.',
    toneClass: 'text-indigo-700 dark:text-indigo-300',
  },
  no_verificable: {
    label: 'No verificable',
    shortLabel: 'No verificable',
    description: 'Dato o pregunta abierta que no puede confirmarse con el material disponible.',
    toneClass: 'text-amber-700 dark:text-amber-300',
  },
};

export function resolveEvidenceLevel(
  origin: KnowledgeOrigin,
  explicit?: EvidenceLevel
): EvidenceLevel {
  if (explicit) return explicit;
  return origin === 'inferencia_ia' ? 'interpretacion' : 'en_el_texto';
}

export interface CoverageReport {
  totalSources: number;
  totalWords: number;
  totalSegments: number;
  distinctWorks: string[];
  hasMultiWork: boolean;
  coverOnlyCount: number;
  partialCount: number;
  fullCount: number;
  statusLabel: 'Cobertura sólida' | 'Cobertura parcial' | 'Solo portada / referencia' | 'Sin fuentes';
  scopeWarning: string;
}

export function computeCoverageReport(
  sources: Source[],
  knowledge: KnowledgeGraph | null
): CoverageReport {
  if (sources.length === 0) {
    return {
      totalSources: 0,
      totalWords: 0,
      totalSegments: 0,
      distinctWorks: [],
      hasMultiWork: false,
      coverOnlyCount: 0,
      partialCount: 0,
      fullCount: 0,
      statusLabel: 'Sin fuentes',
      scopeWarning: 'Aún no hay fuentes cargadas para delimitar cobertura.',
    };
  }

  let totalWords = 0;
  let totalSegments = 0;
  let coverOnlyCount = 0;
  let partialCount = 0;
  let fullCount = 0;
  const worksSet = new Set<string>();

  for (const src of sources) {
    totalWords += src.metadata.wordCount || 0;
    totalSegments += src.segments.length || 0;
    worksSet.add((src.workLabel || src.title).trim());

    if (src.sourceRole === 'portada_bibliografica' || src.metadata.bibliographicInfo?.isBookCover) {
      coverOnlyCount += 1;
    } else if (src.sourceRole === 'fragmento_parcial' || (src.metadata.wordCount || 0) < 160) {
      partialCount += 1;
    } else {
      fullCount += 1;
    }
  }

  const distinctWorks = Array.from(worksSet);
  const hasMultiWork = distinctWorks.length > 1;

  let statusLabel: CoverageReport['statusLabel'] = 'Cobertura sólida';
  let scopeWarning =
    'Síntesis basada en el material disponible en las fuentes cargadas; no sustituye la lectura íntegra de las obras.';

  if (coverOnlyCount === sources.length) {
    statusLabel = 'Solo portada / referencia';
    scopeWarning =
      'Solo se dispone de portada o datos bibliográficos: no es posible extraer ni atribuir capítulos completos sin adjuntar el texto.';
  } else if (coverOnlyCount > 0 || partialCount > 0 || totalWords < 220) {
    statusLabel = 'Cobertura parcial';
    scopeWarning =
      knowledge?.masterSheet?.coverageScope.missingOrUnavailable ||
      'El análisis refleja fragmentos o extractos disponibles; algunas secciones o capítulos completos pueden faltar.';
  }

  return {
    totalSources: sources.length,
    totalWords,
    totalSegments,
    distinctWorks,
    hasMultiWork,
    coverOnlyCount,
    partialCount,
    fullCount,
    statusLabel,
    scopeWarning,
  };
}

export interface QualityAuditCheck {
  id: string;
  label: string;
  status: 'ok' | 'warn';
  detail: string;
}

export interface QualityAuditReport {
  overall: 'Óptimo' | 'Revisar ajustes';
  passedCount: number;
  totalCount: number;
  checks: QualityAuditCheck[];
}

export const SCOPE_FOOTER_DISCLAIMER =
  'Síntesis basada en el material disponible; no sustituye la obra.';

export type AuditableProduction =
  | { kind: 'carousel'; data: Carousel }
  | { kind: 'sketchnote'; data: Sketchnote }
  | { kind: 'infographic'; data: Infographic }
  | { kind: 'mindmap'; data: MindMap }
  | { kind: 'presentation'; data: Presentation }
  | { kind: 'audiovisual'; data: Storyboard }
  | { kind: 'manual'; data: StudyManual }
  | { kind: 'assessment'; data: Assessment }
  | { kind: 'analysis'; data: CriticalAnalysis };

export function auditProductionQuality(
  target: AuditableProduction,
  knowledge: KnowledgeGraph | null
): QualityAuditReport {
  const checks: QualityAuditCheck[] = [];

  if (target.kind === 'sketchnote') {
    const sk = target.data;
    const saturatedBlocks = sk.blocks.filter((b) => b.summary.length > 220 || b.title.length > 52);
    checks.push({
      id: 'sk-saturation',
      label: 'Densidad visual legible',
      status: saturatedBlocks.length === 0 ? 'ok' : 'warn',
      detail:
        saturatedBlocks.length === 0
          ? 'Los bloques mantienen frases breves y escaneables.'
          : `${saturatedBlocks.length} bloque(s) superan la densidad recomendada (220 car.). Resume en viñetas cortas.`,
    });

    const uniqueTitles = new Set(sk.blocks.map((b) => b.title.trim().toLowerCase()));
    checks.push({
      id: 'sk-repetition',
      label: 'Sin repetición de tarjetas',
      status: uniqueTitles.size === sk.blocks.length ? 'ok' : 'warn',
      detail:
        uniqueTitles.size === sk.blocks.length
          ? 'Cada bloque aporta un ángulo distinto.'
          : 'Hay títulos duplicados entre bloques; diferéncialos antes de exportar.',
    });

    checks.push({
      id: 'sk-central',
      label: 'Idea central y takeaways',
      status: sk.centralIdea?.trim() && (sk.takeaways?.length ?? 0) >= 2 ? 'ok' : 'warn',
      detail:
        sk.centralIdea?.trim() && (sk.takeaways?.length ?? 0) >= 2
          ? 'Incluye tesis superior y puntos clave para recordar.'
          : 'Completa la idea central y al menos 2 puntos en Para recordar.',
    });
  } else if (target.kind === 'infographic') {
    const inf = target.data;
    const longBlocks = inf.blocks.filter((b) => b.body.length > 240);
    checks.push({
      id: 'inf-saturation',
      label: 'Concisión por bloque',
      status: longBlocks.length === 0 ? 'ok' : 'warn',
      detail:
        longBlocks.length === 0
          ? 'Todos los bloques respetan un límite cómodo de lectura.'
          : `${longBlocks.length} bloque(s) tienen descripciones extensas (>240 car.).`,
    });
    checks.push({
      id: 'inf-source',
      label: 'Nota de fuente y alcance',
      status: inf.footerSourceNote.trim().length > 8 ? 'ok' : 'warn',
      detail:
        inf.footerSourceNote.trim().length > 8
          ? 'Pie de página trazado con atribución de fuente y alcance.'
          : 'Añade una referencia de fuente en el pie de la infografía.',
    });
  } else if (target.kind === 'carousel') {
    const car = target.data;
    const overloaded = car.slides.filter(
      (s) => s.bullets.length > 5 || s.title.length > 110 || s.subtitle.length > 220
    );
    checks.push({
      id: 'car-density',
      label: 'Carga cognitiva por tarjeta',
      status: overloaded.length === 0 ? 'ok' : 'warn',
      detail:
        overloaded.length === 0
          ? 'Ninguna diapositiva excede el límite de viñetas o extensión.'
          : `${overloaded.length} diapositiva(s) con exceso de texto o más de 5 viñetas.`,
    });
    const hasCoverAndCta =
      car.slides[0]?.role === 'portada' &&
      car.slides[car.slides.length - 1]?.role === 'cta';
    checks.push({
      id: 'car-arc',
      label: 'Arco narrativo Portada → CTA',
      status: hasCoverAndCta ? 'ok' : 'warn',
      detail: hasCoverAndCta
        ? 'Secuencia pedagógica completa desde portada hasta cierre accionable.'
        : 'Verifica que la primera lámina sea portada y la última cierre con acción.',
    });
  } else if (target.kind === 'mindmap') {
    const mm = target.data;
    const weakEdges = mm.edges.filter(
      (e) => !e.label || e.label.trim().length < 2 || e.label.trim() === 'relaciona'
    );
    checks.push({
      id: 'mm-verbs',
      label: 'Conectores conceptuales explícitos',
      status: weakEdges.length === 0 ? 'ok' : 'warn',
      detail:
        weakEdges.length === 0
          ? 'Todas las conexiones indican relación semántica específica.'
          : `${weakEdges.length} conector(es) usan etiquetas genéricas ("relaciona"). Usa verbos precisos.`,
    });
    const connectedIds = new Set(mm.edges.flatMap((e) => [e.sourceId, e.targetId]));
    const orphans = mm.nodes.filter((n) => n.level !== 0 && !connectedIds.has(n.id));
    checks.push({
      id: 'mm-orphans',
      label: 'Integridad jerárquica sin nodos aislados',
      status: orphans.length === 0 ? 'ok' : 'warn',
      detail:
        orphans.length === 0
          ? 'Todos los nodos están conectados a la estructura principal.'
          : `${orphans.length} nodo(s) sin conexión al mapa.`,
    });
  } else if (target.kind === 'presentation') {
    const pres = target.data;
    const missingNotes = pres.slides.filter((s) => !s.speakerNotes.trim());
    checks.push({
      id: 'pres-notes',
      label: 'Notas del presentador',
      status: missingNotes.length === 0 ? 'ok' : 'warn',
      detail:
        missingNotes.length === 0
          ? 'Todas las diapositivas cuentan con guía oral para el expositor.'
          : `${missingNotes.length} diapositiva(s) sin notas del presentador.`,
    });
    const missingCitations = pres.slides.filter(
      (s) => s.layout !== 'titulo' && s.citations.length === 0
    );
    checks.push({
      id: 'pres-citations',
      label: 'Trazabilidad de citas',
      status: missingCitations.length === 0 ? 'ok' : 'warn',
      detail:
        missingCitations.length === 0
          ? 'Las diapositivas de contenido enlazan con sus fuentes.'
          : `${missingCitations.length} diapositiva(s) de contenido sin cita de respaldo.`,
    });
  } else if (target.kind === 'analysis') {
    const an = target.data;
    const hasChecklist = an.checklist.length >= 3;
    checks.push({
      id: 'an-checklist',
      label: 'Criterios verificables en checklist',
      status: hasChecklist ? 'ok' : 'warn',
      detail: hasChecklist
        ? 'Plan acompañado de lista de verificación operativa.'
        : 'Añade al menos 3 criterios comprobables al checklist.',
    });
    const hasOriginSplit = an.actionPlan.steps.some((s) => s.origin === 'recomendacion_analista');
    checks.push({
      id: 'an-separation',
      label: 'Separación autor vs. analista',
      status: an.actionPlan.steps.length > 0 ? 'ok' : 'warn',
      detail: hasOriginSplit
        ? 'Se diferencia explícitamente lo dicho por el autor de las recomendaciones aplicadas.'
        : 'Todas las acciones reflejan pasos atribuidos directamente al texto.',
    });
  } else if (target.kind === 'audiovisual') {
    const sb = target.data;
    const incompleteScenes = sb.scenes.filter(
      (sc) => !sc.narration.trim() || !sc.visualDirection.trim() || !sc.didacticObjective.trim()
    );
    checks.push({
      id: 'av-scenes',
      label: 'Coherencia escena a escena',
      status: sb.scenes.length >= 3 && incompleteScenes.length === 0 ? 'ok' : 'warn',
      detail:
        sb.scenes.length >= 3 && incompleteScenes.length === 0
          ? `${sb.scenes.length} escenas con objetivo didáctico, narración e indicación visual.`
          : 'Completa el objetivo, narración e indicación visual en todas las escenas (mín. 3).',
    });
    const hasHook = sb.script.hook.trim().length > 10;
    checks.push({
      id: 'av-hook',
      label: 'Gancho y guion estructurado',
      status: hasHook && sb.script.fullMarkdown.trim().length > 40 ? 'ok' : 'warn',
      detail: hasHook
        ? 'Incluye gancho inicial y narración coherente con las escenas.'
        : 'Define un gancho de apertura claro antes de exportar.',
    });
  } else if (target.kind === 'manual') {
    const man = target.data;
    checks.push({
      id: 'man-steps',
      label: 'Estructura accionable paso a paso',
      status: man.objectives.length > 0 && man.steps.length >= 2 ? 'ok' : 'warn',
      detail:
        man.objectives.length > 0 && man.steps.length >= 2
          ? `${man.steps.length} pasos claros respaldados por objetivos de aprendizaje.`
          : 'Añade objetivos y al menos 2 pasos instructivos.',
    });
    checks.push({
      id: 'man-glossary',
      label: 'Glosario y solución de problemas',
      status: man.glossary.length > 0 && man.troubleshooting.length > 0 ? 'ok' : 'warn',
      detail:
        man.glossary.length > 0 && man.troubleshooting.length > 0
          ? 'Define términos clave y anticipa errores frecuentes.'
          : 'Incluye glosario y casos de solución de problemas para mayor autonomía.',
    });
  } else if (target.kind === 'assessment') {
    const asmt = target.data;
    const hasExplanations = asmt.questions.every((q) => q.explanation.trim().length > 8);
    checks.push({
      id: 'asmt-feedback',
      label: 'Retroalimentación verificable por pregunta',
      status: asmt.questions.length > 0 && hasExplanations ? 'ok' : 'warn',
      detail:
        asmt.questions.length > 0 && hasExplanations
          ? `${asmt.questions.length} preguntas incluyen explicación o rúbrica guía.`
          : 'Asegura que cada pregunta tenga explicación o criterio de evaluación.',
    });
    checks.push({
      id: 'asmt-cards',
      label: 'Cobertura de flashcards de repaso',
      status: asmt.flashcards.length >= 4 ? 'ok' : 'warn',
      detail:
        asmt.flashcards.length >= 4
          ? `${asmt.flashcards.length} tarjetas listas para práctica de recuperación activa.`
          : 'Agrega al menos 4 flashcards para repaso espaciado.',
    });
  }

  // Global knowledge verification check
  if (knowledge) {
    const unverifiedCount =
      knowledge.claims.filter(
        (c) => resolveEvidenceLevel(c.origin, c.evidenceLevel) === 'no_verificable'
      ).length +
      knowledge.concepts.filter(
        (c) => resolveEvidenceLevel(c.origin, c.evidenceLevel) === 'no_verificable'
      ).length;

    checks.push({
      id: 'kg-grounding',
      label: 'Respaldo frente al Motor de Conocimiento',
      status: unverifiedCount === 0 ? 'ok' : 'warn',
      detail:
        unverifiedCount === 0
          ? `Basado en ${knowledge.concepts.length} conceptos y ${knowledge.claims.length} afirmaciones trazables.`
          : `Hay ${unverifiedCount} elemento(s) marcados como "No verificable" en el Motor de Conocimiento.`,
    });
  }

  const passedCount = checks.filter((c) => c.status === 'ok').length;
  return {
    overall: passedCount === checks.length ? 'Óptimo' : 'Revisar ajustes',
    passedCount,
    totalCount: checks.length,
    checks,
  };
}

export interface ProductionReadingGuide {
  howToRead: string;
  keyIdeas: string[];
  nextStep: string;
  scopeDisclaimer: string;
}

export function buildProductionReadingGuide(params: {
  kindLabel: string;
  title: string;
  keyIdeas: string[];
  nextStep?: string;
}): ProductionReadingGuide {
  const cleaned = params.keyIdeas.map((k) => k.trim()).filter(Boolean).slice(0, 5);
  return {
    howToRead: `Recorre "${params.title}" identificando primero la tesis o nodo central y sigue el flujo numérico o visual de izquierda a derecha antes de bajar al detalle de cada bloque.`,
    keyIdeas:
      cleaned.length > 0
        ? cleaned
        : ['Verifica los conceptos principales en el Motor de Conocimiento.'],
    nextStep:
      params.nextStep ||
      'Contrasta esta síntesis con las citas en fuente directa o conviértela en acciones concretas en la pestaña Análisis y Acción.',
    scopeDisclaimer: SCOPE_FOOTER_DISCLAIMER,
  };
}

export function buildGroundedVisualPrompt(params: {
  title: string;
  kindLabel: string;
  styleOrStructure: string;
  keyIdeas: string[];
  targetAudience: string;
}): string {
  const bullets = params.keyIdeas
    .map((idea) => idea.trim())
    .filter(Boolean)
    .slice(0, 5)
    .map((idea, i) => `${i + 1}. ${idea}`)
    .join('\n');

  return [
    `Diseña un(a) ${params.kindLabel} claro(a) y estructurado(a) para ${params.targetAudience}.`,
    `Título visible: "${params.title}"`,
    `Estilo / arquitectura visual: ${styleOrStyleSafe(params.styleOrStructure)}`,
    'Jerarquía de lectura: título principal arriba, tesis breve de contexto, bloques numerados bien espaciados y síntesis final.',
    'Incluye ÚNICAMENTE estas ideas verificadas (sin inventar conceptos ni cifras externas):',
    bullets || '1. Síntesis fiel de las fuentes del proyecto.',
    'Reglas gráficas: tipografía sans-serif de alta legibilidad, máximo 2 colores de acento sobre fondo limpio, espacio en blanco generoso y nota discreta al pie: "Síntesis basada en el material disponible; no sustituye la obra".',
  ].join('\n\n');
}

const styleOrStyleSafe = (val: string) => val.trim() || 'Editorial limpio';
