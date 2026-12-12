import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContentHash,
  parseCsvToReadableText,
  segmentSourceText,
  stripHtmlToText,
} from './sourceParser';
import {
  applyMindMapLayout,
  buildFlowchartFromKnowledge,
  countKnowledgeStats,
  countProjectProductions,
  mergePartialRegeneration,
  normalizeProject,
} from './knowledgeHelpers';
import { SKETCH_PALETTES, WHITEBOARD_COLORS } from './palettes';
import {
  buildActionPlanBoardLayout,
  buildCritiqueBoardLayout,
  buildFlashcardsBoardLayout,
} from './whiteboardBoards';
import {
  auditProductionQuality,
  buildGroundedVisualPrompt,
  buildProductionReadingGuide,
  computeCoverageReport,
  resolveEvidenceLevel,
} from './editorialQuality';
import {
  buildSourceFromUrlIngest,
  DEFAULT_STUDIO_OPTIONS,
  extractYouTubeVideoId,
  isBlockedLocalOrPrivateHost,
  STUDIO_OPTION_DEFINITIONS,
  validatePublicResourceUrl,
} from './urlResource';
import {
  formatClientErrorMessage,
  isHtmlWarmupOrProxyResponse,
  shouldRetryApiResponse,
} from './apiResponse';
import {
  computeEditorialSketchnoteLayout,
  computeInfographicLayout,
  wrapSvgTextLines,
} from './visualLayout';
import {
  Assessment,
  Carousel,
  CriticalAnalysis,
  Infographic,
  KnowledgeGraph,
  MindMap,
  MindMapEdge,
  MindMapNode,
  Project,
  Sketchnote,
  Source,
  Storyboard,
  StudyManual,
} from '../types';

test('computeContentHash detects identical normalized content and distinguishes edits', () => {
  const h1 = computeContentHash('Hola mundo\r\nSegunda línea  ');
  const h2 = computeContentHash('Hola mundo\nSegunda línea');
  const h3 = computeContentHash('Hola mundo\nTercera línea');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});

test('stripHtmlToText removes scripts, styles, and tags cleanly', () => {
  const html = `
    <html><head><style>.a{color:red}</style><script>alert(1)</script></head>
    <body><h1>Título</h1><p>Primer párrafo &amp; ejemplo.</p></body></html>
  `;
  const text = stripHtmlToText(html);
  assert.match(text, /Título/);
  assert.match(text, /Primer párrafo & ejemplo\./);
  assert.equal(text.includes('alert'), false);
  assert.equal(text.includes('color:red'), false);
});

test('parseCsvToReadableText converts rows into labeled records', () => {
  const csv = 'Concepto,Nivel\nMemoria de trabajo,Básico\nConsolidación,Intermedio';
  const result = parseCsvToReadableText(csv);
  assert.match(result, /Registro 1: Concepto: Memoria de trabajo \| Nivel: Básico/);
  assert.match(result, /Registro 2: Concepto: Consolidación \| Nivel: Intermedio/);
});

test('segmentSourceText splits markdown sections and preserves segment IDs', () => {
  const md = `# Introducción\nTexto introductorio corto.\n\n# Desarrollo\nContenido principal del tema.`;
  const segments = segmentSourceText('src-1', md, 'markdown');
  assert.equal(segments.length, 2);
  assert.equal(segments[0].id, 'src-1-seg-01');
  assert.match(segments[0].label, /Introducción/);
  assert.equal(segments[1].id, 'src-1-seg-02');
});

test('mergePartialRegeneration preserves manually edited items when preserveManualEdits is true', () => {
  const existing = [
    { id: 's1', title: 'Editado por humano', isManuallyEdited: true },
    { id: 's2', title: 'Generado previo', isManuallyEdited: false },
  ];
  const incoming = [
    { id: 's1', title: 'Nuevo IA 1', isManuallyEdited: false },
    { id: 's2', title: 'Nuevo IA 2', isManuallyEdited: false },
    { id: 's3', title: 'Nuevo IA 3', isManuallyEdited: false },
  ];

  const preserved = mergePartialRegeneration(existing, incoming, true);
  assert.equal(preserved[0].title, 'Editado por humano');
  assert.equal(preserved[1].title, 'Nuevo IA 2');
  assert.equal(preserved[2].title, 'Nuevo IA 3');

  const overwritten = mergePartialRegeneration(existing, incoming, false);
  assert.equal(overwritten[0].title, 'Nuevo IA 1');
});

test('applyMindMapLayout calculates valid non-overlapping radial and hierarchical coordinates', () => {
  const nodes: MindMapNode[] = [
    { id: 'n0', label: 'Centro', x: 0, y: 0, color: '#2563EB', group: 'root', level: 0, citationIds: [] },
    { id: 'n1', label: 'Rama 1', x: 0, y: 0, color: '#059669', group: 'g1', level: 1, citationIds: [] },
    { id: 'n2', label: 'Rama 2', x: 0, y: 0, color: '#D97706', group: 'g2', level: 1, citationIds: [] },
    { id: 'n3', label: 'Subnodo', x: 0, y: 0, color: '#059669', group: 'g1', level: 2, citationIds: [] },
  ];
  const edges: MindMapEdge[] = [
    { id: 'e1', sourceId: 'n0', targetId: 'n1', label: 'incluye' },
    { id: 'e2', sourceId: 'n0', targetId: 'n2', label: 'requiere' },
    { id: 'e3', sourceId: 'n1', targetId: 'n3', label: 'ejemplo' },
  ];

  const radial = applyMindMapLayout(nodes, edges, 'radial');
  assert.equal(radial[0].x, 520);
  assert.equal(radial[0].y, 340);
  assert.ok(radial[1].x !== radial[2].x || radial[1].y !== radial[2].y);

  const hier = applyMindMapLayout(nodes, edges, 'jerarquico');
  assert.ok(hier[0].y < hier[1].y);
  assert.ok(hier[1].y < hier[3].y);
});

test('countKnowledgeStats tallies approval states and source vs inference origins', () => {
  const kg: KnowledgeGraph = {
    id: 'kg-1',
    projectId: 'p-1',
    structuredSummary: 'Resumen',
    learningSequence: ['Paso 1'],
    learningObjectives: [
      { id: 'lo-1', text: 'Comprender', bloomLevel: 'Comprender', approval: 'aprobado' },
    ],
    concepts: [
      { id: 'c-1', name: 'A', importance: 'principal', summary: 'S', origin: 'fuente', citations: [], approval: 'aprobado' },
      { id: 'c-2', name: 'B', importance: 'secundario', summary: 'S2', origin: 'inferencia_ia', citations: [], approval: 'pendiente' },
    ],
    definitions: [],
    claims: [],
    examples: [],
    procedures: [],
    relationships: [],
    glossary: [],
    openQuestions: [],
    contradictions: [],
    updatedAt: new Date().toISOString(),
  };

  const stats = countKnowledgeStats(kg);
  assert.equal(stats.totalItems, 3);
  assert.equal(stats.approvedItems, 2);
  assert.equal(stats.pendingItems, 1);
  assert.equal(stats.sourceBackedCount, 1);
  assert.equal(stats.inferredCount, 1);
});

test('extractYouTubeVideoId parses watch, short, shorts, and embed URLs', () => {
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/abcDEF12345'), 'abcDEF12345');
  assert.equal(extractYouTubeVideoId('https://developer.mozilla.org/es/docs/Web'), null);
});

test('validatePublicResourceUrl blocks local/private hosts and detects video vs web', () => {
  assert.equal(isBlockedLocalOrPrivateHost('localhost'), true);
  assert.equal(isBlockedLocalOrPrivateHost('127.0.0.1'), true);
  assert.equal(isBlockedLocalOrPrivateHost('169.254.169.254'), true);
  assert.equal(isBlockedLocalOrPrivateHost('192.168.1.25'), true);
  assert.equal(isBlockedLocalOrPrivateHost('youtube.com'), false);

  const localRes = validatePublicResourceUrl('http://127.0.0.1:3000/secret');
  assert.equal(localRes.valid, false);

  const jsRes = validatePublicResourceUrl('javascript:alert(1)');
  assert.equal(jsRes.valid, false);

  const ytRes = validatePublicResourceUrl('https://youtu.be/abcDEF12345');
  assert.equal(ytRes.valid, true);
  assert.equal(ytRes.resourceType, 'video');
  assert.equal(ytRes.provider, 'YouTube');
  assert.equal(ytRes.canonicalUrl, 'https://www.youtube.com/watch?v=abcDEF12345');

  const webRes = validatePublicResourceUrl('https://es.wikipedia.org/wiki/Neuroplasticidad');
  assert.equal(webRes.valid, true);
  assert.equal(webRes.resourceType, 'web');
  assert.ok(DEFAULT_STUDIO_OPTIONS.length >= 3);
});

test('buildSourceFromUrlIngest segments extracted markdown and tags video/web origin', () => {
  const source = buildSourceFromUrlIngest('proj-1', {
    url: 'https://www.youtube.com/watch?v=abcDEF12345',
    resourceType: 'video',
    provider: 'YouTube',
    sourceTitle: 'Aprendizaje Activo en 10 Minutos',
    suggestedProjectName: 'Aprendizaje Activo',
    suggestedDescription: 'Resumen del video',
    suggestedCategory: 'Pedagogía',
    suggestedObjectives: ['Aplicar evocación activa'],
    detectedConcepts: ['Evocación', 'Espaciado'],
    extractedContent:
      '## Bloque 1\nLa práctica de evocación mejora la retención.\n\n## Bloque 2\nEl repaso espaciado consolida el conocimiento.',
  });

  assert.equal(source.type, 'video_url');
  assert.equal(source.metadata.sourceUrl, 'https://www.youtube.com/watch?v=abcDEF12345');
  assert.equal(source.segments.length, 2);
  assert.equal(source.metadata.extractedByAI, true);
});

test('wrapSvgTextLines splits long text cleanly without exceeding maxLines or line limit', () => {
  const lines = wrapSvgTextLines(
    'El aprendizaje activo mejora la retención cuando evocas ideas sin mirar tus apuntes previos.',
    26,
    3
  );
  assert.ok(lines.length >= 2 && lines.length <= 3);
  lines.forEach((line) => assert.ok(line.length <= 28));
});

test('computeEditorialSketchnoteLayout supports legacy and enriched sketchnotes with asymmetric cards', () => {
  const legacySketch: Sketchnote = {
    id: 'sk-1',
    projectId: 'p-1',
    title: 'Trabajar con Inteligencia Artificial',
    subtitle: 'Organización humana y flujo de trabajo',
    style: 'cuaderno',
    orientation: 'horizontal',
    density: 'equilibrada',
    paletteId: 'cuaderno-tinta',
    approval: 'pendiente',
    updatedAt: new Date().toISOString(),
    blocks: [
      {
        id: 'b1',
        title: 'Fuentes de valor',
        keywords: ['Productividad', 'Calidad'],
        summary: 'Más productividad; Mejores servicios; Nuevas capacidades',
        icon: 'layers',
        x: 60,
        y: 140,
        width: 270,
        color: '#2563EB',
        highlight: 'Reorganizar el trabajo',
      },
      {
        id: 'b2',
        title: 'Estrategias',
        keywords: ['Pilotos', 'Escalado'],
        summary: 'Automatización descendente; Experimentación ascendente; Rediseño integral',
        icon: 'compass',
        x: 380,
        y: 140,
        width: 270,
        color: '#0D9488',
      },
      {
        id: 'b3',
        title: 'Hallazgos clave',
        keywords: ['Supervisión'],
        summary: 'Validar contexto y resultados',
        icon: 'check',
        x: 700,
        y: 140,
        width: 270,
        color: '#D97706',
        highlight: 'Supervisión humana indispensable',
      },
      {
        id: 'b4',
        title: 'Cuellos de botella',
        keywords: ['Riesgo'],
        summary: 'Falta de contexto y resistencia',
        icon: 'target',
        x: 60,
        y: 390,
        width: 270,
        color: '#6D28D9',
      },
    ],
    connectors: [{ id: 'c1', fromBlockId: 'b1', toBlockId: 'b2', label: 'define' }],
  };

  const layout = computeEditorialSketchnoteLayout(legacySketch, false);
  assert.equal(layout.width, 1280);
  assert.equal(layout.height, 820);
  assert.equal(layout.cards.length, 4);
  assert.ok(layout.centralIdeaLines.length >= 1);
  assert.ok(layout.takeaways.length >= 2);
  assert.equal(layout.cards[0].bullets.length, 3);
  assert.notEqual(layout.cards[0].width, layout.cards[1].width);
});

test('computeInfographicLayout produces distinct geometries per infographic structure', () => {
  const base: Infographic = {
    id: 'inf-1',
    projectId: 'p-1',
    title: 'Comparativa de Estrategias',
    subtitle: 'Análisis de impacto',
    structure: 'comparativa',
    paletteId: 'estudio-tecnico',
    footerSourceNote: 'Fuente interna',
    approval: 'aprobado',
    updatedAt: new Date().toISOString(),
    blocks: [
      { id: '1', order: 1, kicker: 'K1', title: 'A1', metricOrTag: '10%', body: 'Detalle A1' },
      { id: '2', order: 2, kicker: 'K2', title: 'B1', metricOrTag: '50%', body: 'Detalle B1' },
      { id: '3', order: 3, kicker: 'K3', title: 'A2', metricOrTag: '20%', body: 'Detalle A2' },
      { id: '4', order: 4, kicker: 'K4', title: 'B2', metricOrTag: '80%', body: 'Detalle B2' },
    ],
  };

  const comp = computeInfographicLayout(base);
  assert.equal(comp.slots.length, 4);
  assert.ok(comp.slots[0].x < comp.slots[1].x);

  const proc = computeInfographicLayout({ ...base, structure: 'procesos' });
  assert.equal(proc.slots[0].x, proc.slots[1].x);
  assert.ok(proc.slots[0].y < proc.slots[1].y);
  assert.equal(proc.spineLines.length, 3);

  const hier = computeInfographicLayout({ ...base, structure: 'jerarquica' });
  assert.ok(hier.slots[0].y < hier.slots[1].y);
  assert.ok(hier.slots[3].y > hier.slots[1].y);
});

test('resolveEvidenceLevel maps explicit levels and origin fallbacks accurately', () => {
  assert.equal(resolveEvidenceLevel('fuente'), 'en_el_texto');
  assert.equal(resolveEvidenceLevel('inferencia_ia'), 'interpretacion');
  assert.equal(resolveEvidenceLevel('fuente', 'contexto_externo'), 'contexto_externo');
  assert.equal(resolveEvidenceLevel('inferencia_ia', 'no_verificable'), 'no_verificable');
});

test('computeCoverageReport detects cover-only, partial, solid, and multi-work states', () => {
  const mkSource = (id: string, workLabel: string, wordCount: number, role?: Source['sourceRole']): Source => ({
    id,
    projectId: 'p-1',
    title: `${workLabel}.txt`,
    workLabel,
    sourceRole: role,
    type: 'text',
    mimeType: 'text/plain',
    contentHash: `h-${id}`,
    rawText: 'texto',
    fileSizeBytes: 100,
    metadata: { wordCount, segmentCount: 1 },
    segments: [{ id: `${id}-s1`, sourceId: id, index: 0, label: 'S1', content: 'texto', charCount: 5 }],
    createdAt: new Date().toISOString(),
  });

  const coverOnly = computeCoverageReport([mkSource('1', 'Libro A', 30, 'portada_bibliografica')], null);
  assert.equal(coverOnly.statusLabel, 'Solo portada / referencia');
  assert.equal(coverOnly.coverOnlyCount, 1);

  const multiSolid = computeCoverageReport(
    [
      mkSource('1', 'Obra 1', 350, 'contenido_completo'),
      mkSource('2', 'Obra 2', 280, 'contenido_completo'),
    ],
    null
  );
  assert.equal(multiSolid.statusLabel, 'Cobertura sólida');
  assert.equal(multiSolid.hasMultiWork, true);
  assert.deepEqual(multiSolid.distinctWorks, ['Obra 1', 'Obra 2']);
});

test('auditProductionQuality catches saturated sketchnote blocks, weak mindmap verbs, and analysis separation', () => {
  const noisySketch: Sketchnote = {
    id: 'sk-q',
    projectId: 'p-1',
    title: 'Test',
    subtitle: 'Sub',
    style: 'cuaderno',
    orientation: 'horizontal',
    density: 'equilibrada',
    paletteId: 'cuaderno-tinta',
    approval: 'pendiente',
    updatedAt: new Date().toISOString(),
    blocks: [
      { id: '1', title: 'Repetido', keywords: [], summary: 'x'.repeat(240), icon: 'layers', x: 0, y: 0, width: 200, color: '#000' },
      { id: '2', title: 'Repetido', keywords: [], summary: 'ok', icon: 'check', x: 0, y: 0, width: 200, color: '#000' },
    ],
    connectors: [],
  };

  const skAudit = auditProductionQuality({ kind: 'sketchnote', data: noisySketch }, null);
  assert.equal(skAudit.overall, 'Revisar ajustes');
  assert.equal(skAudit.checks.find((c) => c.id === 'sk-saturation')?.status, 'warn');
  assert.equal(skAudit.checks.find((c) => c.id === 'sk-repetition')?.status, 'warn');

  const weakMap: MindMap = {
    id: 'mm-q',
    projectId: 'p-1',
    title: 'Mapa',
    layoutMode: 'radial',
    approval: 'pendiente',
    updatedAt: new Date().toISOString(),
    nodes: [
      { id: 'n0', label: 'Centro', x: 0, y: 0, color: '#000', group: 'g', level: 0, citationIds: [] },
      { id: 'n1', label: 'Hijo', x: 10, y: 10, color: '#000', group: 'g', level: 1, citationIds: [] },
    ],
    edges: [{ id: 'e1', sourceId: 'n0', targetId: 'n1', label: 'relaciona' }],
  };
  const mmAudit = auditProductionQuality({ kind: 'mindmap', data: weakMap }, null);
  assert.equal(mmAudit.checks.find((c) => c.id === 'mm-verbs')?.status, 'warn');

  const analysis: CriticalAnalysis = {
    id: 'ca-1',
    projectId: 'p-1',
    title: 'Análisis',
    approval: 'aprobado',
    updatedAt: new Date().toISOString(),
    critique: {
      thesisClarity: 'Alta',
      logicalConsistency: 'Alta',
      evidenceSufficiency: 'Media',
      implicitAssumptions: [],
      omittedPerspectives: [],
      strengths: [],
      weaknesses: [],
    },
    sourceComparisons: [],
    actionPlan: {
      purpose: 'Aplicar',
      steps: [
        {
          id: 's1',
          stepNumber: 1,
          title: 'Paso',
          action: 'Hacer',
          expectedOutcome: 'Logro',
          indicator: '100%',
          origin: 'recomendacion_analista',
        },
      ],
    },
    checklist: [
      { id: 'c1', item: 'A', criterion: '1', checked: true },
      { id: 'c2', item: 'B', criterion: '2', checked: false },
      { id: 'c3', item: 'C', criterion: '3', checked: false },
    ],
    caseStudy: { title: 'Caso', scenario: 'Texto', isHypothetical: true, appliedPrinciples: [], expectedLesson: 'Lección' },
    onePager: { headline: 'H', coreThesis: 'T', keyTakeaways: ['K1'], keyTerms: [], firstStepToday: 'Hoy' },
  };
  const anAudit = auditProductionQuality({ kind: 'analysis', data: analysis }, null);
  assert.equal(anAudit.overall, 'Óptimo');

  const guide = buildProductionReadingGuide({
    kindLabel: 'Sketchnote',
    title: 'Guía',
    keyIdeas: ['Idea A', 'Idea B'],
  });
  assert.equal(guide.keyIdeas.length, 2);

  const prompt = buildGroundedVisualPrompt({
    title: 'Guía',
    kindLabel: 'Infografía',
    styleOrStructure: 'Procesos',
    keyIdeas: ['Paso 1'],
    targetAudience: 'Docentes',
  });
  assert.match(prompt, /Síntesis basada en el material disponible/);
});

test('normalizeProject initializes criticalAnalyses safely for legacy stored projects', () => {
  const legacyProject = {
    id: 'p-legacy',
    name: 'Legacy',
    description: 'Desc',
    category: 'Cat',
    outputLanguage: 'Español',
    targetAudience: 'Estudiantes',
    depthLevel: 'basico',
    learningObjectives: [],
    automationRules: {
      requireApprovalAfterExtraction: true,
      requireApprovalBeforeExport: true,
      preserveManualEditsByDefault: true,
    },
    sources: [],
    knowledge: null,
    carousels: [],
    mindMaps: [],
    sketchnotes: [],
    infographics: [],
    presentations: [],
    storyboards: [],
    manuals: [],
    assessments: [],
    versions: [],
    aiLogs: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as unknown as Project;

  const normalized = normalizeProject(legacyProject);
  assert.deepEqual(normalized.criticalAnalyses, []);
  assert.equal(countProjectProductions(normalized), 0);
});

test('auditProductionQuality validates audiovisual, manual, assessment and analysis URL option exists', () => {
  assert.ok(STUDIO_OPTION_DEFINITIONS.some((d) => d.key === 'analysis'));
  assert.ok(DEFAULT_STUDIO_OPTIONS.includes('analysis'));

  const sb: Storyboard = {
    id: 'sb1',
    projectId: 'p1',
    title: 'Guion',
    approval: 'pendiente',
    updatedAt: '',
    script: {
      id: 'scr1',
      targetDurationMinutes: 2,
      tone: 'didactico',
      pacing: 'dinamico',
      hook: '¿Por qué olvidamos lo que acabamos de subrayar?',
      fullMarkdown: 'Contenido completo del guion didáctico suficientemente detallado para el expositor.',
    },
    scenes: [
      { id: 's1', sceneNumber: 1, durationSeconds: 15, didacticObjective: 'Obj 1', onScreenText: 'T1', narration: 'Nar 1', visualDirection: 'Vis 1', transition: 'Corte' },
      { id: 's2', sceneNumber: 2, durationSeconds: 20, didacticObjective: 'Obj 2', onScreenText: 'T2', narration: 'Nar 2', visualDirection: 'Vis 2', transition: 'Corte' },
      { id: 's3', sceneNumber: 3, durationSeconds: 20, didacticObjective: 'Obj 3', onScreenText: 'T3', narration: 'Nar 3', visualDirection: 'Vis 3', transition: 'Corte' },
    ],
  };
  assert.equal(auditProductionQuality({ kind: 'audiovisual', data: sb }, null).overall, 'Óptimo');

  const man: StudyManual = {
    id: 'm1',
    projectId: 'p1',
    title: 'Manual',
    overview: 'Resumen',
    objectives: ['Obj 1'],
    prerequisites: [],
    steps: [
      { id: 'st1', stepNumber: 1, title: 'Paso 1', instructions: 'Hacer esto' },
      { id: 'st2', stepNumber: 2, title: 'Paso 2', instructions: 'Hacer aquello' },
    ],
    troubleshooting: [{ problem: 'Error', solution: 'Solución' }],
    glossary: [{ term: 'Término', definition: 'Definición' }],
    approval: 'pendiente',
    updatedAt: '',
  };
  assert.equal(auditProductionQuality({ kind: 'manual', data: man }, null).overall, 'Óptimo');

  const asmt: Assessment = {
    id: 'a1',
    projectId: 'p1',
    title: 'Eval',
    difficulty: 'intermedio',
    approval: 'pendiente',
    updatedAt: '',
    questions: [
      {
        id: 'q1',
        type: 'multiple_choice',
        difficulty: 'intermedio',
        prompt: 'Pregunta 1',
        options: ['A', 'B'],
        correctOptionIndex: 0,
        expectedAnswerGuide: 'A',
        explanation: 'Explicación suficientemente detallada',
      },
    ],
    flashcards: [
      { id: 'f1', front: 'Q1', back: 'A1', tag: 'T', mastered: false },
      { id: 'f2', front: 'Q2', back: 'A2', tag: 'T', mastered: false },
      { id: 'f3', front: 'Q3', back: 'A3', tag: 'T', mastered: false },
      { id: 'f4', front: 'Q4', back: 'A4', tag: 'T', mastered: false },
    ],
  };
  assert.equal(auditProductionQuality({ kind: 'assessment', data: asmt }, null).overall, 'Óptimo');
});

test('apiResponse detects HTML warmup pages, classifies retries, and never leaks HTML into errors', () => {
  const warmupHtml =
    '<!doctype html><html lang="en"><head><title>Starting Server...</title><style>:root{color-scheme:light dark;}</style></head><body>__aistudio_warmup_failed</body></html>';

  assert.equal(isHtmlWarmupOrProxyResponse(warmupHtml, 'text/html; charset=utf-8'), true);
  assert.equal(isHtmlWarmupOrProxyResponse(warmupHtml, 'application/json'), true);
  assert.equal(isHtmlWarmupOrProxyResponse('{"data":{"ok":true}}', 'application/json'), false);

  assert.equal(shouldRetryApiResponse(200, warmupHtml, 'text/html'), true);
  assert.equal(shouldRetryApiResponse(503, '{"error":"unavailable"}', 'application/json'), true);
  assert.equal(shouldRetryApiResponse(400, '{"error":"bad input"}', 'application/json'), false);

  const formattedHtml = formatClientErrorMessage(warmupHtml, 200, 'text/html');
  assert.ok(!formattedHtml.includes('<!doctype'));
  assert.ok(!formattedHtml.includes('<style>'));
  assert.match(formattedHtml, /servidor/i);

  const formatted503 = formatClientErrorMessage(
    '{"error":{"code":503,"status":"UNAVAILABLE","message":"high demand"}}',
    503,
    'application/json'
  );
  assert.match(formatted503, /alta demanda/i);
});

test('Whiteboard Learning palette, flowchart layout, and board layouts satisfy design tokens across all 8 formats', () => {
  const defaultPalette = SKETCH_PALETTES[0];
  assert.equal(defaultPalette.id, 'whiteboard-clasico');
  assert.equal(defaultPalette.paper, '#FFFFFF');
  assert.equal(defaultPalette.ink, WHITEBOARD_COLORS.ink);
  assert.ok(defaultPalette.accents.includes(WHITEBOARD_COLORS.green));
  assert.ok(defaultPalette.accents.includes(WHITEBOARD_COLORS.orange));
  assert.ok(defaultPalette.accents.includes(WHITEBOARD_COLORS.yellow));

  const kg: KnowledgeGraph = {
    id: 'kg-fc',
    projectId: 'p-fc',
    structuredSummary: 'Resumen',
    learningSequence: ['Explorar', 'Aplicar'],
    learningObjectives: [],
    concepts: [],
    definitions: [],
    claims: [],
    examples: [],
    procedures: [
      {
        id: 'pr-1',
        title: 'Protocolo de estudio',
        goal: 'Aprender sin saturación',
        origin: 'fuente',
        citations: [],
        approval: 'aprobado',
        steps: [
          { stepNumber: 1, title: 'Segmentar', instruction: 'Máximo 5 ideas' },
          { stepNumber: 2, title: 'Evocar', instruction: 'Cerrar apuntes' },
          { stepNumber: 3, title: 'Verificar', instruction: 'Corregir errores' },
        ],
      },
    ],
    relationships: [],
    glossary: [],
    openQuestions: [],
    contradictions: [],
    updatedAt: new Date().toISOString(),
  };

  const flowchart = buildFlowchartFromKnowledge(kg, 'p-fc', 'Demo');
  assert.equal(flowchart.layoutMode, 'flujograma');
  assert.ok(flowchart.nodes.some((n) => n.nodeRole === 'inicio'));
  assert.ok(flowchart.nodes.some((n) => n.nodeRole === 'decision'));
  assert.ok(flowchart.nodes.some((n) => n.nodeRole === 'fin'));
  assert.ok(flowchart.edges.some((e) => e.label === 'No'));

  const flashLayout = buildFlashcardsBoardLayout(
    'Repaso',
    [
      { id: 'f1', front: '¿Qué es X?', back: 'Es Y', tag: 'Base', mastered: true },
      { id: 'f2', front: '¿Para qué sirve?', back: 'Para Z', tag: 'Uso', mastered: false },
    ],
    true
  );
  assert.equal(flashLayout.kind, 'flashcards');
  assert.equal(flashLayout.boxes.length, 2);
  assert.equal(flashLayout.boxes[0].strokeColor, WHITEBOARD_COLORS.green);

  const sampleAnalysis: CriticalAnalysis = {
    id: 'ca-wb',
    projectId: 'p-fc',
    title: 'Análisis Demo',
    approval: 'aprobado',
    updatedAt: new Date().toISOString(),
    critique: {
      thesisClarity: 'Alta',
      logicalConsistency: 'Sólida',
      evidenceSufficiency: 'Media',
      implicitAssumptions: ['Supuesto 1'],
      omittedPerspectives: ['¿Cómo escala?'],
      strengths: ['Fortaleza 1'],
      weaknesses: ['Debilidad 1'],
    },
    sourceComparisons: [],
    actionPlan: {
      purpose: 'Aplicar protocolo en 2 semanas',
      steps: [
        {
          id: 's1',
          stepNumber: 1,
          title: 'Paso 1',
          action: 'Ejecutar bloque',
          expectedOutcome: 'Mayor retención',
          indicator: '80% acierto',
          origin: 'autor_en_texto',
        },
        {
          id: 's2',
          stepNumber: 2,
          title: 'Paso 2',
          action: 'Espaciar repaso',
          expectedOutcome: 'Consolidación',
          indicator: '3 sesiones/sem',
          origin: 'recomendacion_analista',
        },
      ],
    },
    checklist: [{ id: 'c1', item: 'Bloque ≤5 ideas', criterion: 'Verificado', checked: true }],
    caseStudy: { title: 'C', scenario: 'S', isHypothetical: true, appliedPrinciples: [], expectedLesson: 'L' },
    onePager: { headline: 'H', coreThesis: 'T', keyTakeaways: ['K'], keyTerms: [], firstStepToday: 'Hoy' },
  };

  const actionBoard = buildActionPlanBoardLayout(sampleAnalysis);
  assert.equal(actionBoard.kind, 'actionplan');
  assert.ok(actionBoard.boxes.length >= 3);
  assert.ok(actionBoard.arrows.length >= 1);

  const critiqueBoard = buildCritiqueBoardLayout(sampleAnalysis);
  assert.equal(critiqueBoard.kind, 'critique');
  assert.equal(critiqueBoard.boxes.length, 4);
});

