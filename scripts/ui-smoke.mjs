import { chromium } from 'playwright-core';

const SHOT = process.env.SHOT_DIR || '.';
const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto('http://localhost:5173', { waitUntil: 'load' });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${SHOT}/01-boot.png` });

// library should be visible with 6 tracks
const rows = await page.locator('#trackList .track-row').count();
console.log('library rows:', rows);

// play first track
await page.locator('#trackList .track-row').first().click();
await page.waitForTimeout(2500);
const playing = await page.evaluate(() => document.body.classList.contains('playing'));
console.log('playing:', playing);
const npTitle = await page.locator('#npTitle').textContent();
console.log('now playing:', npTitle);

// close sheet, screenshot the stage with visualizer
await page.locator('.dock-btn[data-panel="library"]').click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${SHOT}/02-playing.png` });

// beat var should be moving
const beat = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--beat'));
console.log('beat var:', beat.trim());

// flip card
await page.locator('#flipBtn').click();
await page.waitForTimeout(900);
await page.screenshot({ path: `${SHOT}/03-intel.png` });
const intel = await page.locator('#intelList dd').first().textContent();
console.log('intel title:', intel);
await page.locator('#flipBtn').click();

// FX panel: EQ curve + space pad
await page.locator('.dock-btn[data-panel="fx"]').click();
await page.waitForTimeout(700);
// drag first EQ band up
const band = page.locator('.eq-band').first();
const bb = await band.boundingBox();
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
await page.mouse.down();
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height * 0.2, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOT}/04-fx.png` });
const eqGain = await page.evaluate(() => window.__eng?.eqGains?.[0]);
console.log('eq band0 (via engine, may be undefined if not exposed):', eqGain);

// crossfade toggle
await page.locator('.switch-track').click();
await page.waitForTimeout(300);

// next track via transport
await page.locator('.dock-btn[data-panel="fx"]').click(); // close
await page.waitForTimeout(500);
await page.locator('#nextBtn').click();
await page.waitForTimeout(2000);
console.log('after next:', await page.locator('#npTitle').textContent());

// visualizer mode cycle
await page.locator('#vizModeBtn').click();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${SHOT}/05-rings.png` });

// audio actually audible? check analyser energy
const energy = await page.evaluate(() => new Promise((res) => {
  const c = document.querySelector('canvas#viz');
  // sample the viz canvas for non-black pixels as a proxy for live rendering
  const g = c.getContext('2d');
  const d = g.getImageData(0, 0, c.width, Math.min(c.height, 400)).data;
  let lit = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 40) lit++;
  res(lit);
}));
console.log('viz lit pixels:', energy);

console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
