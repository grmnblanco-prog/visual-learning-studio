import type { Storyboard, StoryboardVideoSettings } from '../../types';
import { buildVideoTimeline, computePenEnvelope, renderTimelineFrame } from './whiteboardAnimation';

export const VIDEO_FPS = 30;

export interface VideoRenderProgress {
  stage: 'preparing' | 'frames' | 'encoding' | 'done';
  message: string;
  progress: number;
}

export interface VideoRenderResult {
  jobId: string;
  fileUrl: string;
  downloadUrl: string;
  durationSec: number;
}

async function readApi<T>(res: Response): Promise<T> {
  const text = await res.text();
  let payload: { data?: T; error?: string } | null = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!res.ok || !payload || payload.data === undefined) {
    throw new Error(payload?.error || `Error del servidor de video (${res.status}).`);
  }
  return payload.data;
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('No se pudo codificar un fotograma.'));
          return;
        }
        void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      'image/jpeg',
      0.92
    );
  });
}

function packFrames(frames: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = frames.reduce((acc, f) => acc + 4 + f.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let offset = 0;
  for (const f of frames) {
    view.setUint32(offset, f.length, false);
    out.set(f, offset + 4);
    offset += 4 + f.length;
  }
  return out;
}

export async function renderStoryboardVideo(
  storyboard: Storyboard,
  settings: StoryboardVideoSettings,
  onProgress: (p: VideoRenderProgress) => void,
  signal?: AbortSignal
): Promise<VideoRenderResult> {
  const throwIfAborted = () => {
    if (signal?.aborted) throw new DOMException('Render cancelado.', 'AbortError');
  };

  onProgress({ stage: 'preparing', message: 'Preparando escenas y tipografías', progress: 0 });
  const timeline = await buildVideoTimeline(storyboard, settings);
  const [long, short] = settings.resolution === '720p' ? [1280, 720] : [1920, 1080];
  const [width, height] = timeline.orientation === 'portrait' ? [short, long] : [long, short];
  const totalFrames = Math.ceil(timeline.totalDuration * VIDEO_FPS);

  const job = await readApi<{ jobId: string }>(
    await fetch('/api/video/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ width, height, fps: VIDEO_FPS, totalFrames, title: storyboard.title }),
      signal,
    })
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('El navegador no soporta Canvas 2D.');

  const batchSize = 24;
  let pending: Promise<void> | null = null;
  let batch: Uint8Array[] = [];
  let batchStart = 0;

  const upload = async (frames: Uint8Array[], start: number) => {
    const res = await fetch(`/api/video/jobs/${job.jobId}/frames?start=${start}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: packFrames(frames),
      signal,
    });
    await readApi(res);
  };

  try {
    for (let f = 0; f < totalFrames; f++) {
      throwIfAborted();
      renderTimelineFrame(ctx, timeline, f / VIDEO_FPS, width);
      batch.push(await canvasToJpeg(canvas));
      if (batch.length >= batchSize || f === totalFrames - 1) {
        if (pending) await pending;
        pending = upload(batch, batchStart);
        batchStart = f + 1;
        batch = [];
      }
      if (f % 6 === 0) {
        onProgress({
          stage: 'frames',
          message: `Dibujando fotogramas ${f + 1}/${totalFrames}`,
          progress: f / totalFrames,
        });
      }
    }
    if (pending) await pending;

    throwIfAborted();
    onProgress({ stage: 'encoding', message: 'Mezclando voz, música y efectos', progress: 0 });
    await readApi(
      await fetch(`/api/video/jobs/${job.jobId}/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceClips: timeline.voiceClips,
          penEnvelope: settings.markerSfx ? computePenEnvelope(timeline, VIDEO_FPS) : undefined,
          envelopeFps: VIDEO_FPS,
          whooshTimes: timeline.whooshTimes,
          markerSfx: settings.markerSfx,
          transitionSfx: settings.transitionSfx,
          music: {
            mode: settings.musicMode,
            dataUrl: settings.musicMode === 'custom' ? settings.customMusicDataUrl : undefined,
            volume: settings.musicVolume,
          },
        }),
        signal,
      })
    );

    let networkFailures = 0;
    for (;;) {
      throwIfAborted();
      await new Promise((r) => setTimeout(r, 900));
      let res: Response;
      try {
        res = await fetch(`/api/video/jobs/${job.jobId}`, { cache: 'no-store', signal });
        networkFailures = 0;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError' || ++networkFailures > 8) throw err;
        continue;
      }
      const status = await readApi<{ status: string; stage: string; progress: number; error?: string }>(res);
      if (status.status === 'error') throw new Error(status.error || 'FFmpeg no pudo generar el video.');
      if (status.status === 'done') break;
      onProgress({ stage: 'encoding', message: status.stage, progress: status.progress });
    }
  } catch (err) {
    void fetch(`/api/video/jobs/${job.jobId}`, { method: 'DELETE' }).catch(() => undefined);
    throw err;
  }

  onProgress({ stage: 'done', message: 'Video listo', progress: 1 });
  return {
    jobId: job.jobId,
    fileUrl: `/api/video/jobs/${job.jobId}/file`,
    downloadUrl: `/api/video/jobs/${job.jobId}/file?download=1`,
    durationSec: timeline.totalDuration,
  };
}
