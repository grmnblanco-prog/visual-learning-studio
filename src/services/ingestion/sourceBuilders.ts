import type { BibliographicCoverInfo, Source, SourceAccessRole, SourceFileType } from '../../types';
import { aiProvider } from '../ai/GeminiAIProvider';
import { createUid } from '../../utils/knowledgeHelpers';
import { readScriptFile } from '../../utils/scriptImport';
import {
  computeContentHash,
  countWords,
  parseCsvToReadableText,
  segmentSourceText,
  stripHtmlToText,
} from '../../utils/sourceParser';

export const MAX_BROWSER_BINARY_BYTES = 50 * 1024 * 1024;
export const SOURCE_FILE_ACCEPT = '.txt,.md,.csv,.html,.htm,.docx,.png,.jpg,.jpeg,.webp,.pdf';
export const SOURCE_FILE_HINT =
  'Texto (.txt, .md, .csv, .html), Word (.docx), imágenes (.png, .jpg, .webp) y PDF (máx. 50 MB).';

export interface TextSourceExtra {
  mediaDataUrl?: string;
  extractedByAI?: boolean;
  fileSizeBytes?: number;
  workLabel?: string;
  sourceRole?: SourceAccessRole;
  author?: string;
  bibliographicInfo?: BibliographicCoverInfo;
}

export function buildTextSource(
  projectId: string,
  title: string,
  rawText: string,
  type: SourceFileType,
  mimeType: string,
  extra?: TextSourceExtra
): Source {
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error(`La fuente "${title}" está vacía y no se pudo importar.`);
  const words = countWords(trimmed);
  const sourceId = createUid('src');
  const segments = segmentSourceText(sourceId, trimmed, type);
  return {
    id: sourceId,
    projectId,
    title,
    workLabel: extra?.workLabel || title,
    sourceRole: extra?.sourceRole ?? (words < 160 ? 'fragmento_parcial' : 'contenido_completo'),
    type,
    mimeType,
    contentHash: computeContentHash(trimmed),
    rawText: trimmed,
    mediaDataUrl: extra?.mediaDataUrl,
    fileSizeBytes: extra?.fileSizeBytes ?? new Blob([trimmed]).size,
    metadata: {
      author: extra?.author,
      wordCount: words,
      segmentCount: segments.length,
      extractedByAI: extra?.extractedByAI,
      bibliographicInfo: extra?.bibliographicInfo,
    },
    segments,
    createdAt: new Date().toISOString(),
  };
}

/** Pasted notes: markdown when it has headings, plain text otherwise. */
export function buildPastedSource(projectId: string, title: string, content: string): Source {
  const isMarkdown = /^#{1,3}\s+/m.test(content);
  return buildTextSource(projectId, title, content, isMarkdown ? 'markdown' : 'text', isMarkdown ? 'text/markdown' : 'text/plain');
}

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });

/** Reads a local file (text, Word, image or PDF) into a segmented Source; images/PDF go through Gemini. */
export async function buildSourceFromFile(
  projectId: string,
  file: File
): Promise<{ source: Source; warning?: string }> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const size = { fileSizeBytes: file.size };

  if (['txt', 'md', 'csv', 'html', 'htm'].includes(ext)) {
    const text = await file.text();
    if (ext === 'html' || ext === 'htm') {
      return { source: buildTextSource(projectId, file.name, stripHtmlToText(text), 'html', 'text/html', size) };
    }
    if (ext === 'csv') {
      return { source: buildTextSource(projectId, file.name, parseCsvToReadableText(text), 'csv', 'text/csv', size) };
    }
    if (ext === 'md') {
      return { source: buildTextSource(projectId, file.name, text, 'markdown', 'text/markdown', size) };
    }
    return { source: buildTextSource(projectId, file.name, text, 'text', 'text/plain', size) };
  }

  if (ext === 'docx') {
    const text = await readScriptFile(file);
    return {
      source: buildTextSource(
        projectId,
        file.name,
        text,
        'text',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size
      ),
    };
  }

  const isPdf = ext === 'pdf' || file.type === 'application/pdf';
  if (file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp'].includes(ext) || isPdf) {
    if (file.size > MAX_BROWSER_BINARY_BYTES) {
      throw new Error(`"${file.name}" supera el límite de 50 MB para análisis multimodal directo.`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    const mimeType = file.type || (isPdf ? 'application/pdf' : `image/${ext === 'jpg' ? 'jpeg' : ext}`);
    const result = await aiProvider.analyzeMediaSource(dataUrl, mimeType, file.name);
    const isCover = Boolean(result.data.isBookCover);
    const detectedTitle = result.data.detectedTitle?.trim();
    const detectedAuthor = result.data.detectedAuthor?.trim();
    const detectedEdition = result.data.detectedEdition?.trim();
    const coverHeader = isCover
      ? `[Portada bibliográfica detectada — Título: ${detectedTitle || 'No legible'} | Autor: ${detectedAuthor || 'No legible'}${detectedEdition ? ` | Edición: ${detectedEdition}` : ''}]\n\n`
      : '';
    const combinedText = `${coverHeader}${result.data.extractedText}\n\n# Síntesis visual detectada\n${result.data.summary}`;
    const warning = isCover
      ? result.data.contentAccessWarning ||
        `Portada detectada${detectedTitle ? ` ("${detectedTitle}")` : ''}: identifica datos bibliográficos visibles, pero no equivale a tener acceso al contenido del libro. Adjunta el texto o capítulos para analizarlo en profundidad.`
      : undefined;
    const source = buildTextSource(projectId, file.name, combinedText, isPdf ? 'pdf' : 'image', mimeType, {
      mediaDataUrl: isPdf ? undefined : dataUrl,
      extractedByAI: true,
      fileSizeBytes: file.size,
      workLabel: detectedTitle || file.name,
      sourceRole: isCover ? 'portada_bibliografica' : undefined,
      author: detectedAuthor || undefined,
      bibliographicInfo: isCover
        ? { isBookCover: true, detectedTitle, detectedAuthor, detectedEdition, contentAccessWarning: warning }
        : undefined,
    });
    return { source, warning };
  }

  throw new Error(`Formato no soportado para "${file.name}". Usa ${SOURCE_FILE_HINT}`);
}
