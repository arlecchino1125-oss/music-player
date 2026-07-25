// KIAI // app — engine + mood analysis + themes + stage physics.
import { Engine } from './engine.js';
import { AudioMood } from './analysis.js';
import { extractPalette } from './palette.js';
import { ShaderViz, MODES } from './shader-viz.js';
import { ArtCard, stageGestures, pointerTilt, volumeStrip, Embers } from './stage.js';
import { THEMES, setTheme, themeName, onPalette } from './theme.js';
import { coverFor, sparkAt, toast } from './fx.js';

const $ = (id) => document.getElementById(id);
const engine = new Engine();
window.pulsar = { engine };
const mood = new AudioMood(engine);
const viz = new ShaderViz($('viz'), mood);
new Embers($('particles'), mood);

let library = [];
const settings = JSON.parse(localStorage.getItem('pulsar') || '{}');

function save() {
  localStorage.setItem('pulsar', JSON.stringify({
    eq: engine.eqGains, vol: engine.volume,
    xf: engine.crossfade, viz: viz.mode, theme: themeName(),
    reverb: +$('reverbSlider').value, width: +$('widthSlider').value,
  }));
}

// ---------- combo counter + kiai time + hit bursts ---------------------------
let combo = 0;
function resetCombo() {
  combo = 0;
  $('comboN').textContent = '0';
}
mood.addEventListener('beat', () => {
  if (!engine.playing()) return;
  combo++;
  $('comboN').textContent = combo;
  const c = $('combo');
  c.classList.remove('pop');
  void c.offsetWidth;   // restart the pop animation
  c.classList.add('pop');
  spawnHitRing();
});

function spawnHitRing() {
  const layer = $('hitlayer');
  if (layer.children.length > 6) return;
  const r = $('artCard').getBoundingClientRect();
  const ring = document.createElement('div');
  ring.className = 'hitring';
  const useAlt = combo % 4 === 0;
  ring.style.setProperty('--hr', `var(${useAlt ? '--acc2-rgb' : '--acc-rgb'})`);
  const size = r.width * 0.9;
  ring.style.left = `${r.left + r.width / 2}px`;
  ring.style.top = `${r.top + r.height / 2}px`;
  ring.style.width = ring.style.height = `${size}px`;
  layer.appendChild(ring);
  ring.animate([
    { transform: 'translate(-50%,-50%) scale(.92)', opacity: 0.9 },
    { transform: 'translate(-50%,-50%) scale(1.45)', opacity: 0 },
  ], { duration: 480, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => ring.remove();
}

// KIAI time: sustained high energy → speed lines on
let kiaiHot = 0;
setInterval(() => {
  if (mood.energy > 0.30 && engine.playing()) {
    if (++kiaiHot >= 4) document.body.classList.add('kiai');
  } else if (mood.energy < 0.22 || !engine.playing()) {
    kiaiHot = 0;
    document.body.classList.remove('kiai');
  }
}, 250);

// ---------- HUD --------------------------------------------------------------
let hudTimer = null;
function hud(text, autoHide = false) {
  const el = $('hud');
  if (text == null) { el.classList.remove('show'); return; }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(hudTimer);
  if (autoHide) hudTimer = setTimeout(() => el.classList.remove('show'), 900);
}

// ---------- stage: card physics + gestures -----------------------------------
const card = new ArtCard($('artCard'), mood, {
  onFlick: (dir) => {
    if (dir < 0) engine.next(); else engine.prev();
    renderQueue();
  },
});
pointerTilt($('stage'), card);

stageGestures($('stage'), engine, {
  onQueue: () => openSheet('queue'),
  onFocus: () => {
    document.body.classList.toggle('focus');
    if (document.body.classList.contains('focus')) {
      sheet.classList.remove('open', 'tall');
      document.querySelectorAll('.dock-btn').forEach((b) => b.classList.remove('active'));
      activePanel = null;
    }
  },
  hud,
});
// any tap while focused exits focus
document.addEventListener('pointerdown', (e) => {
  if (document.body.classList.contains('focus') && !e.target.closest('#artCard')) {
    setTimeout(() => document.body.classList.remove('focus'), 30);
  }
}, true);

const vol = volumeStrip($('volStrip'), engine, settings.vol ?? 0.8, {
  hud,
  onCommit: () => save(),
});

// ---------- library ----------------------------------------------------------
async function loadLibrary() {
  const q = $('searchBox').value.trim();
  const sort = $('sortSel').value;
  const res = await fetch(`/api/library?q=${encodeURIComponent(q)}&sort=${sort}`);
  library = await res.json();
  renderLibrary();
  const s = await (await fetch('/api/stats')).json();
  const mins = Math.round(s.seconds / 60);
  $('libStats').textContent = `${s.tracks} tracks · ${s.albums} albums · ${s.artists} artists · ${mins} min`;
}

function fmtTime(sec) {
  if (!sec || !isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function renderLibrary() {
  const list = $('trackList');
  list.innerHTML = '';
  const current = engine.deckA()?.track?.id;
  let lastAlbum = null;
  const grouped = $('sortSel').value === 'artist' || $('sortSel').value === 'album';
  library.forEach((t, i) => {
    if (grouped && t.album !== lastAlbum) {
      lastAlbum = t.album;
      const head = document.createElement('div');
      head.className = 'album-head';
      head.innerHTML = `<span></span><small></small>`;
      head.firstChild.textContent = t.album || 'unknown album';
      head.lastChild.textContent = t.album_artist || t.artist || '';
      list.appendChild(head);
    }
    const row = document.createElement('div');
    row.className = 'track-row' + (t.id === current ? ' current' : '');
    row.style.animationDelay = `${Math.min(i * 20, 380)}ms`;
    row.dataset.id = t.id;
    const img = document.createElement('img');
    img.className = 'track-art'; img.loading = 'lazy'; img.src = coverFor(t); img.alt = '';
    const meta = document.createElement('div');
    meta.className = 'track-meta';
    const name = document.createElement('div'); name.className = 'track-name';
    name.textContent = t.title || t.path.split('/').pop();
    const sub = document.createElement('div'); sub.className = 'track-sub';
    sub.textContent = `${t.artist || '—'}${t.genre ? ' · ' + t.genre : ''}`;
    meta.append(name, sub);
    const dur = document.createElement('span'); dur.className = 'track-dur'; dur.textContent = fmtTime(t.duration);
    row.append(img, meta);
    if (t.id === current) {
      const eqa = document.createElement('div'); eqa.className = 'eq-anim';
      eqa.innerHTML = '<i></i>';
      row.appendChild(eqa);
    }
    row.appendChild(dur);
    const add = document.createElement('button');
    add.className = 'track-add'; add.title = 'Add to queue';
    add.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    add.addEventListener('click', (e) => {
      e.stopPropagation();
      engine.enqueue(t);
      sparkAt(e.clientX, e.clientY);
      toast(`queued — ${t.title || 'track'}`);
      renderQueue();
    });
    row.appendChild(add);
    row.addEventListener('click', () => {
      engine.setQueue(library, library.indexOf(t));
      renderQueue();
    });
    list.appendChild(row);
  });
}

function renderQueue() {
  const list = $('queueList');
  list.innerHTML = '';
  if (!engine.queue.length) {
    list.innerHTML = '<div class="q-empty">nothing queued</div>';
    return;
  }
  engine.queue.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'track-row';
    row.style.animationDelay = `${Math.min(i * 18, 280)}ms`;
    const img = document.createElement('img');
    img.className = 'track-art'; img.src = coverFor(t); img.alt = '';
    const meta = document.createElement('div'); meta.className = 'track-meta';
    const name = document.createElement('div'); name.className = 'track-name';
    name.textContent = `${i + 1}. ${t.title || 'track'}`;
    const sub = document.createElement('div'); sub.className = 'track-sub'; sub.textContent = t.artist || '—';
    meta.append(name, sub);
    const del = document.createElement('button');
    del.className = 'track-add';
    del.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    del.addEventListener('click', (e) => { e.stopPropagation(); engine.queue.splice(i, 1); renderQueue(); });
    row.append(img, meta, del);
    row.addEventListener('click', () => { engine.queue.splice(0, i); engine.next(); renderQueue(); });
    list.appendChild(row);
  });
}

// ---------- now playing + adaptive palette -----------------------------------
engine.addEventListener('track', async (e) => {
  const t = e.detail;
  $('npTitle').textContent = t.title || 'Unknown';
  $('npArtist').textContent = `${t.artist || '—'}${t.album ? '  ·  ' + t.album : ''}`;
  const url = coverFor(t);
  const img = $('artImg');
  img.style.opacity = 0;
  setTimeout(() => { img.src = url; img.onload = () => { img.style.opacity = 1; }; }, 180);
  renderIntel(t);
  renderLibrary();
  renderQueue();
  resetCombo();
  try {
    const palette = await extractPalette(url);
    onPalette(palette, viz);   // applied only when the ADAPTIVE theme is active
  } catch { /* keep previous light rig */ }
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title || 'Unknown', artist: t.artist || '', album: t.album || '',
      artwork: [{ src: url, sizes: '320x320' }],
    });
  }
});

engine.addEventListener('state', (e) => {
  document.body.classList.toggle('playing', e.detail.playing);
  if (!e.detail.playing) resetCombo();
});

const RING_C = 2 * Math.PI * 45;
engine.addEventListener('time', (e) => {
  const { t, dur } = e.detail;
  const frac = dur ? t / dur : 0;
  $('seekFill').style.width = `${frac * 100}%`;
  $('seekThumb').style.left = `${frac * 100}%`;
  $('ringProg').style.strokeDashoffset = RING_C * (1 - frac);
  $('tCur').textContent = fmtTime(t);
  $('tDur').textContent = fmtTime(dur);
});

engine.addEventListener('want-track', () => {
  if (library.length) engine.setQueue(library, 0);
});

function renderIntel(t) {
  const rows = [
    ['title', t.title || '—'], ['artist', t.artist || '—'], ['album', t.album || '—'],
    ['genre', t.genre || '—'], ['year', t.year || '—'],
    ['codec', `${t.codec || '?'} · ${t.container || '?'}`],
    ['quality', `${t.bitrate ? Math.round(t.bitrate / 1000) + ' kbps' : '?'} · ${t.sample_rate ? (t.sample_rate / 1000) + ' kHz' : '?'} · ${t.channels || '?'}ch`],
    ['lossless', t.lossless ? 'yes' : 'no'],
    ['file', t.path.split('/').pop()],
  ];
  $('intelList').innerHTML = rows.map(() => '<dt></dt><dd></dd>').join('');
  const nodes = $('intelList').children;
  rows.forEach(([k, v], i) => { nodes[i * 2].textContent = k; nodes[i * 2 + 1].textContent = v; });
}

// ---------- transport --------------------------------------------------------
$('playBtn').addEventListener('click', () => engine.toggle());
$('nextBtn').addEventListener('click', () => { engine.next(); renderQueue(); });
$('prevBtn').addEventListener('click', () => engine.prev());
$('shuffleBtn').addEventListener('click', function () {
  this.classList.toggle('lit', engine.toggleShuffle());
  toast(engine.shuffle ? 'shuffle on' : 'shuffle off');
  renderQueue();
});
$('repeatBtn').addEventListener('click', function () {
  this.classList.toggle('lit', engine.toggleRepeat());
  toast(engine.repeat ? 'repeat on' : 'repeat off');
});
$('flipBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  $('artCard').classList.toggle('flipped');
});

function slider(el, onFrac, onCommit) {
  let active = false;
  const frac = (e) => {
    const r = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  el.addEventListener('pointerdown', (e) => { active = true; el.setPointerCapture(e.pointerId); onFrac(frac(e), e); });
  el.addEventListener('pointermove', (e) => { if (active) onFrac(frac(e), e); });
  el.addEventListener('pointerup', (e) => { if (active) { active = false; onCommit?.(frac(e)); } });
}

slider($('seekBar'), (f) => {
  $('seekFill').style.width = `${f * 100}%`;
  $('seekThumb').style.left = `${f * 100}%`;
}, (f) => engine.seek(f));

// ---------- keyboard ---------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  switch (e.code) {
    case 'Space': e.preventDefault(); engine.toggle(); break;
    case 'ArrowRight': engine.deckA() && engine.seek(Math.min(1, (engine.position().t + 5) / (engine.position().dur || 1))); break;
    case 'ArrowLeft': engine.deckA() && engine.seek(Math.max(0, (engine.position().t - 5) / (engine.position().dur || 1))); break;
    case 'KeyN': engine.next(); renderQueue(); break;
    case 'KeyP': engine.prev(); break;
    case 'KeyV': toast(`scene — ${viz.cycleMode().toLowerCase()}`); save(); break;
    case 'KeyF': document.body.classList.toggle('focus'); break;
    case 'ArrowUp': e.preventDefault(); { const v = Math.min(1, engine.volume + 0.05); engine.ensure(); engine.setVolume(v); vol.apply(v); hud(`vol ${Math.round(v * 100)}%`, true); save(); } break;
    case 'ArrowDown': e.preventDefault(); { const v = Math.max(0, engine.volume - 0.05); engine.ensure(); engine.setVolume(v); vol.apply(v); hud(`vol ${Math.round(v * 100)}%`, true); save(); } break;
  }
});

$('vizModeBtn').addEventListener('click', () => { toast(`scene — ${viz.cycleMode().toLowerCase()}`); save(); });

// ---------- bottom sheet + panels -------------------------------------------
const sheet = $('sheet');
let activePanel = null;
function openSheet(name) {
  document.body.classList.remove('focus');
  document.querySelectorAll('.dock-btn').forEach((b) => b.classList.toggle('active', b.dataset.panel === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${name}`));
  if (activePanel === name && sheet.classList.contains('open')) {
    sheet.classList.remove('open', 'tall');
    activePanel = null;
  } else {
    sheet.classList.add('open');
    activePanel = name;
    if (name === 'fx') requestAnimationFrame(drawEqCurve);
    if (name === 'queue') renderQueue();
  }
}
document.querySelectorAll('.dock-btn').forEach((b) =>
  b.addEventListener('click', () => openSheet(b.dataset.panel)));

(() => {
  let sy = null;
  $('sheetGrip').addEventListener('pointerdown', (e) => { sy = e.clientY; });
  window.addEventListener('pointermove', (e) => {
    if (sy == null) return;
    const dy = e.clientY - sy;
    if (dy < -60) { sheet.classList.add('tall'); sy = null; }
    if (dy > 60) {
      if (sheet.classList.contains('tall')) sheet.classList.remove('tall');
      else { sheet.classList.remove('open'); activePanel = null; document.querySelectorAll('.dock-btn').forEach((b) => b.classList.remove('active')); }
      sy = null;
    }
  });
  window.addEventListener('pointerup', () => { sy = null; });
})();

// ---------- EQ: hairline dot faders -----------------------------------------
const EQ_LABELS = ['60', '250', '1k', '4k', '12k'];
function buildEq() {
  const wrap = $('eqBands');
  EQ_LABELS.forEach((label, i) => {
    const band = document.createElement('div');
    band.className = 'eq-band';
    const rail = document.createElement('div'); rail.className = 'eq-rail';
    const dot = document.createElement('div'); dot.className = 'eq-dot';
    const hz = document.createElement('span'); hz.className = 'eq-hz'; hz.textContent = label;
    const db = document.createElement('span'); db.className = 'eq-db';
    band.append(rail, dot, hz, db);
    wrap.appendChild(band);
    const setY = (g) => {
      dot.style.top = `${50 - (g / 12) * 33}%`;
      db.textContent = `${g > 0 ? '+' : ''}${g.toFixed(1)} dB`;
    };
    setY(engine.eqGains[i]);
    let dragging = false;
    const move = (e) => {
      if (!dragging) return;
      const r = band.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      const g = Math.round(((0.5 - frac) / 0.33) * 12 * 2) / 2;
      const clamped = Math.min(12, Math.max(-12, g));
      engine.ensure();
      engine.setEq(i, clamped);
      setY(clamped);
      drawEqCurve();
    };
    band.addEventListener('pointerdown', (e) => { dragging = true; band.setPointerCapture(e.pointerId); move(e); });
    band.addEventListener('pointermove', move);
    band.addEventListener('pointerup', () => { dragging = false; save(); });
    band._setY = setY;
  });
}

function drawEqCurve() {
  const c = $('eqCurve');
  const dpr = devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  if (!w) return;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const cs = getComputedStyle(document.documentElement);
  const acc = cs.getPropertyValue('--acc').trim();
  const acc2 = cs.getPropertyValue('--acc2').trim();
  g.strokeStyle = 'rgba(244,242,238,.1)';
  g.setLineDash([2, 6]);
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  g.setLineDash([]);
  const resp = engine.eqResponse(120, w);
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, acc); grad.addColorStop(1, acc2);
  g.strokeStyle = grad;
  g.lineWidth = 1.8;
  g.shadowColor = acc;
  g.shadowBlur = 10;
  g.beginPath();
  if (!resp) { g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); return; }
  for (let i = 0; i < resp.mag.length; i++) {
    const db = 20 * Math.log10(resp.mag[i]);
    const x = (i / (resp.mag.length - 1)) * w;
    const y = h / 2 - (db / 15) * (h / 2 - 14);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
}

$('eqReset').addEventListener('click', () => {
  engine.ensure();
  document.querySelectorAll('.eq-band').forEach((band, i) => {
    engine.setEq(i, 0);
    band._setY(0);
  });
  drawEqCurve(); save();
  toast('eq reset');
});

// ---------- sound field ------------------------------------------------------
(() => {
  const pad = $('spacePad'), dot = $('spaceDot');
  let dragging = false;
  const setPos = (e) => {
    const r = pad.getBoundingClientRect();
    let x = (e.clientX - r.left) / r.width * 2 - 1;
    let y = (e.clientY - r.top) / r.height * 2 - 1;
    const len = Math.hypot(x, y);
    if (len > 0.9) { x = x / len * 0.9; y = y / len * 0.9; }
    dot.style.left = `${(x + 1) * 50}%`;
    dot.style.top = `${(y + 1) * 50}%`;
    engine.ensure();
    engine.setSpace(x, -y);
  };
  pad.addEventListener('pointerdown', (e) => { dragging = true; pad.setPointerCapture(e.pointerId); setPos(e); });
  pad.addEventListener('pointermove', (e) => dragging && setPos(e));
  pad.addEventListener('pointerup', () => { dragging = false; });
  $('spaceReset').addEventListener('click', () => {
    dot.style.left = '50%'; dot.style.top = '50%';
    engine.ensure(); engine.setSpace(0, 0);
    toast('field centered');
  });
})();

$('reverbSlider').addEventListener('input', function () { engine.ensure(); engine.setReverb(this.value / 100); save(); });
$('widthSlider').addEventListener('input', function () { engine.ensure(); engine.setWidth(this.value / 100); save(); });

// ---------- theme chips ------------------------------------------------------
function buildThemes() {
  const wrap = $('themeChips');
  for (const [name, t] of Object.entries(THEMES)) {
    const chip = document.createElement('button');
    chip.className = 'theme-chip';
    chip.dataset.theme = name;
    if (t.acc) chip.style.setProperty('--tc', t.acc.join(','));
    chip.innerHTML = '<b></b><i></i>';
    chip.firstChild.textContent = t.label;
    chip.lastChild.textContent = t.kana;
    chip.addEventListener('click', () => {
      setTheme(name, viz);
      document.querySelectorAll('.theme-chip').forEach((c) => c.classList.toggle('active', c.dataset.theme === name));
      drawEqCurve();
      toast(`theme — ${t.label} ${t.kana}`);
      save();
    });
    wrap.appendChild(chip);
  }
}

function markActiveTheme() {
  document.querySelectorAll('.theme-chip').forEach((c) => c.classList.toggle('active', c.dataset.theme === themeName()));
}

$('xfToggle').addEventListener('change', function () {
  engine.crossfade.enabled = this.checked;
  toast(this.checked ? `crossfade ${engine.crossfade.seconds}s` : 'gapless');
  save();
});
$('xfSlider').addEventListener('input', function () {
  engine.crossfade.seconds = +this.value;
  $('xfVal').textContent = `${this.value}s`;
  save();
});

// ---------- library tools ----------------------------------------------------
let searchTimer = null;
$('searchBox').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadLibrary, 220);
});
$('sortSel').addEventListener('change', loadLibrary);
$('clearQueue').addEventListener('click', () => { engine.clearQueue(); renderQueue(); toast('queue cleared'); });

$('rescanBtn').addEventListener('click', async () => {
  const r = await fetch('/api/scan', { method: 'POST' });
  toast(r.status === 202 ? 'scanning…' : 'scan already running');
});

// ---------- SSE: live scan progress -----------------------------------------
const sse = new EventSource('/api/events');
sse.addEventListener('scan', (e) => {
  const p = JSON.parse(e.data);
  const pill = $('scanPill');
  if (p.phase === 'done') {
    pill.classList.add('hidden');
    toast(`indexed ${p.indexed} in ${p.ms}ms · ${p.workers || 0} threads`);
    loadLibrary();
  } else if (p.phase === 'error') {
    pill.classList.add('hidden');
    toast('scan failed');
  } else {
    pill.classList.remove('hidden');
    $('scanPillText').textContent = p.phase === 'discover'
      ? `discovering ${p.found ?? 0}`
      : `indexing ${p.done}/${p.total}`;
  }
});

// ---------- media session ----------------------------------------------------
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', () => engine.toggle());
  navigator.mediaSession.setActionHandler('pause', () => engine.toggle());
  navigator.mediaSession.setActionHandler('nexttrack', () => engine.next());
  navigator.mediaSession.setActionHandler('previoustrack', () => engine.prev());
}

// ---------- restore + boot ---------------------------------------------------
if (settings.eq) engine.eqGains = settings.eq;
if (settings.vol != null) engine.volume = settings.vol;
if (settings.xf) engine.crossfade = settings.xf;
if (settings.viz != null) viz.mode = settings.viz % MODES.length;
if (settings.reverb != null) $('reverbSlider').value = settings.reverb;
if (settings.width != null) $('widthSlider').value = settings.width;
$('xfToggle').checked = !!engine.crossfade.enabled;
$('xfSlider').value = engine.crossfade.seconds;
$('xfVal').textContent = `${engine.crossfade.seconds}s`;
buildEq();
buildThemes();
setTheme(settings.theme || 'osu', viz);
markActiveTheme();
loadLibrary();
openSheet('library');
document.addEventListener('pointerdown', () => engine.ensure(), { once: true });
