// PULSAR//OS headless smoke test — boots the UI in Chromium, plays tracks,
// drags the EQ, flips the cassette, cycles shaders, and checks for errors.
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
await page.waitForTimeout(1500);
await page.screenshot({ path: `${SHOT}/00-boot.png` });

// dismiss the boot overlay
await page.locator('#boot').click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${SHOT}/01-shelf.png` });

// library should be visible with tracks
const rows = await page.locator('#trackList .track-row').count();
console.log('library rows:', rows);

// play first track
await page.locator('#trackList .track-row').first().click();
await page.waitForTimeout(2500);
console.log('playing:', await page.evaluate(() => document.body.classList.contains('playing')));
console.log('now playing:', await page.locator('#npTitle').textContent());

// close sheet, screenshot the deck with shader + cassette + VU
await page.locator('.dock-btn[data-panel="library"]').click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${SHOT}/02-deck.png` });

// beat + reels moving
console.log('beat var:', (await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--beat'))).trim());
const rot1 = await page.evaluate(() => document.getElementById('reelL').getAttribute('transform'));
await page.waitForTimeout(400);
const rot2 = await page.evaluate(() => document.getElementById('reelL').getAttribute('transform'));
console.log('reels spinning:', rot1 !== rot2);

// flip card → intel
await page.locator('#flipBtn').click();
await page.waitForTimeout(900);
await page.screenshot({ path: `${SHOT}/03-intel.png` });
console.log('intel title:', await page.locator('#intelList dd').first().textContent());
await page.locator('#flipBtn').click();

// FX console: drag first EQ band up, check engine gain took it
await page.locator('.dock-btn[data-panel="fx"]').click();
await page.waitForTimeout(700);
const band = page.locator('.eq-band').first();
const bb = await band.boundingBox();
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
await page.mouse.down();
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height * 0.2, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOT}/04-console.png` });
console.log('eq band0 gain:', await page.evaluate(() => window.pulsar.engine.eqGains[0]));

// crossfade toggle + next
await page.locator('.switch-track').click();
await page.locator('.dock-btn[data-panel="fx"]').click();
await page.waitForTimeout(500);
await page.locator('#nextBtn').click();
await page.waitForTimeout(2000);
console.log('after next:', await page.locator('#npTitle').textContent());

// shader mode cycle
await page.locator('#vizModeBtn').click();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${SHOT}/05-shader2.png` });

// WebGL background actually rendering? read pixels back
const lit = await page.evaluate(() => {
  const c = document.getElementById('viz');
  const gl = c.getContext('webgl');
  const px = new Uint8Array(4 * 64 * 64);
  gl.readPixels(0, Math.floor(c.height / 2), 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 24) n++;
  return n;
});
console.log('shader lit pixels (of 4096):', lit);

console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);
