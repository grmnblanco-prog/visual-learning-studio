export interface ParsedScriptScene {
  sceneNumber: number;
  title: string;
  narration: string;
  visualDirection: string;
  durationSeconds: number;
}

export interface ParsedScript {
  title: string;
  scenes: ParsedScriptScene[];
  rawText: string;
}

async function inflateRaw(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Minimal ZIP reader: extracts a single entry from a .docx without extra dependencies. */
async function readZipEntry(buffer: ArrayBuffer, entryName: string): Promise<Uint8Array | null> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('El archivo .docx no es un ZIP válido.');
  const entries = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let n = 0; n < entries; n++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    if (name === entryName) {
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + lNameLen + lExtraLen;
      const data = bytes.subarray(start, start + compSize);
      if (method === 0) return data;
      if (method === 8) return inflateRaw(data);
      throw new Error('Compresión .docx no soportada.');
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

export async function readScriptFile(file: File): Promise<string> {
  if (/\.docx$/i.test(file.name)) {
    const xmlBytes = await readZipEntry(await file.arrayBuffer(), 'word/document.xml');
    if (!xmlBytes) throw new Error('No se encontró el contenido del documento Word.');
    const xml = new TextDecoder().decode(xmlBytes);
    return decodeXmlEntities(
      xml
        .replace(/<w:tab\/>/g, '\t')
        .replace(/<w:br\/>/g, '\n')
        .replace(/<\/w:p>/g, '\n')
        .replace(/<[^>]+>/g, '')
    );
  }
  return file.text();
}

const SCENE_HEADING = /^\s*(?:escena|scene)\s*(\d+)\s*[:.\-–—]?\s*(.*)$/i;
const NARRATION_LABEL = /^\s*(?:narraci[oó]n|locuci[oó]n|voz(?:\s+en\s+off)?|voice-?over|vo)\b[^:]*:\s*(.*)$/i;
const VISUAL_LABEL = /^\s*(?:visual(?:\s+en\s+pizarra)?|pizarra|en\s+pantalla|imagen)\b[^:]*:\s*(.*)$/i;
const TIME_RANGE = /\(?\s*(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})\s*\)?/;

const stripQuotes = (s: string) => s.trim().replace(/^["“”«']+|["“”»']+$/g, '').trim();

function estimateSeconds(narration: string): number {
  const words = narration.split(/\s+/).filter(Boolean).length;
  return Math.max(6, Math.round(words / 2.5));
}

export function parseScriptText(raw: string): ParsedScript {
  const lines = raw.replace(/\r/g, '').split('\n');
  const scenes: ParsedScriptScene[] = [];
  const preamble: string[] = [];
  let current: (ParsedScriptScene & { field: 'narration' | 'visual' | null }) | null = null;

  const flush = () => {
    if (!current) return;
    current.narration = stripQuotes(current.narration);
    current.visualDirection = stripQuotes(current.visualDirection);
    if (!current.durationSeconds) current.durationSeconds = estimateSeconds(current.narration);
    const { field: _field, ...scene } = current;
    if (scene.narration || scene.visualDirection) scenes.push(scene);
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^editar$/i.test(line)) continue;

    const heading = SCENE_HEADING.exec(line);
    if (heading) {
      flush();
      let title = heading[2] || '';
      let durationSeconds = 0;
      const range = TIME_RANGE.exec(title);
      if (range) {
        const a = Number(range[1]) * 60 + Number(range[2]);
        const b = Number(range[3]) * 60 + Number(range[4]);
        durationSeconds = Math.max(0, b - a);
        title = title.replace(TIME_RANGE, '').trim();
      }
      current = {
        sceneNumber: Number(heading[1]) || scenes.length + 1,
        title: title.replace(/[:\-–—\s]+$/, '').trim(),
        narration: '',
        visualDirection: '',
        durationSeconds,
        field: null,
      };
      continue;
    }

    if (!current) {
      preamble.push(line);
      continue;
    }
    const narr = NARRATION_LABEL.exec(line);
    if (narr) {
      current.field = 'narration';
      current.narration = narr[1];
      continue;
    }
    const vis = VISUAL_LABEL.exec(line);
    if (vis) {
      current.field = 'visual';
      current.visualDirection = vis[1];
      continue;
    }
    if (current.field === 'narration') current.narration += ` ${line}`;
    else if (current.field === 'visual') current.visualDirection += ` ${line}`;
    else current.narration += `${current.narration ? ' ' : ''}${line}`;
  }
  flush();

  return {
    title: preamble[0] || 'Guion importado',
    scenes: scenes.map((s, i) => ({ ...s, sceneNumber: i + 1 })),
    rawText: raw,
  };
}
