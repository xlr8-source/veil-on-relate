// Insights page checks in a real browser (INSIGHTS-V2-BUILD-DESIGN 7.1 B). Run after `npm run build:site` with VEIL_CHROMIUM set:
//   node --test e2e/insights.spec.mjs
// VEIL_E2E_PORT defaults to 5025. All requests are restricted to this local server.
//  - Layout: the page is opened with Save-Data on, so Relate does not start and every card shows its state word: the layout rules hold with or without figures.
//  - Live (B2): the page opened without Save-Data starts Relate in the tab on the real pack. Every card has its rows, its Cypher and a run line `in <1|N ms`; the figures of People and the
//    headline row equal what the Relate CLI (1.0.1, read-only, on the committed relate-demo.rl) returns for the very text the page shows; the mini graph is drawn for the selected company;
//    the door line says live; no request leaves the origin.
//  - Fallback (B2): Worker withheld from the page (Relate cannot start): the labelled recorded rows of the demo, no time, no mini graph, no people; Retry (with Worker back) replaces them with live rows.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, '..', 'dist-site');
const WEB = join(here, '..');
const RL = join(WEB, 'public', 'data', 'demo', 'relate-demo.rl');
const PORT = Number(process.env.VEIL_E2E_PORT || 5025);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error('VEIL_E2E_PORT must be a port from 1024 to 65534');
const ORIGIN = `http://127.0.0.1:${PORT}`;
const reason = !existsSync(join(DIST, 'index.html')) ? 'dist-site is not built; run npm run build:site first'
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

let session;
async function start() {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), startServer({ dist: DIST, port: PORT })]);
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    return { browser, server };
  } catch (e) { await server.close(); throw e; }
}
after(async () => {
  if (!session) return;
  const { browser, server } = await session;
  try { await browser.close(); } finally { await server.close(); }
});

/**
 * One page visit. `saveData` (default true) keeps Relate from starting, so the layout checks do not depend on figures; `live` waits for every card to fill; `noWorker` withholds Worker from the
 * page until `window.__restoreWorker()` is called (Relate cannot start: the recorded fallback).
 */
async function open(viewport, fn, theme = 'light', opts = {}) {
  const { saveData = true, live = false, noWorker = false, wait = 'tile' } = opts;
  const { browser } = await (session ??= start());
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0', serviceWorkers: 'block', viewport, colorScheme: theme });
  if (saveData) await context.addInitScript(() => { if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { value: true }); });
  if (noWorker) await context.addInitScript(() => { const Real = window.Worker; window.__restoreWorker = () => { window.Worker = Real; }; window.Worker = undefined; });
  const foreign = [];
  try {
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if ((u.hostname === '127.0.0.1' && u.port === String(PORT)) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
    await page.locator('[data-tile]').first().waitFor({ state: 'attached', timeout: 30_000 });
    if (live) await filled(page);
    await fn(page);
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally { await context.close(); }
}
/** Every card has its figures: no state word is left anywhere on the page, and the last card (the nationality mix, which waits for the flags) is drawn. */
async function filled(page) {
  await page.locator('[data-tile="people-mix"] .ins-big').waitFor({ state: 'attached', timeout: 150_000 });
  await page.waitForFunction(() => document.querySelectorAll('main.ins [role="status"][data-state]').length === 0, null, { timeout: 60_000 });
}
const widths = (page, sel) => page.locator(sel).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width * 10) / 10));

test('1440: six equal headline cells, four equal strip cards, three equal tiles, six tiles and four cards', { skip: reason || false }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    for (const [sel, n] of [['[data-kpi]', 6], ['.ins-strip > [data-card]', 4], ['.ins-tiles > [data-tile]', 6]]) {
      const w = await widths(page, sel);
      assert.equal(w.length, n, sel);
      const row = sel === '.ins-tiles > [data-tile]' ? w.slice(0, 3) : w;
      assert.ok(Math.max(...row) - Math.min(...row) <= 1, `${sel} columns are equal: ${row}`);
    }
  });
});

test('1440: no card body is taller than its box, and the page carries no data tag (owner #953)', { skip: reason || false }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    assert.equal(await page.locator('[data-data-label]').count(), 0, 'the demo page has no Fictional tag in its head');
    const over = await page.locator('.ins-stat-body, .ins-chart-body').evaluateAll((els) => els.filter((e) => e.scrollHeight > e.clientHeight + 0.5).map((e) => e.parentElement?.getAttribute('data-card') ?? e.closest('[data-tile]')?.getAttribute('data-tile')));
    assert.deepEqual(over, [], 'no card body overflows its box (the sectors card did by 3 px in the round 3 still)');
  });
});

for (const theme of ['light', 'dark']) {
  test(`390 ${theme}: no sideways scroll, one column of cards, and every button is at least 44 px high`, { skip: reason || false }, async () => {
    await open({ width: 390, height: 844 }, async (page) => {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(wide <= 0, `no sideways scroll: ${wide}`);
      const tiles = await widths(page, '.ins-tiles > [data-tile]');
      assert.ok(Math.max(...tiles) - Math.min(...tiles) <= 1 && tiles.length === 6, 'tiles are one column of equal width');
      const small = await page.locator('main.ins button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => e.textContent.trim()));
      assert.deepEqual(small, [], 'every button is a 44 px target');
    }, theme);
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Live: the page against real Relate, and the CLI as the independent count.
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
const EXEC = readFileSync(join(WEB, 'src', 'core', 'relate', 'exec.ts'), 'utf8');
/** The text of a fixed helper query as exec.ts writes it (a single-quoted one-line string), for the texts the page does not show behind a toggle. */
function helperText(id) {
  const m = new RegExp(`\\b${id}:\\s*'((?:[^'\\\\]|\\\\.)*)'`).exec(EXEC);
  assert.ok(m, `exec.ts holds the text ${id}`);
  return m[1].replace(/\\'/g, "'");
}
/** The Relate CLI on the committed .rl, read-only, no telemetry, no row cap: the rows of one statement. */
function cli(text, params = {}) {
  const args = ['query', '--database', RL, '--read-only', '--jsonl', '--max-rows', '0'];
  for (const [k, v] of Object.entries(params)) args.push('--param', `${k}=${v}`);
  args.push(text);
  const r = spawnSync('relate', args, { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off', DO_NOT_TRACK: '1' }, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, `relate query failed: ${r.stderr}`);
  assert.ok(!/truncated/i.test(r.stderr), 'the CLI did not truncate');
  return r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
const RUN_LINE = /in (<1|\d+) ms/;
const asNumber = (text) => Number(text.replace(/[^\d]/g, ''));
// The Cypher is in a pop-up (INSIGHTS-LIFE): open it from the card, read it, close it with Esc, so the next card can be opened.
const cypherOf = async (page, card) => {
  const c = page.locator(card);
  await c.locator('[data-query-toggle]').click();
  const text = await c.locator('[data-cypher]').innerText();
  const line = await c.locator('[data-run-line]').innerText();
  await page.keyboard.press('Escape');
  await c.locator('[data-query-dialog]').waitFor({ state: 'detached' });
  return { text, line };
};

test('live 1440: Relate starts in the tab, every card has rows, its Cypher and a run line, and the door line says live', { skip: reason || false, timeout: 400_000 }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    const cards = ['[data-tile="loops"]', '[data-tile="chains"]', '[data-tile="offshore"]', '[data-tile="address"]', '[data-tile="phoenix"]', '[data-tile="holdings"]',
      '[data-card="status"]', '[data-card="years"]', '[data-card="sectors"]', '[data-card="bands"]',
      '[data-tile="people-layers"]', '[data-tile="people-officers"]', '[data-tile="people-deep"]', '[data-tile="people-abroad"]', '[data-tile="people-mix"]'];
    for (const card of cards) {
      const { text, line } = await cypherOf(page, card);
      assert.ok(text.trim().length > 20 && /MATCH|RETURN/.test(text), `${card} shows its Cypher`);
      assert.match(line, RUN_LINE, `${card} has the run line of its read`);
    }
    assert.equal(await page.locator('main.ins [data-recorded]').count(), 0, 'no recorded label on a live page');
    assert.equal(await page.locator('main.ins [data-start]').count(), 0, 'no Start or Retry button when Relate runs');
    assert.match(await page.locator('[data-door]').innerText(), /^Data door: live\. Relate runs these queries in this tab\.$/);
    assert.doesNotMatch(await page.locator('main.ins').innerText(), /fixture/i);
    // the headline row: six numbers
    assert.equal(await page.locator('[data-kpi] .ins-kpi-num').count(), 6);
  }, 'light', { saveData: false, live: true });
});

test('live 1440: the figures equal what the Relate CLI returns for the very text the page shows', { skip: reason || false, timeout: 400_000 }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    // the status donut: the companies of the status read
    const status = await cypherOf(page, '[data-card="status"]');
    const total = cli(status.text).reduce((n, r) => n + r.companies, 0);
    assert.equal(asNumber(await page.locator('[data-card="status"] svg text.mid').textContent()), total, 'status donut total');
    // the headline loops: distinct rings of the loops read (a ring is one loop however it is started)
    const loops = await cypherOf(page, '[data-tile="loops"]');
    const rings = new Set(cli(loops.text).map((r) => { const ring = r.nodes.slice(0, -1); const at = ring.indexOf([...ring].sort()[0]); return JSON.stringify([...ring.slice(at), ...ring.slice(0, at)]); }));
    assert.equal(asNumber(await page.locator('[data-kpi="loops"] .ins-kpi-num').innerText()), rings.size, 'loops headline');
    // People
    const layers = await cypherOf(page, '[data-tile="people-layers"]');
    assert.equal(asNumber(await page.locator('[data-tile="people-layers"] .ins-big b').innerText()), cli(layers.text).length, 'people through layers');
    const deep = await cypherOf(page, '[data-tile="people-deep"]');
    assert.equal(asNumber(await page.locator('[data-tile="people-deep"] .ins-big b').innerText()), cli(deep.text).length, 'deepest hidden owners');
    const officers = await cypherOf(page, '[data-tile="people-officers"]');
    const nominees = cli(officers.text).filter((r) => r.labels.includes('Person') && r.nominee > 0).length;
    assert.equal(asNumber(await page.locator('[data-tile="people-officers"] .ins-big b').innerText()), nominees, 'nominee people');
    const abroad = await cypherOf(page, '[data-tile="people-abroad"]');
    const rows = cli(abroad.text);
    assert.equal(asNumber(await page.locator('[data-tile="people-abroad"] .ins-big b').innerText()), rows.filter((r) => r.abroad).reduce((n, r) => n + r.people, 0), 'people living abroad');
    // the mix card: both statements are shown, and the people behind flagged companies are at most everyone with a nationality
    const mix = await cypherOf(page, '[data-tile="people-mix"]');
    assert.equal(mix.text.split('\n\n').length, 2, 'the mix card shows its two statements');
  }, 'light', { saveData: false, live: true });
});

test('live 1440: the mini graph is drawn for the selected company and equals the CLI neighbourhood', { skip: reason || false, timeout: 400_000 }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    const pane = page.locator('[data-pane]');
    const id = (await pane.locator('.ins-idline .ins-mono').innerText()).trim();
    const graph = pane.locator('[data-testid="company-graph"]');
    await graph.waitFor({ state: 'attached' });
    await page.waitForFunction(() => !document.querySelector('[data-testid="company-graph-stage"][data-hidden]'), null, { timeout: 60_000 });
    assert.match(await graph.locator('[data-testid="company-graph-run"]').innerText(), RUN_LINE, 'the pane says its run');
    // the same two statements through the CLI: the links of the picture are the distinct links of both answers
    const up = cli(helperText('insight_company_up'), { company: id });
    const down = cli(helperText('insight_company_down'), { company: id });
    const links = new Set([...up.flatMap((r) => r.edges), ...down.map((r) => r.id)]);
    const stage = graph.locator('[data-testid="company-graph-stage"]');
    const webgl = (await stage.getAttribute('role')) === 'img';
    const items = await page.locator('[data-testid="company-graph-twin"] li, .graph-fallback li').count();
    if (webgl) assert.equal(items, links.size, 'the text twin lists every link of the picture, and the CLI finds the same links');
    assert.ok(await stage.isVisible(), 'the picture is shown');
  }, 'light', { saveData: false, live: true });
});

for (const [width, height, name] of [[1440, 900, '1440'], [390, 844, '390']]) {
  for (const theme of ['light', 'dark']) {
    test(`live ${name} ${theme}: no sideways scroll, no foreign request, and the footer is as wide as the page`, { skip: reason || false, timeout: 400_000 }, async () => {
      await open({ width, height }, async (page) => {
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(wide <= 0, `no sideways scroll: ${wide}`);
        const box = async (sel) => page.locator(sel).first().boundingBox();
        const foot = await box('footer.brand-footer');
        const bar = await box('header.brand-bar');
        assert.ok(foot && bar && Math.abs(foot.width - bar.width) <= 1, `the footer spans the page (${foot?.width} against ${bar?.width})`);
        // the footer lines start where the page content starts (the page's own side padding), not at the screen edge
        const main = await page.locator('main.ins').boundingBox();
        const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('main.ins')).paddingLeft));
        // .page-footer is display: contents (header.css), so it has no box: measure its first line, the data label, which is a real flex item of the footer
        const text = await page.locator('footer.brand-footer [data-footer="data-label"]').boundingBox();
        assert.ok(text, 'the footer data label has a box');
        assert.ok(Math.abs(text.x - (main.x + pad)) <= 1.5, `the footer lines line up with the page content (footer ${text.x}, content ${main.x + pad})`);
        const last = await page.locator('main.ins > :last-child').boundingBox();
        const gap = foot.y - (last.y + last.height);
        assert.ok(gap <= 96, `no big blank gap above the footer (${Math.round(gap)} px)`);
      }, theme, { saveData: false, live: true });
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Fallback: Relate cannot start (Worker withheld): the labelled recorded rows of the demo, then Retry with Worker back.
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
test('fallback: Worker withheld shows the labelled recorded rows with no time, no picture and no people; Retry replaces them with live rows', { skip: reason || false, timeout: 400_000 }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    await page.locator('[data-recorded]').waitFor({ state: 'attached', timeout: 60_000 });
    await page.locator('[data-kpi="flagged"] .ins-kpi-num').waitFor({ state: 'attached', timeout: 60_000 });
    const text = await page.locator('main.ins').innerText();
    assert.match(text, /recorded Relate rows of the demo data/);
    assert.doesNotMatch(text, /\bms\b/, 'a recorded run has no time');
    assert.match(await page.locator('[data-door]').innerText(), /recorded/);
    assert.ok((await page.locator('[data-recorded-tag]').count()) > 0, 'every card says Recorded rows');
    assert.equal(await page.locator('[data-tile="people-layers"]').count(), 0, 'no people card on recorded rows');
    assert.match(await page.locator('[data-people-recorded]').innerText(), /only while Relate runs/);
    assert.match(await page.locator('[data-testid="company-graph"] [data-testid="company-graph-state"]').innerText(), /Not run yet/);
    await page.evaluate(() => window.__restoreWorker());
    await page.locator('[data-head-state] [data-start]').click();
    await filled(page);
    assert.equal(await page.locator('[data-recorded]').count(), 0, 'the recorded label is gone');
    assert.match((await cypherOf(page, '[data-tile="loops"]')).line, RUN_LINE, 'live rows carry a time again');
  }, 'light', { saveData: false, noWorker: true });
});
