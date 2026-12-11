// The release detector (D-80; owner #938): HIS hand on a central hub. In Explore's 1k view he pressed Zorvex Q. (p:W0009, 120
// links), dragged it left, right, left and let go. He saw "a spider web", nodes moving "like a living creature with legs", and after the
// release they "did not go back to their places, not normally, not smoothly". This spec plays that hand in real Chromium, one pointer event
// an engine tick: the press on the hub, LEG px left, 2 x LEG right, 2 x LEG left (7.5 px an event), the release, then 2 s.
// The same hand runs up, down, up (owner #940: "the nodes ... start lining up up and down instead of circular, like a +").
// Every frame it records every node of the hub's group (its connected component). Ring shape bar, at every frame from the press to the
// release (owner #940, while the hub is dragged): the spread of the hub's leaves (its neighbours with no other link) round the hub, std x
// over std y, stays within BAR.shapeLo to BAR.shapeHi of its press-time value. How far the worst leaf goes off its press-time distance to
// the hub (leafWorst) is printed, not barred (D-98: only a rigid carry of the leaves kept it within 15%, and the hubs the owner approved
// score over 500%). The same two numbers over the 2 s after the release are printed (afterShape, afterLeaf), not barred.
// Settle bars, judged 2 s after the release:
//   - back in the group: every ring node (the hub's neighbours) stands within its press-time ring reach of the hub (the farthest ring node
//     from the hub at the press, x BAR.ringReach), and every other node of the group within the group's press-time reach x BAR.groupReach;
//   - stopped: over the last BAR.stillTicks ticks before the 2 s mark no node of the group moves BAR.stopPx px in a tick;
//   - no oscillation after the release: no node of the group turns back more than BAR.flips times (steps over NOISE_PX).
// A second here is 60 engine ticks while the engine runs (headless software WebGL draws the 1k at about 10 frames a second and the engine
// ticks once a frame, P-30), and a wall second once it rests. The press must land on the hub (sigma's downNode is checked).
// Needs a bench build: VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench, then
//   VEIL_CHROMIUM=<chromium> node --test e2e/lrl-settle.spec.mjs
// VEIL_BENCH_DIST (default dist-bench), VEIL_E2E_PORT (default 4992), VEIL_LRL_RUNS (default 1), VEIL_LRL_LEG (px, default 150),
// VEIL_E2E_OUT=<file> (JSON rows, with the press point). Local requests only; the user agent is plain Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', process.env.VEIL_BENCH_DIST || 'dist-bench');
const PORT = Number(process.env.VEIL_E2E_PORT || 4992);
const RUNS = Number(process.env.VEIL_LRL_RUNS || 1);
const LEG = Number(process.env.VEIL_LRL_LEG || 150);
const HUB = 'p:W0009';
const SPEED_PX = 7.5, AFTER_TICKS = 120, NOISE_PX = 0.1;
const BAR = { ringReach: 1.25, groupReach: 1.25, stopPx: 0.5, stillTicks: 10, flips: 1, shapeLo: 0.75, shapeHi: 1.33 };
const reason = !existsSync(join(DIST, 'index.html')) ? `${DIST} is not built; run VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench`
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openExplore(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
  const foreign = [], origin = new URL(url).origin;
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
  }, null, { timeout: 240_000, polling: 100 });
  await rest();
  await sleep(3000); // Relate starts in the tab as the owner opens the page
  await rest();
  await sleep(400);
  const stage = await page.locator('[data-testid="graph-stage"]').boundingBox();
  return { context, page, foreign, stage };
}

const layout = (page) => page.evaluate(() => {
  const { sigma } = window.__graphBench, g = sigma.getGraph();
  const screen = {}, adj = {};
  g.forEachNode((id, a) => { screen[id] = sigma.graphToViewport({ x: a.x, y: a.y }); adj[id] = g.neighbors(id); });
  return { screen, adj };
});

function component(adj, from) {
  const seen = new Set([from]);
  for (const q = [from]; q.length;) for (const v of adj[q.shift()] ?? []) if (!seen.has(v)) { seen.add(v); q.push(v); }
  return [...seen];
}

const startRecorder = (page, ids) => page.evaluate((ids) => {
  const b = window.__graphBench, g = b.sigma.getGraph();
  const o = b.sigma.graphToViewport({ x: 0, y: 0 }), u = b.sigma.graphToViewport({ x: 1, y: 0 }), scale = Math.hypot(u.x - o.x, u.y - o.y);
  const rec = { frames: [], ticks: [], marks: {}, done: false };
  window.__lrlRec = rec;
  const frame = () => {
    const pos = new Float32Array(ids.length * 2);
    ids.forEach((id, i) => { const a = g.getNodeAttributes(id); pos[2 * i] = a.x * scale; pos[2 * i + 1] = a.y * scale; });
    rec.frames.push(pos);
    rec.ticks.push(b.debug().ticks);
    if (!rec.done) requestAnimationFrame(frame);
  };
  frame();
}, ids);
const mark = (page, name) => page.evaluate((name) => { window.__lrlRec.marks[name] = window.__lrlRec.frames.length - 1; }, name);
const readRecorder = (page) => page.evaluate(() => { const r = window.__lrlRec; r.done = true; return { marks: r.marks, ticks: r.ticks, frames: r.frames.map((f) => Array.from(f)) }; });
const tick = async (page) => {
  const until = await page.evaluate(() => window.__graphBench.debug().ticks + 1);
  await Promise.all([sleep(16), page.waitForFunction((until) => { const d = window.__graphBench.debug(); return d.ticks >= until || d.settled; }, until, { polling: 'raf', timeout: 60_000 })]);
};
async function wait(page, n) {
  const t0 = Date.now();
  const until = await page.evaluate((n) => window.__graphBench.debug().ticks + n, n);
  await page.waitForFunction((until) => { const d = window.__graphBench.debug(); return d.ticks >= until || d.settled; }, until, { polling: 'raf', timeout: 240_000 });
  if (await page.evaluate((until) => window.__graphBench.debug().ticks < until, until)) await sleep(Math.max(0, (n / 60) * 1000 - (Date.now() - t0)));
}

async function oneRun(browser, url, axis) {
  const s = await openExplore(browser, url);
  try {
    const info = await layout(s.page);
    assert.equal(info.adj[HUB]?.length, 120, `${HUB} has 120 neighbours`);
    assert.ok(Object.values(info.adj).every((a) => a.length <= 120), `${HUB} is the biggest hub`);
    const ring = info.adj[HUB], others = component(info.adj, HUB).filter((id) => id !== HUB && !ring.includes(id)), ids = [...ring, ...others, HUB];
    const x = s.stage.x + info.screen[HUB].x, y = s.stage.y + info.screen[HUB].y;
    await s.page.evaluate(() => { window.__lrlDown = null; window.__graphBench.sigma.once('downNode', ({ node }) => { window.__lrlDown = node; }); });
    await startRecorder(s.page, ids);
    await s.page.mouse.move(x - 40, y - 25);
    for (let i = 1; i <= 5; i++) { await s.page.mouse.move(x - 40 + (40 * i) / 5, y - 25 + (25 * i) / 5); await sleep(16); }
    await sleep(300);
    await mark(s.page, 'down');
    await s.page.mouse.down();
    const c0 = axis === 'x' ? x : y;
    let at = c0;
    for (const to of [c0 - LEG, c0 + LEG, c0 - LEG]) {
      const steps = Math.max(1, Math.round(Math.abs(to - at) / SPEED_PX)), from = at;
      for (let i = 1; i <= steps; i++) { at = from + ((to - from) * i) / steps; await s.page.mouse.move(axis === 'x' ? at : x, axis === 'x' ? y : at); await tick(s.page); }
    }
    await mark(s.page, 'up');
    await s.page.mouse.up();
    await wait(s.page, AFTER_TICKS);
    await mark(s.page, 'end');
    const rec = await readRecorder(s.page);
    assert.deepEqual(s.foreign, [], 'local requests only');
    const pressed = await s.page.evaluate(() => window.__lrlDown);
    const leaves = ring.map((id, i) => (info.adj[id].length === 1 ? i : -1)).filter((i) => i >= 0);
    return { pressed, at: { x, y }, axis, leaves: leaves.length, ...measure(rec, ring.length, others.length, leaves) };
  } finally { await s.context.close(); }
}

function measure(rec, nRing, nOthers, leaves) {
  const F = rec.frames, M = rec.marks, n = nRing + nOthers, h = n, end = M.end;
  const dist = (k, i) => Math.hypot(F[k][2 * i] - F[k][2 * h], F[k][2 * i + 1] - F[k][2 * h + 1]);
  const ringIdx = [...Array(nRing).keys()], otherIdx = [...Array(nOthers).keys()].map((i) => i + nRing), all = [...ringIdx, ...otherIdx, h];
  const ringReach = Math.max(...ringIdx.map((i) => dist(M.down, i))), groupReach = Math.max(...otherIdx.map((i) => dist(M.down, i)), ringReach);
  const ringOut = ringIdx.filter((i) => dist(end, i) > ringReach * BAR.ringReach), groupOut = otherIdx.filter((i) => dist(end, i) > groupReach * BAR.groupReach);
  // the frames of the last stillTicks engine ticks before the 2 s mark (or all frames after the release if the engine rested sooner)
  let from = end;
  while (from > M.up && rec.ticks[end] - rec.ticks[from - 1] <= BAR.stillTicks) from--;
  let lastStep = 0;
  for (let k = from + 1; k <= end; k++) for (const i of all) {
    const dt = Math.max(1, rec.ticks[k] - rec.ticks[k - 1]);
    lastStep = Math.max(lastStep, Math.hypot(F[k][2 * i] - F[k - 1][2 * i], F[k][2 * i + 1] - F[k - 1][2 * i + 1]) / dt);
  }
  const flips = (i) => {
    let c = 0;
    for (let k = M.up + 2; k <= end; k++) {
      const vx = F[k][2 * i] - F[k - 1][2 * i], vy = F[k][2 * i + 1] - F[k - 1][2 * i + 1], wx = F[k - 1][2 * i] - F[k - 2][2 * i], wy = F[k - 1][2 * i + 1] - F[k - 2][2 * i + 1];
      if (Math.hypot(vx, vy) > NOISE_PX && Math.hypot(wx, wy) > NOISE_PX && vx * wx + vy * wy < 0) c++;
    }
    return c;
  };
  const fl = all.map(flips);
  const spread = (k) => {
    const dx = leaves.map((i) => F[k][2 * i] - F[k][2 * h]), dy = leaves.map((i) => F[k][2 * i + 1] - F[k][2 * h + 1]);
    const sd = (v) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
    return sd(dx) / sd(dy);
  };
  const r0 = spread(M.down);
  const shape = (a, b) => {
    let lo = Infinity, hi = 0, leaf = 0;
    for (let k = a; k <= b; k++) {
      const q = spread(k) / r0; lo = Math.min(lo, q); hi = Math.max(hi, q);
      for (const i of leaves) leaf = Math.max(leaf, Math.abs(dist(k, i) / dist(M.down, i) - 1));
    }
    return [lo, hi, leaf];
  };
  const [shapeLo, shapeHi, leafWorst] = shape(M.down, M.up), [afterLo, afterHi, afterLeaf] = shape(M.up, end);
  const r = {
    ticksAfter: rec.ticks[end] - rec.ticks[M.up], ringReach, groupReach,
    ringWorst: Math.max(...ringIdx.map((i) => dist(end, i) / ringReach)), groupWorst: Math.max(...otherIdx.map((i) => dist(end, i) / groupReach)),
    ringOut: ringOut.length, groupOut: groupOut.length, lastStep, flippers: fl.filter((v) => v > BAR.flips).length, maxFlips: Math.max(...fl),
    hubLeg: Math.hypot(F[M.up][2 * h] - F[M.down][2 * h], F[M.up][2 * h + 1] - F[M.down][2 * h + 1]), shapeLo, shapeHi, leafWorst, afterLo, afterHi, afterLeaf,
  };
  const fails = [];
  if (r.ringOut > 0) fails.push(`${r.ringOut} ring nodes stand over ${BAR.ringReach} x the ring's reach from the hub (worst ${r.ringWorst.toFixed(2)} x)`);
  if (r.groupOut > 0) fails.push(`${r.groupOut} group nodes stand over ${BAR.groupReach} x the group's reach from the hub (worst ${r.groupWorst.toFixed(2)} x)`);
  if (r.lastStep >= BAR.stopPx) fails.push(`still moving at 2 s: a node moved ${r.lastStep.toFixed(2)} px in a tick`);
  if (r.flippers > 0) fails.push(`${r.flippers} nodes turned back over ${BAR.flips} times after the release (up to ${r.maxFlips})`);
  if (shapeLo < BAR.shapeLo || shapeHi > BAR.shapeHi) fails.push(`the ring lost its shape: leaf spread x/y went ${shapeLo.toFixed(2)} to ${shapeHi.toFixed(2)} x its press-time value`);
  if (r.hubLeg < LEG - 10) fails.push(`the hub is ${r.hubLeg.toFixed(1)} px from its press, not under the pointer`);
  return { ...r, fails };
}

test(`lrl-settle: ${HUB} dragged left, right, left (and up, down, up) keeps its ring round, and let go is back in its group and still within 2 s`, { skip: reason || false, timeout: 3_600_000 }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), startServer({ dist: DIST, port: PORT })]);
  const url = `http://127.0.0.1:${PORT}/`, rows = [];
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      for (let k = 0; k < RUNS; k++) for (const axis of ['x', 'y']) {
        const r = await oneRun(browser, url, axis);
        if (r.pressed !== HUB) r.fails.push(`the press landed on ${r.pressed}, not ${HUB}`);
        r.pass = r.fails.length === 0;
        rows.push(r);
        console.log(`lrl-settle run ${k + 1} ${axis}: press ${r.pressed} | drag shape ${r.shapeLo.toFixed(2)}-${r.shapeHi.toFixed(2)} leaf ${(r.leafWorst * 100).toFixed(0)}% (${r.leaves} leaves), after release shape ${r.afterLo.toFixed(2)}-${r.afterHi.toFixed(2)} leaf ${(r.afterLeaf * 100).toFixed(0)}% | ring worst ${r.ringWorst.toFixed(2)} x (${r.ringOut} out) group worst ${r.groupWorst.toFixed(2)} x (${r.groupOut} out) | last step ${r.lastStep.toFixed(2)} px | flips max ${r.maxFlips} (${r.flippers} over) | ${r.ticksAfter} ticks after | ${r.pass ? 'GREEN' : `RED ${r.fails.join('; ')}`}`);
      }
    } finally { await browser.close(); }
  } finally {
    await server.close();
    if (process.env.VEIL_E2E_OUT) writeFileSync(process.env.VEIL_E2E_OUT, JSON.stringify({ bar: BAR, leg: LEG, rows }, null, 2) + '\n');
  }
  const red = rows.filter((r) => !r.pass);
  assert.equal(red.length, 0, `${red.length} of ${rows.length} runs are not back and still:\n${red.map((r) => r.fails.join('; ')).join('\n')}`);
});
