// LUMEN // fx — shared visual utilities.
// Procedural fallback artwork (soft aura orbs, seeded per album), spark
// accents, and the HUD toast.

const artCache = new Map();
export function coverFor(track) {
  if (track.art_id) return `/api/art/${track.art_id}`;
  const key = `${track.album || track.artist || track.title || '?'}`;
  if (artCache.has(key)) return artCache.get(key);
  let h = 2166136261;
  for (const c of key) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  const S = 320;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const hue = Math.floor(rnd() * 360);
  // deep base
  const base = g.createLinearGradient(0, 0, S, S);
  base.addColorStop(0, `hsl(${hue}, 30%, 8%)`);
  base.addColorStop(1, `hsl(${(hue + 40) % 360}, 35%, 5%)`);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  // luminous aura orbs — analogous hues, soft-light layering
  g.globalCompositeOperation = 'lighter';
  const orbs = 3 + Math.floor(rnd() * 2);
  for (let i = 0; i < orbs; i++) {
    const x = S * (0.25 + rnd() * 0.5), y = S * (0.25 + rnd() * 0.5);
    const r = S * (0.22 + rnd() * 0.3);
    const oh = (hue + i * 35 + rnd() * 20) % 360;
    const orb = g.createRadialGradient(x, y, 0, x, y, r);
    orb.addColorStop(0, `hsla(${oh}, 85%, 62%, .55)`);
    orb.addColorStop(0.6, `hsla(${oh}, 80%, 45%, .18)`);
    orb.addColorStop(1, 'transparent');
    g.fillStyle = orb;
    g.fillRect(0, 0, S, S);
  }
  // hairline ellipse orbit
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = `hsla(${(hue + 180) % 360}, 60%, 80%, .35)`;
  g.lineWidth = 1;
  g.beginPath();
  g.ellipse(S / 2, S / 2, S * (0.3 + rnd() * 0.1), S * (0.14 + rnd() * 0.08), rnd() * Math.PI, 0, Math.PI * 2);
  g.stroke();
  // grain
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`;
    g.fillRect(rnd() * S, rnd() * S, 1, 1);
  }
  const url = c.toDataURL('image/png');
  artCache.set(key, url);
  return url;
}

export function sparkAt(x, y, color = null) {
  const rgb = color || `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--acc-rgb').trim() || '160,160,255'})`;
  for (let i = 0; i < 5; i++) {
    const s = document.createElement('div');
    s.className = 'spark';
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.background = rgb;
    s.style.boxShadow = `0 0 6px ${rgb}`;
    document.body.appendChild(s);
    const a = Math.random() * Math.PI * 2, d = 12 + Math.random() * 22;
    s.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 8}px) scale(.2)`, opacity: 0 },
    ], { duration: 380 + Math.random() * 220, easing: 'cubic-bezier(.2,.8,.3,1)' })
      .onfinish = () => s.remove();
  }
}

let toastTimer = null;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}
