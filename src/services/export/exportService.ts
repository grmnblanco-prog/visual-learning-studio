import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import {
  CarouselFormat,
  CriticalAnalysis,
  KnowledgeGraph,
  Presentation,
  Project,
  Storyboard,
  StudyManual,
} from '../../types';
import {
  EVIDENCE_LEVEL_META,
  resolveEvidenceLevel,
  SCOPE_FOOTER_DISCLAIMER,
} from '../../utils/editorialQuality';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportTextFile(content: string, filename: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  triggerDownload(blob, filename);
}

export function exportJsonFile(data: unknown, filename: string): void {
  const content = JSON.stringify(data, null, 2);
  exportTextFile(content, filename, 'application/json;charset=utf-8');
}

export async function exportElementToPng(element: HTMLElement, filename: string): Promise<void> {
  const dataUrl = await toPng(element, {
    pixelRatio: 2,
    cacheBust: true,
  });
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  triggerDownload(blob, filename);
}

export function getCarouselDimensions(format: CarouselFormat): { width: number; height: number } {
  switch (format) {
    case '1080x1080':
      return { width: 1080, height: 1080 };
    case '1080x1920':
      return { width: 1080, height: 1920 };
    case '1080x1350':
    default:
      return { width: 1080, height: 1350 };
  }
}

export async function exportElementsToPdf(
  elements: HTMLElement[],
  filename: string,
  widthPx: number,
  heightPx: number
): Promise<void> {
  if (elements.length === 0) {
    throw new Error('No hay diapositivas para exportar.');
  }
  const orientation = widthPx >= heightPx ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'px',
    format: [widthPx, heightPx],
    hotfixes: ['px_scaling'],
  });

  for (let i = 0; i < elements.length; i++) {
    const dataUrl = await toPng(elements[i], {
      pixelRatio: 2,
      cacheBust: true,
    });
    if (i > 0) {
      pdf.addPage([widthPx, heightPx], orientation);
    }
    pdf.addImage(dataUrl, 'PNG', 0, 0, widthPx, heightPx);
  }

  pdf.save(filename);
}

export function exportSvgElementToSvg(svgElement: SVGSVGElement, filename: string): void {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const serializer = new XMLSerializer();
  const source = '<?xml version="1.0" standalone="no"?>\r\n' + serializer.serializeToString(clone);
  exportTextFile(source, filename, 'image/svg+xml;charset=utf-8');
}

export async function exportSvgElementToPng(
  svgElement: SVGSVGElement,
  filename: string,
  width = 1400,
  height = 900
): Promise<void> {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));

  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(clone);
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width * 2;
      canvas.height = height * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('No se pudo inicializar el lienzo de exportación.'));
        return;
      }
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) {
          reject(new Error('Error generando la imagen PNG.'));
          return;
        }
        triggerDownload(pngBlob, filename);
        resolve();
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo renderizar el SVG a PNG.'));
    };
    img.src = url;
  });
}

export function buildKnowledgeMarkdown(project: Project, kg: KnowledgeGraph): string {
  const evLabel = (origin: 'fuente' | 'inferencia_ia', explicit?: KnowledgeGraph['concepts'][0]['evidenceLevel']) =>
    EVIDENCE_LEVEL_META[resolveEvidenceLevel(origin, explicit)].label;

  const lines: string[] = [
    `# Motor de Conocimiento: ${project.name}`,
    '',
    `> ${SCOPE_FOOTER_DISCLAIMER}`,
    `> Público objetivo: ${project.targetAudience} | Nivel: ${project.depthLevel}`,
    '',
  ];

  if (kg.masterSheet) {
    const ms = kg.masterSheet;
    const bibSummary = [
      ms.bibliographicRef?.title,
      ms.bibliographicRef?.author,
      ms.bibliographicRef?.editionOrYear,
      ms.bibliographicRef?.discipline,
    ]
      .filter(Boolean)
      .join(' · ');
    lines.push(
      '## Ficha Maestra y Cobertura',
      ...(bibSummary ? [`- **Referencia:** ${bibSummary}`] : []),
      `- **Tesis central:** ${ms.centralThesis}`,
      `- **Alcance analizado:** ${ms.coverageScope.analyzedScope}`,
      `- **Material ausente o no verificable:** ${ms.coverageScope.missingOrUnavailable}`,
      `- **Representatividad:** ${ms.coverageScope.representativenessNote}`,
      ''
    );
    if (ms.chapterSummaries.length > 0) {
      lines.push(
        '### Capítulos o bloques analizados',
        ...ms.chapterSummaries.map(
          (ch) => `- **${ch.title}**: ${ch.keyIdea}${ch.sourceLabel ? ` (${ch.sourceLabel})` : ''}`
        ),
        ''
      );
    }
    if (ms.authorLimitations.length > 0) {
      lines.push('### Límites y vacíos detectados', ...ms.authorLimitations.map((l) => `- ${l}`), '');
    }
    if (ms.proposedApplications.length > 0) {
      lines.push(
        '### Aplicaciones propuestas',
        ...ms.proposedApplications.map(
          (a) =>
            `- **${a.application}** — ${a.context} (${a.originNote === 'sugerido_en_fuente' ? 'Sugerido en fuente' : 'Aplicación del analista'})`
        ),
        ''
      );
    }
  }

  lines.push(
    '## Resumen Estructurado',
    kg.structuredSummary,
    '',
    '## Secuencia de Aprendizaje Sugerida',
    ...kg.learningSequence.map((s) => `- ${s}`),
    '',
    '## Conceptos Clave',
    ...kg.concepts.map(
      (c) =>
        `- **${c.name}** (${c.importance} · ${evLabel(c.origin, c.evidenceLevel)} · ${c.approval}): ${c.summary}`
    ),
    '',
    '## Definiciones',
    ...kg.definitions.map(
      (d) => `- **${d.term}** (${evLabel(d.origin, d.evidenceLevel)}): ${d.definition}`
    ),
    '',
    '## Afirmaciones y Evidencia',
    ...kg.claims.map(
      (c) =>
        `- ${c.statement} (${evLabel(c.origin, c.evidenceLevel)} · Confianza: ${c.confidence})`
    ),
    '',
    '## Ejemplos',
    ...kg.examples.map(
      (e) => `- **${e.title}** (${evLabel(e.origin, e.evidenceLevel)}): ${e.description}`
    ),
    '',
    '## Procedimientos',
    ...kg.procedures.flatMap((p) => [
      `### ${p.title} (${evLabel(p.origin, p.evidenceLevel)})`,
      p.goal,
      ...p.steps.map((s) => `${s.stepNumber}. **${s.title}**: ${s.instruction}`),
      '',
    ]),
    '## Relaciones Conceptuales',
    ...kg.relationships.map(
      (r) =>
        `- **${r.fromConcept}** → _${r.relationLabel}_ → **${r.toConcept}** (${evLabel(r.origin, r.evidenceLevel)})`
    ),
    '',
    '## Glosario',
    ...kg.glossary.map(
      (g) => `- **${g.term}** (${evLabel(g.origin, g.evidenceLevel)}): ${g.meaning}`
    ),
    '',
    '## Preguntas Abiertas',
    ...kg.openQuestions.map(
      (q) => `- ${q.question} (${evLabel(q.origin, q.evidenceLevel)}) — _${q.rationale}_`
    ),
    '',
    '## Contradicciones Detectadas',
    ...kg.contradictions.map(
      (c) => `- **${c.topic}**: Postura A: ${c.sideA} | Postura B: ${c.sideB} → _${c.note}_`
    )
  );
  return lines.join('\n');
}

export function buildPresentationHtml(pres: Presentation): string {
  const isDark = pres.theme === 'pizarra_oscura';
  const bg = isDark ? '#0f172a' : pres.theme === 'editorial_marfil' ? '#faf8f4' : '#ffffff';
  const fg = isDark ? '#f8fafc' : '#0f172a';
  const muted = isDark ? '#94a3b8' : '#475569';
  const cardBg = isDark ? '#1e293b' : '#f8fafc';
  const border = isDark ? '#334155' : '#e2e8f0';
  const accent = isDark ? '#38bdf8' : pres.theme === 'editorial_marfil' ? '#0f766e' : '#2563eb';

  const slidesHtml = pres.slides
    .map((s, i) => {
      const bodyMarkup =
        s.layout === 'cita'
          ? `<div class="quote-box"><div class="quote-mark">&ldquo;</div><blockquote>${escapeHtml(s.title)}</blockquote>${
              s.subtitle ? `<p class="subtitle">${escapeHtml(s.subtitle)}</p>` : ''
            }</div>`
          : s.layout === 'dos_columnas'
          ? `<div class="two-col"><div><h2>${escapeHtml(s.title)}</h2>${
              s.subtitle ? `<p class="subtitle">${escapeHtml(s.subtitle)}</p>` : ''
            }</div><div class="card-list">${s.bullets
              .map((b, idx) => `<div class="item-card"><span>0${idx + 1}</span><p>${escapeHtml(b)}</p></div>`)
              .join('')}</div></div>`
          : `<h2>${escapeHtml(s.title)}</h2>${
              s.subtitle ? `<p class="subtitle">${escapeHtml(s.subtitle)}</p>` : ''
            }${
              s.bullets.length > 0
                ? `<div class="card-grid">${s.bullets
                    .map((b, idx) => `<div class="item-card"><span>${s.layout === 'cierre' ? '✓' : idx + 1}</span><p>${escapeHtml(b)}</p></div>`)
                    .join('')}</div>`
                : ''
            }`;

      return `
    <section class="slide layout-${s.layout}">
      <div class="accent-bar"></div>
      <div class="meta">Diapositiva ${String(i + 1).padStart(2, '0')} / ${String(pres.slides.length).padStart(2, '0')} · ${s.layout}</div>
      ${bodyMarkup}
      ${
        s.speakerNotes
          ? `<div class="notes"><strong>Notas del presentador:</strong> ${escapeHtml(s.speakerNotes)}</div>`
          : ''
      }
      ${
        s.citations.length > 0
          ? `<div class="citations">Fuentes: ${s.citations.map(escapeHtml).join(' · ')}</div>`
          : ''
      }
    </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(pres.title)}</title>
  <style>
    body { font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif; background: ${bg}; color: ${fg}; margin: 0; padding: 32px; line-height: 1.55; }
    .container { max-width: 960px; margin: 0 auto; }
    h1 { font-size: 28px; margin-bottom: 24px; }
    .slide { position: relative; overflow: hidden; background: ${cardBg}; border: 1px solid ${border}; border-radius: 14px; padding: 36px; margin-bottom: 24px; page-break-after: always; }
    .accent-bar { position: absolute; top: 0; left: 0; right: 0; height: 4px; background: ${accent}; }
    .meta { font-size: 12px; color: ${muted}; margin-bottom: 14px; text-transform: uppercase; letter-spacing: 0.06em; }
    h2 { font-size: 26px; margin: 0 0 12px 0; line-height: 1.25; }
    .subtitle { font-size: 16px; color: ${muted}; margin: 0 0 18px 0; }
    .two-col { display: grid; grid-template-columns: 5fr 7fr; gap: 24px; align-items: start; }
    .card-list, .card-grid { display: grid; gap: 10px; margin-top: 12px; }
    .card-grid { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
    .item-card { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border-radius: 10px; border: 1px solid ${border}; background: ${bg}; }
    .item-card span { font-weight: 700; color: ${accent}; font-size: 13px; }
    .item-card p { margin: 0; font-size: 14px; }
    .quote-box { padding: 24px; border-radius: 12px; border: 1px solid ${border}; background: ${bg}; }
    .quote-mark { font-size: 44px; line-height: 1; color: ${accent}; }
    blockquote { margin: 4px 0 12px 0; font-size: 24px; font-weight: 600; line-height: 1.3; }
    .notes { margin-top: 22px; padding-top: 12px; border-top: 1px solid ${border}; font-size: 13px; color: ${muted}; }
    .citations { margin-top: 8px; font-size: 12px; color: ${muted}; }
  </style>
</head>
<body>
  <div class="container">
    <h1>${escapeHtml(pres.title)}</h1>
    <p class="subtitle" style="font-size:13px;margin-bottom:20px;">${escapeHtml(SCOPE_FOOTER_DISCLAIMER)}</p>
    ${slidesHtml}
  </div>
</body>
</html>`;
}

export function buildStoryboardMarkdown(sb: Storyboard): string {
  const totalSec = sb.scenes.reduce((acc, s) => acc + s.durationSeconds, 0);
  const lines: string[] = [
    `# Paquete Audiovisual: ${sb.title}`,
    `> ${SCOPE_FOOTER_DISCLAIMER}`,
    `Duración objetivo: ${sb.script.targetDurationMinutes} min | Duración escenas: ${totalSec}s | Tono: ${sb.script.tone} | Ritmo: ${sb.script.pacing}`,
    '',
    '## Gancho Inicial',
    sb.script.hook,
    '',
    '## Guion Completo',
    sb.script.fullMarkdown,
    '',
    '## Storyboard Escena por Escena',
    ...sb.scenes.flatMap((sc) => [
      `### Escena ${sc.sceneNumber} (${sc.durationSeconds}s) — Transición: ${sc.transition}`,
      `- **Objetivo didáctico:** ${sc.didacticObjective}`,
      `- **Texto en pantalla:** ${sc.onScreenText}`,
      `- **Narración:** ${sc.narration}`,
      `- **Indicaciones visuales:** ${sc.visualDirection}`,
      '',
    ]),
  ];
  return lines.join('\n');
}

export function buildManualMarkdown(manual: StudyManual): string {
  const lines: string[] = [
    `# ${manual.title}`,
    '',
    `> ${SCOPE_FOOTER_DISCLAIMER}`,
    '',
    manual.overview,
    '',
    '## Objetivos de Aprendizaje',
    ...manual.objectives.map((o) => `- ${o}`),
    '',
    '## Requisitos Previos',
    ...manual.prerequisites.map((p) => `- ${p}`),
    '',
    '## Instrucciones Paso a Paso',
    ...manual.steps.flatMap((st) => [
      `### Paso ${st.stepNumber}: ${st.title}`,
      st.instructions,
      st.warning ? `> Advertencia: ${st.warning}` : '',
      st.tip ? `> Consejo: ${st.tip}` : '',
      '',
    ]),
    '## Solución de Problemas',
    ...manual.troubleshooting.map((t) => `- **${t.problem}** → ${t.solution}`),
    '',
    '## Glosario',
    ...manual.glossary.map((g) => `- **${g.term}**: ${g.definition}`),
  ];
  return lines.filter((l) => l !== undefined).join('\n');
}

export function buildManualHtml(manual: StudyManual): string {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(manual.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #ffffff; max-width: 820px; margin: 40px auto; padding: 0 24px; line-height: 1.65; }
    h1 { font-size: 30px; margin-bottom: 12px; }
    h2 { font-size: 20px; margin-top: 32px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    .step { border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px; margin: 14px 0; background: #f8fafc; }
    .warn { background: #fef3c7; border: 1px solid #fde68a; padding: 10px 12px; border-radius: 6px; margin-top: 8px; font-size: 14px; }
    .tip { background: #ecfdf5; border: 1px solid #a7f3d0; padding: 10px 12px; border-radius: 6px; margin-top: 8px; font-size: 14px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(manual.title)}</h1>
  <p style="font-size:13px;color:#64748b;">${escapeHtml(SCOPE_FOOTER_DISCLAIMER)}</p>
  <p>${escapeHtml(manual.overview)}</p>
  <h2>Objetivos</h2>
  <ul>${manual.objectives.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>
  <h2>Requisitos previos</h2>
  <ul>${manual.prerequisites.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
  <h2>Pasos</h2>
  ${manual.steps
    .map(
      (s) => `<div class="step">
        <h3>Paso ${s.stepNumber}: ${escapeHtml(s.title)}</h3>
        <p>${escapeHtml(s.instructions)}</p>
        ${s.warning ? `<div class="warn"><strong>Advertencia:</strong> ${escapeHtml(s.warning)}</div>` : ''}
        ${s.tip ? `<div class="tip"><strong>Consejo:</strong> ${escapeHtml(s.tip)}</div>` : ''}
      </div>`
    )
    .join('')}
  <h2>Solución de problemas</h2>
  <ul>${manual.troubleshooting.map((t) => `<li><strong>${escapeHtml(t.problem)}:</strong> ${escapeHtml(t.solution)}</li>`).join('')}</ul>
  <h2>Glosario</h2>
  <ul>${manual.glossary.map((g) => `<li><strong>${escapeHtml(g.term)}:</strong> ${escapeHtml(g.definition)}</li>`).join('')}</ul>
</body>
</html>`;
}

export function buildCriticalAnalysisMarkdown(analysis: CriticalAnalysis): string {
  const lines: string[] = [
    `# ${analysis.title}`,
    '',
    '> Síntesis basada en el material disponible; no sustituye la lectura de las obras originales.',
    '',
    '## Análisis Crítico y Supuestos',
    `- **Claridad de tesis:** ${analysis.critique.thesisClarity}`,
    `- **Consistencia lógica:** ${analysis.critique.logicalConsistency}`,
    `- **Suficiencia de evidencia:** ${analysis.critique.evidenceSufficiency}`,
    '',
    '### Fortalezas',
    ...analysis.critique.strengths.map((s) => `- ${s}`),
    '',
    '### Debilidades o límites',
    ...analysis.critique.weaknesses.map((w) => `- ${w}`),
    '',
    '### Supuestos implícitos',
    ...analysis.critique.implicitAssumptions.map((a) => `- ${a}`),
    '',
    '### Perspectivas omitidas',
    ...analysis.critique.omittedPerspectives.map((p) => `- ${p}`),
    '',
    '## Comparación entre Fuentes',
    ...analysis.sourceComparisons.flatMap((cmp) => [
      `### ${cmp.dimension}`,
      ...cmp.entries.map((e) => `- **${e.sourceTitle}** (${e.evidenceLevel}): ${e.position}`),
      `_Síntesis:_ ${cmp.synthesisNote}`,
      '',
    ]),
    '## Plan de Acción',
    `Propósito: ${analysis.actionPlan.purpose}`,
    '',
    ...analysis.actionPlan.steps.map(
      (s) =>
        `${s.stepNumber}. **${s.title}** [${s.origin === 'autor_en_texto' ? 'En el texto' : 'Recomendación práctica'}]\n   - Acción: ${s.action}\n   - Resultado esperado: ${s.expectedOutcome}\n   - Indicador: ${s.indicator}`
    ),
    '',
    '## Checklist Verificable',
    ...analysis.checklist.map(
      (c) => `- [${c.checked ? 'x' : ' '}] **${c.item}** — _Criterio:_ ${c.criterion}`
    ),
    '',
    `## Caso de Estudio (${analysis.caseStudy.isHypothetical ? 'Escenario ilustrativo' : 'Caso en la fuente'})`,
    `### ${analysis.caseStudy.title}`,
    analysis.caseStudy.scenario,
    '',
    `Lección clave: ${analysis.caseStudy.expectedLesson}`,
    '',
    '## Hoja Resumen (One-Pager)',
    `### ${analysis.onePager.headline}`,
    analysis.onePager.coreThesis,
    '',
    ...analysis.onePager.keyTakeaways.map((t) => `- ${t}`),
    '',
    `Primer paso hoy: ${analysis.onePager.firstStepToday}`,
  ];
  return lines.join('\n');
}

export function buildCriticalAnalysisHtml(analysis: CriticalAnalysis): string {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(analysis.title)}</title>
  <style>
    body { font-family: 'Plus Jakarta Sans', system-ui, sans-serif; color: #0f172a; background: #ffffff; max-width: 860px; margin: 40px auto; padding: 0 24px; line-height: 1.6; }
    h1 { font-size: 28px; margin-bottom: 6px; }
    .disclaimer { font-size: 12px; color: #64748b; margin-bottom: 24px; }
    h2 { font-size: 19px; margin-top: 28px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin: 12px 0; background: #f8fafc; }
    .meta { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; margin-bottom: 4px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(analysis.title)}</h1>
  <div class="disclaimer">Síntesis basada en el material disponible; no sustituye la lectura íntegra de las obras.</div>
  <h2>One-Pager: ${escapeHtml(analysis.onePager.headline)}</h2>
  <div class="card">
    <p><strong>Tesis central:</strong> ${escapeHtml(analysis.onePager.coreThesis)}</p>
    <ul>${analysis.onePager.keyTakeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
    <p><strong>Primer paso hoy:</strong> ${escapeHtml(analysis.onePager.firstStepToday)}</p>
  </div>
  <h2>Análisis Crítico</h2>
  <p><strong>Claridad de tesis:</strong> ${escapeHtml(analysis.critique.thesisClarity)}</p>
  <p><strong>Consistencia lógica:</strong> ${escapeHtml(analysis.critique.logicalConsistency)}</p>
  <p><strong>Suficiencia de evidencia:</strong> ${escapeHtml(analysis.critique.evidenceSufficiency)}</p>
  <h2>Plan de Acción</h2>
  <p>${escapeHtml(analysis.actionPlan.purpose)}</p>
  ${analysis.actionPlan.steps
    .map(
      (s) => `<div class="card">
        <div class="meta">Paso ${s.stepNumber} · ${s.origin === 'autor_en_texto' ? 'En el texto' : 'Recomendación aplicada'}</div>
        <strong>${escapeHtml(s.title)}</strong>
        <p>${escapeHtml(s.action)}</p>
        <p><em>Indicador:</em> ${escapeHtml(s.indicator)}</p>
      </div>`
    )
    .join('')}
  <h2>Checklist Verificable</h2>
  <ul>${analysis.checklist
    .map((c) => `<li>${c.checked ? '☑' : '☐'} <strong>${escapeHtml(c.item)}</strong> (${escapeHtml(c.criterion)})</li>`)
    .join('')}</ul>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
