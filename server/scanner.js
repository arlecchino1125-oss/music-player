// PULSAR // scanner — multi-threaded library indexer.
// Main thread does the fast part (recursive readdir + mtime diff against the index);
// a pool of worker threads does the expensive part (tag parsing + art decode).
// Writes land in SQLite in batched transactions. Progress streams out via callback (→ SSE).
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { opendir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, getTrackByPath, upsertTrack, putArt, hasArt, removeMissing } from './db.js';

const WORKER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'scan-worker.js');
const AUDIO_EXT = new Set([
  '.mp3', '.flac', '.m4a', '.mp4', '.aac', '.ogg', '.oga', '.opus',
  '.wav', '.wv', '.aiff', '.aif', '.ape', '.webm',
]);
const BATCH_SIZE = 8;

let scanning = false;

async function* walk(dir) {
  let handle;
  try { handle = await opendir(dir); } catch { return; }
  for await (const entry of handle) {
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('.')) continue;
    if (entry.isDirectory()) {
      yield* walk(full);
    } else if (entry.isFile() && AUDIO_EXT.has(path.extname(entry.name).toLowerCase())) {
      yield full;
    }
  }
}

export function isScanning() { return scanning; }

/**
 * Scan `root`, updating the index incrementally. Emits progress via `onProgress`.
 * Returns { found, indexed, skipped, removed, failed, ms }.
 */
export async function scanLibrary(root, onProgress = () => {}) {
  if (scanning) return null;
  scanning = true;
  const t0 = performance.now();

  try {
    // Phase 1 — discover files & diff against index (mtime + size unchanged ⇒ skip).
    const all = [];
    const dirty = [];
    for await (const file of walk(root)) {
      const st = await stat(file);
      all.push(file);
      const known = getTrackByPath(file);
      if (!known || known.mtime_ms !== st.mtimeMs || known.size !== st.size) {
        dirty.push({ path: file, mtimeMs: st.mtimeMs, size: st.size });
      }
      if (all.length % 200 === 0) {
        onProgress({ phase: 'discover', found: all.length });
      }
    }
    const removed = removeMissing(all);
    onProgress({ phase: 'discover', found: all.length, dirty: dirty.length, removed });

    // Phase 2 — fan the dirty set out to the worker pool.
    let indexed = 0;
    let failed = 0;
    if (dirty.length) {
      const nWorkers = Math.max(1, Math.min(availableParallelism(), Math.ceil(dirty.length / BATCH_SIZE)));
      const workers = Array.from({ length: nWorkers }, () => new Worker(WORKER_PATH));
      const queue = [];
      for (let i = 0; i < dirty.length; i += BATCH_SIZE) queue.push(dirty.slice(i, i + BATCH_SIZE));

      await Promise.all(workers.map((worker) => new Promise((resolve, reject) => {
        const feed = () => {
          const batch = queue.shift();
          if (!batch) { worker.terminate().then(resolve, resolve); return; }
          worker.postMessage({ batchId: 0, files: batch });
        };
        worker.on('message', ({ results }) => {
          db.exec('BEGIN');
          try {
            for (const r of results) {
              if (!r.ok) { failed++; continue; }
              let artId = null;
              if (r.art) {
                artId = r.art.id;
                if (!hasArt(artId)) putArt(artId, r.art.mime, r.art.bytes);
              }
              const { ok, art, error, ...row } = r;
              upsertTrack({ ...row, art_id: artId });
              indexed++;
            }
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            reject(err);
            return;
          }
          onProgress({ phase: 'index', total: dirty.length, done: indexed + failed });
          feed();
        });
        worker.on('error', reject);
        feed();
      })));
    }

    const ms = Math.round(performance.now() - t0);
    const summary = { found: all.length, indexed, skipped: all.length - dirty.length, removed, failed, ms, workers: dirty.length ? Math.min(availableParallelism(), Math.ceil(dirty.length / BATCH_SIZE)) : 0 };
    onProgress({ phase: 'done', ...summary });
    return summary;
  } finally {
    scanning = false;
  }
}
