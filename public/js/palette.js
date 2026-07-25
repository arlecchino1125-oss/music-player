// LUMEN // adaptive palette.
// Samples the current artwork, quantizes hues, and derives a three-color
// light rig: `acc` (dominant saturated accent), `acc2` (secondary, hue-distant
// or complementary), `deep` (darkened ambient base). Applied as CSS variables
// and returned as normalized RGB for the shader uniforms.

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  h = ((h % 1) + 1) % 1;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    t = ((t % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
}

export async function extractPalette(url) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = url;
  });
  const N = 32;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, N, N);
  const px = g.getImageData(0, 0, N, N).data;

  // 24 hue buckets, weighted by saturation × mid-luma window
  const bins = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let sumR = 0, sumG = 0, sumB = 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    sumR += r; sumG += gg; sumB += b;
    const [h, s, l] = rgbToHsl(r, gg, b);
    const w = s * (1 - Math.abs(l - 0.5) * 1.6);
    if (w <= 0.05) continue;
    const bin = bins[Math.floor(h * 24) % 24];
    bin.w += w; bin.r += r * w; bin.g += gg * w; bin.b += b * w;
  }
  const n = px.length / 4;
  const avg = [sumR / n, sumG / n, sumB / n];

  const ranked = bins
    .map((b, i) => ({ ...b, i }))
    .filter((b) => b.w > 0)
    .sort((a, b) => b.w - a.w);

  const toColor = (b) => [b.r / b.w, b.g / b.w, b.b / b.w].map(Math.round);
  let acc, acc2;
  if (ranked.length) {
    acc = toColor(ranked[0]);
    const far = ranked.find((b) => {
      const d = Math.abs(b.i - ranked[0].i);
      return Math.min(d, 24 - d) >= 5;
    });
    if (far) acc2 = toColor(far);
  }
  // grayscale / monochrome art → derive an elegant duotone from the average
  if (!acc) {
    const [h] = rgbToHsl(...avg);
    acc = hslToRgb(h + 0.02, 0.45, 0.6);
  }
  if (!acc2) {
    const [h, s] = rgbToHsl(...acc);
    acc2 = hslToRgb(h + 0.12, Math.max(0.35, s * 0.9), 0.55);
  }

  // brighten accents into "light" range, keep deep genuinely dark
  const lift = (rgb, minL) => {
    let [h, s, l] = rgbToHsl(...rgb);
    l = Math.max(minL, Math.min(0.72, l));
    s = Math.min(0.9, s * 1.15 + 0.1);
    return hslToRgb(h, s, l);
  };
  acc = lift(acc, 0.55);
  acc2 = lift(acc2, 0.5);
  const [dh, ds] = rgbToHsl(...avg);
  const deep = hslToRgb(dh, Math.min(0.5, ds * 0.8 + 0.08), 0.07);

  return { acc, acc2, deep };
}

export function applyPalette({ acc, acc2, deep }) {
  const s = document.documentElement.style;
  s.setProperty('--acc', `rgb(${acc.join(',')})`);
  s.setProperty('--acc-rgb', acc.join(','));
  s.setProperty('--acc2', `rgb(${acc2.join(',')})`);
  s.setProperty('--acc2-rgb', acc2.join(','));
  s.setProperty('--deep', `rgb(${deep.join(',')})`);
}
