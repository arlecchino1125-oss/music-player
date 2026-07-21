// PULSAR//OS // shader visualizer.
// Raw WebGL1 fullscreen-quad fragment shader, fed live band energies
// (bass / mid / treble) + beat impulse from the engine's AnalyserNode.
// Three scenes: AURORA TAPE, PLASMA CORE, WARP TUNNEL.
// Also owns beat detection, exported to the DOM as the --beat CSS variable.

export const MODES = ['AURORA TAPE', 'PLASMA CORE', 'WARP TUNNEL'];

const FRAG = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_bass;
uniform float u_mid;
uniform float u_treb;
uniform float u_beat;
uniform int u_mode;

// palette: amber / pink / blue on near-black
vec3 AMBER = vec3(1.0, 0.478, 0.094);
vec3 PINK  = vec3(1.0, 0.18, 0.533);
vec3 BLUE  = vec3(0.086, 0.784, 1.0);

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.7; a *= 0.5; }
  return v;
}

vec3 aurora(vec2 uv) {
  // drifting ribbon curtains, lifted by bass, shimmered by treble
  vec3 col = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float y = uv.y - 0.55 - fi * 0.12
      + fbm(vec2(uv.x * 2.2 + u_time * (0.08 + fi * 0.03), u_time * 0.05 + fi * 7.0)) * (0.34 + u_bass * 0.5);
    float band = exp(-y * y * (26.0 - u_bass * 12.0));
    vec3 c = i == 0 ? AMBER : (i == 1 ? PINK : BLUE);
    col += c * band * (0.34 + u_mid * 0.7);
  }
  col += BLUE * u_treb * 0.25 * fbm(uv * 9.0 + u_time * 0.4);
  // star grain
  float star = step(0.9975, hash(floor(uv * u_res * 0.5))) * (0.4 + u_treb);
  col += vec3(star);
  return col * (0.75 + u_beat * 0.5);
}

vec3 plasma(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  p.x *= u_res.x / u_res.y;
  float t = u_time * 0.5;
  float v = sin(p.x * 3.0 + t) + sin(p.y * 3.4 - t * 1.2)
    + sin(length(p * (3.0 + u_bass * 3.0)) * 4.0 - t * 2.0)
    + fbm(p * 3.0 + t * 0.3) * 2.0;
  v *= 0.5;
  vec3 col = AMBER * (0.5 + 0.5 * sin(v * 3.14159 + u_bass * 3.0))
           + PINK  * (0.5 + 0.5 * sin(v * 3.14159 + 2.1 + u_mid * 4.0))
           + BLUE  * (0.5 + 0.5 * sin(v * 3.14159 + 4.2 + u_treb * 5.0));
  col *= 0.33;
  float pulse = exp(-length(p) * (2.4 - u_beat * 1.2));
  col += AMBER * pulse * u_beat * 0.8;
  return col * (0.55 + u_mid * 0.6);
}

vec3 tunnel(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  p.x *= u_res.x / u_res.y;
  float a = atan(p.y, p.x);
  float r = length(p) + 0.0001;
  float z = 0.35 / r + u_time * (0.9 + u_bass * 2.0);
  float rings = sin(z * 6.2831) * 0.5 + 0.5;
  float spokes = sin(a * 8.0 + u_time * 0.7) * 0.5 + 0.5;
  vec3 col = mix(AMBER, PINK, rings) * pow(rings, 2.0) * 0.7
           + BLUE * pow(spokes * rings, 3.0) * (0.4 + u_treb);
  col *= smoothstep(1.6, 0.25, r);           // vignette toward edges
  col *= 0.4 + u_mid * 0.8 + u_beat * 0.5;
  col += AMBER * exp(-r * 7.0) * (0.3 + u_bass);
  return col;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec3 col;
  if (u_mode == 0) col = aurora(uv);
  else if (u_mode == 1) col = plasma(uv);
  else col = tunnel(uv);
  // scanline-friendly gamma + floor
  col = pow(col, vec3(1.1));
  gl_FragColor = vec4(col, 1.0);
}
`;

const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

export class ShaderViz {
  constructor(canvas, engine) {
    this.canvas = canvas;
    this.engine = engine;
    this.mode = 0;
    this.freq = null;
    this.energyHist = [];
    this.beat = 0;
    this.lastBeatAt = 0;
    this.bands = { bass: 0, mid: 0, treb: 0 };
    this.ok = this._initGL();
    this._resize = this._resize.bind(this);
    window.addEventListener('resize', this._resize);
    this._resize();
    requestAnimationFrame((t) => this._frame(t));
  }

  _initGL() {
    const gl = this.canvas.getContext('webgl', {
      antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: true, // lets tests/screenshots read pixels
    });
    if (!gl) return false;
    this.gl = gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error('shader:', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = sh(gl.VERTEX_SHADER, VERT);
    const fs = sh(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = Object.fromEntries(['u_res', 'u_time', 'u_bass', 'u_mid', 'u_treb', 'u_beat', 'u_mode']
      .map((n) => [n, gl.getUniformLocation(prog, n)]));
    return true;
  }

  _resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.5); // shader fill-rate friendly
    this.canvas.width = Math.floor(innerWidth * dpr);
    this.canvas.height = Math.floor(innerHeight * dpr);
    this.gl?.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  cycleMode() { this.mode = (this.mode + 1) % MODES.length; return MODES[this.mode]; }

  _analyse() {
    const an = this.engine.analyser;
    if (!an) return;
    if (!this.freq || this.freq.length !== an.frequencyBinCount) {
      this.freq = new Uint8Array(an.frequencyBinCount);
    }
    an.getByteFrequencyData(this.freq);
    const binHz = this.engine.ctx.sampleRate / an.fftSize;
    const avgBand = (lo, hi) => {
      const a = Math.max(1, Math.floor(lo / binHz)), b = Math.min(this.freq.length, Math.floor(hi / binHz));
      let s = 0;
      for (let i = a; i < b; i++) s += this.freq[i];
      return b > a ? s / (b - a) / 255 : 0;
    };
    // smoothed band energies for the shader
    const k = 0.25;
    this.bands.bass += (avgBand(20, 140) - this.bands.bass) * k;
    this.bands.mid += (avgBand(300, 2000) - this.bands.mid) * k;
    this.bands.treb += (avgBand(4000, 12000) - this.bands.treb) * k;

    // beat detection: bass energy vs rolling mean
    const lo = Math.max(1, Math.floor(20 / binHz)), hi = Math.max(lo + 1, Math.floor(130 / binHz));
    let e = 0;
    for (let i = lo; i < hi; i++) e += this.freq[i] * this.freq[i];
    e /= (hi - lo);
    this.energyHist.push(e);
    if (this.energyHist.length > 45) this.energyHist.shift();
    const avg = this.energyHist.reduce((a, b) => a + b, 0) / this.energyHist.length;
    const now = performance.now();
    if (e > avg * 1.38 && e > 900 && now - this.lastBeatAt > 220) {
      this.lastBeatAt = now;
      this.beat = 1;
    }
    this.beat *= 0.90;
    document.documentElement.style.setProperty('--beat', this.beat.toFixed(3));
  }

  _frame(t) {
    requestAnimationFrame((tt) => this._frame(tt));
    if (!this.ok) return;
    this._analyse();
    const gl = this.gl;
    gl.uniform2f(this.u.u_res, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.u.u_time, t / 1000);
    gl.uniform1f(this.u.u_bass, this.bands.bass);
    gl.uniform1f(this.u.u_mid, this.bands.mid);
    gl.uniform1f(this.u.u_treb, this.bands.treb);
    gl.uniform1f(this.u.u_beat, this.beat);
    gl.uniform1i(this.u.u_mode, this.mode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
