import {
  AIExecutionLog,
  Assessment,
  Carousel,
  CarouselFormat,
  CarouselPalette,
  Citation,
  CriticalAnalysis,
  DepthLevel,
  EvidenceLevel,
  Infographic,
  InfographicStructure,
  KnowledgeGraph,
  KnowledgeOrigin,
  MindMap,
  Presentation,
  Project,
  Sketchnote,
  SketchnoteStyle,
  SourceSegment,
  Storyboard,
  StudyManual,
  UrlIngestResult,
  VisualStyleId,
} from '../../types';
import { applyMindMapLayout, createUid } from '../../utils/knowledgeHelpers';
import {
  formatClientErrorMessage,
  isHtmlWarmupOrProxyResponse,
  shouldRetryApiResponse,
} from '../../utils/apiResponse';
import { SKETCH_PALETTES } from '../../utils/palettes';
import {
  AIProviderAdapter,
  AIResult,
  GeneratedSceneImagePayload,
  ImageGenerationMode,
  ImageProviderStatus,
  MediaAnalysisPayload,
  NarrationAudioPayload,
  ProjectContextConfig,
  WhiteboardSceneDesign,
} from './AIProviderAdapter';
import { aiModeHeaders } from './aiModePreference';

async function waitForServerHealth(maxWaitMs = 9000): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    try {
      const healthRes = await fetch('/api/health', { method: 'GET', cache: 'no-store' });
      const ct = healthRes.headers.get('content-type');
      const text = await healthRes.text();
      if (healthRes.ok && !isHtmlWarmupOrProxyResponse(text, ct)) {
        const parsed = JSON.parse(text) as { ok?: boolean };
        if (parsed?.ok) return true;
      }
    } catch {
      // keep polling until server responds
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  return false;
}

async function postJson<T>(
  endpoint: string,
  body: unknown
): Promise<{ data: T; model: string; durationMs: number }> {
  const start = performance.now();
  const retryDelaysMs = [1400, 2200, 3200, 4200];

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...aiModeHeaders() },
        body: JSON.stringify(body),
      });
    } catch (networkErr) {
      if (attempt < retryDelaysMs.length) {
        await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
        await waitForServerHealth(4000);
        continue;
      }
      const rawMsg = networkErr instanceof Error ? networkErr.message : 'Error de red';
      throw new Error(
        `No se pudo conectar con el servidor de Visual Learning Studio (${rawMsg}). Verifica tu conexión e intenta de nuevo.`
      );
    }

    const contentType = res.headers.get('content-type');
    const rawText = await res.text();
    const isHtml = isHtmlWarmupOrProxyResponse(rawText, contentType);

    let payload: { data?: T; model?: string; error?: string } | null = null;
    if (!isHtml) {
      try {
        payload = rawText ? (JSON.parse(rawText) as { data?: T; model?: string; error?: string }) : null;
      } catch {
        payload = null;
      }
    }

    if (res.ok && !isHtml && payload && payload.data !== undefined) {
      const durationMs = Math.round(performance.now() - start);
      return {
        data: payload.data,
        model: String(payload.model || 'gemini-4-hydrogen'),
        durationMs,
      };
    }

    if (shouldRetryApiResponse(res.status, rawText, contentType) && attempt < retryDelaysMs.length) {
      await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
      if (isHtml || res.status === 502 || res.status === 503 || res.status === 504) {
        await waitForServerHealth(5000);
      }
      continue;
    }

    const msg = formatClientErrorMessage(payload?.error || rawText, res.status, contentType);
    throw new Error(msg);
  }

  throw new Error('No se pudo completar la solicitud con Gemini.');
}

function makeLog(
  projectId: string,
  capability: string,
  model: string,
  status: 'success' | 'error',
  durationMs: number,
  message?: string
): AIExecutionLog {
  return {
    id: createUid('ailog'),
    projectId,
    capability,
    model,
    status,
    durationMs,
    message,
    createdAt: new Date().toISOString(),
  };
}

function buildCitationFromRaw(
  item: {
    sourceId?: string;
    sourceTitle?: string;
    segmentId?: string;
    segmentLabel?: string;
    excerpt?: string;
    origin?: string;
  },
  segments: Array<{ sourceId: string; sourceTitle: string; segment: SourceSegment }>
): Citation[] {
  const matched =
    segments.find((s) => s.segment.id === item.segmentId) ?? segments[0];
  if (!matched && !item.excerpt) return [];
  const origin: KnowledgeOrigin =
    item.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente';
  return [
    {
      id: createUid('cit'),
      sourceId: item.sourceId || matched?.sourceId || 'fuente',
      sourceTitle: item.sourceTitle || matched?.sourceTitle || 'Fuente del proyecto',
      segmentId: item.segmentId || matched?.segment.id || 'seg-01',
      segmentLabel: item.segmentLabel || matched?.segment.label || 'Fragmento',
      excerpt: item.excerpt || matched?.segment.content.slice(0, 140) || '',
      origin,
    },
  ];
}

export class GeminiAIProvider implements AIProviderAdapter {
  buildConfigFromProject(project: Project): ProjectContextConfig {
    return {
      projectId: project.id,
      name: project.name,
      category: project.category,
      outputLanguage: project.outputLanguage,
      targetAudience: project.targetAudience,
      depthLevel: project.depthLevel,
      learningObjectives: project.learningObjectives,
    };
  }

  async analyzeMediaSource(
    base64Data: string,
    mimeType: string,
    fileName: string,
    prompt?: string
  ): Promise<AIResult<MediaAnalysisPayload>> {
    const { data, model, durationMs } = await postJson<MediaAnalysisPayload>(
      '/api/ai/analyze-media',
      { base64Data, mimeType, fileName, prompt }
    );

    return {
      data,
      log: makeLog('media', 'analyzeMediaSource', model, 'success', durationMs),
    };
  }

  async ingestUrlResource(
    url: string,
    options?: {
      outputLanguage?: string;
      depthLevel?: DepthLevel;
      targetAudience?: string;
    }
  ): Promise<AIResult<UrlIngestResult>> {
    const { data, model, durationMs } = await postJson<UrlIngestResult>('/api/ai/ingest-url', {
      url,
      outputLanguage: options?.outputLanguage || 'Español',
      depthLevel: options?.depthLevel || 'intermedio',
      targetAudience: options?.targetAudience || 'Estudiantes y profesionales',
    });

    return {
      data,
      log: makeLog('url-ingest', 'ingestUrlResource', model, 'success', durationMs),
    };
  }

  async extractKnowledge(
    segments: Array<{ sourceId: string; sourceTitle: string; segment: SourceSegment }>,
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<KnowledgeGraph>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, model, durationMs } = await postJson<any>('/api/ai/extract-knowledge', {
      segments,
      projectConfig,
    });

    const normalizeEvidenceLevel = (rawLevel: unknown, rawOrigin: unknown): EvidenceLevel => {
      if (
        rawLevel === 'en_el_texto' ||
        rawLevel === 'interpretacion' ||
        rawLevel === 'contexto_externo' ||
        rawLevel === 'no_verificable'
      ) {
        return rawLevel;
      }
      return rawOrigin === 'inferencia_ia' ? 'interpretacion' : 'en_el_texto';
    };

    const kg: KnowledgeGraph = {
      id: createUid('kg'),
      projectId: projectConfig.projectId,
      structuredSummary: data.structuredSummary || '',
      masterSheet: data.masterSheet
        ? {
            bibliographicRef: data.masterSheet.bibliographicRef || undefined,
            centralThesis: data.masterSheet.centralThesis || data.structuredSummary || '',
            coverageScope: {
              analyzedScope:
                data.masterSheet.coverageScope?.analyzedScope ||
                `${segments.length} fragmentos analizados`,
              missingOrUnavailable:
                data.masterSheet.coverageScope?.missingOrUnavailable ||
                'No especificado en los fragmentos disponibles.',
              representativenessNote:
                data.masterSheet.coverageScope?.representativenessNote ||
                'Análisis limitado al material provisto en este proyecto.',
            },
            chapterSummaries: Array.isArray(data.masterSheet.chapterSummaries)
              ? data.masterSheet.chapterSummaries
              : [],
            authorLimitations: Array.isArray(data.masterSheet.authorLimitations)
              ? data.masterSheet.authorLimitations
              : [],
            proposedApplications: Array.isArray(data.masterSheet.proposedApplications)
              ? data.masterSheet.proposedApplications.map((app: Record<string, string>) => ({
                  application: app.application || '',
                  context: app.context || '',
                  originNote:
                    app.originNote === 'sugerido_en_fuente'
                      ? 'sugerido_en_fuente'
                      : 'aplicacion_analista',
                }))
              : [],
          }
        : undefined,
      learningSequence: Array.isArray(data.learningSequence) ? data.learningSequence : [],
      learningObjectives: (data.learningObjectives || []).map(
        (o: { text: string; bloomLevel: string }) => ({
          id: createUid('lo'),
          text: o.text,
          bloomLevel: o.bloomLevel || 'Comprender',
          approval: 'pendiente',
        })
      ),
      concepts: (data.concepts || []).map((c: Record<string, string>) => ({
        id: createUid('con'),
        name: c.name,
        importance: c.importance === 'secundario' ? 'secundario' : 'principal',
        summary: c.summary,
        origin: c.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente',
        evidenceLevel: normalizeEvidenceLevel(c.evidenceLevel, c.origin),
        citations: buildCitationFromRaw(c, segments),
        approval: 'pendiente',
      })),
      definitions: (data.definitions || []).map((d: Record<string, string>) => ({
        id: createUid('def'),
        term: d.term,
        definition: d.definition,
        context: d.context,
        origin: d.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente',
        evidenceLevel: normalizeEvidenceLevel(d.evidenceLevel, d.origin),
        citations: buildCitationFromRaw(d, segments),
        approval: 'pendiente',
      })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      claims: (data.claims || []).map((c: any) => ({
        id: createUid('clm'),
        statement: c.statement,
        evidence: [
          {
            id: createUid('ev'),
            summary: c.evidenceSummary || '',
            dataPoint: c.dataPoint || undefined,
          },
        ],
        confidence:
          c.confidence === 'baja' ? 'baja' : c.confidence === 'media' ? 'media' : 'alta',
        origin: c.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente',
        evidenceLevel: normalizeEvidenceLevel(c.evidenceLevel, c.origin),
        citations: buildCitationFromRaw(c, segments),
        approval: 'pendiente',
      })),
      examples: (data.examples || []).map((e: Record<string, string>) => ({
        id: createUid('ex'),
        title: e.title,
        description: e.description,
        origin: e.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente',
        evidenceLevel: normalizeEvidenceLevel(e.evidenceLevel, e.origin),
        citations: buildCitationFromRaw(e, segments),
        approval: 'pendiente',
      })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      procedures: (data.procedures || []).map((p: any) => ({
        id: createUid('proc'),
        title: p.title,
        goal: p.goal,
        steps: Array.isArray(p.steps) ? p.steps : [],
        origin: p.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente',
        evidenceLevel: normalizeEvidenceLevel(p.evidenceLevel, p.origin),
        citations: buildCitationFromRaw(p, segments),
        approval: 'pendiente',
      })),
      relationships: (data.relationships || []).map((r: Record<string, string>) => ({
        id: createUid('rel'),
        fromConcept: r.fromConcept,
        toConcept: r.toConcept,
        relationLabel: r.relationLabel,
        description: r.description,
        origin: r.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente',
        evidenceLevel: normalizeEvidenceLevel(r.evidenceLevel, r.origin),
        citations: buildCitationFromRaw(r, segments),
        approval: 'pendiente',
      })),
      glossary: (data.glossary || []).map((g: Record<string, string>) => ({
        id: createUid('glo'),
        term: g.term,
        meaning: g.meaning,
        origin: g.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente',
        evidenceLevel: normalizeEvidenceLevel(g.evidenceLevel, g.origin),
        citations: buildCitationFromRaw(g, segments),
        approval: 'pendiente',
      })),
      openQuestions: (data.openQuestions || []).map((q: Record<string, string>) => ({
        id: createUid('q'),
        question: q.question,
        rationale: q.rationale,
        origin: q.origin === 'inferencia_ia' ? 'inferencia_ia' : 'fuente',
        evidenceLevel: normalizeEvidenceLevel(q.evidenceLevel || 'no_verificable', q.origin),
        citations: buildCitationFromRaw(q, segments),
        approval: 'pendiente',
      })),
      contradictions: (data.contradictions || []).map((c: Record<string, string>) => ({
        id: createUid('ctr'),
        topic: c.topic,
        sideA: c.sideA,
        sideB: c.sideB,
        note: c.note,
        evidenceLevel: normalizeEvidenceLevel(c.evidenceLevel, 'fuente'),
        citations: buildCitationFromRaw(c, segments),
        approval: 'revisar',
      })),
      updatedAt: new Date().toISOString(),
    };

    return {
      data: kg,
      log: makeLog(projectConfig.projectId, 'extractKnowledge', model, 'success', durationMs),
    };
  }

  async generateCarousel(
    knowledge: KnowledgeGraph,
    templateConfig: {
      format: CarouselFormat;
      palette: CarouselPalette;
      fontStyle: 'editorial' | 'moderno' | 'tecnico';
      slideCount: number;
    },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<Carousel>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, model, durationMs } = await postJson<any>('/api/ai/generate-carousel', {
      knowledge,
      templateConfig,
      projectConfig,
    });

    const validRoles = ['portada', 'desarrollo', 'resumen', 'cta'];
    const validLayouts = ['centrado', 'dividido', 'tarjeta', 'cita', 'pasos'];

    const carousel: Carousel = {
      id: createUid('car'),
      projectId: projectConfig.projectId,
      title: data.title || `Carrusel: ${projectConfig.name}`,
      format: templateConfig.format,
      palette: templateConfig.palette,
      fontStyle: templateConfig.fontStyle,
      showSlideNumbers: true,
      approval: 'pendiente',
      updatedAt: new Date().toISOString(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      slides: (data.slides || []).map((s: any, idx: number) => ({
        id: createUid('sl'),
        order: idx + 1,
        role: validRoles.includes(s.role) ? s.role : idx === 0 ? 'portada' : 'desarrollo',
        layout: validLayouts.includes(s.layout) ? s.layout : 'centrado',
        eyebrow: s.eyebrow || projectConfig.category.toUpperCase(),
        title: s.title || `Diapositiva ${idx + 1}`,
        subtitle: s.subtitle || '',
        bullets: Array.isArray(s.bullets) ? s.bullets : [],
        footerAuthor: s.footerAuthor || projectConfig.name,
        citationIds: [],
      })),
    };

    return {
      data: carousel,
      log: makeLog(projectConfig.projectId, 'generateCarousel', model, 'success', durationMs),
    };
  }

  async generateVisualSynthesis(
    type: 'sketchnote' | 'infographic' | 'mindmap',
    knowledge: KnowledgeGraph,
    config: {
      sketchnoteStyle?: SketchnoteStyle;
      infographicStructure?: InfographicStructure;
      paletteId?: string;
      layoutMode?: 'radial' | 'jerarquico' | 'flujograma';
    },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<Sketchnote | Infographic | MindMap>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, model, durationMs } = await postJson<any>('/api/ai/generate-visual-synthesis', {
      type,
      knowledge,
      config,
      projectConfig,
    });

    const now = new Date().toISOString();

    if (type === 'mindmap') {
      const validRoles = ['concepto', 'inicio', 'proceso', 'decision', 'fin'];
      const mode = config.layoutMode || 'radial';
      const whiteboardAccents = ['#1E3A5F', '#15803D', '#EA580C', '#CA8A04'];
      const rawNodes = (data.nodes || []).map((n: Record<string, unknown>, idx: number) => {
        const rawRole = String(n.nodeRole || '');
        const nodeRole = validRoles.includes(rawRole)
          ? (rawRole as MindMap['nodes'][0]['nodeRole'])
          : mode === 'flujograma'
          ? idx === 0
            ? 'inicio'
            : 'proceso'
          : 'concepto';
        return {
          id: String(n.id || `n-${idx}`),
          label: String(n.label || `Concepto ${idx + 1}`),
          notes: String(n.notes || ''),
          x: 520,
          y: 340,
          color: String(n.color || whiteboardAccents[idx % whiteboardAccents.length]),
          group: String(n.group || 'General'),
          level: (n.level === 0 || n.level === 1 || n.level === 2 ? n.level : idx === 0 ? 0 : 1) as 0 | 1 | 2,
          nodeRole,
          citationIds: [],
        };
      });
      const rawEdges = (data.edges || []).map((e: Record<string, string>) => ({
        id: createUid('edge'),
        sourceId: e.sourceId,
        targetId: e.targetId,
        label: e.label || 'relaciona',
      }));
      const positionedNodes = applyMindMapLayout(rawNodes, rawEdges, mode);

      const mindmap: MindMap = {
        id: createUid('mm'),
        projectId: projectConfig.projectId,
        title:
          data.title ||
          `${
            mode === 'flujograma'
              ? 'Flujograma'
              : mode === 'jerarquico'
              ? 'Mapa Conceptual'
              : 'Mapa Mental'
          }: ${projectConfig.name}`,
        layoutMode: mode,
        nodes: positionedNodes,
        edges: rawEdges,
        approval: 'pendiente',
        updatedAt: now,
      };
      return {
        data: mindmap,
        log: makeLog(projectConfig.projectId, 'generateMindMap', model, 'success', durationMs),
      };
    }

    if (type === 'sketchnote') {
      const pal =
        SKETCH_PALETTES.find((p) => p.id === config.paletteId) ?? SKETCH_PALETTES[0];
      const validIcons = ['lightbulb', 'target', 'layers', 'compass', 'git-branch', 'check', 'book', 'zap'];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const blocks = (data.blocks || []).map((b: any, idx: number) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        return {
          id: String(b.id || `skb-${idx + 1}`),
          title: String(b.title || `Idea ${idx + 1}`),
          keywords: Array.isArray(b.keywords) ? b.keywords.slice(0, 3) : [],
          summary: String(b.summary || ''),
          icon: (validIcons.includes(b.icon) ? b.icon : 'lightbulb') as Sketchnote['blocks'][0]['icon'],
          x: 60 + col * 320,
          y: 140 + row * 250,
          width: 270,
          color: pal.accents[idx % pal.accents.length],
          highlight: String(b.highlight || ''),
        };
      });
      const connectors = (data.connectors || []).map((c: Record<string, string>) => ({
        id: createUid('skc'),
        fromBlockId: c.fromBlockId,
        toBlockId: c.toBlockId,
        label: c.label || '',
      }));
      const sketchnote: Sketchnote = {
        id: createUid('sk'),
        projectId: projectConfig.projectId,
        title: data.title || projectConfig.name,
        subtitle: data.subtitle || 'Apuntes en pizarra Whiteboard Learning',
        centralIdea: typeof data.centralIdea === 'string' ? data.centralIdea : undefined,
        takeaways: Array.isArray(data.takeaways)
          ? data.takeaways.map((t: unknown) => String(t)).filter(Boolean).slice(0, 4)
          : undefined,
        style: config.sketchnoteStyle || 'whiteboard',
        orientation: 'horizontal',
        density: 'equilibrada',
        paletteId: pal.id,
        blocks,
        connectors,
        approval: 'pendiente',
        updatedAt: now,
      };
      return {
        data: sketchnote,
        log: makeLog(projectConfig.projectId, 'generateSketchnote', model, 'success', durationMs),
      };
    }

    // Infographic
    const infographic: Infographic = {
      id: createUid('inf'),
      projectId: projectConfig.projectId,
      title: data.title || projectConfig.name,
      subtitle: data.subtitle || '',
      structure: config.infographicStructure || 'procesos',
      paletteId: config.paletteId || 'whiteboard-clasico',
      footerSourceNote: data.footerSourceNote || `Fuentes del proyecto: ${projectConfig.name}`,
      approval: 'pendiente',
      updatedAt: now,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      blocks: (data.blocks || []).map((b: any, idx: number) => ({
        id: createUid('ib'),
        order: idx + 1,
        kicker: String(b.kicker || `BLOQUE ${idx + 1}`),
        title: String(b.title || ''),
        metricOrTag: String(b.metricOrTag || ''),
        body: String(b.body || ''),
        group: b.group,
      })),
    };

    return {
      data: infographic,
      log: makeLog(projectConfig.projectId, 'generateInfographic', model, 'success', durationMs),
    };
  }

  async generatePresentation(
    knowledge: KnowledgeGraph,
    config: { theme: Presentation['theme']; slideCount: number },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<Presentation>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, model, durationMs } = await postJson<any>('/api/ai/generate-presentation', {
      knowledge,
      config,
      projectConfig,
    });
    const validLayouts = ['titulo', 'dos_columnas', 'contenido', 'cita', 'cierre'];
    const presentation: Presentation = {
      id: createUid('pres'),
      projectId: projectConfig.projectId,
      title: data.title || projectConfig.name,
      theme: config.theme,
      approval: 'pendiente',
      updatedAt: new Date().toISOString(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      slides: (data.slides || []).map((s: any, idx: number) => ({
        id: createUid('ps'),
        order: idx + 1,
        layout: validLayouts.includes(s.layout) ? s.layout : 'contenido',
        title: s.title || `Diapositiva ${idx + 1}`,
        subtitle: s.subtitle || '',
        bullets: Array.isArray(s.bullets) ? s.bullets : [],
        speakerNotes: s.speakerNotes || '',
        citations: Array.isArray(s.citations) ? s.citations : [],
      })),
    };
    return {
      data: presentation,
      log: makeLog(projectConfig.projectId, 'generatePresentation', model, 'success', durationMs),
    };
  }

  async generateScriptAndStoryboard(
    knowledge: KnowledgeGraph,
    config: {
      targetDurationMinutes: number;
      tone: Storyboard['script']['tone'];
      pacing: Storyboard['script']['pacing'];
    },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<Storyboard>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, model, durationMs } = await postJson<any>('/api/ai/generate-audiovisual', {
      knowledge,
      config,
      projectConfig,
    });

    const storyboard: Storyboard = {
      id: createUid('sb'),
      projectId: projectConfig.projectId,
      title: data.title || `Guion: ${projectConfig.name}`,
      approval: 'pendiente',
      updatedAt: new Date().toISOString(),
      script: {
        id: createUid('scr'),
        targetDurationMinutes: config.targetDurationMinutes,
        tone: config.tone,
        pacing: config.pacing,
        hook: data.hook || '',
        fullMarkdown: data.fullMarkdown || '',
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      scenes: (data.scenes || []).map((sc: any, idx: number) => {
        const validLayouts = ['concept-focus', 'split-diagram', 'step-flow', 'comparison', 'summary-board'];
        const whiteboardLayout = validLayouts.includes(sc.whiteboardLayout)
          ? sc.whiteboardLayout
          : idx === 0
            ? 'concept-focus'
            : 'split-diagram';
        return {
          id: createUid('scn'),
          sceneNumber: sc.sceneNumber || idx + 1,
          durationSeconds: Number(sc.durationSeconds) || 25,
          didacticObjective: sc.didacticObjective || '',
          onScreenText: sc.onScreenText || '',
          narration: sc.narration || '',
          visualDirection: sc.visualDirection || '',
          transition: sc.transition || 'Corte limpio',
          visualStyle: 'whiteboard_learning',
          whiteboardLayout,
          whiteboardElements: Array.isArray(sc.whiteboardElements)
            ? sc.whiteboardElements.map((item: unknown) => String(item).trim()).filter(Boolean)
            : [],
          imagePrompt: sc.imagePrompt || '',
        };
      }),
    };

    return {
      data: storyboard,
      log: makeLog(projectConfig.projectId, 'generateScriptAndStoryboard', model, 'success', durationMs),
    };
  }

  async generateStudyAndAssessment(
    knowledge: KnowledgeGraph,
    config: { difficulty: DepthLevel; questionCount: number; flashcardCount: number },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<{ manual: StudyManual; assessment: Assessment }>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, model, durationMs } = await postJson<any>('/api/ai/generate-study-assessment', {
      knowledge,
      config,
      projectConfig,
    });

    const now = new Date().toISOString();
    const manual: StudyManual = {
      id: createUid('man'),
      projectId: projectConfig.projectId,
      title: data.manual?.title || `Manual: ${projectConfig.name}`,
      overview: data.manual?.overview || '',
      objectives: data.manual?.objectives || [],
      prerequisites: data.manual?.prerequisites || [],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      steps: (data.manual?.steps || []).map((st: any, idx: number) => ({
        id: createUid('ms'),
        stepNumber: st.stepNumber || idx + 1,
        title: st.title || `Paso ${idx + 1}`,
        instructions: st.instructions || '',
        warning: st.warning || undefined,
        tip: st.tip || undefined,
      })),
      troubleshooting: data.manual?.troubleshooting || [],
      glossary: data.manual?.glossary || [],
      approval: 'pendiente',
      updatedAt: now,
    };

    const assessment: Assessment = {
      id: createUid('ass'),
      projectId: projectConfig.projectId,
      title: data.assessment?.title || `Evaluación: ${projectConfig.name}`,
      difficulty: config.difficulty,
      approval: 'pendiente',
      updatedAt: now,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      questions: (data.assessment?.questions || []).map((q: any) => ({
        id: createUid('qq'),
        type: q.type === 'open' ? 'open' : 'multiple_choice',
        difficulty: (['basico', 'intermedio', 'avanzado'].includes(q.difficulty)
          ? q.difficulty
          : config.difficulty) as DepthLevel,
        prompt: q.prompt || '',
        options: Array.isArray(q.options) ? q.options : undefined,
        correctOptionIndex:
          typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0,
        expectedAnswerGuide: q.expectedAnswerGuide || '',
        explanation: q.explanation || '',
        citationRef: q.citationRef || undefined,
      })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      flashcards: (data.assessment?.flashcards || []).map((f: any) => ({
        id: createUid('fc'),
        front: f.front || '',
        back: f.back || '',
        tag: f.tag || 'Concepto',
        mastered: false,
      })),
    };

    return {
      data: { manual, assessment },
      log: makeLog(projectConfig.projectId, 'generateStudyAndAssessment', model, 'success', durationMs),
    };
  }

  async regeneratePartial<T>(
    productionType: 'carousel_slide' | 'presentation_slide' | 'storyboard_scene',
    currentItem: T,
    knowledge: KnowledgeGraph,
    instruction: string,
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<T>> {
    const { data, model, durationMs } = await postJson<T>('/api/ai/regenerate-partial', {
      productionType,
      currentItem,
      knowledge,
      instruction,
      projectConfig,
    });

    return {
      data,
      log: makeLog(projectConfig.projectId, `regeneratePartial:${productionType}`, model, 'success', durationMs),
    };
  }

  async evaluateOpenAnswer(
    questionPrompt: string,
    expectedGuide: string,
    userAnswer: string,
    knowledge: KnowledgeGraph,
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<{ scoreLabel: string; feedback: string; strengths: string[]; improvements: string[] }>> {
    const { data, model, durationMs } = await postJson<{
      scoreLabel: string;
      feedback: string;
      strengths: string[];
      improvements: string[];
    }>('/api/ai/evaluate-open-answer', {
      questionPrompt,
      expectedGuide,
      userAnswer,
      knowledge,
      projectConfig,
    });

    return {
      data,
      log: makeLog(projectConfig.projectId, 'evaluateOpenAnswer', model, 'success', durationMs),
    };
  }

  async generateCriticalAnalysis(
    knowledge: KnowledgeGraph,
    sourcesMeta: Array<{ title: string; workLabel?: string; sourceRole?: string; wordCount: number }>,
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<CriticalAnalysis>> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, model, durationMs } = await postJson<any>('/api/ai/generate-critical-analysis', {
      knowledge,
      sourcesMeta,
      projectConfig,
    });

    const validEvidence = (v: unknown): EvidenceLevel =>
      v === 'en_el_texto' ||
      v === 'interpretacion' ||
      v === 'contexto_externo' ||
      v === 'no_verificable'
        ? v
        : 'interpretacion';

    const analysis: CriticalAnalysis = {
      id: createUid('ca'),
      projectId: projectConfig.projectId,
      title: data.title || `Análisis crítico y acción: ${projectConfig.name}`,
      approval: 'pendiente',
      updatedAt: new Date().toISOString(),
      critique: {
        thesisClarity: data.critique?.thesisClarity || '',
        logicalConsistency: data.critique?.logicalConsistency || '',
        evidenceSufficiency: data.critique?.evidenceSufficiency || '',
        implicitAssumptions: Array.isArray(data.critique?.implicitAssumptions)
          ? data.critique.implicitAssumptions
          : [],
        omittedPerspectives: Array.isArray(data.critique?.omittedPerspectives)
          ? data.critique.omittedPerspectives
          : [],
        strengths: Array.isArray(data.critique?.strengths) ? data.critique.strengths : [],
        weaknesses: Array.isArray(data.critique?.weaknesses) ? data.critique.weaknesses : [],
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      sourceComparisons: (data.sourceComparisons || []).map((cmp: any) => ({
        dimension: String(cmp.dimension || ''),
        synthesisNote: String(cmp.synthesisNote || ''),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        entries: (cmp.entries || []).map((e: any) => ({
          sourceTitle: String(e.sourceTitle || 'Fuente'),
          position: String(e.position || ''),
          evidenceLevel: validEvidence(e.evidenceLevel),
        })),
      })),
      actionPlan: {
        purpose: data.actionPlan?.purpose || '',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        steps: (data.actionPlan?.steps || []).map((st: any, idx: number) => ({
          id: createUid('aps'),
          stepNumber: Number(st.stepNumber) || idx + 1,
          title: String(st.title || `Paso ${idx + 1}`),
          action: String(st.action || ''),
          expectedOutcome: String(st.expectedOutcome || ''),
          indicator: String(st.indicator || ''),
          origin:
            st.origin === 'autor_en_texto' ? 'autor_en_texto' : 'recomendacion_analista',
        })),
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      checklist: (data.checklist || []).map((ck: any) => ({
        id: createUid('chk'),
        item: String(ck.item || ''),
        criterion: String(ck.criterion || ''),
        checked: false,
      })),
      caseStudy: {
        title: data.caseStudy?.title || 'Caso práctico',
        scenario: data.caseStudy?.scenario || '',
        isHypothetical: Boolean(data.caseStudy?.isHypothetical ?? true),
        appliedPrinciples: Array.isArray(data.caseStudy?.appliedPrinciples)
          ? data.caseStudy.appliedPrinciples
          : [],
        expectedLesson: data.caseStudy?.expectedLesson || '',
      },
      onePager: {
        headline: data.onePager?.headline || projectConfig.name,
        coreThesis: data.onePager?.coreThesis || '',
        keyTakeaways: Array.isArray(data.onePager?.keyTakeaways)
          ? data.onePager.keyTakeaways
          : [],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        keyTerms: (data.onePager?.keyTerms || []).map((t: any) => ({
          term: String(t.term || ''),
          brief: String(t.brief || ''),
        })),
        firstStepToday: data.onePager?.firstStepToday || '',
      },
    };

    return {
      data: analysis,
      log: makeLog(projectConfig.projectId, 'generateCriticalAnalysis', model, 'success', durationMs),
    };
  }

  async getImageProviderStatus(): Promise<ImageProviderStatus> {
    const res = await fetch('/api/ai/image-provider-status', { method: 'GET', cache: 'no-store' });
    if (!res.ok) {
      return {
        configured: false,
        reachable: false,
        provider: 'ideogram-oss',
        model: 'ideogram-oss/ideogram4',
        mode: 'http',
        geminiAvailable: false,
        svgAvailable: false,
        message: 'No se pudo consultar el estado del motor de imágenes.',
      };
    }
    return (await res.json()) as ImageProviderStatus;
  }

  async synthesizeNarration(
    text: string,
    options: { voiceName: string; style: string },
    projectId = 'global'
  ): Promise<AIResult<NarrationAudioPayload>> {
    const { data, model, durationMs } = await postJson<NarrationAudioPayload>('/api/ai/tts', {
      text,
      voiceName: options.voiceName,
      style: options.style,
    });
    return {
      data,
      log: makeLog(projectId, 'synthesizeNarration', model, 'success', durationMs),
    };
  }

  async designWhiteboardScenes(
    scenes: Array<{ sceneNumber: number; title: string; narration: string; visualDirection: string }>,
    outputLanguage: string,
    projectId = 'global'
  ): Promise<AIResult<WhiteboardSceneDesign[]>> {
    const { data, model, durationMs } = await postJson<{ scenes?: WhiteboardSceneDesign[] }>(
      '/api/ai/design-whiteboard-scenes',
      { scenes, outputLanguage }
    );
    return {
      data: Array.isArray(data.scenes) ? data.scenes : [],
      log: makeLog(projectId, 'designWhiteboardScenes', model, 'success', durationMs),
    };
  }

  async generateSceneImage(
    prompt: string,
    options?: {
      style?: 'whiteboard_learning' | 'whiteboard_doodle' | 'whiteboard_board' | 'default';
      mode?: ImageGenerationMode;
      width?: number;
      height?: number;
      referenceImageUrl?: string;
      boardStyle?: VisualStyleId;
    },
    projectId = 'global'
  ): Promise<AIResult<GeneratedSceneImagePayload>> {
    const { data, model, durationMs } = await postJson<GeneratedSceneImagePayload>(
      '/api/ai/generate-image',
      {
        prompt,
        style: options?.style ?? 'whiteboard_learning',
        boardStyle: options?.boardStyle,
        mode: options?.mode ?? 'auto',
        width: options?.width ?? 1024,
        height: options?.height ?? 768,
        referenceImageUrl: options?.referenceImageUrl,
      }
    );

    return {
      data,
      log: makeLog(projectId, 'generateSceneImage', model, 'success', durationMs),
    };
  }
}

export const aiProvider: AIProviderAdapter = new GeminiAIProvider();
