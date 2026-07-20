// PULSAR // scan worker — runs on a worker thread. Parses tags + embedded art
// for a batch of files and ships the results (art buffers transferred, not copied).
import { parentPort } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { parseFile } from 'music-metadata';

parentPort.on('message', async ({ batchId, files }) => {
  const results = [];
  const transfers = [];

  for (const file of files) {
    try {
      const meta = await parseFile(file.path, { duration: true });
      const c = meta.common;
      const f = meta.format;

      let art = null;
      const pic = c.picture?.[0];
      if (pic?.data?.length) {
        const bytes = Uint8Array.from(pic.data);
        art = {
          id: createHash('sha1').update(bytes).digest('hex'),
          mime: pic.format || 'image/jpeg',
          bytes,
        };
        transfers.push(bytes.buffer);
      }

      results.push({
        ok: true,
        path: file.path,
        mtime_ms: file.mtimeMs,
        size: file.size,
        title: c.title || null,
        artist: c.artist || null,
        album: c.album || null,
        album_artist: c.albumartist || null,
        genre: c.genre?.join(', ') || null,
        year: c.year || null,
        track_no: c.track?.no || null,
        disc_no: c.disk?.no || null,
        duration: f.duration || null,
        codec: f.codec || null,
        container: f.container || null,
        bitrate: f.bitrate ? Math.round(f.bitrate) : null,
        sample_rate: f.sampleRate || null,
        channels: f.numberOfChannels || null,
        lossless: f.lossless ? 1 : 0,
        art,
      });
    } catch (err) {
      results.push({ ok: false, path: file.path, error: String(err?.message || err) });
    }
  }

  parentPort.postMessage({ batchId, results }, transfers);
});
