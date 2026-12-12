import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  Eye,
  Loader2,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import {
  ApprovalState,
  Citation,
  EvidenceLevel,
  KnowledgeGraph,
  KnowledgeOrigin,
  Project,
} from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  buildKnowledgeMarkdown,
  exportJsonFile,
  exportTextFile,
} from '../../services/export/exportService';
import {
  computeCoverageReport,
  EVIDENCE_LEVEL_META,
  resolveEvidenceLevel,
} from '../../utils/editorialQuality';
import { countKnowledgeStats } from '../../utils/knowledgeHelpers';

export interface SelectedKnowledgeRef {
  section: string;
  id: string;
  title: string;
  origin?: string;
  approval: ApprovalState;
  citations: Citation[];
}

interface KnowledgeEngineViewProps {
  project: Project;
  onUpdateKnowledge: (kg: KnowledgeGraph, snapshotLabel?: string, aiLog?: Project['aiLogs'][0]) => void;
  onSelectItem: (ref: SelectedKnowledgeRef) => void;
  selectedItemId: string | null;
}

type CategoryFilter =
  | 'all'
  | 'concepts'
  | 'definitions'
  | 'claims'
  | 'examples'
  | 'procedures'
  | 'relationships'
  | 'glossary'
  | 'questions'
  | 'contradictions';

export function KnowledgeEngineView({
  project,
  onUpdateKnowledge,
  onSelectItem,
  selectedItemId,
}: KnowledgeEngineViewProps) {
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approvalFilter, setApprovalFilter] = useState<'all' | ApprovalState>('all');
  const [evidenceFilter, setEvidenceFilter] = useState<'all' | EvidenceLevel>('all');
  const [workFilter, setWorkFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [showMasterDetails, setShowMasterDetails] = useState(false);
  const [editingMaster, setEditingMaster] = useState(false);
  const [thesisDraft, setThesisDraft] = useState('');
  const [missingDraft, setMissingDraft] = useState('');
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState('');

  const kg = project.knowledge;
  const stats = countKnowledgeStats(kg);
  const coverage = computeCoverageReport(project.sources, kg);

  const sourceIdToWork = new Map(
    project.sources.map((s) => [s.id, (s.workLabel || s.title).trim()])
  );

  const handleExtract = async () => {
    const allSegments = project.sources.flatMap((src) =>
      src.segments.map((segment) => ({
        sourceId: src.id,
        sourceTitle: src.title,
        segment,
      }))
    );

    if (allSegments.length === 0) {
      setError('Carga al menos una fuente con contenido antes de extraer conocimiento.');
      return;
    }

    setError(null);
    setExtracting(true);
    try {
      const result = await aiProvider.extractKnowledge(
        allSegments,
        aiProvider.buildConfigFromProject(project)
      );
      onUpdateKnowledge(result.data, 'Extracción de conocimiento con IA', result.log);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo extraer el conocimiento.');
    } finally {
      setExtracting(false);
    }
  };

  const approveAllPending = () => {
    if (!kg) return;
    const updated: KnowledgeGraph = {
      ...kg,
      learningObjectives: kg.learningObjectives.map((o) => ({ ...o, approval: 'aprobado' })),
      concepts: kg.concepts.map((c) => ({ ...c, approval: 'aprobado' })),
      definitions: kg.definitions.map((d) => ({ ...d, approval: 'aprobado' })),
      claims: kg.claims.map((c) => ({ ...c, approval: 'aprobado' })),
      examples: kg.examples.map((e) => ({ ...e, approval: 'aprobado' })),
      procedures: kg.procedures.map((p) => ({ ...p, approval: 'aprobado' })),
      relationships: kg.relationships.map((r) => ({ ...r, approval: 'aprobado' })),
      glossary: kg.glossary.map((g) => ({ ...g, approval: 'aprobado' })),
      openQuestions: kg.openQuestions.map((q) => ({ ...q, approval: 'aprobado' })),
      contradictions: kg.contradictions.map((c) => ({ ...c, approval: 'aprobado' })),
      updatedAt: new Date().toISOString(),
    };
    onUpdateKnowledge(updated, 'Aprobación masiva de conocimiento');
  };

  const updateApproval = (
    collection:
      | 'concepts'
      | 'definitions'
      | 'claims'
      | 'examples'
      | 'procedures'
      | 'relationships'
      | 'glossary'
      | 'openQuestions'
      | 'contradictions'
      | 'learningObjectives',
    id: string,
    next: ApprovalState
  ) => {
    if (!kg) return;
    const updated = {
      ...kg,
      [collection]: (kg[collection] as Array<{ id: string; approval: ApprovalState }>).map((item) =>
        item.id === id ? { ...item, approval: next } : item
      ),
      updatedAt: new Date().toISOString(),
    };
    onUpdateKnowledge(updated);
  };

  const updateConceptText = (id: string, name: string, summary: string) => {
    if (!kg) return;
    onUpdateKnowledge({
      ...kg,
      concepts: kg.concepts.map((c) =>
        c.id === id ? { ...c, name, summary, isManuallyEdited: true } : c
      ),
      updatedAt: new Date().toISOString(),
    });
  };

  const matchesApproval = (state: ApprovalState) =>
    approvalFilter === 'all' || state === approvalFilter;

  const matchesEvidence = (origin: KnowledgeOrigin, explicit?: EvidenceLevel) =>
    evidenceFilter === 'all' || resolveEvidenceLevel(origin, explicit) === evidenceFilter;

  const matchesWork = (citations?: Citation[]) => {
    if (workFilter === 'all') return true;
    if (!citations || citations.length === 0) return false;
    return citations.some((cit) => {
      const resolvedWork = sourceIdToWork.get(cit.sourceId) ?? cit.sourceTitle;
      return resolvedWork === workFilter;
    });
  };

  const matchesItem = (
    state: ApprovalState,
    origin: KnowledgeOrigin,
    explicit?: EvidenceLevel,
    citations?: Citation[]
  ) => matchesApproval(state) && matchesEvidence(origin, explicit) && matchesWork(citations);

  const showCategory = (cat: CategoryFilter) =>
    categoryFilter === 'all' || categoryFilter === cat;

  const renderOriginText = (origin: 'fuente' | 'inferencia_ia', explicit?: EvidenceLevel) => {
    const lvl = resolveEvidenceLevel(origin, explicit);
    return EVIDENCE_LEVEL_META[lvl].label;
  };

  const renderApprovalLabel = (approval: ApprovalState) =>
    approval === 'aprobado'
      ? 'Aprobado'
      : approval === 'revisar'
      ? 'Marcar revisión'
      : 'Pendiente';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Motor Central de Conocimiento
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Estructura trazable extraída de tus fuentes. Edita, valida citas y aprueba antes de producir materiales.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {kg && (
            <>
              <button
                type="button"
                onClick={approveAllPending}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                Aprobar todo
              </button>
              <button
                type="button"
                onClick={() =>
                  exportTextFile(
                    buildKnowledgeMarkdown(project, kg),
                    `${project.name.toLowerCase().replace(/\s+/g, '-')}-conocimiento.md`,
                    'text/markdown;charset=utf-8'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Markdown
              </button>
              <button
                type="button"
                onClick={() =>
                  exportJsonFile(
                    kg,
                    `${project.name.toLowerCase().replace(/\s+/g, '-')}-conocimiento.json`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                JSON
              </button>
            </>
          )}

          <button
            type="button"
            disabled={extracting || project.sources.length === 0}
            onClick={() => void handleExtract()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600 cursor-pointer whitespace-nowrap"
          >
            {extracting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {extracting ? 'Extrayendo conocimiento...' : kg ? 'Re-extraer con IA' : 'Extraer conocimiento con IA'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!kg ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            El grafo de conocimiento aún no ha sido generado para este proyecto.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Asegúrate de tener al menos una fuente en la pestaña de Ingesta y haz clic en &ldquo;Extraer conocimiento con IA&rdquo;.
          </p>
        </div>
      ) : (
        <>
          {/* Summary metrics strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Total ítems</div>
              <div className="font-mono-tabular mt-0.5 text-xl font-semibold text-slate-900 dark:text-slate-100">
                {stats.totalItems}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Aprobados</div>
              <div className="font-mono-tabular mt-0.5 text-xl font-semibold text-emerald-600 dark:text-emerald-400">
                {stats.approvedItems}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Pendientes / Revisar</div>
              <div className="font-mono-tabular mt-0.5 text-xl font-semibold text-amber-600 dark:text-amber-400">
                {stats.pendingItems + stats.reviewItems}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Fuente vs Inferencia IA</div>
              <div className="font-mono-tabular mt-0.5 text-xl font-semibold text-slate-900 dark:text-slate-100">
                {stats.sourceBackedCount} / {stats.inferredCount}
              </div>
            </div>
          </div>

          {/* Master Sheet & Proportional Coverage */}
          {categoryFilter === 'all' && (
            <section
              aria-label="Ficha maestra y cobertura proporcional"
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 max-w-3xl">
                  <div className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Ficha maestra y cobertura · {coverage.statusLabel} · {coverage.totalSources} fuente(s) · {coverage.distinctWorks.length} obra(s) · {coverage.totalWords} palabras
                  </div>
                  {kg.masterSheet?.centralThesis ? (
                    <p className="text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                      <span className="font-semibold text-blue-700 dark:text-blue-400">Tesis central:</span>{' '}
                      {kg.masterSheet.centralThesis}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {coverage.scopeWarning}
                    </p>
                  )}
                  {kg.masterSheet?.bibliographicRef?.title && (
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Referencia: {kg.masterSheet.bibliographicRef.title}
                      {kg.masterSheet.bibliographicRef.author
                        ? ` · ${kg.masterSheet.bibliographicRef.author}`
                        : ''}
                      {kg.masterSheet.bibliographicRef.editionOrYear
                        ? ` · ${kg.masterSheet.bibliographicRef.editionOrYear}`
                        : ''}
                      {kg.masterSheet.bibliographicRef.discipline
                        ? ` · ${kg.masterSheet.bibliographicRef.discipline}`
                        : ''}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {kg.masterSheet && (
                    <button
                      type="button"
                      onClick={() => {
                        if (editingMaster && kg.masterSheet) {
                          onUpdateKnowledge(
                            {
                              ...kg,
                              masterSheet: {
                                ...kg.masterSheet,
                                centralThesis: thesisDraft.trim() || kg.masterSheet.centralThesis,
                                coverageScope: {
                                  ...kg.masterSheet.coverageScope,
                                  missingOrUnavailable:
                                    missingDraft.trim() || kg.masterSheet.coverageScope.missingOrUnavailable,
                                },
                              },
                              updatedAt: new Date().toISOString(),
                            },
                            'Ficha maestra editada manualmente'
                          );
                          setEditingMaster(false);
                        } else if (kg.masterSheet) {
                          setThesisDraft(kg.masterSheet.centralThesis);
                          setMissingDraft(kg.masterSheet.coverageScope.missingOrUnavailable);
                          setEditingMaster(true);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {editingMaster ? 'Guardar ficha' : 'Editar tesis'}
                    </button>
                  )}

                  {kg.masterSheet && (
                    <button
                      type="button"
                      aria-expanded={showMasterDetails}
                      onClick={() => setShowMasterDetails((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      {showMasterDetails ? (
                        <>
                          Ocultar alcance y capítulos
                          <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Alcance, capítulos y límites
                          <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {editingMaster && kg.masterSheet && (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 md:grid-cols-2 dark:border-slate-800">
                  <div>
                    <label
                      htmlFor="master-thesis-input"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      Tesis central editable
                    </label>
                    <textarea
                      id="master-thesis-input"
                      rows={2}
                      value={thesisDraft}
                      onChange={(e) => setThesisDraft(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="master-missing-input"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      Vacíos o material no disponible
                    </label>
                    <textarea
                      id="master-missing-input"
                      rows={2}
                      value={missingDraft}
                      onChange={(e) => setMissingDraft(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>
              )}

              <div className="text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Transparencia de cobertura:
                </span>{' '}
                {kg.masterSheet?.coverageScope.representativenessNote || coverage.scopeWarning}
                {coverage.hasMultiWork &&
                  ` · Obras diferenciadas en el proyecto: ${coverage.distinctWorks.join(' | ')}`}
              </div>

              {showMasterDetails && kg.masterSheet && (
                <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 md:grid-cols-3 dark:border-slate-800">
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Capítulos o bloques analizados
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                      {kg.masterSheet.chapterSummaries.map((ch, idx) => (
                        <li key={idx}>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {ch.title}:
                          </span>{' '}
                          {ch.keyIdea}
                          {ch.sourceLabel ? ` (${ch.sourceLabel})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Límites y vacíos detectados
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {kg.masterSheet.coverageScope.missingOrUnavailable}
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {kg.masterSheet.authorLimitations.map((lim, idx) => (
                        <li key={idx}>• {lim}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Aplicaciones propuestas
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                      {kg.masterSheet.proposedApplications.map((app, idx) => (
                        <li key={idx}>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {app.application}
                          </span>{' '}
                          — {app.context}{' '}
                          <span className="text-[11px] text-indigo-700 dark:text-indigo-300">
                            ({app.originNote === 'sugerido_en_fuente' ? 'Sugerido en fuente' : 'Aplicación del analista'})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
              {(
                [
                  ['all', 'Todo'],
                  ['concepts', 'Conceptos'],
                  ['definitions', 'Definiciones'],
                  ['claims', 'Afirmaciones'],
                  ['examples', 'Ejemplos'],
                  ['procedures', 'Procedimientos'],
                  ['relationships', 'Relaciones'],
                  ['glossary', 'Glosario'],
                  ['questions', 'Preguntas'],
                  ['contradictions', 'Contradicciones'],
                ] as Array<[CategoryFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategoryFilter(key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    categoryFilter === key
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                {(
                  [
                    ['all', 'Evidencia: Todas'],
                    ['en_el_texto', 'En el texto'],
                    ['interpretacion', 'Interpretación'],
                    ['contexto_externo', 'Contexto externo'],
                    ['no_verificable', 'No verificable'],
                  ] as const
                ).map(([evKey, evLabel]) => (
                  <button
                    key={evKey}
                    type="button"
                    onClick={() => setEvidenceFilter(evKey)}
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      evidenceFilter === evKey
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {evLabel}
                  </button>
                ))}
              </div>

              {coverage.distinctWorks.length > 1 && (
                <select
                  aria-label="Filtrar conocimiento por obra"
                  value={workFilter}
                  onChange={(e) => setWorkFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="all">Todas las obras ({coverage.distinctWorks.length})</option>
                  {coverage.distinctWorks.map((work) => (
                    <option key={work} value={work}>
                      Obra: {work}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                {(['all', 'aprobado', 'pendiente', 'revisar'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setApprovalFilter(st)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      approvalFilter === st
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {st === 'all' ? 'Todos' : st === 'aprobado' ? 'Aprobados' : st === 'pendiente' ? 'Pendientes' : 'Revisar'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Structured Summary & Learning Sequence */}
          {categoryFilter === 'all' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Resumen estructurado
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      if (editingSummary) {
                        onUpdateKnowledge({
                          ...kg,
                          structuredSummary: summaryDraft,
                          updatedAt: new Date().toISOString(),
                        });
                        setEditingSummary(false);
                      } else {
                        setSummaryDraft(kg.structuredSummary);
                        setEditingSummary(true);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {editingSummary ? 'Guardar resumen' : 'Editar'}
                  </button>
                </div>
                {editingSummary ? (
                  <textarea
                    rows={4}
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                ) : (
                  <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {kg.structuredSummary}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Secuencia de aprendizaje sugerida
                </h3>
                <ol className="mt-2.5 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {kg.learningSequence.map((step, idx) => (
                    <li key={idx} className="leading-snug">
                      {step}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}

          {/* Concepts */}
          {showCategory('concepts') && (
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Conceptos ({kg.concepts.filter((c) => matchesItem(c.approval, c.origin, c.evidenceLevel, c.citations)).length})
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {kg.concepts
                  .filter((c) => matchesItem(c.approval, c.origin, c.evidenceLevel, c.citations))
                  .map((concept) => (
                    <ConceptCard
                      key={concept.id}
                      concept={concept}
                      selected={selectedItemId === concept.id}
                      onSelect={() =>
                        onSelectItem({
                          section: 'Concepto',
                          id: concept.id,
                          title: concept.name,
                          origin: renderOriginText(concept.origin, concept.evidenceLevel),
                          approval: concept.approval,
                          citations: concept.citations,
                        })
                      }
                      onApprove={(next) => updateApproval('concepts', concept.id, next)}
                      onSave={(name, summary) => updateConceptText(concept.id, name, summary)}
                    />
                  ))}
              </div>
            </section>
          )}

          {/* Definitions */}
          {showCategory('definitions') && kg.definitions.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Definiciones ({kg.definitions.filter((d) => matchesItem(d.approval, d.origin, d.evidenceLevel, d.citations)).length})
              </h3>
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {kg.definitions
                  .filter((d) => matchesItem(d.approval, d.origin, d.evidenceLevel, d.citations))
                  .map((def) => {
                    const evMeta = EVIDENCE_LEVEL_META[resolveEvidenceLevel(def.origin, def.evidenceLevel)];
                    return (
                      <div
                        key={def.id}
                        className={`flex flex-wrap items-start justify-between gap-3 p-4 ${
                          selectedItemId === def.id ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                        }`}
                      >
                        <div className="max-w-2xl">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {def.term}
                          </div>
                          <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{def.definition}</p>
                          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className={`font-medium ${evMeta.toneClass}`}>{evMeta.label}</span> · {renderApprovalLabel(def.approval)}
                            {def.citations[0] ? ` · ${def.citations[0].segmentLabel}` : ''}
                          </div>
                        </div>
                        <ApprovalButtons
                          approval={def.approval}
                          onInspect={() =>
                            onSelectItem({
                              section: 'Definición',
                              id: def.id,
                              title: def.term,
                              origin: renderOriginText(def.origin, def.evidenceLevel),
                              approval: def.approval,
                              citations: def.citations,
                            })
                          }
                          onChange={(next) => updateApproval('definitions', def.id, next)}
                        />
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* Claims + Evidence */}
          {showCategory('claims') && kg.claims.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Afirmaciones y Evidencia ({kg.claims.filter((c) => matchesItem(c.approval, c.origin, c.evidenceLevel, c.citations)).length})
              </h3>
              <div className="space-y-2.5">
                {kg.claims
                  .filter((c) => matchesItem(c.approval, c.origin, c.evidenceLevel, c.citations))
                  .map((claim) => {
                    const evMeta = EVIDENCE_LEVEL_META[resolveEvidenceLevel(claim.origin, claim.evidenceLevel)];
                    return (
                      <div
                        key={claim.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="max-w-2xl">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {claim.statement}
                            </p>
                            {claim.evidence.map((ev) => (
                              <p key={ev.id} className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                                Evidencia: {ev.summary}
                                {ev.dataPoint ? ` (${ev.dataPoint})` : ''}
                              </p>
                            ))}
                            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className={`font-medium ${evMeta.toneClass}`}>{evMeta.label}</span> · Confianza {claim.confidence} · {renderApprovalLabel(claim.approval)}
                            </div>
                          </div>
                          <ApprovalButtons
                            approval={claim.approval}
                            onInspect={() =>
                              onSelectItem({
                                section: 'Afirmación',
                                id: claim.id,
                                title: claim.statement,
                                origin: renderOriginText(claim.origin, claim.evidenceLevel),
                                approval: claim.approval,
                                citations: claim.citations,
                              })
                            }
                            onChange={(next) => updateApproval('claims', claim.id, next)}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* Examples */}
          {showCategory('examples') && kg.examples.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ejemplos ({kg.examples.filter((e) => matchesItem(e.approval, e.origin, e.evidenceLevel, e.citations)).length})
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {kg.examples
                  .filter((e) => matchesItem(e.approval, e.origin, e.evidenceLevel, e.citations))
                  .map((ex) => {
                    const evMeta = EVIDENCE_LEVEL_META[resolveEvidenceLevel(ex.origin, ex.evidenceLevel)];
                    return (
                      <div
                        key={ex.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{ex.title}</h4>
                          <ApprovalButtons
                            approval={ex.approval}
                            onInspect={() =>
                              onSelectItem({
                                section: 'Ejemplo',
                                id: ex.id,
                                title: ex.title,
                                origin: renderOriginText(ex.origin, ex.evidenceLevel),
                                approval: ex.approval,
                                citations: ex.citations,
                              })
                            }
                            onChange={(next) => updateApproval('examples', ex.id, next)}
                          />
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {ex.description}
                        </p>
                        <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className={`font-medium ${evMeta.toneClass}`}>{evMeta.label}</span> · {renderApprovalLabel(ex.approval)}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* Procedures */}
          {showCategory('procedures') && kg.procedures.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Procedimientos ({kg.procedures.filter((p) => matchesItem(p.approval, p.origin, p.evidenceLevel, p.citations)).length})
              </h3>
              {kg.procedures
                .filter((p) => matchesItem(p.approval, p.origin, p.evidenceLevel, p.citations))
                .map((proc) => (
                  <div
                    key={proc.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{proc.title}</h4>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {proc.goal} ·{' '}
                          <span className={EVIDENCE_LEVEL_META[resolveEvidenceLevel(proc.origin, proc.evidenceLevel)].toneClass}>
                            {renderOriginText(proc.origin, proc.evidenceLevel)}
                          </span>
                        </p>
                      </div>
                      <ApprovalButtons
                        approval={proc.approval}
                        onInspect={() =>
                          onSelectItem({
                            section: 'Procedimiento',
                            id: proc.id,
                            title: proc.title,
                            origin: renderOriginText(proc.origin, proc.evidenceLevel),
                            approval: proc.approval,
                            citations: proc.citations,
                          })
                        }
                        onChange={(next) => updateApproval('procedures', proc.id, next)}
                      />
                    </div>
                    <ol className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      {proc.steps.map((st) => (
                        <li key={st.stepNumber} className="text-xs text-slate-700 dark:text-slate-300">
                          <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                            {st.stepNumber}. {st.title}:
                          </span>{' '}
                          {st.instruction}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
            </section>
          )}

          {/* Relationships */}
          {showCategory('relationships') && kg.relationships.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Relaciones ({kg.relationships.filter((r) => matchesItem(r.approval, r.origin, r.evidenceLevel, r.citations)).length})
              </h3>
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {kg.relationships
                  .filter((r) => matchesItem(r.approval, r.origin, r.evidenceLevel, r.citations))
                  .map((rel) => (
                    <div key={rel.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                      <div className="text-sm text-slate-800 dark:text-slate-200">
                        <span className="font-semibold">{rel.fromConcept}</span>{' '}
                        <span className="text-blue-600 dark:text-blue-400">→ {rel.relationLabel} →</span>{' '}
                        <span className="font-semibold">{rel.toConcept}</span>
                        <span className={`ml-2 text-xs font-medium ${EVIDENCE_LEVEL_META[resolveEvidenceLevel(rel.origin, rel.evidenceLevel)].toneClass}`}>
                          · {renderOriginText(rel.origin, rel.evidenceLevel)}
                        </span>
                        {rel.description && (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{rel.description}</p>
                        )}
                      </div>
                      <ApprovalButtons
                        approval={rel.approval}
                        onInspect={() =>
                          onSelectItem({
                            section: 'Relación',
                            id: rel.id,
                            title: `${rel.fromConcept} → ${rel.toConcept}`,
                            origin: renderOriginText(rel.origin, rel.evidenceLevel),
                            approval: rel.approval,
                            citations: rel.citations,
                          })
                        }
                        onChange={(next) => updateApproval('relationships', rel.id, next)}
                      />
                    </div>
                  ))}
              </div>
            </section>
          )}

          {/* Glossary */}
          {showCategory('glossary') && kg.glossary.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Glosario ({kg.glossary.filter((g) => matchesItem(g.approval, g.origin, g.evidenceLevel, g.citations)).length})
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {kg.glossary
                  .filter((g) => matchesItem(g.approval, g.origin, g.evidenceLevel, g.citations))
                  .map((g) => (
                    <div
                      key={g.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{g.term}</span>
                        <ApprovalButtons
                          approval={g.approval}
                          onInspect={() =>
                            onSelectItem({
                              section: 'Glosario',
                              id: g.id,
                              title: g.term,
                              origin: renderOriginText(g.origin, g.evidenceLevel),
                              approval: g.approval,
                              citations: g.citations,
                            })
                          }
                          onChange={(next) => updateApproval('glossary', g.id, next)}
                        />
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{g.meaning}</p>
                      <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className={EVIDENCE_LEVEL_META[resolveEvidenceLevel(g.origin, g.evidenceLevel)].toneClass}>
                          {renderOriginText(g.origin, g.evidenceLevel)}
                        </span> · {renderApprovalLabel(g.approval)}
                      </div>
                    </div>
                  ))}
              </div>
            </section>
          )}

          {/* Open Questions */}
          {showCategory('questions') && kg.openQuestions.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Preguntas abiertas ({kg.openQuestions.filter((q) => matchesItem(q.approval, q.origin, q.evidenceLevel, q.citations)).length})
              </h3>
              <div className="space-y-2">
                {kg.openQuestions
                  .filter((q) => matchesItem(q.approval, q.origin, q.evidenceLevel, q.citations))
                  .map((q) => {
                    const evMeta = EVIDENCE_LEVEL_META[resolveEvidenceLevel(q.origin, q.evidenceLevel)];
                    return (
                      <div
                        key={q.id}
                        className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="max-w-2xl">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{q.question}</p>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{q.rationale}</p>
                          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className={`font-medium ${evMeta.toneClass}`}>{evMeta.label}</span> · {renderApprovalLabel(q.approval)}
                          </div>
                        </div>
                        <ApprovalButtons
                          approval={q.approval}
                          onInspect={() =>
                            onSelectItem({
                              section: 'Pregunta abierta',
                              id: q.id,
                              title: q.question,
                              origin: renderOriginText(q.origin, q.evidenceLevel),
                              approval: q.approval,
                              citations: q.citations,
                            })
                          }
                          onChange={(next) => updateApproval('openQuestions', q.id, next)}
                        />
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* Contradictions */}
          {showCategory('contradictions') && kg.contradictions.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Contradicciones detectadas ({kg.contradictions.filter((c) => matchesItem(c.approval, 'fuente', c.evidenceLevel, c.citations)).length})
              </h3>
              <div className="space-y-2.5">
                {kg.contradictions
                  .filter((c) => matchesItem(c.approval, 'fuente', c.evidenceLevel, c.citations))
                  .map((ctr) => (
                    <div
                      key={ctr.id}
                      className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 dark:border-amber-900/50 dark:bg-amber-950/20"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{ctr.topic}</h4>
                        <ApprovalButtons
                          approval={ctr.approval}
                          onInspect={() =>
                            onSelectItem({
                              section: 'Contradicción',
                              id: ctr.id,
                              title: ctr.topic,
                              origin: renderOriginText('fuente', ctr.evidenceLevel),
                              approval: ctr.approval,
                              citations: ctr.citations,
                            })
                          }
                          onChange={(next) => updateApproval('contradictions', ctr.id, next)}
                        />
                      </div>
                      <div className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                        <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                          <span className="font-semibold">Postura A:</span> {ctr.sideA}
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                          <span className="font-semibold">Postura B:</span> {ctr.sideB}
                        </div>
                      </div>
                      <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">Criterio sugerido: {ctr.note}</p>
                    </div>
                  ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function ApprovalButtons({
  approval,
  onInspect,
  onChange,
}: {
  approval: ApprovalState;
  onInspect: () => void;
  onChange: (next: ApprovalState) => void;
}) {
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={onInspect}
        aria-label="Inspeccionar cita en panel derecho"
        title="Ver cita en panel derecho"
        className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
      >
        <Eye className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onChange(approval === 'aprobado' ? 'pendiente' : 'aprobado')}
        className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
          approval === 'aprobado'
            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
            : 'border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
        }`}
      >
        {approval === 'aprobado' ? 'Aprobado' : 'Aprobar'}
      </button>
      <button
        type="button"
        onClick={() => onChange('revisar')}
        className={`rounded-md px-2 py-1 text-xs font-medium cursor-pointer transition-colors ${
          approval === 'revisar'
            ? 'bg-amber-600 text-white'
            : 'border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
        }`}
      >
        Revisar
      </button>
    </div>
  );
}

function ConceptCard({
  concept,
  selected,
  onSelect,
  onApprove,
  onSave,
}: {
  concept: Project['knowledge'] extends infer K
    ? K extends KnowledgeGraph
      ? K['concepts'][0]
      : never
    : never;
  selected: boolean;
  onSelect: () => void;
  onApprove: (next: ApprovalState) => void;
  onSave: (name: string, summary: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(concept.name);
  const [summaryDraft, setSummaryDraft] = useState(concept.summary);

  return (
    <div
      className={`rounded-xl border p-4 transition-colors ${
        selected
          ? 'border-blue-500 bg-blue-50/40 dark:border-blue-500 dark:bg-blue-950/20'
          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
      }`}
    >
      {editing ? (
        <div className="space-y-2">
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            aria-label="Nombre del concepto"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <textarea
            rows={2}
            value={summaryDraft}
            onChange={(e) => setSummaryDraft(e.target.value)}
            aria-label="Resumen del concepto"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(nameDraft, summaryDraft);
                setEditing(false);
              }}
              className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
            >
              Guardar
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {concept.name}
              </h4>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {concept.importance === 'principal' ? 'Principal' : 'Secundario'} ·{' '}
                <span className={`font-medium ${EVIDENCE_LEVEL_META[resolveEvidenceLevel(concept.origin, concept.evidenceLevel)].toneClass}`}>
                  {EVIDENCE_LEVEL_META[resolveEvidenceLevel(concept.origin, concept.evidenceLevel)].label}
                </span>
                {concept.isManuallyEdited ? ' · Editado manualmente' : ''}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setNameDraft(concept.name);
                  setSummaryDraft(concept.summary);
                  setEditing(true);
                }}
                aria-label={`Editar concepto ${concept.name}`}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
              <ApprovalButtons
                approval={concept.approval}
                onInspect={onSelect}
                onChange={onApprove}
              />
            </div>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            {concept.summary}
          </p>
        </>
      )}
    </div>
  );
}
