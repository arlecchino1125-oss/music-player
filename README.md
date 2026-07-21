# ⚡ PULSAR//OS — tape deck edition

A retro-futurist local music player: CRT boot sequence, an audio-reactive
WebGL shader sky, and a cassette deck with physically-correct spinning reels
you can scratch. Zero frameworks, zero native modules, one `npm install`, and
it composes its own demo album if your music folder is empty.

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
│   app.js ── ui state · gestures · keyboard · panels · media-session · persistence               │
│   deck.js ── cassette reel physics · VU needle springs · rotary volume knob ·                   │
│              tilt parallax · CRT boot sequence                                                  │
│   fx.js ── procedural synthwave cover art · spark bursts · toast                                │
│   shader-viz.js ── raw WebGL fragment shader scenes (AURORA TAPE / PLASMA CORE /                │
│                    WARP TUNNEL) fed live bass/mid/treble energies + bass-band beat              │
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
No framework can help you scratch a tape reel; the Web Audio API is the whole
game. `MediaElementAudioSourceNode` decks stream (no full-file decode),
biquad filters give a real parametric EQ with `getFrequencyResponse` drawing
the actual transfer curve, `PannerNode` HRTF does genuine binaural 3D, and the
convolver's impulse response is synthesized in ~15 lines instead of shipping
samples. The background is one raw WebGL fullscreen-quad fragment shader fed
live band energies — no three.js, no build step. Everything else animates via
compositor-friendly CSS transforms driven by CSS variables (`--beat`,
`--tilt-*`) — 60fps on a phone with zero virtual-DOM overhead, ~45 KB of
hand-written JS.

## The toys

- **CRT boot sequence** — PULSAR//OS types out its kernel log (with your real
  library stats) before the deck powers on. Tap to skip.
- **The cassette** — reel packs obey conservation of tape: pack radii follow
  `r = √(rMin² + k·(rMax² − rMin²))`, so the supply reel visibly drains into
  the take-up reel as the track plays, and hub angular speed is `v/r` — the
  skinny pack spins fast, the fat one crawls, just like real tape.
- **Scratchable reels** — grab either reel: angular velocity maps to
  `playbackRate` with pitch preservation off; backwards drags gate-chop
  reverse seeks for the classic chirp.
- **Analog VU meters** — spring-damped needle ballistics driven by real
  per-channel RMS from a stereo splitter, with a peak LED in the red zone.
- **WebGL shader sky** — AURORA TAPE (ribbon curtains lifted by bass), PLASMA
  CORE (interference field), WARP TUNNEL (polar fly-through). All fed live
  bass/mid/treble energies + the beat impulse.
- **Beat-synced everything** — a rolling bass-energy detector drives `--beat`;
  the shell glow, LED ring flare, and shader all ride the same heartbeat.
- **Hardware transport** — chunky press-down buttons, an LED progress ring
  around play, and a rotary volume knob (drag, scroll, or arrow keys).
- **3D flip card** — flip the cassette for TRACK INTEL: codec, container,
  bitrate, sample rate, channels, lossless badge.
- **LED-ladder EQ** — drag the faders; the ladder lights per-band gain and the
  curve behind them is the real combined biquad frequency response.
- **SPATIAL RADAR** — drag the contact blip around a sweeping radar scope to
  fly the mix around your head (HRTF), with reverb + width sliders.
- **Crossfade / gapless** — toggle equal-power crossfades (1–12 s) or leave it
  off for preloaded butt-splice gapless playback. Transitions are serialized
  and race-proof (hammer next all you want).
- **Gestures + keys** — swipe left/right for next/prev, swipe up for the
  queue, double-tap play/pause, tilt parallax on the shell; space/N/P/V/arrows
  on desktop.
- **Live scan telemetry** — rescans stream progress over SSE into the top
  pill; the toast tells you how many threads did the work.
- **Procedural cover art** — tracks with no embedded art get a deterministic
  synthwave sunset seeded from the album name.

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
