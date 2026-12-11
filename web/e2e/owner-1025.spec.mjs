// OWNER-1025 (owner #1025): the side panel's edge resizes it, and unsaved work asks before it is lost. Measured in a real browser. Build with npm run build:site, then run with VEIL_CHROMIUM set to an
// installed Chromium:
//   VEIL_CHROMIUM=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome VEIL_E2E_PORT=4978 node --test e2e/owner-1025.spec.mjs      (VEIL_E2E_DIST serves another build; VEIL_EVIDENCE=<dir> keeps screenshots)
//   1 drag the panel's left edge: no icon or grip, col-resize, an accent line only on hover and while dragging, the width follows, the limits hold, it lasts for this tab (a reload keeps it, a new tab opens at
//     the default), the keys work (Left widens, Right narrows, Home resets), the graph takes the new size without moving a camera the reader set, and nothing scrolls sideways
//   2 the limits at a narrower window, a waiting bar is not drawn with the desktop panel closed (no sideways scroll at 1366 and 901), and no edge (nor sideways scroll) in the stacked layout and on a phone, where an unsaved bar fits the sheet
//   3 the leave warning: armed by a question, a Trace company or a pinned card and by nothing else; off at the start, after Save case, and by in-app navigation; the browser's own dialog
//     with no words of ours; after a reload the bar offers Restore, Save as case and Discard: Restore brings back the Trace company and the chat, Save as case adds the Trace row (not the chat's, already saved)
//   4 a question asked in Ask: after a reload Restore brings the chat back and lights the same nodes on the graph; Discard adds no row and the bar stays gone
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0. Never use getByRole here (OWNER-973-FIX): every control is found by [data-control] or CSS.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = process.env.VEIL_E2E_DIST || fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4978);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const chrome = process.env.VEIL_CHROMIUM;
const EVIDENCE = process.env.VEIL_EVIDENCE || '';
const skip = !existsSync(`${DIST}/index.html`) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;
if (skip) console.log(`e2e skip: ${skip}`);

const WIDTH_KEY = 'veil:explore:panel-w:v1';
const UNSAVED_KEY = 'veil:explore:unsaved:v1';

let server;
let browser;
before(async () => {
  if (skip) return;
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  server = await startServer({ dist: DIST, port: PORT });
  browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (EVIDENCE) mkdirSync(EVIDENCE, { recursive: true });
});
after(async () => { await browser?.close(); await server?.close(); });

/**
 * A fresh browser context at the given size (reduced motion, so a transition is over the moment a state is read), every outside request refused. `init` runs before the page's own scripts. The page records
 * the camera of the graph (the matrix sigma draws with) so the spec can tell a camera that moved from one that stayed.
 */
async function visit(width, height, fn, { init, arg } = {}) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
  const foreign = [];
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    foreign.push(u.href);
    return route.abort();
  });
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
  if (init) await context.addInitScript(init, arg); // a function and its one argument: Playwright serialises the function, so it may not be a bound one
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await fn(page, { phone, context });
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally {
    await context.close();
  }
}

/** Explore with its graph drawn; on a phone the sheet is opened, because the bar and the chat live in it. */
async function openExplore(page, phone, hash = '#/explore') {
  await page.goto(`${ORIGIN}/${hash}`, { waitUntil: 'load' });
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
  const opener = page.locator('[data-control="sheet-open"]');
  if (phone && await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  await page.locator('[data-control="save-case"]').waitFor({ state: 'visible', timeout: 30_000 });
}
const shot = (page, name) => (EVIDENCE ? page.screenshot({ path: `${EVIDENCE}/${name}.png`, animations: 'disabled' }) : null);
/**
 * Two frames pass. The spec runs with reduced motion, and theme/motion.css then gives every property a .01 ms transition, so a size read the moment after a change (a key, a release) still
 * has the old size until the next frame. Every read of a box waits for that.
 */
const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const rect = async (page, selector) => { await frames(page); return page.locator(selector).first().evaluate((e) => e.getBoundingClientRect().toJSON()); };
const panelWidth = async (page) => (await rect(page, '.explore-chat')).width;
const stageWidth = async (page) => (await rect(page, '.explore-stage')).width;
const edge = (page) => page.locator('[role="separator"][data-explore="panel-edge"]');
const main = (page) => page.locator('main.explore');
const within = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

/** The picture is at rest: sigma drew nothing for a second, over at least 10 animation frames (it draws only while something moves). */
const rest = (page) => page.waitForFunction(() => window.__cameraAt !== undefined && performance.now() - window.__cameraAt > 1000 && window.__frames - window.__cameraFrame >= 10, null, { timeout: 120_000, polling: 100 });
/**
 * The camera as drawn now, read from the matrix sigma draws with (m = scale * 1/ratio * translate(-x, -y), no rotation): the centre it looks at is (-m6/m0, -m7/m4), and m0 * width / 2 is the
 * zoom in pixels per world unit. The centre is the camera's own state. The zoom in pixels is not: sigma fits the graph to the stage, so with the camera untouched it still follows the stage's
 * width when the stage is squarer than the graph (see the keys section of test 1).
 */
const camera = (page) => page.evaluate(() => {
  const canvas = document.querySelector('[data-testid="graph-stage"] canvas');
  const m = window.__camera;
  return { m, width: canvas.clientWidth, height: canvas.clientHeight, zoom: m[0] * canvas.clientWidth / 2, cx: -m[6] / m[0], cy: -m[7] / m[4], at: window.__cameraAt };
});

/** What leaves a box or scrolls sideways: the page, the page's own box, the panel and anything in the panel that a reader could scroll (P-45). */
const sideways = async (page) => { await frames(page); return page.evaluate(() => {
  const out = [];
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth + 1) out.push(`the page scrolls sideways (${root.scrollWidth} > ${root.clientWidth})`);
  for (const sel of ['main.explore', '.explore-chat', '.explore-stage']) {
    const e = document.querySelector(sel);
    if (e && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'hidden') out.push(`${sel} scrolls sideways (${e.scrollWidth} > ${e.clientWidth})`);
  }
  const panel = document.querySelector('.explore-chat');
  for (const e of panel?.querySelectorAll('*') ?? []) {
    if (e.closest('[hidden]') || e.clientWidth === 0) continue;
    const ox = getComputedStyle(e).overflowX;
    if (e.scrollWidth > e.clientWidth + 1 && (ox === 'auto' || ox === 'scroll')) out.push(`${e.tagName.toLowerCase()}.${e.className} scrolls sideways (${e.scrollWidth} > ${e.clientWidth})`);
  }
  return out;
}); };
/** What of the panel's controls and text leaves the panel's own box. */
const strays = async (page) => { await frames(page); return page.locator('.explore-chat').first().evaluate((panel) => {
  const box = panel.getBoundingClientRect();
  const out = [];
  for (const e of panel.querySelectorAll('button, a, p, h1, h2, h3, li, input, [data-explore="unsaved"]')) {
    if (e.closest('[hidden]')) continue;
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.left < box.left - 0.5 || r.right > box.right + 0.5) out.push(`${e.tagName.toLowerCase()}.${e.className} ${Math.round(r.left)}..${Math.round(r.right)} outside ${Math.round(box.left)}..${Math.round(box.right)}`);
  }
  return out;
}); };

/** A saved-nothing record a reload would find, planted once per tab (a reload of the same tab keeps it, as the page itself does). */
const PLANTED = { v: 1, mode: 'relate', d: 'demo', name: 'Brindle Property Ltd, Trace, 1k', report: { t: 'c:ZZ030010', name: 'Brindle Property Ltd' }, view: null, example: null, chat: null };
const plant = ([key, value]) => { if (!sessionStorage.getItem('planted')) { sessionStorage.setItem('planted', '1'); sessionStorage.setItem(key, JSON.stringify(value)); } };

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 1 the edge, at 1440 px

test('1 dragging the panel edge resizes it; the keys do too; it lasts for this tab; the graph and the page keep still', { skip, timeout: 900_000 }, async () => {
  await visit(1440, 900, async (page, { context }) => {
    await openExplore(page, false);
    await rest(page);

    // the default is the fixed width of OWNER-987 (a quarter of the window, 360 px at 1440), and the edge is there with its value and nothing in it
    const start = await panelWidth(page);
    within(start, 360, 1, 'the default width at 1440');
    assert.equal(await edge(page).count(), 1, 'one edge');
    assert.equal(await page.locator('.explore [data-split-handle], .explore .explore-split').count(), 0, 'none of the old divider is back');
    const facts = await edge(page).evaluate((e) => ({
      kids: e.children.length, text: e.textContent, label: e.getAttribute('aria-label'), orient: e.getAttribute('aria-orientation'), tab: e.tabIndex,
      min: Number(e.getAttribute('aria-valuemin')), max: Number(e.getAttribute('aria-valuemax')), now: Number(e.getAttribute('aria-valuenow')),
      cursor: getComputedStyle(e).cursor, w: e.getBoundingClientRect().width, line: getComputedStyle(e, '::after').opacity, lineW: getComputedStyle(e, '::after').width, content: getComputedStyle(e, '::after').content,
    }));
    assert.equal(facts.kids, 0, 'no icon, grip or button inside the edge');
    assert.equal(facts.text, '', 'no text on the edge');
    assert.equal(facts.orient, 'vertical');
    assert.equal(facts.tab, 0, 'the edge is a Tab stop');
    assert.ok(facts.label && facts.label.length > 3, 'the edge has a name');
    assert.equal(facts.cursor, 'col-resize', 'the cursor over the edge is col-resize');
    assert.ok(facts.w >= 10 && facts.w <= 16, `a thin zone (${facts.w} px)`);
    assert.equal(facts.line, '0', 'no accent line at rest');
    assert.equal(facts.lineW, '2px', 'the line is 2 px');
    assert.equal(facts.min, 336, 'aria-valuemin is the smallest, 21rem');
    assert.equal(facts.max, 768, 'aria-valuemax at 1440 is 48rem');
    within(facts.now, start, 1, 'aria-valuenow is the panel width');
    const zone = await rect(page, '[data-explore="panel-edge"]');
    const x0 = Math.round(zone.left + zone.width / 2);
    const y0 = Math.round(zone.top + zone.height / 2);
    assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute('data-explore'), [x0, y0]), 'panel-edge', 'the edge is the top element where the pointer is (nothing covers it, and it covers no graph)');
    assert.ok(zone.right <= (await rect(page, '.explore-chat')).left + 6 && zone.left < (await rect(page, '.explore-chat')).left, 'the zone sits over the gap and the panel border, not over the graph');

    // the accent line shows on hover and goes with the pointer
    await page.mouse.move(x0, y0);
    assert.equal(await edge(page).evaluate((e) => getComputedStyle(e, '::after').opacity), '1', 'the line shows under the pointer');
    await page.mouse.move(x0 - 200, y0);
    assert.equal(await edge(page).evaluate((e) => getComputedStyle(e, '::after').opacity), '0', 'and goes when the pointer leaves');
    await shot(page, 'edge-1440-rest');

    // drag 120 px left: the panel is 120 px wider, the graph's stage 120 px narrower, the page is marked while it runs
    const stage0 = await stageWidth(page);
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x0 - 60, y0, { steps: 4 });
    assert.equal(await main(page).getAttribute('data-resizing'), '', 'the page is marked while the drag runs');
    assert.equal(await edge(page).evaluate((e) => getComputedStyle(e, '::after').opacity), '1', 'the line shows while dragging');
    await page.mouse.move(x0 - 120, y0, { steps: 4 });
    await page.mouse.up();
    assert.equal(await main(page).getAttribute('data-resizing'), null, 'and the mark is gone when it ends');
    within(await panelWidth(page), start + 120, 2, 'the panel after a 120 px drag');
    within(await stageWidth(page), stage0 - 120, 2, 'the graph stage after the drag');
    within(Number(await edge(page).getAttribute('aria-valuenow')), start + 120, 2, 'aria-valuenow follows');
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), WIDTH_KEY), String(Math.round(await panelWidth(page))), 'the width is kept in sessionStorage');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), WIDTH_KEY), null, 'and not in localStorage');
    assert.deepEqual(await sideways(page), [], 'no sideways scroll after the drag');
    // the graph took its new size through its own resize and is drawn, at rest, and the camera stops soon after the release
    await rest(page);
    const fitted = await page.evaluate(() => { const c = document.querySelector('[data-testid="graph-stage"] canvas'); const s = document.querySelector('.explore-stage'); return [c.clientWidth, s.clientWidth]; });
    within(fitted[0], fitted[1], 1, 'the graph canvas is the stage width');
    const rested = await camera(page);
    await page.waitForTimeout(1500);
    assert.deepEqual((await camera(page)).m, rested.m, 'the camera does not move again after it came to rest (no late re-fit)');
    await shot(page, 'edge-1440-dragged');

    // the limits: far left stops at 768, far right at 336
    await page.mouse.move(x0 - 120, y0);
    await page.mouse.down();
    await page.mouse.move(2, y0, { steps: 6 });
    await page.mouse.up();
    within(await panelWidth(page), 768, 1, 'the widest');
    assert.deepEqual(await sideways(page), [], 'no sideways scroll at the widest');
    assert.deepEqual(await strays(page), [], 'nothing in the panel leaves it at the widest');
    const wide = await rect(page, '[data-explore="panel-edge"]');
    await page.mouse.move(wide.left + wide.width / 2, y0);
    await page.mouse.down();
    await page.mouse.move(1438, y0, { steps: 6 });
    await page.mouse.up();
    within(await panelWidth(page), 336, 1, 'the narrowest');
    assert.deepEqual(await sideways(page), [], 'no sideways scroll at the narrowest');
    assert.deepEqual(await strays(page), [], 'nothing in the panel leaves it at the narrowest');
    await shot(page, 'edge-1440-narrowest');

    // a reload of this tab keeps the width; a new tab (own sessionStorage) opens at the default
    const kept = await panelWidth(page);
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
    within(await panelWidth(page), kept, 1, 'the width after a reload of the same tab');
    const other = await context.newPage();
    await other.goto(`${ORIGIN}/#/explore`, { waitUntil: 'load' });
    await other.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
    within(await panelWidth(other), 360, 1, 'a new tab opens at the default');
    assert.equal(await other.evaluate((k) => sessionStorage.getItem(k), WIDTH_KEY), null, 'and has kept nothing');
    await other.close();

    // the keys: Left widens by 16, Right narrows by 16, Home goes back to the default (and forgets the width)
    await page.bringToFront(); // the new tab above was in front for a moment: keys go to the page in front
    await edge(page).focus();
    assert.equal(await edge(page).evaluate((e) => getComputedStyle(e, '::after').opacity), '1', 'keyboard focus shows the line too');
    await page.keyboard.press('ArrowLeft');
    within(await panelWidth(page), kept + 16, 1, 'ArrowLeft widens by one step');
    within(Number(await edge(page).getAttribute('aria-valuenow')), kept + 16, 1, 'aria-valuenow after ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    within(await panelWidth(page), kept + 16, 1, 'ArrowRight narrows by one step');
    await page.keyboard.press('Home');
    within(await panelWidth(page), 360, 1, 'Home is the default again');
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), WIDTH_KEY), null, 'Home forgets the kept width');
    assert.equal(await main(page).evaluate((e) => e.style.getPropertyValue('--panel-w')), '', 'and nothing is written on the page: the CSS default is back');

    // a camera the reader set stays: zoom with the wheel at a point off the middle (so the camera's centre moves too, and a re-fit to the graph would be seen), then resize with the keys
    await rest(page);
    const cv = await rect(page, '[data-testid="graph-stage"] canvas');
    const before = await camera(page);
    await page.mouse.move(cv.left + cv.width * 0.3, cv.top + cv.height * 0.4);
    await page.mouse.wheel(0, -300);
    await page.waitForFunction((at) => window.__cameraAt > at, before.at, { timeout: 30_000 });
    await rest(page);
    const zoomed = await camera(page);
    assert.ok(Math.abs(zoomed.zoom / before.zoom - 1) > 0.05, 'the wheel moved the camera');
    const moved = Math.hypot(zoomed.cx - before.cx, zoomed.cy - before.cy);
    assert.ok(moved > 1e-3, `the wheel moved the camera's centre (${moved}), so a re-fit would show`);
    await edge(page).focus();
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowLeft');
    within(await panelWidth(page), 360 + 64, 1, 'four steps wider');
    await page.waitForTimeout(2500);
    await rest(page);
    const after = await camera(page);
    assert.ok(after.width < zoomed.width - 40, `the canvas is narrower (${after.width} < ${zoomed.width})`);
    const drift = Math.hypot(after.cx - zoomed.cx, after.cy - zoomed.cy);
    assert.ok(drift < moved / 100, `the camera still looks at the centre the reader chose (it moved ${drift}; the wheel had moved it ${moved}): the graph was not re-fitted against the gesture`);
    // the zoom: sigma draws the graph inside the stage, so with the camera untouched the picture follows the stage's width (stage squarer than the graph) or stays (stage wider): never anything else
    const k = after.zoom / zoomed.zoom;
    const w = after.width / zoomed.width;
    assert.ok(Math.min(Math.abs(k - w), Math.abs(k - 1)) < 0.02, `the reader's zoom was kept (the picture went ${k} times its size, the stage ${w} times its width)`);
    assert.deepEqual(await sideways(page), [], 'no sideways scroll after the keys');
  }, { init: plant, arg: [UNSAVED_KEY, PLANTED] });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 2 other widths

test('2 a narrower window caps the panel to leave the graph room; the stacked layout and the phone have no edge and no sideways scroll', { skip, timeout: 600_000 }, async () => {
  // 1100: the grid is 1068, so the panel stops 32rem (512 px) short of it: 540 px
  await visit(1100, 800, async (page) => {
    await openExplore(page, false);
    within(await panelWidth(page), 336, 1, '1100: the default');
    assert.equal(await edge(page).getAttribute('aria-valuemax'), '540', '1100: the most is 540');
    const zone = await rect(page, '[data-explore="panel-edge"]');
    const y = Math.round(zone.top + zone.height / 2);
    await page.mouse.move(zone.left + zone.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(2, y, { steps: 6 });
    await page.mouse.up();
    within(await panelWidth(page), 540, 1, '1100: the widest');
    within(await stageWidth(page), 512, 2, '1100: the graph keeps 512 px');
    assert.deepEqual(await sideways(page), [], '1100: no sideways scroll at the widest');
    assert.deepEqual(await strays(page), [], '1100: nothing leaves the panel');
    // the bar of the graph still holds on one line with a stage that narrow: the tabs and the toggle share a top
    await frames(page);
    const tops = await page.evaluate(() => ['.explore-tabs', '[data-control="chat-toggle"]'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
    assert.ok(Math.abs(tops[0] - tops[1]) <= 12, `1100: the tabs and the toggle stay on one line (${tops})`);
    await rest(page); // the canvas is cleared as it is resized and drawn again on the next frame: the picture is taken once it has been
    await shot(page, 'edge-1100-widest');
  });
  // a waiting bar is not drawn while the desktop panel is closed (the panel's column is 0 wide, and the bar would stand outside the window), and is back with the panel
  for (const width of [1366, 901]) {
    await visit(width, 800, async (page) => {
      await openExplore(page, false);
      const bar = page.locator('[data-explore="unsaved"]');
      await bar.waitFor({ state: 'visible', timeout: 30_000 });
      await page.locator('.explore-toggle').click();
      await page.waitForFunction(() => document.querySelector('main.explore')?.getAttribute('data-chat') === 'closed', null, { timeout: 30_000 });
      await frames(page);
      assert.equal(await bar.count(), 0, `${width}: the bar is not drawn with the panel closed`);
      assert.deepEqual(await sideways(page), [], `${width}: no sideways scroll with the panel closed`);
      const out = await page.evaluate(() => [...document.querySelectorAll('main.explore *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > innerWidth + 1 && !e.closest('[hidden]'); }).map((e) => `${e.tagName.toLowerCase()}.${e.className}`));
      assert.deepEqual(out, [], `${width}: nothing is drawn right of the window with the panel closed`);
      await page.locator('.explore-toggle').click();
      await bar.waitFor({ state: 'visible', timeout: 30_000 });
    }, { init: plant, arg: [UNSAVED_KEY, PLANTED] });
  }
  // 800: stacked under the graph; 390: the phone sheet. Neither has a width to change.
  for (const [width, height] of [[800, 900], [390, 844]]) {
    await visit(width, height, async (page, { phone }) => {
      await openExplore(page, phone);
      assert.equal(await edge(page).count(), 0, `${width}: no edge`);
      assert.deepEqual(await sideways(page), [], `${width}: no sideways scroll`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: the page does not scroll sideways`);
      if (phone) {
        // a case left unsaved is offered in the sheet, and the bar fits it
        const bar = page.locator('[data-explore="unsaved"]');
        await bar.waitFor({ state: 'visible', timeout: 30_000 });
        const f = await bar.evaluate((e) => {
          const r = e.getBoundingClientRect();
          const sheet = e.closest('.explore-chat').getBoundingClientRect();
          return { left: r.left, right: r.right, sl: sheet.left, sr: sheet.right, fits: e.scrollWidth <= e.clientWidth + 1, buttons: [...e.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().height)), text: e.querySelector('p').textContent };
        });
        assert.ok(f.left >= f.sl - 0.5 && f.right <= f.sr + 0.5 && f.fits, `${width}: the bar fits the sheet ${JSON.stringify(f)}`);
        assert.ok(f.buttons.every((h) => h >= 44), `${width}: touch targets are 44 px (${f.buttons})`);
        assert.equal(f.text, 'You had an unsaved case.');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: still no sideways scroll with the bar`);
        await shot(page, 'bar-390');
      }
    }, { init: plant, arg: [UNSAVED_KEY, PLANTED] });
  }
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 3 and 4 unsaved work

test('3 the leave warning is armed by unsaved work only; after a reload the bar restores it, or keeps it as a case', { skip, timeout: 1_200_000 }, async () => {
  await visit(1440, 900, async (page) => {
    const dialogs = [];
    let answer = 'accept';
    page.on('dialog', async (d) => { dialogs.push({ type: d.type(), message: d.message() }); await (answer === 'accept' ? d.accept() : d.dismiss()); });
    /** What the handler does when the page is left: the page's own beforeunload handlers are run on a cancelable event, and the answer is whether one asked for the dialog. */
    const asks = (p = page) => p.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    /** The leave handler is put on the window a moment after the page marks itself armed: a positive answer is waited for, a negative one is read at once (the handler checks again when it runs). */
    const asksSoon = () => page.waitForFunction(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }, null, { timeout: 15_000, polling: 100 }).then(() => true, () => false);
    const armed = (p = page) => main(p).evaluate((e) => e.hasAttribute('data-unsaved'));
    /** What the page holds and what the tab kept, for a failure message. */
    const dump = () => page.evaluate(([unsavedKey, listKey]) => {
      const record = JSON.parse(sessionStorage.getItem(unsavedKey) ?? 'null');
      const rows = JSON.parse(localStorage.getItem(listKey) ?? '[]');
      return {
        hash: location.hash, mode: document.querySelector('main.explore')?.getAttribute('data-mode') ?? null, armed: document.querySelector('main.explore')?.hasAttribute('data-unsaved') ?? null,
        subject: document.querySelector('#explore-panel-relate [data-report]')?.getAttribute('data-subject') ?? null, turns: [...document.querySelectorAll('#explore-panel-ai [data-role]')].map((n) => n.getAttribute('data-role')),
        bar: !!document.querySelector('[data-explore="unsaved"]'),
        record: record ? { mode: record.mode, d: record.d, chat: record.chat?.length ?? null, report: record.report?.t ?? null, pin: record.view?.p ?? null } : null,
        rows: rows.map((r) => ({ mode: r.mode, chat: r.chat?.length ?? null, text: String(r.text).slice(0, 40) })),
      };
    }, [UNSAVED_KEY, 'veil:explore:cases:v1']);
    const waitArmed = (on) => page.waitForFunction((want) => document.querySelector('main.explore')?.hasAttribute('data-unsaved') === want, on, { timeout: 60_000 }).catch(async (e) => assert.fail(`${e.message.split('\n')[0]}: armed never became ${on}: ${JSON.stringify(await dump())}`));
    const chip = page.locator('#explore-panel-ai [data-chat="chip"]').filter({ hasText: /Brindle Property/ }).first();
    const answerTurn = page.locator('#explore-panel-ai [data-role="answer"]');
    const lit = page.locator('.gc-key-chain');

    await openExplore(page, false);
    await rest(page);
    // the start state holds nothing
    assert.equal(await armed(), false, 'not armed on the start state');
    assert.equal(await asks(), false, 'the leave handler stays quiet on the start state');
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), UNSAVED_KEY), null, 'nothing is kept');
    assert.equal(await page.locator('[data-explore="unsaved"]').count(), 0, 'no bar on the start state');
    // the graph's size and a hash change inside the app are not work
    await page.evaluate(() => { location.hash = '#/explore?mode=relate'; });
    await page.waitForFunction(() => document.querySelector('main.explore')?.getAttribute('data-mode') === 'relate', null, { timeout: 30_000 });
    assert.equal(await asks(), false, 'a hash change inside Explore does not arm it');
    await page.evaluate(() => { location.hash = '#/explore'; });
    await page.waitForFunction(() => document.querySelector('main.explore')?.getAttribute('data-mode') === 'ai', null, { timeout: 30_000 });

    // a question asked: armed, and the browser's own dialog (no text of ours) comes on leaving
    await chip.click();
    await answerTurn.first().waitFor({ timeout: 90_000 });
    await lit.first().waitFor({ state: 'attached', timeout: 90_000 });
    await waitArmed(true);
    assert.equal(await asksSoon(), true, 'armed after a question');
    answer = 'dismiss';
    await page.close({ runBeforeUnload: true });
    await page.waitForTimeout(500);
    assert.equal(page.isClosed(), false, 'a dismissed dialog keeps the page');
    assert.deepEqual(dialogs.map((d) => d.type), ['beforeunload'], "the browser's own leave dialog came");
    assert.equal(dialogs[0].message, '', 'with no text of ours');
    answer = 'accept';

    // right after Save case: not armed
    await page.locator('[data-control="save-case"]').click();
    await page.locator('[data-control="case-name"]').press('Enter');
    await page.locator('[data-explore="save-note"]').filter({ hasText: /Case saved/ }).waitFor({ timeout: 30_000 });
    await waitArmed(false);
    assert.equal(await asks(), false, 'not armed right after Save case');
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), UNSAVED_KEY), null, 'and no record is kept');

    // a Trace company picked: armed again (the saved row holds the chat, not this company)
    await page.locator('[data-explore="tabs"] [data-mode="relate"]').click();
    await page.locator('#explore-panel-relate [data-report]').first().waitFor({ timeout: 90_000 });
    const startCompany = await page.locator('#explore-panel-relate [data-report]').first().getAttribute('data-subject');
    assert.equal(await asks(), false, 'opening Trace with no company is not work');
    const picker = page.locator('#explore-panel-relate .report-picker input[type="search"]').first();
    await picker.fill('Brindle Property');
    const option = page.locator('#explore-panel-relate .report-options button').first();
    await option.waitFor({ state: 'visible', timeout: 30_000 });
    await option.click();
    await page.waitForFunction((was) => { const s = document.querySelector('#explore-panel-relate [data-report]')?.getAttribute('data-subject'); return !!s && s.startsWith('c:') && s !== was; }, startCompany, { timeout: 60_000 });
    const subject = await page.locator('#explore-panel-relate [data-report]').first().getAttribute('data-subject');
    await waitArmed(true);
    assert.equal(await asksSoon(), true, 'armed after a Trace company');
    await page.waitForFunction((k) => sessionStorage.getItem(k) !== null, UNSAVED_KEY, { timeout: 30_000 });

    // in-app navigation: no warning, and the record stays; coming back offers it
    await page.evaluate(() => { location.hash = '#/insights'; });
    await page.waitForFunction(() => !document.querySelector('main.explore'), null, { timeout: 60_000 });
    assert.equal(await asks(), false, 'no warning once Explore is left by a link inside the app');
    await page.evaluate(() => { location.hash = '#/explore?mode=relate'; });
    await page.locator('[data-explore="unsaved"]').waitFor({ state: 'visible', timeout: 90_000 });
    assert.equal(await asks(), false, 'the page the bar is on has nothing new to lose');

    // after a reload: the bar, with its sentence and three answers
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
    const bar = page.locator('[data-explore="unsaved"]');
    await bar.waitFor({ state: 'visible', timeout: 90_000 });
    assert.equal(await bar.locator('p').textContent(), 'You had an unsaved case.');
    assert.deepEqual(await bar.locator('button').allTextContents(), ['Restore', 'Save as case', 'Discard']);
    assert.equal(await armed(), false, 'a reload with nothing new asks nothing');
    assert.deepEqual(await strays(page), [], 'the bar sits inside the panel');
    await shot(page, 'bar-1440');

    // Restore: the Trace company comes back, and the chat with it
    await bar.locator('[data-control="unsaved-restore"]').click();
    await bar.waitFor({ state: 'detached', timeout: 30_000 });
    await page.locator('#explore-panel-relate [data-report]').first().waitFor({ timeout: 90_000 });
    await page.waitForFunction((id) => document.querySelector('#explore-panel-relate [data-report]')?.getAttribute('data-subject') === id, subject, { timeout: 60_000 });
    await page.locator('[data-explore="tabs"] [data-mode="ai"]').click();
    await answerTurn.first().waitFor({ timeout: 90_000 }).catch(async (e) => {
      const seen = await page.evaluate((k) => {
        const ai = document.querySelector('#explore-panel-ai');
        const record = JSON.parse(sessionStorage.getItem(k) ?? 'null');
        return { mode: document.querySelector('main.explore')?.getAttribute('data-mode'), aiPanel: ai ? { hidden: ai.hidden, roles: [...ai.querySelectorAll('[data-role]')].map((n) => n.getAttribute('data-role')) } : null, record: record ? { mode: record.mode, chat: record.chat?.length ?? null, report: record.report?.t ?? null } : null, hash: location.hash };
      }, UNSAVED_KEY);
      assert.fail(`the chat is back after Restore (${e.message.split('\n')[0]}): ${JSON.stringify(seen)}`);
    });
    assert.match(await page.locator('#explore-panel-ai [data-role="user"]').first().innerText(), /Brindle Property/, 'the question is back');
    // the Trace company stays unsaved work after the switch to Ask (the report publishes it only while Trace is open, so the page remembers it); and the work was made on Trace, so Trace is what Restore opens (as opening a saved case opens the mode it was made in); the Ask answer's own highlights are checked in test 4
    await waitArmed(true);
    assert.equal(await asksSoon(), true, 'restored work is unsaved work again');

    // reload again, and keep it as a case: the row is in Saved cases, the bar is gone and stays gone
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
    await bar.waitFor({ state: 'visible', timeout: 90_000 }).catch(async (e) => assert.fail(`${e.message.split('\n')[0]}: the bar after the second reload: ${JSON.stringify(await dump())}`));
    // the work holds a chat (already in a row) and a Trace company (in none): Save as case keeps the company as a Trace row, the way Save case does in Trace
    const traceRows = page.locator('[data-saved="open"][href*="mode=relate"]');
    await page.locator('[data-control="saved-cases"]').click();
    const traceBefore = await traceRows.count();
    await page.locator('[data-control="saved-cases"]').click();
    await bar.locator('[data-control="unsaved-save"]').click();
    await bar.waitFor({ state: 'detached', timeout: 30_000 });
    await page.locator('[data-explore="save-note"]').filter({ hasText: /Case saved/ }).waitFor({ timeout: 30_000 });
    await page.locator('[data-control="saved-cases"]').click();
    assert.equal(await traceRows.count(), traceBefore + 1, 'Save as case added the Trace company to Saved cases');
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), UNSAVED_KEY), null, 'and the record is gone');
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('[data-explore="unsaved"]').count(), 0, 'no bar after the case was kept');
    assert.equal(await asks(), false, 'and nothing to ask about');
  });
});

test('4 a question asked in Ask is kept across a reload: Restore brings back the chat and the highlights on the graph, Discard forgets it', { skip, timeout: 900_000 }, async () => {
  await visit(1440, 900, async (page) => {
    const asksSoon = () => page.waitForFunction(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }, null, { timeout: 15_000, polling: 100 }).then(() => true, () => false);
    const chain = page.locator('.gc-key-chain');
    const label = () => page.locator('[data-testid="graph-stage"]').getAttribute('aria-label');
    const bar = page.locator('[data-explore="unsaved"]');
    const answerTurn = page.locator('#explore-panel-ai [data-role="answer"]');
    const reload = async () => {
      await page.reload({ waitUntil: 'load' });
      await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
    };

    await openExplore(page, false);
    await page.locator('#explore-panel-ai [data-chat="chip"]').filter({ hasText: /Brindle Property/ }).first().click();
    await answerTurn.first().waitFor({ timeout: 90_000 });
    await chain.first().waitFor({ state: 'attached', timeout: 90_000 });
    assert.equal(await asksSoon(), true, 'a question asked is unsaved work');
    await page.waitForFunction((k) => sessionStorage.getItem(k) !== null, UNSAVED_KEY, { timeout: 30_000 });

    // the page is reloaded: the bar offers the case, and nothing is lit yet
    await reload();
    await bar.waitFor({ state: 'visible', timeout: 90_000 });
    assert.equal(await chain.count(), 0, 'nothing is lit before Restore');
    assert.equal(await answerTurn.count(), 0, 'and no answer is on the page');
    await bar.locator('[data-control="unsaved-restore"]').click();
    await bar.waitFor({ state: 'detached', timeout: 30_000 });
    await answerTurn.first().waitFor({ timeout: 90_000 });
    assert.match(await page.locator('#explore-panel-ai [data-role="user"]').first().innerText(), /Brindle Property/, 'the question is back');
    await chain.first().waitFor({ state: 'attached', timeout: 90_000 }).catch(async () => assert.fail(`the answer's highlights are back on the graph (${await label()})`));
    assert.equal(await asksSoon(), true, 'restored work is unsaved work again');

    // reload once more and say Discard: no row is added, the bar goes, and a further reload finds nothing
    await reload();
    await bar.waitFor({ state: 'visible', timeout: 90_000 });
    await bar.locator('[data-control="unsaved-discard"]').click();
    await bar.waitFor({ state: 'detached', timeout: 30_000 });
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), UNSAVED_KEY), null, 'the record is gone');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('veil:explore:cases:v1') ?? '[]').length), 0, 'and no case was added to Saved cases');
    await reload();
    await page.waitForTimeout(1500);
    assert.equal(await bar.count(), 0, 'no bar after Discard');
  });
});
