// Procedural, royalty-free audio beds for the whiteboard video renderer.

export function encodeWav(channels: Float32Array[], sampleRate: number): Buffer {
  const numChannels = channels.length;
  const numFrames = channels[0]?.length ?? 0;
  const dataBytes = numFrames * numChannels * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * 2, 28);
  buf.writeUInt16LE(numChannels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  const pcm = new Int16Array(numFrames * numChannels);
  for (let i = 0, k = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++, k++) {
      const s = channels[c][i];
      pcm[k] = Math.round((s > 1 ? 1 : s < -1 ? -1 : s) * 32767);
    }
  }
  Buffer.from(pcm.buffer).copy(buf, 44);
  return buf;
}

export function pcm16ToWav(pcm: Buffer, sampleRate: number, numChannels = 1): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * numChannels * 2, 28);
  header.writeUInt16LE(numChannels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Trims leading/trailing silence of 16-bit mono PCM, keeping short natural margins. */
export function trimPcm16Silence(pcm: Buffer, sampleRate: number): Buffer {
  const samples = Math.floor(pcm.length / 2);
  if (samples === 0) return pcm;
  const threshold = 0.012 * 32768;
  let first = 0;
  while (first < samples && Math.abs(pcm.readInt16LE(first * 2)) < threshold) first++;
  let last = samples - 1;
  while (last > first && Math.abs(pcm.readInt16LE(last * 2)) < threshold) last--;
  if (first >= last) return pcm;
  const start = Math.max(0, first - Math.round(sampleRate * 0.04));
  const end = Math.min(samples, last + Math.round(sampleRate * 0.15));
  return pcm.subarray(start * 2, end * 2);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

class BandPass {
  private b0 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(private readonly sampleRate: number, freq: number, q: number) {
    this.set(freq, q);
  }

  set(freq: number, q: number): void {
    const w0 = (2 * Math.PI * Math.min(freq, this.sampleRate * 0.45)) / this.sampleRate;
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * Math.cos(w0)) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function normalizePeak(channels: Float32Array[], target: number): void {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak <= 0) return;
  const g = target / peak;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= g;
}

/**
 * Seamless ~23 s loop of soft, optimistic "explainer" music (pad + plucked arpeggio + bass + light percussion).
 * Meant to be looped by FFmpeg (-stream_loop) and ducked under the narration.
 */
export function synthesizeMusicLoop(sampleRate = 44100): { channels: Float32Array[]; durationSec: number } {
  const bpm = 84;
  const beat = 60 / bpm;
  const chordLen = beat * 8;
  const progression = [
    { pad: [60, 64, 67, 71, 74], bass: 48 },
    { pad: [57, 60, 64, 67, 71], bass: 45 },
    { pad: [53, 57, 60, 64, 67], bass: 41 },
    { pad: [55, 59, 62, 67, 69], bass: 43 },
  ];
  const loopSec = chordLen * progression.length;
  const tailSec = 3;
  const total = Math.ceil((loopSec + tailSec) * sampleRate);
  const L = new Float32Array(total);
  const R = new Float32Array(total);
  const rand = mulberry32(20260);
  const dt = 1 / sampleRate;

  const panGains = (pan: number, gain: number) => [
    gain * Math.cos(((pan + 1) * Math.PI) / 4),
    gain * Math.sin(((pan + 1) * Math.PI) / 4),
  ];

  // Sum of sine partials using rotating phasors (no per-sample Math.sin/exp).
  const addPartials = (
    startSec: number,
    durSec: number,
    partials: Array<{ f: number; a: number; decay: number }>,
    env: { attack: number; release: number },
    pan: number,
    gain: number
  ) => {
    const s0 = Math.floor(startSec * sampleRate);
    const n = Math.min(Math.floor(durSec * sampleRate), total - s0);
    if (n <= 0) return;
    const [gl, gr] = panGains(pan, gain);
    const attackN = Math.max(1, Math.floor(env.attack * sampleRate));
    const releaseN = Math.max(1, Math.floor(env.release * sampleRate));
    const buf = new Float64Array(n);
    for (const p of partials) {
      const w = 2 * Math.PI * p.f * dt;
      const cw = Math.cos(w);
      const sw = Math.sin(w);
      const phase = rand() * Math.PI * 2;
      let x = Math.cos(phase);
      let y = Math.sin(phase);
      const dm = Math.exp(-p.decay * dt);
      let amp = p.a;
      for (let i = 0; i < n; i++) {
        buf[i] += y * amp;
        const nx = x * cw - y * sw;
        y = x * sw + y * cw;
        x = nx;
        amp *= dm;
      }
    }
    for (let i = 0; i < n; i++) {
      const e = Math.min(1, i / attackN, (n - i) / releaseN);
      L[s0 + i] += buf[i] * e * gl;
      R[s0 + i] += buf[i] * e * gr;
    }
  };

  progression.forEach((chord, ci) => {
    const t0 = ci * chordLen;

    // Warm, slightly detuned pad overlapping the next chord.
    chord.pad.forEach((note, ni) => {
      const f = midiToHz(note);
      addPartials(
        t0,
        chordLen + 1.6,
        [
          { f: f * 0.9975, a: 1, decay: 0 },
          { f, a: 1, decay: 0 },
          { f: f * 1.0028, a: 1, decay: 0 },
          { f: f * 2, a: 0.18, decay: 0 },
        ],
        { attack: 1.4, release: 1.6 },
        (ni % 2 === 0 ? -1 : 1) * 0.25,
        0.028
      );
    });

    // Plucked arpeggio (soft electric-piano / marimba feel) on eighth notes.
    const pattern = [0, 2, 1, 3, 2, 4, 3, 1, 0, 2, 1, 3, 4, 3, 2, 1];
    pattern.forEach((idx, k) => {
      const f = midiToHz(chord.pad[idx % chord.pad.length] + 12);
      const vel = 0.72 + 0.28 * (k % 4 === 0 ? 1 : rand());
      addPartials(
        t0 + k * (beat / 2),
        1.6,
        [
          { f, a: 1, decay: 3.1 },
          { f: f * 2, a: 0.32, decay: 8.1 },
          { f: f * 3, a: 0.1, decay: 12.1 },
        ],
        { attack: 0.004, release: 0.05 },
        k % 2 === 0 ? -0.35 : 0.35,
        0.07 * vel
      );
    });

    // Round bass on beats 1 and 3 of each bar.
    for (let b = 0; b < 8; b += 2) {
      const f = midiToHz(chord.bass);
      addPartials(
        t0 + b * beat,
        beat * 2.2,
        [
          { f, a: 1, decay: 1.5 },
          { f: f * 2, a: 0.22, decay: 1.5 },
        ],
        { attack: 0.012, release: 0.08 },
        0,
        0.13
      );
    }

    // Gentle kick on beats 1/3 and a quiet shaker on off-beats.
    for (let b = 0; b < 8; b++) {
      const s0 = Math.floor((t0 + b * beat) * sampleRate);
      if (b % 2 === 0) {
        const n = Math.floor(0.32 * sampleRate);
        let phase = 0;
        for (let i = 0; i < n && s0 + i < total; i++) {
          const t = i * dt;
          phase += 2 * Math.PI * (46 + 70 * Math.exp(-t * 22)) * dt;
          const v = Math.exp(-t * 11) * Math.sin(phase) * 0.11 * Math.SQRT1_2;
          L[s0 + i] += v;
          R[s0 + i] += v;
        }
      }
      const h0 = Math.floor((t0 + b * beat + beat / 2) * sampleRate);
      const [gl, gr] = panGains(0.2, 0.012);
      let prev = 0;
      for (let i = 0; i < 0.09 * sampleRate && h0 + i < total; i++) {
        const noise = rand() * 2 - 1;
        const v = (noise - prev) * Math.exp(-i * dt * 48);
        prev = noise;
        L[h0 + i] += v * gl;
        R[h0 + i] += v * gr;
      }
    }
  });

  const loopFrames = Math.floor(loopSec * sampleRate);
  const outL = L.slice(0, loopFrames);
  const outR = R.slice(0, loopFrames);
  for (let i = loopFrames; i < total; i++) {
    outL[i - loopFrames] += L[i];
    outR[i - loopFrames] += R[i];
  }
  const channels = [outL, outR];
  normalizePeak(channels, 0.85);
  return { channels, durationSec: loopFrames / sampleRate };
}

/**
 * Soft felt-tip friction driven by the real pen-tip speed (one value 0..1 per video frame),
 * plus gentle whooshes on scene changes.
 */
export function synthesizeSfxTrack(
  durationSec: number,
  penEnvelope: number[] | null,
  envelopeFps: number,
  whooshTimes: number[],
  sampleRate = 48000
): Float32Array {
  const total = Math.max(1, Math.ceil(durationSec * sampleRate));
  const out = new Float32Array(total);
  const rand = mulberry32(7331);

  if (penEnvelope?.length && envelopeFps > 0) {
    // Low, muffled band (felt on board) instead of the hissy high band, with a smoothed gain.
    const bpBody = new BandPass(sampleRate, 1400, 0.7);
    const bpTip = new BandPass(sampleRate, 3200, 1.4);
    let lp = 0;
    let gain = 0;
    const attack = 1 - Math.exp(-1 / (0.012 * sampleRate));
    const release = 1 - Math.exp(-1 / (0.06 * sampleRate));
    const last = penEnvelope.length - 1;
    for (let i = 0; i < total; i++) {
      const f = (i / sampleRate) * envelopeFps;
      const k = Math.min(last, Math.floor(f));
      const a = Number(penEnvelope[k]) || 0;
      const b = Number(penEnvelope[Math.min(last, k + 1)]) || 0;
      const target = Math.max(0, Math.min(1, a + (b - a) * (f - k)));
      gain += (target - gain) * (target > gain ? attack : release);
      if (gain < 1e-4) {
        bpBody.process(0);
        bpTip.process(0);
        continue;
      }
      const n = rand() * 2 - 1;
      lp += (n - lp) * 0.35;
      const v = bpBody.process(lp) * 0.9 + bpTip.process(n) * 0.18;
      out[i] += v * Math.pow(gain, 0.8) * 0.075;
    }
  }

  for (const at of whooshTimes) {
    const dur = 0.75;
    const i0 = Math.max(0, Math.floor((at - dur * 0.45) * sampleRate));
    const n = Math.floor(dur * sampleRate);
    const bp = new BandPass(sampleRate, 400, 1.1);
    for (let k = 0; k < n && i0 + k < total; k++) {
      const p = k / n;
      if (k % 64 === 0) bp.set(320 + 1900 * Math.sin(Math.PI * p) ** 2, 1.1);
      const env = Math.sin(Math.PI * p) ** 2;
      out[i0 + k] += bp.process(rand() * 2 - 1) * env * 0.42;
    }
  }

  return out;
}
