// LUMEN // light chamber.
// Raw WebGL1 fullscreen fragment shader. The palette extracted from the
// current artwork becomes the room's light rig; the AudioMood channels
// (energy / bass / vocal / treble / warmth / beat) drive how it breathes.
// Scenes: NEBULA (domain-warped light clouds), HALO (spectral rings),
// VOID (near-dark listening room).

export const MODES = ['RAYS', 'NEBULA', 'HALO'];

const FRAG = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_energy;
uniform float u_bass;
uniform float u_vocal;
uniform float u_treb;
uniform float u_warmth;
uniform float u_beat;
uniform vec3 u_c1;    // accent
uniform vec3 u_c2;    // secondary accent
uniform vec3 u_deep;  // ambient base
uniform int u_mode;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 19.1; a *= 0.5; }
  return v;
}

vec3 nebula(vec2 uv, vec2 p) {
  float t = u_time * 0.03;
  // domain-warped clouds — slow, weightless
  vec2 q = vec2(fbm(p * 1.3 + t), fbm(p * 1.3 - t * 0.7 + 5.2));
  float n = fbm(p * 1.5 + q * (1.1 + u_bass * 0.7) + t * 0.5);
  float n2 = fbm(p * 2.6 - q * 0.8 - t * 0.3);

  vec3 col = u_deep * 0.9;
  col += u_c1 / 255.0 * smoothstep(0.42, 0.95, n) * (0.30 + u_energy * 0.55);
  col += u_c2 / 255.0 * smoothstep(0.55, 0.98, n2) * (0.18 + u_treb * 0.5);

  // vocal bloom — a soft center light that opens with presence
  float r = length(p * vec2(1.0, 1.25));
  vec3 bloomC = mix(u_c2, u_c1, u_warmth) / 255.0;
  col += bloomC * exp(-r * (3.4 - u_vocal * 1.2)) * (0.10 + u_vocal * 0.5 + u_beat * 0.22);
  return col;
}

vec3 halo(vec2 uv, vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  // concentric hairline rings; radius eased outward on beats
  float rr = r * (13.0 - u_beat * 1.2) - u_time * 0.6;
  float ring = pow(0.5 + 0.5 * sin(rr * 3.14159), 24.0);
  // spectrum paints the rings: bass inside → treble outside
  float band = mix(u_bass, u_treb, smoothstep(0.1, 0.9, r));
  float wob = 1.0 + 0.05 * sin(a * 3.0 + u_time * 0.4) * u_vocal;
  vec3 col = u_deep * 0.8;
  col += mix(u_c1, u_c2, smoothstep(0.0, 1.0, r)) / 255.0
       * ring * wob * (0.25 + band * 1.1) * smoothstep(1.25, 0.2, r);
  col += u_c1 / 255.0 * exp(-r * 5.0) * (0.12 + u_vocal * 0.4 + u_beat * 0.3);
  return col;
}

vec3 rays(vec2 uv, vec2 p) {
  // manga sunburst: angular rays sweeping from center, kicked by the beat
  float a = atan(p.y, p.x);
  float r = length(p);
  float spin = u_time * 0.12;
  float ray = pow(0.5 + 0.5 * sin(a * 14.0 + spin * 6.2831), 3.0 + 8.0 * (1.0 - u_bass));
  float ray2 = pow(0.5 + 0.5 * sin(a * 7.0 - spin * 4.0 + 1.7), 6.0);
  vec3 col = u_deep * 0.85;
  col += u_c1 / 255.0 * ray  * (0.10 + u_energy * 0.45 + u_beat * 0.35) * smoothstep(0.12, 0.85, r);
  col += u_c2 / 255.0 * ray2 * (0.06 + u_treb * 0.4) * smoothstep(0.2, 1.0, r);
  // hot center flash on the kick
  col += mix(u_c1, u_c2, u_warmth) / 255.0 * exp(-r * (4.5 - u_beat)) * (0.12 + u_vocal * 0.4 + u_beat * 0.45);
  // halftone dot field in the dark gaps
  vec2 g = fract(p * 22.0) - 0.5;
  float dot_ = smoothstep(0.22, 0.14, length(g)) * (0.02 + u_energy * 0.05);
  col += u_c2 / 255.0 * dot_ * smoothstep(0.4, 1.2, r);
  return col;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 p = uv * 2.0 - 1.0;
  p.x *= u_res.x / u_res.y;

  vec3 col;
  if (u_mode == 0) col = rays(uv, p);
  else if (u_mode == 1) col = nebula(uv, p);
  else col = halo(uv, p);

  // vignette + fine film grain — the premium finish
  float vig = smoothstep(1.9, 0.5, length(p));
  col *= 0.35 + 0.65 * vig;
  col += (hash(uv * u_res + fract(u_time) * 61.0) - 0.5) * 0.028;
  col = pow(max(col, 0.0), vec3(1.08));
  gl_FragColor = vec4(col, 1.0);
}
`;

const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

export class ShaderViz {
  constructor(canvas, mood) {
    this.canvas = canvas;
    this.mood = mood;
    this.mode = 0;
    this.colors = { c1: [140, 150, 255], c2: [255, 160, 120], deep: [14, 14, 20] };
    this.target = { ...this.colors };
    this.ok = this._initGL();
    this._resize = this._resize.bind(this);
    window.addEventListener('resize', this._resize);
    this._resize();
    requestAnimationFrame((t) => this._frame(t));
  }

  setPalette({ acc, acc2, deep }) {
    // eased in _frame so track changes re-light the room gradually
    this.target = { c1: acc, c2: acc2, deep: deep.map((v) => Math.max(v, 8)) };
  }

  cycleMode() { this.mode = (this.mode + 1) % MODES.length; return MODES[this.mode]; }

  _initGL() {
    const gl = this.canvas.getContext('webgl', {
      antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: true,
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
    this.u = Object.fromEntries(
      ['u_res', 'u_time', 'u_energy', 'u_bass', 'u_vocal', 'u_treb', 'u_warmth', 'u_beat', 'u_c1', 'u_c2', 'u_deep', 'u_mode']
        .map((n) => [n, gl.getUniformLocation(prog, n)]));
    return true;
  }

  _resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(innerWidth * dpr);
    this.canvas.height = Math.floor(innerHeight * dpr);
    this.gl?.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  _frame(t) {
    requestAnimationFrame((tt) => this._frame(tt));
    if (!this.ok) return;
    // ease palette toward target — the room re-lights over ~2s
    for (const k of ['c1', 'c2', 'deep']) {
      this.colors[k] = this.colors[k].map((v, i) => v + (this.target[k][i] - v) * 0.02);
    }
    const gl = this.gl, m = this.mood;
    gl.uniform2f(this.u.u_res, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.u.u_time, t / 1000);
    gl.uniform1f(this.u.u_energy, m.energy);
    gl.uniform1f(this.u.u_bass, m.bass);
    gl.uniform1f(this.u.u_vocal, m.vocal);
    gl.uniform1f(this.u.u_treb, m.treble);
    gl.uniform1f(this.u.u_warmth, m.warmth);
    gl.uniform1f(this.u.u_beat, m.beat);
    gl.uniform3f(this.u.u_c1, ...this.colors.c1);
    gl.uniform3f(this.u.u_c2, ...this.colors.c2);
    gl.uniform3f(this.u.u_deep, ...this.colors.deep.map((v) => v / 255)); // deep is pre-normalized in GLSL
    gl.uniform1i(this.u.u_mode, this.mode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
