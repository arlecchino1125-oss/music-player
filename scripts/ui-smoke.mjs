// LUMEN headless smoke test — plays tracks, verifies the adaptive palette,
// flicks the artwork card, drags the EQ, toggles focus mode, checks WebGL.
// Usage: npm start (in another shell) then: node scripts/ui-smoke.mjs
import { chromium } from 'playwright-core';

const SHOT = process.env.SHOT_DIR || '.';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto('http://localhost:5173', { waitUntil: 'load' });
await page.waitForTimeout(2600); // intro fade
await page.screenshot({ path: `${SHOT}/01-library.png` });

const rows = await page.locator('#trackList .track-row').count();
console.log('library rows:', rows);

// play first track → palette should adapt
const accBefore = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--acc-rgb').trim());
await page.locator('#trackList .track-row').first().click();
await page.waitForTimeout(2500);
console.log('playing:', await page.evaluate(() => document.body.classList.contains('playing')));
console.log('now playing:', await page.locator('#npTitle').textContent());
const accAfter = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--acc-rgb').trim());
console.log('palette adapted:', accBefore !== accAfter, `(${accBefore} → ${accAfter})`);

// close sheet → stage screenshot
await page.locator('.dock-btn[data-panel="library"]').click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${SHOT}/02-stage.png` });
console.log('pulse var:', (await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--pulse'))).trim());

// flick the artwork card left → next track
const before = await page.locator('#npTitle').textContent();
const cb = await page.locator('#artCard').boundingBox();
await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(cb.x + cb.width / 2 - i * 30, cb.y + cb.height / 2, { steps: 1 });
await page.mouse.up();
await page.waitForTimeout(1800);
const after = await page.locator('#npTitle').textContent();
console.log('card flick advanced track:', before !== after, `(${before} → ${after})`);

// flip card → details
await page.locator('#flipBtn').click();
await page.waitForTimeout(900);
await page.screenshot({ path: `${SHOT}/03-details.png` });
console.log('details title:', await page.locator('#intelList dd').first().textContent());
await page.locator('#flipBtn').click();
await page.waitForTimeout(500);

// studio: drag first EQ band up
await page.locator('.dock-btn[data-panel="fx"]').click();
await page.waitForTimeout(700);
const band = page.locator('.eq-band').first();
const bb = await band.boundingBox();
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
await page.mouse.down();
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height * 0.2, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOT}/04-studio.png` });
console.log('eq band0 gain:', await page.evaluate(() => window.pulsar.engine.eqGains[0]));

// combo counter should be counting beats
console.log('combo count:', await page.locator('#comboN').textContent());

// theme switch: miku chip → teal light rig
await page.locator('.theme-chip[data-theme="miku"]').click();
await page.waitForTimeout(400);
const themedAcc = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--acc-rgb').trim());
console.log('miku theme applied:', themedAcc === '57,197,187', `(${themedAcc})`);
await page.screenshot({ path: `${SHOT}/07-miku.png` });
await page.locator('.theme-chip[data-theme="osu"]').click();
await page.waitForTimeout(300);

// crossfade + transport next
await page.locator('.switch-track').click();
await page.locator('.dock-btn[data-panel="fx"]').click();
await page.waitForTimeout(500);
await page.locator('#nextBtn').click();
await page.waitForTimeout(1800);
console.log('after next:', await page.locator('#npTitle').textContent());

// focus mode via keyboard
await page.keyboard.press('KeyF');
await page.waitForTimeout(900);
await page.screenshot({ path: `${SHOT}/05-focus.png` });
console.log('focus mode:', await page.evaluate(() => document.body.classList.contains('focus')));
await page.keyboard.press('KeyF');

// scene cycle
await page.locator('#vizModeBtn').click();
await page.waitForTimeout(1000);
await page.screenshot({ path: `${SHOT}/06-halo.png` });

// WebGL rendering check
const lit = await page.evaluate(() => {
  const c = document.getElementById('viz');
  const gl = c.getContext('webgl');
  const px = new Uint8Array(4 * 64 * 64);
  gl.readPixels(0, Math.floor(c.height / 2), 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 20) n++;
  return n;
});
console.log('shader lit pixels (of 4096):', lit);

console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);
