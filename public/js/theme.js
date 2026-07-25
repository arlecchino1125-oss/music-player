// KIAI // theme system.
// Anime / rhythm-game presets that take over the light rig, plus ADAPTIVE
// mode which hands control back to the per-track artwork palette (palette.js).
// Every theme is the same three-color rig the whole app runs on.

export const THEMES = {
  osu: {
    label: 'osu!', kana: 'オス',
    acc: [255, 102, 171],   // circle pink
    acc2: [102, 204, 255],  // slider cyan
    deep: [24, 16, 32],
  },
  phantom: {
    label: 'phantom', kana: 'ファントム',
    acc: [255, 0, 64],      // all-out-attack red
    acc2: [244, 242, 238],  // stark white
    deep: [10, 4, 8],
  },
  miku: {
    label: 'miku', kana: 'ミク',
    acc: [57, 197, 187],    // teal 01
    acc2: [255, 95, 162],   // magenta tie
    deep: [6, 20, 22],
  },
  sakura: {
    label: 'sakura', kana: 'サクラ',
    acc: [255, 158, 199],   // blossom
    acc2: [255, 217, 168],  // lantern gold
    deep: [20, 15, 30],
  },
  adaptive: {
    label: 'auto', kana: 'オート',
    adaptive: true,
  },
};

let current = 'osu';
let lastPalette = null;   // most recent artwork palette (for adaptive)

export function themeName() { return current; }

function apply(rig, viz) {
  const s = document.documentElement.style;
  s.setProperty('--acc', `rgb(${rig.acc.join(',')})`);
  s.setProperty('--acc-rgb', rig.acc.join(','));
  s.setProperty('--acc2', `rgb(${rig.acc2.join(',')})`);
  s.setProperty('--acc2-rgb', rig.acc2.join(','));
  s.setProperty('--deep', `rgb(${rig.deep.join(',')})`);
  viz.setPalette({ acc: rig.acc, acc2: rig.acc2, deep: rig.deep });
}

export function setTheme(name, viz) {
  if (!THEMES[name]) name = 'osu';
  current = name;
  document.body.dataset.theme = name;
  const t = THEMES[name];
  if (t.adaptive) {
    if (lastPalette) apply({ acc: lastPalette.acc, acc2: lastPalette.acc2, deep: lastPalette.deep }, viz);
  } else {
    apply(t, viz);
  }
}

/** Called by app.js whenever a new artwork palette is extracted. */
export function onPalette(palette, viz) {
  lastPalette = palette;
  if (THEMES[current].adaptive) {
    apply(palette, viz);
  }
}
