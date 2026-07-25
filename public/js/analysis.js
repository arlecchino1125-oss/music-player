// LUMEN // audio mood analysis.
// One rAF loop reads the engine's AnalyserNode and distills the signal into a
// small set of perceptual channels — energy (intensity), bass, vocal presence
// (300–3400 Hz formant band), treble shimmer, spectral warmth, and a beat
// impulse. Everything is exported twice: as smoothed fields for the shader,
// and as CSS custom properties so the whole DOM can ride the music.
export class AudioMood extends EventTarget {
  constructor(engine) {
    super();
    this.engine = engine;
    this.freq = null;
    this.energyHist = [];
    this.lastBeatAt = 0;
    // smoothed perceptual channels, all 0..1
    this.energy = 0;
    this.bass = 0;
    this.vocal = 0;
    this.treble = 0;
    this.warmth = 0.5;
    this.beat = 0;
    requestAnimationFrame(() => this._tick());
  }

  _band(lo, hi, binHz) {
    const a = Math.max(1, Math.floor(lo / binHz));
    const b = Math.min(this.freq.length, Math.ceil(hi / binHz));
    let s = 0;
    for (let i = a; i < b; i++) s += this.freq[i];
    return b > a ? s / (b - a) / 255 : 0;
  }

  _tick() {
    requestAnimationFrame(() => this._tick());
    const an = this.engine.analyser;
    if (!an) return;
    if (!this.freq || this.freq.length !== an.frequencyBinCount) {
      this.freq = new Uint8Array(an.frequencyBinCount);
    }
    an.getByteFrequencyData(this.freq);
    const binHz = this.engine.ctx.sampleRate / an.fftSize;

    const bass = this._band(20, 140, binHz);
    const vocal = this._band(300, 3400, binHz);
    const treble = this._band(4000, 12000, binHz);
    const total = this._band(20, 14000, binHz);

    // spectral centroid → warmth (bass-heavy = warm 1, bright = cool 0)
    let num = 0, den = 0;
    for (let i = 1; i < this.freq.length; i++) { num += i * this.freq[i]; den += this.freq[i]; }
    const centroid = den ? (num / den) / (this.freq.length * 0.5) : 0.5;
    const warmthTarget = 1 - Math.min(1, centroid * 1.6);

    // asymmetric smoothing: fast attack, slow release — feels musical
    const chase = (cur, target, up = 0.30, down = 0.045) =>
      cur + (target - cur) * (target > cur ? up : down);
    this.energy = chase(this.energy, Math.min(1, total * 1.7));
    this.bass = chase(this.bass, Math.min(1, bass * 1.4));
    this.vocal = chase(this.vocal, Math.min(1, Math.max(0, vocal * 1.9 - bass * 0.4)));
    this.treble = chase(this.treble, Math.min(1, treble * 1.8));
    this.warmth = chase(this.warmth, warmthTarget, 0.02, 0.02);

    // beat: bass energy vs its rolling mean
    const lo = Math.max(1, Math.floor(20 / binHz)), hi = Math.max(lo + 1, Math.floor(130 / binHz));
    let e = 0;
    for (let i = lo; i < hi; i++) e += this.freq[i] * this.freq[i];
    e /= (hi - lo);
    this.energyHist.push(e);
    if (this.energyHist.length > 45) this.energyHist.shift();
    const avg = this.energyHist.reduce((a, b) => a + b, 0) / this.energyHist.length;
    const now = performance.now();
    if (e > avg * 1.38 && e > 900 && now - this.lastBeatAt > 220) {
      this.lastBeatAt = now;
      this.beat = 1;
      this.dispatchEvent(new CustomEvent('beat'));
    }
    this.beat *= 0.90;

    const s = document.documentElement.style;
    s.setProperty('--pulse', this.beat.toFixed(3));
    s.setProperty('--energy', this.energy.toFixed(3));
    s.setProperty('--vocal', this.vocal.toFixed(3));
    s.setProperty('--warmth', this.warmth.toFixed(3));
  }
}
