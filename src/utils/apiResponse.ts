export function isHtmlWarmupOrProxyResponse(
  rawText: string,
  contentType?: string | null
): boolean {
  const ct = (contentType || '').toLowerCase();
  const trimmed = (rawText || '').trim();
  const lower = trimmed.slice(0, 1200).toLowerCase();

  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }

  if (
    lower.startsWith('<!doctype') ||
    lower.startsWith('<html') ||
    lower.startsWith('<head') ||
    lower.startsWith('<body') ||
    lower.startsWith('<script')
  ) {
    return true;
  }

  if (
    lower.includes('starting server...') ||
    lower.includes('__aistudio_warmup_failed') ||
    (lower.includes('<html') && lower.includes('</html>'))
  ) {
    return true;
  }

  return false;
}

export function shouldRetryApiResponse(
  status: number,
  rawText: string,
  contentType?: string | null
): boolean {
  if (isHtmlWarmupOrProxyResponse(rawText, contentType)) {
    return true;
  }
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

export function formatClientErrorMessage(
  raw: string,
  fallbackStatus: number,
  contentType?: string | null
): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return `Error HTTP ${fallbackStatus}`;

  if (isHtmlWarmupOrProxyResponse(trimmed, contentType)) {
    return 'El servidor de la aplicación se estaba iniciando o reiniciando. Espera unos segundos y vuelve a intentarlo.';
  }

  const jsonStart = trimmed.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        error?: string | { code?: number; message?: string; status?: string };
      };
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (parsed?.error && typeof parsed.error === 'object') {
        if (parsed.error.code === 503 || parsed.error.status === 'UNAVAILABLE') {
          return 'El servicio de Gemini está experimentando alta demanda temporal. Intenta de nuevo en unos segundos.';
        }
        if (parsed.error.code === 429 || parsed.error.status === 'RESOURCE_EXHAUSTED') {
          return 'Se alcanzó el límite temporal de solicitudes de Gemini. Intenta de nuevo en unos segundos.';
        }
        if (parsed.error.message) {
          return parsed.error.message;
        }
      }
    } catch {
      // ignore invalid JSON fragments
    }
  }

  const stripped = trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (stripped.length > 280) {
    return `${stripped.slice(0, 277)}...`;
  }
  return stripped || `Error HTTP ${fallbackStatus}`;
}
