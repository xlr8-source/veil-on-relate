// The ring-calm detector (D-80; owner #874, flaws A and B on the build he likes). What the eye sees, frame by frame, in Explore's 1k view:
//  A. SELECT: a plain click on a node 2, 3, 5 or 10 links from Zorvex Q. (p:W0009, 120 links). For 3 s after the release every one of
//     Zorvex's 120 neighbours is sampled every frame: its place and its drawn state (size, colour, opacity, shown or hidden, label text, label
//     shown or hidden, label side, zIndex, halo, ring: the attributes sigma draws from), from the pointer's arrival (hover, then the click) to
//     3 s after the release, Relate live in the tab. Bar: per ring node at most 2 changes of its drawn state (the hover and the select may each
//     restyle once), no direction flip, under 1 px of path.
//  B. DRAG START in a small group (e:W0005's, 8 nodes): press, 16 px in 8 steps of 2 ticks (the 6 px click slop, then 10 px, about 300 ms of
//     engine time), then the hand holds still on the node for 3 s. Bar: from 1 s after the press the other nodes do not turn about their
//     centroid (under 1 deg summed; the pull's own swing in the first second is follow, reported as pullTurnSum) and none flips direction more
//     than once.
// Time is the engine's (60 ticks a second) where the engine runs; headless software WebGL draws the 1k at about 10 frames a second (P-30).
// Run after a bench build (the hook is how the spec reads the graph):
//   VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench
//   VEIL_CHROMIUM=<chromium> node --test e2e/ring-calm.spec.mjs
// VEIL_E2E_URL=http://127.0.0.1:<port>/ drives a bench build already served. VEIL_BENCH_DIST (default dist-bench), VEIL_E2E_PORT (default
// 4987), VEIL_RING_RUNS (default 1), VEIL_RING_CASES (comma list), VEIL_E2E_OUT=<file> (JSON). Local requests only; user agent Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', process.env.VEIL_BENCH_DIST || 'dist-bench');
const PORT = Number(process.env.VEIL_E2E_PORT || 4987);
const GIVEN_URL = process.env.VEIL_E2E_URL || '';
const RUNS = Number(process.env.VEIL_RING_RUNS || 1);
const ONLY = (process.env.VEIL_RING_CASES || '').split(',').filter(Boolean);
const HUB = 'p:W0009';
const SMALL = 'e:W0005';
const SELECT_MS = 3000;
/** The hold after the drag start's 16 px pull: 3 s of engine time. */
const HOLD_TICKS = 180;
/** Relate starts in the tab as the owner opens the page; VEIL_RING_SAVEDATA=1 keeps it off (the page alone). */
const SAVE_DATA = process.env.VEIL_RING_SAVEDATA === '1';
const NOISE_PX = 0.05;
const BAR = { drawnChanges: 2, flips: 0, pathPx: 1, turnDeg: 1, dragFlips: 1 };
const DRAWN = ['size', 'color', 'opacity', 'vis', 'label', 'labelVis', 'labelPos', 'z', 'halo', 'ring'];
const reason = !GIVEN_URL && !existsSync(join(DIST, 'index.html')) ? `${DIST} is not built; run VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench`
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);
const deg = (rad) => (rad * 180) / Math.PI;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openExplore(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
  if (SAVE_DATA) await context.addInitScript(() => { if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { value: true }); });
  const foreign = [];
  const origin = new URL(url).origin;
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === origin || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    foreign.push(u.href);
    return route.abort();
  });
  const page = await context.newPage();
  await page.goto(`${url}#/explore?mode=relate`, { waitUntil: 'load' });
  const rest = () => page.waitForFunction(() => {
    const b = window.__graphBench, d = b?.debug();
    return d && d.nodes === 800 && d.settled && d.queue === 0 && !d.staging && !d.raf && !b.sigma.getCamera().isAnimating();
  }, null, { timeout: 120_000, polling: 100 });
  await rest();
  if (!SAVE_DATA) { await sleep(3000); await rest(); } // Relate starts in the tab and may pick the ids again
  await sleep(400); // the labels are placed 120 ms after the camera stops
  const stage = await page.locator('[data-testid="graph-stage"]').boundingBox();
  const info = await page.evaluate(() => {
    const { sigma } = window.__graphBench, g = sigma.getGraph();
    const screen = {}, adj = {};
    g.forEachNode((id, a) => { screen[id] = sigma.graphToViewport({ x: a.x, y: a.y }); adj[id] = g.neighbors(id); });
    return { screen, adj };
  });
  return { context, page, foreign, stage, ...info };
}

function hopsFrom(adj, from) {
  const hop = new Map([[from, 0]]);
  for (const q = [from]; q.length;) { const u = q.shift(); for (const v of adj[u] ?? []) if (!hop.has(v)) { hop.set(v, hop.get(u) + 1); q.push(v); } }
  return hop;
}

/** In the page: every frame from now until `stop()` returns true, each id's place (px at the start scale) and drawn attributes. */
const startRecorder = (page, ids) => page.evaluate(({ ids, drawn }) => {
  const b = window.__graphBench, g = b.sigma.getGraph();
  const o = b.sigma.graphToViewport({ x: 0, y: 0 }), u = b.sigma.graphToViewport({ x: 1, y: 0 }), scale = Math.hypot(u.x - o.x, u.y - o.y);
  const rec = { frames: [], marks: {}, done: false, stopAt: null };
  window.__ringRec = rec;
  const frame = () => {
    const d = b.debug();
    rec.frames.push({ t: performance.now(), ticks: d.ticks, pos: ids.map((id) => { const a = g.getNodeAttributes(id); return [a.x * scale, a.y * scale]; }), look: ids.map((id) => { const a = g.getNodeAttributes(id); return drawn.map((k) => (typeof a[k] === 'number' ? Math.round(a[k] * 1000) / 1000 : a[k] ?? null)).join('|'); }) });
    if (rec.stopAt !== null && (performance.now() >= rec.stopAt.t && d.ticks >= rec.stopAt.ticks)) { rec.done = true; return; }
    requestAnimationFrame(frame);
  };
  frame();
}, { ids, drawn: DRAWN });
const mark = (page, name) => page.evaluate((name) => { window.__ringRec.marks[name] = window.__ringRec.frames.length; }, name);
const stopAfter = (page, ms, ticks) => page.evaluate(({ ms, ticks }) => { const d = window.__graphBench.debug(); window.__ringRec.stopAt = { t: performance.now() + ms, ticks: d.ticks + ticks }; }, { ms, ticks });
const ticks = async (page, n) => {
  const until = await page.evaluate((n) => window.__graphBench.debug().ticks + n, n);
  await page.waitForFunction((until) => { const d = window.__graphBench.debug(); return d.ticks >= until || d.settled; }, until, { polling: 'raf', timeout: 60_000 });
};

/** Per node: path, direction flips, drawn changes, over frames [from, to). */
function motion(frames, n) {
  const out = Array.from({ length: n }, () => ({ path: 0, flips: 0, drawn: 0, what: new Set() }));
  for (let k = 1; k < frames.length; k++) {
    for (let i = 0; i < n; i++) {
      const a = frames[k - 1].pos[i], b = frames[k].pos[i], s = out[i];
      const vx = b[0] - a[0], vy = b[1] - a[1], m = Math.hypot(vx, vy);
      s.path += m;
      if (k >= 2 && m > NOISE_PX) { const p = frames[k - 2].pos[i], wx = a[0] - p[0], wy = a[1] - p[1]; if (Math.hypot(wx, wy) > NOISE_PX && vx * wx + vy * wy < 0) s.flips++; }
      if (frames[k].look[i] !== frames[k - 1].look[i]) {
        s.drawn++;
        const x = frames[k - 1].look[i].split('|'), y = frames[k].look[i].split('|');
        DRAWN.forEach((key, j) => { if (x[j] !== y[j]) s.what.add(key); });
      }
    }
  }
  return out;
}

/** The group's summed turn about its centroid, degrees (sum of |cross(r, move)| / sum r^2 per frame) and net. */
function turn(frames, idx) {
  let sum = 0, net = 0;
  for (let k = 1; k < frames.length; k++) {
    const c = (f) => { let x = 0, y = 0; for (const i of idx) { x += f.pos[i][0]; y += f.pos[i][1]; } return [x / idx.length, y / idx.length]; };
    const ca = c(frames[k - 1]), cb = c(frames[k]);
    let cross = 0, r2 = 0;
    for (const i of idx) {
      const rx = frames[k - 1].pos[i][0] - ca[0], ry = frames[k - 1].pos[i][1] - ca[1];
      const dx = frames[k].pos[i][0] - cb[0] - rx, dy = frames[k].pos[i][1] - cb[1] - ry;
      cross += rx * dy - ry * dx; r2 += rx * rx + ry * ry;
    }
    const t = r2 > 0 ? deg(cross / r2) : 0;
    sum += Math.abs(t); net += t;
  }
  return { sum, net: Math.abs(net) };
}

async function selectCase(browser, url, hop) {
  const s = await openExplore(browser, url);
  try {
    const h = hopsFrom(s.adj, HUB);
    const ring = s.adj[HUB];
    assert.equal(ring.length, 120, `${HUB} has 120 neighbours`);
    const inView = (id) => { const p = s.screen[id]; return p.x > 40 && p.x < s.stage.width - 300 && p.y > 140 && p.y < s.stage.height - 80; };
    const node = hop === 0 ? HUB : [...h.entries()].filter(([id, d]) => d === hop && inView(id)).map(([id]) => id).sort()[0];
    assert.ok(node, `a node ${hop} links from ${HUB} is in view`);
    const ids = ring.filter((id) => id !== node);
    const x = s.stage.x + s.screen[node].x, y = s.stage.y + s.screen[node].y;
    // as the owner selects: the pointer comes in over 5 steps, rests 400 ms on the node (hover), then a plain click; every frame from the arrival
    await startRecorder(s.page, ids);
    await s.page.mouse.move(x - 40, y - 25);
    for (let i = 1; i <= 5; i++) { await s.page.mouse.move(x - 40 + (40 * i) / 5, y - 25 + (25 * i) / 5); await sleep(16); }
    await sleep(400);
    await mark(s.page, 'down');
    await s.page.mouse.down();
    await sleep(80);
    await s.page.mouse.up();
    await mark(s.page, 'up');
    await stopAfter(s.page, SELECT_MS, 0);
    await s.page.waitForFunction(() => window.__ringRec.done, null, { timeout: 120_000, polling: 100 });
    const rec = await s.page.evaluate(() => { const r = window.__ringRec; return { frames: r.frames, marks: r.marks }; });
    const card = await s.page.evaluate(() => !!document.querySelector('.node-card-pinned'));
    assert.deepEqual(s.foreign, [], 'local requests only');
    const m = motion(rec.frames, ids.length);
    const hoverPhase = motion(rec.frames.slice(0, rec.marks.down + 1), ids.length);
    const what = new Set(m.flatMap((v) => [...v.what]));
    const r = {
      case: `select-hop${hop}`, node, card, frames: rec.frames.length, live: !SAVE_DATA, hoverMaxDrawn: Math.max(...hoverPhase.map((v) => v.drawn)),
      maxDrawn: Math.max(...m.map((v) => v.drawn)), nodesChanged: m.filter((v) => v.drawn > 0).length, sumDrawn: m.reduce((a, v) => a + v.drawn, 0),
      what: [...what].sort().join(','), maxFlips: Math.max(...m.map((v) => v.flips)), maxPath: Math.max(...m.map((v) => v.path)),
    };
    r.ok = r.card && r.maxDrawn <= BAR.drawnChanges && r.maxFlips <= BAR.flips && r.maxPath < BAR.pathPx;
    return r;
  } finally { await s.context.close(); }
}

async function dragStartCase(browser, url) {
  const s = await openExplore(browser, url);
  try {
    // the small group of SMALL; drag its most linked node
    const group = [...hopsFrom(s.adj, SMALL).keys()];
    assert.ok(group.length >= 3 && group.length <= 8, `${SMALL}'s group has 3 to 8 nodes (${group.length})`);
    const node = [...group].sort((a, b) => s.adj[b].length - s.adj[a].length || (a < b ? -1 : 1))[0];
    const ids = group;
    const iDrag = ids.indexOf(node);
    const others = ids.map((_, i) => i).filter((i) => i !== iDrag);
    const x = s.stage.x + s.screen[node].x, y = s.stage.y + s.screen[node].y;
    await s.page.mouse.move(x - 30, y - 20);
    await s.page.mouse.move(x, y, { steps: 5 });
    await sleep(300);
    await startRecorder(s.page, ids);
    await s.page.mouse.down();
    await mark(s.page, 'down');
    for (let i = 1; i <= 8; i++) { await s.page.mouse.move(x + 2 * i, y); await ticks(s.page, 2); }
    // the hand holds still on the pressed node for 3 s of engine time: a pull that has stopped must not leave the group turning
    await mark(s.page, 'pulled');
    await ticks(s.page, HOLD_TICKS);
    await stopAfter(s.page, 0, 0);
    await s.page.waitForFunction(() => window.__ringRec.done, null, { timeout: 60_000, polling: 100 });
    const rec = await s.page.evaluate(() => { const r = window.__ringRec; return { frames: r.frames, marks: r.marks }; });
    await s.page.mouse.up();
    assert.deepEqual(s.foreign, [], 'local requests only');
    const m = motion(rec.frames, ids.length);
    const t0 = rec.frames[0].ticks;
    const pull = rec.frames.slice(0, rec.marks.pulled + 1);
    const late = rec.frames.filter((f) => f.ticks >= t0 + 60); // from 1 s after the press to the end of the hold
    const t = turn(pull, others), tl = turn(late, others);
    const r = {
      case: 'dragstart-small', node, group: ids.length, frames: rec.frames.length, ticks: rec.frames.at(-1).ticks - t0,
      dragged: m[iDrag].path, pullTurnSum: t.sum, lateTurnSum: tl.sum, lateTurnNet: tl.net, maxFlips: Math.max(...others.map((i) => m[i].flips)), maxPath: Math.max(...others.map((i) => m[i].path)),
    };
    r.ok = r.lateTurnSum < BAR.turnDeg && r.maxFlips <= BAR.dragFlips;
    return r;
  } finally { await s.context.close(); }
}

const CASES = [
  ...[2, 3, 5, 10].map((hop) => ({ name: `select-hop${hop}`, run: (b, u) => selectCase(b, u, hop) })),
  { name: 'dragstart-small', run: dragStartCase },
].filter((c) => ONLY.length === 0 || ONLY.includes(c.name));

test(`ring-calm: a select near ${HUB} leaves its ring still to the eye, a drag start in a small group turns nothing`, { skip: reason || false, timeout: 1_800_000 }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), GIVEN_URL ? null : startServer({ dist: DIST, port: PORT })]);
  const url = GIVEN_URL || `http://127.0.0.1:${PORT}/`;
  const rows = [];
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      for (let run = 1; run <= RUNS; run++) for (const c of CASES) {
        const r = { run, ...(await c.run(browser, url)) };
        rows.push(r);
        console.log(JSON.stringify(r, (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)));
      }
    } finally { await browser.close(); }
  } finally {
    await server?.close();
    if (process.env.VEIL_E2E_OUT) writeFileSync(process.env.VEIL_E2E_OUT, JSON.stringify({ bar: BAR, rows }, null, 2) + '\n');
  }
  for (const r of rows) assert.ok(r.ok, `run ${r.run} ${r.case}: ${JSON.stringify(r)}`);
});
