// The Insights switch detector (G5; owner #888): in the company box of the Insights page (web/src/pages/insights/CompanyGraph.tsx, the small
// graph of the company the queue has selected), every switch to another company lands the camera on the whole group. Once the box is at rest
// after the switch, the box of the group's discs (each node's centre on screen, MAX_DISC px round it) sits fully inside the visible box
// (.cg-stage-box, which clips the stage) and its centre is within CENTRE_TOL px of the visible box's centre on each axis.
// The tolerance: a fit made as the renderer means it puts the group's centre 8 px below the visible centre (the stage reaches STAGE_LIFT px
// above the box, so the padded room is 2 * CONTROLS_AIR px from the box's top and CONTROLS_AIR px from its bottom) and on it across; 16 px
// is that 8 and 8 more. A fit to one node of the group, or a camera left where the last company was, is far outside it.
// The page is opened as the owner opens it: #/insights at 1440 x 900, Relate live in the tab, the first company of the queue selected. Then the
// queue's companies are selected one after another, by a click on each row (rows 2 to COUNT of the queue, then back to the first: the flagged
// companies lead the list, and since OWNER-963 (owner #963) the list holds every company of the file, so COUNT rows are the first COUNT of it).
// Run after a bench build (the site build strips the position hook, graphBuild.test.ts):
//   VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench
//   VEIL_CHROMIUM=<chromium> node --test e2e/insights-switch.spec.mjs
// VEIL_E2E_URL=http://127.0.0.1:<port>/ drives a bench build already served instead. VEIL_BENCH_DIST (default dist-bench), VEIL_E2E_PORT
// (default 4992), VEIL_SWITCH_COUNT (default 10 switches), VEIL_E2E_OUT=<file> (the table as JSON), VEIL_SHOT_DIR=<dir> (a still of the box
// after each switch). All requests stay on the local server; the user agent is plain Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', process.env.VEIL_BENCH_DIST || 'dist-bench');
const PORT = Number(process.env.VEIL_E2E_PORT || 4992);
const GIVEN_URL = process.env.VEIL_E2E_URL || '';
const COUNT = Number(process.env.VEIL_SWITCH_COUNT || 10);
const SHOTS = process.env.VEIL_SHOT_DIR || '';
/** The renderer's largest disc radius (sigmaRenderer.ts MAX_DISC): the group's box is its discs, not only their centres. */
const MAX_DISC = 12;
/** The bar: the group's centre within this many px of the visible box's centre, on each axis (see the header). */
const CENTRE_TOL = 16;
/** Once at rest, the camera must still be where it is this long after: a fit that comes late is part of the landing. */
const HOLD_MS = 800;
const reason = !GIVEN_URL && !existsSync(join(DIST, 'index.html')) ? `${DIST} is not built; run VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench`
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

const ORIGIN = GIVEN_URL ? new URL(GIVEN_URL).origin : `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The company box has its picture and is at rest: the engine settled, no frame loop, no staging, no camera animation. */
const atRest = (page) => page.waitForFunction(() => {
  const s = document.querySelector('[data-testid="company-graph-stage"]');
  const b = window.__graphBench, d = b?.debug();
  return !!s && !s.hasAttribute('data-hidden') && !!d && d.nodes > 0 && d.settled !== false && d.queue === 0 && !d.staging && !d.raf && !b.sigma.getCamera().isAnimating();
}, null, { timeout: 120_000, polling: 100 });

/** Where the group sits in the visible box now: its disc box in box px, the box's size and the camera. */
const measure = (page) => page.evaluate((disc) => {
  const { sigma } = window.__graphBench, g = sigma.getGraph();
  const stage = document.querySelector('[data-testid="company-graph-stage"]').getBoundingClientRect();
  const box = document.querySelector('.cg-stage-box').getBoundingClientRect();
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  g.forEachNode((id, a) => {
    const p = sigma.graphToViewport({ x: a.x, y: a.y });
    const x = stage.left + p.x - box.left, y = stage.top + p.y - box.top;
    l = Math.min(l, x - disc); r = Math.max(r, x + disc); t = Math.min(t, y - disc); b = Math.max(b, y + disc);
  });
  const cam = sigma.getCamera().getState();
  return { nodes: g.order, box: { w: box.width, h: box.height }, group: { l, r, t, b }, cam: { x: cam.x, y: cam.y, ratio: cam.ratio } };
}, MAX_DISC);

function judge(m) {
  const { l, r, t, b } = m.group;
  const inside = l >= 0 && t >= 0 && r <= m.box.w && b <= m.box.h;
  const dx = (l + r) / 2 - m.box.w / 2, dy = (t + b) / 2 - m.box.h / 2;
  return { inside, dx, dy, ok: inside && Math.abs(dx) <= CENTRE_TOL && Math.abs(dy) <= CENTRE_TOL };
}

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');

test(`every switch of company in the Insights company box lands the camera on the whole group, in ${COUNT} of ${COUNT} switches`, { skip: reason || false, timeout: 1_800_000 }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), GIVEN_URL ? null : startServer({ dist: DIST, port: PORT })]);
  const rows = [];
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
      const foreign = [];
      await context.route('**/*', (route) => {
        const u = new URL(route.request().url());
        if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
        foreign.push(u.href);
        return route.abort();
      });
      const page = await context.newPage();
      await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__graphBench, null, { timeout: 120_000 }).catch(() => {
        throw new Error('no bench hook on the page: VEIL_E2E_URL must serve a bench build (VITE_GRAPH_BENCH=1)');
      });
      await atRest(page);
      const queue = await page.locator('[data-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')));
      assert.ok(queue.length >= COUNT, `the queue has at least ${COUNT} companies (${queue.length})`);
      const order = [...queue.slice(1, COUNT), queue[0]];
      if (SHOTS) mkdirSync(SHOTS, { recursive: true });
      for (const [k, company] of order.entries()) {
        await page.locator(`[data-row="${company}"] button.ins-co`).click();
        await page.waitForFunction((id) => document.querySelector(`[data-row="${id}"]`)?.getAttribute('aria-selected') === 'true', company);
        await sleep(300);
        await atRest(page);
        const first = await measure(page);
        await sleep(HOLD_MS);
        await atRest(page);
        const m = await measure(page);
        const held = Math.abs(m.cam.x - first.cam.x) < 1e-9 && Math.abs(m.cam.y - first.cam.y) < 1e-9 && Math.abs(m.cam.ratio - first.cam.ratio) < 1e-9;
        const j = judge(m);
        const row = { switch: k + 1, company, nodes: m.nodes, ...m, ...j, held, ok: j.ok && held };
        rows.push(row);
        if (SHOTS) {
          await page.locator('[data-testid="company-graph"]').scrollIntoViewIfNeeded();
          await page.locator('.cg-stage-box').screenshot({ path: join(SHOTS, `${String(k + 1).padStart(2, '0')}-${company.replace(/[^\w-]/g, '_')}-${row.ok ? 'ok' : 'bad'}.png`) });
        }
        console.log(`switch ${String(k + 1).padStart(2)} ${company} (${m.nodes} nodes): group l ${fmt(m.group.l)} r ${fmt(m.group.r)} t ${fmt(m.group.t)} b ${fmt(m.group.b)} in ${fmt(m.box.w, 0)} x ${fmt(m.box.h, 0)}; centre off by dx ${fmt(j.dx)} dy ${fmt(j.dy)} px; inside ${j.inside}; camera held ${held}; ratio ${fmt(m.cam.ratio, 3)}: ${row.ok ? 'GREEN' : 'RED'}`);
      }
      assert.deepEqual(foreign, [], 'the browser only requested local resources');
      await context.close();
    } finally { await browser.close(); }
  } finally {
    await server?.close();
    if (process.env.VEIL_E2E_OUT) writeFileSync(process.env.VEIL_E2E_OUT, JSON.stringify({ bars: { MAX_DISC, CENTRE_TOL, HOLD_MS, COUNT }, rows }, null, 2) + '\n');
  }
  const bad = rows.filter((r) => !r.ok);
  console.log(`${rows.length - bad.length} of ${rows.length} switches framed the group${bad.length ? `; off: ${bad.map((r) => r.company).join(', ')}` : ''}`);
  assert.equal(rows.length, COUNT, `${COUNT} switches were measured`);
  for (const r of bad) {
    assert.fail(`switch ${r.switch} to ${r.company}: the group is ${r.inside ? '' : 'not fully '}inside the box, its centre off by dx ${fmt(r.dx)} dy ${fmt(r.dy)} px (bar ${CENTRE_TOL} px)${r.held ? '' : ', and the camera moved after rest'}`);
  }
});
