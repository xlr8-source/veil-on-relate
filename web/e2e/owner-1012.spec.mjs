// OWNER-1012 (owner #1012): on Insights > Ranked list the company table fills its card. The card is stretched to the height of the Selected company panel beside it; the table inside
// used to keep a fixed max height, so a band of empty white (about 250 px at 1440 on the second demo) sat under the "Showing N of N companies" line. Measured in a real browser, on both
// demo files (the demo, samples/second-demo.rl uploaded the way a user does) at 1440 x 900 and 390 x 844. For each case it reads the card (.ins-list), its table (.ins-rows, the scroll area)
// and its footer line (.ins-list-foot) and asserts:
//   1 the table is not shrunk: it is at least MIN_TABLE px tall, and it still scrolls (scrollHeight > clientHeight, since the list holds every company of the file)
//   2 nothing sits between the table's bottom and the footer line (at most BAND px), and the footer line sits at the card's bottom (its bottom within BAND px of the card's inner bottom)
//   3 together: the table's bottom is within the footer's own height plus BAND px of the card's inner bottom (the number the brief names)
//   4 at 1440 the card still reaches the bottom of the Selected company panel, and the table did not stretch the page (the panel is not taller than TALL px)
// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium:
//   VEIL_CHROMIUM=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome node --test e2e/owner-1012.spec.mjs      (VEIL_E2E_PORT, default 4972; VEIL_E2E_DIST to serve another build;
//   VEIL_EVIDENCE=<dir> keeps a still of the card per case)
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0. Controls are found by [data-control] and CSS, never by role: once
// Insights has drawn a 647-row list the page holds about 142,000 elements and a role query blocks it for a minute or more.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = process.env.VEIL_E2E_DIST || fileURLToPath(new URL('../dist-site/', import.meta.url));
const SECOND = process.env.VEIL_SECOND_RL || fileURLToPath(new URL('../../samples/second-demo.rl', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4972);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const EVIDENCE = process.env.VEIL_EVIDENCE || '';
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(`${DIST}/index.html`) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary'
  : !existsSync(SECOND) ? 'samples/second-demo.rl is missing' : false;
if (skip) console.log(`e2e skip: ${skip}`);

/** The most empty white (px) allowed between the table and the footer line, and between the footer line and the card's bottom edge. */
const BAND = 24;
/** The table is never squeezed below this (px): a card that fills by collapsing the table is not a fix. */
const MIN_TABLE = 200;
/** The Selected company panel (graph included) is about 850 px at 1440 x 900; a table with no cap would stretch it to tens of thousands. */
const TALL = 1400;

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
const rowCount = (page) => page.locator('main[data-route="insights"] [data-row]').count();

async function openInsights(page) {
  await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
  await page.locator('main[data-route="insights"] .ins-door[data-door="live"]').waitFor({ state: 'attached', timeout: 240_000 });
}

/** Ranked list opened: the jump bar's chip for it (a click scrolls to the section), then the table is drawn with its rows. */
async function openRanked(page, rows) {
  await page.locator('.ins-jump button', { hasText: 'Ranked list' }).first().click();
  await waitFor(page, `${rows} rows in the ranked list`, async () => (await rowCount(page)) === rows);
  await page.waitForTimeout(500);
}

/** Where the card, its table, its footer line and the Selected company panel are now, in px, and whether the table scrolls. */
const measure = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(`main[data-route="insights"] .ins-queue-section ${s}`);
  const card = q('.ins-list'), rows = q('.ins-rows'), foot = q('.ins-list-foot'), pane = q('.ins-pane');
  if (!card || !rows || !foot || !pane) return null;
  const c = card.getBoundingClientRect(), r = rows.getBoundingClientRect(), f = foot.getBoundingClientRect(), p = pane.getBoundingClientRect();
  const innerBottom = c.bottom - parseFloat(getComputedStyle(card).paddingBottom);
  return {
    cardH: c.height, tableH: r.height, footH: f.height, paneH: p.height,
    between: f.top - r.bottom,                // empty white between the table's bottom and the footer line (0 when they touch)
    tail: innerBottom - f.bottom,             // between the footer line and the card's inner bottom
    tableToInner: innerBottom - r.bottom,     // the brief's number: the table's bottom to the card's inner bottom
    paneGap: p.bottom - c.bottom,             // 0 when the card still reaches the panel's bottom
    clientH: rows.clientHeight, scrollH: rows.scrollHeight,
  };
});

/** Measures one case and returns what is wrong with it (empty when the table fills its card); every case is measured before the test asserts, so one run gives all four numbers. */
async function check(page, label, width, rows) {
  await openRanked(page, rows);
  const m = await measure(page);
  assert.ok(m, `${label}: the card, table, footer line and panel are on the page`);
  if (EVIDENCE) {
    mkdirSync(EVIDENCE, { recursive: true });
    await page.locator('main[data-route="insights"] .ins-queue-section .ins-work').screenshot({ path: `${EVIDENCE}/${label.replace(/\W+/g, '-')}.png` });
  }
  const px = (n) => `${Math.round(n * 10) / 10}px`;
  console.log(`owner-1012 ${label}: table ${px(m.tableH)} (scrolls ${m.scrollH} in ${m.clientH}), footer ${px(m.footH)}; gap table->footer ${px(m.between)}, footer->card bottom ${px(m.tail)}, table->card bottom ${px(m.tableToInner)}; card ${px(m.cardH)}, panel ${px(m.paneH)}`);
  const bad = [];
  const want = (ok, what) => { if (!ok) bad.push(`${label}: ${what}`); };
  want(m.tableH >= MIN_TABLE, `the table is not squeezed (${px(m.tableH)} tall)`);
  want(m.scrollH > m.clientH, `the table still scrolls inside its card (scrollHeight ${m.scrollH}, clientHeight ${m.clientH})`);
  want(m.between >= -1 && m.between <= BAND, `no empty band between the table and the footer line (${px(m.between)})`);
  want(m.tail >= -1 && m.tail <= BAND, `the footer line sits at the card's bottom, with no empty band under it (${px(m.tail)} of white under the footer line)`);
  want(m.tableToInner <= m.footH + BAND, `the table's bottom is within the footer's height + ${BAND}px of the card's inner bottom (${px(m.tableToInner)}, footer ${px(m.footH)})`);
  if (width >= 1000) {
    want(Math.abs(m.paneGap) <= 1, `the card still reaches the bottom of the Selected company panel (${px(m.paneGap)} apart)`);
    want(m.paneH <= TALL, `the table did not stretch the panel (${px(m.paneH)} tall)`);
  }
  return bad;
}

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`Ranked list at ${width} px: the table fills its card on the demo and on the second demo, no empty band under it`, { skip, timeout: 1_800_000 }, async () => {
    await visit(width, height, async (page) => {
      await openInsights(page);
      await waitFor(page, 'Insights on the demo', async () => /^Flags across 488 companies/.test(await intro(page)));
      const bad = await check(page, `demo ${width}`, width, 488);

      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator('main[data-route="insights"] [data-control="open-data"]').first().click()]);
      await chooser.setFiles(SECOND);
      await waitFor(page, 'Insights on the second demo', async () => /^Flags across 647 companies/.test(await intro(page)));
      bad.push(...await check(page, `second-demo ${width}`, width, 647));
      assert.deepEqual(bad, [], 'the table fills its card on both files');
    });
  });
}
