// PANE-MASCOT (owner #698/#771) in a real browser, on the built site: the V in the Explore chat header is as tall as Archie and it is alive.
//   VEIL_CHROMIUM=<chrome> VEIL_E2E_PORT=<port> node --test e2e/pane-mascot.spec.mjs      (needs dist-site: npm run build:site)
// Sizes are measured as painted pixels, not read from attributes or boxes: a screenshot of the pair is decoded in the page and the rows each figure paints
// are counted (the V's rounded body is a stroke, so its box is 4 px shorter than what it paints). Boxes are checked as well: Archie's box is his picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, '..', 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 4981);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const reason = !existsSync(join(DIST, 'index.html')) ? 'dist-site is not built; run npm run build:site first'
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

async function open({ reducedMotion }) {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), startServer({ dist: DIST, port: PORT })]);
  const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion, viewport: { width: 1440, height: 900 } });
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    return u.hostname === '127.0.0.1' && u.port === String(PORT) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/#/explore`, { waitUntil: 'load' });
  await page.locator('.chat-head svg.vm').waitFor({ state: 'attached', timeout: 60_000 });
  return { page, browser, server };
}
/** The painted height (px, the page runs at device scale 1) of the V and of Archie: the rows holding any pixel unlike the band's ground, split into the two figures at the first empty column. */
async function painted(page) {
  const png = await page.locator('.chat-head .mode-head-mark').screenshot({ animations: 'disabled' });
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const cv = new OffscreenCanvas(bmp.width, bmp.height);
    const cx = cv.getContext('2d');
    cx.drawImage(bmp, 0, 0);
    const { data, width, height } = cx.getImageData(0, 0, bmp.width, bmp.height);
    const bg = [data[0], data[1], data[2]];
    const ink = (x, y) => { const i = (y * width + x) * 4; return Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 60; };
    const cols = [];
    for (let x = 0; x < width; x++) { let on = false; for (let y = 0; y < height && !on; y++) on = ink(x, y); cols.push(on); }
    const runs = [];
    for (let x = 0; x < width; x++) if (cols[x]) { if (x > 0 && cols[x - 1]) runs[runs.length - 1][1] = x; else runs.push([x, x]); }
    const rows = ([x0, x1]) => { let lo = height, hi = -1; for (let y = 0; y < height; y++) for (let x = x0; x <= x1; x++) if (ink(x, y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); break; } return hi - lo + 1; };
    return { figures: runs.length, heights: runs.map(rows) };
  }, png.toString('base64'));
}
const sample = (page) => page.evaluate(() => {
  const svg = document.querySelector('.chat-head svg.vm');
  const img = document.querySelector('.chat-head img.mascot-img');
  const h = (e) => e.getBoundingClientRect().height;
  return { state: svg.dataset.state, motion: svg.dataset.motion ?? null, running: svg.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length, svgH: h(svg), bodyH: h(svg.querySelector('.vm-body')), imgH: h(img), imgW: img.getBoundingClientRect().width, src: img.getAttribute('src') };
});

test('the V is as tall as Archie in the Explore chat header, Archie is the 2D kit file, and the V keeps moving long after 5 s', { skip: reason || false }, async () => {
  const { page, browser, server } = await open({ reducedMotion: 'no-preference' });
  try {
    // The V holds still while the page starts and for STARTUP_HOLD_MS after, then runs its idle loop (asleep 3 s, waking 0.6 s, done 1.8 s). How long the
    // start takes depends on the machine (Relate is ready at about 8 s here), so wait for the V's own first move, not for a fixed number of seconds.
    const states = new Set();
    const t0 = Date.now();
    let first = await sample(page);
    while (first.state === 'asleep' && Date.now() - t0 < 40_000) { await page.waitForTimeout(250); first = await sample(page); }
    states.add(first.state);
    assert.notEqual(first.state, 'asleep', `the V never left "asleep" in ${Date.now() - t0} ms: the idle loop did not start (startup hold or Relate never finished starting)`);
    // From its first move: 24 x 500 ms, through two whole idle loops (5.4 s each); the V must still be animating in the second half (6 s or more after it first moved)
    let moving = 0;
    for (let i = 0; i < 24; i++) {
      const s = await sample(page);
      states.add(s.state);
      if (i >= 12 && s.running > 0) moving++;
      assert.equal(s.imgH, 28, 'Archie is 28 px high'); // his box is exactly his picture: 28 high at 512 by 411 is 35 wide
      assert.equal(Math.round(s.imgW), 35);
      await page.waitForTimeout(500);
    }
    // The same painted height, measured in one fixed pose: "asleep" (the V's own rest pose, the first of the loop), with the animations held at their start
    // (the breath is 2.5 percent, under 1 px). The pose can change under the screenshot (the nap lasts 3 s), so the pose is read again after it and a
    // measurement taken while it changed is thrown away and repeated.
    let px;
    for (let tries = 0; tries < 20 && !px; tries++) {
      for (let waits = 0; waits < 80 && (await sample(page)).state !== 'asleep'; waits++) await page.waitForTimeout(100);
      const measured = await painted(page);
      if ((await sample(page)).state === 'asleep') px = measured;
    }
    assert.ok(px, 'the V painted height was never measured in one "asleep" pose');
    assert.equal(px.figures, 2, `the pair is two figures: ${JSON.stringify(px)}`);
    assert.ok(Math.abs(px.heights[0] - px.heights[1]) <= 1.5, `V paints ${px.heights[0]} px, Archie ${px.heights[1]} px (V in its asleep pose)`);
    assert.match(first.src, /archie-mascot\.png$/, 'the 2D kit pose, not the 3D laptop render');
    assert.equal(Math.round(first.svgH), 44);
    assert.ok(states.size >= 2, `the V changes pose on its own: ${[...states].join(', ')}`);
    assert.ok(states.has('done') || states.has('waking'), 'it wakes and waves');
    assert.ok(moving > 0, 'after 6 s something in the V is still animating');
  } finally { await browser.close(); await server.close(); }
});

test('reduced motion: the V holds one still frame and nothing in it animates', { skip: reason || false }, async () => {
  const { page, browser, server } = await open({ reducedMotion: 'reduce' });
  try {
    const states = new Set();
    for (let i = 0; i < 16; i++) {
      const s = await sample(page);
      states.add(s.state);
      assert.equal(s.motion, 'off');
      assert.equal(s.running, 0, 'no animation runs');
      await page.waitForTimeout(500);
    }
    assert.deepEqual([...states], ['asleep']);
  } finally { await browser.close(); await server.close(); }
});
