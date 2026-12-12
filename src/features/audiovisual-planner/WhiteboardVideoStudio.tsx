import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Download,
  Film,
  ImageIcon,
  Loader2,
  Mic,
  Music,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import { Project, Storyboard, StoryboardScene, StoryboardVideoSettings } from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  VideoTimeline,
  boardKey,
  buildVideoTimeline,
  designSize,
  findSceneAt,
  getSceneBoard,
  hasExactBoard,
  isNarrationAudioCurrent,
  narrationVoiceKey,
  normalizeVideoSettings,
  renderTimelineFrame,
} from '../../services/video/whiteboardAnimation';
import { VideoRenderProgress, VideoRenderResult, renderStoryboardVideo } from '../../services/video/videoRenderService';
import { VISUAL_STYLES, visualStyleDef } from '../../utils/visualStyles';

const VOICES: Array<{ id: string; label: string }> = [
  { id: 'Charon', label: 'Charon · masculina, informativa' },
  { id: 'Kore', label: 'Kore · femenina, firme' },
  { id: 'Orus', label: 'Orus · masculina, firme' },
  { id: 'Aoede', label: 'Aoede · femenina, fresca' },
  { id: 'Puck', label: 'Puck · masculina, animada' },
  { id: 'Zephyr', label: 'Zephyr · femenina, brillante' },
  { id: 'Sadaltager', label: 'Sadaltager · experta' },
  { id: 'Sulafat', label: 'Sulafat · cálida' },
];

const VOICE_STYLES: Array<{ id: StoryboardVideoSettings['voiceStyle']; label: string }> = [
  { id: 'profesional', label: 'Locutor profesional' },
  { id: 'cercano', label: 'Docente cercano' },
  { id: 'energico', label: 'Dinámico / enérgico' },
  { id: 'pausado', label: 'Sereno / pausado' },
  { id: 'natural', label: 'Natural (sin indicaciones de estilo)' },
];

const MAX_MUSIC_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });

/** Describes one scene as a complete whiteboard slide with the exact on-board texts. */
function buildBoardPrompt(sc: StoryboardScene, language: string): string {
  const figures = Array.from(
    new Set(sc.narration.match(/\d+(?:[.,]\d+)?\s?(?:%|x\b|veces)|\bx\d+\b/gi) ?? [])
  ).slice(0, 5);
  const blocks = (sc.whiteboardElements ?? []).filter((e) => e.trim()).slice(0, 4);
  return [
    `All text on the board must be in ${language || 'Spanish'}, spelled exactly as written here.`,
    `Title (top, large): "${sc.onScreenText || `Escena ${sc.sceneNumber}`}"`,
    blocks.length ? `Boxes / blocks to draw, in reading order:\n${blocks.map((b, i) => `${i + 1}. ${b}`).join('\n')}` : '',
    sc.visualDirection ? `Composition and visual metaphor: ${sc.visualDirection}` : '',
    figures.length ? `Key figures to highlight big: ${figures.join(', ')}` : '',
    `Context (do not write it out, use it only to pick icons): ${sc.narration.slice(0, 400)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

interface WhiteboardVideoStudioProps {
  project: Project;
  storyboard: Storyboard;
  getStoryboard: (id: string) => Storyboard | undefined;
  patchStoryboard: (id: string, updater: (s: Storyboard) => Storyboard, aiLog?: Project['aiLogs'][0]) => void;
  onIllustrateMissing: () => Promise<void>;
  illustrating: boolean;
}

const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function WhiteboardVideoStudio({
  project,
  storyboard,
  getStoryboard,
  patchStoryboard,
  onIllustrateMissing,
  illustrating,
}: WhiteboardVideoStudioProps) {
  const settings = normalizeVideoSettings(storyboard.videoSettings);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [timeline, setTimeline] = useState<VideoTimeline | null>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const playbackRef = useRef<{ audio: AudioContext; sources: AudioBufferSourceNode[]; raf: number } | null>(null);
  const decodedRef = useRef(new Map<string, AudioBuffer>());

  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState<VideoRenderProgress | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [result, setResult] = useState<VideoRenderResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [boardBusyIds, setBoardBusyIds] = useState<Record<string, boolean>>({});
  const [boardMsg, setBoardMsg] = useState<string | null>(null);

  const voicesReady = storyboard.scenes.filter((sc) => isNarrationAudioCurrent(sc, settings)).length;
  const imagesReady = storyboard.scenes.filter((sc) => sc.generatedImageUrl).length;
  const style = settings.visualStyle;
  const orientation = settings.orientation;
  const portrait = orientation === 'portrait';
  const preview = designSize(orientation);
  const boardsReady = storyboard.scenes.filter((sc) => hasExactBoard(sc, style, orientation)).length;
  const pendingVoices = storyboard.scenes.length - voicesReady;
  const boardMode = style !== 'pizarra' || settings.visualMode === 'full-board';
  const boardBusy = Object.values(boardBusyIds).some(Boolean);

  const updateSettings = (patch: Partial<StoryboardVideoSettings>) => {
    patchStoryboard(storyboard.id, (s) => ({
      ...s,
      videoSettings: { ...normalizeVideoSettings(s.videoSettings), ...patch },
    }));
  };

  const patchScene = (sceneId: string, patch: Partial<StoryboardScene>, log?: Project['aiLogs'][0]) => {
    patchStoryboard(
      storyboard.id,
      (s) => ({ ...s, scenes: s.scenes.map((x) => (x.id === sceneId ? { ...x, ...patch } : x)) }),
      log
    );
  };

  const saveBoard = (
    sceneId: string,
    current: StoryboardVideoSettings,
    imageUrl: string,
    provider: StoryboardScene['boardImageProvider'],
    log?: Project['aiLogs'][0]
  ) => {
    const key = boardKey(current.visualStyle, current.orientation);
    patchStoryboard(
      storyboard.id,
      (s) => ({
        ...s,
        scenes: s.scenes.map((x) =>
          x.id === sceneId
            ? {
                ...x,
                boardImages: { ...(x.boardImages ?? {}), [key]: imageUrl },
                boardImageProvider: provider,
                boardImageError: undefined,
              }
            : x
        ),
      }),
      log
    );
  };

  const generateBoard = async (sc: StoryboardScene, current: StoryboardVideoSettings): Promise<boolean> => {
    setBoardBusyIds((p) => ({ ...p, [sc.id]: true }));
    try {
      const vertical = current.orientation === 'portrait';
      const res = await aiProvider.generateSceneImage(
        buildBoardPrompt(sc, project.outputLanguage),
        {
          style: 'whiteboard_board',
          boardStyle: current.visualStyle,
          width: vertical ? 768 : 1344,
          height: vertical ? 1344 : 768,
          referenceImageUrl: current.boardStyleReferenceUrl,
        },
        project.id
      );
      saveBoard(sc.id, current, res.data.imageUrl, res.data.provider, res.log);
      return true;
    } catch (err) {
      patchScene(sc.id, { boardImageError: err instanceof Error ? err.message : 'Error generando la lámina.' });
      return false;
    } finally {
      setBoardBusyIds((p) => ({ ...p, [sc.id]: false }));
    }
  };

  const generateBoards = async (force = false): Promise<boolean> => {
    const latest = getStoryboard(storyboard.id) ?? storyboard;
    const current = normalizeVideoSettings(latest.videoSettings);
    const queue = latest.scenes.filter(
      (sc) => force || !hasExactBoard(sc, current.visualStyle, current.orientation)
    );
    if (!queue.length) return true;
    const total = queue.length;
    let done = 0;
    let failed = 0;
    setBoardMsg(`Dibujando láminas 0/${total}…`);
    // One at a time: parallel Gemini image calls exhaust quota and can knock the server offline
    // (the UI then shows "Failed to fetch" instead of the real 429).
    while (queue.length) {
      const sc = queue.shift();
      if (!sc) break;
      if (!(await generateBoard(sc, current))) failed++;
      done++;
      setBoardMsg(`Dibujando láminas ${done}/${total}…`);
    }
    setBoardMsg(
      failed
        ? `${failed} lámina(s) no se pudieron generar (cuota Gemini, servidor caído o modelo local). Esas escenas usarán ${
            current.orientation === 'portrait' ? 'la lámina horizontal o ' : ''
          }el diagrama compuesto. También puedes subir láminas propias.`
        : 'Láminas listas.'
    );
    return failed === 0;
  };

  const handleBoardUpload = async (sc: StoryboardScene, file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setRenderError('La imagen supera 8 MB. Usa un PNG/JPG más ligero.');
      return;
    }
    saveBoard(sc.id, settings, await readAsDataUrl(file), 'upload');
  };

  const handleStyleReferenceUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setRenderError('La imagen de referencia supera 8 MB.');
      return;
    }
    updateSettings({ boardStyleReferenceUrl: await readAsDataUrl(file), boardStyleReferenceName: file.name });
  };

  // Rebuild the timeline (debounced) whenever scenes or settings change.
  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(() => {
      void buildVideoTimeline(storyboard, settings).then((tl) => {
        if (!cancelled) setTimeline(tl);
      });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyboard.scenes, storyboard.videoSettings]);

  const drawAt = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx && timeline) renderTimelineFrame(ctx, timeline, t, canvas.width);
    },
    [timeline]
  );

  useEffect(() => {
    if (!playing && timeline) {
      const t = Math.min(position, timeline.totalDuration);
      // Show a representative, fully drawn frame of the scene when idle at its start.
      const sc = timeline.scenes[findSceneAt(timeline, t)];
      drawAt(sc && t - sc.start < 0.05 ? sc.start + sc.duration * 0.85 : t);
    }
  }, [timeline, playing, position, drawAt]);

  const stopPlayback = useCallback(() => {
    const pb = playbackRef.current;
    if (!pb) return;
    cancelAnimationFrame(pb.raf);
    pb.sources.forEach((s) => {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    });
    void pb.audio.close().catch(() => undefined);
    playbackRef.current = null;
    setPlaying(false);
  }, []);

  useEffect(() => stopPlayback, [stopPlayback]);

  const startPlayback = async () => {
    if (!timeline) return;
    const startAt = position >= timeline.totalDuration - 0.1 ? 0 : position;
    const audio = new AudioContext();
    const sources: AudioBufferSourceNode[] = [];
    for (const clip of timeline.voiceClips) {
      let buf = decodedRef.current.get(clip.audioDataUrl);
      if (!buf) {
        const bytes = await (await fetch(clip.audioDataUrl)).arrayBuffer();
        buf = await audio.decodeAudioData(bytes);
        decodedRef.current.set(clip.audioDataUrl, buf);
      }
      if (clip.startSec + buf.duration <= startAt) continue;
      const src = audio.createBufferSource();
      src.buffer = buf;
      src.connect(audio.destination);
      const delay = Math.max(0, clip.startSec - startAt);
      src.start(audio.currentTime + 0.05 + delay, Math.max(0, startAt - clip.startSec));
      sources.push(src);
    }
    const base = audio.currentTime + 0.05;
    let lastUi = 0;
    const tick = () => {
      const t = startAt + Math.max(0, audio.currentTime - base);
      drawAt(t);
      if (performance.now() - lastUi > 120) {
        lastUi = performance.now();
        setPosition(t);
      }
      if (t >= timeline.totalDuration) {
        setPosition(timeline.totalDuration);
        stopPlayback();
        return;
      }
      if (playbackRef.current) playbackRef.current.raf = requestAnimationFrame(tick);
    };
    playbackRef.current = { audio, sources, raf: requestAnimationFrame(tick) };
    setPlaying(true);
  };

  const synthesizeScene = async (sc: StoryboardScene, current: StoryboardVideoSettings) => {
    try {
      const res = await aiProvider.synthesizeNarration(
        sc.narration,
        { voiceName: current.voiceName, style: current.voiceStyle },
        project.id
      );
      patchStoryboard(
        storyboard.id,
        (s) => ({
          ...s,
          scenes: s.scenes.map((x) =>
            x.id === sc.id
              ? {
                  ...x,
                  narrationAudioUrl: res.data.audioDataUrl,
                  narrationAudioDurationSec: res.data.durationSec,
                  narrationAudioVoice: narrationVoiceKey(current),
                  narrationAudioText: sc.narration,
                  narrationAudioError: undefined,
                  durationSeconds: Math.max(5, Math.round(res.data.durationSec + 1.4)),
                }
              : x
          ),
        }),
        res.log
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error generando la voz.';
      patchStoryboard(storyboard.id, (s) => ({
        ...s,
        scenes: s.scenes.map((x) => (x.id === sc.id ? { ...x, narrationAudioError: message } : x)),
      }));
      throw err;
    }
  };

  const generateVoices = async (force = false): Promise<boolean> => {
    const latest = getStoryboard(storyboard.id) ?? storyboard;
    const current = normalizeVideoSettings(latest.videoSettings);
    const queue = latest.scenes.filter(
      (sc) => sc.narration.trim() && (force || !isNarrationAudioCurrent(sc, current))
    );
    if (!queue.length) return true;
    setVoiceBusy(true);
    let done = 0;
    let failed = 0;
    setVoiceMsg(`Generando voz 0/${queue.length}…`);
    const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (queue.length) {
        const sc = queue.shift();
        if (!sc) break;
        try {
          await synthesizeScene(sc, current);
        } catch {
          failed++;
        }
        done++;
        setVoiceMsg(`Generando voz ${done}/${done + queue.length}…`);
      }
    });
    await Promise.all(workers);
    setVoiceBusy(false);
    setVoiceMsg(failed ? `${failed} escena(s) no pudieron generar voz. Revisa el detalle en cada escena.` : 'Voces listas.');
    return failed === 0;
  };

  const handleRender = async () => {
    stopPlayback();
    setRenderError(null);
    setResult(null);
    setRendering(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const [, ok] = await Promise.all([boardMode ? generateBoards(false) : true, generateVoices(false)]);
      if (!ok) throw new Error('Hay escenas sin voz. Corrige la narración o reintenta antes de generar el video.');
      await new Promise((r) => setTimeout(r, 50));
      const latest = getStoryboard(storyboard.id) ?? storyboard;
      const current = normalizeVideoSettings(latest.videoSettings);
      const res = await renderStoryboardVideo(latest, current, setRenderProgress, controller.signal);
      setResult(res);
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        setRenderError('Render cancelado.');
      } else {
        setRenderError(err instanceof Error ? err.message : 'No se pudo generar el video.');
      }
    } finally {
      setRendering(false);
      abortRef.current = null;
    }
  };

  const handleMusicUpload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_MUSIC_BYTES) {
      setRenderError('La pista de música supera 15 MB. Usa un MP3 más ligero.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      updateSettings({
        musicMode: 'custom',
        customMusicDataUrl: String(reader.result),
        customMusicName: file.name,
      });
    reader.readAsDataURL(file);
  };

  const total = timeline?.totalDuration ?? 0;
  const selectCls =
    'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Clapperboard className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Video animado con voz (MP4)</h3>
            <p className="text-[11px] text-slate-500">
              {visualStyleDef(style).label} · {portrait ? 'vertical 9:16 (Shorts/Reels)' : 'horizontal 16:9'} · locución
              Gemini, música con ducking y render final con FFmpeg.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
              pendingVoices === 0
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
            }`}
          >
            <Mic className="h-3 w-3" /> Voces {voicesReady}/{storyboard.scenes.length}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {boardMode ? (
              <>
                <ImageIcon className="h-3 w-3" /> Láminas {boardsReady}/{storyboard.scenes.length}
              </>
            ) : (
              <>
                <Sparkles className="h-3 w-3" /> Ilustraciones {imagesReady}/{storyboard.scenes.length}
              </>
            )}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-mono-tabular text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Film className="h-3 w-3" /> {formatTime(total)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-8">
          <div
            className={`overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 ${
              portrait ? 'mx-auto w-full max-w-[340px]' : ''
            }`}
          >
            <canvas
              ref={canvasRef}
              width={preview.width}
              height={preview.height}
              className="block h-auto w-full bg-white"
              aria-label="Vista previa animada del video"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!timeline || rendering}
              onClick={() => (playing ? stopPlayback() : void startPlayback())}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? 'Pausar' : 'Vista previa animada'}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, total)}
              step={0.05}
              value={Math.min(position, total)}
              disabled={playing}
              onChange={(e) => setPosition(Number(e.target.value))}
              aria-label="Posición de la vista previa"
              className="flex-1 accent-blue-600"
            />
            <span className="w-24 text-right font-mono-tabular text-xs text-slate-500">
              {formatTime(position)} / {formatTime(total)}
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            La vista previa reproduce la animación y la voz. La música de fondo y los efectos se mezclan en el MP4 final.
          </p>
        </div>

        <div className="space-y-3 lg:col-span-4">
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 text-[11px] text-slate-500">
              Estilo visual
              <select
                value={style}
                onChange={(e) => updateSettings({ visualStyle: e.target.value as StoryboardVideoSettings['visualStyle'] })}
                className={`mt-0.5 ${selectCls}`}
              >
                {VISUAL_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <span className="mt-0.5 block text-[10px] text-slate-400">{visualStyleDef(style).description}</span>
            </label>
            <label className="text-[11px] text-slate-500">
              Formato
              <select
                value={orientation}
                onChange={(e) => updateSettings({ orientation: e.target.value as StoryboardVideoSettings['orientation'] })}
                className={`mt-0.5 ${selectCls}`}
              >
                <option value="landscape">Horizontal 16:9</option>
                <option value="portrait">Vertical 9:16 (Shorts)</option>
              </select>
            </label>
            <label className="text-[11px] text-slate-500">
              Composición
              <select
                value={boardMode ? 'full-board' : 'composed'}
                disabled={style !== 'pizarra'}
                onChange={(e) => updateSettings({ visualMode: e.target.value as StoryboardVideoSettings['visualMode'] })}
                className={`mt-0.5 ${selectCls}`}
                title={style !== 'pizarra' ? 'Este estilo siempre se anima desde una lámina completa' : undefined}
              >
                <option value="full-board">Lámina completa</option>
                <option value="composed">Diagrama compuesto</option>
              </select>
            </label>
            <label className="col-span-2 text-[11px] text-slate-500">
              Voz del narrador
              <select
                value={settings.voiceName}
                onChange={(e) => updateSettings({ voiceName: e.target.value })}
                className={`mt-0.5 ${selectCls}`}
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-slate-500">
              Estilo de locución
              <select
                value={settings.voiceStyle}
                onChange={(e) => updateSettings({ voiceStyle: e.target.value as StoryboardVideoSettings['voiceStyle'] })}
                className={`mt-0.5 ${selectCls}`}
              >
                {VOICE_STYLES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-slate-500">
              Resolución
              <select
                value={settings.resolution}
                onChange={(e) => updateSettings({ resolution: e.target.value as StoryboardVideoSettings['resolution'] })}
                className={`mt-0.5 ${selectCls}`}
              >
                <option value="1080p">{portrait ? '1080×1920 Full HD' : '1080p Full HD'}</option>
                <option value="720p">{portrait ? '720×1280 HD (más rápido)' : '720p HD (más rápido)'}</option>
              </select>
            </label>
            <label className="text-[11px] text-slate-500">
              Música de fondo
              <select
                value={settings.musicMode}
                onChange={(e) => updateSettings({ musicMode: e.target.value as StoryboardVideoSettings['musicMode'] })}
                className={`mt-0.5 ${selectCls}`}
              >
                <option value="generated">Generada (libre de derechos)</option>
                <option value="custom" disabled={!settings.customMusicDataUrl}>
                  Mi pista
                </option>
                <option value="none">Sin música</option>
              </select>
            </label>
            <label className="text-[11px] text-slate-500">
              Volumen música {Math.round(settings.musicVolume * 100)}%
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.musicVolume}
                disabled={settings.musicMode === 'none'}
                onChange={(e) => updateSettings({ musicVolume: Number(e.target.value) })}
                className="mt-2 w-full accent-blue-600"
              />
            </label>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
            <Upload className="h-3.5 w-3.5" />
            <span className="truncate">
              {settings.customMusicName ? `Pista: ${settings.customMusicName}` : 'Subir mi propia música (MP3/WAV)'}
            </span>
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                handleMusicUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>

          <div className="flex flex-col gap-1.5 text-xs text-slate-700 dark:text-slate-300">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.markerSfx}
                disabled={visualStyleDef(style).animation !== 'draw'}
                onChange={(e) => updateSettings({ markerSfx: e.target.checked })}
              />
              Sonido suave de marcador (sigue el trazo)
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.transitionSfx}
                onChange={(e) => updateSettings({ transitionSfx: e.target.checked })}
              />
              Transición sonora entre escenas
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.showSubtitles}
                onChange={(e) => updateSettings({ showSubtitles: e.target.checked })}
              />
              Subtítulos incrustados
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={voiceBusy || rendering}
              onClick={() => void generateVoices(pendingVoices === 0)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200 cursor-pointer"
            >
              {voiceBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
              {pendingVoices === 0 ? 'Regenerar voces' : `Generar voces (${pendingVoices})`}
            </button>
            {boardMode ? (
              <button
                type="button"
                disabled={boardBusy || rendering || boardsReady === storyboard.scenes.length}
                onClick={() => void generateBoards(false)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 cursor-pointer"
              >
                {boardBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
                Generar láminas ({storyboard.scenes.length - boardsReady})
              </button>
            ) : (
              <button
                type="button"
                disabled={illustrating || rendering || imagesReady === storyboard.scenes.length}
                onClick={() => void onIllustrateMissing()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 cursor-pointer"
              >
                {illustrating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Ilustrar faltantes
              </button>
            )}
          </div>
          {voiceMsg && <p className="text-[11px] text-slate-500">{voiceMsg}</p>}
          {boardMode && boardMsg && <p className="text-[11px] text-slate-500">{boardMsg}</p>}

          {rendering ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" /> Cancelar render
            </button>
          ) : (
            <button
              type="button"
              disabled={!storyboard.scenes.length || voiceBusy}
              onClick={() => void handleRender()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700 cursor-pointer"
            >
              <Film className="h-3.5 w-3.5" /> Generar video MP4
            </button>
          )}

          {renderProgress && rendering && (
            <div className="space-y-1">
              <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full bg-blue-600 transition-[width] duration-300"
                  style={{
                    width: `${Math.round(
                      (renderProgress.stage === 'frames'
                        ? renderProgress.progress * 0.75
                        : renderProgress.stage === 'encoding'
                          ? 0.75 + renderProgress.progress * 0.25
                          : renderProgress.stage === 'done'
                            ? 1
                            : 0) * 100
                    )}%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-slate-500">{renderProgress.message}</p>
            </div>
          )}

          {renderError && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{renderError}</span>
            </div>
          )}
        </div>
      </div>

      {boardMode && (
        <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              Cada escena se anima a partir de una lámina {portrait ? '9:16' : '16:9'} en estilo «
              {visualStyleDef(style).label}»:{' '}
              {visualStyleDef(style).animation === 'draw'
                ? 'el marcador revela título, recuadros e iconos en orden de lectura'
                : 'los bloques aparecen con movimiento en orden de lectura'}{' '}
              mientras la cámara acompaña la narración. Cada estilo y formato guarda sus propias láminas; puedes subir
              las tuyas.
            </p>
            <div className="flex items-center gap-1.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
                <Upload className="h-3 w-3" />
                <span className="max-w-[180px] truncate">
                  {settings.boardStyleReferenceName
                    ? `Referencia: ${settings.boardStyleReferenceName}`
                    : 'Imagen de referencia de estilo'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleStyleReferenceUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              {settings.boardStyleReferenceUrl && (
                <button
                  type="button"
                  onClick={() => updateSettings({ boardStyleReferenceUrl: undefined, boardStyleReferenceName: undefined })}
                  className="rounded-lg px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Quitar
                </button>
              )}
            </div>
          </div>
          <div
            className={`grid gap-2 ${
              portrait ? 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7'
            }`}
          >
            {storyboard.scenes.map((sc) => {
              const boardUrl = getSceneBoard(sc, style, orientation);
              const exact = hasExactBoard(sc, style, orientation);
              return (
              <div
                key={sc.id}
                className="space-y-1 rounded-lg border border-slate-200 p-1.5 dark:border-slate-700"
              >
                <div
                  className={`relative overflow-hidden rounded bg-slate-50 dark:bg-slate-800 ${
                    portrait ? 'aspect-[9/16]' : 'aspect-video'
                  }`}
                >
                  {boardUrl ? (
                    <img src={boardUrl} alt={`Lámina escena ${sc.sceneNumber}`} className="h-full w-full object-contain" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[10px] text-slate-400">Sin lámina</div>
                  )}
                  {boardUrl && !exact && (
                    <span className="absolute left-1 top-1 rounded bg-amber-100 px-1 text-[9px] font-semibold text-amber-800">
                      horizontal
                    </span>
                  )}
                  {boardBusyIds[sc.id] && (
                    <div className="absolute inset-0 flex items-center justify-center bg-white/70 dark:bg-slate-900/70">
                      <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                    Escena {sc.sceneNumber}
                  </span>
                  <div className="flex items-center">
                    <button
                      type="button"
                      title={exact ? 'Regenerar lámina' : 'Generar lámina'}
                      disabled={boardBusyIds[sc.id] || rendering}
                      onClick={() => void generateBoard(sc, settings)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                    <label
                      title="Subir lámina propia"
                      className="cursor-pointer rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Upload className="h-3 w-3" />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        onChange={(e) => {
                          void handleBoardUpload(sc, e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                {sc.boardImageError && (
                  <p className="line-clamp-2 text-[10px] text-amber-700 dark:text-amber-300" title={sc.boardImageError}>
                    {sc.boardImageError}
                  </p>
                )}
              </div>
              );
            })}
          </div>
        </div>
      )}

      {storyboard.scenes.some((sc) => sc.narrationAudioError) && (
        <ul className="space-y-1 text-[11px] text-amber-800 dark:text-amber-300">
          {storyboard.scenes
            .filter((sc) => sc.narrationAudioError)
            .map((sc) => (
              <li key={sc.id}>
                Escena {sc.sceneNumber}: {sc.narrationAudioError}
              </li>
            ))}
        </ul>
      )}

      {result && (
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4" /> Video listo · {formatTime(result.durationSec)} ·{' '}
              {settings.resolution} {portrait ? 'vertical' : ''} · H.264 + AAC
            </span>
            <a
              href={result.downloadUrl}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Download className="h-3.5 w-3.5" /> Descargar MP4
            </a>
          </div>
          <video
            src={result.fileUrl}
            controls
            className={`rounded-lg border border-slate-200 bg-black ${portrait ? 'mx-auto max-h-[70vh]' : 'w-full'}`}
          />
          <p className="flex items-center gap-1 text-[11px] text-slate-500">
            <Music className="h-3 w-3" /> El archivo se conserva en el servidor durante 2 horas.
          </p>
        </div>
      )}
    </div>
  );
}
