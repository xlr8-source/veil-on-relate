// The drag-follow detector (D-80, D-82): drag the biggest hub of Explore's 1k view the way the old cup graph (vis-network 9.1.13,
// forceAtlas2Based, physics on) was measured, and fail when what is linked to it does not follow by springs, ring by ring. Shape tests let
// a drag that held every deeper node pass; this measures the drag in a real browser. Time is the engine's: 60 ticks a second. Headless
// software WebGL draws the 1k at about 10 frames a second and the engine ticks once a frame (P-30), so wall time would judge a sixth of it.
// Run after a bench build (the site build strips the position hook, graphBuild.test.ts):
//   VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench
//   VEIL_CHROMIUM=<chromium> node --test e2e/drag-follow.spec.mjs
// VEIL_BENCH_DIST (default dist-bench), VEIL_E2E_PORT (default 4989), VEIL_DRAG_RUNS (default 3: every run must pass),
// VEIL_E2E_OUT=<file> (optional: the hop tables as JSON). All requests stay on this local server; the user agent is plain Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', process.env.VEIL_BENCH_DIST || 'dist-bench');
const PORT = Number(process.env.VEIL_E2E_PORT || 4989);
const RUNS = Number(process.env.VEIL_DRAG_RUNS || 3);
const ROOT = 'p:W0001';
const DRAG_PX = 144;
/**
 * The old engine's follow ALONG the drag at mid (the end of the 1 s hold): each ring's median of the node's displacement projected on the root's,
 * over the root's; mean of 3 seeded runs, and the floor: 70 percent of each (.factory/review/graph-ref-1129/ref-along-drag.md, the floor
 * recalibrated on 29 Nov: the old bar, each node's distance moved 4 s after the release, counted the group's boil as follow; in the old
 * engine too only rings 1 and 2 really come along). The old measure and the share of the group that ends where it started are still printed.
 */
const REF = { 1: 0.489, 2: 0.091, 3: 0.004, '4+': -0.010 };
const FLOOR = { 1: 0.343, 2: 0.064, 3: 0.002, '4+': -0.007 };
const reason = !existsSync(join(DIST, 'index.html')) ? `${DIST} is not built; run VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench`
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };

/** Every node of the view: graph position, screen position; the view's links; the camera. */
const snapshot = (page) => page.evaluate(() => {
  const { sigma } = window.__graphBench;
  const g = sigma.getGraph();
  const nodes = {};
  g.forEachNode((id, a) => { nodes[id] = { x: a.x, y: a.y, screen: sigma.graphToViewport({ x: a.x, y: a.y }) }; });
  const links = [];
  g.forEachEdge((_e, _a, s, t) => links.push([s, t]));
  return { nodes, links, camera: JSON.stringify(sigma.getCamera().getState()) };
});

/** Let the engine run `n` more ticks, or until it rests. */
async function ticks(page, n) {
  const until = await page.evaluate((n) => window.__graphBench.debug().ticks + n, n);
  await page.waitForFunction((until) => { const d = window.__graphBench.debug(); return d.ticks >= until || d.settled; }, until, { polling: 'raf', timeout: 120_000 });
}

async function dragOnce(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
  await context.addInitScript(() => { if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { value: true }); });
  const foreign = [];
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if ((u.hostname === '127.0.0.1' && u.port === String(PORT)) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    foreign.push(u.href);
    return route.abort();
  });
  try {
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/#/explore?mode=relate`, { waitUntil: 'load' });
    await page.waitForFunction(() => {
      const b = window.__graphBench, d = b?.debug();
      return d && d.nodes === 800 && d.settled && d.queue === 0 && !d.staging && !d.raf && !b.sigma.getCamera().isAnimating();
    }, null, { timeout: 120_000, polling: 100 });
    const before = await snapshot(page);
    assert.ok(before.nodes[ROOT], `${ROOT} is in Explore's 1k view`);
    const stage = await page.locator('[data-testid="graph-stage"]').boundingBox();
    const x = stage.x + before.nodes[ROOT].screen.x, y = stage.y + before.nodes[ROOT].screen.y;
    await page.evaluate(() => { window.__dragFollowDown = null; window.__graphBench.sigma.once('downNode', ({ node }) => { window.__dragFollowDown = node; }); });
    // the old graph's drag: pressed, 144 px right in 20 steps over about 600 ms (2 ticks a step), held 1 s, released, 4 s on (or at rest)
    await page.mouse.move(x, y);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => window.__dragFollowDown), ROOT, `the press is on ${ROOT}`);
    for (let i = 1; i <= 20; i++) { await page.mouse.move(x + (DRAG_PX * i) / 20, y); await ticks(page, 2); }
    await ticks(page, 60);
    const mid = await snapshot(page);
    await page.mouse.up();
    await ticks(page, 240);
    const after = await snapshot(page);
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
    return table(before, mid, after);
  } finally { await context.close(); }
}

/** Each ring's median of node displacement over the root's (graph units; the root's at mid, as the reference measured it). */
function table(before, mid, after) {
  const adj = new Map();
  for (const [s, t] of before.links) { (adj.get(s) ?? adj.set(s, []).get(s)).push(t); (adj.get(t) ?? adj.set(t, []).get(t)).push(s); }
  const hop = new Map([[ROOT, 0]]);
  for (const q = [ROOT]; q.length;) { const u = q.shift(); for (const v of adj.get(u) ?? []) if (!hop.has(v)) { hop.set(v, hop.get(u) + 1); q.push(v); } }
  const moved = (at, id) => Math.hypot(at.nodes[id].x - before.nodes[id].x, at.nodes[id].y - before.nodes[id].y);
  const movedPx = (at, id) => Math.hypot(at.nodes[id].screen.x - before.nodes[id].screen.x, at.nodes[id].screen.y - before.nodes[id].screen.y);
  const root = moved(mid, ROOT);
  const ux = (mid.nodes[ROOT].x - before.nodes[ROOT].x) / root, uy = (mid.nodes[ROOT].y - before.nodes[ROOT].y) / root;
  const along = (at, id) => ((at.nodes[id].x - before.nodes[id].x) * ux + (at.nodes[id].y - before.nodes[id].y) * uy) / root;
  const rings = { 1: [], 2: [], 3: [], '4+': [], unconnected: [] };
  for (const id of Object.keys(before.nodes)) {
    if (id === ROOT) continue;
    const h = hop.get(id);
    rings[h === undefined ? 'unconnected' : h >= 4 ? '4+' : h].push(id);
  }
  const group = Object.keys(before.nodes).filter((id) => id !== ROOT && hop.has(id));
  return {
    rootMidPx: movedPx(mid, ROOT), rootMidGraph: root, cameraKept: before.camera === mid.camera && mid.camera === after.camera,
    rings: Object.fromEntries(Object.entries(rings).map(([ring, ids]) => [ring, {
      n: ids.length, along: median(ids.map((id) => along(mid, id))), mid: median(ids.map((id) => moved(mid, id) / root)), after: median(ids.map((id) => moved(after, id) / root)),
    }])),
    group: group.length, stillShare: group.filter((id) => movedPx(after, id) < 3).length / group.length,
  };
}

function print(run, t) {
  const f = (v) => (Number.isFinite(v) ? v.toFixed(2) : '-').padStart(6);
  const lines = [`drag-follow run ${run}: ${ROOT} moved ${t.rootMidPx.toFixed(1)} screen px; camera kept: ${t.cameraKept}`,
    'ring           n   along   floor     ref | distance moved: mid  after'];
  const f3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : '-').padStart(8);
  for (const [ring, r] of Object.entries(t.rings)) lines.push(`${ring.padEnd(11)}${String(r.n).padStart(5)}${f3(r.along)}${f3(FLOOR[ring])}${f3(REF[ring])} |${' '.repeat(15)}${f(r.mid)}${f(r.after)}`);
  lines.push(`within 3 px of its start 4 s after the release: ${(100 * t.stillShare).toFixed(1)}% of the ${t.group} nodes of its group (printed, not a bar)`);
  console.log(lines.join('\n'));
}

test(`dragging ${ROOT} ${DRAG_PX} px in Explore's 1k view: every ring follows along the drag at 70 percent of the old graph or more, in ${RUNS} of ${RUNS} runs`, { skip: reason || false }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), startServer({ dist: DIST, port: PORT })]);
  const runs = [];
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      for (let run = 1; run <= RUNS; run++) { const t = await dragOnce(browser); runs.push(t); print(run, t); }
    } finally { await browser.close(); }
  } finally {
    await server.close();
    if (process.env.VEIL_E2E_OUT) writeFileSync(process.env.VEIL_E2E_OUT, JSON.stringify({ root: ROOT, dragPx: DRAG_PX, ref: REF, floor: FLOOR, runs }, null, 2) + '\n');
  }
  for (const [i, t] of runs.entries()) {
    assert.ok(t.rootMidPx > DRAG_PX - 10, `run ${i + 1}: the pointer dragged ${ROOT} (${t.rootMidPx.toFixed(1)} px)`);
    assert.ok(t.cameraKept, `run ${i + 1}: the camera did not move`);
    for (const ring of Object.keys(FLOOR)) assert.ok(t.rings[ring].along >= FLOOR[ring], `run ${i + 1}: ring ${ring} follows ${t.rings[ring].along.toFixed(3)} along the drag, under the floor ${FLOOR[ring]}`);
  }
});
