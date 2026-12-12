import { useEffect, useMemo, useRef, useState } from 'react';
import rough from 'roughjs';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Loader2,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import {
  Assessment,
  DepthLevel,
  Project,
  StudyManual,
} from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  buildManualHtml,
  buildManualMarkdown,
  exportTextFile,
} from '../../services/export/exportService';
import { QualityAndGuidePanel } from '../../components/QualityAndGuidePanel';
import { WhiteboardBoardCanvas } from '../../components/WhiteboardBoardCanvas';
import { WHITEBOARD_COLORS } from '../../utils/palettes';
import { buildFlashcardsBoardLayout } from '../../utils/whiteboardBoards';

interface AssessmentStudioProps {
  project: Project;
  onUpdateManualsAndAssessments: (
    manuals: StudyManual[],
    assessments: Assessment[],
    snapshotLabel?: string,
    aiLog?: Project['aiLogs'][0]
  ) => void;
}

export function AssessmentStudio({
  project,
  onUpdateManualsAndAssessments,
}: AssessmentStudioProps) {
  const [subTab, setSubTab] = useState<'manual' | 'quiz' | 'flashcards'>('manual');
  const [difficulty, setDifficulty] = useState<DepthLevel>(project.depthLevel);
  const [questionCount, setQuestionCount] = useState(5);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeManual = project.manuals[0] ?? null;
  const activeAssessment = project.assessments[0] ?? null;

  // Quiz state
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [openAnswers, setOpenAnswers] = useState<Record<string, string>>({});
  const [openFeedback, setOpenFeedback] = useState<
    Record<string, { scoreLabel: string; feedback: string; strengths: string[]; improvements: string[] }>
  >({});
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);

  // Flashcards state
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [flashcardViewMode, setFlashcardViewMode] = useState<'card' | 'board'>('card');
  const [revealBoardAnswers, setRevealBoardAnswers] = useState(true);
  const cardFrameSvgRef = useRef<SVGSVGElement | null>(null);
  const cardFrameGroupRef = useRef<SVGGElement | null>(null);

  const handleGenerate = async () => {
    if (!project.knowledge) {
      setErrorMsg('Extrae el Motor de Conocimiento antes de generar el manual y la evaluación.');
      return;
    }
    setErrorMsg(null);
    setGenerating(true);
    try {
      const res = await aiProvider.generateStudyAndAssessment(
        project.knowledge,
        { difficulty, questionCount, flashcardCount: 6 },
        aiProvider.buildConfigFromProject(project)
      );
      onUpdateManualsAndAssessments(
        [res.data.manual, ...project.manuals],
        [res.data.assessment, ...project.assessments],
        `Manual y evaluación (${difficulty}) generados`,
        res.log
      );
      setCardIdx(0);
      setFlipped(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando evaluación.');
    } finally {
      setGenerating(false);
    }
  };

  const handleEvaluateOpen = async (qId: string, prompt: string, expectedGuide: string) => {
    const answer = (openAnswers[qId] ?? '').trim();
    if (!answer || !project.knowledge) return;
    setEvaluatingId(qId);
    setErrorMsg(null);
    try {
      const res = await aiProvider.evaluateOpenAnswer(
        prompt,
        expectedGuide,
        answer,
        project.knowledge,
        aiProvider.buildConfigFromProject(project)
      );
      setOpenFeedback((prev) => ({ ...prev, [qId]: res.data }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error evaluando respuesta abierta.');
    } finally {
      setEvaluatingId(null);
    }
  };

  const toggleFlashcardMastered = (cardId: string) => {
    if (!activeAssessment) return;
    const updatedAssessment: Assessment = {
      ...activeAssessment,
      flashcards: activeAssessment.flashcards.map((fc) =>
        fc.id === cardId ? { ...fc, mastered: !fc.mastered } : fc
      ),
      updatedAt: new Date().toISOString(),
    };
    onUpdateManualsAndAssessments(
      project.manuals,
      project.assessments.map((a) => (a.id === activeAssessment.id ? updatedAssessment : a))
    );
  };

  const cards = activeAssessment?.flashcards ?? [];
  const currentCard = cards[cardIdx] ?? null;

  const flashcardBoardLayout = useMemo(() => {
    if (!activeAssessment || cards.length === 0) return null;
    return buildFlashcardsBoardLayout(activeAssessment.title, cards, revealBoardAnswers);
  }, [activeAssessment, cards, revealBoardAnswers]);

  useEffect(() => {
    const svg = cardFrameSvgRef.current;
    const group = cardFrameGroupRef.current;
    if (!svg || !group || !currentCard || subTab !== 'flashcards' || flashcardViewMode !== 'card') {
      return;
    }

    while (group.firstChild) {
      group.removeChild(group.firstChild);
    }

    const rc = rough.svg(svg);
    const frameStroke = currentCard.mastered
      ? WHITEBOARD_COLORS.green
      : flipped
      ? WHITEBOARD_COLORS.orange
      : WHITEBOARD_COLORS.ink;

    group.appendChild(
      rc.rectangle(8, 8, 584, 244, {
        stroke: frameStroke,
        strokeWidth: 2.1,
        fill: '#FFFFFF',
        fillStyle: 'solid',
        roughness: 1.05,
        bowing: 0.9,
        seed: cardIdx + 70,
      })
    );

    group.appendChild(
      rc.line(36, 56, 564, 55, {
        stroke: WHITEBOARD_COLORS.ink,
        strokeWidth: 1.25,
        roughness: 0.9,
        seed: cardIdx + 170,
      })
    );
  }, [cardIdx, currentCard, flashcardViewMode, flipped, subTab]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Guías de Estudio, Manuales y Evaluación
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Manuales paso a paso exportables, cuestionarios con retroalimentación IA y flashcards activas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Dificultad de evaluación"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as DepthLevel)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="basico">Dificultad: Básica</option>
            <option value="intermedio">Dificultad: Intermedia</option>
            <option value="avanzado">Dificultad: Avanzada</option>
          </select>

          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
            <span>Preguntas:</span>
            <input
              type="number"
              min={3}
              max={12}
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value) || 5)}
              className="w-14 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-mono-tabular dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>

          <button
            type="button"
            disabled={generating || !project.knowledge}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Generar manual y evaluación
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit dark:bg-slate-900">
        {(
          [
            ['manual', 'Manual paso a paso'],
            ['quiz', 'Cuestionario interactivo'],
            ['flashcards', 'Flashcards'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              subTab === id
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* MANUAL TAB */}
      {subTab === 'manual' && (
        !activeManual ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            No hay manual generado en este proyecto todavía.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  {activeManual.title}
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {activeManual.overview}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    exportTextFile(
                      buildManualMarkdown(activeManual),
                      `${activeManual.title.toLowerCase().replace(/\s+/g, '-')}.md`,
                      'text/markdown;charset=utf-8'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Markdown
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportTextFile(
                      buildManualHtml(activeManual),
                      `${activeManual.title.toLowerCase().replace(/\s+/g, '-')}.html`,
                      'text/html;charset=utf-8'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  HTML
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Objetivos
                </h4>
                <ul className="mt-2 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {activeManual.objectives.map((o, i) => (
                    <li key={i}>• {o}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Requisitos previos
                </h4>
                <ul className="mt-2 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {activeManual.prerequisites.map((p, i) => (
                    <li key={i}>• {p}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="space-y-3">
              {activeManual.steps.map((st) => (
                <div
                  key={st.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Paso {st.stepNumber}: {st.title}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {st.instructions}
                  </p>
                  {st.warning && (
                    <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                      Advertencia: {st.warning}
                    </p>
                  )}
                  {st.tip && (
                    <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                      Consejo: {st.tip}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Solución de problemas
                </h4>
                <div className="mt-2 space-y-2.5">
                  {activeManual.troubleshooting.map((t, i) => (
                    <div key={i} className="text-xs">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{t.problem}</div>
                      <div className="text-slate-600 dark:text-slate-400">{t.solution}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Glosario del manual
                </h4>
                <div className="mt-2 space-y-2">
                  {activeManual.glossary.map((g, i) => (
                    <div key={i} className="text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{g.term}:</span>{' '}
                      <span className="text-slate-600 dark:text-slate-400">{g.definition}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )
      )}

      {/* QUIZ TAB */}
      {subTab === 'quiz' && (
        !activeAssessment ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            No hay cuestionarios generados en este proyecto todavía.
          </div>
        ) : (
          <div className="space-y-4">
            {activeAssessment.questions.map((q, idx) => {
              const chosen = selectedAnswers[q.id];
              const isCorrect =
                q.type === 'multiple_choice' && chosen !== undefined && chosen === q.correctOptionIndex;
              const fb = openFeedback[q.id];

              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-mono-tabular font-semibold">
                      Pregunta {idx + 1} · {q.type === 'multiple_choice' ? 'Opción múltiple' : 'Pregunta abierta'} · Nivel {q.difficulty}
                    </span>
                    {q.citationRef && <span>{q.citationRef}</span>}
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{q.prompt}</p>

                  {q.type === 'multiple_choice' && q.options ? (
                    <div className="space-y-2">
                      {q.options.map((opt, oIdx) => {
                        const isPicked = chosen === oIdx;
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            onClick={() => setSelectedAnswers((prev) => ({ ...prev, [q.id]: oIdx }))}
                            className={`w-full rounded-lg border px-3.5 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                              isPicked
                                ? oIdx === q.correctOptionIndex
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                                  : 'border-red-400 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200'
                                : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                      {chosen !== undefined && (
                        <div
                          className={`rounded-lg p-3 text-xs ${
                            isCorrect
                              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'
                          }`}
                        >
                          <span className="font-semibold">
                            {isCorrect ? 'Correcto: ' : 'Revisión: '}
                          </span>
                          {q.explanation}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <textarea
                        rows={3}
                        value={openAnswers[q.id] ?? ''}
                        onChange={(e) =>
                          setOpenAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="Escribe tu respuesta argumentada aquí..."
                        className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={evaluatingId === q.id || !(openAnswers[q.id] ?? '').trim()}
                        onClick={() =>
                          void handleEvaluateOpen(q.id, q.prompt, q.expectedAnswerGuide)
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                      >
                        {evaluatingId === q.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        Evaluar respuesta con IA
                      </button>

                      {fb && (
                        <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3.5 text-xs space-y-1.5 dark:border-blue-900/50 dark:bg-blue-950/30">
                          <div className="font-semibold text-blue-900 dark:text-blue-200">
                            Valoración: {fb.scoreLabel}
                          </div>
                          <p className="text-slate-700 dark:text-slate-300">{fb.feedback}</p>
                          {fb.strengths.length > 0 && (
                            <p className="text-emerald-700 dark:text-emerald-300">
                              Aciertos: {fb.strengths.join(' · ')}
                            </p>
                          )}
                          {fb.improvements.length > 0 && (
                            <p className="text-amber-700 dark:text-amber-300">
                              A reforzar: {fb.improvements.join(' · ')}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {/* FLASHCARDS TAB */}
      {subTab === 'flashcards' && (
        !currentCard ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            No hay flashcards generadas en este proyecto.
          </div>
        ) : (
          <div className="space-y-4 py-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setFlashcardViewMode('card')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    flashcardViewMode === 'card'
                      ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Tarjeta interactiva
                </button>
                <button
                  type="button"
                  onClick={() => setFlashcardViewMode('board')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    flashcardViewMode === 'board'
                      ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Pizarra completa (SVG/PNG)
                </button>
              </div>

              {flashcardViewMode === 'board' && (
                <button
                  type="button"
                  onClick={() => setRevealBoardAnswers((r) => !r)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1E3A5F] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 cursor-pointer whitespace-nowrap"
                >
                  {revealBoardAnswers ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      Ocultar respuestas para practicar
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      Mostrar respuestas en pizarra
                    </>
                  )}
                </button>
              )}
            </div>

            {flashcardViewMode === 'card' ? (
              <div className="mx-auto max-w-2xl space-y-4 py-2">
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    Tarjeta {cardIdx + 1} de {cards.length} · {currentCard.tag}
                  </span>
                  <span className="font-mono-tabular">
                    Dominadas: {cards.filter((c) => c.mastered).length}/{cards.length}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  data-testid="whiteboard-flashcard-button"
                  className="relative flex min-h-[260px] w-full flex-col justify-between overflow-hidden rounded-xl bg-white p-8 text-left transition-transform hover:scale-[1.006] cursor-pointer"
                >
                  <svg
                    ref={cardFrameSvgRef}
                    viewBox="0 0 600 260"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  >
                    <path
                      d="M 22 18 Q 140 13 245 18 L 241 44 Q 140 48 20 43 Z"
                      fill={
                        currentCard.mastered
                          ? WHITEBOARD_COLORS.greenTint
                          : flipped
                          ? WHITEBOARD_COLORS.orangeTint
                          : WHITEBOARD_COLORS.yellowHighlight
                      }
                    />
                    <g ref={cardFrameGroupRef} />
                  </svg>

                  <div className="relative z-10 flex items-center justify-between gap-3">
                    <span
                      style={{ fontFamily: 'Caveat, Plus Jakarta Sans, cursive' }}
                      className={`text-xl font-bold ${
                        currentCard.mastered
                          ? 'text-[#15803D]'
                          : flipped
                          ? 'text-[#EA580C]'
                          : 'text-[#1E3A5F]'
                      }`}
                    >
                      {flipped ? 'Respuesta clave en pizarra' : 'Pregunta / Concepto'}
                    </span>
                    <span className="font-mono-tabular text-xs font-semibold text-[#486581]">
                      #{String(cardIdx + 1).padStart(2, '0')} · {currentCard.tag}
                    </span>
                  </div>

                  <div className="relative z-10 my-auto py-4 text-center">
                    <p className="font-display text-lg sm:text-xl font-bold leading-snug text-[#1E3A5F]">
                      {flipped ? currentCard.back : currentCard.front}
                    </p>
                  </div>

                  <div className="relative z-10 flex items-center justify-between text-xs text-[#486581]">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <RotateCw className="h-3.5 w-3.5" />
                      {flipped ? 'Haz clic para volver a la pregunta' : 'Haz clic para revelar la respuesta'}
                    </span>
                    <span className={`font-semibold ${currentCard.mastered ? 'text-[#15803D]' : 'text-[#486581]'}`}>
                      {currentCard.mastered ? '✓ Dominada' : 'En repaso'}
                    </span>
                  </div>
                </button>

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={cardIdx === 0}
                    onClick={() => {
                      setCardIdx((i) => Math.max(0, i - 1));
                      setFlipped(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Anterior
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleFlashcardMastered(currentCard.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                      currentCard.mastered
                        ? 'bg-[#15803D] text-white'
                        : 'border border-slate-200 bg-white text-[#1E3A5F] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {currentCard.mastered ? 'Dominada' : 'Marcar como dominada'}
                  </button>

                  <button
                    type="button"
                    disabled={cardIdx === cards.length - 1}
                    onClick={() => {
                      setCardIdx((i) => Math.min(cards.length - 1, i + 1));
                      setFlipped(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Siguiente
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              flashcardBoardLayout && (
                <WhiteboardBoardCanvas
                  layout={flashcardBoardLayout}
                  exportBaseName={`${activeAssessment?.title ?? 'flashcards'}-flashcards`}
                  testId="flashcards-whiteboard-svg"
                />
              )
            )}
          </div>
        )
      )}

      {subTab === 'manual' && activeManual && (
        <QualityAndGuidePanel
          target={{ kind: 'manual', data: activeManual }}
          knowledge={project.knowledge}
          kindLabel="Manual paso a paso"
          title={activeManual.title}
          styleOrStructure="Guía operativa con objetivos, advertencias y glosario"
          keyIdeas={activeManual.steps.map((st) => `Paso ${st.stepNumber}: ${st.title}`)}
          targetAudience={project.targetAudience}
        />
      )}

      {subTab !== 'manual' && activeAssessment && (
        <QualityAndGuidePanel
          target={{ kind: 'assessment', data: activeAssessment }}
          knowledge={project.knowledge}
          kindLabel="Evaluación y flashcards de recuperación activa"
          title={activeAssessment.title}
          styleOrStructure={`Dificultad ${activeAssessment.difficulty}`}
          keyIdeas={activeAssessment.questions.map((q) => q.prompt)}
          targetAudience={project.targetAudience}
        />
      )}
    </div>
  );
}
