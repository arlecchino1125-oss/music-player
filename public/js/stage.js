// LUMEN // stage — the tactile layer.
// Artwork card with drag/flick spring physics + specular tilt, scrub-anywhere
// gesture, long-press focus mode, right-edge volume light, ember particles.

// ---------- artwork card physics -------------------------------------------
// Drag the card: it follows with rotation; release past the threshold and it
// flies off (→ next / prev), otherwise a critically-damped spring returns it.
export class ArtCard {
  constructor(cardEl, mood, { onFlick }) {
    this.el = cardEl;
    this.mood = mood;
    this.onFlick = onFlick;
    this.x = 0; this.vx = 0;
    this.tiltX = 0; this.tiltY = 0;      // pointer-follow tilt targets
    this._ctx = 0; this._cty = 0;        // eased tilt
    this.dragging = false;
    this.flying = 0;                     // -1 | 0 | 1 while flying out
    this._last = null;

    cardEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      this.dragging = true;
      this.vx = 0;
      this._last = { x: e.clientX, t: performance.now(), sx: e.clientX - this.x };
      cardEl.setPointerCapture(e.pointerId);
    });
    cardEl.addEventListener('pointermove', (e) => {
      if (this.dragging) {
        const now = performance.now();
        const nx = e.clientX - this._last.sx;
        const dt = Math.max(1, now - this._last.t);
        this.vx = this.vx * 0.5 + ((nx - this.x) / dt) * 1000 * 0.5;
        this.x = nx;
        this._last.x = e.clientX; this._last.t = now;
      }
    });
    const release = () => {
      if (!this.dragging) return;
      this.dragging = false;
      if (Math.abs(this.x) > 90 || Math.abs(this.vx) > 650) {
        this._fly(Math.sign(this.x || this.vx));
      }
    };
    cardEl.addEventListener('pointerup', release);
    cardEl.addEventListener('pointercancel', release);

    let prev = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
      if (!this.dragging && !this.flying) {
        // spring return (stiffness / damping tuned critically)
        const k = 170, d = 22;
        this.vx += (-this.x * k - this.vx * d) * dt;
        this.x += this.vx * dt;
        if (Math.abs(this.x) < 0.2 && Math.abs(this.vx) < 2) { this.x = 0; this.vx = 0; }
      } else if (this.flying) {
        this.vx += this.flying * 2600 * dt;
        this.x += this.vx * dt;
      }
      this._ctx += (this.tiltX - this._ctx) * 0.07;
      this._cty += (this.tiltY - this._cty) * 0.07;
      const pulse = 1 + this.mood.beat * 0.014;
      const rotY = this._cty + this.x * 0.07;
      const rotZ = this.x * 0.015;
      this.el.style.transform =
        `translateX(${this.x.toFixed(1)}px) rotateX(${this._ctx.toFixed(2)}deg) ` +
        `rotateY(${rotY.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg) scale(${pulse.toFixed(4)})`;
      this.el.style.setProperty('--shx', `${(50 - this._cty * 4).toFixed(1)}%`);
      this.el.style.setProperty('--shy', `${(50 + this._ctx * 4).toFixed(1)}%`);
      const fade = Math.min(1, Math.abs(this.x) / (innerWidth * 0.6));
      this.el.style.opacity = (1 - fade * 0.9).toFixed(2);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _fly(dir) {
    this.flying = dir;
    this.vx = dir * Math.max(Math.abs(this.vx), 900);
    this.onFlick(dir);   // dir -1 = flung left = next; +1 = prev
    setTimeout(() => this.enterFrom(-dir), 260);
  }

  /** new artwork slides in from the opposite side with a spring */
  enterFrom(dir) {
    this.flying = 0;
    this.x = dir * innerWidth * 0.55;
    this.vx = -dir * 900;
  }

  setTilt(rx, ry) { this.tiltX = rx; this.tiltY = ry; }
}

// ---------- stage gestures ---------------------------------------------------
// Background surface: horizontal drag scrubs, double-tap toggles play,
// swipe up opens the queue, long-press enters focus mode.
export function stageGestures(stage, engine, { onQueue, onFocus, hud }) {
  let start = null, mode = null, baseT = 0, lastTap = 0, pressTimer = null;
  let lastSeek = 0;

  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#artCard, button, .seek-bar, #volStrip, select, input')) return;
    start = { x: e.clientX, y: e.clientY, t: performance.now() };
    mode = null;
    const pos = engine.position();
    baseT = pos.t;
    pressTimer = setTimeout(() => { if (start && !mode) { onFocus(); start = null; } }, 550);
  });

  stage.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!mode && Math.hypot(dx, dy) > 12) {
      mode = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'scrub' : 'v';
      clearTimeout(pressTimer);
    }
    if (mode === 'scrub') {
      const pos = engine.position();
      if (!pos.dur) return;
      const delta = (dx / stage.clientWidth) * pos.dur;
      const target = Math.min(pos.dur, Math.max(0, baseT + delta));
      hud(`${delta >= 0 ? '+' : '−'}${fmt(Math.abs(delta))}  ·  ${fmt(target)}`);
      if (performance.now() - lastSeek > 90) {
        lastSeek = performance.now();
        engine.seek(target / pos.dur);
      }
    }
  });

  stage.addEventListener('pointerup', (e) => {
    clearTimeout(pressTimer);
    if (!start) { hud(null); return; }
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    const dt = performance.now() - start.t;
    const wasMode = mode;
    start = null; mode = null;
    hud(null);
    if (wasMode === 'scrub') return;
    if (wasMode === 'v' && dt < 450 && dy < -70) { onQueue(); return; }
    if (dt < 250 && Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      const now = performance.now();
      if (now - lastTap < 320) { engine.toggle(); lastTap = 0; } else lastTap = now;
    }
  });

  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

// ---------- pointer tilt (parallax light) ------------------------------------
export function pointerTilt(stage, card) {
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    card.setTilt(
      -((e.clientY - r.top) / r.height - 0.5) * 7,
      ((e.clientX - r.left) / r.width - 0.5) * 9,
    );
  });
  stage.addEventListener('pointerleave', () => card.setTilt(0, 0));
  window.addEventListener('deviceorientation', (e) => {
    if (e.beta == null) return;
    card.setTilt(
      Math.max(-7, Math.min(7, (e.beta - 45) * -0.22)),
      Math.max(-9, Math.min(9, e.gamma * 0.3)),
    );
  });
}

// ---------- right-edge volume light ------------------------------------------
export function volumeStrip(strip, engine, initial, { hud, onCommit }) {
  const dot = strip.querySelector('.vol-dot');
  const fill = strip.querySelector('.vol-glow');
  const apply = (v) => {
    dot.style.top = `${(1 - v) * 100}%`;
    fill.style.height = `${v * 100}%`;
  };
  apply(initial);
  let active = false;
  const set = (e) => {
    const r = strip.getBoundingClientRect();
    const v = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
    engine.ensure();
    engine.setVolume(v);
    apply(v);
    hud(`vol ${Math.round(v * 100)}%`);
  };
  strip.addEventListener('pointerdown', (e) => { active = true; strip.setPointerCapture(e.pointerId); set(e); });
  strip.addEventListener('pointermove', (e) => active && set(e));
  strip.addEventListener('pointerup', () => { active = false; hud(null); onCommit(engine.volume); });
  window.addEventListener('wheel', (e) => {
    if (e.target.closest('.sheet, input, select')) return;
    engine.ensure();
    const v = Math.min(1, Math.max(0, engine.volume - Math.sign(e.deltaY) * 0.04));
    engine.setVolume(v);
    apply(v);
    hud(`vol ${Math.round(v * 100)}%`, true);
    onCommit(v);
  }, { passive: true });
  return { apply };
}

// ---------- ember particles --------------------------------------------------
// Fine palette-tinted motes that drift upward; population follows energy,
// beats loose a soft burst. Deliberately sparse — luxury, not fireworks.
export class Embers {
  constructor(canvas, mood) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.mood = mood;
    this.ps = [];
    mood.addEventListener('beat', () => this._burst());
    this._resize = this._resize.bind(this);
    window.addEventListener('resize', this._resize);
    this._resize();
    requestAnimationFrame(() => this._frame());
  }

  _resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _rgb() {
    const cs = getComputedStyle(document.documentElement);
    return [cs.getPropertyValue('--acc-rgb').trim() || '150,150,255',
            cs.getPropertyValue('--acc2-rgb').trim() || '255,170,120'];
  }

  _spawn(burst = false) {
    const [a, b] = this._rgb();
    this.ps.push({
      x: Math.random() * innerWidth,
      y: innerHeight * (burst ? 0.35 + Math.random() * 0.3 : 1.02),
      vx: (Math.random() - 0.5) * (burst ? 30 : 6),
      vy: burst ? -(20 + Math.random() * 50) : -(8 + Math.random() * 16),
      r: 0.7 + Math.random() * 1.7,
      life: 1,
      decay: burst ? 0.006 : 0.0025,
      c: Math.random() < 0.6 ? a : b,
      sway: Math.random() * Math.PI * 2,
    });
  }

  _burst() {
    if (this.ps.length > 110) return;
    const n = 5 + Math.round(this.mood.energy * 7);
    for (let i = 0; i < n; i++) this._spawn(true);
  }

  _frame() {
    requestAnimationFrame(() => this._frame());
    const g = this.g;
    g.clearRect(0, 0, innerWidth, innerHeight);
    // ambient population rides energy
    if (this.ps.length < 24 + this.mood.energy * 50 && Math.random() < 0.4) this._spawn();
    g.globalCompositeOperation = 'lighter';
    this.ps = this.ps.filter((p) => p.life > 0.02 && p.y > -20);
    const t = performance.now() / 1000;
    for (const p of this.ps) {
      p.sway += 0.01;
      p.x += p.vx * 0.016 + Math.sin(t + p.sway) * 0.25;
      p.y += p.vy * 0.016;
      p.vy *= 0.999;
      p.life -= p.decay;
      const a = p.life * 0.55;
      g.fillStyle = `rgba(${p.c},${a.toFixed(3)})`;
      g.shadowColor = `rgba(${p.c},${(a * 0.9).toFixed(3)})`;
      g.shadowBlur = 6;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fill();
    }
    g.shadowBlur = 0;
    g.globalCompositeOperation = 'source-over';
  }
}
