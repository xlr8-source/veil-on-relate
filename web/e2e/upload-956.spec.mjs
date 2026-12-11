// POLISH-953 round 2 (owner #956): one "Upload your .rl file" button on Explore and on Insights, one subtle line about it, and a file uploaded on either page shown on both.
//   A a file uploaded on Insights is shown on Insights and then on Explore
//   B a file uploaded on Explore is shown on Explore and then on Insights; Back to the demo on Insights gives both pages the demo again
//   C the button is on both pages, with no line beside it (OWNER-963, owner #963: what the line said is in the facts box behind the "?" button next to Save case); the header row does not wrap and nothing scrolls sideways, at 1280 and 390 px
// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium:
//   node --test e2e/upload-956.spec.mjs        (VEIL_E2E_PORT, default 4970)
// The file is tests/fixtures/byod/small.rl: 34 companies and 34 control links (the demo has 488 and 491), so the file's numbers cannot be mistaken for the demo's.
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const SMALL = fileURLToPath(new URL('../../tests/fixtures/byod/small.rl', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4970);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const LABEL = 'Upload your .rl file';
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

async function visit(width, height, fn) {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const phone = width < 600;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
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
    await fn(page, { phone });
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally {
    await browser.close();
    await server.close();
  }
}

/** Explore with its graph drawn; on a phone the sheet is opened, because the bar and the file row live in it. */
async function openExplore(page, phone) {
  await page.evaluate(() => { if (!location.hash.startsWith('#/explore')) location.hash = '#/explore'; });
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
  const opener = page.locator('[data-control="sheet-open"]');
  if (phone && await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  await page.locator('[data-control="save-case"]').waitFor({ state: 'visible', timeout: 30_000 });
}

/** Insights with its reads running (live) on the store that is open. */
async function openInsights(page) {
  await page.evaluate(() => { if (location.hash !== '#/insights') location.hash = '#/insights'; });
  await page.locator('main[data-route="insights"] .ins-door[data-door="live"]').waitFor({ state: 'attached', timeout: 240_000 });
}

const intro = (page) => page.locator('main[data-route="insights"] .ins-intro').first().textContent({ timeout: 60_000 }).then((t) => t.trim());
// OWNER-963: the store line over the graph is gone. The figures of the open file are in the facts box behind the "?" button next to Save case: read from the page, open or not.
const facts = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-facts]')].map((e) => [e.getAttribute('data-facts'), e.textContent.trim()])));
const store = async (page) => { const f = await facts(page); return f.companies ? `${f.name}: ${f.companies} companies, ${f.links} control links` : ''; };
const goTo = (page, route) => page.locator(`header.brand-bar nav a[href="#/${route}"]`).click();

async function upload(page, scope) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator(`${scope} [data-control="open-data"]`).first().click()]);
  await chooser.setFiles(SMALL);
}

async function waitFor(page, what, fn, ms = 240_000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await page.waitForTimeout(250);
  }
}

const FILE_INTRO = /^Flags across 34 companies and 34 control links\./;
const DEMO_INTRO = /^Flags across 488 companies and 491 control links\./;
const FILE_STORE = 'small.rl: 34 companies, 34 control links';

/** The file's own numbers on Insights: the head says 34 companies and the dataset card is a share of 34, and nothing on the page is the demo's 488. */
async function insightsShowsFile(page) {
  await waitFor(page, 'the file on Insights', async () => FILE_INTRO.test(await intro(page)));
  await page.locator('main[data-route="insights"] .ins-door[data-door="live"]').waitFor({ state: 'attached', timeout: 240_000 });
  const found = await waitFor(page, 'the dataset card of the file', async () => {
    const caps = await page.locator('main[data-route="insights"] .ins-cap').allTextContents();
    return caps.some((t) => t.includes('34 companies')) ? caps : null;
  });
  const demoNumbers = await page.locator('main[data-route="insights"]').evaluate((m) => /\b488\b|\b491\b/.test(m.textContent));
  assert.equal(demoNumbers, false, `Insights shows none of the demo's numbers while the file is open (captions: ${JSON.stringify(found)})`);
  assert.equal(await page.locator('[data-control="file-menu"]').first().textContent(), 'small.rl');
  const footLine = (await page.locator('[data-footer="data-label"]').first().textContent()) ?? '';
  assert.ok(footLine.startsWith('Your file: small.rl') && !footLine.includes('Fictional'), `the footer names the open file on Insights and does not call it invented (got ${JSON.stringify(footLine)})`);
  const wide = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.querySelector('main[data-route="insights"] .ins-head').scrollWidth - document.querySelector('main[data-route="insights"] .ins-head').clientWidth]);
  assert.deepEqual(wide.map((n) => Math.max(0, n)), [0, 0], 'the page and its head do not scroll sideways while the file is open');
}

/** The file's own numbers on Explore: the facts box says small.rl, 34 companies and 34 control links, and the picture is the file's 45 nodes. */
async function exploreShowsFile(page, phone) {
  await openExplore(page, phone);
  await waitFor(page, 'the facts of the file', async () => (await store(page)) === FILE_STORE);
  assert.equal(await page.locator('[data-explore="store"]').count(), 0, 'no store line over the graph');
  await waitFor(page, 'the picture of the file', async () => /^Ownership graph: [\d,]+ of 45\b/.test((await page.locator('[data-testid="graph-stage"]').first().getAttribute('aria-label')) ?? ''));
}

test('A a file uploaded on Insights is shown on Insights, then on Explore', { skip, timeout: 600_000 }, async () => {
  await visit(1440, 900, async (page, { phone }) => {
    await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
    await openInsights(page);
    assert.match(await intro(page), DEMO_INTRO, 'Insights starts on the demo');
    await upload(page, 'main[data-route="insights"]');
    await insightsShowsFile(page);
    assert.equal(await page.locator('[data-control="open-data"]').count(), 0, 'the filename button replaces Upload while a file is open');
    assert.equal(await page.locator('[data-control="replace-file"]').count(), 0, 'file actions start closed');
    await page.locator('[data-control="file-menu"]').click();
    assert.equal(await page.locator('[data-control="replace-file"]').count(), 1, 'Replace file is in the disclosure');
    await goTo(page, 'explore');
    await exploreShowsFile(page, phone);
  });
});

test('B a file uploaded on Explore is shown on Explore, then on Insights; Back to the demo on Insights gives both pages the demo again', { skip, timeout: 600_000 }, async () => {
  await visit(1440, 900, async (page, { phone }) => {
    await page.goto(`${ORIGIN}/#/explore`, { waitUntil: 'load' });
    await openExplore(page, phone);
    await upload(page, 'main[data-route="explore"]');
    await exploreShowsFile(page, phone);
    await goTo(page, 'insights');
    await insightsShowsFile(page);
    await page.locator('main[data-route="insights"] [data-control="file-menu"]').click();
    await page.locator('main[data-route="insights"] [data-control="back-to-demo"]').click();
    await waitFor(page, 'the demo on Insights', async () => DEMO_INTRO.test(await intro(page)));
    assert.equal(await page.locator('main[data-route="insights"] [data-control="open-data"]').count(), 1, 'the Upload button is back on Insights');
    await goTo(page, 'explore');
    await openExplore(page, phone);
    await waitFor(page, 'the demo facts on Explore', async () => /^relate-demo\.rl: 488 companies, 491 control links/.test(await store(page)));
  });
});

test('D on a phone (390 px) a file uploaded on Insights is shown on Insights, with nothing scrolling sideways', { skip, timeout: 600_000 }, async () => {
  await visit(390, 844, async (page) => {
    await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
    await openInsights(page);
    await upload(page, 'main[data-route="insights"]');
    await insightsShowsFile(page);
    assert.equal(await page.locator('[data-control="replace-file"]').count(), 0, 'file actions start closed');
    await page.locator('[data-control="file-menu"]').click();
    assert.equal(await page.locator('[data-control="replace-file"]').count(), 1, 'Replace file is in the disclosure');
  });
});

/** What the button looks like on the page now, measured (and whether any line is left beside it). */
const measure = (page, route) => page.evaluate((r) => {
  const main = document.querySelector(`main[data-route="${r}"]`);
  const box = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, mid: b.top + b.height / 2, h: b.height }; };
  const buttons = [...document.querySelectorAll('[data-control="open-data"]')];
  const button = buttons[0];
  const caption = document.querySelector('[data-byod="privacy"]');
  const label = button?.querySelector('.explore-save-label');
  const lineH = (el) => { const cs = getComputedStyle(el); return cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.3 : parseFloat(cs.lineHeight); };
  const bar = r === 'explore' ? document.querySelector('.explore-stage-head, .sheet-bar') : main?.querySelector('.ins-head');
  const row = r === 'explore'
    ? ['[role="tablist"]', '[data-control="save-case"]', '[data-control="data-facts"]', '[data-control="new-case"]', '[data-control="open-data"]', '[data-control="saved-cases"]', '[data-control="chat-toggle"]']
      .map((s) => [s, bar?.querySelector(s) ?? document.querySelector(s)]).filter(([, el]) => el && el.getBoundingClientRect().width > 0).map(([s, el]) => [s, box(el).mid])
    : [['h1', box(main.querySelector('.ins-head h1')).mid], ...(button ? [['upload', box(button).mid]] : [])];
  const h1 = main?.querySelector('.ins-head h1');
  return {
    count: buttons.length, visible: !!button && button.getBoundingClientRect().width > 0,
    name: (button?.getAttribute('aria-label') ?? button?.textContent ?? '').trim(),
    caption: caption?.textContent.trim() ?? null, captionSize: caption ? parseFloat(getComputedStyle(caption).fontSize) : null,
    captionColour: caption ? getComputedStyle(caption).color : null, inkColour: getComputedStyle(h1 ?? document.body).color,
    captionLines: caption ? Math.round(caption.getBoundingClientRect().height / lineH(caption)) : null,
    button: button ? box(button) : null, barBox: bar ? box(bar) : null, rowMids: row,
    labelWraps: label && label.getBoundingClientRect().height > lineH(label) * 1.5,
    h1Wraps: h1 ? h1.getBoundingClientRect().height > lineH(h1) * 1.5 : false,
    page: document.documentElement.scrollWidth - innerWidth, mainWide: main ? main.scrollWidth - main.clientWidth : 0, barWide: bar ? bar.scrollWidth - bar.clientWidth : 0,
    inWindow: !!button && button.getBoundingClientRect().right <= innerWidth && button.getBoundingClientRect().left >= 0,
    covered: !!button && !button.contains(document.elementFromPoint(button.getBoundingClientRect().left + button.getBoundingClientRect().width / 2, button.getBoundingClientRect().top + button.getBoundingClientRect().height / 2)),
  };
}, route);

test('C the button is on Explore and Insights with no line beside it; the header row does not wrap and nothing scrolls sideways at 1280 and 390 px', { skip, timeout: 600_000 }, async () => {
  const problems = [];
  for (const [width, height] of [[1280, 800], [390, 844]]) {
    await visit(width, height, async (page, { phone }) => {
      for (const route of ['explore', 'insights']) {
        await page.goto(`${ORIGIN}/#/${route}`, { waitUntil: 'load' });
        if (route === 'explore') await openExplore(page, phone); else await openInsights(page);
        await page.waitForTimeout(600);
        const m = await measure(page, route);
        const at = `${route} at ${width} px`;
        const check = (ok, text) => { if (!ok) problems.push(`${at}: ${text}`); };
        check(m.count === 1 && m.visible, `one visible Upload button (found ${m.count})`);
        check(m.name === LABEL, `the button is named ${LABEL} (got "${m.name}")`);
        check(m.caption === null, `no line beside the button (got ${JSON.stringify(m.caption)})`);
        check(m.button !== null && m.button.h >= (phone ? 44 : 32), `a target of ${phone ? 44 : 32} px or more (got ${m.button && Math.round(m.button.h)})`);
        check(m.inWindow, 'the button is inside the window');
        check(!m.covered, 'nothing covers the button');
        check(!m.labelWraps, 'the button label is one line');
        check(!m.h1Wraps, 'the page title is one line');
        const mids = m.rowMids.map(([, y]) => y);
        check(m.rowMids.length >= 2 && Math.max(...mids) - Math.min(...mids) <= 2, `the header row is one line: ${JSON.stringify(m.rowMids.map(([s, y]) => [s, Math.round(y)]))}`);
        check(m.page <= 0, `the page scrolls sideways by ${m.page} px`);
        check(m.mainWide <= 0, `the page body is ${m.mainWide} px wider inside than its box`);
        check(m.barWide <= 0, `the bar is ${m.barWide} px wider inside than its box`);
        if (route === 'insights') check(m.barBox !== null && m.button !== null && m.barBox.right - m.button.right <= 2, `the button sits at the right end of the head row (${m.barBox && m.button && Math.round(m.barBox.right - m.button.right)} px short of the edge)`);
        if (width === 1280) check(!phone && m.button !== null && m.button.right - m.button.left > 100, `the words show beside the icon at 1280 px (width ${m.button && Math.round(m.button.right - m.button.left)})`);
      }
    });
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});
