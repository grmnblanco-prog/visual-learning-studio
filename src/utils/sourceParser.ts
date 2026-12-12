import { SourceFileType, SourceSegment } from '../types';

export function computeContentHash(input: string): string {
  const normalized = input.replace(/\r\n/g, '\n').trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `vls-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|section|article|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseCsvToReadableText(csv: string): string {
  const lines = csv
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const splitRow = (row: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const char = row[i];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if ((char === ',' || char === ';') && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = splitRow(lines[0]);
  if (lines.length === 1) return `Columnas: ${headers.join(', ')}`;

  const rows = lines.slice(1).map((line, idx) => {
    const cols = splitRow(line);
    const pairs = headers.map((h, i) => `${h || `Col${i + 1}`}: ${cols[i] ?? ''}`);
    return `Registro ${idx + 1}: ${pairs.join(' | ')}`;
  });

  return rows.join('\n');
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

export function segmentSourceText(
  sourceId: string,
  rawText: string,
  type: SourceFileType
): SourceSegment[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const maxCharsPerSegment = 900;
  const chunks: Array<{ label: string; content: string }> = [];

  if (type === 'markdown' || /^#{1,3}\s+/m.test(normalized)) {
    const sections = normalized.split(/(?=^#{1,3}\s+)/m).map((s) => s.trim()).filter(Boolean);
    sections.forEach((sec, idx) => {
      const firstLine = sec.split('\n')[0].replace(/^#{1,3}\s+/, '').trim();
      if (sec.length <= maxCharsPerSegment) {
        chunks.push({
          label: firstLine ? `Sección ${idx + 1}: ${firstLine.slice(0, 42)}` : `Sección ${idx + 1}`,
          content: sec,
        });
      } else {
        const subParagraphs = splitByMaxLength(sec, maxCharsPerSegment);
        subParagraphs.forEach((sub, subIdx) => {
          chunks.push({
            label: `${firstLine.slice(0, 32) || `Sección ${idx + 1}`} (${subIdx + 1}/${subParagraphs.length})`,
            content: sub,
          });
        });
      }
    });
  } else if (/^---\s*Página\s+\d+/im.test(normalized)) {
    const pages = normalized.split(/(?=^---\s*Página\s+\d+)/im).map((s) => s.trim()).filter(Boolean);
    pages.forEach((pageText, idx) => {
      const match = pageText.match(/^---\s*(Página\s+\d+)/i);
      const label = match ? match[1] : `Página ${idx + 1}`;
      const body = pageText.replace(/^---\s*Página\s+\d+\s*---\s*/i, '').trim();
      const subParts = splitByMaxLength(body || pageText, maxCharsPerSegment);
      subParts.forEach((part, partIdx) => {
        chunks.push({
          label: subParts.length > 1 ? `${label} (${partIdx + 1})` : label,
          content: part,
        });
      });
    });
  } else {
    const parts = splitByMaxLength(normalized, maxCharsPerSegment);
    parts.forEach((part, idx) => {
      chunks.push({
        label: `Bloque ${idx + 1}`,
        content: part,
      });
    });
  }

  return chunks.map((c, idx) => ({
    id: `${sourceId}-seg-${String(idx + 1).padStart(2, '0')}`,
    sourceId,
    index: idx + 1,
    label: c.label,
    content: c.content,
    charCount: c.content.length,
  }));
}

function splitByMaxLength(text: string, maxLen: number): string[] {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const result: string[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    if (buffer.length + para.length + 2 <= maxLen) {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    } else {
      if (buffer) {
        result.push(buffer);
        buffer = '';
      }
      if (para.length <= maxLen) {
        buffer = para;
      } else {
        // Split long paragraph by sentences
        const sentences = para.split(/(?<=[.!?])\s+/);
        let sentenceBuf = '';
        for (const s of sentences) {
          if (sentenceBuf.length + s.length + 1 <= maxLen) {
            sentenceBuf = sentenceBuf ? `${sentenceBuf} ${s}` : s;
          } else {
            if (sentenceBuf) result.push(sentenceBuf);
            sentenceBuf = s.length > maxLen ? s.slice(0, maxLen) : s;
          }
        }
        if (sentenceBuf) buffer = sentenceBuf;
      }
    }
  }
  if (buffer) result.push(buffer);
  return result;
}
