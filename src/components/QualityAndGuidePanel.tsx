import { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ShieldCheck,
} from 'lucide-react';
import {
  AuditableProduction,
  auditProductionQuality,
  buildGroundedVisualPrompt,
  buildProductionReadingGuide,
} from '../utils/editorialQuality';
import { KnowledgeGraph } from '../types';

interface QualityAndGuidePanelProps {
  target: AuditableProduction;
  knowledge: KnowledgeGraph | null;
  kindLabel: string;
  title: string;
  styleOrStructure: string;
  keyIdeas: string[];
  targetAudience: string;
  nextStep?: string;
}

export function QualityAndGuidePanel({
  target,
  knowledge,
  kindLabel,
  title,
  styleOrStructure,
  keyIdeas,
  targetAudience,
  nextStep,
}: QualityAndGuidePanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const audit = auditProductionQuality(target, knowledge);
  const guide = buildProductionReadingGuide({
    kindLabel,
    title,
    keyIdeas,
    nextStep,
  });

  const handleCopyPrompt = async () => {
    const prompt = buildGroundedVisualPrompt({
      title,
      kindLabel,
      styleOrStructure,
      keyIdeas,
      targetAudience,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2200);
    } catch {
      setCopiedPrompt(false);
    }
  };

  return (
    <section
      aria-label="Control de calidad editorial y guía de lectura"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 sm:items-center">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="flex flex-1 min-w-0 items-center gap-2.5 text-left cursor-pointer"
        >
          {audit.overall === 'Óptimo' ? (
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Control de calidad y guía de lectura
            </div>
            <div className="font-mono-tabular text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              {audit.passedCount}/{audit.totalCount} criterios óptimos · {audit.overall} · {guide.scopeDisclaimer}
            </div>
          </div>
          {expanded ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleCopyPrompt()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          {copiedPrompt ? (
            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          {copiedPrompt ? 'Prompt copiado' : 'Copiar prompt visual riguroso'}
        </button>
      </div>

      {expanded && (
        <div className="grid grid-cols-1 gap-4 border-t border-slate-200 p-4 md:grid-cols-2 dark:border-slate-800">
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Lista de verificación previa a exportación
            </div>
            <ul className="space-y-2">
              {audit.checks.map((chk) => (
                <li
                  key={chk.id}
                  className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  {chk.status === 'ok' ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  )}
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {chk.label}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      {chk.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <BookOpen className="h-3.5 w-3.5" />
              <span>Guía de lectura</span>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Cómo recorrer este material
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {guide.howToRead}
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Ideas clave verificadas
              </div>
              <ul className="mt-1 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {guide.keyIdeas.map((idea, idx) => (
                  <li key={idx} className="leading-snug">
                    {idx + 1}. {idea}
                  </li>
                ))}
              </ul>
            </div>
            <div className="border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Siguiente paso recomendado
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {guide.nextStep}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
