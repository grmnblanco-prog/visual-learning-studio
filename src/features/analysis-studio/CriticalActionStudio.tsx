import { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileCode2,
  Loader2,
  Sparkles,
  Square,
} from 'lucide-react';
import { CriticalAnalysis, Project } from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  buildCriticalAnalysisHtml,
  buildCriticalAnalysisMarkdown,
  exportTextFile,
} from '../../services/export/exportService';
import { EVIDENCE_LEVEL_META, SCOPE_FOOTER_DISCLAIMER } from '../../utils/editorialQuality';
import { QualityAndGuidePanel } from '../../components/QualityAndGuidePanel';
import { WhiteboardBoardCanvas } from '../../components/WhiteboardBoardCanvas';
import { WHITEBOARD_COLORS } from '../../utils/palettes';
import {
  buildActionPlanBoardLayout,
  buildCritiqueBoardLayout,
} from '../../utils/whiteboardBoards';

interface CriticalActionStudioProps {
  project: Project;
  onUpdateAnalyses: (
    items: CriticalAnalysis[],
    snapshotLabel?: string,
    aiLog?: Project['aiLogs'][0]
  ) => void;
}

type AnalysisSubTab = 'critique' | 'comparison' | 'action' | 'case_onepager';

export function CriticalActionStudio({
  project,
  onUpdateAnalyses,
}: CriticalActionStudioProps) {
  const analyses = project.criticalAnalyses ?? [];
  const [selectedId, setSelectedId] = useState(analyses[0]?.id ?? '');
  const activeAnalysis =
    analyses.find((a) => a.id === selectedId) ?? analyses[0] ?? null;

  const [subTab, setSubTab] = useState<AnalysisSubTab>('critique');
  const [boardViewMode, setBoardViewMode] = useState<'board' | 'editable'>('board');
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const critiqueBoardLayout = useMemo(() => {
    if (!activeAnalysis) return null;
    return buildCritiqueBoardLayout(activeAnalysis);
  }, [activeAnalysis]);

  const actionPlanBoardLayout = useMemo(() => {
    if (!activeAnalysis) return null;
    return buildActionPlanBoardLayout(activeAnalysis);
  }, [activeAnalysis]);

  const handleGenerate = async () => {
    if (!project.knowledge) {
      setErrorMsg('Extrae el Motor de Conocimiento antes de generar análisis crítico y plan.');
      return;
    }
    setErrorMsg(null);
    setGenerating(true);
    try {
      const sourcesMeta = project.sources.map((s) => ({
        title: s.title,
        workLabel: s.workLabel,
        sourceRole: s.sourceRole,
        wordCount: s.metadata.wordCount,
      }));
      const res = await aiProvider.generateCriticalAnalysis(
        project.knowledge,
        sourcesMeta,
        aiProvider.buildConfigFromProject(project)
      );
      const next = [...analyses, res.data];
      onUpdateAnalyses(next, `Análisis crítico generado: ${res.data.title}`, res.log);
      setSelectedId(res.data.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo generar el análisis crítico.');
    } finally {
      setGenerating(false);
    }
  };

  const toggleChecklistItem = (itemId: string) => {
    if (!activeAnalysis) return;
    const updatedList = analyses.map((a) =>
      a.id === activeAnalysis.id
        ? {
            ...a,
            checklist: a.checklist.map((c) =>
              c.id === itemId ? { ...c, checked: !c.checked } : c
            ),
            updatedAt: new Date().toISOString(),
          }
        : a
    );
    onUpdateAnalyses(updatedList);
  };

  const completedChecklistCount = activeAnalysis
    ? activeAnalysis.checklist.filter((c) => c.checked).length
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Análisis Crítico, Comparativa y Plan de Acción
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Evalúa solidez argumental, contrasta múltiples obras sin mezclarlas y convierte las ideas en pasos verificables.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {analyses.length > 1 && (
            <select
              aria-label="Seleccionar análisis crítico"
              value={activeAnalysis?.id ?? ''}
              onChange={(e) => setSelectedId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {analyses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          )}

          {activeAnalysis && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportTextFile(
                    buildCriticalAnalysisMarkdown(activeAnalysis),
                    `${activeAnalysis.title.toLowerCase().replace(/\s+/g, '-')}.md`,
                    'text/markdown;charset=utf-8'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Markdown
              </button>
              <button
                type="button"
                onClick={() =>
                  exportTextFile(
                    buildCriticalAnalysisHtml(activeAnalysis),
                    `${activeAnalysis.title.toLowerCase().replace(/\s+/g, '-')}.html`,
                    'text/html;charset=utf-8'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                HTML
              </button>
            </>
          )}

          <button
            type="button"
            disabled={generating || !project.knowledge}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600 cursor-pointer whitespace-nowrap shrink-0"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {generating ? 'Generando análisis...' : 'Generar análisis crítico y plan con IA'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {!activeAnalysis ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Aún no has generado un análisis crítico y plan de acción.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Haz clic en &ldquo;Generar análisis crítico y plan con IA&rdquo; para auditar argumentos, comparar fuentes y obtener una guía accionable en una página.
          </p>
        </div>
      ) : (
        <>
          {/* Sub-tab selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
              {(
                [
                  ['critique', 'Crítica y Supuestos'],
                  ['comparison', 'Comparativa entre Fuentes'],
                  ['action', 'Plan de Acción y Checklist'],
                  ['case_onepager', 'Caso de Estudio y One-Pager'],
                ] as Array<[AnalysisSubTab, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    subTab === key
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {(subTab === 'critique' || subTab === 'action') && (
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setBoardViewMode('board')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      boardViewMode === 'board'
                        ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Pizarra Whiteboard (SVG/PNG)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBoardViewMode('editable')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      boardViewMode === 'editable'
                        ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Fichas y checklist
                  </button>
                </div>
              )}

              <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                Checklist: {completedChecklistCount}/{activeAnalysis.checklist.length} completados
              </div>
            </div>
          </div>

          {subTab === 'critique' && (
            boardViewMode === 'board' && critiqueBoardLayout ? (
              <WhiteboardBoardCanvas
                layout={critiqueBoardLayout}
                exportBaseName={`${activeAnalysis.title}-critica`}
                testId="critique-whiteboard-svg"
              />
            ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F]">
                    Claridad de tesis
                  </div>
                  <div className="mt-1 h-[2px] w-14 bg-[#1E3A5F]" />
                  <p className="mt-2 text-xs leading-relaxed text-[#0F2942]">
                    {activeAnalysis.critique.thesisClarity}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F]">
                    Consistencia lógica
                  </div>
                  <div className="mt-1 h-[2px] w-14 bg-[#15803D]" />
                  <p className="mt-2 text-xs leading-relaxed text-[#0F2942]">
                    {activeAnalysis.critique.logicalConsistency}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F]">
                    Suficiencia de evidencia
                  </div>
                  <div className="mt-1 h-[2px] w-14 bg-[#EA580C]" />
                  <p className="mt-2 text-xs leading-relaxed text-[#0F2942]">
                    {activeAnalysis.critique.evidenceSufficiency}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[#15803D]/35 bg-white p-4">
                  <h3 className="text-sm font-bold text-[#15803D]">
                    + Fortalezas argumentales
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#0F2942]">
                    {activeAnalysis.critique.strengths.map((s, idx) => (
                      <li key={idx}>+ {s}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-[#EA580C]/40 bg-white p-4">
                  <h3 className="text-sm font-bold text-[#EA580C]">
                    ! Debilidades o límites de evidencia
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#0F2942]">
                    {activeAnalysis.critique.weaknesses.map((w, idx) => (
                      <li key={idx}>! {w}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-[#1E3A5F]/35 bg-white p-4">
                  <h3 className="text-sm font-bold text-[#1E3A5F]">
                    ~ Supuestos implícitos detectados
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#0F2942]">
                    {activeAnalysis.critique.implicitAssumptions.map((a, idx) => (
                      <li key={idx}>• {a}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-[#CA8A04]/50 bg-white p-4">
                  <h3 className="inline-block bg-[#FEF08A] px-1.5 py-0.5 text-sm font-bold text-[#1E3A5F]">
                    ? Perspectivas omitidas y preguntas
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#0F2942]">
                    {activeAnalysis.critique.omittedPerspectives.map((p, idx) => (
                      <li key={idx}>? {p}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
            )
          )}

          {subTab === 'comparison' && (
            <div className="space-y-4">
              {activeAnalysis.sourceComparisons.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  No se detectaron dimensiones comparativas en este análisis. Carga dos o más fuentes y regenera el análisis crítico.
                </div>
              ) : (
                activeAnalysis.sourceComparisons.map((cmp, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {cmp.dimension}
                    </h3>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {cmp.entries.map((entry, eIdx) => {
                        const meta = EVIDENCE_LEVEL_META[entry.evidenceLevel] ?? EVIDENCE_LEVEL_META.en_el_texto;
                        return (
                          <div
                            key={eIdx}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                          >
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {entry.sourceTitle}
                            </div>
                            <div className={`mt-0.5 text-[11px] font-medium ${meta.toneClass}`}>
                              Nivel de evidencia: {meta.label}
                            </div>
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                              {entry.position}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                    <div className="border-t border-slate-100 pt-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">Síntesis comparativa:</span>{' '}
                      {cmp.synthesisNote}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {subTab === 'action' && (
            <div className="space-y-4">
              {boardViewMode === 'board' && actionPlanBoardLayout && (
                <WhiteboardBoardCanvas
                  layout={actionPlanBoardLayout}
                  exportBaseName={`${activeAnalysis.title}-plan-accion`}
                  testId="actionplan-whiteboard-svg"
                />
              )}

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="lg:col-span-7 space-y-3">
                  <div className="rounded-xl border border-[#1E3A5F]/30 bg-white p-4">
                    <div
                      style={{ backgroundColor: WHITEBOARD_COLORS.yellowHighlight }}
                      className="inline-block px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F]"
                    >
                      Propósito del plan
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-[#1E3A5F]">
                      {activeAnalysis.actionPlan.purpose}
                    </p>
                  </div>

                  <div className="space-y-3">
                    {activeAnalysis.actionPlan.steps.map((step) => (
                      <div
                        key={step.id}
                        className="rounded-xl border border-slate-200 bg-white p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono-tabular text-xs font-bold text-[#1E3A5F]">
                            PASO {String(step.stepNumber).padStart(2, '0')}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              step.origin === 'autor_en_texto'
                                ? 'text-[#15803D]'
                                : 'text-[#1E3A5F]'
                            }`}
                          >
                            {step.origin === 'autor_en_texto'
                              ? 'Respaldo: En el texto'
                              : 'Aplicación práctica sugerida'}
                          </span>
                        </div>
                        <h4 className="mt-1 text-sm font-bold text-[#1E3A5F]">
                          {step.title}
                        </h4>
                        <p className="mt-1 text-xs leading-relaxed text-[#0F2942]">
                          {step.action}
                        </p>
                        <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-slate-100 pt-2.5 text-[11px] sm:grid-cols-2">
                          <div className="text-[#334E68]">
                            <span className="font-semibold text-[#1E3A5F]">
                              Resultado esperado:
                            </span>{' '}
                            {step.expectedOutcome}
                          </div>
                          <div className="text-[#334E68]">
                            <span className="font-semibold text-[#EA580C]">
                              Indicador:
                            </span>{' '}
                            {step.indicator}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-[#1E3A5F]">
                        Checklist de verificación
                      </h3>
                      <span className="font-mono-tabular text-xs font-semibold text-[#486581]">
                        {completedChecklistCount}/{activeAnalysis.checklist.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {activeAnalysis.checklist.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="checkbox"
                          aria-checked={item.checked}
                          onClick={() => toggleChecklistItem(item.id)}
                          className={`flex w-full items-start gap-2.5 rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                            item.checked
                              ? 'border-[#15803D]/40 bg-[#DCFCE7]/50'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          {item.checked ? (
                            <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                          ) : (
                            <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#486581]" />
                          )}
                          <div className="min-w-0">
                            <div
                              className={`text-xs font-semibold ${
                                item.checked
                                  ? 'text-[#486581] line-through'
                                  : 'text-[#1E3A5F]'
                              }`}
                            >
                              {item.item}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#486581]">
                              Criterio: {item.criterion}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {subTab === 'case_onepager' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Case Study */}
              <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Caso de estudio aplicado
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      activeAnalysis.caseStudy.isHypothetical
                        ? 'text-indigo-700 dark:text-indigo-300'
                        : 'text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {activeAnalysis.caseStudy.isHypothetical
                      ? 'Escenario ilustrativo (no es cita literal del autor)'
                      : 'Caso documentado en la fuente'}
                  </span>
                </div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {activeAnalysis.caseStudy.title}
                </h3>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {activeAnalysis.caseStudy.scenario}
                </p>
                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Principios aplicados
                  </div>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                    {activeAnalysis.caseStudy.appliedPrinciples.map((p, idx) => (
                      <li key={idx}>• {p}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Lección clave:
                  </span>{' '}
                  {activeAnalysis.caseStudy.expectedLesson}
                </div>
              </div>

              {/* 1-Page Cheatsheet */}
              <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
                  <div className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                    Hoja resumen · One-Pager
                  </div>
                  <h3 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                    {activeAnalysis.onePager.headline}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {activeAnalysis.onePager.coreThesis}
                  </p>
                </div>

                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Ideas clave para recordar
                  </div>
                  <ul className="mt-1.5 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                    {activeAnalysis.onePager.keyTakeaways.map((tk, idx) => (
                      <li key={idx}>
                        <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                          0{idx + 1}.
                        </span>{' '}
                        {tk}
                      </li>
                    ))}
                  </ul>
                </div>

                {activeAnalysis.onePager.keyTerms.length > 0 && (
                  <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Términos esenciales
                    </div>
                    <dl className="mt-1.5 space-y-1.5 text-xs">
                      {activeAnalysis.onePager.keyTerms.map((kt, idx) => (
                        <div key={idx}>
                          <dt className="inline font-semibold text-slate-900 dark:text-slate-100">
                            {kt.term}:
                          </dt>{' '}
                          <dd className="inline text-slate-600 dark:text-slate-400">{kt.brief}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 text-xs text-slate-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-200">
                  <span className="font-semibold">Primer paso hoy:</span>{' '}
                  {activeAnalysis.onePager.firstStepToday}
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {SCOPE_FOOTER_DISCLAIMER}
                </div>
              </div>
            </div>
          )}

          <QualityAndGuidePanel
            target={{ kind: 'analysis', data: activeAnalysis }}
            knowledge={project.knowledge}
            kindLabel="Análisis crítico y plan de acción"
            title={activeAnalysis.title}
            styleOrStructure="Matriz crítica + hoja resumen en 1 página"
            keyIdeas={activeAnalysis.onePager.keyTakeaways}
            targetAudience={project.targetAudience}
            nextStep={activeAnalysis.onePager.firstStepToday}
          />
        </>
      )}
    </div>
  );
}
