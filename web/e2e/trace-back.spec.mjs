// BACK-951 (owner #951): a Back button next to the title of the Trace pane takes the reader one step back to the view he had before.
// The owner's test: in Focus mode click two nodes, press Back twice, and each press returns the exact prior view: the subject, the graph's
// size step, the camera framing, the pinned card and the report's highlight. The framing is the zoom, and where the subject sits on the stage
// (read from its pinned card, which is drawn at its node): a picture that comes back settles its nodes again, often elsewhere in the world, so
// the camera put back where it was would frame empty space. Back is disabled (not hidden) with no step behind it, works
// from the keyboard, and the Trace pane still never scrolls sideways at 390 px (#948).
// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium (VEIL_E2E_PORT, default 4992).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4992);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SUBJECT = 'c:ZZ035002';
// the worked example: its Focus picture (40 nodes) and that of the first node the finder clicks in it (86) differ, so each click moves the camera
const EXAMPLE = 'c:ZZ030010';
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

const launch = async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  return { browser, close: async () => { try { await browser.close(); } finally { await server.close(); } } };
};
const newPage = async (browser, viewport, ctx = {}) => {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', userAgent: 'Mozilla/5.0', ...ctx });
  await context.route('**/*', route => (new URL(route.request().url()).origin === ORIGIN ? route.continue() : route.abort()));
  // the camera as drawn: every u_matrix sigma uploads, and the frame it went in (graph-chrome.spec.mjs reads the camera the same way)
  await context.addInitScript(() => {
    const names = new WeakMap();
    window.__frames = 0;
    const frame = () => { window.__frames++; requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
    const p = WebGL2RenderingContext.prototype;
    const get = p.getUniformLocation, set = p.uniformMatrix3fv;
    p.getUniformLocation = function (program, name) { const loc = get.call(this, program, name); if (loc) names.set(loc, name); return loc; };
    p.uniformMatrix3fv = function (loc, transpose, value) {
      if (names.get(loc) === 'u_matrix') { window.__camera = Array.from(value); window.__cameraAt = performance.now(); window.__cameraFrame = window.__frames; }
      return set.call(this, loc, transpose, value);
    };
  });
  return context.newPage();
};

const report = page => page.locator('[data-report]').first();
const back = page => page.locator('[data-report-back]');
const subjectNow = page => report(page).getAttribute('data-subject');
/** The report is on `id` with every section in. */
const settledOn = (page, id) => page.locator(`[data-report][data-subject="${id}"][data-settled="true"]`).waitFor({ timeout: 120_000 });
/** The picture is at rest: sigma drew nothing for a second, over at least 10 animation frames (it draws only while something moves). */
const rest = page => page.waitForFunction(() => window.__cameraAt !== undefined && performance.now() - window.__cameraAt > 1000 && window.__frames - window.__cameraFrame >= 10, null, { timeout: 120_000, polling: 100 });

/** What the reader sees: the subject, the size step, the camera matrix at rest, the pinned card and where it is drawn, and the report section kept on the graph. */
async function viewNow(page) {
  await rest(page);
  return page.evaluate(() => {
    const card = document.querySelector('.node-card-pinned');
    const box = card?.getBoundingClientRect();
    return {
      subject: document.querySelector('[data-report]')?.getAttribute('data-subject'),
      step: document.querySelector('.gc-seg[aria-checked="true"]')?.textContent,
      camera: window.__camera,
      card: card?.querySelector('.node-card-title')?.textContent ?? null,
      cardAt: box ? { x: box.left, y: box.top } : null,
      pinned: document.querySelector('[data-report-section][data-lit="pinned"]')?.getAttribute('data-report-section') ?? null,
    };
  });
}
const sameView = (now, before, what) => {
  assert.equal(now.subject, before.subject, `${what}: the subject`);
  assert.equal(now.step, before.step, `${what}: the size step`);
  assert.equal(now.card, before.card, `${what}: the pinned card`);
  assert.equal(now.pinned, before.pinned, `${what}: the report section kept on the graph`);
  // the zoom: the scale of the camera matrix (its x and y scale terms)
  assert.ok(Math.abs(now.camera[0] - before.camera[0]) < 1e-6 && Math.abs(now.camera[4] - before.camera[4]) < 1e-6, `${what}: the zoom ${now.camera[0]} vs ${before.camera[0]}`);
  // where the subject is drawn: its pinned card, within 2 px
  assert.ok(before.cardAt && now.cardAt, `${what}: the subject's card is drawn`);
  const off = Math.hypot(now.cardAt.x - before.cardAt.x, now.cardAt.y - before.cardAt.y);
  assert.ok(off <= 2, `${what}: the subject is drawn ${off.toFixed(1)} px from where it was (${JSON.stringify(now.cardAt)} vs ${JSON.stringify(before.cardAt)})`);
};

// Node pixels on the stage, to click real nodes: dense clusters of ink (a node's disc is a solid blob, a link a thin line), confirmed by the hover card.
function pngPixels(buf) {
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), channels = buf[25] === 6 ? 4 : 3;
  const chunks = [];
  for (let at = 8; at < buf.length;) {
    const size = buf.readUInt32BE(at), kind = buf.toString('ascii', at + 4, at + 8);
    if (kind === 'IDAT') chunks.push(buf.subarray(at + 8, at + 8 + size));
    at += 12 + size;
  }
  const bytes = inflateSync(Buffer.concat(chunks));
  const stride = w * channels, out = Buffer.alloc(stride * h);
  let src = 0;
  for (let y = 0; y < h; y++) {
    const filter = bytes[src++], row = y * stride;
    for (let x = 0; x < stride; x++) {
      const raw = bytes[src++], left = x >= channels ? out[row + x - channels] : 0, up = y ? out[row + x - stride] : 0, ul = y && x >= channels ? out[row + x - stride - channels] : 0;
      let v = raw;
      if (filter === 1) v += left;
      else if (filter === 2) v += up;
      else if (filter === 3) v += Math.floor((left + up) / 2);
      else if (filter === 4) { const p = left + up - ul, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - ul); v += a <= b && a <= c ? left : b <= c ? up : ul; }
      out[row + x] = v & 255;
    }
  }
  return { w, h, channels, pixels: out };
}
async function ink(page, box) {
  const { w, h, channels, pixels } = pngPixels(await page.screenshot({ clip: box }));
  const away = i => Math.abs(pixels[i] - pixels[0]) + Math.abs(pixels[i + 1] - pixels[1]) + Math.abs(pixels[i + 2] - pixels[2]);
  const points = [];
  for (let y = 8; y < h - 8; y += 2) for (let x = 8; x < w - 8; x += 2) if (away((y * w + x) * channels) > 60) points.push({ x: box.x + x, y: box.y + y });
  return points;
}
async function nodePoints(page, box) {
  const clusters = [];
  for (const { x, y } of await ink(page, box)) {
    if (x < box.x + 30 || x > box.x + box.width - 30 || y < box.y + 70 || y > box.y + box.height - 90) continue;
    let c = clusters.find(k => Math.hypot(k.x - x, k.y - y) <= 10);
    if (!c) clusters.push(c = { x, y, n: 0, sx: 0, sy: 0 });
    c.sx += x; c.sy += y; c.n++; c.x = c.sx / c.n; c.y = c.sy / c.n;
  }
  return clusters.sort((a, b) => b.n - a.n);
}
/** Where the drawn picture sits: the centre of its ink in the stage (a measure of the framing as the reader sees it, nodes included). */
async function inkCentre(page) {
  const box = await page.locator('[data-testid="graph-stage"]').boundingBox();
  const points = await ink(page, box);
  return { x: points.reduce((a, p) => a + p.x, 0) / points.length, y: points.reduce((a, p) => a + p.y, 0) / points.length, n: points.length };
}
/** Click a node of the picture that is not the report's subject, and wait for the report to move to it. Returns its hover words. */
const clickOtherNode = page => clickNode(page, (words, title) => !words.startsWith(`${title},`) && !words.startsWith('Protected person'), true);
/** Click the subject's own node: its card is pinned, and the report stays (no step). */
const clickSubjectNode = page => clickNode(page, (words, title) => words.startsWith(`${title},`), false);
async function clickNode(page, wanted, moves) {
  const before = await subjectNow(page);
  const title = (await report(page).locator('.report-heading h2').innerText()).trim();
  const box = await page.locator('[data-testid="graph-stage"]').boundingBox();
  const card = page.locator('.node-card-hover');
  const shows = () => card.waitFor({ state: 'visible', timeout: 800 }).then(() => true, () => false);
  const away = async () => { await page.mouse.move(box.x + 12, box.y + box.height - 12); await card.waitFor({ state: 'hidden', timeout: 2_000 }).catch(() => {}); };
  for (const { x, y } of (await nodePoints(page, box)).slice(0, 60)) {
    await away();
    await page.mouse.move(x, y);
    if (!await shows()) continue;
    const words = await card.innerText();
    if (!wanted(words, title)) continue;
    // sigma picks the hover asynchronously: the point counts only if its own card shows again after the pointer left
    await away();
    await page.mouse.move(x, y);
    if (!await shows() || await card.innerText() !== words) continue;
    await page.mouse.click(x, y);
    if (moves) await page.waitForFunction(prev => { const s = document.querySelector('[data-report]')?.getAttribute('data-subject'); return !!s && s !== prev; }, before, { timeout: 10_000 });
    else await page.locator('.node-card-pinned').waitFor({ timeout: 10_000 });
    await away();
    return words;
  }
  assert.fail(`a node of the Focus picture ${moves ? 'other than' : 'that is'} the subject can be clicked`);
}

test('the owner\'s test: in Focus mode click two nodes, then Back twice returns each prior view exactly (#951)', { skip, timeout: 600_000 }, async () => {
  const { browser, close } = await launch();
  try {
    const page = await newPage(browser, { width: 1440, height: 900 });
    await page.goto(`${ORIGIN}/#/explore?mode=relate&subject=${EXAMPLE}`);
    await settledOn(page, EXAMPLE);
    await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ state: 'visible', timeout: 60_000 });

    // Back sits next to the title, with a clear name, and is disabled (not hidden) while no step lies behind it
    const button = back(page);
    await button.waitFor({ state: 'visible', timeout: 10_000 });
    assert.match(await button.getAttribute('aria-label') ?? '', /^Back\b/, 'Back has a clear name');
    assert.equal(await button.getAttribute('aria-disabled'), 'true', 'Back is disabled at first');
    assert.equal(await report(page).locator('.report-heading [data-report-back] + h2').count(), 1, 'Back sits right before the title');

    // Focus mode, and one report section kept on the graph: the view the reader starts from
    await page.locator('.gc-seg', { hasText: /^Focus$/ }).click();
    await page.waitForFunction(() => document.querySelector('.gc-seg[aria-checked="true"]')?.textContent === 'Focus');
    const pin = report(page).locator('[data-report-section] .report-pin').first();
    await pin.click();
    await report(page).locator('[data-report-section][data-lit="pinned"]').waitFor({ timeout: 10_000 });
    await button.click({ force: true }); // disabled (Playwright waits for an enabled button, so the press is forced): nothing happens
    assert.equal(await subjectNow(page), EXAMPLE, 'a press with no step behind it changes nothing');
    // the reader zooms in a little: the camera Back must return is his own, not a fit
    const stage = await page.locator('[data-testid="graph-stage"]').boundingBox();
    await rest(page);
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.mouse.wheel(0, -240);
    await page.mouse.move(stage.x + 12, stage.y + stage.height - 12); // off the nodes: no hover card in the picture
    await rest(page);
    await clickSubjectNode(page); // its card shows where the subject is drawn
    assert.equal(await subjectNow(page), EXAMPLE, 'a click on the subject itself keeps the report');
    assert.equal(await button.getAttribute('aria-disabled'), 'true', 'and is no step');
    const v0 = await viewNow(page);
    const ink0 = await inkCentre(page);
    assert.equal(v0.step, 'Focus');
    assert.ok(v0.pinned, 'a section is kept on the graph before the first click');

    // the reader zooms out a little after each click, so every view has its own camera even when a click keeps the same nodes (a click
    // inside one Focus group): each Back then has a framing to return
    const zoomOut = async () => {
      await rest(page);
      // a point of the bare canvas near the middle: a wheel over the pinned card would not reach the graph
      const p = await page.evaluate(({ x, y, width, height }) => {
        for (let r = 0; r < 200; r += 20) for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
          const px = x + width / 2 + dx, py = y + height / 2 + dy;
          if (document.elementFromPoint(px, py)?.tagName === 'CANVAS') return { x: px, y: py };
        }
        return { x: x + width / 2, y: y + height / 2 };
      }, stage);
      await page.mouse.move(p.x, p.y);
      await page.mouse.wheel(0, 120);
      await page.mouse.move(stage.x + 12, stage.y + stage.height - 12);
    };
    await clickOtherNode(page);
    const first = await subjectNow(page);
    await settledOn(page, first);
    assert.equal(await button.getAttribute('aria-disabled'), 'false', 'Back is on once a step lies behind it');
    await zoomOut();
    const v1 = await viewNow(page);
    assert.ok(v1.card, 'the clicked node\'s card is pinned');
    assert.notDeepEqual(v1.camera, v0.camera, 'the click moved the camera (else its return would prove nothing)');

    await clickOtherNode(page);
    const second = await subjectNow(page);
    await settledOn(page, second);
    await zoomOut();
    const v2 = await viewNow(page);
    assert.notEqual(v2.subject, v1.subject);
    assert.notDeepEqual(v2.camera, v1.camera, 'the second click moved the camera');

    // Back once: the view after the first click
    await button.click();
    await settledOn(page, first);
    sameView(await viewNow(page), v1, 'first Back');
    assert.match(page.url(), new RegExp(`subject=${encodeURIComponent(first).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), 'the address agrees with the view');

    // Back again, from the keyboard: the view the reader started from, and nothing behind it
    await button.focus();
    await page.keyboard.press('Enter');
    await settledOn(page, EXAMPLE);
    sameView(await viewNow(page), v0, 'second Back');
    const ink2 = await inkCentre(page);
    console.log(`the drawn picture's ink centre moved ${Math.hypot(ink2.x - ink0.x, ink2.y - ink0.y).toFixed(1)} px (${ink0.n} vs ${ink2.n} ink points): the zoom and the subject's place are the same, the other nodes settle again`);
    assert.equal(await button.getAttribute('aria-disabled'), 'true', 'Back is disabled again with no step behind it');
  } finally { await close(); }
});

test('Back on a phone: a pick from the examples is a step, Back returns, and nothing in Trace scrolls sideways at 390 px (#948)', { skip, timeout: 300_000 }, async () => {
  const { browser, close } = await launch();
  try {
    const page = await newPage(browser, { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
    await page.goto(`${ORIGIN}/#/explore?mode=relate&subject=${SUBJECT}`);
    await page.locator('[data-report]').first().waitFor({ state: 'attached', timeout: 60_000 });
    const opener = page.locator('[data-control="sheet-open"]');
    if (await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
    await settledOn(page, SUBJECT);
    const sideways = () => page.evaluate(() => {
      const panel = document.getElementById('explore-panel-relate');
      const out = [panel, ...panel.querySelectorAll('*')].filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth)
        .map(el => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${el.scrollWidth}>${el.clientWidth}`);
      if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}>${innerWidth}`);
      return out;
    });
    await back(page).waitFor({ state: 'visible', timeout: 10_000 });
    assert.equal(await back(page).getAttribute('aria-disabled'), 'true');
    assert.deepEqual(await sideways(), [], 'nothing scrolls sideways with Back disabled');
    await page.locator('[data-report-menu="examples"]').click();
    await page.locator('[data-report-example="person"]').click();
    await settledOn(page, 'p:W0001');
    assert.equal(await back(page).getAttribute('aria-disabled'), 'false');
    assert.deepEqual(await sideways(), [], 'nothing scrolls sideways with Back on');
    await back(page).click();
    await settledOn(page, SUBJECT);
    assert.equal(await back(page).getAttribute('aria-disabled'), 'true');
  } finally { await close(); }
});
