// The click detector (D-80; owner #862, #863): a plain click on a node of Explore's 1k view, and a click with 1 to 3 px of pointer jitter
// between press and release, must leave the graph calm: the selection card, then no motion of the neighbours, no spin of the group, and
// the engine back at its rest values. Cases: the biggest hub (p:W0001), an ordinary node of its group, a node of a small group (3 to 8
// nodes) and of a mid group (20 or more nodes). For 4 s of engine time after the release (60 ticks a second, 240 ticks) every frame is
// sampled: each neighbour's path and net move, its direction flips, the group's turn about its centroid, and the engine's own state.
// Run after a bench build (the site build strips the position hook, graphBuild.test.ts):
//   VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench
//   VEIL_CHROMIUM=<chromium> node --test e2e/click-calm.spec.mjs
// VEIL_E2E_URL=http://127.0.0.1:<port>/ skips the server and drives a build already served (it must be a bench build: the hook is how the
// spec reads positions and the engine). VEIL_BENCH_DIST (default dist-bench), VEIL_E2E_PORT (default 4989), VEIL_CLICK_RUNS (default 1:
// every run must pass), VEIL_CLICK_CASES (comma list of case names), VEIL_E2E_OUT=<file> (the tables as JSON). All requests stay on the
// local server (or the one URL given); the user agent is plain Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', process.env.VEIL_BENCH_DIST || 'dist-bench');
const PORT = Number(process.env.VEIL_E2E_PORT || 4989);
const GIVEN_URL = process.env.VEIL_E2E_URL || '';
const RUNS = Number(process.env.VEIL_CLICK_RUNS || 1);
const ONLY = (process.env.VEIL_CLICK_CASES || '').split(',').filter(Boolean);
const ROOT = 'p:W0001';
/** 4 s of engine time after the release. */
const WINDOW_TICKS = 240;
/** The bars. A neighbour (ring 1 and 2 of the clicked node) moves under 1 px in total, path and net; a frame move under NOISE px is not a move. */
const MAX_PX = 1;
const NOISE_PX = 0.05;
const MAX_FLIPS = 2;
/** The group's turn about its centroid, from 1 s after the release to the end of the window: net and summed, degrees. */
const MAX_TURN_DEG = 1;
/** Rest values of the engine (physics.ts LIBRARY velocity decay 0.4, alpha target 0, nobody pinned, no hold). */
const REST = { velocityDecay: 0.4, alphaTarget: 0, pinned: 0 };
const reason = !GIVEN_URL && !existsSync(join(DIST, 'index.html')) ? `${DIST} is not built; run VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench`
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const deg = (rad) => (rad * 180) / Math.PI;

/** Every node of the view with its graph position, the view's links, the camera, and the px one graph unit draws as. */
const snapshot = (page) => page.evaluate(() => {
  const { sigma } = window.__graphBench;
  const g = sigma.getGraph();
  const nodes = {};
  g.forEachNode((id, a) => { nodes[id] = { x: a.x, y: a.y, screen: sigma.graphToViewport({ x: a.x, y: a.y }) }; });
  const links = [];
  g.forEachEdge((_e, _a, s, t) => links.push([s, t]));
  const o = sigma.graphToViewport({ x: 0, y: 0 }), u = sigma.graphToViewport({ x: 1, y: 0 });
  return { nodes, links, camera: JSON.stringify(sigma.getCamera().getState()), scale: Math.hypot(u.x - o.x, u.y - o.y) };
});

/** Groups (connected components) of the view, biggest first, each with its adjacency. */
function components(snap) {
  const adj = new Map();
  for (const id of Object.keys(snap.nodes)) adj.set(id, []);
  for (const [s, t] of snap.links) { adj.get(s)?.push(t); adj.get(t)?.push(s); }
  const seen = new Set(), out = [];
  for (const id of Object.keys(snap.nodes).sort()) {
    if (seen.has(id)) continue;
    const ids = [id]; seen.add(id);
    for (let i = 0; i < ids.length; i++) for (const v of adj.get(ids[i])) if (!seen.has(v)) { seen.add(v); ids.push(v); }
    out.push(ids);
  }
  return { adj, groups: out.sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1)) };
}

/** The cases, picked by size from the 1k data: the hub, an ordinary node (3 or 4 links) of its group, a group of 3 to 8 nodes, the biggest other group (the 20+ group is the hub's). */
function pick(snap) {
  const { adj, groups } = components(snap);
  const degree = (id) => adj.get(id).length;
  const top = (ids) => [...ids].sort((a, b) => degree(b) - degree(a) || (a < b ? -1 : 1))[0];
  const biggest = groups[0];
  assert.ok(biggest.includes(ROOT), `${ROOT} is in the biggest group`);
  const ordinary = [...biggest].sort().find((id) => degree(id) >= 3 && degree(id) <= 4);
  const smalls = groups.filter((g) => g.length >= 3 && g.length <= 8);
  const small = smalls.sort((a, b) => Math.abs(a.length - 6) - Math.abs(b.length - 6) || (a[0] < b[0] ? -1 : 1))[0];
  // the 1k view has one group of 20 or more (the hub's, 446): the 20+ case is its hub and its ordinary node; `mid` is the biggest of the rest
  const mid = groups.filter((g) => g !== biggest)[0];
  const sizes = groups.map((g) => g.length);
  assert.ok(ordinary && small && mid, `the 1k view has an ordinary node, a group of 3 to 8 and a second group (group sizes ${sizes.slice(0, 40)})`);
  const bySize = (lo, hi) => sizes.filter((n) => n >= lo && n <= hi).length;
  return {
    adj,
    sizes: { groups: groups.length, biggest: biggest.length, small3to8: bySize(3, 8), over20: sizes.filter((n) => n >= 20).length },
    cases: [
      { name: 'hub', node: ROOT, group: biggest },
      { name: 'node', node: ordinary, group: biggest },
      { name: 'small', node: top(small), group: small },
      { name: 'mid', node: top(mid), group: mid },
    ].flatMap((c) => [{ ...c, name: `${c.name}-plain`, jitter: false }, { ...c, name: `${c.name}-jitter`, jitter: true }, { ...c, name: `${c.name}-wobble`, jitter: 'wobble' }]),
  };
}

/** Hops from `from` inside the group (ring 1 and 2 are the neighbours). */
function hops(adj, from) {
  const hop = new Map([[from, 0]]);
  for (const q = [from]; q.length;) { const u = q.shift(); for (const v of adj.get(u)) if (!hop.has(v)) { hop.set(v, hop.get(u) + 1); q.push(v); } }
  return hop;
}

/** In the page: record every frame from now on until WINDOW_TICKS of engine time after the mouse-up, or until the engine has rested. */
const startRecorder = (page, ids, scale) => page.evaluate(({ ids, scale, window_ticks }) => {
  const b = window.__graphBench, g = b.sigma.getGraph();
  const rec = { frames: [], upIndex: null, upTicks: null, done: false, rested: 0 };
  window.__clickRec = rec;
  document.addEventListener('mouseup', () => { const d = b.debug(); rec.upIndex = rec.frames.length; rec.upTicks = d.ticks; }, true);
  const t0 = performance.now();
  const frame = () => {
    const d = b.debug();
    const pos = new Float32Array(ids.length * 2);
    ids.forEach((id, i) => { const a = g.getNodeAttributes(id); pos[2 * i] = a.x * scale; pos[2 * i + 1] = a.y * scale; });
    rec.frames.push({ ticks: d.ticks, alpha: d.alpha, settled: d.settled, engine: d.engine, pos: Array.from(pos, (v) => Math.round(v * 1000) / 1000) });
    if (rec.upIndex !== null) {
      const last = rec.frames[rec.frames.length - 2];
      rec.rested = d.settled && last && last.ticks === d.ticks ? rec.rested + 1 : 0;
      if (d.ticks >= rec.upTicks + window_ticks || rec.rested >= 15 || performance.now() - t0 > 120_000) { rec.done = true; return; }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}, { ids, scale, window_ticks: WINDOW_TICKS });

/** One press and release on `node`. Hover first (the pointer comes in over a few steps), then a press of about 100 ms, jittering 1 to 3 px if asked. */
async function clickOn(page, x, y, jitter) {
  await page.mouse.move(x - 40, y - 25);
  for (let i = 1; i <= 5; i++) { await page.mouse.move(x - 40 + (40 * i) / 5, y - 25 + (25 * i) / 5); await page.waitForTimeout(16); }
  await page.waitForTimeout(250); // sigma resolves the hover on the next frames
  await page.mouse.down();
  await page.waitForTimeout(40);
  if (jitter === 'wobble') {
    // a slow click of a hand at rest: 300 ms, a pointer event every 8 ms drifting within 3 px of the press (a fixed sequence, so every build sees the same)
    for (let i = 1; i <= 37; i++) { await page.mouse.move(x + Math.round(2 * Math.sin(i * 1.7)), y + Math.round(2 * Math.cos(i * 2.3))); await page.waitForTimeout(8); }
  } else if (jitter) for (const [dx, dy] of [[1, 0], [2, 1], [3, 1], [2, 0], [1, 1]]) { await page.mouse.move(x + dx, y + dy); await page.waitForTimeout(16); }
  else await page.waitForTimeout(80);
  await page.mouse.up();
}

async function runCase(browser, snapPick, c, url) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
  await context.addInitScript(() => { if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { value: true }); });
  const foreign = [];
  const origin = new URL(url).origin;
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === origin || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    foreign.push(u.href);
    return route.abort();
  });
  try {
    const page = await context.newPage();
    await page.goto(`${url}#/explore?mode=relate`, { waitUntil: 'load' });
    await page.waitForFunction(() => {
      const b = window.__graphBench, d = b?.debug();
      return d && d.nodes === 800 && d.settled && d.queue === 0 && !d.staging && !d.raf && !b.sigma.getCamera().isAnimating();
    }, null, { timeout: 120_000, polling: 100 });
    const before = await snapshot(page);
    const hop = hops(snapPick.adj, c.node);
    const ids = c.group;
    const stage = await page.locator('[data-testid="graph-stage"]').boundingBox();
    const x = stage.x + before.nodes[c.node].screen.x, y = stage.y + before.nodes[c.node].screen.y;
    await page.evaluate(() => { window.__clickDown = null; window.__graphBench.sigma.once('downNode', ({ node }) => { window.__clickDown = node; }); });
    await startRecorder(page, ids, before.scale);
    await clickOn(page, x, y, c.jitter);
    assert.equal(await page.evaluate(() => window.__clickDown), c.node, `the press is on ${c.node}`);
    await page.waitForFunction(() => window.__clickRec.done, null, { timeout: 150_000, polling: 100 });
    const rec = await page.evaluate(() => window.__clickRec);
    // the selection: the pinned card is up and names a node
    const card = await page.evaluate(() => {
      const el = document.querySelector('.node-card-pinned');
      return el ? { text: (el.querySelector('.node-card-title')?.textContent ?? '').trim(), visible: getComputedStyle(el).visibility !== 'hidden' } : null;
    });
    // at rest: wait for the engine to come to rest (alpha under its minimum), then read what it holds
    let rest = null, neverSettled = false;
    try {
      await page.waitForFunction(() => window.__graphBench.debug().settled, null, { timeout: 90_000, polling: 250 });
    } catch { neverSettled = true; }
    rest = await page.evaluate(() => { const d = window.__graphBench.debug(); return { settled: d.settled, alpha: d.alpha, ...d.engine }; });
    const after = await snapshot(page);
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
    return measure(c, ids, hop, before, after, rec, card, rest, neverSettled);
  } finally { await context.close(); }
}

/** The numbers of one case. Frames are the recorder's, after the release; positions are graph units times the starting px scale. */
function measure(c, ids, hop, before, after, rec, card, rest, neverSettled) {
  const n = ids.length, idx = new Map(ids.map((id, i) => [id, i]));
  const frames = rec.frames.slice(rec.upIndex ?? 0);
  const P = (f, i) => [f.pos[2 * i], f.pos[2 * i + 1]];
  const pre = rec.frames[Math.max(0, (rec.upIndex ?? 1) - 1)];
  const first = rec.frames[0]; // recorded just before the press: the picture as it was
  const neigh = ids.filter((id) => id !== c.node && (hop.get(id) ?? 99) <= 2);
  const per = new Map(neigh.map((id) => [id, { path: 0, flips: 0 }]));
  for (let k = 1; k < frames.length; k++) {
    for (const id of neigh) {
      const i = idx.get(id), a = P(frames[k - 1], i), b = P(frames[k], i), s = per.get(id);
      const vx = b[0] - a[0], vy = b[1] - a[1], m = Math.hypot(vx, vy);
      s.path += m;
      if (k >= 2 && m > NOISE_PX) {
        const p = P(frames[k - 2], i), wx = a[0] - p[0], wy = a[1] - p[1];
        if (Math.hypot(wx, wy) > NOISE_PX && vx * wx + vy * wy < 0) s.flips++;
      }
    }
  }
  const lastF = rec.frames[rec.frames.length - 1];
  const net = (id) => { const i = idx.get(id), a = P(first, i), b = P(lastF, i); return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  const maxNet = Math.max(0, ...neigh.map(net));
  const maxPath = Math.max(0, ...neigh.map((id) => per.get(id).path));
  const maxFlips = Math.max(0, ...neigh.map((id) => per.get(id).flips));
  const clickedNet = net(c.node);
  // the group's turn about its centroid per frame: sum of cross(r, move) over sum of r squared
  const centroid = (f) => { let x = 0, y = 0; for (let i = 0; i < n; i++) { x += f.pos[2 * i]; y += f.pos[2 * i + 1]; } return [x / n, y / n]; };
  const turns = [0];
  for (let k = 1; k < frames.length; k++) {
    const ca = centroid(frames[k - 1]), cb = centroid(frames[k]);
    let cross = 0, r2 = 0;
    for (let i = 0; i < n; i++) {
      const rx = frames[k - 1].pos[2 * i] - ca[0], ry = frames[k - 1].pos[2 * i + 1] - ca[1];
      const dx = frames[k].pos[2 * i] - cb[0] - rx, dy = frames[k].pos[2 * i + 1] - cb[1] - ry;
      cross += rx * dy - ry * dx; r2 += rx * rx + ry * ry;
    }
    turns.push(r2 > 0 ? deg(cross / r2) : 0);
  }
  const t1 = frames.findIndex((f) => f.ticks >= (rec.upTicks ?? 0) + 60);
  const late = t1 < 0 ? [] : turns.slice(t1 + 1);
  const lateNet = Math.abs(late.reduce((s, v) => s + v, 0));
  const lateSum = late.reduce((s, v) => s + Math.abs(v), 0);
  const allNet = Math.abs(turns.reduce((s, v) => s + v, 0));
  // the clicked node's first ring: the angle of each ring-1 node about it, 1 s after the release against the end of the window
  const ring1 = ids.filter((id) => hop.get(id) === 1);
  const angleChange = frames.length && t1 >= 0 ? median(ring1.map((id) => {
    const i = idx.get(id), o = idx.get(c.node), at = (f) => Math.atan2(P(f, i)[1] - P(f, o)[1], P(f, i)[0] - P(f, o)[0]);
    let d = at(frames[frames.length - 1]) - at(frames[t1]);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.abs(deg(d));
  })) : 0;
  const engineAt = frames[Math.min(frames.length - 1, Math.max(0, t1))]?.engine ?? null;
  const flagsOn = Object.entries(rest.flags ?? {}).filter(([, v]) => (typeof v === 'number' && v > 0) || (typeof v === 'string'));
  const restOk = !neverSettled && rest.alphaTarget === REST.alphaTarget && Math.abs(rest.velocityDecay - REST.velocityDecay) < 1e-9 && rest.pinned === REST.pinned && flagsOn.length === 0;
  const ticksRun = lastF.ticks - (rec.upTicks ?? lastF.ticks);
  const fails = [];
  if (!card?.visible || !card.text) fails.push('no selected card (selection highlight)');
  if (maxNet >= MAX_PX) fails.push(`a neighbour moved ${maxNet.toFixed(2)} px net`);
  if (maxPath >= MAX_PX) fails.push(`a neighbour's path is ${maxPath.toFixed(2)} px`);
  if (maxFlips > MAX_FLIPS) fails.push(`a neighbour flipped direction ${maxFlips} times`);
  if (lateNet > MAX_TURN_DEG || lateSum > 2 * MAX_TURN_DEG) fails.push(`the group turned ${lateNet.toFixed(2)} deg net, ${lateSum.toFixed(2)} deg summed after 1 s`);
  if (angleChange > 2 * MAX_TURN_DEG) fails.push(`the first ring turned ${angleChange.toFixed(2)} deg about the clicked node after 1 s`);
  if (!restOk) fails.push(`the engine is not at rest values: ${neverSettled ? 'never settled; ' : ''}${JSON.stringify({ alpha: rest.alpha, alphaTarget: rest.alphaTarget, velocityDecay: rest.velocityDecay, pinned: rest.pinned, flags: Object.fromEntries(flagsOn) })}`);
  return {
    name: c.name, node: c.node, group: n, neighbours: neigh.length, ring1: ring1.length, ticks: ticksRun, frames: frames.length,
    maxNetPx: maxNet, maxPathPx: maxPath, maxFlips, clickedNetPx: clickedNet,
    turnNetDeg: lateNet, turnSumDeg: lateSum, turnAllDeg: allNet, ring1AngleDeg: angleChange,
    engineAt1s: engineAt, rest: { ...rest, neverSettled }, card, cameraKept: before.camera === after.camera,
    pass: fails.length === 0, fails,
  };
}

function print(run, t) {
  const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  const e = (x) => (x ? `a=${f(x.alpha, 3)} t=${x.alphaTarget} vd=${x.velocityDecay} pin=${x.pinned}` : '-');
  console.log(`click-calm run ${run} ${t.name.padEnd(13)} ${t.node} group ${t.group} (${t.neighbours} neighbours): net ${f(t.maxNetPx)} px, path ${f(t.maxPathPx)} px, flips ${t.maxFlips}, `
    + `turn ${f(t.turnNetDeg)}/${f(t.turnSumDeg)} deg, ring1 ${f(t.ring1AngleDeg)} deg, ${t.ticks} ticks | at 1 s ${e(t.engineAt1s)} | rest ${e(t.rest)} flags ${JSON.stringify(t.rest.flags)} | ${t.pass ? 'GREEN' : `RED ${t.fails.join('; ')}`}`);
}

test(`a click on a node in Explore's 1k view leaves the graph calm (${RUNS} run${RUNS === 1 ? '' : 's'}, plain and with 1 to 3 px of jitter)`, { skip: reason || false }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), GIVEN_URL ? null : startServer({ dist: DIST, port: PORT })]);
  const url = GIVEN_URL || `http://127.0.0.1:${PORT}/`;
  const results = [];
  let sizes = null;
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      // the picking page: the 1k data as the engine has it at rest
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
      const page = await ctx.newPage();
      await page.goto(`${url}#/explore?mode=relate`, { waitUntil: 'load' });
      await page.waitForFunction(() => { const d = window.__graphBench?.debug(); return d && d.nodes === 800 && d.settled && d.queue === 0 && !d.staging && !d.raf; }, null, { timeout: 120_000, polling: 100 })
        .catch(() => { throw new Error('window.__graphBench is missing or the 1k view never settled: the URL must serve a bench build (VITE_GRAPH_BENCH=1)'); });
      const picked = pick(await snapshot(page));
      await ctx.close();
      sizes = picked.sizes;
      console.log(`click-calm groups of the 1k view: ${JSON.stringify(picked.sizes)}; cases: ${picked.cases.map((c) => `${c.name}=${c.node}(${c.group.length})`).join(' ')}`);
      for (let run = 1; run <= RUNS; run++) {
        for (const c of picked.cases) {
          if (ONLY.length && !ONLY.includes(c.name)) continue;
          const t = await runCase(browser, picked, c, url);
          results.push({ run, ...t });
          print(run, t);
        }
      }
    } finally { await browser.close(); }
  } finally {
    if (server) await server.close();
    if (process.env.VEIL_E2E_OUT) writeFileSync(process.env.VEIL_E2E_OUT, JSON.stringify({ url: GIVEN_URL || `local dist ${DIST}`, sizes, bars: { MAX_PX, MAX_FLIPS, MAX_TURN_DEG, WINDOW_TICKS, REST }, results }, null, 2) + '\n');
  }
  const red = results.filter((r) => !r.pass);
  assert.equal(red.length, 0, `${red.length} of ${results.length} click cases are not calm:\n${red.map((r) => `run ${r.run} ${r.name}: ${r.fails.join('; ')}`).join('\n')}`);
});
