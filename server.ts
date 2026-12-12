import 'dotenv/config';
import express, { Request, Response } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GenerateContentParameters, GenerateContentResponse, GoogleGenAI, Type } from '@google/genai';
import { registerWhiteboardVideoRoutes } from './server/whiteboardVideo.ts';
import {
  type BoardSpec,
  boardImagePrompt,
  boardSvgSpec,
  parseBoardStyle,
  referenceImageNote,
} from './server/boardStyles.ts';
import {
  aiModeMiddleware,
  buildAiModeStatus,
  getRequestAiMode,
  localAnalyzeMedia,
  localChatJson,
  localGenerateFromParams,
  localSynthesizeSpeech,
  resolveAiMode,
} from './server/aiMode.ts';
import { extractPdfTextFromBase64 } from './server/localPdfText.ts';
import { registerStorageRoutes } from './server/storageRoutes.ts';
import { fetchYouTubeTranscript } from './server/youtubeTranscript.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-4-hydrogen';
const FALLBACK_MODEL_NAME = 'gemini-3.5-flash-lite';

function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractGeminiErrorInfo(err: unknown): {
  status?: number;
  apiStatus?: string;
  message: string;
} {
  const rawMessage = err instanceof Error ? err.message : String(err || 'Error desconocido');
  let status = (err as { status?: number })?.status;
  let apiStatus = '';
  let cleanMessage = rawMessage;

  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      if (parsed?.error) {
        if (typeof parsed.error.code === 'number') status = parsed.error.code;
        if (typeof parsed.error.status === 'string') apiStatus = parsed.error.status;
        if (typeof parsed.error.message === 'string') cleanMessage = parsed.error.message;
      }
    } catch {
      // keep raw message
    }
  }

  return { status, apiStatus, message: cleanMessage };
}

function isAuthGeminiError(err: unknown): boolean {
  const info = extractGeminiErrorInfo(err);
  return (
    info.message === 'GEMINI_API_KEY_MISSING' ||
    info.message.includes('API_KEY_INVALID') ||
    info.message.includes('PERMISSION_DENIED') ||
    info.apiStatus === 'PERMISSION_DENIED' ||
    info.status === 401 ||
    info.status === 403
  );
}

function isTransientGeminiError(err: unknown): boolean {
  const info = extractGeminiErrorInfo(err);
  const combined = `${info.status ?? ''} ${info.apiStatus} ${info.message}`.toLowerCase();
  return (
    info.status === 429 ||
    info.status === 503 ||
    info.status === 502 ||
    info.status === 504 ||
    combined.includes('503') ||
    combined.includes('unavailable') ||
    combined.includes('high demand') ||
    combined.includes('overloaded') ||
    combined.includes('429') ||
    combined.includes('resource_exhausted') ||
    combined.includes('econnreset') ||
    combined.includes('etimedout') ||
    combined.includes('fetch failed')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientGeminiError(err) || attempt === maxRetries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 400);
      await new Promise((r) => setTimeout(r, 900 * Math.pow(2, attempt) + jitter));
    }
  }
  throw lastErr;
}

async function generateWithFallback(
  ai: GoogleGenAI | null,
  buildParams: (model: string) => GenerateContentParameters
): Promise<{ response: GenerateContentResponse | { text: string }; modelUsed: string }> {
  if (getRequestAiMode() === 'local') {
    const local = await localGenerateFromParams(buildParams);
    return { response: { text: local.text }, modelUsed: local.modelUsed };
  }
  if (!ai) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  try {
    const response = await withRetry(() => ai.models.generateContent(buildParams(MODEL_NAME)), 2);
    return { response, modelUsed: MODEL_NAME };
  } catch (primaryErr) {
    if (!isTransientGeminiError(primaryErr)) {
      throw primaryErr;
    }
    const response = await withRetry(
      () => ai.models.generateContent(buildParams(FALLBACK_MODEL_NAME)),
      1
    );
    return { response, modelUsed: FALLBACK_MODEL_NAME };
  }
}

/** Returns Gemini client in cloud mode; null in local mode (text goes through Ollama). */
function getAiClient(apiVersion?: string): GoogleGenAI | null {
  if (getRequestAiMode() === 'local') return null;
  return getGeminiClient(apiVersion);
}

function handleApiError(res: Response, err: unknown): void {
  const info = extractGeminiErrorInfo(err);
  const message = info.message;
  if (message === 'GEMINI_API_KEY_MISSING') {
    res.status(503).json({
      error: 'La clave de Gemini no está configurada en el entorno del servidor (Settings > Secrets).',
      model: MODEL_NAME,
    });
    return;
  }
  if (isAuthGeminiError(err)) {
    res.status(401).json({
      error: 'La clave de Gemini es inválida o no tiene permisos suficientes. Revisa Settings > Secrets.',
      model: MODEL_NAME,
    });
    return;
  }
  if (
    info.status === 429 ||
    info.apiStatus === 'RESOURCE_EXHAUSTED' ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.includes('429')
  ) {
    res.status(429).json({
      error: 'Se alcanzó el límite temporal de solicitudes de Gemini. Intenta de nuevo en unos segundos.',
      model: MODEL_NAME,
    });
    return;
  }
  if (
    info.status === 503 ||
    info.apiStatus === 'UNAVAILABLE' ||
    message.toLowerCase().includes('high demand') ||
    message.toLowerCase().includes('overloaded') ||
    message.toLowerCase().includes('unavailable')
  ) {
    res.status(503).json({
      error:
        'El servicio de Gemini está experimentando una alta demanda temporal. Reintentamos automáticamente, pero sigue saturado; intenta de nuevo en unos segundos.',
      model: MODEL_NAME,
    });
    return;
  }
  res.status(500).json({
    error: `Error en la generación con Gemini: ${message}`,
    model: MODEL_NAME,
  });
}

function parseJsonText<T>(raw: string | undefined, fallbackMsg: string): T {
  if (!raw) throw new Error(fallbackMsg);
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned) as T;
}

class UrlValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function extractYouTubeIdServer(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{6,20}$/.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        return /^[a-zA-Z0-9_-]{6,20}$/.test(parts[1]) ? parts[1] : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function isBlockedIpAddress(ipRaw: string): boolean {
  const ip = ipRaw.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (ip.startsWith('::ffff:')) {
      return isBlockedIpAddress(ip.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<{
  url: URL;
  canonicalUrl: string;
  resourceType: 'video' | 'web';
  provider: string;
  youtubeId: string | null;
}> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    throw new UrlValidationError('Ingresa un enlace válido para analizar.', 400);
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    throw new UrlValidationError('El formato del enlace no es válido.', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UrlValidationError('Solo se permiten enlaces http:// o https://.', 400);
  }
  if (parsed.username || parsed.password) {
    throw new UrlValidationError('El enlace no puede contener credenciales.', 400);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new UrlValidationError('No se permiten direcciones locales ni redes internas.', 400);
  }

  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      throw new UrlValidationError('No se permiten direcciones IP privadas o reservadas.', 400);
    }
  } else {
    try {
      const resolved = await dns.lookup(host, { all: true });
      if (!resolved.length || resolved.some((entry) => isBlockedIpAddress(entry.address))) {
        throw new UrlValidationError('El dominio apunta a una dirección privada o no permitida.', 400);
      }
    } catch (err) {
      if (err instanceof UrlValidationError) throw err;
      throw new UrlValidationError(`No se pudo resolver el dominio "${host}". Verifica el enlace.`, 400);
    }
  }

  const youtubeId = extractYouTubeIdServer(parsed.toString());
  if (youtubeId) {
    return {
      url: parsed,
      canonicalUrl: `https://www.youtube.com/watch?v=${youtubeId}`,
      resourceType: 'video',
      provider: 'YouTube',
      youtubeId,
    };
  }

  const cleanHost = host.replace(/^www\./, '');
  const pathLower = parsed.pathname.toLowerCase();
  const isVideoHost =
    cleanHost.includes('vimeo.com') ||
    cleanHost.includes('loom.com') ||
    (cleanHost.includes('ted.com') && pathLower.includes('/talks/')) ||
    cleanHost.includes('dailymotion.com') ||
    /\.(mp4|webm|mov|m4v)(\?|$)/i.test(pathLower);

  return {
    url: parsed,
    canonicalUrl: parsed.toString(),
    resourceType: isVideoHost ? 'video' : 'web',
    provider: cleanHost.includes('vimeo.com')
      ? 'Vimeo'
      : cleanHost.includes('loom.com')
      ? 'Loom'
      : cleanHost.includes('ted.com')
      ? 'TED'
      : cleanHost,
    youtubeId: null,
  };
}

async function safeFetchPublicUrl(
  initialUrl: URL,
  maxBytes = 1_500_000
): Promise<{ text: string; contentType: string; finalUrl: string }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= 3; hop++) {
    const res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8500),
      headers: {
        'User-Agent': 'VisualLearningStudio/1.0 (+https://ai.google.dev)',
        Accept: 'text/html,text/plain,text/markdown,application/json;q=0.9,*/*;q=0.8',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc || hop === 3) {
        throw new Error('Demasiadas redirecciones al acceder al enlace.');
      }
      const nextRaw = new URL(loc, currentUrl).toString();
      const validatedNext = await assertSafePublicUrl(nextRaw);
      currentUrl = validatedNext.url;
      continue;
    }

    if (!res.ok) {
      throw new Error(`El recurso respondió con estado HTTP ${res.status}.`);
    }

    const contentType = (res.headers.get('content-type') || 'text/plain').toLowerCase();
    const reader = res.body?.getReader();
    if (!reader) {
      return { text: '', contentType, finalUrl: currentUrl.toString() };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const combined = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return { text: decoder.decode(combined), contentType, finalUrl: currentUrl.toString() };
  }
  throw new Error('No se pudo obtener el recurso.');
}

function extractReadableHtmlServer(html: string): { title: string; description: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["']/i);
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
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

  return {
    title: (titleMatch?.[1] || '').replace(/\s+/g, ' ').trim(),
    description: (descMatch?.[1] || '').replace(/\s+/g, ' ').trim(),
    text: cleaned,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(aiModeMiddleware);
  app.use(express.json({ limit: '50mb' }));
  registerStorageRoutes(app);
  registerWhiteboardVideoRoutes(app, {
    getGeminiClient,
    withRetry,
    handleApiError,
    resolveAiMode,
    localSynthesizeSpeech,
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, model: MODEL_NAME });
  });

  app.get('/api/ai/provider-status', (req: Request, res: Response) => {
    const status = buildAiModeStatus(req);
    res.json({
      data: status,
      model: status.mode === 'local' ? status.local.textModel : MODEL_NAME,
    });
  });

  // 1. Multimodal Image / PDF source extraction
  app.post('/api/ai/analyze-media', async (req: Request, res: Response) => {
    try {
      const { base64Data, mimeType, fileName, prompt } = req.body as {
        base64Data: string;
        mimeType: string;
        fileName: string;
        prompt?: string;
      };
      if (!base64Data || !mimeType) {
        res.status(400).json({ error: 'Faltan datos binarios o MIME del archivo.' });
        return;
      }

      const pureBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const mediaPrompt =
        prompt ||
        `Analiza el archivo "${fileName}". Extrae todo el texto legible, describe diagramas o esquemas si los hay y enumera conceptos clave en español. Si hay secciones o páginas, márcalas con "--- Página N ---" o encabezados Markdown.
Regla editorial estricta: Si la imagen corresponde únicamente a la portada, cubierta o contraportada de un libro u obra sin mostrar capítulos ni cuerpo completo, marca isBookCover=true, indica solo los datos bibliográficos legibles (detectedTitle, detectedAuthor, detectedEdition) sin inventar capítulos de memoria, y redacta en contentAccessWarning un aviso explícito indicando que la portada permite identificar la obra pero no da acceso a su contenido interno.`;

      const mediaSchema = {
        type: Type.OBJECT,
        properties: {
          extractedText: { type: Type.STRING },
          summary: { type: Type.STRING },
          detectedConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
          isBookCover: { type: Type.BOOLEAN },
          detectedTitle: { type: Type.STRING },
          detectedAuthor: { type: Type.STRING },
          detectedEdition: { type: Type.STRING },
          contentAccessWarning: { type: Type.STRING },
        },
        required: ['extractedText', 'summary', 'detectedConcepts', 'isBookCover'],
      };

      type MediaPayload = {
        extractedText: string;
        summary: string;
        detectedConcepts: string[];
        isBookCover?: boolean;
        detectedTitle?: string;
        detectedAuthor?: string;
        detectedEdition?: string;
        contentAccessWarning?: string;
      };

      if (getRequestAiMode() === 'local') {
        const isPdf = mimeType === 'application/pdf' || String(fileName).toLowerCase().endsWith('.pdf');
        if (isPdf) {
          let pdfText = '';
          try {
            pdfText = await extractPdfTextFromBase64(pureBase64);
          } catch {
            pdfText = '';
          }
          if (pdfText.length >= 80) {
            const structured = await localChatJson({
              system: 'Eres un analista educativo preciso.',
              user: `${mediaPrompt}\n\nTEXTO EXTRAÍDO DEL PDF:\n${pdfText.slice(0, 48000)}`,
              schemaHint: JSON.stringify({
                extractedText: 'string',
                summary: 'string',
                detectedConcepts: ['string'],
                isBookCover: false,
              }),
            });
            const data = parseJsonText<MediaPayload>(structured.text, 'No se pudo analizar el PDF localmente.');
            if (!data.extractedText?.trim()) data.extractedText = pdfText.slice(0, 20000);
            res.json({ data, model: structured.model });
            return;
          }
        }

        const vision = await localAnalyzeMedia({
          mimeType,
          base64Data: pureBase64,
          fileName,
          prompt: mediaPrompt,
        });
        const data = parseJsonText<MediaPayload>(vision.text, 'No se pudo analizar el archivo en modo local.');
        res.json({ data, model: vision.modelUsed });
        return;
      }

      const ai = getAiClient();
      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: {
          parts: [
            { inlineData: { mimeType, data: pureBase64 } },
            { text: mediaPrompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: mediaSchema,
        },
      }));

      const data = parseJsonText<MediaPayload>(response.text, 'No se pudo analizar el archivo.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });
  // 1b. URL / Video Resource Ingestion & Project Metadata Suggestion
  app.post('/api/ai/ingest-url', async (req: Request, res: Response) => {
    try {
      const {
        url,
        outputLanguage = 'Español',
        depthLevel = 'intermedio',
        targetAudience = 'Estudiantes y profesionales',
      } = req.body as {
        url: string;
        outputLanguage?: string;
        depthLevel?: string;
        targetAudience?: string;
      };

      let validated: Awaited<ReturnType<typeof assertSafePublicUrl>>;
      try {
        validated = await assertSafePublicUrl(url);
      } catch (err) {
        if (err instanceof UrlValidationError) {
          res.status(err.statusCode).json({ error: err.message, model: MODEL_NAME });
          return;
        }
        throw err;
      }

      const ai = getAiClient();

      const ingestSchema = {
        type: Type.OBJECT,
        properties: {
          sourceTitle: { type: Type.STRING },
          suggestedProjectName: { type: Type.STRING },
          suggestedDescription: { type: Type.STRING },
          suggestedCategory: { type: Type.STRING },
          suggestedObjectives: { type: Type.ARRAY, items: { type: Type.STRING } },
          detectedConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
          extractedContent: { type: Type.STRING },
        },
        required: [
          'sourceTitle',
          'suggestedProjectName',
          'suggestedDescription',
          'suggestedCategory',
          'suggestedObjectives',
          'detectedConcepts',
          'extractedContent',
        ],
      };

      const structuringInstruction = `Eres un curador pedagógico de Visual Learning Studio.
Idioma de salida obligatorio: ${outputLanguage}.
Público objetivo: ${targetAudience}. Nivel: ${depthLevel}.
Debes extraer y estructurar TODO el contenido educativo útil del recurso en Markdown con encabezados "## Sección" claros para que el Motor de Conocimiento pueda segmentarlo con precisión.
Reglas:
- "sourceTitle": título fiel del video o recurso.
- "suggestedProjectName": nombre conciso y claro para un proyecto de estudio basado en este recurso.
- "suggestedDescription": resumen de 1-2 frases del alcance educativo.
- "suggestedCategory": categoría temática breve (ej. "Ciencia de Datos", "Pedagogía", "Desarrollo Web").
- "suggestedObjectives": de 3 a 4 objetivos de aprendizaje concretos.
- "detectedConcepts": de 4 a 8 conceptos clave tratados.
- "extractedContent": documento Markdown rico (entre 400 y 2500 palabras si el contenido lo permite) con secciones "## ...", definiciones, ejemplos, pasos y conclusiones fieles al recurso, sin inventar datos ajenos al mismo.`;

      type RawIngestPayload = {
        sourceTitle: string;
        suggestedProjectName: string;
        suggestedDescription: string;
        suggestedCategory: string;
        suggestedObjectives: string[];
        detectedConcepts: string[];
        extractedContent: string;
      };

      let parsedPayload: RawIngestPayload | null = null;
      let modelUsed = MODEL_NAME;

      const localMode = getRequestAiMode() === 'local';

      if (validated.youtubeId) {
        // Fetch public YouTube oEmbed metadata for reliable title/author context
        let oembedHint = '';
        let oembedTitle = '';
        try {
          const oembedUrl = new URL(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(validated.canonicalUrl)}&format=json`
          );
          const metaRes = await safeFetchPublicUrl(oembedUrl, 128_000);
          const meta = JSON.parse(metaRes.text) as { title?: string; author_name?: string };
          if (meta.title) {
            oembedTitle = meta.title;
            oembedHint = `\nTítulo detectado en YouTube: "${meta.title}"${meta.author_name ? ` | Canal: ${meta.author_name}` : ''}.`;
          }
        } catch {
          // Optional metadata; continue without blocking
        }

        // Local mode: public captions + page text (no Gemini fileUri / urlContext).
        if (localMode) {
          let transcriptText = '';
          let transcriptLang = '';
          try {
            const caps = await fetchYouTubeTranscript(validated.youtubeId);
            if (caps?.text) {
              transcriptText = caps.text;
              transcriptLang = caps.language;
            }
          } catch {
            transcriptText = '';
          }

          let pageText = '';
          try {
            const page = await safeFetchPublicUrl(validated.url, 1_500_000);
            pageText = extractReadableHtmlServer(page.text).text;
          } catch {
            pageText = '';
          }

          const transcriptBlock = transcriptText
            ? `\nTRANSCRIPCIÓN PÚBLICA (${transcriptLang || 'auto'}):\n${transcriptText.slice(0, 28000)}`
            : '';
          const corpus = [oembedHint, transcriptBlock, pageText].filter(Boolean).join('\n\n').trim();
          if (corpus.length < 120) {
            res.status(422).json({
              error:
                'Modo local: este video no tiene subtítulos públicos recuperables. Pega la transcripción en Fuentes, o usa modo Nube (Gemini).',
              model: 'local',
            });
            return;
          }
          const structured = await generateWithFallback(ai, (model) => ({
            model,
            contents: `URL del video: ${validated.canonicalUrl}${oembedHint}\n\nCONTENIDO PÚBLICO RECUPERADO:\n${corpus.slice(0, 32000)}`,
            config: {
              systemInstruction: structuringInstruction,
              responseMimeType: 'application/json',
              responseSchema: ingestSchema,
            },
          }));
          modelUsed = structured.modelUsed;
          parsedPayload = parseJsonText<RawIngestPayload>(
            structured.response.text,
            'No se pudo estructurar el contenido del video.'
          );
          if (!parsedPayload.sourceTitle && oembedTitle) parsedPayload.sourceTitle = oembedTitle;
        } else {
          try {
            const resVideo = await generateWithFallback(ai, (model) => ({
              model,
              contents: {
                parts: [
                  { fileData: { fileUri: validated.canonicalUrl } },
                  {
                    text: `Analiza íntegramente este video educativo (${validated.canonicalUrl}).${oembedHint}
Extrae las ideas principales, explicaciones, ejemplos, pasos prácticos y definiciones para producir material didáctico en ${outputLanguage}.`,
                  },
                ],
              },
              config: {
                systemInstruction: structuringInstruction,
                responseMimeType: 'application/json',
                responseSchema: ingestSchema,
              },
            }));
            modelUsed = resVideo.modelUsed;
            parsedPayload = parseJsonText<RawIngestPayload>(
              resVideo.response.text,
              'No se pudo extraer contenido del video.'
            );
          } catch (videoErr) {
            if (isAuthGeminiError(videoErr) || isTransientGeminiError(videoErr)) {
              throw videoErr;
            }
            // Fallback using URL Context + Google Search grounding when direct video URI isn't accessible
            const grounded = await generateWithFallback(ai, (model) => ({
              model,
              contents: `Investiga y sintetiza en profundidad el contenido educativo del video: ${validated.canonicalUrl}.${oembedHint}
Incluye todos los temas tratados, conceptos clave, pasos y ejemplos mencionados en el video o su descripción/transcripción pública.`,
              config: {
                tools: [{ urlContext: {} }, { googleSearch: {} }],
              },
            }));

            const rawSummary = (grounded.response.text || '').trim();
            if (rawSummary.length < 80) {
              res.status(422).json({
                error:
                  'No fue posible acceder al contenido de este video (puede ser privado o restringido). Prueba con otro enlace público o pega la transcripción en Fuentes.',
                model: grounded.modelUsed,
              });
              return;
            }

            const structured = await generateWithFallback(ai, (model) => ({
              model,
              contents: `Enlace original: ${validated.canonicalUrl}${oembedHint}\n\nCONTENIDO RECUPERADO:\n${rawSummary.slice(0, 26000)}`,
              config: {
                systemInstruction: structuringInstruction,
                responseMimeType: 'application/json',
                responseSchema: ingestSchema,
              },
            }));
            modelUsed = structured.modelUsed;
            parsedPayload = parseJsonText<RawIngestPayload>(
              structured.response.text,
              'No se pudo estructurar el contenido del video.'
            );
          }
        }
      } else {
        // Web resource or non-YouTube video page
        let directReadableText = '';
        let pageTitle = '';
        let pageDesc = '';

        try {
          const fetched = await safeFetchPublicUrl(validated.url);
          if (fetched.contentType.includes('html')) {
            const parsedHtml = extractReadableHtmlServer(fetched.text);
            pageTitle = parsedHtml.title;
            pageDesc = parsedHtml.description;
            directReadableText = parsedHtml.text;
          } else if (
            fetched.contentType.includes('text/') ||
            fetched.contentType.includes('json') ||
            fetched.contentType.includes('xml')
          ) {
            directReadableText = fetched.text;
          }
        } catch {
          // Will attempt urlContext fallback below
        }

        if (directReadableText.length >= 250) {
          const resDirect = await generateWithFallback(ai, (model) => ({
            model,
            contents: `URL del recurso: ${validated.canonicalUrl}
${pageTitle ? `Título HTML: ${pageTitle}\n` : ''}${pageDesc ? `Descripción meta: ${pageDesc}\n` : ''}
CONTENIDO EXTRAÍDO DEL RECURSO:
${directReadableText.slice(0, 28000)}`,
            config: {
              systemInstruction: structuringInstruction,
              responseMimeType: 'application/json',
              responseSchema: ingestSchema,
            },
          }));
          modelUsed = resDirect.modelUsed;
          parsedPayload = parseJsonText<RawIngestPayload>(
            resDirect.response.text,
            'No se pudo estructurar el contenido del enlace.'
          );
        } else if (localMode) {
          res.status(422).json({
            error:
              'Modo local: no se pudo leer texto suficiente de esa URL (páginas con mucho JavaScript). Pega el contenido en Fuentes o usa modo Nube.',
            model: 'local',
          });
          return;
        } else {
          // Use Gemini URL Context tool for dynamic/JS-rendered pages or video landing pages
          const ctxResponse = await generateWithFallback(ai, (model) => ({
            model,
            contents: `Lee y extrae el contenido educativo completo del recurso en ${validated.canonicalUrl}. Incluye título, conceptos, explicaciones, pasos y ejemplos reales del recurso.`,
            config: {
              tools: [{ urlContext: {} }],
            },
          }));

          const rawText = (ctxResponse.response.text || directReadableText).trim();
          if (rawText.length < 80) {
            res.status(422).json({
              error:
                'No se pudo extraer texto suficiente de ese enlace. Verifica que la URL sea pública o pega el contenido directamente en Fuentes.',
              model: ctxResponse.modelUsed,
            });
            return;
          }

          const structured = await generateWithFallback(ai, (model) => ({
            model,
            contents: `URL del recurso: ${validated.canonicalUrl}\n${pageTitle ? `Título: ${pageTitle}\n` : ''}\nCONTENIDO:\n${rawText.slice(0, 26000)}`,
            config: {
              systemInstruction: structuringInstruction,
              responseMimeType: 'application/json',
              responseSchema: ingestSchema,
            },
          }));
          modelUsed = structured.modelUsed;
          parsedPayload = parseJsonText<RawIngestPayload>(
            structured.response.text,
            'No se pudo estructurar el recurso web.'
          );
        }
      }

      res.json({
        data: {
          url: validated.canonicalUrl,
          resourceType: validated.resourceType,
          provider: validated.provider,
          ...parsedPayload,
        },
        model: modelUsed,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 2. Knowledge Engine extraction
  app.post('/api/ai/extract-knowledge', async (req: Request, res: Response) => {
    try {
      const { segments, projectConfig } = req.body as {
        segments: Array<{
          sourceId: string;
          sourceTitle: string;
          segment: { id: string; label: string; content: string };
        }>;
        projectConfig: {
          name: string;
          category: string;
          outputLanguage: string;
          targetAudience: string;
          depthLevel: string;
          learningObjectives: string[];
        };
      };

      if (!segments || segments.length === 0) {
        res.status(400).json({ error: 'Debes proporcionar al menos un segmento fuente para extraer conocimiento.' });
        return;
      }

      const ai = getAiClient();
      const formattedSegments = segments
        .map(
          (s) =>
            `[sourceId="${s.sourceId}" | sourceTitle="${s.sourceTitle}" | segmentId="${s.segment.id}" | segmentLabel="${s.segment.label}"]\n${s.segment.content}`
        )
        .join('\n\n---\n\n');

      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Proyecto: ${projectConfig.name}
Categoría: ${projectConfig.category}
Idioma de salida: ${projectConfig.outputLanguage}
Público objetivo: ${projectConfig.targetAudience}
Nivel de profundidad: ${projectConfig.depthLevel}
Objetivos declarados: ${projectConfig.learningObjectives.join('; ')}

SEGMENTOS FUENTE:
${formattedSegments}`,
          config: {
            systemInstruction: `Eres el Motor Central de Conocimiento y analista editorial de Visual Learning Studio.
Analiza ÚNICAMENTE los segmentos provistos. No inventes capítulos, citas, cifras ni conclusiones que no estén verificadas en las fuentes.
Reglas críticas de trazabilidad y rigor:
- Nunca inventes citas ni IDs. Cada citation DEBE usar exactamente los valores sourceId, sourceTitle, segmentId y segmentLabel de los segmentos provistos, junto con un excerpt textual corto extraído de ese segmento.
- Distingue origin ("fuente" vs "inferencia_ia") Y evidenceLevel con exactamente uno de estos valores:
  - "en_el_texto": afirmación respaldada directamente por el material disponible.
  - "interpretacion": lectura razonada o conexión didáctica derivada del texto.
  - "contexto_externo": marco contextual ajeno al fragmento solo para situar el tema.
  - "no_verificable": dato o cuestión que no puede confirmarse con el material disponible.
- Incluye masterSheet con: bibliographicRef (solo campos visibles en las fuentes, sin inventar), centralThesis, coverageScope (analyzedScope, missingOrUnavailable y representativenessNote indicando cobertura proporcional), chapterSummaries (por bloque/sección real), authorLimitations y proposedApplications (distinguiendo "aplicacion_analista" vs "sugerido_en_fuente").
- Redacta todo en ${projectConfig.outputLanguage}.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                structuredSummary: { type: Type.STRING },
                masterSheet: {
                  type: Type.OBJECT,
                  properties: {
                    bibliographicRef: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        author: { type: Type.STRING },
                        editionOrYear: { type: Type.STRING },
                        discipline: { type: Type.STRING },
                      },
                    },
                    centralThesis: { type: Type.STRING },
                    coverageScope: {
                      type: Type.OBJECT,
                      properties: {
                        analyzedScope: { type: Type.STRING },
                        missingOrUnavailable: { type: Type.STRING },
                        representativenessNote: { type: Type.STRING },
                      },
                      required: ['analyzedScope', 'missingOrUnavailable', 'representativenessNote'],
                    },
                    chapterSummaries: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          keyIdea: { type: Type.STRING },
                          sourceLabel: { type: Type.STRING },
                        },
                        required: ['title', 'keyIdea'],
                      },
                    },
                    authorLimitations: { type: Type.ARRAY, items: { type: Type.STRING } },
                    proposedApplications: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          application: { type: Type.STRING },
                          context: { type: Type.STRING },
                          originNote: { type: Type.STRING },
                        },
                        required: ['application', 'context', 'originNote'],
                      },
                    },
                  },
                  required: ['centralThesis', 'coverageScope', 'chapterSummaries', 'authorLimitations', 'proposedApplications'],
                },
                learningSequence: { type: Type.ARRAY, items: { type: Type.STRING } },
                learningObjectives: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      text: { type: Type.STRING },
                      bloomLevel: { type: Type.STRING },
                    },
                    required: ['text', 'bloomLevel'],
                  },
                },
                concepts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      importance: { type: Type.STRING },
                      summary: { type: Type.STRING },
                      origin: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['name', 'importance', 'summary', 'origin', 'evidenceLevel', 'segmentId', 'excerpt'],
                  },
                },
                definitions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      term: { type: Type.STRING },
                      definition: { type: Type.STRING },
                      context: { type: Type.STRING },
                      origin: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['term', 'definition', 'origin', 'evidenceLevel', 'segmentId', 'excerpt'],
                  },
                },
                claims: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      statement: { type: Type.STRING },
                      evidenceSummary: { type: Type.STRING },
                      dataPoint: { type: Type.STRING },
                      confidence: { type: Type.STRING },
                      origin: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['statement', 'evidenceSummary', 'confidence', 'origin', 'evidenceLevel', 'segmentId', 'excerpt'],
                  },
                },
                examples: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                      origin: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['title', 'description', 'origin', 'segmentId', 'excerpt'],
                  },
                },
                procedures: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      goal: { type: Type.STRING },
                      steps: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            stepNumber: { type: Type.INTEGER },
                            title: { type: Type.STRING },
                            instruction: { type: Type.STRING },
                            tip: { type: Type.STRING },
                          },
                          required: ['stepNumber', 'title', 'instruction'],
                        },
                      },
                      origin: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['title', 'goal', 'steps', 'origin', 'segmentId', 'excerpt'],
                  },
                },
                relationships: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      fromConcept: { type: Type.STRING },
                      toConcept: { type: Type.STRING },
                      relationLabel: { type: Type.STRING },
                      description: { type: Type.STRING },
                      origin: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['fromConcept', 'toConcept', 'relationLabel', 'origin', 'segmentId', 'excerpt'],
                  },
                },
                glossary: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      term: { type: Type.STRING },
                      meaning: { type: Type.STRING },
                      origin: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['term', 'meaning', 'origin', 'segmentId', 'excerpt'],
                  },
                },
                openQuestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      rationale: { type: Type.STRING },
                      origin: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['question', 'rationale', 'origin', 'segmentId', 'excerpt'],
                  },
                },
                contradictions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      topic: { type: Type.STRING },
                      sideA: { type: Type.STRING },
                      sideB: { type: Type.STRING },
                      note: { type: Type.STRING },
                      evidenceLevel: { type: Type.STRING },
                      sourceId: { type: Type.STRING },
                      sourceTitle: { type: Type.STRING },
                      segmentId: { type: Type.STRING },
                      segmentLabel: { type: Type.STRING },
                      excerpt: { type: Type.STRING },
                    },
                    required: ['topic', 'sideA', 'sideB', 'note'],
                  },
                },
              },
              required: [
                'structuredSummary',
                'masterSheet',
                'learningSequence',
                'learningObjectives',
                'concepts',
                'definitions',
                'claims',
                'examples',
                'procedures',
                'relationships',
                'glossary',
                'openQuestions',
                'contradictions',
              ],
            },
          },
      }));

      const data = parseJsonText<Record<string, unknown>>(
        response.text,
        'No se recibió conocimiento estructurado de Gemini.'
      );
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 3. Carousel Generation
  app.post('/api/ai/generate-carousel', async (req: Request, res: Response) => {
    try {
      const { knowledge, templateConfig, projectConfig } = req.body;
      const ai = getAiClient();

      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Proyecto: ${projectConfig.name} (${projectConfig.targetAudience}, nivel ${projectConfig.depthLevel})
Formato: ${templateConfig.format}, Cantidad de diapositivas: ${templateConfig.slideCount}
Conocimiento aprobado:
${JSON.stringify(knowledge).slice(0, 14000)}`,
        config: {
          systemInstruction: `Diseña un carrusel educativo de alto impacto en ${projectConfig.outputLanguage}.
Estructura obligatoria: primera diapositiva "portada", intermedias "desarrollo", penúltima "resumen", última "cta".
Layouts válidos: "centrado", "dividido", "tarjeta", "cita", "pasos".
Cada slide debe ser conciso, legible y pedagógico.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              slides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    role: { type: Type.STRING },
                    layout: { type: Type.STRING },
                    eyebrow: { type: Type.STRING },
                    title: { type: Type.STRING },
                    subtitle: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    footerAuthor: { type: Type.STRING },
                  },
                  required: ['role', 'layout', 'eyebrow', 'title', 'subtitle', 'bullets', 'footerAuthor'],
                },
              },
            },
            required: ['title', 'slides'],
          },
        },
      }));

      const data = parseJsonText<Record<string, unknown>>(response.text, 'Error generando carrusel.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 4. Visual Synthesis (MindMap, Sketchnote, Infographic)
  app.post('/api/ai/generate-visual-synthesis', async (req: Request, res: Response) => {
    try {
      const { type, knowledge, config, projectConfig } = req.body;
      const ai = getAiClient();

      if (type === 'mindmap') {
        const requestedMode = config?.layoutMode || 'radial';
        const modeInstruction =
          requestedMode === 'flujograma'
            ? 'Genera un Flujograma de procesos y decisiones con 1 nodo inicio (nodeRole="inicio", level 0), 3-4 pasos de proceso (nodeRole="proceso", level 1), 1-2 nodos de decisión (nodeRole="decision", level 1) con bifurcaciones etiquetadas "Sí" y "No", y 1 nodo cierre (nodeRole="fin", level 2). Usa paleta Whiteboard (#1E3A5F azul oscuro principal, #15803D verde para éxito/Sí, #EA580C naranja para decisiones/alertas/No, #CA8A04 amarillo).'
            : requestedMode === 'jerarquico'
            ? 'Genera un Mapa Conceptual jerárquico con 1 concepto raíz (level 0), 3-4 conceptos principales (level 1) y 4-6 subconceptos (level 2) conectados por aristas con verbos proposicionales claros. Usa paleta Whiteboard (#1E3A5F, #15803D, #EA580C, #CA8A04).'
            : 'Crea 1 nodo raíz (level 0), 4-5 ramas principales (level 1) y 4-6 subramas (level 2) conectadas con aristas etiquetadas en español. Usa paleta Whiteboard (#1E3A5F azul oscuro principal, #15803D verde, #EA580C naranja, #CA8A04 amarillo).';

        const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
          model,
          contents: `Genera un diagrama tipo "${requestedMode}" estilo Whiteboard Learning en ${projectConfig.outputLanguage} para "${projectConfig.name}".
Conocimiento: ${JSON.stringify(knowledge).slice(0, 12000)}`,
          config: {
            systemInstruction: modeInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                nodes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      label: { type: Type.STRING },
                      notes: { type: Type.STRING },
                      color: { type: Type.STRING },
                      group: { type: Type.STRING },
                      level: { type: Type.INTEGER },
                      nodeRole: { type: Type.STRING },
                    },
                    required: ['id', 'label', 'notes', 'color', 'group', 'level'],
                  },
                },
                edges: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sourceId: { type: Type.STRING },
                      targetId: { type: Type.STRING },
                      label: { type: Type.STRING },
                    },
                    required: ['sourceId', 'targetId', 'label'],
                  },
                },
              },
              required: ['title', 'nodes', 'edges'],
            },
          },
        }));
        const data = parseJsonText<Record<string, unknown>>(response.text, 'Error generando diagrama.');
        res.json({ data, model: modelUsed });
        return;
      }

      if (type === 'sketchnote') {
        const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
          model,
          contents: `Genera unos Apuntes Visuales (Sketchnote editorial) estilo "${config.sketchnoteStyle || 'cuaderno'}" en ${projectConfig.outputLanguage} para "${projectConfig.name}".
Conocimiento: ${JSON.stringify(knowledge).slice(0, 12000)}`,
          config: {
            systemInstruction:
              'Crea una síntesis visual de alto impacto con: título memorable, subtítulo breve, centralIdea (tesis en 1-2 frases), exactamente 6 bloques temáticos escaneables (en summary incluye 3 ideas breves separadas por ";" para leer como viñetas claras), palabras clave cortas, icono ("lightbulb","target","layers","compass","git-branch","check","book","zap"), highlight breve, connectors y 3 takeaways accionables para recordar.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                subtitle: { type: Type.STRING },
                centralIdea: { type: Type.STRING },
                takeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
                blocks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      title: { type: Type.STRING },
                      keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                      summary: { type: Type.STRING },
                      icon: { type: Type.STRING },
                      highlight: { type: Type.STRING },
                    },
                    required: ['id', 'title', 'keywords', 'summary', 'icon', 'highlight'],
                  },
                },
                connectors: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      fromBlockId: { type: Type.STRING },
                      toBlockId: { type: Type.STRING },
                      label: { type: Type.STRING },
                    },
                    required: ['fromBlockId', 'toBlockId', 'label'],
                  },
                },
              },
              required: ['title', 'subtitle', 'centralIdea', 'takeaways', 'blocks', 'connectors'],
            },
          },
        }));
        const data = parseJsonText<Record<string, unknown>>(response.text, 'Error generando sketchnote.');
        res.json({ data, model: modelUsed });
        return;
      }

      // Infographic
      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Genera una infografía de estructura "${config.infographicStructure || 'procesos'}" en ${projectConfig.outputLanguage} para "${projectConfig.name}".
Conocimiento: ${JSON.stringify(knowledge).slice(0, 12000)}`,
        config: {
          systemInstruction:
            'Crea de 4 a 6 bloques ordenados con kicker corto, título claro, dato o etiqueta destacada y explicación sintética.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              footerSourceNote: { type: Type.STRING },
              blocks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    kicker: { type: Type.STRING },
                    title: { type: Type.STRING },
                    metricOrTag: { type: Type.STRING },
                    body: { type: Type.STRING },
                    group: { type: Type.STRING },
                  },
                  required: ['kicker', 'title', 'metricOrTag', 'body'],
                },
              },
            },
            required: ['title', 'subtitle', 'footerSourceNote', 'blocks'],
          },
        },
      }));
      const data = parseJsonText<Record<string, unknown>>(response.text, 'Error generando infografía.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 5. Presentation Generation
  app.post('/api/ai/generate-presentation', async (req: Request, res: Response) => {
    try {
      const { knowledge, config, projectConfig } = req.body;
      const ai = getAiClient();
      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Crea una presentación educativa de ${config.slideCount || 5} diapositivas en ${projectConfig.outputLanguage} para "${projectConfig.name}".
Conocimiento: ${JSON.stringify(knowledge).slice(0, 13000)}`,
        config: {
          systemInstruction:
            'Incluye layouts ("titulo","dos_columnas","contenido","cita","cierre"), viñetas claras, notas detalladas del presentador y referencias a las fuentes.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              slides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    layout: { type: Type.STRING },
                    title: { type: Type.STRING },
                    subtitle: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    speakerNotes: { type: Type.STRING },
                    citations: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['layout', 'title', 'bullets', 'speakerNotes', 'citations'],
                },
              },
            },
            required: ['title', 'slides'],
          },
        },
      }));
      const data = parseJsonText<Record<string, unknown>>(response.text, 'Error generando presentación.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 6. Script & Storyboard Generation
  app.post('/api/ai/generate-audiovisual', async (req: Request, res: Response) => {
    try {
      const { knowledge, config, projectConfig } = req.body;
      const ai = getAiClient();
      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Crea un guion educativo y storyboard visual con línea estética **Whiteboard Learning** (estilo pizarra blanca didáctica con trazos de rotulador azul marino, verde y naranja, flechas y bloques visuales claros) de ${config.targetDurationMinutes || 2} minutos, tono "${config.tone}", ritmo "${config.pacing}" en ${projectConfig.outputLanguage}.
Proyecto: ${projectConfig.name}
Conocimiento: ${JSON.stringify(knowledge).slice(0, 13000)}`,
        config: {
          systemInstruction:
            'Entrega un gancho memorable, guion completo en Markdown y de 4 a 6 escenas diseñadas para videotutorial Whiteboard Learning. Cada escena debe incluir duración en segundos, objetivo didáctico, texto en pantalla (corto y legible), narración, indicaciones visuales de pizarra blanca, transición, whiteboardLayout (uno de: concept-focus, split-diagram, step-flow, comparison, summary-board), whiteboardElements (2 a 4 bloques o ideas cortas dibujadas en la pizarra) e imagePrompt (prompt descriptivo en inglés para generar la ilustración estilo Whiteboard Learning en Ideogram 4 sobre fondo blanco puro #FFFFFF, trazos de rotulador azul marino #1E3A5F y acentos verde/naranja).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              hook: { type: Type.STRING },
              fullMarkdown: { type: Type.STRING },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    durationSeconds: { type: Type.INTEGER },
                    didacticObjective: { type: Type.STRING },
                    onScreenText: { type: Type.STRING },
                    narration: { type: Type.STRING },
                    visualDirection: { type: Type.STRING },
                    transition: { type: Type.STRING },
                    whiteboardLayout: { type: Type.STRING },
                    whiteboardElements: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    imagePrompt: { type: Type.STRING },
                  },
                  required: [
                    'sceneNumber',
                    'durationSeconds',
                    'didacticObjective',
                    'onScreenText',
                    'narration',
                    'visualDirection',
                    'transition',
                    'whiteboardLayout',
                    'whiteboardElements',
                    'imagePrompt',
                  ],
                },
              },
            },
            required: ['title', 'hook', 'fullMarkdown', 'scenes'],
          },
        },
      }));
      const data = parseJsonText<Record<string, unknown>>(response.text, 'Error generando guion y storyboard.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 6b. Whiteboard visual design for an imported script (narration is kept verbatim on the client)
  app.post('/api/ai/design-whiteboard-scenes', async (req: Request, res: Response) => {
    try {
      const { scenes, outputLanguage = 'Español' } = req.body as {
        scenes?: Array<{ sceneNumber: number; title: string; narration: string; visualDirection: string }>;
        outputLanguage?: string;
      };
      if (!Array.isArray(scenes) || scenes.length === 0) {
        res.status(400).json({ error: 'No hay escenas para diseñar.' });
        return;
      }
      const ai = getAiClient();
      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Diseña la pizarra blanca animada (Whiteboard Learning) de cada escena de este guion en ${outputLanguage}.
Escenas:
${JSON.stringify(scenes).slice(0, 20000)}`,
        config: {
          systemInstruction: `Eres director de arte de videos explicativos de pizarra blanca con marcadores de colores. Para CADA escena recibida (mismo sceneNumber y mismo orden) devuelve:
- onScreenText: título corto escrito a mano en la pizarra (máx. 6 palabras).
- didacticObjective: qué debe entender el espectador (1 frase).
- whiteboardLayout: uno de split-diagram (notas + ilustración), concept-focus (ilustración central + notas debajo), step-flow (pasos con flechas), comparison (A frente a B), summary-board (cuadrícula de ideas).
- whiteboardElements: 2 a 4 recuadros que se dibujan con marcador. Cada uno con formato "Encabezado: detalle" (encabezado de 1-4 palabras, detalle de máx. 9 palabras). Prioriza las cifras clave de la narración (porcentajes, multiplicadores) escritas SIEMPRE con números y símbolos como en una pizarra ("72%", "x7", "3x más rápido", "4.3x"), nunca con palabras, y respeta la indicación visual.
- imagePrompt: descripción en inglés de UNA ilustración sencilla tipo doodle de marcador que represente la escena (personajes, objetos o íconos, sin texto, sin letras, sin números).
Nunca inventes datos que no estén en la narración.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    onScreenText: { type: Type.STRING },
                    didacticObjective: { type: Type.STRING },
                    whiteboardLayout: { type: Type.STRING },
                    whiteboardElements: { type: Type.ARRAY, items: { type: Type.STRING } },
                    imagePrompt: { type: Type.STRING },
                  },
                  required: [
                    'sceneNumber',
                    'onScreenText',
                    'didacticObjective',
                    'whiteboardLayout',
                    'whiteboardElements',
                    'imagePrompt',
                  ],
                },
              },
            },
            required: ['scenes'],
          },
        },
      }));
      const data = parseJsonText<Record<string, unknown>>(response.text, 'Error diseñando las escenas de pizarra.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 7. Study Manual & Assessment (Quiz + Flashcards)
  app.post('/api/ai/generate-study-assessment', async (req: Request, res: Response) => {
    try {
      const { knowledge, config, projectConfig } = req.body;
      const ai = getAiClient();
      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Genera un manual práctico paso a paso y una evaluación (dificultad: ${config.difficulty}, ${config.questionCount} preguntas y ${config.flashcardCount} flashcards) en ${projectConfig.outputLanguage}.
Proyecto: ${projectConfig.name}
Conocimiento: ${JSON.stringify(knowledge).slice(0, 13000)}`,
        config: {
          systemInstruction:
            'Genera manual con objetivos, requisitos, pasos numerados, advertencias/consejos, solución de problemas y glosario; además preguntas de opción múltiple (4 opciones) y abiertas con guía de evaluación y tarjetas de repaso.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              manual: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  overview: { type: Type.STRING },
                  objectives: { type: Type.ARRAY, items: { type: Type.STRING } },
                  prerequisites: { type: Type.ARRAY, items: { type: Type.STRING } },
                  steps: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        stepNumber: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        instructions: { type: Type.STRING },
                        warning: { type: Type.STRING },
                        tip: { type: Type.STRING },
                      },
                      required: ['stepNumber', 'title', 'instructions'],
                    },
                  },
                  troubleshooting: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        problem: { type: Type.STRING },
                        solution: { type: Type.STRING },
                      },
                      required: ['problem', 'solution'],
                    },
                  },
                  glossary: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        term: { type: Type.STRING },
                        definition: { type: Type.STRING },
                      },
                      required: ['term', 'definition'],
                    },
                  },
                },
                required: ['title', 'overview', 'objectives', 'prerequisites', 'steps', 'troubleshooting', 'glossary'],
              },
              assessment: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        type: { type: Type.STRING },
                        difficulty: { type: Type.STRING },
                        prompt: { type: Type.STRING },
                        options: { type: Type.ARRAY, items: { type: Type.STRING } },
                        correctOptionIndex: { type: Type.INTEGER },
                        expectedAnswerGuide: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                        citationRef: { type: Type.STRING },
                      },
                      required: ['type', 'difficulty', 'prompt', 'expectedAnswerGuide', 'explanation'],
                    },
                  },
                  flashcards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        front: { type: Type.STRING },
                        back: { type: Type.STRING },
                        tag: { type: Type.STRING },
                      },
                      required: ['front', 'back', 'tag'],
                    },
                  },
                },
                required: ['title', 'questions', 'flashcards'],
              },
            },
            required: ['manual', 'assessment'],
          },
        },
      }));
      const data = parseJsonText<Record<string, unknown>>(response.text, 'Error generando manual y evaluación.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 8. Partial Regeneration for single item
  app.post('/api/ai/regenerate-partial', async (req: Request, res: Response) => {
    try {
      const { productionType, currentItem, knowledge, instruction, projectConfig } = req.body;
      const ai = getAiClient();

      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Tipo de elemento: ${productionType}
Instrucción del editor: ${instruction || 'Mejora la claridad didáctica y síntesis manteniendo el rigor.'}
Elemento actual: ${JSON.stringify(currentItem)}
Conocimiento de respaldo: ${JSON.stringify(knowledge).slice(0, 8000)}`,
        config: {
          systemInstruction: `Reescribe únicamente este elemento en ${projectConfig.outputLanguage} devolviendo exactamente las mismas claves JSON del elemento actual.`,
          responseMimeType: 'application/json',
        },
      }));

      const data = parseJsonText<Record<string, unknown>>(response.text, 'Error regenerando elemento.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 9. Open Question Evaluation Feedback
  app.post('/api/ai/evaluate-open-answer', async (req: Request, res: Response) => {
    try {
      const { questionPrompt, expectedGuide, userAnswer, knowledge, projectConfig } = req.body;
      const ai = getAiClient();

      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Pregunta: ${questionPrompt}
Guía esperada: ${expectedGuide}
Respuesta del estudiante: ${userAnswer}
Conocimiento del proyecto: ${JSON.stringify(knowledge).slice(0, 6000)}`,
        config: {
          systemInstruction: `Evalúa la respuesta del estudiante con tono formativo y constructivo en ${projectConfig.outputLanguage}, basándote en el conocimiento del proyecto.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scoreLabel: { type: Type.STRING },
              feedback: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['scoreLabel', 'feedback', 'strengths', 'improvements'],
          },
        },
      }));

      const data = parseJsonText<Record<string, unknown>>(response.text, 'Error evaluando respuesta.');
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 10. Critical Analysis, Source Comparison, Action Plan, Checklist, Case Study & One-Pager
  app.post('/api/ai/generate-critical-analysis', async (req: Request, res: Response) => {
    try {
      const { knowledge, sourcesMeta, projectConfig } = req.body;
      const ai = getAiClient();

      const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Proyecto: ${projectConfig.name}
Idioma: ${projectConfig.outputLanguage}
Público objetivo: ${projectConfig.targetAudience}
Fuentes cargadas: ${JSON.stringify(sourcesMeta || []).slice(0, 3000)}
Conocimiento extraído: ${JSON.stringify(knowledge).slice(0, 12000)}`,
        config: {
          systemInstruction: `Actúa como analista editorial y diseñador de aplicación práctica en ${projectConfig.outputLanguage}.
Produce un análisis crítico riguroso basado estrictamente en las fuentes y el conocimiento disponible:
- critique: evalúa claridad de tesis, consistencia lógica, suficiencia de evidencia, supuestos implícitos, perspectivas omitidas, fortalezas y debilidades.
- sourceComparisons: compara las fuentes cargadas (o enfoques contrapuestos dentro del conocimiento) por dimensiones clave, etiquetando evidenceLevel ("en_el_texto" | "interpretacion" | "contexto_externo" | "no_verificable") sin mezclar obras.
- actionPlan: propósito + 4 pasos accionables con expectedOutcome, indicator y origin ("autor_en_texto" cuando proviene de la fuente o "recomendacion_analista" cuando es aplicación sugerida).
- checklist: 4 a 6 criterios verificables para el usuario.
- caseStudy: un caso práctico aplicado (marca isHypothetical=true si es escenario ilustrativo construido a partir de las ideas).
- onePager: hoja resumen de una página (headline, coreThesis, 4 keyTakeaways, 3-4 keyTerms y firstStepToday).`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              critique: {
                type: Type.OBJECT,
                properties: {
                  thesisClarity: { type: Type.STRING },
                  logicalConsistency: { type: Type.STRING },
                  evidenceSufficiency: { type: Type.STRING },
                  implicitAssumptions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  omittedPerspectives: { type: Type.ARRAY, items: { type: Type.STRING } },
                  strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                  weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: [
                  'thesisClarity',
                  'logicalConsistency',
                  'evidenceSufficiency',
                  'implicitAssumptions',
                  'omittedPerspectives',
                  'strengths',
                  'weaknesses',
                ],
              },
              sourceComparisons: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    dimension: { type: Type.STRING },
                    entries: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          sourceTitle: { type: Type.STRING },
                          position: { type: Type.STRING },
                          evidenceLevel: { type: Type.STRING },
                        },
                        required: ['sourceTitle', 'position', 'evidenceLevel'],
                      },
                    },
                    synthesisNote: { type: Type.STRING },
                  },
                  required: ['dimension', 'entries', 'synthesisNote'],
                },
              },
              actionPlan: {
                type: Type.OBJECT,
                properties: {
                  purpose: { type: Type.STRING },
                  steps: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        stepNumber: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        action: { type: Type.STRING },
                        expectedOutcome: { type: Type.STRING },
                        indicator: { type: Type.STRING },
                        origin: { type: Type.STRING },
                      },
                      required: ['stepNumber', 'title', 'action', 'expectedOutcome', 'indicator', 'origin'],
                    },
                  },
                },
                required: ['purpose', 'steps'],
              },
              checklist: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    item: { type: Type.STRING },
                    criterion: { type: Type.STRING },
                  },
                  required: ['item', 'criterion'],
                },
              },
              caseStudy: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  scenario: { type: Type.STRING },
                  isHypothetical: { type: Type.BOOLEAN },
                  appliedPrinciples: { type: Type.ARRAY, items: { type: Type.STRING } },
                  expectedLesson: { type: Type.STRING },
                },
                required: ['title', 'scenario', 'isHypothetical', 'appliedPrinciples', 'expectedLesson'],
              },
              onePager: {
                type: Type.OBJECT,
                properties: {
                  headline: { type: Type.STRING },
                  coreThesis: { type: Type.STRING },
                  keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
                  keyTerms: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        term: { type: Type.STRING },
                        brief: { type: Type.STRING },
                      },
                      required: ['term', 'brief'],
                    },
                  },
                  firstStepToday: { type: Type.STRING },
                },
                required: ['headline', 'coreThesis', 'keyTakeaways', 'keyTerms', 'firstStepToday'],
              },
            },
            required: ['title', 'critique', 'sourceComparisons', 'actionPlan', 'checklist', 'caseStudy', 'onePager'],
          },
        },
      }));

      const data = parseJsonText<Record<string, unknown>>(
        response.text,
        'Error generando análisis crítico y plan de acción.'
      );
      res.json({ data, model: modelUsed });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 11. Hybrid Image Provider Status & Generation (Ideogram OSS -> Gemini Image -> Whiteboard SVG)
  app.get('/api/ai/image-provider-status', async (_req: Request, res: Response) => {
    const endpoint = (process.env.IDEOGRAM_OSS_ENDPOINT || '').trim();
    const model = (process.env.IDEOGRAM_OSS_MODEL || 'ideogram-oss/ideogram4').trim();
    const mode = (process.env.IDEOGRAM_OSS_MODE || 'http').trim();
    const geminiAvailable = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );

    if (!endpoint) {
      res.json({
        configured: false,
        reachable: false,
        provider: 'ideogram-oss',
        model,
        mode,
        geminiAvailable,
        svgAvailable: geminiAvailable,
        message: geminiAvailable
          ? 'Modo híbrido activo sin GPU local: usará Gemini Image / Vector Whiteboard SVG automáticamente.'
          : 'Configura GEMINI_API_KEY o IDEOGRAM_OSS_ENDPOINT en .env.',
      });
      return;
    }

    try {
      const isHuggingFace = endpoint.includes('huggingface.co');
      if (isHuggingFace) {
        res.json({
          configured: true,
          reachable: true,
          provider: 'ideogram-oss',
          model,
          mode: 'huggingface',
          endpoint,
          geminiAvailable,
          svgAvailable: geminiAvailable,
          message: `Endpoint remoto Ideogram OSS configurado (${model}).`,
        });
        return;
      }

      const healthUrl = `${endpoint.replace(/\/+$/, '')}/health`;
      const r = await fetch(healthUrl, { signal: AbortSignal.timeout(2500) });
      res.json({
        configured: true,
        reachable: r.ok,
        provider: 'ideogram-oss',
        model,
        mode,
        endpoint,
        geminiAvailable,
        svgAvailable: geminiAvailable,
        message: r.ok
          ? `Conectado a Ideogram OSS (${model}).`
          : 'Ideogram OSS local no responde; fallback automático a Gemini Image / Whiteboard SVG activo.',
      });
    } catch {
      res.json({
        configured: true,
        reachable: false,
        provider: 'ideogram-oss',
        model,
        mode,
        endpoint,
        geminiAvailable,
        svgAvailable: geminiAvailable,
        message:
          'Ideogram OSS local no está activo (sin GPU requerida): fallback automático a Gemini Image / Whiteboard SVG listo.',
      });
    }
  });

  async function tryIdeogramOss(
    finalPrompt: string,
    width: number,
    height: number
  ): Promise<{ imageUrl: string; model: string }> {
    const endpoint = (process.env.IDEOGRAM_OSS_ENDPOINT || '').trim().replace(/\/+$/, '');
    const model = (process.env.IDEOGRAM_OSS_MODEL || 'ideogram-oss/ideogram4').trim();
    const apiKey = (process.env.IDEOGRAM_OSS_API_KEY || '').trim();

    if (!endpoint) {
      throw new Error('IDEOGRAM_OSS_ENDPOINT no está configurado en .env.');
    }

    const isHf = endpoint.includes('huggingface.co');
    const targetUrl =
      isHf || endpoint.endsWith('/generate') || endpoint.endsWith('/images/generations')
        ? endpoint
        : `${endpoint}/generate`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const bodyPayload = isHf
      ? { inputs: finalPrompt, parameters: { width, height } }
      : {
          prompt: finalPrompt,
          model,
          width,
          height,
          aspect_ratio: '4:3',
          style_type: 'DESIGN',
        };

    const upstream = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(90000),
    });

    if (!upstream.ok) {
      const errBody = await upstream.text().catch(() => '');
      throw new Error(`Ideogram OSS (${upstream.status}): ${errBody || upstream.statusText}`);
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('image/')) {
      const buf = Buffer.from(await upstream.arrayBuffer());
      return {
        imageUrl: `data:${contentType.split(';')[0]};base64,${buf.toString('base64')}`,
        model,
      };
    }

    const payload = (await upstream.json()) as {
      image_base64?: string;
      b64_json?: string;
      url?: string;
      images?: Array<string | { b64_json?: string; url?: string }>;
      data?: Array<{ b64_json?: string; url?: string }>;
      model?: string;
    };

    let dataUrl = '';
    const rawB64 =
      payload.image_base64 ||
      payload.b64_json ||
      (typeof payload.images?.[0] === 'string' ? payload.images[0] : payload.images?.[0]?.b64_json) ||
      payload.data?.[0]?.b64_json;

    if (rawB64) {
      dataUrl = rawB64.startsWith('data:image/') ? rawB64 : `data:image/png;base64,${rawB64}`;
    } else {
      const remoteUrl =
        payload.url ||
        (typeof payload.images?.[0] === 'object' ? payload.images[0]?.url : undefined) ||
        payload.data?.[0]?.url;
      if (remoteUrl) {
        const imgRes = await fetch(remoteUrl);
        const buf = Buffer.from(await imgRes.arrayBuffer());
        const mime = imgRes.headers.get('content-type') || 'image/png';
        dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
      }
    }

    if (!dataUrl) {
      throw new Error('Ideogram OSS no devolvió ninguna imagen válida.');
    }

    return { imageUrl: dataUrl, model: payload.model || model };
  }

  async function tryGeminiImage(
    ai: GoogleGenAI,
    finalPrompt: string,
    options: {
      aspectRatio?: '4:3' | '16:9' | '9:16';
      referenceImage?: { mimeType: string; data: string };
      referenceNote?: string;
    } = {}
  ): Promise<{ imageUrl: string; model: string }> {
    const aspectRatio = options.aspectRatio ?? '4:3';
    const candidateModels = [
      process.env.GEMINI_IMAGE_MODEL,
      'gemini-3.1-flash-image',
      'gemini-2.5-flash-image',
      'gemini-2.0-flash-exp-image-generation',
    ].filter((m): m is string => Boolean(m && m.trim()));

    const contents = options.referenceImage
      ? [
          {
            role: 'user',
            parts: [
              { inlineData: options.referenceImage },
              {
                text: `${options.referenceNote ?? referenceImageNote('pizarra')}\n\n${finalPrompt}`,
              },
            ],
          },
        ]
      : finalPrompt;

    let lastErr: unknown;
    let quotaExhausted = false;
    for (const imgModel of candidateModels) {
      if (quotaExhausted) break;
      try {
        const resp = await ai.models.generateContent({
          model: imgModel,
          contents,
          config: {
            responseModalities: ['IMAGE', 'TEXT'],
            imageConfig: { aspectRatio },
          },
        });
        const parts = resp.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType || 'image/png';
            return {
              imageUrl: `data:${mime};base64,${part.inlineData.data}`,
              model: imgModel,
            };
          }
        }
        console.warn(`[image] ${imgModel}: respuesta sin imagen`);
      } catch (err) {
        console.warn(`[image] ${imgModel} falló:`, err instanceof Error ? err.message.slice(0, 300) : err);
        lastErr = err;
        // Don't hammer sibling image models when the project is out of image quota.
        if (
          extractGeminiErrorInfo(err).status === 429 ||
          /RESOURCE_EXHAUSTED|exceeded your current quota/i.test(
            err instanceof Error ? err.message : String(err)
          )
        ) {
          quotaExhausted = true;
        }
      }
    }

    if (!quotaExhausted) {
      const imagenModels = [process.env.IMAGEN_MODEL, 'imagen-3.0-generate-002'].filter(
        (m): m is string => Boolean(m && m.trim())
      );
      for (const imModel of imagenModels) {
        try {
          const imgResp = await ai.models.generateImages({
            model: imModel,
            prompt: finalPrompt,
            config: {
              numberOfImages: 1,
              aspectRatio,
              outputMimeType: 'image/png',
            },
          });
          const b64 = imgResp.generatedImages?.[0]?.image?.imageBytes;
          if (b64) {
            return {
              imageUrl: `data:image/png;base64,${b64}`,
              model: imModel,
            };
          }
        } catch (err) {
          lastErr = err;
          if (extractGeminiErrorInfo(err).status === 429) break;
        }
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error('No hay modelo de imagen Gemini disponible.');
  }

  async function generateWhiteboardSvg(
    ai: GoogleGenAI,
    rawPrompt: string,
    board: BoardSpec | null = null
  ): Promise<{ imageUrl: string; model: string }> {
    const spec = board ? boardSvgSpec(board) : null;
    const [vw, vh] = spec ? [spec.width, spec.height] : [560, 400];
    const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
      model,
      contents: spec
        ? spec.contents(rawPrompt)
        : `Diseña una ilustración vectorial SVG educativa estilo Whiteboard Learning para representar esta idea:
"${rawPrompt}"`,
      config: {
        systemInstruction: `Devuelve ÚNICAMENTE un código <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}">...</svg> válido, limpio y autocontenido (sin markdown, sin \`\`\`, sin scripts ni enlaces externos).
${
  spec
    ? `Estética obligatoria de la lámina:\n${spec.aesthetic}\n- Etiquetas cortas y muy legibles (máximo 3-4 palabras por etiqueta), iconos simples.`
    : `Estética Whiteboard Learning obligatoria:
- Fondo blanco puro (#FFFFFF).
- Trazos de rotulador azul marino (#1E3A5F), verde (#15803D), naranja (#EA580C) y resaltador amarillo (#FEF08A).
- Combina formas geométricas dibujadas, iconos simples (nodos, engranajes, bombillas, personas esquemáticas, flechas curvas, cajas con bordes redondeados) y etiquetas cortas en español o términos clave muy legibles (máximo 3-4 palabras por etiqueta).
- Composición equilibrada dentro de 560x400 sin textos cortados.`
}`,
      },
    }));

    const text = (response.text || '').trim();
    const svgMatch = text.match(/<svg[\s\S]*<\/svg>/i);
    if (!svgMatch) {
      throw new Error('No se pudo generar un diagrama SVG Whiteboard válido.');
    }
    let svgCode = svgMatch[0];
    if (!svgCode.includes('xmlns=')) {
      svgCode = svgCode.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const b64 = Buffer.from(svgCode, 'utf-8').toString('base64');
    return {
      imageUrl: `data:image/svg+xml;base64,${b64}`,
      model: modelUsed,
    };
  }

  app.post('/api/ai/generate-image', async (req: Request, res: Response) => {
    try {
      const {
        prompt,
        style = 'whiteboard_learning',
        mode = 'auto',
        width = 1024,
        height = 768,
        referenceImageUrl,
        boardStyle,
      } = req.body as {
        prompt?: string;
        style?: string;
        boardStyle?: string;
        mode?: 'auto' | 'ideogram-oss' | 'gemini-image' | 'whiteboard-svg';
        width?: number;
        height?: number;
        referenceImageUrl?: string;
      };

      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: 'Se requiere un prompt para generar la imagen.' });
        return;
      }

      const board: BoardSpec | null =
        style === 'whiteboard_board'
          ? { style: parseBoardStyle(boardStyle), portrait: Number(height) > Number(width) }
          : null;

      // Local AI mode: prefer Ideogram/LOCAL_IMAGE, else SVG from the local text model.
      if (resolveAiMode(req) === 'local' && mode === 'auto') {
        if ((process.env.IDEOGRAM_OSS_ENDPOINT || process.env.LOCAL_IMAGE_URL || '').trim()) {
          try {
            const result = await tryIdeogramOss(prompt.trim(), Number(width) || 1024, Number(height) || 768);
            res.json({
              data: { imageUrl: result.imageUrl, provider: 'ideogram-oss', finalPrompt: prompt.trim() },
              model: result.model,
            });
            return;
          } catch {
            // fall through to local SVG
          }
        }
        const spec = board ? boardSvgSpec(board) : null;
        const [vw, vh] = spec ? [spec.width, spec.height] : [560, 400];
        const { text, model } = await localChatJson({
          system: `Devuelve ÚNICAMENTE un código <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}">...</svg> válido, sin markdown.`,
          user: spec
            ? `${spec.contents(prompt.trim())}\nEstética:\n${spec.aesthetic}`
            : `Ilustración SVG educativa Whiteboard Learning: ${prompt.trim()}`,
        });
        const svgMatch = text.match(/<svg[\s\S]*<\/svg>/i);
        if (!svgMatch) {
          res.status(502).json({
            error:
              'El modelo local no devolvió un SVG válido. Revisa LOCAL_TEXT_MODEL o sube la lámina manualmente.',
            model,
          });
          return;
        }
        let svgCode = svgMatch[0];
        if (!svgCode.includes('xmlns=')) {
          svgCode = svgCode.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
        }
        res.json({
          data: {
            imageUrl: `data:image/svg+xml;base64,${Buffer.from(svgCode, 'utf-8').toString('base64')}`,
            provider: 'whiteboard-svg',
            finalPrompt: prompt.trim(),
          },
          model,
        });
        return;
      }
      const refMatch = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s.exec(referenceImageUrl || '');
      const geminiOptions = {
        aspectRatio: board ? (board.portrait ? ('9:16' as const) : ('16:9' as const)) : ('4:3' as const),
        referenceImage: refMatch ? { mimeType: refMatch[1], data: refMatch[2] } : undefined,
        referenceNote: referenceImageNote(board?.style ?? 'pizarra'),
      };

      const finalPrompt = board
        ? boardImagePrompt(board, prompt.trim())
        : style === 'whiteboard_doodle'
          ? `Single hand-drawn whiteboard marker doodle illustration, isolated and centered on a pure solid white background (#FFFFFF), thick confident marker outlines in navy ink (#1E3A5F) with flat fills and accents in green (#15803D), orange (#EA580C), teal and purple, friendly simple icons and characters like an explainer video, generous white margin, absolutely no text, no letters, no numbers, no words, no labels, no frame, no shadows, no photorealism: ${prompt.trim()}`
          : style === 'whiteboard_learning'
            ? `Clean educational Whiteboard Learning sketch illustration on pure solid white background (#FFFFFF), hand-drawn marker lines in navy ink (#1E3A5F) with subtle green (#15803D) and orange (#EA580C) highlights, clear didactic visual diagram, minimal crisp labels, no dark background, no photorealism: ${prompt.trim()}`
            : prompt.trim();

      if (mode === 'ideogram-oss') {
        const result = await tryIdeogramOss(finalPrompt, Number(width) || 1024, Number(height) || 768);
        res.json({
          data: { imageUrl: result.imageUrl, provider: 'ideogram-oss', finalPrompt },
          model: result.model,
        });
        return;
      }

      const ai = getGeminiClient();

      if (mode === 'gemini-image') {
        const result = await tryGeminiImage(ai, finalPrompt, geminiOptions);
        res.json({
          data: { imageUrl: result.imageUrl, provider: 'gemini-image', finalPrompt },
          model: result.model,
        });
        return;
      }

      if (mode === 'whiteboard-svg') {
        const result = await generateWhiteboardSvg(ai, prompt.trim(), board);
        res.json({
          data: { imageUrl: result.imageUrl, provider: 'whiteboard-svg', finalPrompt: prompt.trim() },
          model: result.model,
        });
        return;
      }

      // Auto hybrid chain: Ideogram OSS (if configured & reachable) -> Gemini Image -> Whiteboard SVG
      if ((process.env.IDEOGRAM_OSS_ENDPOINT || '').trim()) {
        try {
          const result = await tryIdeogramOss(finalPrompt, Number(width) || 1024, Number(height) || 768);
          res.json({
            data: { imageUrl: result.imageUrl, provider: 'ideogram-oss', finalPrompt },
            model: result.model,
          });
          return;
        } catch {
          // Fallback to Gemini Image / Whiteboard SVG when local Ideogram OSS is not running
        }
      }

      try {
        const result = await tryGeminiImage(ai, finalPrompt, geminiOptions);
        res.json({
          data: { imageUrl: result.imageUrl, provider: 'gemini-image', finalPrompt },
          model: result.model,
        });
        return;
      } catch (imageErr) {
        try {
          const svgResult = await generateWhiteboardSvg(ai, prompt.trim(), board);
          res.json({
            data: {
              imageUrl: svgResult.imageUrl,
              provider: 'whiteboard-svg',
              finalPrompt: prompt.trim(),
            },
            model: svgResult.model,
          });
          return;
        } catch (svgErr) {
          // Prefer the image-quota error when both fail: it is actionable for the user.
          handleApiError(res, imageErr ?? svgErr);
          return;
        }
      }
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Ruta de API no encontrada.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const status = typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
      const message =
        status === 413
          ? 'El contenido enviado excede el tamaño máximo permitido (50 MB).'
          : err instanceof Error
          ? err.message
          : 'Error interno en la API del servidor.';
      res.status(status).json({ error: message });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Visual Learning Studio server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
