// PULSAR // visualizer.
// Reads the engine's AnalyserNode every frame. Three scenes — NEON BARS,
// ORBITAL RINGS, STARBURST particles — plus a bass-band beat detector whose
// pulse is exported to the DOM via the --beat CSS variable (vinyl glow,
// play-button flare, logo dot all ride the same heartbeat).

export const MODES = ['NEON BARS', 'ORBITAL RINGS', 'STARBURST'];

export class Visualizer {
  constructor(canvas, engine) {
    this.canvas = canvas;
    this.ctx2d = canvas.getContext('2d');
    this.engine = engine;
    this.mode = 0;
    this.freq = null;
    this.wave = null;
    this.particles = [];
    this.energyHist = [];
    this.beat = 0;
    this.lastBeatAt = 0;
    this.hue = 300;
    this._resize = this._resize.bind(this);
    window.addEventListener('resize', this._resize);
    this._resize();
    requestAnimationFrame(() => this._frame());
  }

  _resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = innerWidth; this.h = innerHeight;
  }

  cycleMode() { this.mode = (this.mode + 1) % MODES.length; return MODES[this.mode]; }

  _detectBeat(freq, binHz) {
    // Energy in ~20–130 Hz vs its rolling mean.
    const lo = Math.max(1, Math.floor(20 / binHz));
    const hi = Math.max(lo + 1, Math.floor(130 / binHz));
    let e = 0;
    for (let i = lo; i < hi; i++) e += freq[i] * freq[i];
    e /= (hi - lo);
    this.energyHist.push(e);
    if (this.energyHist.length > 45) this.energyHist.shift();
    const avg = this.energyHist.reduce((a, b) => a + b, 0) / this.energyHist.length;
    const now = performance.now();
    if (e > avg * 1.38 && e > 900 && now - this.lastBeatAt > 220) {
      this.lastBeatAt = now;
      this.beat = 1;
      this._spawnBurst();
    }
    this.beat *= 0.90; // decay
    document.documentElement.style.setProperty('--beat', this.beat.toFixed(3));
  }

  _spawnBurst() {
    if (this.mode !== 2 && this.particles.length > 60) return;
    const cx = this.w / 2, cy = this.h * 0.42;
    const n = this.mode === 2 ? 26 : 8;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 6;
      this.particles.push({
        x: cx, y: cy,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, size: 1.5 + Math.random() * 3,
        hue: this.hue + Math.random() * 80 - 40,
      });
    }
  }

  _frame() {
    requestAnimationFrame(() => this._frame());
    const g = this.ctx2d;
    g.clearRect(0, 0, this.w, this.h);

    const an = this.engine.analyser;
    if (!an) return;
    if (!this.freq || this.freq.length !== an.frequencyBinCount) {
      this.freq = new Uint8Array(an.frequencyBinCount);
      this.wave = new Uint8Array(an.fftSize);
    }
    an.getByteFrequencyData(this.freq);
    an.getByteTimeDomainData(this.wave);
    const binHz = this.engine.ctx.sampleRate / an.fftSize;
    this._detectBeat(this.freq, binHz);
    this.hue = (this.hue + 0.15) % 360;

    if (this.mode === 0) this._bars(g);
    else if (this.mode === 1) this._rings(g);
    this._particles(g);
  }

  // -- scene 1: mirrored neon spectrum skyline -------------------------------
  _bars(g) {
    const N = 56;
    const bw = this.w / N;
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < N; i++) {
      // log-ish bin mapping so bass doesn't hog the whole skyline
      const bin = Math.floor(Math.pow(i / N, 1.7) * this.freq.length * 0.72) + 1;
      const v = this.freq[bin] / 255;
      const bh = v * v * this.h * 0.34 + 2;
      const hue = (this.hue + i * 3.2) % 360;
      const x = i * bw + 1;
      const grad = g.createLinearGradient(0, this.h, 0, this.h - bh);
      grad.addColorStop(0, `hsla(${hue}, 95%, 60%, .85)`);
      grad.addColorStop(1, `hsla(${(hue + 60) % 360}, 95%, 70%, .05)`);
      g.fillStyle = grad;
      g.shadowColor = `hsla(${hue}, 95%, 60%, .9)`;
      g.shadowBlur = 12 + this.beat * 18;
      g.fillRect(x, this.h - bh, bw - 2, bh);
      // mirror ghost
      g.globalAlpha = 0.16;
      g.fillRect(x, this.h - bh * 1.6 - 12, bw - 2, bh * 0.5);
      g.globalAlpha = 1;
    }
    g.restore();
  }

  // -- scene 2: circular waveform + radial spectrum ring ---------------------
  _rings(g) {
    const cx = this.w / 2, cy = this.h * 0.42;
    const base = Math.min(this.w, this.h) * 0.30;
    g.save();
    g.globalCompositeOperation = 'lighter';

    // radial spectrum spikes
    const N = 90;
    for (let i = 0; i < N; i++) {
      const bin = Math.floor(Math.pow(i / N, 1.5) * this.freq.length * 0.6) + 1;
      const v = this.freq[bin] / 255;
      const a = (i / N) * Math.PI * 2 - Math.PI / 2;
      const r0 = base * (1 + this.beat * 0.06);
      const r1 = r0 + v * v * base * 0.85;
      const hue = (this.hue + i * 4) % 360;
      g.strokeStyle = `hsla(${hue}, 95%, 62%, .75)`;
      g.lineWidth = 3;
      g.shadowColor = `hsla(${hue}, 95%, 62%, .9)`;
      g.shadowBlur = 10;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      g.stroke();
    }

    // oscilloscope halo
    g.beginPath();
    const M = 180;
    for (let i = 0; i <= M; i++) {
      const a = (i / M) * Math.PI * 2 - Math.PI / 2;
      const s = (this.wave[Math.floor(i / M * (this.wave.length - 1))] - 128) / 128;
      const r = base * 0.82 + s * 30 * (0.5 + this.beat);
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
    g.strokeStyle = `hsla(${(this.hue + 180) % 360}, 90%, 70%, .8)`;
    g.lineWidth = 1.6;
    g.shadowColor = `hsla(${(this.hue + 180) % 360}, 90%, 70%, 1)`;
    g.shadowBlur = 16;
    g.stroke();
    g.restore();
  }

  // -- scene 3 layer: beat-triggered particle bursts (always simulated) ------
  _particles(g) {
    if (!this.particles.length) return;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const drag = 0.985;
    this.particles = this.particles.filter((p) => p.life > 0.03);
    for (const p of this.particles) {
      p.x += p.vx; p.y += p.vy;
      p.vx *= drag; p.vy = p.vy * drag + 0.02;
      p.life *= this.mode === 2 ? 0.975 : 0.94;
      g.fillStyle = `hsla(${p.hue}, 95%, 65%, ${p.life})`;
      g.shadowColor = `hsla(${p.hue}, 95%, 65%, ${p.life})`;
      g.shadowBlur = 8;
      g.beginPath();
      g.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
}
