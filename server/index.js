// PULSAR // server — zero-framework HTTP core.
// Static UI + JSON API + HTTP Range streaming + Server-Sent Events for live scan progress.
import http from 'node:http';
import { networkInterfaces } from 'node:os';
import { createReadStream, existsSync, statSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTrack, getArt, queryLibrary, libraryStats } from './db.js';
import { scanLibrary, isScanning } from './scanner.js';
import { generateDemoLibrary } from '../scripts/gen-demo-tracks.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = path.join(ROOT, 'public');
const MUSIC_DIR = process.env.PULSAR_MUSIC || path.join(ROOT, 'music');
const PORT = Number(process.env.PORT || 5173);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
const AUDIO_MIME = {
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4',
  '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg',
  '.wav': 'audio/wav', '.aiff': 'audio/aiff', '.aif': 'audio/aiff', '.webm': 'audio/webm',
};

// ---- SSE hub ---------------------------------------------------------------
const sseClients = new Set();
function broadcast(event, data) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) res.write(frame);
}

// ---- helpers ---------------------------------------------------------------
function json(res, code, body) {
  const buf = Buffer.from(JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': buf.length });
  res.end(buf);
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404); res.end('not found'); return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  createReadStream(file).pipe(res);
}

// Local binary streaming with full Range support — seek/scrub is instant.
function streamTrack(req, res, id) {
  const track = getTrack(Number(id));
  if (!track || !existsSync(track.path)) { res.writeHead(404); res.end(); return; }
  const size = statSync(track.path).size;
  const mime = AUDIO_MIME[path.extname(track.path).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;

  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m?.[1] ? parseInt(m[1], 10) : 0;
    let end = m?.[2] ? parseInt(m[2], 10) : size - 1;
    if (Number.isNaN(start) || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
    end = Math.min(end, size - 1);
    res.writeHead(206, {
      'Content-Type': mime,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    });
    createReadStream(track.path, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Type': mime, 'Content-Length': size,
      'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache',
    });
    createReadStream(track.path).pipe(res);
  }
}

function runScan() {
  if (isScanning()) return false;
  scanLibrary(MUSIC_DIR, (p) => broadcast('scan', p))
    .then((summary) => { if (summary) console.log('[scan]', summary); })
    .catch((err) => { console.error('[scan] failed', err); broadcast('scan', { phase: 'error', error: String(err) }); });
  return true;
}

// ---- router ----------------------------------------------------------------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (p === '/api/library') return json(res, 200, queryLibrary({ q: url.searchParams.get('q') || '', sort: url.searchParams.get('sort') || 'artist' }));

  if (p === '/api/stats') return json(res, 200, { ...libraryStats(), scanning: isScanning(), musicDir: MUSIC_DIR });

  if (p === '/api/scan' && req.method === 'POST') {
    const started = runScan();
    return json(res, started ? 202 : 409, { started, scanning: isScanning() });
  }

  if (p.startsWith('/api/stream/')) return streamTrack(req, res, p.slice('/api/stream/'.length));

  if (p.startsWith('/api/art/')) {
    const art = getArt(p.slice('/api/art/'.length));
    if (!art) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': art.mime, 'Content-Length': art.bytes.length, 'Cache-Control': 'public, max-age=31536000, immutable' });
    return res.end(Buffer.from(art.bytes));
  }

  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (p.startsWith('/api/')) return json(res, 404, { error: 'unknown endpoint' });
  return serveStatic(req, res, p);
});

// ---- boot ------------------------------------------------------------------
const hasAudio = existsSync(MUSIC_DIR) && readdirSync(MUSIC_DIR, { recursive: true })
  .some((f) => AUDIO_MIME[path.extname(String(f)).toLowerCase()]);
if (!hasAudio) {
  console.log('[boot] music folder is empty — synthesizing demo library into', MUSIC_DIR);
  await generateDemoLibrary(MUSIC_DIR);
}

server.listen(PORT, () => {
  console.log(`\n  ⭕ KIAI engine online → http://localhost:${PORT}`);
  // print LAN URLs so phones on the same Wi-Fi can connect directly
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) {
        console.log(`  📱 on your phone (same Wi-Fi) → http://${a.address}:${PORT}`);
      }
    }
  }
  console.log(`  ♫ library root: ${MUSIC_DIR}\n`);
  runScan();
});
