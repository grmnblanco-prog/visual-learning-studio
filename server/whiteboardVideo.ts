import express, { Express, Request, Response } from 'express';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { GoogleGenAI } from '@google/genai';
import {
  encodeWav,
  pcm16ToWav,
  synthesizeMusicLoop,
  synthesizeSfxTrack,
  trimPcm16Silence,
} from './audioSynth.ts';

interface WhiteboardVideoDeps {
  getGeminiClient: (apiVersion?: string) => GoogleGenAI;
  withRetry: <T>(fn: () => Promise<T>, maxRetries?: number) => Promise<T>;
  handleApiError: (res: Response, err: unknown) => void;
  resolveAiMode?: (req: Request) => 'cloud' | 'local';
  localSynthesizeSpeech?: (
    text: string,
    options?: { voiceName?: string }
  ) => Promise<{ audio: Buffer; mime: string; model: string }>;
}

type JobStatus = 'receiving' | 'rendering' | 'done' | 'error';

interface VideoJob {
  id: string;
  dir: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  received: Set<number>;
  status: JobStatus;
  stage: string;
  progress: number;
  error?: string;
  outputPath?: string;
  fileName: string;
  createdAt: number;
}

interface RenderBody {
  voiceClips?: Array<{ startSec: number; audioDataUrl: string }>;
  /** Pen-tip speed per frame (0..1) while the marker is actually drawing. */
  penEnvelope?: number[];
  envelopeFps?: number;
  whooshTimes?: number[];
  markerSfx?: boolean;
  transitionSfx?: boolean;
  music?: { mode?: 'generated' | 'custom' | 'none'; dataUrl?: string; volume?: number };
}

// Style goes in a "director's notes" block separate from the transcript; a plain "Narra…: texto"
// prefix made the TTS model read the instruction aloud.
const VOICE_STYLES: Record<string, { notes: string; wordsPerSec: number }> = {
  profesional: {
    notes: 'Professional explainer-video narrator. Warm, confident voice. Agile, clear pacing.',
    wordsPerSec: 2.6,
  },
  cercano: { notes: 'Friendly, approachable teacher. Conversational pacing.', wordsPerSec: 2.4 },
  energico: { notes: 'Energetic and enthusiastic. Fast, upbeat pacing.', wordsPerSec: 2.9 },
  pausado: { notes: 'Calm, serene narrator. Slow, relaxed pacing.', wordsPerSec: 2.0 },
  natural: { notes: '', wordsPerSec: 2.5 },
};

function buildTtsPrompt(text: string, notes: string): string {
  if (!notes) return text;
  return [
    '### DIRECTOR\'S NOTES (do not read aloud)',
    `Style: ${notes}`,
    'Accent: Latin American Spanish.',
    '### TRANSCRIPT (read only this, word for word)',
    text,
  ].join('\n');
}

const ALLOWED_VOICES = new Set([
  'Charon', 'Kore', 'Orus', 'Aoede', 'Puck', 'Zephyr', 'Fenrir', 'Leda', 'Iapetus', 'Erinome',
  'Algieba', 'Despina', 'Sadaltager', 'Sulafat', 'Achird', 'Gacrux', 'Schedar', 'Rasalgethi',
  'Vindemiatrix', 'Alnilam', 'Achernar', 'Umbriel', 'Callirrhoe', 'Autonoe', 'Enceladus',
  'Algenib', 'Laomedeia', 'Pulcherrima', 'Zubenelgenubi', 'Sadachbia',
]);

const JOB_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_FRAMES = 30 * 60 * 15;

function resolveFfmpegPath(): string {
  const fromEnv = (process.env.FFMPEG_PATH || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const require = createRequire(import.meta.url);
    const bundled = require('ffmpeg-static') as string | null;
    if (bundled && fs.existsSync(bundled)) return bundled;
  } catch {
    // fall back to ffmpeg on PATH
  }
  return 'ffmpeg';
}

function decodeDataUrl(dataUrl: string): { mime: string; bytes: Buffer } {
  const match = /^data:([^;,]+)?(?:;[^,]*)?;base64,(.*)$/s.exec(dataUrl || '');
  if (!match) throw new Error('Formato de audio inválido (se esperaba data URL base64).');
  return { mime: (match[1] || 'application/octet-stream').toLowerCase(), bytes: Buffer.from(match[2], 'base64') };
}

function extensionForAudioMime(mime: string): string {
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('aac') || mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('flac')) return 'flac';
  if (mime.includes('webm')) return 'webm';
  return 'bin';
}

function safeFileName(raw: string): string {
  const base = (raw || 'video-whiteboard')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_ ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, 80);
  return `${base || 'video-whiteboard'}.mp4`;
}

export function registerWhiteboardVideoRoutes(app: Express, deps: WhiteboardVideoDeps): void {
  const jobs = new Map<string, VideoJob>();
  const rootDir = path.join(os.tmpdir(), 'vls-whiteboard-video');
  fs.mkdirSync(rootDir, { recursive: true });
  const yieldToEventLoop = () => new Promise<void>((r) => setImmediate(r));

  let musicLoopFile: Promise<string> | null = null;
  const getMusicLoopFile = () => {
    musicLoopFile ??= (async () => {
      const file = path.join(rootDir, 'music_loop_v1.wav');
      if (!fs.existsSync(file)) {
        const loop = synthesizeMusicLoop(44100);
        await fsp.writeFile(file, encodeWav(loop.channels, 44100));
      }
      return file;
    })().catch((err) => {
      musicLoopFile = null;
      throw err;
    });
    return musicLoopFile;
  };

  const removeJob = async (job: VideoJob) => {
    jobs.delete(job.id);
    await fsp.rm(job.dir, { recursive: true, force: true }).catch(() => undefined);
  };

  setInterval(() => {
    const now = Date.now();
    for (const job of jobs.values()) {
      if (now - job.createdAt > JOB_TTL_MS && job.status !== 'rendering') void removeJob(job);
    }
  }, 10 * 60 * 1000).unref();

  const jsonLarge = express.json({ limit: '150mb' });

  // --- Narration (Gemini TTS) ---
  app.post('/api/ai/tts', jsonLarge, async (req: Request, res: Response) => {
    try {
      const { text, voiceName = 'Charon', style = 'profesional' } = req.body as {
        text?: string;
        voiceName?: string;
        style?: string;
      };
      const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
      if (!cleanText) {
        res.status(400).json({ error: 'La escena no tiene narración para convertir en voz.' });
        return;
      }
      if (cleanText.length > 4500) {
        res.status(400).json({ error: 'La narración de la escena es demasiado larga (máx. 4500 caracteres).' });
        return;
      }
      const voice = ALLOWED_VOICES.has(voiceName) ? voiceName : 'Charon';
      const voiceStyle = VOICE_STYLES[style] || VOICE_STYLES.profesional;
      const words = cleanText.split(' ').length;
      // Audio much longer than the transcript can take means the model also spoke the notes.
      const maxPlausibleSec = (words / voiceStyle.wordsPerSec) * 1.4 + 1.5;

      if (deps.resolveAiMode?.(req) === 'local') {
        if (!deps.localSynthesizeSpeech) {
          throw new Error('TTS local no está disponible en este servidor.');
        }
        // Local engines read only the transcript; style notes would be spoken aloud.
        const { audio, mime, model } = await deps.localSynthesizeSpeech(cleanText, { voiceName: voice });
        let durationSec = Math.max(1, words / voiceStyle.wordsPerSec);
        if (mime.includes('wav') && audio.length > 44) {
          const rate = audio.readUInt32LE(24) || 24000;
          const channels = Math.max(1, audio.readUInt16LE(22) || 1);
          durationSec = (audio.length - 44) / (rate * channels * 2);
        }
        const safeMime = mime.includes('mpeg') || mime.includes('mp3')
          ? 'audio/mpeg'
          : mime.includes('wav')
            ? 'audio/wav'
            : mime.split(';')[0] || 'audio/wav';
        res.json({
          data: {
            audioDataUrl: `data:${safeMime};base64,${audio.toString('base64')}`,
            durationSec: Math.round(durationSec * 1000) / 1000,
            voiceName: voice,
          },
          model,
        });
        return;
      }

      const ai = deps.getGeminiClient('v1beta');
      const models = [
        process.env.GEMINI_TTS_MODEL,
        'gemini-3.8-flash-tts',
        'gemini-2.5-flash-preview-tts',
      ].filter((m, i, arr): m is string => Boolean(m && m.trim()) && arr.indexOf(m) === i);

      const synthesize = async (model: string, prompt: string): Promise<{ wav: Buffer; durationSec: number }> => {
        const response = await deps.withRetry(
          () =>
            ai.models.generateContent({
              model,
              contents: [{ parts: [{ text: prompt }] }],
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
              },
            }),
          2
        );
        const parts = response.candidates?.[0]?.content?.parts ?? [];
        const audioPart = parts.find((p) => p.inlineData?.data)?.inlineData;
        if (!audioPart?.data) throw new Error(`El modelo ${model} no devolvió audio.`);

        const mime = (audioPart.mimeType || '').toLowerCase();
        const raw = Buffer.from(audioPart.data, 'base64');
        if (mime.includes('wav')) {
          const rate = raw.readUInt32LE(24);
          const channels = raw.readUInt16LE(22);
          return { wav: raw, durationSec: (raw.length - 44) / (rate * channels * 2) };
        }
        const rateMatch = /rate=(\d+)/.exec(mime);
        const rate = rateMatch ? Number(rateMatch[1]) : 24000;
        const trimmed = trimPcm16Silence(raw, rate);
        return { wav: pcm16ToWav(trimmed, rate, 1), durationSec: trimmed.length / 2 / rate };
      };

      let lastErr: unknown;
      for (const model of models) {
        try {
          let { wav, durationSec } = await synthesize(model, buildTtsPrompt(cleanText, voiceStyle.notes));
          if (voiceStyle.notes && durationSec > maxPlausibleSec) {
            console.warn(`[tts] ${model}: ${durationSec.toFixed(1)}s para ${words} palabras; reintento sin notas de estilo`);
            ({ wav, durationSec } = await synthesize(model, cleanText));
          }

          res.json({
            data: {
              audioDataUrl: `data:audio/wav;base64,${wav.toString('base64')}`,
              durationSec: Math.round(durationSec * 1000) / 1000,
              voiceName: voice,
            },
            model,
          });
          return;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr ?? new Error('No hay modelo de voz Gemini disponible.');
    } catch (err) {
      deps.handleApiError(res, err);
    }
  });

  // --- Video render jobs (frames from the browser, audio mix + H.264 encode with FFmpeg) ---
  app.post('/api/video/jobs', jsonLarge, async (req: Request, res: Response) => {
    const { width, height, fps, totalFrames, title } = req.body as {
      width?: number;
      height?: number;
      fps?: number;
      totalFrames?: number;
      title?: string;
    };
    const w = Number(width);
    const h = Number(height);
    const f = Number(fps);
    const n = Number(totalFrames);
    if (![w, h, f, n].every((v) => Number.isFinite(v) && v > 0) || w > 3840 || h > 2160 || f > 60 || n > MAX_FRAMES) {
      res.status(400).json({ error: 'Parámetros de video inválidos.' });
      return;
    }
    const id = crypto.randomUUID();
    const dir = path.join(rootDir, id);
    await fsp.mkdir(dir, { recursive: true });
    const job: VideoJob = {
      id,
      dir,
      width: Math.round(w),
      height: Math.round(h),
      fps: Math.round(f),
      totalFrames: Math.round(n),
      received: new Set(),
      status: 'receiving',
      stage: 'Recibiendo fotogramas',
      progress: 0,
      fileName: safeFileName(String(title || '')),
      createdAt: Date.now(),
    };
    jobs.set(id, job);
    res.json({ data: { jobId: id } });
  });

  app.post(
    '/api/video/jobs/:id/frames',
    express.raw({ type: 'application/octet-stream', limit: '200mb' }),
    async (req: Request, res: Response) => {
      const job = jobs.get(req.params.id);
      if (!job || job.status !== 'receiving') {
        res.status(404).json({ error: 'Trabajo de video no encontrado o ya cerrado.' });
        return;
      }
      const start = Number(req.query.start);
      const body = req.body as Buffer;
      if (!Number.isInteger(start) || start < 0 || !Buffer.isBuffer(body)) {
        res.status(400).json({ error: 'Lote de fotogramas inválido.' });
        return;
      }
      try {
        let offset = 0;
        let index = start;
        const writes: Promise<void>[] = [];
        while (offset + 4 <= body.length) {
          const len = body.readUInt32BE(offset);
          offset += 4;
          if (len <= 0 || offset + len > body.length || index >= job.totalFrames) {
            throw new Error('Lote de fotogramas corrupto.');
          }
          const frame = body.subarray(offset, offset + len);
          offset += len;
          const file = path.join(job.dir, `f_${String(index).padStart(6, '0')}.jpg`);
          writes.push(fsp.writeFile(file, frame));
          job.received.add(index);
          index++;
        }
        await Promise.all(writes);
        job.progress = job.received.size / job.totalFrames;
        res.json({ data: { received: job.received.size, totalFrames: job.totalFrames } });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Error guardando fotogramas.' });
      }
    }
  );

  app.post('/api/video/jobs/:id/render', jsonLarge, async (req: Request, res: Response) => {
    const job = jobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Trabajo de video no encontrado.' });
      return;
    }
    if (job.status !== 'receiving') {
      res.status(409).json({ error: 'Este trabajo ya se está renderizando o terminó.' });
      return;
    }
    if (job.received.size !== job.totalFrames) {
      res.status(400).json({
        error: `Faltan fotogramas (${job.received.size}/${job.totalFrames}). Vuelve a generar el video.`,
      });
      return;
    }

    const body = req.body as RenderBody;

    job.status = 'rendering';
    job.stage = 'Preparando audio';
    job.progress = 0;
    res.status(202).json({ data: { status: job.status } });

    try {
      await renderJob(job, body);
    } catch (err) {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : String(err);
      job.stage = 'Error';
      console.error('[whiteboard-video] render failed:', job.error);
    }
  });

  app.get('/api/video/jobs/:id', (req: Request, res: Response) => {
    const job = jobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Trabajo de video no encontrado (puede haber expirado).' });
      return;
    }
    res.json({
      data: {
        status: job.status,
        stage: job.stage,
        progress: Math.round(job.progress * 1000) / 1000,
        error: job.error,
        received: job.received.size,
        totalFrames: job.totalFrames,
      },
    });
  });

  app.get('/api/video/jobs/:id/file', (req: Request, res: Response) => {
    const job = jobs.get(req.params.id);
    if (!job || job.status !== 'done' || !job.outputPath) {
      res.status(404).json({ error: 'El video no está disponible.' });
      return;
    }
    if (req.query.download) {
      res.setHeader('Content-Disposition', `attachment; filename="${job.fileName}"`);
    }
    res.sendFile(job.outputPath, { headers: { 'Content-Type': 'video/mp4' } });
  });

  app.delete('/api/video/jobs/:id', async (req: Request, res: Response) => {
    const job = jobs.get(req.params.id);
    if (job && job.status !== 'rendering') await removeJob(job);
    res.json({ data: { ok: true } });
  });

  async function renderJob(job: VideoJob, body: RenderBody): Promise<void> {
    const durationSec = job.totalFrames / job.fps;
    const inputs: string[] = [];
    const filters: string[] = [];
    let inputIndex = 1;
    const toStereo = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';

    inputs.push('-f', 'lavfi', '-t', durationSec.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
    const bedIndex = inputIndex++;
    filters.push(`[${bedIndex}:a]${toStereo}[bed]`);
    const mixLabels = ['[bed]'];

    const voiceClips = (body.voiceClips || []).filter(
      (c) => c && typeof c.audioDataUrl === 'string' && Number.isFinite(c.startSec)
    );
    const voiceLabels: string[] = [];
    for (let i = 0; i < voiceClips.length; i++) {
      const { bytes, mime } = decodeDataUrl(voiceClips[i].audioDataUrl);
      const file = path.join(job.dir, `voice_${i}.${extensionForAudioMime(mime)}`);
      await fsp.writeFile(file, bytes);
      inputs.push('-i', file);
      const ms = Math.max(0, Math.round(voiceClips[i].startSec * 1000));
      filters.push(`[${inputIndex}:a]${toStereo},adelay=${ms}|${ms}[v${i}]`);
      voiceLabels.push(`[v${i}]`);
      inputIndex++;
    }
    const hasVoice = voiceLabels.length > 0;
    if (hasVoice) {
      const voiceChain =
        'highpass=f=75,equalizer=f=3200:t=q:w=1.4:g=2,' +
        'acompressor=threshold=0.089:ratio=3:attack=8:release=180:makeup=1.6,asplit=2[voice][vkey]';
      filters.push(
        voiceLabels.length === 1
          ? `${voiceLabels[0]}${voiceChain}`
          : `${voiceLabels.join('')}amix=inputs=${voiceLabels.length}:normalize=0:dropout_transition=0,${voiceChain}`
      );
      mixLabels.push('[voice]');
    }

    const musicMode = body.music?.mode ?? 'generated';
    const musicGain = Math.max(0, Math.min(1, Number(body.music?.volume ?? 0.35))) * 0.55;
    let musicFile: string | null = null;
    if (musicMode === 'generated') {
      job.stage = 'Componiendo música de fondo';
      await yieldToEventLoop();
      musicFile = await getMusicLoopFile();
    } else if (musicMode === 'custom' && body.music?.dataUrl) {
      const { bytes, mime } = decodeDataUrl(body.music.dataUrl);
      musicFile = path.join(job.dir, `music_custom.${extensionForAudioMime(mime)}`);
      await fsp.writeFile(musicFile, bytes);
    }
    if (musicFile && musicGain > 0) {
      inputs.push('-stream_loop', '-1', '-i', musicFile);
      const fadeOutStart = Math.max(0, durationSec - 3).toFixed(3);
      const reverb = musicMode === 'generated' ? 'aecho=0.8:0.6:70|140:0.22|0.12,' : '';
      filters.push(
        `[${inputIndex}:a]${toStereo},atrim=0:${durationSec.toFixed(3)},asetpts=N/SR/TB,${reverb}` +
          `afade=t=in:st=0:d=1.5,afade=t=out:st=${fadeOutStart}:d=3,volume=${musicGain.toFixed(3)}[mraw]`
      );
      if (hasVoice) {
        filters.push('[mraw][vkey]sidechaincompress=threshold=0.02:ratio=9:attack=40:release=650:makeup=1[music]');
      } else {
        filters.push('[mraw]anull[music]');
      }
      mixLabels.push('[music]');
      inputIndex++;
    } else if (hasVoice) {
      filters.push('[vkey]anullsink');
    }

    const penEnvelope = body.markerSfx && Array.isArray(body.penEnvelope) ? body.penEnvelope : null;
    const whooshTimes = body.transitionSfx === false ? [] : (body.whooshTimes || []).filter((t) => Number.isFinite(t));
    if (penEnvelope?.length || whooshTimes.length) {
      job.stage = 'Generando efectos de sonido';
      await yieldToEventLoop();
      const sfx = synthesizeSfxTrack(durationSec, penEnvelope, Number(body.envelopeFps) || job.fps, whooshTimes, 48000);
      const sfxFile = path.join(job.dir, 'sfx.wav');
      await fsp.writeFile(sfxFile, encodeWav([sfx], 48000));
      inputs.push('-i', sfxFile);
      filters.push(`[${inputIndex}:a]${toStereo},volume=0.6[sfx]`);
      mixLabels.push('[sfx]');
      inputIndex++;
    }

    filters.push(
      `${mixLabels.join('')}amix=inputs=${mixLabels.length}:normalize=0:duration=first:dropout_transition=0,` +
        'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[aout]'
    );

    const outputPath = path.join(job.dir, 'output.mp4');
    const args = [
      '-y',
      '-hide_banner',
      '-nostdin',
      '-loglevel',
      'error',
      '-progress',
      'pipe:1',
      '-framerate',
      String(job.fps),
      '-start_number',
      '0',
      '-i',
      path.join(job.dir, 'f_%06d.jpg'),
      ...inputs,
      '-filter_complex',
      filters.join(';'),
      '-map',
      '0:v',
      '-map',
      '[aout]',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-tune',
      'animation',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(job.fps),
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-t',
      durationSec.toFixed(3),
      '-movflags',
      '+faststart',
      outputPath,
    ];

    job.stage = 'Mezclando audio y codificando MP4 (FFmpeg)';
    job.progress = 0;

    await new Promise<void>((resolve, reject) => {
      const proc = spawn(resolveFfmpegPath(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      let stdoutBuf = '';
      proc.stdout.on('data', (chunk: Buffer) => {
        stdoutBuf += chunk.toString();
        const lines = stdoutBuf.split('\n');
        stdoutBuf = lines.pop() ?? '';
        for (const line of lines) {
          const m = /^out_time_(?:us|ms)=(\d+)/.exec(line.trim());
          if (m) job.progress = Math.min(0.99, Number(m[1]) / 1e6 / durationSec);
        }
      });
      proc.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-4000);
      });
      proc.on('error', (err) =>
        reject(new Error(`No se pudo ejecutar FFmpeg (${err.message}). Instala ffmpeg-static o define FFMPEG_PATH.`))
      );
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg terminó con código ${code}: ${stderr.trim().slice(-800)}`));
      });
    });

    const entries = await fsp.readdir(job.dir);
    await Promise.all(
      entries
        .filter((name) => name !== 'output.mp4')
        .map((name) => fsp.rm(path.join(job.dir, name), { force: true }).catch(() => undefined))
    );

    job.outputPath = outputPath;
    job.status = 'done';
    job.stage = 'Video listo';
    job.progress = 1;
  }
}
