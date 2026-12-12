import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, Response, NextFunction } from 'express';
import type { GenerateContentParameters } from '@google/genai';

export type AiProviderMode = 'cloud' | 'local';

export interface AiModeStatus {
  mode: AiProviderMode;
  defaultMode: AiProviderMode;
  cloud: {
    configured: boolean;
    label: string;
  };
  local: {
    configured: boolean;
    textReady: boolean;
    ttsReady: boolean;
    imageReady: boolean;
    visionModel: string;
    textUrl: string;
    textModel: string;
    ttsUrl: string;
    imageUrl: string;
    label: string;
  };
  message: string;
}

const HEADER = 'x-vls-ai-mode';
const aiModeStore = new AsyncLocalStorage<AiProviderMode>();

export function defaultAiMode(): AiProviderMode {
  const raw = (process.env.AI_PROVIDER || 'cloud').trim().toLowerCase();
  return raw === 'local' ? 'local' : 'cloud';
}

export function resolveAiMode(req?: Request): AiProviderMode {
  const header = String(req?.headers[HEADER] || '')
    .trim()
    .toLowerCase();
  if (header === 'local' || header === 'cloud') return header;
  return defaultAiMode();
}

export function getRequestAiMode(): AiProviderMode {
  return aiModeStore.getStore() ?? defaultAiMode();
}

/** Express middleware: binds the AI mode for the whole request (including nested awaits). */
export function aiModeMiddleware(req: Request, _res: Response, next: NextFunction): void {
  aiModeStore.run(resolveAiMode(req), next);
}

export function isCloudConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function localTextConfig() {
  return {
    url: (process.env.LOCAL_TEXT_URL || 'http://127.0.0.1:11434').replace(/\/+$/, ''),
    model: (process.env.LOCAL_TEXT_MODEL || 'llama3.2').trim(),
  };
}

/** Vision model for local multimodal (defaults to LOCAL_TEXT_MODEL — use llava / moondream / llama3.2-vision). */
export function localVisionConfig() {
  const text = localTextConfig();
  return {
    url: text.url,
    model: (process.env.LOCAL_VISION_MODEL || text.model).trim(),
  };
}

export function localTtsConfig() {
  return {
    url: (process.env.LOCAL_TTS_URL || '').replace(/\/+$/, ''),
    model: (process.env.LOCAL_TTS_MODEL || '').trim(),
    voice: (process.env.LOCAL_TTS_VOICE || '').trim(),
  };
}

export function localImageConfig() {
  return {
    url: (process.env.LOCAL_IMAGE_URL || process.env.IDEOGRAM_OSS_ENDPOINT || '').replace(/\/+$/, ''),
  };
}

export function buildAiModeStatus(req?: Request): AiModeStatus {
  const mode = resolveAiMode(req);
  const text = localTextConfig();
  const vision = localVisionConfig();
  const tts = localTtsConfig();
  const image = localImageConfig();
  const cloudOk = isCloudConfigured();
  const textReady = Boolean(text.url && text.model);
  const ttsReady = Boolean(tts.url);
  const imageReady = Boolean(image.url);

  let message = '';
  if (mode === 'cloud' && !cloudOk) {
    message = 'Modo nube activo, pero falta GEMINI_API_KEY en .env.';
  } else if (mode === 'local' && !textReady) {
    message = 'Modo local activo, pero falta LOCAL_TEXT_URL / LOCAL_TEXT_MODEL.';
  } else if (mode === 'cloud') {
    message = 'Usando Gemini en la nube.';
  } else {
    const extras = [
      `visión: ${vision.model}`,
      ttsReady ? 'TTS listo' : 'TTS no configurado',
      imageReady ? 'imagen lista' : 'imagen→SVG local',
    ].join(', ');
    message = `Usando IA local (${text.model} · ${extras}).`;
  }

  return {
    mode,
    defaultMode: defaultAiMode(),
    cloud: {
      configured: cloudOk,
      label: 'Nube (Gemini)',
    },
    local: {
      configured: textReady,
      textReady,
      ttsReady,
      imageReady,
      visionModel: vision.model,
      textUrl: text.url,
      textModel: text.model,
      ttsUrl: tts.url,
      imageUrl: image.url,
      label: 'Local (Ollama / modelos propios)',
    },
    message,
  };
}

type ExtractedInline = { mimeType: string; data: string };

function walkContentParts(
  contents: GenerateContentParameters['contents'],
  onPart: (part: {
    text?: string;
    inlineData?: { mimeType?: string; data?: string };
    fileData?: { fileUri?: string };
  }) => void
): void {
  if (!contents || typeof contents === 'string') return;
  const handle = (part: unknown) => {
    if (!part || typeof part !== 'object') return;
    onPart(part as { text?: string; inlineData?: { mimeType?: string; data?: string }; fileData?: { fileUri?: string } });
  };
  if (Array.isArray(contents)) {
    for (const item of contents) {
      if (typeof item === 'string') continue;
      if (item && typeof item === 'object') {
        const msg = item as { parts?: unknown[]; text?: string };
        if (Array.isArray(msg.parts)) msg.parts.forEach(handle);
        else handle(item);
      }
    }
  } else if (typeof contents === 'object') {
    const msg = contents as { parts?: unknown[]; text?: string };
    if (Array.isArray(msg.parts)) msg.parts.forEach(handle);
  }
}

function partsToText(contents: GenerateContentParameters['contents']): string {
  if (typeof contents === 'string') return contents;
  if (!contents) return '';

  const chunks: string[] = [];
  walkContentParts(contents, (p) => {
    if (p.text) chunks.push(p.text);
    if (p.inlineData?.data) {
      const mime = p.inlineData.mimeType || 'binario';
      if (mime.startsWith('image/')) {
        chunks.push(`[Imagen adjunta ${mime}]`);
      } else {
        chunks.push(
          `[Adjunto ${mime}: en modo local los PDF se procesan aparte; si falla, pega el texto.]`
        );
      }
    }
    if (p.fileData?.fileUri) {
      chunks.push(`[Recurso remoto ${p.fileData.fileUri}]`);
    }
  });
  return chunks.join('\n').trim();
}

function extractInlineImages(contents: GenerateContentParameters['contents']): ExtractedInline[] {
  const images: ExtractedInline[] = [];
  walkContentParts(contents, (p) => {
    if (!p.inlineData?.data) return;
    const mime = p.inlineData.mimeType || 'image/png';
    if (!mime.startsWith('image/')) return;
    const data = p.inlineData.data.includes(',')
      ? p.inlineData.data.split(',')[1]
      : p.inlineData.data;
    images.push({ mimeType: mime, data });
  });
  return images;
}

function schemaHintFromParams(params: GenerateContentParameters): string | undefined {
  const schema = (params.config as { responseSchema?: unknown } | undefined)?.responseSchema;
  if (!schema) return undefined;
  try {
    return JSON.stringify(schema).slice(0, 4000);
  } catch {
    return undefined;
  }
}

/** OpenAI-compatible chat completions against Ollama / LM Studio / vLLM. */
export async function localChatJson(params: {
  system: string;
  user: string;
  schemaHint?: string;
}): Promise<{ text: string; model: string }> {
  const { url, model } = localTextConfig();
  if (!url || !model) {
    throw new Error('LOCAL_TEXT_URL / LOCAL_TEXT_MODEL no están configurados.');
  }

  const system = [
    params.system,
    'Responde ÚNICAMENTE con JSON válido, sin markdown ni explicaciones.',
    params.schemaHint ? `El JSON debe seguir esta forma: ${params.schemaHint}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const endpoint = `${url}/v1/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: params.user },
      ],
      format: 'json',
    }),
  });

  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`El servidor local de texto respondió ${res.status}: ${raw.slice(0, 280)}`);
  }

  let payload: { choices?: Array<{ message?: { content?: string } }>; model?: string };
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error('El servidor local no devolvió JSON de chat válido.');
  }

  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('El modelo local no devolvió contenido.');
  return { text, model: payload.model || model };
}

export async function localChatText(params: {
  system: string;
  user: string;
}): Promise<{ text: string; model: string }> {
  const { url, model } = localTextConfig();
  if (!url || !model) {
    throw new Error('LOCAL_TEXT_URL / LOCAL_TEXT_MODEL no están configurados.');
  }

  const res = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      messages: [
        { role: 'system', content: params.system },
        { role: 'user', content: params.user },
      ],
    }),
  });
  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`El servidor local de texto respondió ${res.status}: ${raw.slice(0, 280)}`);
  }
  const payload = JSON.parse(raw) as {
    choices?: Array<{ message?: { content?: string } }>;
    model?: string;
  };
  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('El modelo local no devolvió contenido.');
  return { text, model: payload.model || model };
}

type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

async function localChatRaw(params: {
  system: string;
  user: string;
  images?: ExtractedInline[];
  json?: boolean;
  schemaHint?: string;
  useVisionModel?: boolean;
}): Promise<{ text: string; model: string }> {
  const textCfg = localTextConfig();
  const visionCfg = localVisionConfig();
  const url = textCfg.url;
  const model = params.useVisionModel || (params.images && params.images.length)
    ? visionCfg.model
    : textCfg.model;
  if (!url || !model) {
    throw new Error('LOCAL_TEXT_URL / LOCAL_TEXT_MODEL no están configurados.');
  }

  const system = params.json
    ? [
        params.system,
        'Responde ÚNICAMENTE con JSON válido, sin markdown ni explicaciones.',
        params.schemaHint ? `El JSON debe seguir esta forma: ${params.schemaHint}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : params.system;

  const images = params.images || [];
  let userContent: string | ChatContentPart[] = params.user;
  if (images.length > 0) {
    userContent = [
      { type: 'text', text: params.user },
      ...images.map(
        (img): ChatContentPart => ({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.data}` },
        })
      ),
    ];
  }

  const body: Record<string, unknown> = {
    model,
    temperature: params.json ? 0.2 : 0.3,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userContent },
    ],
  };
  if (params.json) body.format = 'json';

  const res = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`El servidor local de texto respondió ${res.status}: ${raw.slice(0, 280)}`);
  }
  let payload: { choices?: Array<{ message?: { content?: string } }>; model?: string };
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error('El servidor local no devolvió JSON de chat válido.');
  }
  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('El modelo local no devolvió contenido.');
  return { text, model: payload.model || model };
}

/** Analyze image/PDF bytes with a local vision-capable model (Ollama OpenAI-compatible). */
export async function localAnalyzeMedia(params: {
  mimeType: string;
  base64Data: string;
  fileName: string;
  prompt?: string;
}): Promise<{ text: string; modelUsed: string }> {
  const pure = params.base64Data.includes(',')
    ? params.base64Data.split(',')[1]
    : params.base64Data;
  const mime = params.mimeType || 'application/octet-stream';

  const defaultPrompt =
    params.prompt ||
    `Analiza el archivo "${params.fileName}". Extrae todo el texto legible, describe diagramas o esquemas si los hay y enumera conceptos clave en español. Si hay secciones o páginas, márcalas con encabezados Markdown.
Regla editorial: Si la imagen es solo portada/cubierta sin cuerpo, marca isBookCover=true, rellena detectedTitle/detectedAuthor/detectedEdition si son legibles, y escribe contentAccessWarning.`;

  const schemaHint = JSON.stringify({
    extractedText: 'string',
    summary: 'string',
    detectedConcepts: ['string'],
    isBookCover: false,
    detectedTitle: 'string',
    detectedAuthor: 'string',
    detectedEdition: 'string',
    contentAccessWarning: 'string',
  });

  if (mime.startsWith('image/')) {
    const { text, model } = await localChatRaw({
      system: 'Eres un analista educativo multimodal preciso.',
      user: defaultPrompt,
      images: [{ mimeType: mime, data: pure }],
      json: true,
      schemaHint,
      useVisionModel: true,
    });
    return { text, modelUsed: model };
  }

  if (mime === 'application/pdf' || params.fileName.toLowerCase().endsWith('.pdf')) {
    throw new Error(
      'Modo local: este PDF no tiene texto extraíble (¿escaneado?). Convierte páginas a PNG/JPG, usa Nube (Gemini), o pega el texto en Fuentes.'
    );
  }

  throw new Error(`Modo local: tipo MIME no soportado para visión (${mime}).`);
}

/** Maps a Gemini-style generateContent call onto the local text server. */
export async function localGenerateFromParams(
  buildParams: (model: string) => GenerateContentParameters
): Promise<{ text: string; modelUsed: string }> {
  const params = buildParams('local');
  const system =
    typeof params.config?.systemInstruction === 'string'
      ? params.config.systemInstruction
      : Array.isArray(params.config?.systemInstruction)
        ? params.config.systemInstruction.map((p) => (typeof p === 'string' ? p : '')).join('\n')
        : 'Eres un asistente educativo preciso.';
  const images = extractInlineImages(params.contents);
  const user = partsToText(params.contents);
  if (!user.trim() && images.length === 0) {
    throw new Error('No hay texto suficiente para el modelo local (¿contenido multimodal sin transcripción?).');
  }

  const wantsJson = params.config?.responseMimeType === 'application/json' || Boolean(params.config?.responseSchema);
  const { text, model } = await localChatRaw({
    system,
    user: user || 'Analiza la imagen adjunta.',
    images,
    json: wantsJson,
    schemaHint: wantsJson ? schemaHintFromParams(params) : undefined,
    useVisionModel: images.length > 0,
  });
  return { text, modelUsed: model };
}

/**
 * OpenAI-compatible speech endpoint (Kokoro, Speaches, Piper-proxy, etc.).
 * POST {input, model?, voice?} → audio/wav|mpeg body.
 */
export async function localSynthesizeSpeech(
  text: string,
  options?: { voiceName?: string }
): Promise<{ audio: Buffer; mime: string; model: string }> {
  const { url, model, voice } = localTtsConfig();
  if (!url) {
    throw new Error(
      'Modo local: configura LOCAL_TTS_URL (servidor OpenAI-compatible de voz, p. ej. Kokoro en :8880) o cambia a Nube para Gemini TTS.'
    );
  }

  const res = await fetch(`${url}/v1/audio/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: model || 'tts-1',
      input: text,
      voice: options?.voiceName || voice || 'af_heart',
      response_format: 'wav',
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`TTS local respondió ${res.status}: ${errText.slice(0, 280)}`);
  }

  const mime = res.headers.get('content-type') || 'audio/wav';
  const audio = Buffer.from(await res.arrayBuffer());
  if (!audio.length) throw new Error('TTS local devolvió audio vacío.');
  return { audio, mime, model: model || 'local-tts' };
}
