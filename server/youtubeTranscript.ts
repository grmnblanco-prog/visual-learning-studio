/**
 * Fetch public YouTube caption tracks without Gemini (timedtext / player config).
 * Used for local AI mode URL ingestion.
 */

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function timedtextToPlain(xml: string): string {
  const chunks: string[] = [];
  const re = /<text[^>]*>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    const line = decodeXmlEntities(match[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (line) chunks.push(line);
  }
  return chunks.join(' ').replace(/\s+/g, ' ').trim();
}

function json3ToPlain(raw: string): string {
  try {
    const data = JSON.parse(raw) as { events?: Array<{ segs?: Array<{ utf8?: string }> }> };
    const parts: string[] = [];
    for (const ev of data.events || []) {
      for (const seg of ev.segs || []) {
        const t = (seg.utf8 || '').replace(/\n/g, ' ').trim();
        if (t && t !== '\n') parts.push(t);
      }
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

type CaptionTrack = { baseUrl: string; languageCode: string; name?: string; kind?: string };

function pickTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  if (!tracks.length) return null;
  const prefer = ['es', 'es-419', 'es-ES', 'en', 'en-US', 'en-GB'];
  for (const lang of prefer) {
    const hit = tracks.find((t) => (t.languageCode || '').toLowerCase() === lang.toLowerCase());
    if (hit) return hit;
  }
  const nonAsr = tracks.find((t) => (t.kind || '') !== 'asr');
  return nonAsr || tracks[0];
}

function extractCaptionTracks(html: string): CaptionTrack[] {
  const marker = '"captionTracks":';
  const idx = html.indexOf(marker);
  if (idx < 0) return [];
  const start = idx + marker.length;
  if (html[start] !== '[') return [];
  let depth = 0;
  let end = -1;
  for (let i = start; i < html.length && i < start + 200_000; i++) {
    const ch = html[i];
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  if (end < 0) return [];
  const raw = html.slice(start, end);
  try {
    const parsed = JSON.parse(raw) as CaptionTrack[];
    if (Array.isArray(parsed) && parsed.length) return parsed.filter((t) => t?.baseUrl);
  } catch {
    try {
      const unescaped = raw.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      const parsed = JSON.parse(unescaped) as CaptionTrack[];
      if (Array.isArray(parsed) && parsed.length) return parsed.filter((t) => t?.baseUrl);
    } catch {
      return [];
    }
  }
  return [];
}

async function fetchCaptionBody(baseUrl: string): Promise<string> {
  const url = new URL(baseUrl);
  if (!url.searchParams.has('fmt')) url.searchParams.set('fmt', 'json3');
  const res = await fetch(url.toString(), {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    },
  });
  if (!res.ok) throw new Error(`caption HTTP ${res.status}`);
  const raw = await res.text();
  if (url.searchParams.get('fmt') === 'json3' || raw.trimStart().startsWith('{')) {
    const plain = json3ToPlain(raw);
    if (plain.length > 40) return plain;
  }
  return timedtextToPlain(raw);
}

async function fetchViaTimedtextList(youtubeId: string): Promise<{ text: string; language: string } | null> {
  const listUrl = `https://www.youtube.com/api/timedtext?type=list&v=${encodeURIComponent(youtubeId)}`;
  const listRes = await fetch(listUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    },
  });
  if (!listRes.ok) return null;
  const xml = await listRes.text();
  const tracks: CaptionTrack[] = [];
  const trackRe = /<track\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = trackRe.exec(xml))) {
    const attrs = m[1];
    const lang = /lang_code="([^"]+)"/i.exec(attrs)?.[1];
    const name = /name="([^"]*)"/i.exec(attrs)?.[1] || '';
    const kind = /kind="([^"]*)"/i.exec(attrs)?.[1] || '';
    if (!lang) continue;
    const baseUrl = `https://www.youtube.com/api/timedtext?v=${encodeURIComponent(youtubeId)}&lang=${encodeURIComponent(lang)}${name ? `&name=${encodeURIComponent(name)}` : ''}${kind ? `&kind=${encodeURIComponent(kind)}` : ''}&fmt=json3`;
    tracks.push({ baseUrl, languageCode: lang, name, kind });
  }
  const track = pickTrack(tracks);
  if (!track) return null;
  const text = await fetchCaptionBody(track.baseUrl);
  if (!text || text.length < 40) return null;
  return { text, language: track.languageCode || 'und' };
}

/** Returns plain transcript text when public captions exist; otherwise null. */
export async function fetchYouTubeTranscript(youtubeId: string): Promise<{
  text: string;
  language: string;
} | null> {
  try {
    const viaList = await fetchViaTimedtextList(youtubeId);
    if (viaList) return viaList;
  } catch {
    // fall through to watch-page parse
  }

  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}&hl=es`;
  const pageRes = await fetch(watchUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    },
  });
  if (!pageRes.ok) return null;
  const html = await pageRes.text();
  const tracks = extractCaptionTracks(html);
  const track = pickTrack(tracks);
  if (!track) return null;

  try {
    const text = await fetchCaptionBody(track.baseUrl);
    if (!text || text.length < 40) return null;
    return { text, language: track.languageCode || 'und' };
  } catch {
    return null;
  }
}
