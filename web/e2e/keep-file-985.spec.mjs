// OWNER-985 (owner #985): "Back to the demo" sits beside Upload / the file button (one group, the Save case style) on Explore and Insights, and it no longer throws the upload away:
// the file stays in the tab, and a button beside Upload brings it back with no new upload.
//   A upload samples/second-demo.rl on Insights (647 companies), Back to the demo (the demo's numbers), Back to the file on Explore with no file chooser, 647 companies on Explore
//     and on Insights; the buttons sit in one group beside each other, in the same style
//   B the group stays on one line and nothing scrolls sideways, with a file open and with one kept, on Explore (1440, 1366, 1100, 390 px) and Insights (1440, 390, 340 px)
// Build with npm run build:site (or vite build --mode site --outDir <dir>), then run with VEIL_CHROMIUM set to an installed Chromium:
//   VEIL_CHROMIUM=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome node --test e2e/keep-file-985.spec.mjs        (VEIL_E2E_PORT, default 4973; VEIL_E2E_DIST, default dist-site)
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0.
// Controls are found by [data-control] and CSS, never by role: once Insights has drawn a 647-row list the page holds about 142,000 elements and a role query blocks it for a minute or more.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = process.env.VEIL_E2E_DIST || fileURLToPath(new URL('../dist-site/', import.meta.url));
const SECOND = process.env.VEIL_SECOND_RL || fileURLToPath(new URL('../../samples/second-demo.rl', import.meta.url));
const SMALL = fileURLToPath(new URL('../../tests/fixtures/byod/small.rl', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4973);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(`${DIST}/index.html`) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

async function visit(width, height, fn) {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
    const foreign = [];
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await fn(page);
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally {
    await browser.close();
    await server.close();
  }
}

async function waitFor(page, what, fn, ms = 300_000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await page.waitForTimeout(250);
  }
}

const intro = (page) => page.locator('main[data-route="insights"] .ins-intro').first().textContent({ timeout: 60_000 }).then((t) => t.trim());
const facts = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-facts]')].map((e) => [e.getAttribute('data-facts'), e.textContent.trim()])));
const store = async (page) => { const f = await facts(page); return f.companies ? `${f.name}: ${f.companies} companies` : ''; };
const goTo = (page, route) => page.locator(`header.brand-bar nav a[href="#/${route}"]`).click();
const rows = (page) => page.locator('main[data-route="insights"] [data-row]').count();

async function openExplore(page) {
  await page.evaluate(() => { if (!location.hash.startsWith('#/explore')) location.hash = '#/explore'; });
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
  await page.locator('[data-control="save-case"]').waitFor({ state: 'visible', timeout: 30_000 });
}
async function openInsights(page) {
  await page.evaluate(() => { if (location.hash !== '#/insights') location.hash = '#/insights'; });
  await page.locator('main[data-route="insights"] .ins-door[data-door="live"]').waitFor({ state: 'attached', timeout: 240_000 });
}

/** Two controls of the file group: in the one group, one line, a few pixels apart, and drawn the same way (class and computed style). */
function pair(page, first, second) {
  return page.evaluate(([a, b]) => {
    const x = document.querySelector(`[data-control="${a}"]`);
    const y = document.querySelector(`[data-control="${b}"]`);
    if (!x || !y) return null;
    const box = (e) => e.getBoundingClientRect();
    const look = (e) => { const s = getComputedStyle(e); return ['height', 'borderRadius', 'backgroundColor', 'color', 'boxShadow', 'fontSize', 'fontWeight'].map((k) => s[k]).join('|'); };
    return {
      sameGroup: !!x.closest('.open-data-group') && x.closest('.open-data-group') === y.closest('.open-data-group'),
      sameClass: x.className === y.className,
      sameLook: look(x) === look(y),
      sameLine: Math.abs(box(x).top + box(x).height / 2 - (box(y).top + box(y).height / 2)) <= 1,
      gap: box(y).left - box(x).right,
      order: box(x).left < box(y).left,
      text: [x.textContent.trim(), y.textContent.trim()],
    };
  }, [first, second]);
}
function assertBeside(got, what) {
  assert.ok(got, `${what}: both buttons are on the page`);
  assert.deepEqual({ sameGroup: got.sameGroup, sameClass: got.sameClass, sameLook: got.sameLook, sameLine: got.sameLine, order: got.order }, { sameGroup: true, sameClass: true, sameLook: true, sameLine: true, order: true }, `${what}: ${JSON.stringify(got)}`);
  assert.ok(got.gap >= 0 && got.gap <= 16, `${what}: the buttons sit side by side (gap ${got.gap}px)`);
}

const DEMO_INTRO = /^Flags across 488 companies and 491 control links\./;
const FILE_INTRO = /^Flags across 647 companies and [\d,]+ control links\./;

test('A upload, Back to the demo, Back to the file with no new upload: 647 companies on Insights and Explore, the buttons beside each other', { skip: skip || (existsSync(SECOND) ? false : 'samples/second-demo.rl is missing'), timeout: 1_800_000 }, async () => {
  await visit(1440, 900, async (page) => {
    let choosers = 0;
    page.on('filechooser', () => { choosers++; });
    await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
    await openInsights(page);
    await waitFor(page, 'Insights on the demo', async () => DEMO_INTRO.test(await intro(page)));
    assert.equal(await page.locator('[data-control="back-to-demo"], [data-control="back-to-file"]').count(), 0, 'no way back is offered before a file is uploaded');

    // 1. upload: the file is shown, with Back to the demo drawn beside the file button (no menu to open)
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator('main[data-route="insights"] [data-control="open-data"]').first().click()]);
    await chooser.setFiles(SECOND);
    await waitFor(page, 'Insights on the file', async () => FILE_INTRO.test(await intro(page)));
    await waitFor(page, `${647} rows of the file`, async () => (await rows(page)) === 647);
    assert.equal((await page.locator('[data-control="file-menu"]').first().textContent()).trim(), 'second-demo.rl');
    assertBeside(await pair(page, 'file-menu', 'back-to-demo'), 'Insights, file open');
    assert.equal(await page.locator('[data-control="replace-file"]').count(), 0, 'the disclosure is closed and Back to the demo is not in it');

    // 2. Back to the demo: the demo's numbers; the file is kept, named beside Upload
    await page.locator('[data-control="back-to-demo"]').click();
    await waitFor(page, 'the demo on Insights', async () => DEMO_INTRO.test(await intro(page)));
    assert.equal(await page.locator('[data-control="file-menu"]').count(), 0);
    assertBeside(await pair(page, 'open-data', 'back-to-file'), 'Insights, file kept');
    assert.equal((await page.locator('[data-control="back-to-file"]').textContent()).trim(), 'Back to second-demo.rl');
    const footDemo = (await page.locator('[data-footer="data-label"]').first().textContent()) ?? '';
    assert.ok(footDemo.includes('Fictional') && !footDemo.includes('second-demo'), `the demo's footer, nothing of the file (got ${JSON.stringify(footDemo)})`);

    // 3. Explore, still the demo; Back to the file there, with no file chooser
    await goTo(page, 'explore');
    await openExplore(page);
    await waitFor(page, 'the demo facts on Explore', async () => /^relate-demo\.rl: 488 companies/.test(await store(page)));
    assertBeside(await pair(page, 'open-data', 'back-to-file'), 'Explore, file kept');
    await page.locator('[data-control="back-to-file"]').click();
    await waitFor(page, 'the file on Explore', async () => (await store(page)) === 'second-demo.rl: 647 companies');
    await waitFor(page, 'the picture of the file', async () => /^Ownership graph: [\d,]+ of 1,000\b/.test((await page.locator('[data-testid="graph-stage"]').first().getAttribute('aria-label')) ?? ''));
    assertBeside(await pair(page, 'file-menu', 'back-to-demo'), 'Explore, file open');
    assert.equal(await page.locator('[data-control="back-to-file"]').count(), 0, 'the kept file is open again: no Back to the file button');

    // 4. Insights again: the same file, 647 companies, one list row each
    await goTo(page, 'insights');
    await waitFor(page, 'Insights on the file again', async () => FILE_INTRO.test(await intro(page)));
    await waitFor(page, 'the 647 rows again', async () => (await rows(page)) === 647);
    assert.equal((await page.locator('[data-control="file-menu"]').first().textContent()).trim(), 'second-demo.rl');
    assert.equal(choosers, 1, 'the file was chosen once: coming back to it opened no picker');
  });
});

/** The file group on its line: the controls of the bar share one line, and neither the page nor the bar scrolls sideways. */
const fits = (page, route, phone) => page.evaluate(([r, phone]) => {
  const mids = (list) => list.map((s) => document.querySelector(s)).filter((e) => e && e.getBoundingClientRect().width > 0).map((e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; });
  const line = r === 'explore'
    ? mids(['[role="tablist"]', '[data-control="save-case"]', '[data-control="open-data"]', '[data-control="file-menu"]', ...(phone ? [] : ['[data-control="back-to-demo"]', '[data-control="back-to-file"]']), '[data-control="saved-cases"]', '[data-control="chat-toggle"]'])   // on a phone the switch is in the row under the sheet bar
    : mids(['.ins-head h1', '[data-control="open-data"]', '[data-control="file-menu"]', '[data-control="back-to-demo"]', '[data-control="back-to-file"]']);
  const head = document.querySelector(r === 'explore' ? '.explore-stage-head, .sheet-bar' : 'main[data-route="insights"] .ins-head');
  // the way back is on the screen, whole: beside the file button, or on a phone in the row under the bar
  const sw = [...document.querySelectorAll('[data-control="back-to-demo"], [data-control="back-to-file"]')].map((e) => e.getBoundingClientRect());
  const swOk = sw.length === 1 && sw[0].width > 0 && sw[0].left >= 0 && sw[0].right <= innerWidth;
  const tabs = document.querySelector('[role="tablist"]');
  return { spread: Math.max(...line) - Math.min(...line), page: document.documentElement.scrollWidth - innerWidth, head: head ? head.scrollWidth - head.clientWidth : 0, swOk, tabsW: tabs ? Math.round(tabs.getBoundingClientRect().width) : null };
}, [route, phone]);

test('B the file group stays on one line and nothing scrolls sideways, with a file open and with one kept (Explore and Insights, wide to phone)', { skip, timeout: 900_000 }, async () => {
  const buffer = readFileSync(SMALL);
  const named = { name: 'second-demo.rl', mimeType: 'application/octet-stream', buffer };
  const problems = [];
  await visit(1440, 900, async (page) => {
    const check = async (route, width, state) => {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(400);
      if (route === 'explore' && width < 600) {   // the bar of a phone is in the sheet: open it
        const opener = page.locator('[data-control="sheet-open"]');
        if (await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
        await page.waitForTimeout(400);
      }
      const m = await fits(page, route, width < 600);
      // the mode tabs keep their room (a bar with one button too many squeezed them to 4 px)
      if (m.spread > 4 || m.page > 0 || m.head > 0 || !m.swOk || (route === 'explore' && m.tabsW !== null && m.tabsW < 40)) problems.push(`${route} ${state} at ${width} px: ${JSON.stringify(m)}`);
    };
    await page.goto(`${ORIGIN}/#/explore`, { waitUntil: 'load' });
    await openExplore(page);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator('[data-control="open-data"]').first().click()]);
    await chooser.setFiles(named);
    await page.locator('[data-control="file-menu"]').waitFor({ timeout: 120_000 });
    await page.waitForTimeout(1500);
    for (const w of [1440, 1366, 1100, 390]) await check('explore', w, 'file open');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('[data-control="back-to-demo"]').click();
    await page.locator('[data-control="back-to-file"]').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1000);
    for (const w of [1440, 1366, 1100, 390]) await check('explore', w, 'file kept');
    await page.setViewportSize({ width: 1440, height: 900 });
    await goTo(page, 'insights');
    await page.locator('main[data-route="insights"] .ins-head').waitFor({ timeout: 60_000 });
    for (const w of [1440, 390, 340]) await check('insights', w, 'file kept');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('[data-control="back-to-file"]').click();
    await page.locator('[data-control="file-menu"]').waitFor({ timeout: 120_000 });
    await page.waitForTimeout(1500);
    for (const w of [1440, 390, 340]) await check('insights', w, 'file open');
  });
  assert.deepEqual(problems, []);
});
