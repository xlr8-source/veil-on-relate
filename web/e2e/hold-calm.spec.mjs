// The hold detector (D-80; owner #897 and #898): HIS hand past the slip. In Explore's 1k view he drags a node of the 446-node
// group round Zorvex Q. (p:W0009, 120 links) 60 to 300 px. He saw Zorvex's ring boil, and while he held the node still at the end of the
// drag the other nodes kept gliding. This spec plays that hand in real Chromium, one pointer event an engine tick:
//   drag    the pointer arrives and rests 300 ms, the press, PX px to the right at 7.5 px an event, the release, then 2 s;
//   hold    the same, but the pointer stops and holds still 3 s (no pointer event) before the release;
//   hand    his hand on the hub (owner #923): the press trembles 2 px for 12 events, then the drag, then a 3 s hold that trembles 2 px;
//   still   the press and a 3 s hold with a tremor of T px (0 to 2) and no drag, started S s after the page can first be touched.
// Every frame it records the place of every node of the group. Bars:
//   - no ring node (Zorvex's neighbours, not the dragged node) turns back more than twice in the whole recording;
//   - from 1 s after the pointer stops until the release no node of the group moves 0.5 px, and none turns back more than twice after the stop;
//   - from 1 s after the release nothing moves 0.5 px;
//   - still: no node other than the pressed one moves 1 px from the press on (a settle he can see after he can touch the graph is glide);
//   - the magnet (owner #923, "like a magnet pushing them away from the center"): from the stop on, the dragged node no longer
//     moves away from anything, so a node one or two links from it that gets farther from it than at the stop was pushed away. At most
//     BAR.magnetMovers such nodes get over BAR.magnetPx farther (on the build the owner tried: 19 to 45 in the hub cases; the unit bar is the same, holdCalm.test.ts).
// A second in this spec is 60 engine ticks while the engine runs (headless software WebGL draws the 1k at about 10 frames a second and the
// engine ticks once a frame, P-30) and a wall second once it rests.
// Needs a bench build (the site build has no position hook):
//   VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench
//   VEIL_CHROMIUM=<chromium> node --test e2e/hold-calm.spec.mjs
// VEIL_BENCH_DIST (default dist-bench), VEIL_E2E_PORT (default 4991), VEIL_E2E_URL=<a bench build already served>,
// VEIL_HOLD_CASES (kind:hop:px list; hop 0 is Zorvex himself; default the 18 holds, the 18 drags and 2 stills, still:S:T, at 30 and 60 s.
// still:2:0 and still:10:2 press while the 1k view is still coming to rest after the load: 150 engine ticks, 2.5 s on his screen but
// about 15 s in headless Chromium, so they are red here on any build and are not in the default list),
// VEIL_HOLD_SAVEDATA=1 (Relate off in the tab), VEIL_E2E_OUT=<file> (JSON, with each case's press point for the pixel mode).
// Pixel mode, for a build with no hook (the site build the owner sees): VEIL_HOLD_PIXELS=<the JSON a bench run of the same commit wrote>
// with VEIL_E2E_URL or VEIL_BENCH_DIST set to the site build. It plays the hold cases by the wall clock at the bench run's press points and
// compares screenshots of the stage: 1 s against 3 s after the pointer stops, and 1 s against 3 s after the release. Any changed pixel is
// motion he can see. Local requests only; the user agent is plain Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', process.env.VEIL_BENCH_DIST || 'dist-bench');
const PORT = Number(process.env.VEIL_E2E_PORT || 4991);
const GIVEN_URL = process.env.VEIL_E2E_URL || '';
const PIXELS = process.env.VEIL_HOLD_PIXELS || '';
const SAVE_DATA = process.env.VEIL_HOLD_SAVEDATA === '1';
const SHOTS = process.env.VEIL_SHOT_DIR || '';
const DEFAULT = ['hand:0:300', 'hand:0:60', ...[0, 1, 2, 3, 4, 5].flatMap((h) => [60, 150, 300].map((px) => `hold:${h}:${px}`)), ...[0, 1, 2, 3, 4, 5].flatMap((h) => [60, 150, 300].map((px) => `drag:${h}:${px}`)),
  'still:30:1', 'still:60:2'].join(',');
const CASES = (process.env.VEIL_HOLD_CASES || DEFAULT).split(',').filter(Boolean).map((s) => { const [kind, a, b] = s.split(':'); return { kind, a: Number(a), b: Number(b), key: s }; });
const ZORVEX = 'p:W0009';
const SPEED_PX = 7.5, HOLD_TICKS = 180, AFTER_TICKS = 120, SECOND = 60;
const NOISE_PX = 0.05;
const BAR = { ringFlips: 2, restPx: 0.5, stillPx: 1, magnetPx: 5, magnetMovers: 15 };
const reason = !GIVEN_URL && !existsSync(join(DIST, 'index.html')) ? `${DIST} is not built; run VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench`
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPage(browser, url) {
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
  return { context, page, foreign };
}

const benchRest = (page) => page.waitForFunction(() => {
  const b = window.__graphBench, d = b?.debug();
  return d && d.nodes === 800 && d.settled && d.queue === 0 && !d.staging && !d.raf && !b.sigma.getCamera().isAnimating();
}, null, { timeout: 120_000, polling: 100 });

/** The 1k view at rest, as the other detectors wait for it; `early`: only until the 800 nodes are drawn (he can touch the graph). */
async function openExplore(browser, url, early = false) {
  const s = await newPage(browser, url);
  if (early) await s.page.waitForFunction(() => window.__graphBench?.debug().nodes === 1000, null, { timeout: 120_000, polling: 50 });
  else {
    await benchRest(s.page);
    if (!SAVE_DATA) { await sleep(3000); await benchRest(s.page); } // Relate starts in the tab as the owner opens the page
    await sleep(400); // the labels are placed 120 ms after the camera stops
  }
  s.t0 = Date.now();
  s.stage = await s.page.locator('[data-testid="graph-stage"]').boundingBox();
  return s;
}

const layout = (page) => page.evaluate(() => {
  const { sigma } = window.__graphBench, g = sigma.getGraph();
  const screen = {}, adj = {};
  g.forEachNode((id, a) => { screen[id] = sigma.graphToViewport({ x: a.x, y: a.y }); adj[id] = g.neighbors(id); });
  return { screen, adj };
});

function hopsFrom(adj, from) {
  const hop = new Map([[from, 0]]);
  for (const q = [from]; q.length;) { const u = q.shift(); for (const v of adj[u] ?? []) if (!hop.has(v)) { hop.set(v, hop.get(u) + 1); q.push(v); } }
  return hop;
}

/** In the page: every frame until `done`, each id's place (px at the start scale). */
const startRecorder = (page, ids) => page.evaluate((ids) => {
  const b = window.__graphBench, g = b.sigma.getGraph();
  const o = b.sigma.graphToViewport({ x: 0, y: 0 }), u = b.sigma.graphToViewport({ x: 1, y: 0 }), scale = Math.hypot(u.x - o.x, u.y - o.y);
  const rec = { frames: [], marks: {}, done: false };
  window.__holdRec = rec;
  const frame = () => {
    const pos = new Float32Array(ids.length * 2);
    ids.forEach((id, i) => { const a = g.getNodeAttributes(id); pos[2 * i] = a.x * scale; pos[2 * i + 1] = a.y * scale; });
    rec.frames.push({ ticks: b.debug().ticks, pos });
    if (!rec.done) requestAnimationFrame(frame);
  };
  frame();
}, ids);
const mark = (page, name) => page.evaluate((name) => { window.__holdRec.marks[name] = window.__holdRec.frames.length - 1; }, name);
const readRecorder = (page) => page.evaluate(() => { const r = window.__holdRec; r.done = true; return { marks: r.marks, frames: r.frames.map((f) => Array.from(f.pos)) }; });
/** One engine tick (at least 16 ms, as a 60 Hz mouse sends its events). */
const tick = async (page) => {
  const until = await page.evaluate(() => window.__graphBench.debug().ticks + 1);
  await Promise.all([sleep(16), page.waitForFunction((until) => { const d = window.__graphBench.debug(); return d.ticks >= until || d.settled; }, until, { polling: 'raf', timeout: 60_000 })]);
};
/** `n` engine ticks, or `n` / 60 wall seconds once the engine rests. */
async function wait(page, n) {
  const t0 = Date.now();
  const until = await page.evaluate((n) => window.__graphBench.debug().ticks + n, n);
  await page.waitForFunction((until) => { const d = window.__graphBench.debug(); return d.ticks >= until || d.settled; }, until, { polling: 'raf', timeout: 240_000 });
  if (await page.evaluate((until) => window.__graphBench.debug().ticks < until, until)) await sleep(Math.max(0, (n / 60) * 1000 - (Date.now() - t0)));
}

/** The node the case presses: `hop` links from Zorvex, in view and alone under the pointer, the first by id. */
function pick(s, info, hop) {
  const h = hopsFrom(info.adj, ZORVEX), ids = Object.keys(info.screen);
  const alone = (id) => ids.every((o) => o === id || Math.hypot(info.screen[o].x - info.screen[id].x, info.screen[o].y - info.screen[id].y) > 9);
  // room for the longest drag (300 px) to the right, or else to the left, clear of the side panel
  const right = (id) => info.screen[id].x + 320 < s.stage.width - 340, left = (id) => info.screen[id].x - 320 > 60;
  const inView = (id) => { const p = info.screen[id]; return p.x > 60 && p.x < s.stage.width - 340 && p.y > 140 && p.y < s.stage.height - 80 && (right(id) || left(id)); };
  const node = [...h.entries()].filter(([id, d]) => d === hop && inView(id) && alone(id)).map(([id]) => id).sort()[0];
  assert.ok(node, `a node ${hop} links from ${ZORVEX} is in view and alone`);
  return { node, group: [...h.keys()], dir: right(node) ? 1 : -1 };
}

async function arrive(page, x, y) {
  await page.mouse.move(x - 40, y - 25);
  for (let i = 1; i <= 5; i++) { await page.mouse.move(x - 40 + (40 * i) / 5, y - 25 + (25 * i) / 5); await sleep(16); }
  await sleep(300);
}

async function dragCase(browser, url, c) {
  const s = await openExplore(browser, url);
  try {
    const info = await layout(s.page);
    assert.equal(info.adj[ZORVEX].length, 120, `${ZORVEX} has 120 neighbours`);
    const { node, group, dir } = pick(s, info, c.a);
    const ring = info.adj[ZORVEX].filter((id) => id !== node), others = group.filter((id) => id !== node && !ring.includes(id));
    const near = hopsFrom(info.adj, node), close = [...ring, ...others].map((id, i) => (near.get(id) <= 2 ? i : -1)).filter((i) => i >= 0);
    const x = s.stage.x + info.screen[node].x, y = s.stage.y + info.screen[node].y;
    await s.page.evaluate(() => { window.__holdDown = null; window.__graphBench.sigma.once('downNode', ({ node }) => { window.__holdDown = node; }); });
    await startRecorder(s.page, [...ring, ...others, node]);
    await arrive(s.page, x, y);
    await mark(s.page, 'down');
    await s.page.mouse.down();
    const shake = (k, at) => s.page.mouse.move(at + 2 * Math.sin(k * 0.9), y + 2 * Math.cos(k * 1.3));
    if (c.kind === 'hand') for (let k = 1; k <= 12; k++) { await shake(k, x); await tick(s.page); }
    const steps = Math.max(1, Math.round(c.b / SPEED_PX));
    for (let i = 1; i <= steps; i++) { await s.page.mouse.move(x + (dir * c.b * i) / steps, y); await tick(s.page); }
    await mark(s.page, 'stop');
    if (c.kind === 'hand') {
      for (let k = 1; k <= SECOND; k++) { await shake(k, x + dir * c.b); await tick(s.page); }
      await mark(s.page, 'stop1');
      await wait(s.page, HOLD_TICKS - SECOND);
    }
    if (c.kind === 'hold') {
      await wait(s.page, SECOND);
      await mark(s.page, 'stop1');
      if (SHOTS) await s.page.screenshot({ path: join(SHOTS, `${c.key.replaceAll(':', '-')}-stop1.png`), clip: s.stage });
      await wait(s.page, HOLD_TICKS - SECOND);
      if (SHOTS) await s.page.screenshot({ path: join(SHOTS, `${c.key.replaceAll(':', '-')}-stop3.png`), clip: s.stage });
    }
    await mark(s.page, 'up');
    await s.page.mouse.up();
    await wait(s.page, SECOND);
    await mark(s.page, 'up1');
    await wait(s.page, AFTER_TICKS - SECOND);
    const rec = await readRecorder(s.page);
    assert.deepEqual(s.foreign, [], 'local requests only');
    assert.equal(await s.page.evaluate(() => window.__holdDown), node, `the press is on ${node}`);
    return { ...measure(rec, ring.length, others.length, c, dir, close), node, at: { x, y, dir } };
  } finally { await s.context.close(); }
}

/** The press with no drag: started `c.a` seconds after the 800 nodes are drawn, held 3 s with a tremor of `c.b` px. */
async function stillCase(browser, url, c) {
  const s = await openExplore(browser, url, true);
  try {
    await sleep(Math.max(0, c.a * 1000 - (Date.now() - s.t0)));
    const settledAtPress = await s.page.evaluate(() => { const d = window.__graphBench.debug(); return d.settled && d.queue === 0 && !d.staging; });
    const info = await layout(s.page);
    const { node, group } = pick(s, info, 2);
    const ids = [...group.filter((id) => id !== node), node];
    const x = s.stage.x + info.screen[node].x, y = s.stage.y + info.screen[node].y;
    await s.page.mouse.move(x, y);
    await startRecorder(s.page, ids);
    await s.page.mouse.down();
    const t0 = Date.now();
    for (let k = 1; Date.now() - t0 < 3000; k++) { if (c.b > 0) await s.page.mouse.move(x + c.b * Math.sin(k * 0.9), y + c.b * Math.cos(k * 1.3)); await sleep(32); }
    await s.page.mouse.up();
    await sleep(1000);
    const rec = await readRecorder(s.page);
    const F = rec.frames, n = ids.length - 1;
    let moved = 0, movers = 0;
    for (let i = 0; i < n; i++) { let m = 0; for (const f of F) m = Math.max(m, Math.hypot(f[2 * i] - F[0][2 * i], f[2 * i + 1] - F[0][2 * i + 1])); moved = Math.max(moved, m); if (m >= BAR.stillPx) movers++; }
    const fails = moved >= BAR.stillPx ? [`${movers} nodes other than the pressed one moved up to ${moved.toFixed(2)} px during the hold${settledAtPress ? '' : ' (the layout was still settling at the press)'}`] : [];
    return { node, at: { x, y }, settledAtPress, stillMaxPx: moved, stillMovers: movers, pass: fails.length === 0, fails };
  } finally { await s.context.close(); }
}

function measure(rec, nRing, nOthers, c, dir, close) {
  const F = rec.frames, M = rec.marks, n = nRing + nOthers, last = F.length - 1;
  const flips = (i, from) => {
    let k2 = 0;
    for (let k = Math.max(2, from); k <= last; k++) {
      const vx = F[k][2 * i] - F[k - 1][2 * i], vy = F[k][2 * i + 1] - F[k - 1][2 * i + 1], wx = F[k - 1][2 * i] - F[k - 2][2 * i], wy = F[k - 1][2 * i + 1] - F[k - 2][2 * i + 1];
      if (Math.hypot(vx, vy) > NOISE_PX && Math.hypot(wx, wy) > NOISE_PX && vx * wx + vy * wy < 0) k2++;
    }
    return k2;
  };
  const glide = (i, from, to) => { let m = 0; for (let k = from + 1; k <= to; k++) m = Math.max(m, Math.hypot(F[k][2 * i] - F[from][2 * i], F[k][2 * i + 1] - F[from][2 * i + 1])); return m; };
  const path = (i) => { let p = 0; for (let k = 1; k <= last; k++) p += Math.hypot(F[k][2 * i] - F[k - 1][2 * i], F[k][2 * i + 1] - F[k - 1][2 * i + 1]); return p; };
  const all = [...Array(n).keys()], ringIdx = all.slice(0, nRing);
  const ringFlips = ringIdx.map((i) => flips(i, 2));
  const r = {
    frames: F.length, ringFlippers: ringFlips.filter((v) => v > BAR.ringFlips).length, ringMaxFlips: Math.max(0, ...ringFlips), ringMaxPath: Math.max(0, ...ringIdx.map(path)),
    dragged: dir * (F[M.up][2 * n] - F[0][2 * n]),
    afterGlide: Math.max(0, ...[...all, n].map((i) => glide(i, M.up1, last))),
  };
  const fails = [];
  if (r.ringFlippers > 0) fails.push(`${r.ringFlippers} ring nodes turned back over ${BAR.ringFlips} times (up to ${r.ringMaxFlips})`);
  if (c.kind === 'hold') {
    r.holdGlide = Math.max(0, ...all.map((i) => glide(i, M.stop1, M.up)));
    r.holdFlippers = all.filter((i) => flips(i, M.stop + 2) > BAR.ringFlips).length;
    if (r.holdGlide >= BAR.restPx) fails.push(`held still, a node glided ${r.holdGlide.toFixed(2)} px after the first second`);
    if (r.holdFlippers > 0) fails.push(`${r.holdFlippers} nodes turned back over ${BAR.ringFlips} times after the pointer stopped`);
  }
  const rad = (k, i) => Math.hypot(F[k][2 * i] - F[k][2 * n], F[k][2 * i + 1] - F[k][2 * n + 1]);
  const away = close.map((i) => { let m = 0; for (let k = M.stop; k <= last; k++) m = Math.max(m, rad(k, i) - rad(M.stop, i)); return m; });
  r.magnet = Math.max(0, ...away);
  r.magnetMovers = away.filter((d) => d > BAR.magnetPx).length;
  if (r.magnetMovers > BAR.magnetMovers) fails.push(`${r.magnetMovers} nodes near the dragged one were pushed over ${BAR.magnetPx} px away from it after the stop (up to ${r.magnet.toFixed(1)} px)`);
  if (r.afterGlide >= BAR.restPx) fails.push(`a node moved ${r.afterGlide.toFixed(2)} px later than 1 s after the release`);
  if (r.dragged < c.b - 10) fails.push(`the node is ${r.dragged.toFixed(1)} px along, not under the pointer`);
  return { ...r, pass: fails.length === 0, fails };
}

/** Changed pixels between two PNG screenshots (decoded in a blank page: no image library here). */
const changed = (page, a, b) => page.evaluate(async ([a, b]) => {
  const load = async (b64) => { const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
  const [p, q] = await Promise.all([load(a), load(b)]);
  let n = 0;
  for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 24) n++;
  return n;
}, [a.toString('base64'), b.toString('base64')]);

/** The hold by the wall clock on a build with no hook, judged by its pixels. */
async function pixelCase(browser, url, c, at, differ) {
  const s = await newPage(browser, url);
  try {
    // no hook to ask: the picture is at rest when two screenshots 1 s apart are the same, twice running
    const stage = await s.page.locator('[data-testid="graph-stage"]').boundingBox();
    const clip = { x: stage.x, y: stage.y + 100, width: stage.width - 360, height: stage.height - 160 }; // the graph, not the side panel or the run line
    const shot = () => s.page.screenshot({ clip });
    await sleep(8000);
    for (let same = 0, prev = await shot(), t = 0; same < 2 && t < 90; t++) { await sleep(1000); const now = await shot(); same = (await changed(differ, prev, now)) === 0 ? same + 1 : 0; prev = now; }
    const rest = await shot();
    await arrive(s.page, at.x, at.y);
    await s.page.mouse.down();
    const steps = Math.max(1, Math.round(c.b / SPEED_PX));
    for (let i = 1; i <= steps; i++) { await s.page.mouse.move(at.x + (at.dir * c.b * i) / steps, at.y); await sleep(100); } // one event a frame at the headless frame rate
    await sleep(1000);
    const stop1 = await shot();
    await sleep(2000);
    const stop3 = await shot();
    await s.page.mouse.up();
    await sleep(1000);
    const up1 = await shot();
    await sleep(2000);
    const up3 = await shot();
    assert.deepEqual(s.foreign, [], 'local requests only');
    if (SHOTS) for (const [name, buf] of Object.entries({ rest, stop1, stop3, up1, up3 })) writeFileSync(join(SHOTS, `px-${c.key.replaceAll(':', '-')}-${name}.png`), buf);
    const r = { dragPixels: await changed(differ, rest, stop1), holdPixels: await changed(differ, stop1, stop3), afterPixels: await changed(differ, up1, up3) };
    const fails = [];
    if (r.dragPixels < 20) fails.push(`the drag changed only ${r.dragPixels} pixels: the press missed the node`);
    if (r.holdPixels > 0) fails.push(`held still, ${r.holdPixels} pixels changed between 1 s and 3 s after the pointer stopped`);
    if (r.afterPixels > 0) fails.push(`${r.afterPixels} pixels changed between 1 s and 3 s after the release`);
    return { ...r, at, pass: fails.length === 0, fails };
  } finally { await s.context.close(); }
}

test(`hold-calm: a drag in ${ZORVEX}'s group that stops and holds leaves his ring unboiled and nothing gliding`, { skip: reason || false, timeout: 7_200_000 }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), GIVEN_URL ? null : startServer({ dist: DIST, port: PORT })]);
  const url = GIVEN_URL || `http://127.0.0.1:${PORT}/`;
  const points = PIXELS ? Object.fromEntries(JSON.parse(readFileSync(PIXELS, 'utf8')).rows.map((r) => [r.key, r.at])) : null;
  const rows = [];
  const f = (v) => (Number.isFinite(v) ? v.toFixed(2) : '-');
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      const differ = PIXELS ? await (await browser.newContext()).newPage() : null;
      for (const c of CASES) {
        if (PIXELS && (c.kind !== 'hold' || !points[c.key])) continue;
        const r = { key: c.key, ...(PIXELS ? await pixelCase(browser, url, c, points[c.key], differ) : c.kind === 'still' ? await stillCase(browser, url, c) : await dragCase(browser, url, c)) };
        rows.push(r);
        const what = PIXELS ? `pixels changed: drag ${r.dragPixels}, held 1 s to 3 s ${r.holdPixels}, after the release 1 s to 3 s ${r.afterPixels}`
          : c.kind === 'still' ? `${r.node} settled at press ${r.settledAtPress}: others moved up to ${f(r.stillMaxPx)} px (${r.stillMovers} nodes)`
          : `${r.node.padEnd(11)} ring flips ${r.ringMaxFlips} (${r.ringFlippers} over) path ${f(r.ringMaxPath)}magnet ${f(r.magnet)} (${r.magnetMovers} over) ${c.kind === 'hold' ? ` | held glide ${f(r.holdGlide)} flippers ${r.holdFlippers}` : ''} | after glide ${f(r.afterGlide)}`;
        console.log(`hold-calm ${c.key.padEnd(11)} ${what} | ${r.pass ? 'GREEN' : `RED ${r.fails.join('; ')}`}`);
      }
    } finally { await browser.close(); }
  } finally {
    await server?.close();
    if (process.env.VEIL_E2E_OUT) writeFileSync(process.env.VEIL_E2E_OUT, JSON.stringify({ bar: BAR, pixels: !!PIXELS, live: !SAVE_DATA, rows }, null, 2) + '\n');
  }
  assert.ok(rows.length > 0, 'at least one case ran');
  const red = rows.filter((r) => !r.pass);
  assert.equal(red.length, 0, `${red.length} of ${rows.length} cases are not calm:\n${red.map((r) => `${r.key}: ${r.fails.join('; ')}`).join('\n')}`);
});
