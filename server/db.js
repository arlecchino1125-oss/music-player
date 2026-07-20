// PULSAR // index layer — node:sqlite (WAL) as a high-speed local metadata cache.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.PULSAR_DATA || path.resolve('data');
mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'pulsar.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -16000;

  CREATE TABLE IF NOT EXISTS tracks (
    id          INTEGER PRIMARY KEY,
    path        TEXT NOT NULL UNIQUE,
    mtime_ms    REAL NOT NULL,
    size        INTEGER NOT NULL,
    title       TEXT,
    artist      TEXT,
    album       TEXT,
    album_artist TEXT,
    genre       TEXT,
    year        INTEGER,
    track_no    INTEGER,
    disc_no     INTEGER,
    duration    REAL,
    codec       TEXT,
    container   TEXT,
    bitrate     INTEGER,
    sample_rate INTEGER,
    channels    INTEGER,
    lossless    INTEGER DEFAULT 0,
    art_id      TEXT,
    added_at    INTEGER DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS idx_tracks_album  ON tracks(album);
  CREATE INDEX IF NOT EXISTS idx_tracks_artist ON tracks(artist);
  CREATE INDEX IF NOT EXISTS idx_tracks_title  ON tracks(title);

  CREATE TABLE IF NOT EXISTS art (
    id    TEXT PRIMARY KEY,   -- sha1 of the image bytes (dedup: one blob per unique cover)
    mime  TEXT NOT NULL,
    bytes BLOB NOT NULL
  );

  CREATE TABLE IF NOT EXISTS kv (
    k TEXT PRIMARY KEY,
    v TEXT
  );
`);

const stmt = {
  byPath: db.prepare('SELECT id, mtime_ms, size FROM tracks WHERE path = ?'),
  upsert: db.prepare(`
    INSERT INTO tracks (path, mtime_ms, size, title, artist, album, album_artist, genre, year,
                        track_no, disc_no, duration, codec, container, bitrate, sample_rate,
                        channels, lossless, art_id)
    VALUES (@path, @mtime_ms, @size, @title, @artist, @album, @album_artist, @genre, @year,
            @track_no, @disc_no, @duration, @codec, @container, @bitrate, @sample_rate,
            @channels, @lossless, @art_id)
    ON CONFLICT(path) DO UPDATE SET
      mtime_ms=@mtime_ms, size=@size, title=@title, artist=@artist, album=@album,
      album_artist=@album_artist, genre=@genre, year=@year, track_no=@track_no,
      disc_no=@disc_no, duration=@duration, codec=@codec, container=@container,
      bitrate=@bitrate, sample_rate=@sample_rate, channels=@channels,
      lossless=@lossless, art_id=@art_id
  `),
  allPaths: db.prepare('SELECT id, path FROM tracks'),
  deleteById: db.prepare('DELETE FROM tracks WHERE id = ?'),
  track: db.prepare('SELECT * FROM tracks WHERE id = ?'),
  artHas: db.prepare('SELECT 1 FROM art WHERE id = ?'),
  artPut: db.prepare('INSERT OR IGNORE INTO art (id, mime, bytes) VALUES (?, ?, ?)'),
  artGet: db.prepare('SELECT mime, bytes FROM art WHERE id = ?'),
  pruneArt: db.prepare('DELETE FROM art WHERE id NOT IN (SELECT DISTINCT art_id FROM tracks WHERE art_id IS NOT NULL)'),
};

export function getTrackByPath(p) { return stmt.byPath.get(p); }
export function upsertTrack(row) { return stmt.upsert.run(row); }
export function getTrack(id) { return stmt.track.get(id); }
export function hasArt(id) { return !!stmt.artHas.get(id); }
export function putArt(id, mime, bytes) { stmt.artPut.run(id, mime, bytes); }
export function getArt(id) { return stmt.artGet.get(id); }

export function removeMissing(livePaths) {
  const live = new Set(livePaths);
  let removed = 0;
  for (const row of stmt.allPaths.all()) {
    if (!live.has(row.path)) { stmt.deleteById.run(row.id); removed++; }
  }
  if (removed) stmt.pruneArt.run();
  return removed;
}

export function queryLibrary({ q = '', sort = 'artist' } = {}) {
  const order = {
    artist: 'artist COLLATE NOCASE, album COLLATE NOCASE, disc_no, track_no, title COLLATE NOCASE',
    album: 'album COLLATE NOCASE, disc_no, track_no',
    title: 'title COLLATE NOCASE',
    recent: 'added_at DESC, id DESC',
    duration: 'duration DESC',
  }[sort] || 'artist COLLATE NOCASE, album COLLATE NOCASE, track_no';
  const cols = `id, title, artist, album, album_artist, genre, year, track_no, disc_no,
                duration, codec, container, bitrate, sample_rate, channels, lossless, art_id, path`;
  if (q) {
    const like = `%${q.replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
    return db.prepare(
      `SELECT ${cols} FROM tracks
       WHERE title LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\'
          OR album LIKE ? ESCAPE '\\' OR genre LIKE ? ESCAPE '\\'
       ORDER BY ${order}`
    ).all(like, like, like, like);
  }
  return db.prepare(`SELECT ${cols} FROM tracks ORDER BY ${order}`).all();
}

export function libraryStats() {
  return db.prepare(`
    SELECT COUNT(*) AS tracks,
           COUNT(DISTINCT album)  AS albums,
           COUNT(DISTINCT artist) AS artists,
           COALESCE(SUM(duration), 0) AS seconds,
           COALESCE(SUM(size), 0) AS bytes
    FROM tracks
  `).get();
}
