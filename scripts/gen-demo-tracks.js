// PULSAR // demo library synthesizer.
// If the music folder is empty, we don't show you an empty shell — we *compose*
// a small library from scratch: oscillators, envelopes, noise percussion, a
// feedback delay, and a soft clipper, rendered to tagged 16-bit stereo WAV.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SR = 44100;
const TAU = Math.PI * 2;

// ---- tiny DSP kit ----------------------------------------------------------
const osc = {
  sine: (ph) => Math.sin(TAU * ph),
  square: (ph) => ((ph % 1) < 0.5 ? 1 : -1) * 0.6,
  saw: (ph) => (2 * ((ph % 1) - 0.5)) * 0.7,
  tri: (ph) => (4 * Math.abs((ph % 1) - 0.5) - 1),
};

function noteFreq(midi) { return 440 * 2 ** ((midi - 69) / 12); }

// Percussive/pad envelope: linear attack, exponential release.
function env(t, dur, a, r) {
  if (t < 0 || t > dur) return 0;
  const att = a > 0 ? Math.min(1, t / a) : 1;
  const rel = Math.exp(-Math.max(0, t - (dur - r)) * (5 / r));
  return att * (t > dur - r ? rel : 1);
}

class Mix {
  constructor(seconds) {
    this.n = Math.floor(seconds * SR);
    this.L = new Float64Array(this.n);
    this.R = new Float64Array(this.n);
  }
  // Render a tonal note. detune spreads two voices for width.
  tone({ t, dur, midi, wave = 'saw', gain = 0.2, pan = 0, a = 0.01, r = 0.15, detune = 0, glideTo = null }) {
    const i0 = Math.floor(t * SR);
    const iN = Math.min(this.n, i0 + Math.floor(dur * SR));
    const f0 = noteFreq(midi);
    const f1 = glideTo != null ? noteFreq(glideTo) : f0;
    const gl = 1 / Math.max(1, iN - i0);
    let ph1 = 0, ph2 = 0;
    const wl = Math.min(1, 1 - pan), wr = Math.min(1, 1 + pan);
    for (let i = i0; i < iN; i++) {
      const k = (i - i0) * gl;
      const f = f0 + (f1 - f0) * k;
      ph1 += f / SR; ph2 += (f * (1 + detune)) / SR;
      const e = env((i - i0) / SR, dur, a, r);
      const s = (osc[wave](ph1) + (detune ? osc[wave](ph2) : 0)) * (detune ? 0.5 : 1) * gain * e;
      this.L[i] += s * wl; this.R[i] += s * wr;
    }
  }
  kick({ t, gain = 0.9 }) {
    const i0 = Math.floor(t * SR), dur = 0.28, iN = Math.min(this.n, i0 + Math.floor(dur * SR));
    let ph = 0;
    for (let i = i0; i < iN; i++) {
      const tt = (i - i0) / SR;
      const f = 42 + 120 * Math.exp(-tt * 28);
      ph += f / SR;
      const s = Math.sin(TAU * ph) * Math.exp(-tt * 14) * gain;
      this.L[i] += s; this.R[i] += s;
    }
  }
  hat({ t, dur = 0.05, gain = 0.12, pan = 0 }) {
    const i0 = Math.floor(t * SR), iN = Math.min(this.n, i0 + Math.floor(dur * SR));
    let hp = 0;
    const wl = Math.min(1, 1 - pan), wr = Math.min(1, 1 + pan);
    for (let i = i0; i < iN; i++) {
      const tt = (i - i0) / SR;
      const w = Math.random() * 2 - 1;
      hp = w - hp * 0.35; // crude highpass sparkle
      const s = hp * Math.exp(-tt * 60) * gain;
      this.L[i] += s * wl; this.R[i] += s * wr;
    }
  }
  snare({ t, gain = 0.35 }) {
    const i0 = Math.floor(t * SR), dur = 0.18, iN = Math.min(this.n, i0 + Math.floor(dur * SR));
    let lp = 0, ph = 0;
    for (let i = i0; i < iN; i++) {
      const tt = (i - i0) / SR;
      const w = Math.random() * 2 - 1;
      lp += (w - lp) * 0.4;
      ph += 190 / SR;
      const s = (lp * 0.8 + Math.sin(TAU * ph) * 0.4) * Math.exp(-tt * 22) * gain;
      this.L[i] += s; this.R[i] += s;
    }
  }
  vinylNoise(gain = 0.012) {
    let lp = 0;
    for (let i = 0; i < this.n; i++) {
      const w = Math.random() * 2 - 1;
      lp += (w - lp) * 0.08;
      const crackle = Math.random() < 0.00012 ? (Math.random() * 2 - 1) * 6 : 0;
      const s = (lp + crackle) * gain;
      this.L[i] += s; this.R[i] += s;
    }
  }
  // Stereo ping-pong feedback delay over the whole mix.
  delay(timeS, fb = 0.35, wet = 0.3) {
    const d = Math.floor(timeS * SR);
    for (let i = d; i < this.n; i++) {
      this.L[i] += this.R[i - d] * fb * wet;
      this.R[i] += this.L[i - d] * fb * wet;
    }
  }
  // Fade edges + normalize + soft clip → Int16 interleaved.
  master() {
    const fade = Math.floor(0.04 * SR);
    const tail = Math.floor(1.2 * SR);
    for (let i = 0; i < fade; i++) { const g = i / fade; this.L[i] *= g; this.R[i] *= g; }
    for (let i = 0; i < tail; i++) { const g = i / tail; const j = this.n - 1 - i; this.L[j] *= g; this.R[j] *= g; }
    let peak = 0.0001;
    for (let i = 0; i < this.n; i++) peak = Math.max(peak, Math.abs(this.L[i]), Math.abs(this.R[i]));
    const g = 0.89 / peak;
    const out = new Int16Array(this.n * 2);
    for (let i = 0; i < this.n; i++) {
      out[i * 2] = Math.round(Math.tanh(this.L[i] * g * 1.2) * 32000);
      out[i * 2 + 1] = Math.round(Math.tanh(this.R[i] * g * 1.2) * 32000);
    }
    return out;
  }
}

// ---- WAV writer with RIFF INFO tags (title/artist/album/genre/date/track) --
function infoChunk(tags) {
  const ids = { INAM: tags.title, IART: tags.artist, IPRD: tags.album, IGNR: tags.genre, ICRD: tags.date, ITRK: tags.track };
  const parts = [];
  for (const [id, val] of Object.entries(ids)) {
    if (!val) continue;
    const data = Buffer.from(String(val) + '\0', 'utf8');
    const pad = data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0);
    const head = Buffer.alloc(8);
    head.write(id, 0, 'ascii'); head.writeUInt32LE(data.length, 4);
    parts.push(head, data, pad);
  }
  const body = Buffer.concat([Buffer.from('INFO', 'ascii'), ...parts]);
  const head = Buffer.alloc(8);
  head.write('LIST', 0, 'ascii'); head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

function writeWav(file, pcm, tags) {
  const dataLen = pcm.length * 2;
  const fmt = Buffer.alloc(24);
  fmt.write('fmt ', 0, 'ascii'); fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(1, 8); fmt.writeUInt16LE(2, 10);
  fmt.writeUInt32LE(SR, 12); fmt.writeUInt32LE(SR * 4, 16);
  fmt.writeUInt16LE(4, 20); fmt.writeUInt16LE(16, 22);
  const dataHead = Buffer.alloc(8);
  dataHead.write('data', 0, 'ascii'); dataHead.writeUInt32LE(dataLen, 4);
  const info = infoChunk(tags);
  const riffLen = 4 + fmt.length + dataHead.length + dataLen + info.length;
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0, 'ascii'); riff.writeUInt32LE(riffLen, 4); riff.write('WAVE', 8, 'ascii');
  writeFileSync(file, Buffer.concat([riff, fmt, dataHead, Buffer.from(pcm.buffer, pcm.byteOffset, dataLen), info]));
}

// ---- compositions ----------------------------------------------------------
// Chord/scale helpers (MIDI). A minor-ish palettes keep everything consonant.
const seqSteps = (mix, bpm, bars, perStep) => {
  const step = 60 / bpm / 4; // 16ths
  const total = bars * 16;
  for (let s = 0; s < total; s++) perStep(s, s * step, step);
};

const tracks = [
  {
    file: '01 - Midnight Arcade.wav',
    tags: { title: 'Midnight Arcade', artist: 'Vector Dreams', album: 'Neon Districts', genre: 'Chiptune', date: '2026', track: '1' },
    seconds: 27,
    render(m) {
      const arp = [57, 60, 64, 67, 69, 67, 64, 60];
      seqSteps(m, 128, 14, (s, t) => {
        m.tone({ t, dur: 0.11, midi: arp[s % 8] + 12, wave: 'square', gain: 0.12, pan: Math.sin(s * 0.7) * 0.5, a: 0.002, r: 0.05 });
        if (s % 4 === 0) m.kick({ t });
        if (s % 8 === 4) m.snare({ t });
        if (s % 2 === 1) m.hat({ t, pan: 0.4 });
        if (s % 16 === 0) m.tone({ t, dur: 1.8, midi: 33 + [0, 0, -2, 3][Math.floor(s / 16) % 4], wave: 'tri', gain: 0.3, a: 0.01, r: 0.4 });
      });
      m.delay(60 / 128 / 2, 0.4, 0.35);
    },
  },
  {
    file: '02 - Chrome Rain.wav',
    tags: { title: 'Chrome Rain', artist: 'Vector Dreams', album: 'Neon Districts', genre: 'Synthwave', date: '2026', track: '2' },
    seconds: 28,
    render(m) {
      const bass = [45, 45, 48, 45, 43, 43, 45, 50];
      seqSteps(m, 110, 12, (s, t, step) => {
        if (s % 2 === 0) m.tone({ t, dur: step * 1.6, midi: bass[(s / 2) % 8], wave: 'saw', gain: 0.22, a: 0.004, r: 0.08, glideTo: s % 16 === 14 ? bass[(s / 2) % 8] + 12 : null });
        if (s % 4 === 0) m.kick({ t, gain: 0.8 });
        if (s % 8 === 4) m.snare({ t, gain: 0.3 });
        m.hat({ t, gain: 0.05, pan: s % 2 ? 0.5 : -0.5 });
        if (s % 32 === 0) {
          const root = [57, 55, 53, 60][Math.floor(s / 32) % 4];
          for (const iv of [0, 3, 7, 10]) m.tone({ t, dur: 3.2, midi: root + iv, wave: 'saw', gain: 0.045, detune: 0.006, a: 0.8, r: 1.2, pan: (iv - 5) / 12 });
        }
      });
      m.delay(60 / 110 * 0.75, 0.35, 0.25);
    },
  },
  {
    file: '03 - Laser Highway.wav',
    tags: { title: 'Laser Highway', artist: 'Vector Dreams', album: 'Neon Districts', genre: 'Synthwave', date: '2026', track: '3' },
    seconds: 26,
    render(m) {
      const lead = [69, 72, 76, 74, 72, 69, 67, 69, 64, 67, 69, 72, 74, 76, 74, 72];
      seqSteps(m, 124, 13, (s, t, step) => {
        m.tone({ t, dur: step * 0.9, midi: 45 + (s % 8 === 6 ? 3 : 0), wave: 'saw', gain: 0.16, a: 0.003, r: 0.05 });
        if (s % 4 === 0) m.kick({ t });
        if (s % 8 === 4) m.snare({ t });
        if (s % 2 === 0 && s > 32) m.tone({ t, dur: step * 1.4, midi: lead[(s / 2) % 16], wave: 'square', gain: 0.09, detune: 0.008, pan: 0.2, a: 0.005, r: 0.1 });
      });
      m.delay(60 / 124 / 2, 0.45, 0.3);
    },
  },
  {
    file: '01 - Drift Sequence.wav',
    tags: { title: 'Drift Sequence', artist: 'Moss & Signal', album: 'Low Orbit', genre: 'Ambient', date: '2026', track: '1' },
    seconds: 30,
    render(m) {
      const pads = [[45, 52, 57, 60], [43, 50, 55, 59], [41, 48, 53, 57], [48, 55, 60, 64]];
      pads.forEach((chord, ci) => {
        chord.forEach((midi, vi) => {
          m.tone({ t: ci * 7 + vi * 0.15, dur: 7.5, midi, wave: 'sine', gain: 0.1, detune: 0.004, a: 2.5, r: 3, pan: (vi - 1.5) / 3 });
          m.tone({ t: ci * 7 + vi * 0.15, dur: 7.5, midi: midi + 12, wave: 'tri', gain: 0.03, a: 3, r: 3, pan: (1.5 - vi) / 3 });
        });
      });
      for (let i = 0; i < 24; i++) {
        m.tone({ t: 2 + i * 1.17, dur: 0.8, midi: [69, 72, 76, 81, 79][i % 5] + 12, wave: 'sine', gain: 0.05, a: 0.01, r: 0.6, pan: Math.sin(i) });
      }
      m.delay(0.62, 0.5, 0.5);
    },
  },
  {
    file: '02 - Tidal Memory.wav',
    tags: { title: 'Tidal Memory', artist: 'Moss & Signal', album: 'Low Orbit', genre: 'Lo-Fi', date: '2026', track: '2' },
    seconds: 28,
    render(m) {
      m.vinylNoise();
      const chords = [[57, 60, 64, 67], [55, 59, 62, 65], [53, 57, 60, 64], [55, 59, 62, 67]];
      seqSteps(m, 72, 8, (s, t, step) => {
        if (s % 8 === 0) {
          const ch = chords[Math.floor(s / 8) % 4];
          ch.forEach((midi, vi) => m.tone({ t: t + vi * 0.03, dur: step * 7, midi, wave: 'tri', gain: 0.11, a: 0.01, r: 0.9, pan: (vi - 1.5) / 4 }));
        }
        if (s % 8 === 0) m.kick({ t, gain: 0.55 });
        if (s % 8 === 5) m.kick({ t, gain: 0.4 });
        if (s % 8 === 4) m.snare({ t, gain: 0.2 });
        if (s % 2 === 1) m.hat({ t, gain: 0.04, pan: 0.3 });
        if (s % 4 === 2) m.tone({ t, dur: step * 3, midi: 33 + [0, -2, -4, -2][Math.floor(s / 8) % 4], wave: 'sine', gain: 0.28, a: 0.01, r: 0.3 });
      });
      m.delay(60 / 72 / 3, 0.3, 0.2);
    },
  },
  {
    file: '03 - Solar Bloom.wav',
    tags: { title: 'Solar Bloom', artist: 'Moss & Signal', album: 'Low Orbit', genre: 'Electronica', date: '2026', track: '3' },
    seconds: 27,
    render(m) {
      const arp = [57, 64, 69, 72, 76, 72, 69, 64];
      seqSteps(m, 100, 11, (s, t, step) => {
        m.tone({ t, dur: step * 0.8, midi: arp[s % 8] + (Math.floor(s / 32) % 2 ? -2 : 0), wave: 'tri', gain: 0.13, a: 0.003, r: 0.12, pan: ((s % 8) - 3.5) / 5 });
        if (s % 8 === 0) m.tone({ t, dur: step * 7, midi: 33 + (Math.floor(s / 32) % 2 ? -2 : 0), wave: 'sine', gain: 0.3, a: 0.02, r: 0.5 });
        if (s % 4 === 0 && s > 16) m.kick({ t, gain: 0.6 });
        if (s % 16 === 12) m.snare({ t, gain: 0.18 });
      });
      m.delay(60 / 100 * 0.75, 0.45, 0.4);
    },
  },
];

export async function generateDemoLibrary(dir) {
  for (const t of tracks) {
    const albumDir = path.join(dir, t.tags.artist, t.tags.album);
    mkdirSync(albumDir, { recursive: true });
    const mix = new Mix(t.seconds);
    t.render(mix);
    writeWav(path.join(albumDir, t.file), mix.master(), t.tags);
    console.log(`  ♫ composed ${t.tags.artist} — ${t.tags.title} (${t.seconds}s)`);
  }
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const dir = process.argv[2] || path.resolve('music');
  console.log('[demo] rendering demo library →', dir);
  await generateDemoLibrary(dir);
}
