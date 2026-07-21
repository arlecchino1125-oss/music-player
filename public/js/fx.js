// PULSAR//OS // fx — shared visual utilities.
// Procedural cover art for tracks without embedded pictures, spark bursts,
// and the toast. (Hardware components live in deck.js.)

// Deterministic per-album generative covers: seeded sunset gradient + orbits.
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
  // sunset band palette anchored to the OS colors, hue-shifted per album
  const hue = Math.floor(rnd() * 70) - 20; // ambers → pinks
  const grad = g.createLinearGradient(0, 0, 0, 240);
  grad.addColorStop(0, `hsl(${220 + rnd() * 40}, 45%, 12%)`);
  grad.addColorStop(0.55, `hsl(${hue + 20}, 80%, 30%)`);
  grad.addColorStop(1, `hsl(${hue}, 90%, 14%)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 240, 240);
  // retro sun with blind-slats
  const sy = 90 + rnd() * 40, sr = 55 + rnd() * 30;
  const sun = g.createLinearGradient(0, sy - sr, 0, sy + sr);
  sun.addColorStop(0, `hsl(${45 + rnd() * 15}, 100%, 62%)`);
  sun.addColorStop(1, `hsl(${330 + rnd() * 20}, 95%, 55%)`);
  g.fillStyle = sun;
  g.beginPath();
  g.arc(120, sy, sr, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(5,5,7,.85)';
  for (let i = 0; i < 6; i++) {
    const y = sy + 6 + i * 9 + rnd() * 2;
    g.fillRect(0, y, 240, 2 + i * 0.8);
  }
  // grid floor
  g.strokeStyle = `hsla(${190 + rnd() * 30}, 90%, 60%, .5)`;
  g.lineWidth = 1;
  const horizon = sy + sr * 0.55;
  for (let i = 0; i < 7; i++) {
    const y = horizon + Math.pow(i / 6, 1.8) * (240 - horizon);
    g.beginPath(); g.moveTo(0, y); g.lineTo(240, y); g.stroke();
  }
  for (let i = -6; i <= 6; i++) {
    g.beginPath(); g.moveTo(120 + i * 20, horizon); g.lineTo(120 + i * 70, 240); g.stroke();
  }
  // stars
  g.fillStyle = 'rgba(255,255,255,.8)';
  for (let i = 0; i < 26; i++) {
    if (rnd() > 0.5) g.fillRect(rnd() * 240, rnd() * (sy - sr), 1.4, 1.4);
  }
  const url = c.toDataURL('image/png');
  artCache.set(key, url);
  return url;
}

export function sparkAt(x, y, color = '#ff7a18') {
  for (let i = 0; i < 5; i++) {
    const s = document.createElement('div');
    s.className = 'vol-spark';
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.background = color;
    s.style.boxShadow = `0 0 6px ${color}`;
    document.body.appendChild(s);
    const a = Math.random() * Math.PI * 2, d = 14 + Math.random() * 26;
    s.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 10}px) scale(.2)`, opacity: 0 },
    ], { duration: 400 + Math.random() * 250, easing: 'cubic-bezier(.2,.8,.3,1)' })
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
