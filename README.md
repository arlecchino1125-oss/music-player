# ⚡ PULSAR // local music engine

A neon, beat-synced, scratch-a-vinyl local music player. Zero frameworks, zero
native modules, one `npm install`, and it composes its own demo album if your
music folder is empty.

```
npm install
npm start          # → http://localhost:5173
```

Drop your own music anywhere under `./music/` (or point `PULSAR_MUSIC` at your
collection) and hit the rescan button — MP3, FLAC, M4A/AAC, OGG/Opus, WAV,
AIFF, WebM all welcome. Embedded ID3/FLAC album art is extracted, deduplicated,
and served straight from the index.

---

## Architecture blueprint

```
┌─────────────────────────────  BROWSER (mobile-first PWA-style UI)  ─────────────────────────────┐
│                                                                                                 │
│   app.js ── ui state · gestures · panels · media-session · localStorage persistence             │
│   fx.js ── vinyl platter physics · liquid-morph play blob · procedural cover art · sparks       │
│   visualizer.js ── FFT scenes (NEON BARS / ORBITAL RINGS / STARBURST) + bass-band beat          │
│                    detector exported to CSS as --beat (whole UI pulses on the kick)             │
│                                                                                                 │
│   engine.js — dual-deck Web Audio graph:                                                        │
│      deckA ─┐                                                                                   │
│             ├→ EQ (5 × peaking biquad: 60/250/1k/4k/12k)                                        │
│      deckB ─┘        → HRTF PannerNode (draggable XY field)                                     │
│                          ├→ dry ────────────────┐                                               │
│                          └→ convolver (procedural IR) → wet ─┤                                  │
│                        compressor ← sum ─────────────────────┘                                  │
│                        master → analyser → destination                                          │
│                                                                                                 │
└───────────────┬────────────────────────────▲────────────────────────────────────────────────────┘
                │ fetch JSON / SSE           │ HTTP 206 Range streams · art blobs
┌───────────────▼────────────────────────────┴────────────────────────────────────────────────────┐
│                                NODE 22 BACKEND (ESM, zero frameworks)                           │
│                                                                                                 │
│   index.js ── raw node:http router · static UI · /api/library /stats /scan                      │
│               /api/stream/:id (byte-range binary streaming, instant scrubbing)                  │
│               /api/art/:id (immutable-cached blobs) · /api/events (SSE scan progress)           │
│                                                                                                 │
│   scanner.js ── main thread walks directories & diffs mtime+size against the index;             │
│                 dirty files fan out in batches to a worker_threads pool                         │
│   scan-worker.js ── music-metadata tag parse + embedded art extraction per thread,              │
│                     art shipped back zero-copy via transferable ArrayBuffers                    │
│   db.js ── node:sqlite (WAL, prepared statements) — tracks table + sha1-deduped art             │
│            blobs + batched transactions; incremental rescans skip unchanged files               │
│                                                                                                 │
│   scripts/gen-demo-tracks.js ── a tiny DSP kit (oscillators, envelopes, noise drums,            │
│            ping-pong delay, soft clipper) that COMPOSES a 6-track / 2-album demo                │
│            library and renders it to RIFF-INFO-tagged WAV on first boot                         │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Why this stack is the right one

**Backend — Node 22, no frameworks, no native deps.**
Heavy file operations here are I/O-bound (directory walks, tag reads) with CPU
spikes (art decode, tag parsing). `worker_threads` gives true parallelism for
the CPU part while the main thread keeps walking the tree; transferable
ArrayBuffers move album art between threads with zero copies. Node 22's
built-in `node:sqlite` is a synchronous, WAL-mode embedded store — perfect for
a local index (no ORM, no server, no node-gyp compile step, installs anywhere).
Incremental scans diff `mtime+size` so a 10k-track rescan touches only what
changed. Streaming is the platform's home game: `fs.createReadStream` +
HTTP Range = seek-anywhere playback with constant memory. A Rust or Go daemon
would buy nothing here but a build toolchain — the bottleneck is the disk, not
the runtime.

**Frontend — the raw Web Platform.**
No framework can help you scratch a vinyl; the Web Audio API is the whole
game. `MediaElementAudioSourceNode` decks stream (no full-file decode),
biquad filters give a real parametric EQ with `getFrequencyResponse` drawing
the actual transfer curve, `PannerNode` HRTF does genuine binaural 3D, and the
convolver's impulse response is synthesized in ~15 lines instead of shipping
samples. Fluid graphics come from compositor-friendly CSS transforms driven by
two CSS variables (`--beat`, `--rot`) plus one full-screen canvas — 60fps on a
phone with zero virtual-DOM overhead. Total frontend payload: ~40 KB of
hand-written JS, no build step, instant load.

## The toys

- **Scratchable vinyl** — grab the platter: angular velocity maps to
  `playbackRate` with pitch preserved off; backwards drags gate-chop reverse
  seeks for the classic chirp. Release and it spins back up to 33⅓.
- **Liquid-morph play button** — a goo-filtered SVG blob whose outline wobbles
  on layered sines and flares on every detected beat; the glyph morphs
  play⇄pause by path interpolation.
- **3D flip card** — flip the deck to see TRACK INTEL: codec, container,
  bitrate, sample rate, channel count, lossless badge.
- **Beat-synced everything** — a rolling bass-energy detector drives `--beat`;
  the vinyl glow, play-button flare, logo dot, and visualizer all ride the
  same heartbeat.
- **Visualizer scenes** — NEON BARS (mirrored spectrum skyline), ORBITAL
  RINGS (radial spectrum + oscilloscope halo), STARBURST (beat-triggered
  particle explosions). Cycle with the bars icon.
- **5-band EQ** — drag the glowing knobs; the curve behind them is the real
  combined biquad frequency response, not a decoration.
- **SPACE // 3D field** — drag the dot around an XY pad to fly the mix around
  your head (HRTF), with reverb + width sliders.
- **Crossfade / gapless** — toggle equal-power crossfades (1–12 s) or leave it
  off for preloaded butt-splice gapless playback. Transitions are serialized
  and race-proof (hammer next all you want).
- **Gestures** — swipe left/right on the stage for next/previous, swipe up for
  the queue, double-tap to play/pause.
- **Live scan telemetry** — rescans stream progress over SSE into the top
  pill; the toast tells you how many threads did the work.
- **Procedural cover art** — tracks with no embedded art get a deterministic
  generative nebula seeded from the album name.

## API

| Endpoint | Description |
| --- | --- |
| `GET /api/library?q=&sort=` | Indexed tracks (search: title/artist/album/genre; sort: artist/album/title/recent) |
| `GET /api/stream/:id` | Byte-range audio streaming |
| `GET /api/art/:id` | Embedded album art (sha1-deduped, immutable-cached) |
| `GET /api/stats` | Library totals + scanner state |
| `POST /api/scan` | Trigger an incremental rescan |
| `GET /api/events` | SSE — live scan progress |

## Dev

```
npm run dev        # --watch restart on server changes
npm run demo       # re-render the synthesized demo album
node scripts/ui-smoke.mjs   # headless Chromium end-to-end smoke test
```

`PORT`, `PULSAR_MUSIC` (library root), and `PULSAR_DATA` (index location) are
all overridable via environment.
