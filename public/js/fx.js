// PULSAR // fx — the tactile layer.
// Vinyl platter physics (spin + scratch), the liquid-morph play blob,
// procedural album art for tracks without embedded covers, volume sparks.

// ---------- vinyl platter --------------------------------------------------
// Spins at 33⅓ rpm scaled by real playbackRate; dragging takes over rotation
// 1:1 and feeds angular velocity into the engine's scratch API.
export class Vinyl {
  constructor(el, engine) {
    this.el = el;
    this.engine = engine;
    this.rot = 0;               // degrees
    this.dragging = false;
    this.velEma = 0;            // rev/sec, smoothed
    this._last = null;
    el.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', () => this._up());
    window.addEventListener('pointercancel', () => this._up());
    let prev = performance.now();
    const tick = (now) => {
      const dt = (now - prev) / 1000; prev = now;
      if (!this.dragging) {
        const rate = engine.playing() ? (engine.deckA()?.audio.playbackRate || 1) : 0;
        // 33⅓ rpm = 200 deg/s
        this.rot += 200 * rate * dt;
      }
      document.documentElement.style.setProperty('--rot', `${this.rot % 360}deg`);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _angle(e) {
    const r = this.el.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  }

  _down(e) {
    e.preventDefault();
    this.dragging = true;
    this.velEma = 0;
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
    this.rot += d * 180 / Math.PI;
    const rps = (d / (2 * Math.PI)) / dt;      // revolutions per second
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

// ---------- liquid morph play button ---------------------------------------
// Blob outline wobbles continuously via layered sines; the inner glyph morphs
// between play-triangle and pause-bars by interpolating matched path samples.
export class MorphButton {
  constructor(blobPath, glyphPath) {
    this.blob = blobPath;
    this.glyph = glyphPath;
    this.state = 0;             // 0 = paused (show play), 1 = playing (show pause)
    this.k = 0;                 // morph progress
    this.t = 0;
    const frame = () => {
      this.t += 0.016;
      this.k += ((this.state ? 1 : 0) - this.k) * 0.14;
      this._draw();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  setPlaying(playing) { this.state = playing ? 1 : 0; }

  _draw() {
    // Wobbly blob: radius modulated by 3 slow sines + beat.
    const beat = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--beat')) || 0;
    const cx = 60, cy = 60, R = 44 + beat * 5;
    const pts = [];
    const N = 22;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const r = R
        + Math.sin(a * 3 + this.t * 1.8) * 3.4
        + Math.sin(a * 5 - this.t * 2.6) * 2.2
        + Math.sin(a * 2 + this.t * 1.1) * 2.8;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < N; i++) {
      const p1 = pts[(i + 1) % N];
      const p0 = pts[i];
      const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
      d += ` Q${p0[0].toFixed(1)},${p0[1].toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`;
    }
    this.blob.setAttribute('d', d + 'Z');

    // Glyph morph: sample both shapes at matching parameter positions.
    const k = this.k;
    const play = [[47, 40], [47, 80], [82, 60], [47, 40]];
    // pause as two bars traced as one path visit (matched point count)
    const lerp = (a, b) => a + (b - a) * k;
    const bar = (x0, x1) => [[x0, 42], [x0, 78], [x1, 78], [x1, 42]];
    const [b1, b2] = [bar(44, 54), bar(66, 76)];
    if (k < 0.02) {
      this.glyph.setAttribute('d', `M${play.map((p) => p.join(',')).join('L')}Z`);
    } else if (k > 0.98) {
      this.glyph.setAttribute('d',
        `M${b1.map((p) => p.join(',')).join('L')}Z M${b2.map((p) => p.join(',')).join('L')}Z`);
    } else {
      // transitional: triangle splits — approximate by scaling bars out of the triangle centroid
      const tri = [[lerp(47, 44), lerp(40, 42)], [lerp(47, 44), lerp(80, 78)], [lerp(82, 54), lerp(60, 78)], [lerp(82, 54), lerp(60, 42)]];
      const tri2 = [[lerp(64, 66), lerp(50, 42)], [lerp(64, 66), lerp(70, 78)], [lerp(82, 76), lerp(60, 78)], [lerp(82, 76), lerp(60, 42)]];
      this.glyph.setAttribute('d',
        `M${tri.map((p) => p.map((n) => n.toFixed(1)).join(',')).join('L')}Z` +
        ` M${tri2.map((p) => p.map((n) => n.toFixed(1)).join(',')).join('L')}Z`);
    }
  }
}

// ---------- procedural album art -------------------------------------------
// Deterministic per-album generative covers: seeded gradient nebula + orbits.
const artCache = new Map();
export function coverFor(track) {
  if (track.art_id) return `/api/art/${track.art_id}`;
  const key = `${track.album || track.artist || track.title || '?'}`;
  if (artCache.has(key)) return artCache.get(key);
  let h = 2166136261;
  for (const c of key) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  const c = document.createElement('canvas');
  c.width = c.height = 240;
  const g = c.getContext('2d');
  const hue = Math.floor(rnd() * 360);
  const grad = g.createLinearGradient(0, 0, 240, 240);
  grad.addColorStop(0, `hsl(${hue}, 65%, 16%)`);
  grad.addColorStop(1, `hsl(${(hue + 90) % 360}, 70%, 10%)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 240, 240);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 5; i++) {
    const x = rnd() * 240, y = rnd() * 240, r = 40 + rnd() * 90;
    const neb = g.createRadialGradient(x, y, 0, x, y, r);
    neb.addColorStop(0, `hsla(${(hue + i * 40) % 360}, 90%, 60%, .5)`);
    neb.addColorStop(1, 'transparent');
    g.fillStyle = neb;
    g.fillRect(0, 0, 240, 240);
  }
  for (let i = 0; i < 3; i++) {
    g.strokeStyle = `hsla(${(hue + 180) % 360}, 90%, 75%, ${0.25 + rnd() * 0.3})`;
    g.lineWidth = 1 + rnd() * 1.5;
    g.beginPath();
    g.ellipse(120, 120, 30 + i * 32 + rnd() * 14, (30 + i * 32) * (0.4 + rnd() * 0.4), rnd() * Math.PI, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `hsla(0, 0%, 100%, ${rnd() * 0.8})`;
    g.fillRect(rnd() * 240, rnd() * 240, 1.2, 1.2);
  }
  const url = c.toDataURL('image/png');
  artCache.set(key, url);
  return url;
}

// ---------- volume sparks --------------------------------------------------
export function sparkAt(x, y, color = 'var(--cyan)') {
  for (let i = 0; i < 5; i++) {
    const s = document.createElement('div');
    s.className = 'vol-spark';
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    if (color !== 'var(--cyan)') { s.style.background = color; s.style.boxShadow = `0 0 6px ${color}`; }
    document.body.appendChild(s);
    const a = Math.random() * Math.PI * 2, d = 14 + Math.random() * 26;
    s.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 10}px) scale(.2)`, opacity: 0 },
    ], { duration: 400 + Math.random() * 250, easing: 'cubic-bezier(.2,.8,.3,1)' })
      .onfinish = () => s.remove();
  }
}

// ---------- toast ----------------------------------------------------------
let toastTimer = null;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}
