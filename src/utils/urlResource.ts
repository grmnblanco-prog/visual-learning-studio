import { Source, StudioOptionKey, UrlIngestResult } from '../types';
import { createUid } from './knowledgeHelpers';
import { computeContentHash, countWords, segmentSourceText } from './sourceParser';

export interface StudioOptionDefinition {
  key: StudioOptionKey;
  label: string;
  description: string;
  defaultSelected: boolean;
}

export const STUDIO_OPTION_DEFINITIONS: StudioOptionDefinition[] = [
  {
    key: 'carousel',
    label: 'Carrusel educativo',
    description: 'Diapositivas visuales listas para exportar en PNG/PDF',
    defaultSelected: true,
  },
  {
    key: 'mindmap',
    label: 'Mapa mental',
    description: 'Nodos y relaciones jerárquicas editables',
    defaultSelected: true,
  },
  {
    key: 'sketchnote',
    label: 'Sketchnote visual',
    description: 'Lámina orgánica con bloques y conectores',
    defaultSelected: true,
  },
  {
    key: 'infographic',
    label: 'Infografía',
    description: 'Lámina informativa estructurada en etapas o comparativa',
    defaultSelected: false,
  },
  {
    key: 'presentation',
    label: 'Presentación',
    description: 'Diapositivas con notas del presentador y citas',
    defaultSelected: true,
  },
  {
    key: 'audiovisual',
    label: 'Guion y storyboard',
    description: 'Narración, texto en pantalla e indicaciones por escena',
    defaultSelected: false,
  },
  {
    key: 'studyAssessment',
    label: 'Manual y evaluación',
    description: 'Guía paso a paso, cuestionario interactivo y flashcards',
    defaultSelected: true,
  },
  {
    key: 'analysis',
    label: 'Análisis crítico y acción',
    description: 'Crítica de supuestos, comparativa, plan de acción y one-pager',
    defaultSelected: true,
  },
];

export const DEFAULT_STUDIO_OPTIONS: StudioOptionKey[] = STUDIO_OPTION_DEFINITIONS
  .filter((d) => d.defaultSelected)
  .map((d) => d.key);

export const ALL_STUDIO_OPTIONS: StudioOptionKey[] = STUDIO_OPTION_DEFINITIONS.map((d) => d.key);

export function extractYouTubeVideoId(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{6,20}$/.test(vParam)) {
        return vParam;
      }
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        const id = parts[1];
        return /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function isBlockedLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((o) => o > 255)) return true;
    const [a, b] = octets;
    if (a === 127 || a === 0) return true; // loopback / current network
    if (a === 10) return true; // RFC1918 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918 172.16.0.0/12
    if (a === 192 && b === 168) return true; // RFC1918 192.168.0.0/16
    if (a === 169 && b === 254) return true; // link-local / metadata 169.254.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  }

  // IPv6 private / link-local
  if (
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:169.254.') ||
    host.startsWith('::ffff:192.168.')
  ) {
    return true;
  }

  return false;
}

export function detectResourceKindAndProvider(urlStr: string): {
  resourceType: 'video' | 'web';
  provider: string;
  canonicalUrl: string;
} {
  const ytId = extractYouTubeVideoId(urlStr);
  if (ytId) {
    return {
      resourceType: 'video',
      provider: 'YouTube',
      canonicalUrl: `https://www.youtube.com/watch?v=${ytId}`,
    };
  }

  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathLower = parsed.pathname.toLowerCase();

    if (host.includes('vimeo.com')) {
      return { resourceType: 'video', provider: 'Vimeo', canonicalUrl: urlStr };
    }
    if (host.includes('loom.com')) {
      return { resourceType: 'video', provider: 'Loom', canonicalUrl: urlStr };
    }
    if (host.includes('ted.com') && pathLower.includes('/talks/')) {
      return { resourceType: 'video', provider: 'TED', canonicalUrl: urlStr };
    }
    if (host.includes('tiktok.com') || host.includes('dailymotion.com') || host.includes('twitch.tv')) {
      return { resourceType: 'video', provider: host, canonicalUrl: urlStr };
    }
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(pathLower)) {
      return { resourceType: 'video', provider: 'Video directo', canonicalUrl: urlStr };
    }

    return {
      resourceType: 'web',
      provider: host || 'Recurso web',
      canonicalUrl: urlStr,
    };
  } catch {
    return { resourceType: 'web', provider: 'Recurso web', canonicalUrl: urlStr };
  }
}

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  canonicalUrl?: string;
  resourceType?: 'video' | 'web';
  provider?: string;
  error?: string;
}

export function validatePublicResourceUrl(rawInput: string): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'Ingresa un enlace válido que comience con https:// o http://.' };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/|$)/.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return { valid: false, error: 'El enlace debe usar el protocolo http:// o https://.' };
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, error: 'El formato del enlace no es válido.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Solo se permiten enlaces http:// o https://.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'El enlace no debe incluir credenciales embebidas.' };
  }

  if (isBlockedLocalOrPrivateHost(parsed.hostname)) {
    return {
      valid: false,
      error: 'Por seguridad, no se permiten direcciones locales ni redes privadas.',
    };
  }

  const detected = detectResourceKindAndProvider(parsed.toString());
  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    canonicalUrl: detected.canonicalUrl,
    resourceType: detected.resourceType,
    provider: detected.provider,
  };
}

export function buildSourceFromUrlIngest(projectId: string, ingest: UrlIngestResult): Source {
  const content = ingest.extractedContent.trim();
  const sourceId = createUid('src');
  const segments = segmentSourceText(sourceId, content, 'markdown');
  const hash = computeContentHash(`${ingest.url}\n${content}`);

  return {
    id: sourceId,
    projectId,
    title: ingest.sourceTitle || ingest.suggestedProjectName || ingest.url,
    type: ingest.resourceType === 'video' ? 'video_url' : 'web_url',
    mimeType: 'text/markdown',
    contentHash: hash,
    rawText: content,
    fileSizeBytes: new Blob([content]).size,
    metadata: {
      author: ingest.provider,
      wordCount: countWords(content),
      segmentCount: segments.length,
      extractedByAI: true,
      sourceUrl: ingest.url,
    },
    segments,
    createdAt: new Date().toISOString(),
  };
}
