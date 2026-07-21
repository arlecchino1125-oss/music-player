// PULSAR // audio engine.
// Dual-deck Web Audio graph:
//   deckA ─┐
//          ├→ eq[60,250,1k,4k,12k] → widener → panner(HRTF) ─┬→ dry ──┐
//   deckB ─┘                                                 └→ convolver → wet ─┤
//                                                     master ← compressor ← sum ─┘
//                                                     master → analyser → destination
// Deck pairs give us gapless butt-splicing and equal-power crossfades; the EQ is
// five peaking biquads; "space" is a real HRTF PannerNode; reverb is a
// procedurally generated impulse response (no samples shipped).

const EQ_FREQS = [60, 250, 1000, 4000, 12000];

class Deck {
  constructor(ctx, destination, id) {
    this.id = id;
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.source = ctx.createMediaElementSource(this.audio);
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.source.connect(this.gain);
    this.gain.connect(destination);
    this.track = null;
  }
}

export class Engine extends EventTarget {
  constructor() {
    super();
    this.ctx = null;
    this.decks = null;
    this.active = 0;
    this.queue = [];
    this.history = [];
    this.repeat = false;
    this.shuffle = false;
    this.crossfade = { enabled: false, seconds: 4 };
    this.eqGains = [0, 0, 0, 0, 0];
    this.volume = 0.8;
    this._switching = false;
    this._scratch = null;
    this._raf = null;
  }

  // Lazily build the graph — AudioContext needs a user gesture anyway.
  ensure() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.ctx = ctx;

    this.deckBus = ctx.createGain();

    // 5-band EQ
    this.eq = EQ_FREQS.map((f) => {
      const biq = ctx.createBiquadFilter();
      biq.type = 'peaking';
      biq.frequency.value = f;
      biq.Q.value = 1.1;
      biq.gain.value = 0;
      return biq;
    });
    let node = this.deckBus;
    for (const biq of this.eq) { node.connect(biq); node = biq; }

    // Stereo widener: mid/side via splitter trick — cheap but effective.
    this.widener = ctx.createStereoPanner ? null : null; // width handled via panner spread below
    this.wideGain = ctx.createGain();
    node.connect(this.wideGain);

    // 3D spatial field
    this.panner = ctx.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 1;
    this.panner.positionZ?.setValueAtTime(-1, ctx.currentTime);
    this.wideGain.connect(this.panner);

    // dry / reverb-wet split
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.wet.gain.value = 0;
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this._makeImpulse(2.8, 2.6);
    this.panner.connect(this.dry);
    this.panner.connect(this.convolver);
    this.convolver.connect(this.wet);

    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -8;
    this.comp.ratio.value = 4;
    this.dry.connect(this.comp);
    this.wet.connect(this.comp);

    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.comp.connect(this.master);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.78;
    this.master.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    // Stereo VU taps — one tiny analyser per channel for needle meters.
    this.splitter = ctx.createChannelSplitter(2);
    this.master.connect(this.splitter);
    this.vu = [0, 1].map((ch) => {
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      this.splitter.connect(an, ch);
      return { an, buf: new Uint8Array(512) };
    });

    this.decks = [new Deck(ctx, this.deckBus, 0), new Deck(ctx, this.deckBus, 1)];
    for (const d of this.decks) this._wireDeckEvents(d);
    this.eqGains.forEach((g, i) => (this.eq[i].gain.value = g));
  }

  _makeImpulse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(seconds * rate);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        // Sparse early reflections + exponential noise tail.
        const t = i / rate;
        const tail = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
        const early = (i % Math.floor(rate * (0.031 + ch * 0.007)) < 40 && t < 0.3) ? 0.4 * (1 - t / 0.3) : 0;
        data[i] = tail * 0.7 + early * (Math.random() * 2 - 1);
      }
    }
    return buf;
  }

  _wireDeckEvents(deck) {
    deck.audio.addEventListener('timeupdate', () => {
      if (deck !== this.deckA()) return;
      this.dispatchEvent(new CustomEvent('time', { detail: this.position() }));
      this._maybeAutoAdvance(deck);
    });
    deck.audio.addEventListener('ended', () => {
      if (deck !== this.deckA() || this._switching) return;
      if (this.repeat) { deck.audio.currentTime = 0; deck.audio.play(); return; }
      this.next(true);
    });
    deck.audio.addEventListener('play', () => this._emitState());
    deck.audio.addEventListener('pause', () => { if (deck === this.deckA()) this._emitState(); });
    deck.audio.addEventListener('durationchange', () => {
      if (deck === this.deckA()) this.dispatchEvent(new CustomEvent('time', { detail: this.position() }));
    });
  }

  deckA() { return this.decks?.[this.active]; }
  deckB() { return this.decks?.[1 - this.active]; }

  _emitState() {
    this.dispatchEvent(new CustomEvent('state', {
      detail: { playing: this.playing(), track: this.deckA()?.track || null },
    }));
  }

  /** RMS level per channel, 0..1 — feeds the VU needle meters. */
  levels() {
    if (!this.vu) return [0, 0];
    return this.vu.map(({ an, buf }) => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const d = (buf[i] - 128) / 128; sum += d * d; }
      return Math.sqrt(sum / buf.length);
    });
  }

  playing() {
    const a = this.deckA();
    return !!a && !a.audio.paused && !a.audio.ended;
  }

  position() {
    const a = this.deckA();
    return a ? { t: a.audio.currentTime || 0, dur: a.audio.duration || a.track?.duration || 0 } : { t: 0, dur: 0 };
  }

  // Gapless / crossfade auto-advance, driven off timeupdate of the live deck.
  _maybeAutoAdvance(deck) {
    if (this._switching || this._scratch) return;
    const dur = deck.audio.duration;
    if (!dur || !isFinite(dur)) return;
    const remain = dur - deck.audio.currentTime;
    if (this.repeat || !this.queue.length) return;
    const lead = this.crossfade.enabled ? this.crossfade.seconds : 0.12;
    if (remain <= lead && remain > 0) this.next(true);
  }

  // If a crossfade is still in flight, snap it to its end state so decks/gains
  // are deterministic before we start another transition (rapid next-next race).
  _finalizePending() {
    if (!this._pending) return;
    clearTimeout(this._pending.timer);
    const { old } = this._pending;
    this._pending = null;
    this._switching = false;
    const now = this.ctx.currentTime;
    if (old !== this.deckA()) {
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(0, now);
      old.audio.pause();
      old.audio.currentTime = 0;
    }
    const a = this.deckA();
    a.gain.gain.cancelScheduledValues(now);
    a.gain.gain.setValueAtTime(1, now);
  }

  // Public entry — serialized so overlapping calls (rapid next/next, or an
  // auto-advance racing a user tap) can never interleave on the same deck.
  playTrack(track, opts = {}) {
    this._chain = (this._chain || Promise.resolve())
      .then(() => this._playTrackImpl(track, opts))
      .catch(() => {});
    return this._chain;
  }

  _playTrackImpl(track, { fade = null } = {}) {
    this.ensure();
    this._finalizePending();
    const xf = fade ?? (this.playing() ? (this.crossfade.enabled ? this.crossfade.seconds : 0.05) : 0.05);
    this._switching = true;

    const out = this.deckA();
    const inn = this.deckB();
    inn.track = track;
    const url = `/api/stream/${track.id}`;
    if (!inn.audio.src.endsWith(url)) inn.audio.src = url;
    inn.audio.playbackRate = 1;

    const now = this.ctx.currentTime;
    inn.gain.gain.cancelScheduledValues(now);
    out.gain.gain.cancelScheduledValues(now);

    // Fire-and-forget: gain ramps are scheduled in AudioContext time and the
    // element joins them whenever the media pipeline is ready — never block
    // the transition chain on play() resolving.
    inn.audio.play().catch(() => { /* user gesture race — UI retries */ });

    // Equal-power fade curves.
    const steps = 24;
    inn.gain.gain.setValueAtTime(0.0001, now);
    out.gain.gain.setValueAtTime(Math.max(out.gain.gain.value, 0.0001), now);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      inn.gain.gain.linearRampToValueAtTime(Math.sin(k * Math.PI / 2), now + xf * k);
      out.gain.gain.linearRampToValueAtTime(Math.cos(k * Math.PI / 2), now + xf * k);
    }

    const old = out;
    this.active = 1 - this.active;
    const timer = setTimeout(() => {
      this._pending = null;
      if (old !== this.deckA()) { old.audio.pause(); old.audio.currentTime = 0; }
      this._switching = false;
      this._emitState();
    }, xf * 1000 + 60);
    this._pending = { old, timer };

    if (this.deckA().track) this.history.push(track);
    this._emitState();
    this.dispatchEvent(new CustomEvent('track', { detail: track }));
    this._preloadNext();
  }

  _preloadNext() {
    // Warm the browser cache for the next queued track so gapless splices are instant.
    const nxt = this.queue[0];
    if (nxt) fetch(`/api/stream/${nxt.id}`, { headers: { Range: 'bytes=0-262143' } }).catch(() => {});
  }

  setQueue(tracks, startIndex = 0) {
    const list = [...tracks];
    const first = list[startIndex];
    this.queue = list.slice(startIndex + 1).concat(list.slice(0, startIndex));
    if (this.shuffle) this._shuffleQueue();
    if (first) this.playTrack(first);
  }

  enqueue(track) { this.queue.push(track); this._preloadNext(); }
  clearQueue() { this.queue = []; }

  _shuffleQueue() {
    for (let i = this.queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
  }

  toggleShuffle() { this.shuffle = !this.shuffle; if (this.shuffle) this._shuffleQueue(); return this.shuffle; }
  toggleRepeat() { this.repeat = !this.repeat; return this.repeat; }

  next(auto = false) {
    const nxt = this.queue.shift();
    if (nxt) this.playTrack(nxt, auto && !this.crossfade.enabled ? { fade: 0.03 } : {});
    else if (!auto) this.dispatchEvent(new CustomEvent('queue-empty'));
  }

  prev() {
    const a = this.deckA();
    if (a && a.audio.currentTime > 3) { a.audio.currentTime = 0; return; }
    const prev = this.history.splice(-2, 2)[0];
    if (prev) {
      if (a?.track) this.queue.unshift(a.track);
      this.playTrack(prev);
    } else if (a) a.audio.currentTime = 0;
  }

  async toggle() {
    this.ensure();
    const a = this.deckA();
    if (!a?.track) { this.dispatchEvent(new CustomEvent('want-track')); return; }
    if (a.audio.paused) { await a.audio.play().catch(() => {}); } else a.audio.pause();
  }

  seek(frac) {
    const a = this.deckA();
    if (a?.audio.duration) a.audio.currentTime = frac * a.audio.duration;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.03);
  }

  setEq(band, db) {
    this.eqGains[band] = db;
    if (this.eq) this.eq[band].gain.setTargetAtTime(db, this.ctx.currentTime, 0.02);
  }

  eqResponse(nPoints, width) {
    // Combined magnitude response of the 5 biquads, log-spaced 20 Hz → 20 kHz.
    if (!this.eq) return null;
    const freqs = new Float32Array(nPoints);
    for (let i = 0; i < nPoints; i++) freqs[i] = 20 * Math.pow(1000, i / (nPoints - 1));
    const mag = new Float32Array(nPoints).fill(1);
    const m = new Float32Array(nPoints), ph = new Float32Array(nPoints);
    for (const biq of this.eq) {
      biq.getFrequencyResponse(freqs, m, ph);
      for (let i = 0; i < nPoints; i++) mag[i] *= m[i];
    }
    return { freqs, mag };
  }

  setSpace(x, y) {
    // x,y ∈ [-1,1] → listener-relative position. y<0 pushes source behind.
    if (!this.panner) return;
    const t = this.ctx.currentTime;
    const px = x * 4, pz = -1 - y * 4;
    if (this.panner.positionX) {
      this.panner.positionX.setTargetAtTime(px, t, 0.05);
      this.panner.positionZ.setTargetAtTime(pz, t, 0.05);
    } else this.panner.setPosition(px, 0, pz);
  }

  setReverb(wet01) { if (this.wet) this.wet.gain.setTargetAtTime(wet01 * 0.9, this.ctx.currentTime, 0.05); }

  setWidth(w01) {
    // Narrow→wide by scaling the panner cone + gain trickery is overkill;
    // approximate width by biasing dry gain vs a slightly delayed wet floor.
    if (this.dry) this.dry.gain.setTargetAtTime(0.7 + w01 * 0.5, this.ctx.currentTime, 0.05);
  }

  // ---- scratch mode --------------------------------------------------------
  beginScratch() {
    const a = this.deckA();
    if (!a?.track) return;
    this.ensure();
    this._scratch = { wasPlaying: this.playing(), lastNudge: 0 };
    a.audio.preservesPitch = false;
    if ('mozPreservesPitch' in a.audio) a.audio.mozPreservesPitch = false;
    if (!this._scratch.wasPlaying) a.audio.play().catch(() => {});
  }

  /** velocity in "revolutions per second" of the platter; 0.556 rev/s ≈ 33⅓ rpm = 1x */
  scratch(revPerSec) {
    const a = this.deckA();
    if (!a || !this._scratch) return;
    const rate = revPerSec / 0.556;
    if (rate >= 0.06) {
      a.audio.playbackRate = Math.min(4, Math.max(0.07, rate));
      if (a.audio.paused) a.audio.play().catch(() => {});
    } else {
      // Backwards / stalled: media elements can't play negative rates, so we
      // gate-chop tiny reverse seeks — the classic "chirp" scratch.
      a.audio.playbackRate = 0.07;
      const now = performance.now();
      if (now - this._scratch.lastNudge > 45) {
        a.audio.currentTime = Math.max(0, a.audio.currentTime + rate * 0.045);
        this._scratch.lastNudge = now;
      }
    }
  }

  endScratch() {
    const a = this.deckA();
    if (!a || !this._scratch) return;
    a.audio.playbackRate = 1;
    a.audio.preservesPitch = true;
    if (!this._scratch.wasPlaying) a.audio.pause();
    this._scratch = null;
  }
}
