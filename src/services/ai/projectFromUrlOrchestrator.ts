import {
  Infographic,
  KnowledgeGraph,
  MindMap,
  Project,
  Sketchnote,
  StudioGenerationTask,
  StudioOptionKey,
  VersionSnapshot,
} from '../../types';
import { createUid } from '../../utils/knowledgeHelpers';
import { CAROUSEL_PALETTES, SKETCH_PALETTES } from '../../utils/palettes';
import { STUDIO_OPTION_DEFINITIONS } from '../../utils/urlResource';
import { aiProvider } from './GeminiAIProvider';

export function buildInitialStudioTasks(
  selectedOptions: StudioOptionKey[],
  includeKnowledge = true
): StudioGenerationTask[] {
  const tasks: StudioGenerationTask[] = [];
  if (includeKnowledge) {
    tasks.push({
      key: 'knowledge',
      label: 'Motor de Conocimiento',
      status: 'pending',
    });
  }
  for (const def of STUDIO_OPTION_DEFINITIONS) {
    if (selectedOptions.includes(def.key)) {
      tasks.push({
        key: def.key,
        label: def.label,
        status: 'pending',
      });
    }
  }
  return tasks;
}

function makeSnapshot(
  projectId: string,
  productKind: VersionSnapshot['productKind'],
  productId: string,
  label: string,
  payload: unknown
): VersionSnapshot {
  return {
    id: createUid('ver'),
    projectId,
    productKind,
    productId,
    label,
    createdAt: new Date().toISOString(),
    payload: JSON.parse(JSON.stringify(payload)),
  };
}

export interface PipelineCallbacks {
  mutateProject: (projectId: string, updater: (current: Project) => Project) => Promise<void>;
  onTasksChange: (tasks: StudioGenerationTask[]) => void;
  onKnowledgeReady?: (projectId: string) => void;
}

export async function runStudioOptionsPipeline(
  initialProject: Project,
  selectedOptions: StudioOptionKey[],
  callbacks: PipelineCallbacks
): Promise<void> {
  const needsKnowledge = !initialProject.knowledge;
  let tasks = buildInitialStudioTasks(selectedOptions, needsKnowledge);

  const setTaskState = (
    key: StudioGenerationTask['key'],
    patch: Partial<StudioGenerationTask>
  ) => {
    tasks = tasks.map((t) => (t.key === key ? { ...t, ...patch } : t));
    callbacks.onTasksChange(tasks);
  };

  callbacks.onTasksChange(tasks);

  const projectConfig = aiProvider.buildConfigFromProject(initialProject);
  let knowledge: KnowledgeGraph | null = initialProject.knowledge;

  if (!knowledge) {
    setTaskState('knowledge', { status: 'running', error: undefined });
    try {
      const segments = initialProject.sources.flatMap((src) =>
        src.segments.map((segment) => ({
          sourceId: src.id,
          sourceTitle: src.title,
          segment,
        }))
      );
      const res = await aiProvider.extractKnowledge(segments, projectConfig);
      knowledge = res.data;
      const snap = makeSnapshot(
        initialProject.id,
        'knowledge',
        knowledge.id,
        'Extracción inicial desde enlace',
        knowledge
      );
      await callbacks.mutateProject(initialProject.id, (curr) => ({
        ...curr,
        knowledge: res.data,
        versions: [snap, ...curr.versions].slice(0, 20),
        aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
        updatedAt: new Date().toISOString(),
      }));
      setTaskState('knowledge', { status: 'done' });
      callbacks.onKnowledgeReady?.(initialProject.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error extrayendo conocimiento';
      setTaskState('knowledge', { status: 'error', error: msg });
      for (const opt of selectedOptions) {
        setTaskState(opt, {
          status: 'error',
          error: 'Requiere completar el Motor de Conocimiento primero.',
        });
      }
      return;
    }
  }

  const activeKnowledge = knowledge;

  const runOption = async (opt: StudioOptionKey): Promise<void> => {
    setTaskState(opt, { status: 'running', error: undefined });
    try {
      if (opt === 'carousel') {
        const res = await aiProvider.generateCarousel(
          activeKnowledge,
          {
            format: '1080x1350',
            palette: CAROUSEL_PALETTES[0],
            fontStyle: 'moderno',
            slideCount: 6,
          },
          projectConfig
        );
        await callbacks.mutateProject(initialProject.id, (curr) => {
          const next = [res.data, ...curr.carousels];
          const snap = makeSnapshot(curr.id, 'carousel', res.data.id, 'Carrusel desde enlace', next);
          return {
            ...curr,
            carousels: next,
            versions: [snap, ...curr.versions].slice(0, 20),
            aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
            updatedAt: new Date().toISOString(),
          };
        });
      } else if (opt === 'mindmap') {
        const res = await aiProvider.generateVisualSynthesis(
          'mindmap',
          activeKnowledge,
          { layoutMode: 'radial' },
          projectConfig
        );
        const mm = res.data as MindMap;
        await callbacks.mutateProject(initialProject.id, (curr) => {
          const next = [mm, ...curr.mindMaps];
          const snap = makeSnapshot(curr.id, 'mindmap', mm.id, 'Mapa mental desde enlace', next);
          return {
            ...curr,
            mindMaps: next,
            versions: [snap, ...curr.versions].slice(0, 20),
            aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
            updatedAt: new Date().toISOString(),
          };
        });
      } else if (opt === 'sketchnote') {
        const res = await aiProvider.generateVisualSynthesis(
          'sketchnote',
          activeKnowledge,
          { sketchnoteStyle: 'cuaderno', paletteId: SKETCH_PALETTES[0].id },
          projectConfig
        );
        const sk = res.data as Sketchnote;
        await callbacks.mutateProject(initialProject.id, (curr) => {
          const next = [sk, ...curr.sketchnotes];
          const snap = makeSnapshot(curr.id, 'sketchnote', sk.id, 'Sketchnote desde enlace', next);
          return {
            ...curr,
            sketchnotes: next,
            versions: [snap, ...curr.versions].slice(0, 20),
            aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
            updatedAt: new Date().toISOString(),
          };
        });
      } else if (opt === 'infographic') {
        const res = await aiProvider.generateVisualSynthesis(
          'infographic',
          activeKnowledge,
          { infographicStructure: 'procesos', paletteId: SKETCH_PALETTES[1].id },
          projectConfig
        );
        const inf = res.data as Infographic;
        await callbacks.mutateProject(initialProject.id, (curr) => {
          const next = [inf, ...curr.infographics];
          const snap = makeSnapshot(curr.id, 'infographic', inf.id, 'Infografía desde enlace', next);
          return {
            ...curr,
            infographics: next,
            versions: [snap, ...curr.versions].slice(0, 20),
            aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
            updatedAt: new Date().toISOString(),
          };
        });
      } else if (opt === 'presentation') {
        const res = await aiProvider.generatePresentation(
          activeKnowledge,
          { theme: 'estudio_claro', slideCount: 5 },
          projectConfig
        );
        await callbacks.mutateProject(initialProject.id, (curr) => {
          const next = [res.data, ...curr.presentations];
          const snap = makeSnapshot(curr.id, 'presentation', res.data.id, 'Presentación desde enlace', next);
          return {
            ...curr,
            presentations: next,
            versions: [snap, ...curr.versions].slice(0, 20),
            aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
            updatedAt: new Date().toISOString(),
          };
        });
      } else if (opt === 'audiovisual') {
        const res = await aiProvider.generateScriptAndStoryboard(
          activeKnowledge,
          { targetDurationMinutes: 2, tone: 'didactico', pacing: 'dinamico' },
          projectConfig
        );
        await callbacks.mutateProject(initialProject.id, (curr) => {
          const next = [res.data, ...curr.storyboards];
          const snap = makeSnapshot(curr.id, 'audiovisual', res.data.id, 'Guion desde enlace', next);
          return {
            ...curr,
            storyboards: next,
            versions: [snap, ...curr.versions].slice(0, 20),
            aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
            updatedAt: new Date().toISOString(),
          };
        });
      } else if (opt === 'studyAssessment') {
        const res = await aiProvider.generateStudyAndAssessment(
          activeKnowledge,
          { difficulty: initialProject.depthLevel, questionCount: 5, flashcardCount: 6 },
          projectConfig
        );
        await callbacks.mutateProject(initialProject.id, (curr) => {
          const nextManuals = [res.data.manual, ...curr.manuals];
          const nextAssessments = [res.data.assessment, ...curr.assessments];
          const snap = makeSnapshot(
            curr.id,
            'assessment',
            res.data.assessment.id,
            'Manual y evaluación desde enlace',
            nextAssessments
          );
          return {
            ...curr,
            manuals: nextManuals,
            assessments: nextAssessments,
            versions: [snap, ...curr.versions].slice(0, 20),
            aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
            updatedAt: new Date().toISOString(),
          };
        });
      } else if (opt === 'analysis') {
        const res = await aiProvider.generateCriticalAnalysis(
          activeKnowledge,
          initialProject.sources.map((s) => ({
            title: s.title,
            workLabel: s.workLabel,
            sourceRole: s.sourceRole,
            wordCount: s.metadata.wordCount || 0,
          })),
          projectConfig
        );
        await callbacks.mutateProject(initialProject.id, (curr) => {
          const next = [res.data, ...(curr.criticalAnalyses ?? [])];
          const snap = makeSnapshot(
            curr.id,
            'analysis',
            res.data.id,
            'Análisis crítico y plan desde enlace',
            next
          );
          return {
            ...curr,
            criticalAnalyses: next,
            versions: [snap, ...curr.versions].slice(0, 20),
            aiLogs: [res.log, ...curr.aiLogs].slice(0, 30),
            updatedAt: new Date().toISOString(),
          };
        });
      }

      setTaskState(opt, { status: 'done' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error generando opción de Studio';
      setTaskState(opt, { status: 'error', error: msg });
    }
  };

  const MAX_CONCURRENCY = 2;
  let cursor = 0;
  const workerCount = Math.min(MAX_CONCURRENCY, selectedOptions.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < selectedOptions.length) {
        const currentIndex = cursor;
        cursor += 1;
        await runOption(selectedOptions[currentIndex]);
      }
    })
  );
}
