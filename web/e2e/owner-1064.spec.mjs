// OWNER-1064 (owner #1064, "this still doesnt have other sorting option dude"): on Trace (#/explore?mode=relate) the "Sort by" select of Browse companies holds every sort the data
// supports within 1000 ms of the list showing, on a fresh load of the demo (ten sorts) and on an uploaded .rl (samples/second-demo.rl: nine, it holds one country).
// Before: the demo's extra sorts waited for Relate to start in the tab (seconds: the first draw of the graph holds the page, then the worker builds the store) and then for eleven reads,
// so the select held "Company name, Company number" for 2 to 3 s on a quiet box and for much longer on a loaded one.
// The clock is the page's own (performance.now), read by a recorder that sees the DOM change, so the browser's round trips to this script are not in the number.
// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium (VEIL_E2E_PORT, default 4979).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const SECOND = fileURLToPath(new URL('../../samples/second-demo.rl', import.meta.url));
const DEMO_RL = fileURLToPath(new URL('../public/data/demo/relate-demo.rl', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4979);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const WITHIN_MS = 1000;
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

let server;
let browser;
before(async () => {
  if (skip) return;
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  server = await startServer({ dist: DIST, port: PORT });
  browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => { try { await browser?.close(); } finally { await server?.close(); } });

const PANE = '#explore-panel-relate';
const ALL_SORTS = ['name', 'number', 'sector', 'status', 'country', 'newest', 'oldest', 'flags', 'owners', 'chain'];

/** A fresh context on a desktop window; only the local origin is reachable. The recorder notes when a list row is first visible and every change of the Sort select's options. */
async function visit(fn) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
  const foreign = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    foreign.push(url.href);
    return route.abort();
  });
  await context.addInitScript(pane => {
    const rec = window.__sorts = { listAt: null, steps: [] };
    let last = null;
    const look = () => {
      const root = document.querySelector(pane);
      const row = root?.querySelector('.report-companies-list li');
      if (rec.listAt === null && row && row.getClientRects().length > 0) rec.listAt = performance.now();
      const select = root?.querySelector('.report-companies select');
      const values = select ? [...select.options].map(option => option.value) : [];
      if (JSON.stringify(values) !== last) { last = JSON.stringify(values); rec.steps.push({ at: performance.now(), values }); }
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
    setInterval(look, 20);
  }, PANE);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  try {
    await fn(page);
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only asked for local resources');
  } finally { await context.close(); }
}

/** The select once it holds `want` options (60 s at most), and what the recorder saw: how long after the list showed each option set came. */
async function sortsOf(page, want) {
  await page.waitForFunction(({ pane, n }) => (document.querySelector(`${pane} .report-companies select`)?.options.length ?? 0) >= n, { pane: PANE, n: want }, { timeout: 60_000, polling: 50 });
  const rec = await page.evaluate(() => window.__sorts);
  assert.notEqual(rec.listAt, null, 'the list showed');
  const timeline = rec.steps.filter(step => step.values.length).map(step => ({ afterList: Math.round(step.at - rec.listAt), values: step.values }));
  return { rec, timeline, last: timeline.at(-1) };
}

const relateNames = (database, text) => execFileSync(process.env.RELATE_CLI || 'relate', ['query', '--database', database, '--read-only', '--jsonl', '--max-rows', '0', text],
  { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } }).split('\n').filter(Boolean).map(line => JSON.parse(line).name);

test('OWNER-1064 demo, fresh load of #/explore?mode=relate: all ten sorts are in the select within 1000 ms of the list showing, and a sort picked at once is applied when its read lands', { skip, timeout: 300_000 }, async () => {
  await visit(async page => {
    await page.goto(`${ORIGIN}/#/explore?mode=relate`);
    await page.locator(`${PANE} .report-companies-list li`).first().waitFor({ state: 'visible', timeout: 90_000 });
    const { timeline, last } = await sortsOf(page, ALL_SORTS.length);
    console.log('demo, ms after the list showed -> options:', JSON.stringify(timeline.map(step => [step.afterList, step.values.length])));
    assert.deepEqual(last.values, ALL_SORTS, 'the demo offers all ten sorts, in the fixed order');
    assert.ok(last.afterList <= WITHIN_MS, `all ten sorts are in the select ${last.afterList} ms after the list showed (limit ${WITHIN_MS})`);
    // never fewer once shown: no sort appears and then leaves (the table and the reads agree)
    for (const step of timeline) assert.ok(step.values.every(id => ALL_SORTS.includes(id)));
    assert.deepEqual(timeline.at(-1).values, ALL_SORTS);
    // pick a sort the moment it can be picked: whenever its read lands the list is in Relate's order (owners, most first)
    await page.locator(`${PANE} .report-companies select`).selectOption('owners');
    const query = 'MATCH (c:Company) OPTIONAL MATCH (h)-[:CONTROLS]->(c) WITH c, count(DISTINCT h) AS k RETURN c.name AS name, k ORDER BY k DESC, name LIMIT 3';
    const want = relateNames(DEMO_RL, query);
    await page.waitForFunction(first => document.querySelector('#explore-panel-relate .report-companies-list li span')?.textContent === first, want[0], { timeout: 60_000 });
    assert.deepEqual(await page.locator(`${PANE} .report-companies-list li span`).evaluateAll(spans => spans.slice(0, 3).map(span => span.textContent)), want, "owners: the first three are Relate's");
    assert.equal(await page.locator(`${PANE} .report-companies-pager [role="status"]`).innerText().then(text => text.includes('Sorting')), false, 'no Sorting note once the read landed');
  });
});

test('OWNER-1064 uploaded second-demo.rl: its nine sorts (no country: all 647 are UK) are in the select within 1000 ms of the list showing', { skip, timeout: 300_000 }, async () => {
  await visit(async page => {
    await page.goto(`${ORIGIN}/#/explore`);
    await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ state: 'visible', timeout: 90_000 });
    await page.locator('[data-control="save-case"]').first().waitFor({ state: 'visible', timeout: 30_000 });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator('[data-control="open-data"]').first().click()]);
    await chooser.setFiles(SECOND);
    await page.locator('[data-control="file-menu"]', { hasText: 'second-demo.rl' }).first().waitFor({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Trace', exact: true }).click();
    await page.locator(PANE).waitFor({ state: 'visible', timeout: 30_000 });
    await page.locator(`${PANE} .report-companies-list li`).first().waitFor({ state: 'visible', timeout: 60_000 });
    const expected = ALL_SORTS.filter(id => id !== 'country');
    const { timeline, last } = await sortsOf(page, expected.length);
    console.log('second-demo.rl, ms after the list showed -> options:', JSON.stringify(timeline.map(step => [step.afterList, step.values.length])));
    assert.deepEqual(last.values, expected, 'the file offers its nine sorts, and never country');
    assert.ok(last.afterList <= WITHIN_MS, `all nine sorts are in the select ${last.afterList} ms after the list showed (limit ${WITHIN_MS})`);
    for (const step of timeline) assert.ok(!step.values.includes('country'), 'country is never offered, not even for a moment');
  });
});
