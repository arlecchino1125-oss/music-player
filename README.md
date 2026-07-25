# ◐ LUMEN — an adaptive light chamber for your music

A premium local music player where the interface itself listens: every
track's artwork is distilled into a three-color light rig that re-lights the
whole room, and the lighting, particles, typography glow, and shader sky
breathe with the music's beat, intensity, vocal presence, and spectral
warmth. Zero frameworks, zero native modules, one `npm install`, and it
composes its own demo album if your music folder is empty.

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
│   app.js ── ui state · keyboard · panels · media-session · persistence                          │
│   analysis.js ── AudioMood: energy / bass / vocal presence / treble / spectral                  │
│                  warmth / beat impulse → CSS vars (--pulse --energy --vocal --warmth)           │
│   palette.js ── artwork → hue-quantized light rig (accent / secondary / deep)                   │
│                 applied as CSS vars + shader uniforms; the room re-lights per track             │
│   stage.js ── artwork card drag/flick spring physics + specular tilt · scrub-anywhere           │
│               gesture · long-press focus mode · edge volume light · ember particles             │
│   fx.js ── procedural aura cover art · sparks · toast                                           │
│   shader-viz.js ── raw WebGL scenes (NEBULA / HALO / VOID) lit by the palette,                  │
│                    driven by the mood channels                                                  │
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

## The experience

- **Adaptive light rig** — the artwork is hue-quantized into accent /
  secondary / deep colors; seek bar, progress ring, dock glow, particles,
  album headers, and the shader room all re-light per track (eased over ~2 s,
  like stage lights fading between songs).
- **Mood-reactive everything** — an analysis loop distills the signal into
  perceptual channels: beat impulse (card scale + glow flare), intensity
  (shadow bloom + particle population), vocal presence (title text glow + a
  soft center bloom that opens when a voice enters), spectral warmth (tints
  the bloom between the two accents).
- **Flickable artwork** — the card follows your drag with rotation, springs
  back if released early, and flies off to change tracks past the threshold;
  new art enters on a spring from the far side. Pointer/gyro tilt drives a
  specular sheen across the surface.
- **Scrub anywhere** — drag horizontally on empty stage to scrub with a live
  HUD readout; double-tap to play/pause; swipe up for the queue.
- **Focus mode** — long-press the background (or press F): the chrome fades
  and the room becomes pure light and artwork. Tap to return.
- **Edge volume light** — a hairline of light on the right edge; drag it, or
  just scroll the wheel anywhere. HUD confirms.
- **WebGL scenes** — NEBULA (domain-warped light clouds), HALO (spectral
  rings: bass paints the inner rings, treble the outer), VOID (near-dark
  listening room with a breathing horizon). Film grain + vignette finish.
- **Ember particles** — sparse palette-tinted motes drift upward; beats
  release soft bursts sized by the track's energy.
- **Details flip** — flip the artwork for codec, container, bitrate, sample
  rate, channels, lossless.
- **Hairline EQ** — five dot-faders over the real combined biquad frequency
  response, drawn in the track's palette.
- **Sound field** — drag a light dot around a circular field to fly the mix
  around your head (HRTF), with reverb + width.
- **Crossfade / gapless** — equal-power blends (1–12 s) or preloaded
  butt-splice gapless; transitions serialized and race-proof.
- **Keys** — space, ←/→ seek, ↑/↓ volume, N/P tracks, V scene, F focus.
- **Live scan telemetry** — rescans stream progress over SSE into the top
  pill; the toast reports thread count and timing.
- **Procedural aura art** — tracks with no embedded art get a deterministic
  luminous-orb cover seeded from the album name (which then lights the room).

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
