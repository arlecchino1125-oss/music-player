// PULSAR//OS // deck — the physical hardware layer.
// Cassette with tape-conserving reel packs you can scratch, spring-damped VU
// needles, a rotary volume knob, tilt parallax, and the CRT boot sequence.

// ---------- cassette -------------------------------------------------------
// Reel packs obey conservation of tape: pack AREA moves from supply to take-up,
// so radii follow r = sqrt(rMin² + k·(rMax² − rMin²)). Hub angular speed is
// v/r — small pack spins fast, fat pack crawls, exactly like real tape.
const R_MIN = 15, R_MAX = 33;
const CX_L = 82, CX_R = 218, CY = 50;

function reelSvg(g) {
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  g.appendChild(mk('circle', { class: 'hub', cx: 0, cy: 0, r: 11 }));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    g.appendChild(mk('line', {
      class: 'spoke',
      x1: Math.cos(a) * 4, y1: Math.sin(a) * 4,
      x2: Math.cos(a) * 9.5, y2: Math.sin(a) * 9.5,
    }));
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    g.appendChild(mk('circle', { class: 'tooth', cx: Math.cos(a) * 13.5, cy: Math.sin(a) * 13.5, r: 1.7 }));
  }
}

export class Cassette {
  constructor(engine) {
    this.engine = engine;
    this.rotL = 0;
    this.rotR = 0;
    this.progress = 0;
    this.reelL = document.getElementById('reelL');
    this.reelR = document.getElementById('reelR');
    this.packL = document.getElementById('packL');
    this.packR = document.getElementById('packR');
    this.tapePath = document.getElementById('tapePath');
    this.windowEl = document.querySelector('.tape-window');
    reelSvg(this.reelL);
    reelSvg(this.reelR);

    this.dragging = false;
    this.velEma = 0;
    this._last = null;
    const shell = document.getElementById('cassette');
    shell.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', () => this._up());
    window.addEventListener('pointercancel', () => this._up());

    let prev = performance.now();
    const tick = (now) => {
      const dt = (now - prev) / 1000; prev = now;
      const pos = engine.position();
      this.progress = pos.dur ? pos.t / pos.dur : 0;
      const rL = this._radius(1 - this.progress);
      const rR = this._radius(this.progress);
      if (!this.dragging) {
        const rate = engine.playing() ? (engine.deckA()?.audio.playbackRate || 1) : 0;
        // constant tape speed → deg/s = K / r
        const K = 4200 * rate;
        this.rotL += (K / rL) * dt;
        this.rotR += (K / rR) * dt;
      }
      this._render(rL, rR);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _radius(k) { return Math.sqrt(R_MIN * R_MIN + k * (R_MAX * R_MAX - R_MIN * R_MIN)); }

  _render(rL, rR) {
    this.packL.setAttribute('r', rL.toFixed(1));
    this.packR.setAttribute('r', rR.toFixed(1));
    this.reelL.setAttribute('transform', `translate(${CX_L} ${CY}) rotate(${(this.rotL % 360).toFixed(1)})`);
    this.reelR.setAttribute('transform', `translate(${CX_R} ${CY}) rotate(${(this.rotR % 360).toFixed(1)})`);
    // tape run: off the packs, down over the guide rollers, across the head gap
    this.tapePath.setAttribute('d',
      `M ${CX_L - 2} ${CY + rL} Q ${CX_L + 8} ${CY + rL + 12} 120 90 L 180 90 Q ${CX_R - 8} ${CY + rR + 12} ${CX_R + 2} ${CY + rR}`);
  }

  _center(e) {
    // nearest reel center in client space
    const r = this.windowEl.getBoundingClientRect();
    const sx = r.width / 300, sy = r.height / 110;
    const l = { x: r.left + CX_L * sx, y: r.top + CY * sy };
    const rr = { x: r.left + CX_R * sx, y: r.top + CY * sy };
    const dl = Math.hypot(e.clientX - l.x, e.clientY - l.y);
    const dr = Math.hypot(e.clientX - rr.x, e.clientY - rr.y);
    return dl < dr ? l : rr;
  }

  _angle(e) { return Math.atan2(e.clientY - this.c.y, e.clientX - this.c.x); }

  _down(e) {
    e.preventDefault();
    this.dragging = true;
    this.velEma = 0;
    this.c = this._center(e);
    this._last = { a: this._angle(e), t: performance.now() };
    this.engine.beginScratch();
  }

  _move(e) {
    if (!this.dragging) return;
    const a = this._angle(e);
    const t = performance.now();
    let d = a - this._last.a;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    const dt = Math.max(1, t - this._last.t) / 1000;
    const deg = d * 180 / Math.PI;
    this.rotL += deg; this.rotR += deg;
    const rps = (d / (2 * Math.PI)) / dt;
    this.velEma = this.velEma * 0.6 + rps * 0.4;
    this.engine.scratch(this.velEma);
    this._last = { a, t };
  }

  _up() {
    if (!this.dragging) return;
    this.dragging = false;
    this.engine.endScratch();
  }
}

// ---------- VU meters ------------------------------------------------------
export class VUMeter {
  constructor(svg, label) {
    this.svg = svg;
    this.angle = -48;
    this.vel = 0;
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, parent = svg) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      parent.appendChild(el);
      return el;
    };
    mk('rect', { x: 1, y: 1, width: 118, height: 64, rx: 7, fill: '#0d0c09', stroke: 'rgba(255,255,255,.09)' });
    mk('rect', { x: 5, y: 5, width: 110, height: 56, rx: 5, fill: 'url(#vuGrad)' });
    const defs = mk('defs', {});
    const grad = mk('linearGradient', { id: 'vuGrad', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    mk('stop', { offset: 0, 'stop-color': '#f0e6c8' }, grad);
    mk('stop', { offset: 1, 'stop-color': '#d8cba4' }, grad);
    // tick arc
    for (let i = 0; i <= 10; i++) {
      const a = (-48 + (i / 10) * 96) * Math.PI / 180;
      const hot = i >= 8;
      const r1 = 38, r2 = hot ? 31 : 33;
      mk('line', {
        x1: 60 + Math.sin(a) * r2, y1: 58 - Math.cos(a) * r2,
        x2: 60 + Math.sin(a) * r1, y2: 58 - Math.cos(a) * r1,
        stroke: hot ? '#c92222' : '#332f24', 'stroke-width': hot ? 2.4 : 1.4,
      });
    }
    mk('text', { x: 60, y: 30, 'text-anchor': 'middle', 'font-size': 9, 'font-family': 'inherit', fill: '#4a4436', 'font-weight': 700 }).textContent = 'VU';
    mk('text', { x: 12, y: 58, 'font-size': 8, fill: '#4a4436', 'font-weight': 700 }).textContent = label;
    this.peak = mk('circle', { cx: 106, cy: 54, r: 3.5, fill: '#3a1010' });
    this.needle = mk('line', { x1: 60, y1: 58, x2: 60, y2: 20, stroke: '#1c1811', 'stroke-width': 2, 'stroke-linecap': 'round' });
    mk('circle', { cx: 60, cy: 58, r: 4, fill: '#1c1811' });
  }

  update(level) {
    // ballistic needle: spring toward target with mass
    const target = -48 + Math.min(1, Math.pow(level * 1.9, 0.6)) * 96;
    this.vel += (target - this.angle) * 0.16;
    this.vel *= 0.80;
    this.angle += this.vel;
    this.needle.setAttribute('transform', `rotate(${this.angle.toFixed(1)} 60 58)`);
    this.peak.setAttribute('fill', this.angle > 30 ? '#ff3020' : '#3a1010');
    if (this.angle > 30) this.peak.setAttribute('filter', 'drop-shadow(0 0 3px #ff3020)');
    else this.peak.removeAttribute('filter');
  }
}

// ---------- rotary volume knob ---------------------------------------------
export class VolumeKnob {
  constructor(el, initial, onChange) {
    this.el = el;
    this.value = initial;
    this.onChange = onChange;
    this._apply();
    let startY = null, startVal = 0;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      startY = e.clientY; startVal = this.value;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (startY == null) return;
      this.set(startVal + (startY - e.clientY) / 150, e);
    });
    el.addEventListener('pointerup', () => { startY = null; this.onChange(this.value, null, true); });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.set(this.value - Math.sign(e.deltaY) * 0.05, e);
      this.onChange(this.value, null, true);
    }, { passive: false });
  }

  set(v, e = null) {
    this.value = Math.min(1, Math.max(0, v));
    this._apply();
    this.onChange(this.value, e, false);
  }

  _apply() {
    this.el.style.setProperty('--vol-arc', `${Math.round(this.value * 360)}deg`);
    this.el.querySelector('.knob-face').style.setProperty('--vol-rot', `${-135 + this.value * 270}deg`);
  }
}

// ---------- tilt parallax ---------------------------------------------------
export function tiltParallax(stage) {
  const root = document.documentElement.style;
  let tx = 0, ty = 0, cx = 0, cy = 0;
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    ty = ((e.clientX - r.left) / r.width - 0.5) * 10;   // rotateY from x
    tx = -((e.clientY - r.top) / r.height - 0.5) * 8;   // rotateX from y
  });
  stage.addEventListener('pointerleave', () => { tx = 0; ty = 0; });
  window.addEventListener('deviceorientation', (e) => {
    if (e.beta == null) return;
    tx = Math.max(-8, Math.min(8, (e.beta - 45) * -0.25));
    ty = Math.max(-10, Math.min(10, e.gamma * 0.35));
  });
  (function ease() {
    cx += (tx - cx) * 0.08;
    cy += (ty - cy) * 0.08;
    root.setProperty('--tilt-x', `${cx.toFixed(2)}deg`);
    root.setProperty('--tilt-y', `${cy.toFixed(2)}deg`);
    requestAnimationFrame(ease);
  })();
}

// ---------- boot sequence ---------------------------------------------------
export async function bootSequence() {
  const boot = document.getElementById('boot');
  const log = document.getElementById('bootLog');
  if (sessionStorage.getItem('pulsar-booted')) {
    boot.classList.add('off');
    return;
  }
  let stats = { tracks: '…', albums: '…', artists: '…' };
  try { stats = await (await fetch('/api/stats')).json(); } catch {}
  const lines = [
    ['PULSAR//OS v2.0 — AUDIO KERNEL', ''],
    ['> mounting /music ', 'OK'],
    [`> sqlite index · ${stats.tracks} tracks / ${stats.albums} albums / ${stats.artists} artists `, 'OK'],
    ['> dsp graph: decks→eq→hrtf→verb→comp ', 'OK'],
    ['> shader pipeline: webgl ', 'OK'],
    ['> READY.', ''],
  ];
  let dismissed = false;
  const done = new Promise((resolve) => {
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      sessionStorage.setItem('pulsar-booted', '1');
      boot.classList.add('off');
      resolve();
    };
    boot.addEventListener('pointerdown', dismiss);
    (async () => {
      for (const [text, ok] of lines) {
        if (dismissed) return;
        const row = document.createElement('span');
        log.appendChild(row);
        for (const ch of text) {
          if (dismissed) return;
          row.textContent += ch;
          await new Promise((r) => setTimeout(r, 6));
        }
        if (ok) {
          const okEl = document.createElement('span');
          okEl.className = 'ok';
          okEl.textContent = `[${ok}]`;
          log.appendChild(okEl);
        }
        log.appendChild(document.createTextNode('\n'));
        await new Promise((r) => setTimeout(r, 90));
      }
      setTimeout(dismiss, 2200);
    })();
  });
  return done;
}
