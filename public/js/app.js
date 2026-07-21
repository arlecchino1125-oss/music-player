// PULSAR//OS // app — wires engine + shader viz + hardware deck into the UI.
import { Engine } from './engine.js';
import { ShaderViz, MODES } from './shader-viz.js';
import { Cassette, VUMeter, VolumeKnob, tiltParallax, bootSequence } from './deck.js';
import { coverFor, sparkAt, toast } from './fx.js';

const $ = (id) => document.getElementById(id);
const engine = new Engine();
window.pulsar = { engine };
const viz = new ShaderViz($('viz'), engine);
const cassette = new Cassette(engine);
const vuL = new VUMeter($('vuL'), 'L');
const vuR = new VUMeter($('vuR'), 'R');
tiltParallax($('stage'));

let library = [];
const settings = JSON.parse(localStorage.getItem('pulsar') || '{}');

// ---------- settings persistence -------------------------------------------
function save() {
  localStorage.setItem('pulsar', JSON.stringify({
    eq: engine.eqGains, vol: engine.volume,
    xf: engine.crossfade, viz: viz.mode,
    reverb: +$('reverbSlider').value, width: +$('widthSlider').value,
  }));
}

// ---------- VU loop ---------------------------------------------------------
(function vuLoop() {
  const [l, r] = engine.levels();
  vuL.update(l);
  vuR.update(r);
  requestAnimationFrame(vuLoop);
})();

// ---------- library ---------------------------------------------------------
async function loadLibrary() {
  const q = $('searchBox').value.trim();
  const sort = $('sortSel').value;
  const res = await fetch(`/api/library?q=${encodeURIComponent(q)}&sort=${sort}`);
  library = await res.json();
  renderLibrary();
  const s = await (await fetch('/api/stats')).json();
  const mins = Math.round(s.seconds / 60);
  $('libStats').textContent = `${s.tracks} TRK · ${s.albums} ALB · ${s.artists} ART · ${mins} MIN · ${(s.bytes / 1e6).toFixed(1)} MB`;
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
      head.firstChild.textContent = t.album || 'Unknown Album';
      head.lastChild.textContent = t.album_artist || t.artist || '';
      list.appendChild(head);
    }
    const row = document.createElement('div');
    row.className = 'track-row' + (t.id === current ? ' current' : '');
    row.style.animationDelay = `${Math.min(i * 22, 400)}ms`;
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
      eqa.innerHTML = '<i></i><i></i>';
      row.appendChild(eqa);
    }
    row.appendChild(dur);
    const add = document.createElement('button');
    add.className = 'track-add'; add.title = 'Add to reel';
    add.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    add.addEventListener('click', (e) => {
      e.stopPropagation();
      engine.enqueue(t);
      sparkAt(e.clientX, e.clientY, '#ff2e88');
      toast(`spliced onto reel // ${t.title || 'track'}`);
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
    list.innerHTML = '<div class="q-empty">reel is empty — spool something up</div>';
    return;
  }
  engine.queue.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'track-row';
    row.style.animationDelay = `${Math.min(i * 20, 300)}ms`;
    const img = document.createElement('img');
    img.className = 'track-art'; img.src = coverFor(t); img.alt = '';
    const meta = document.createElement('div'); meta.className = 'track-meta';
    const name = document.createElement('div'); name.className = 'track-name';
    name.textContent = `${i + 1}. ${t.title || 'track'}`;
    const sub = document.createElement('div'); sub.className = 'track-sub'; sub.textContent = t.artist || '—';
    meta.append(name, sub);
    const del = document.createElement('button');
    del.className = 'track-add';
    del.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    del.addEventListener('click', (e) => { e.stopPropagation(); engine.queue.splice(i, 1); renderQueue(); });
    row.append(img, meta, del);
    row.addEventListener('click', () => { engine.queue.splice(0, i); engine.next(); renderQueue(); });
    list.appendChild(row);
  });
}

// ---------- now playing ------------------------------------------------------
engine.addEventListener('track', (e) => {
  const t = e.detail;
  $('npTitle').textContent = t.title || 'Unknown';
  $('npArtist').textContent = `${t.artist || '—'} · ${t.album || ''}`;
  $('labelArt').src = coverFor(t);
  $('labelTitle').textContent = `${(t.artist || '?').toUpperCase()} — ${t.title || '?'}`;
  renderIntel(t);
  renderLibrary();
  renderQueue();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title || 'Unknown', artist: t.artist || '', album: t.album || '',
      artwork: [{ src: coverFor(t), sizes: '240x240' }],
    });
  }
});

engine.addEventListener('state', (e) => {
  document.body.classList.toggle('playing', e.detail.playing);
});

const RING_C = 2 * Math.PI * 46;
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
    ['TITLE', t.title || '—'], ['ARTIST', t.artist || '—'], ['ALBUM', t.album || '—'],
    ['GENRE', t.genre || '—'], ['YEAR', t.year || '—'],
    ['CODEC', `${t.codec || '?'} / ${t.container || '?'}`],
    ['QUALITY', `${t.bitrate ? Math.round(t.bitrate / 1000) + ' kbps' : '?'} · ${t.sample_rate ? (t.sample_rate / 1000) + ' kHz' : '?'} · ${t.channels || '?'}ch`],
    ['LOSSLESS', t.lossless ? 'YES ◈' : 'no'],
    ['FILE', t.path.split('/').pop()],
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
  toast(engine.shuffle ? 'shuffle // tape salad' : 'shuffle off');
  renderQueue();
});
$('repeatBtn').addEventListener('click', function () {
  this.classList.toggle('lit', engine.toggleRepeat());
  toast(engine.repeat ? 'repeat // infinite loop' : 'repeat off');
});
$('flipBtn').addEventListener('click', () => $('flipCard').classList.toggle('flipped'));

// seek: pointer-drag slider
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

// rotary volume knob
let lastSpark = 0;
const knob = new VolumeKnob($('volKnob'), settings.vol ?? 0.8, (v, e, commit) => {
  engine.ensure();
  engine.setVolume(v);
  if (e && performance.now() - lastSpark > 90) {
    lastSpark = performance.now();
    const r = $('volKnob').getBoundingClientRect();
    sparkAt(r.left + r.width / 2, r.top, '#ff7a18');
  }
  if (commit) save();
});

// ---------- gestures on the stage -------------------------------------------
(() => {
  const stage = $('stage');
  let start = null;
  let lastTap = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#cassette, button, .seek-bar, #volKnob')) return;
    start = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  stage.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    const dt = performance.now() - start.t;
    start = null;
    if (dt < 500 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) { engine.next(); toast('swipe // fast-forward'); } else { engine.prev(); toast('swipe // rewind'); }
      renderQueue();
    } else if (dt < 400 && Math.abs(dx) < 60 && dy < -70) {
      openSheet('queue');
    } else if (dt < 250 && Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      const now = performance.now();
      if (now - lastTap < 320) { engine.toggle(); lastTap = 0; } else lastTap = now;
    }
  });
})();

// ---------- keyboard ---------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  switch (e.code) {
    case 'Space': e.preventDefault(); engine.toggle(); break;
    case 'ArrowRight': engine.deckA() && engine.seek(Math.min(1, (engine.position().t + 5) / (engine.position().dur || 1))); break;
    case 'ArrowLeft': engine.deckA() && engine.seek(Math.max(0, (engine.position().t - 5) / (engine.position().dur || 1))); break;
    case 'KeyN': engine.next(); renderQueue(); break;
    case 'KeyP': engine.prev(); break;
    case 'KeyV': toast(`shader // ${viz.cycleMode()}`); save(); break;
    case 'ArrowUp': e.preventDefault(); knob.set(knob.value + 0.05); save(); break;
    case 'ArrowDown': e.preventDefault(); knob.set(knob.value - 0.05); save(); break;
  }
});

// ---------- shader mode ------------------------------------------------------
$('vizModeBtn').addEventListener('click', () => { toast(`shader // ${viz.cycleMode()}`); save(); });

// ---------- bottom sheet + panels -------------------------------------------
const sheet = $('sheet');
let activePanel = null;
function openSheet(name) {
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

// ---------- EQ: LED-ladder faders -------------------------------------------
const EQ_LABELS = ['60', '250', '1K', '4K', '12K'];
const LED_N = 13;
function buildEq() {
  const wrap = $('eqBands');
  EQ_LABELS.forEach((label, i) => {
    const band = document.createElement('div');
    band.className = 'eq-band';
    const leds = document.createElement('div');
    leds.className = 'eq-leds';
    for (let j = 0; j < LED_N; j++) leds.appendChild(document.createElement('i'));
    const cap = document.createElement('div'); cap.className = 'eq-cap';
    const hz = document.createElement('span'); hz.className = 'eq-hz'; hz.textContent = label;
    const db = document.createElement('span'); db.className = 'eq-db';
    band.append(leds, cap, hz, db);
    wrap.appendChild(band);
    const setY = (g) => {
      cap.style.top = `${50 - (g / 12) * 34}%`;
      db.textContent = `${g > 0 ? '+' : ''}${g.toFixed(1)} dB`;
      const lit = Math.round(((g + 12) / 24) * LED_N);
      [...leds.children].forEach((led, j) => {
        led.classList.toggle('on', j < lit);
        led.classList.toggle('hot', j < lit && j >= LED_N - 3);
      });
    };
    setY(engine.eqGains[i]);
    let dragging = false;
    const move = (e) => {
      if (!dragging) return;
      const r = band.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      const g = Math.round(((0.5 - frac) / 0.34) * 12 * 2) / 2;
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
  g.strokeStyle = 'rgba(245,239,230,.15)';
  g.setLineDash([3, 5]);
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  g.setLineDash([]);
  const resp = engine.eqResponse(120, w);
  if (!resp) {
    g.strokeStyle = 'rgba(255,122,24,.6)';
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    return;
  }
  g.beginPath();
  for (let i = 0; i < resp.mag.length; i++) {
    const db = 20 * Math.log10(resp.mag[i]);
    const x = (i / (resp.mag.length - 1)) * w;
    const y = h / 2 - (db / 15) * (h / 2 - 14);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#ff7a18'); grad.addColorStop(1, '#ff2e88');
  g.strokeStyle = grad;
  g.lineWidth = 2.5;
  g.shadowColor = 'rgba(255,122,24,.8)';
  g.shadowBlur = 8;
  g.stroke();
}

$('eqReset').addEventListener('click', () => {
  engine.ensure();
  document.querySelectorAll('.eq-band').forEach((band, i) => {
    engine.setEq(i, 0);
    band._setY(0);
  });
  drawEqCurve(); save();
  toast('eq // flatlined');
});

// ---------- spatial radar ----------------------------------------------------
(() => {
  const pad = $('spacePad'), dot = $('spaceDot');
  let dragging = false;
  const setPos = (e) => {
    const r = pad.getBoundingClientRect();
    let x = (e.clientX - r.left) / r.width * 2 - 1;
    let y = (e.clientY - r.top) / r.height * 2 - 1;
    const len = Math.hypot(x, y);
    if (len > 0.92) { x = x / len * 0.92; y = y / len * 0.92; } // stay on the scope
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
    toast('radar // contact centered');
  });
})();

$('reverbSlider').addEventListener('input', function () { engine.ensure(); engine.setReverb(this.value / 100); save(); });
$('widthSlider').addEventListener('input', function () { engine.ensure(); engine.setWidth(this.value / 100); save(); });

// ---------- crossfade --------------------------------------------------------
$('xfToggle').addEventListener('change', function () {
  engine.crossfade.enabled = this.checked;
  toast(this.checked ? `splice // ${engine.crossfade.seconds}s blend` : 'splice // gapless butt-cut');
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
$('clearQueue').addEventListener('click', () => { engine.clearQueue(); renderQueue(); toast('reel // wiped'); });

$('rescanBtn').addEventListener('click', async () => {
  const r = await fetch('/api/scan', { method: 'POST' });
  toast(r.status === 202 ? 'scan // heads spinning' : 'scan already running');
});

// ---------- SSE: live scan progress -----------------------------------------
const sse = new EventSource('/api/events');
sse.addEventListener('scan', (e) => {
  const p = JSON.parse(e.data);
  const pill = $('scanPill');
  if (p.phase === 'done') {
    pill.classList.add('hidden');
    toast(`scan // ${p.indexed} indexed in ${p.ms}ms across ${p.workers || 0} threads`);
    loadLibrary();
  } else if (p.phase === 'error') {
    pill.classList.add('hidden');
    toast('scan // failed');
  } else {
    pill.classList.remove('hidden');
    $('scanPillText').textContent = p.phase === 'discover'
      ? `discovering… ${p.found ?? 0}`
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

// ---------- restore settings + boot ------------------------------------------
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
loadLibrary();
openSheet('library');
bootSequence().then(() => engine.ensure());
