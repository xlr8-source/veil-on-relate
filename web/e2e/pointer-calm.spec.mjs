// The pointer detector (D-80; owner #865, #866): a node under the pointer, hovered, selected or dragged, must not make any other node shake.
// Owner words: hovering a node in a small group makes the group circle; hovering a node of Zorvex (p:W0009, 120 links, in the 446-node group)
// makes its 120 neighbours flicker; dragging ANY node there makes them flicker and boil. This spec runs each trigger on a fresh page in real
// Chromium and measures, per frame, the neighbours' positions, the engine (alpha, tick count, pins, hold flags) and what Sigma draws
// (size, colour, label, hidden of each node), so a shake of positions (engine) is told from a flicker of drawing (render state).
// Needs a bench build (the site build has no position hook):
//   VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench
//   VEIL_CHROMIUM=<chromium> node --test e2e/pointer-calm.spec.mjs
// VEIL_E2E_URL=http://127.0.0.1:<port>/ drives a bench build already served. VEIL_BENCH_DIST (default dist-bench), VEIL_E2E_PORT (default 4988),
// VEIL_PTR_RUNS (default 1), VEIL_PTR_CASES (comma list of case names), VEIL_E2E_OUT=<file> (the table as JSON). Requests stay on the local
// server (or the URL given); the user agent is plain Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', process.env.VEIL_BENCH_DIST || 'dist-bench');
const PORT = Number(process.env.VEIL_E2E_PORT || 4988);
const GIVEN_URL = process.env.VEIL_E2E_URL || '';
const RUNS = Number(process.env.VEIL_PTR_RUNS || 1);
const ONLY = (process.env.VEIL_PTR_CASES || '').split(',').filter(Boolean);
const ZORVEX = 'p:W0009';
const HUB = 'p:W0001';
const DRAG_PX = 144;
/** Hover: the pointer rests this long over the node. Drag: the window after the release, in engine ticks (60 a second). */
const HOVER_MS = 3000;
const AFTER_TICKS = 240;
/** The bars (the brief's). */
const MAX_PX = 1;
const NOISE_PX = 0.05;
const MAX_FLIPS = 2;
const MAX_TURN_DEG = 1;
const MAX_TAIL_PX = 1;
const reason = !GIVEN_URL && !existsSync(join(DIST, 'index.html')) ? `${DIST} is not built; run VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench`
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

const deg = (rad) => (rad * 180) / Math.PI;

const snapshot = (page) => page.evaluate(() => {
  const { sigma } = window.__graphBench;
  const g = sigma.getGraph();
  const nodes = {};
  g.forEachNode((id, a) => { nodes[id] = { x: a.x, y: a.y, screen: sigma.graphToViewport({ x: a.x, y: a.y }) }; });
  const links = [];
  g.forEachEdge((_e, _a, s, t) => links.push([s, t]));
  const o = sigma.graphToViewport({ x: 0, y: 0 }), u = sigma.graphToViewport({ x: 1, y: 0 });
  return { nodes, links, scale: Math.hypot(u.x - o.x, u.y - o.y) };
});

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

function hops(adj, from) {
  const hop = new Map([[from, 0]]);
  for (const q = [from]; q.length;) { const u = q.shift(); for (const v of adj.get(u)) if (!hop.has(v)) { hop.set(v, hop.get(u) + 1); q.push(v); } }
  return hop;
}

/** The cases, picked from the 1k data. A node is a candidate only when no other node's disc lies within 14 screen px of it, so the pointer lands on it. */
function pick(snap) {
  const { adj, groups } = components(snap);
  const biggest = groups[0];
  assert.ok(biggest.includes(ZORVEX) && biggest.includes(HUB), `${ZORVEX} and ${HUB} are in the biggest group`);
  const hz = hops(adj, ZORVEX);
  const ids = Object.keys(snap.nodes);
  const alone = (id, r = 14) => ids.every((o) => o === id || Math.hypot(snap.nodes[o].screen.x - snap.nodes[id].screen.x, snap.nodes[o].screen.y - snap.nodes[id].screen.y) > r);
  const onStage = (id) => { const s = snap.nodes[id].screen; return s.x > 40 && s.x < 1300 && s.y > 40 && s.y < 840; };
  const at = (h) => biggest.filter((id) => hz.get(id) === h && alone(id, 9) && onStage(id)).sort()[0];
  const ring1 = adj.get(ZORVEX).filter((id) => alone(id, 9) && onStage(id)).sort((a, b) => adj.get(a).length - adj.get(b).length || (a < b ? -1 : 1));
  const smalls = groups.filter((g) => g.length >= 3 && g.length <= 8);
  const small = smalls.sort((a, b) => Math.abs(a.length - 6) - Math.abs(b.length - 6) || (a[0] < b[0] ? -1 : 1))[0];
  const mid = groups.filter((g) => g !== biggest)[0];
  const aloneIn = (g) => [...g].filter((id) => alone(id, 8) && onStage(id)).sort((a, b) => adj.get(b).length - adj.get(a).length || (a < b ? -1 : 1))[0];
  const zring = adj.get(ZORVEX);
  const base = [
    { name: 'zv-ring1', node: ring1[0], track: zring, group: biggest },
    { name: 'zv-ring1b', node: ring1[Math.min(5, ring1.length - 1)], track: zring, group: biggest },
    { name: 'zv-self', node: ZORVEX, track: zring, group: biggest },
    { name: 'hop5', node: at(5), track: zring, group: biggest },
    { name: 'small', node: aloneIn(small), track: small, group: small },
    { name: 'mid', node: aloneIn(mid), track: mid, group: mid },
  ];
  const drags = [
    { name: 'drag-hop2', node: at(2) }, { name: 'drag-hop5', node: at(5) }, { name: 'drag-hop10', node: at(10) }, { name: 'drag-hub', node: HUB },
  ].map((c) => ({ ...c, kind: 'drag', track: zring.filter((id) => id !== c.node), group: biggest }));
  const clicks = [
    { name: 'click-hop2', node: at(2) }, { name: 'click-hop3', node: at(3) }, { name: 'click-hop5', node: at(5) }, { name: 'click-hop10', node: at(10) }, { name: 'click-zv', node: ZORVEX },
  ].flatMap((c) => [false, true].map((j) => ({ ...c, name: `${c.name}${j ? '-jitter' : ''}`, jitter: j, kind: 'click', track: zring.filter((id) => id !== c.node), group: biggest })));
  // a press HELD on a node (the owner's "hold my mouse over a node"): 3 s with the hand's tremor (2 px, inside the 6 px click slop), and 3 s with a slow drift of 10 px
  const holds = [{ name: 'hold-ring1', node: ring1[0], track: zring, group: biggest }, { name: 'hold-hop5', node: at(5), track: zring, group: biggest },
    { name: 'hold-small', node: aloneIn(small), track: small, group: small }].map((c) => ({ ...c, kind: 'hold', act: 'tremor' }));
  const walks = [{ name: 'walk-ring1', node: ring1[0], track: zring, group: biggest }, { name: 'walk-hop5', node: at(5), track: zring.filter((id) => id !== at(5)), group: biggest },
    { name: 'walk-small', node: aloneIn(small), track: small, group: small }].map((c) => ({ ...c, kind: 'drag', act: 'walk' }));
  const cases = [...base.map((c) => ({ ...c, kind: 'hover' })), ...holds, ...walks, ...drags, ...clicks];
  for (const c of cases) assert.ok(c.node, `a node for the case ${c.name}`);
  return { adj, hop: hz, cases, sizes: { groups: groups.length, biggest: biggest.length, ring1Leaves: ring1.length, zringSize: zring.length } };
}

/** In the page: every frame from now until `done`: engine state, the tracked nodes' positions, and a signature of what Sigma draws for them. */
const startRecorder = (page, group, track, scale, held) => page.evaluate(({ group, track, scale, held }) => {  // track: the ids whose drawn state is signed; held: the node under the press
  const b = window.__graphBench, g = b.sigma.getGraph();
  const rec = { frames: [], marks: {}, done: false };
  window.__ptrRec = rec;
  const mark = (name) => () => { const d = b.debug(); rec.marks[name] = { index: rec.frames.length, ticks: d.ticks }; };
  document.addEventListener('mousedown', mark('down'), true);
  document.addEventListener('mouseup', mark('up'), true);
  const sig = (ids) => {
    let h = 2166136261 >>> 0;
    for (const id of ids) {
      const d = b.sigma.getNodeDisplayData(id);
      if (!d) continue;
      const s = `${d.size.toFixed(2)}|${d.color}|${d.label ?? ''}|${d.hidden ? 1 : 0}|${d.zIndex ?? 0}|${d.forceLabel ? 1 : 0}`;
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    }
    return h;
  };
  const frame = () => {
    const d = b.debug();
    const pos = new Float32Array(group.length * 2);
    group.forEach((id, i) => { const a = g.getNodeAttributes(id); pos[2 * i] = a.x * scale; pos[2 * i + 1] = a.y * scale; });
    rec.frames.push({ t: performance.now(), ticks: d.ticks, alpha: d.alpha, settled: d.settled, engine: d.engine, draw: sig(track), drawN: sig(track.filter((id) => id !== held)), pos: Array.from(pos, (v) => Math.round(v * 1000) / 1000) });
    if (!rec.done) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}, { group, track, scale, held });

const step = (page, ms) => page.waitForTimeout(ms);

/** The pointer arrives over (x, y) in 5 steps 16 ms apart, from 40 px left and 25 px above. */
async function arrive(page, x, y) {
  await page.mouse.move(x - 40, y - 25);
  for (let i = 1; i <= 5; i++) { await page.mouse.move(x - 40 + (40 * i) / 5, y - 25 + (25 * i) / 5); await step(page, 16); }
}

async function act(page, c, x, y) {
  await arrive(page, x, y);
  if (c.kind === 'hover') {
    await page.evaluate(() => { window.__ptrRec.marks.arrived = { index: window.__ptrRec.frames.length }; });
    await step(page, HOVER_MS);
    return;
  }
  await step(page, 250);
  await page.mouse.down();
  if (c.act === 'tremor' || c.act === 'walk') {
    // a hand holding the button: a pointer event every 16 ms, tremor of 2 px (tremor) or a drift of 10 px right over 3 s (walk, past the click slop)
    for (let i = 1; i <= 190; i++) {
      const drift = c.act === 'walk' ? (10 * i) / 190 : 0;
      await page.mouse.move(x + drift + 2 * Math.sin(i * 0.9), y + 2 * Math.cos(i * 1.3));
      await step(page, 16);
    }
    await page.mouse.up();
    return;
  }
  if (c.kind === 'click') {
    await step(page, 40);
    if (c.jitter) for (const [dx, dy] of [[1, 0], [2, 1], [3, 1], [2, 0], [1, 1]]) { await page.mouse.move(x + dx, y + dy); await step(page, 16); }
    else await step(page, 80);
    await page.mouse.up();
    return;
  }
  // the old graph's drag (drag-follow.spec.mjs): 144 px right in 20 steps over about 600 ms, held 1 s, released
  await step(page, 100);
  for (let i = 1; i <= 20; i++) { await page.mouse.move(x + (DRAG_PX * i) / 20, y); await step(page, 30); }
  await step(page, 1000);
  await page.mouse.up();
}

async function runCase(browser, picked, c, url) {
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
    const snap = await snapshot(page);
    const stage = await page.locator('[data-testid="graph-stage"]').boundingBox();
    const x = stage.x + snap.nodes[c.node].screen.x, y = stage.y + snap.nodes[c.node].screen.y;
    await page.evaluate(() => { window.__ptrDown = null; window.__graphBench.sigma.once('downNode', ({ node }) => { window.__ptrDown = node; }); });
    await startRecorder(page, c.group, [...new Set([...c.track, c.node, ...picked.adj.get(c.node)])], snap.scale, c.node);
    await step(page, 100);
    await act(page, c, x, y);
    if (c.kind !== 'hover') {
      assert.equal(await page.evaluate(() => window.__ptrDown), c.node, `the press is on ${c.node}`);
      // wait for AFTER_TICKS ticks after the release, or rest
      await page.waitForFunction((n) => {
        const r = window.__ptrRec, up = r.marks.up, d = window.__graphBench.debug(), f = r.frames;
        if (!up) return false;
        const last = f[f.length - 1], prev = f[f.length - 16];
        return d.ticks >= up.ticks + n || (d.settled && prev && prev.ticks === last.ticks && f.length > up.index + 20);
      }, AFTER_TICKS, { timeout: 150_000, polling: 100 });
    }
    await page.evaluate(() => { window.__ptrRec.done = true; });
    await step(page, 50);
    const rec = await page.evaluate(() => window.__ptrRec);
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
    return measure(c, picked, rec);
  } finally { await context.close(); }
}

/** The numbers of one case. */
function measure(c, picked, rec) {
  const ids = c.group, idx = new Map(ids.map((id, i) => [id, i]));
  const P = (f, i) => [f.pos[2 * i], f.pos[2 * i + 1]];
  const from = c.kind === 'hover' ? rec.marks.arrived.index : (rec.marks.down?.index ?? 0);
  const frames = rec.frames.slice(from);
  const track = c.track.filter((id) => idx.has(id));
  const per = new Map(track.map((id) => [id, { path: 0, flips: 0 }]));
  for (let k = 2; k < frames.length; k++) {
    for (const id of track) {
      const i = idx.get(id), a = P(frames[k - 1], i), b = P(frames[k], i), p = P(frames[k - 2], i), s = per.get(id);
      const vx = b[0] - a[0], vy = b[1] - a[1], m = Math.hypot(vx, vy);
      s.path += m;
      const wx = a[0] - p[0], wy = a[1] - p[1];
      if (m > NOISE_PX && Math.hypot(wx, wy) > NOISE_PX && vx * wx + vy * wy < 0) s.flips++;
    }
  }
  const first = frames[0], last = frames[frames.length - 1];
  const net = (id) => { const i = idx.get(id); const a = P(first, i), b = P(last, i); return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  const maxNet = Math.max(0, ...track.map(net));
  const maxPath = Math.max(0, ...track.map((id) => per.get(id).path));
  const maxFlips = Math.max(0, ...track.map((id) => per.get(id).flips));
  const flippers = track.filter((id) => per.get(id).flips > MAX_FLIPS).length;
  // the group's turn about its centroid (from 1 s on)
  const n = ids.length;
  const centroid = (f) => { let x = 0, y = 0; for (let i = 0; i < n; i++) { x += f.pos[2 * i]; y += f.pos[2 * i + 1]; } return [x / n, y / n]; };
  const t1 = frames.findIndex((f) => f.t >= frames[0].t + 1000);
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
  const late = t1 < 0 ? [] : turns.slice(t1 + 1);
  const turnNet = Math.abs(late.reduce((s, v) => s + v, 0)), turnSum = late.reduce((s, v) => s + Math.abs(v), 0);
  // the engine: ticks run and the state at the end
  const ticksRun = last.ticks - first.ticks;
  const awake = frames.filter((f) => f.engine && f.engine.alphaTarget > 0).length;
  const maxAlpha = Math.max(0, ...frames.map((f) => f.alpha ?? 0));
  const vdMin = Math.min(...frames.map((f) => f.engine?.velocityDecay ?? 1));
  // what is drawn: frames in which the signature of the tracked nodes' size, colour, label differs from the frame before, from 0.5 s on
  const seen = new Set(rec.frames.map((f) => f.draw)).size > 1;
  const t05 = frames.findIndex((f) => f.t >= frames[0].t + 500);
  // A press held inside the click slop ends as a click, and a click on a node of Trace's report picks it and lights it (OWNER-963: the question form, where a click only filled a
  // field and drew nothing, is gone). So from the release on the held node's own drawing is the answer to the click and is left out (`drawN`); its neighbours stay held calm.
  const upK = c.kind === 'hold' && rec.marks.up ? rec.marks.up.index - from : Infinity;
  let drawChanges = 0;
  for (let k = Math.max(1, t05); k < frames.length; k++) { const key = k >= upK ? 'drawN' : 'draw'; if (frames[k][key] !== frames[k - 1][key]) drawChanges++; }
  // after the release: the most any tracked node walks back and forth (its path minus its net move from the release to the end of the window), px
  let tail = 0;
  if ((c.kind === 'drag' || c.kind === 'click') && rec.marks.up) {
    const af = rec.frames.slice(rec.marks.up.index);
    for (const id of track) {
      const i = idx.get(id);
      let path = 0;
      for (let k = 1; k < af.length; k++) { const a = P(af[k - 1], i), b = P(af[k], i); path += Math.hypot(b[0] - a[0], b[1] - a[1]); }
      const a = P(af[0], i), b = P(af[af.length - 1], i);
      tail = Math.max(tail, path - Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
  }
  const dragFollow = (() => { const a = track.map(net).sort((p, q) => p - q); return a[Math.floor(a.length / 2)] ?? 0; })();
  const fails = [];
  if (c.kind === 'hover' || c.kind === 'hold') {
    if (!seen && c.kind === 'hover') fails.push('the hover never changed what is drawn: the pointer did not reach the node');
    if (ticksRun > 0 || awake > 0) fails.push(`the engine woke on a bare hover: ${ticksRun} ticks, alpha up to ${maxAlpha.toFixed(3)}, ${awake} frames with an alpha target`);
    if (maxNet >= MAX_PX) fails.push(`a neighbour moved ${maxNet.toFixed(2)} px net`);
    if (maxFlips > MAX_FLIPS) fails.push(`${flippers} neighbours flipped direction over ${MAX_FLIPS} times (up to ${maxFlips})`);
    if (turnNet > MAX_TURN_DEG) fails.push(`the group turned ${turnNet.toFixed(2)} deg net (${turnSum.toFixed(2)} summed) from 1 s on`);
    if (drawChanges > 0) fails.push(`what is drawn for the tracked nodes changed in ${drawChanges} frames after the first 0.5 s`);
  } else if (c.kind === 'drag') {
    if (flippers > 0) fails.push(`${flippers} of ${track.length} neighbours flipped direction over ${MAX_FLIPS} times (up to ${maxFlips})`);
    if (tail >= MAX_TAIL_PX) fails.push(`a neighbour walks ${tail.toFixed(2)} px back and forth after the release`);
  } else {
    if (maxNet >= MAX_PX) fails.push(`a neighbour moved ${maxNet.toFixed(2)} px net`);
    if (flippers > 0) fails.push(`${flippers} neighbours flipped direction over ${MAX_FLIPS} times (up to ${maxFlips})`);
    if (tail >= MAX_TAIL_PX) fails.push(`a neighbour walks ${tail.toFixed(2)} px back and forth after the release`);
  }
  return {
    name: c.name, kind: c.kind, node: c.node, group: n, tracked: track.length, frames: frames.length,
    maxNetPx: maxNet, maxPathPx: maxPath, maxFlips, flippers, turnNetDeg: turnNet, turnSumDeg: turnSum, ticksRun, awakeFrames: awake,
    maxAlpha, minVelocityDecay: vdMin, drawChanges, hoverDrawn: seen, tailPx: tail, followMedianPx: dragFollow, pass: fails.length === 0, fails,
  };
}

function print(run, t) {
  const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  console.log(`pointer-calm run ${run} ${t.name.padEnd(18)} ${String(t.node).padEnd(9)} track ${t.tracked}: net ${f(t.maxNetPx)} path ${f(t.maxPathPx)} flips ${t.maxFlips} (${t.flippers} over) turn ${f(t.turnNetDeg)}/${f(t.turnSumDeg)} `
    + `ticks ${t.ticksRun} awake ${t.awakeFrames} alpha ${f(t.maxAlpha, 3)} vd ${f(t.minVelocityDecay)} draw ${t.drawChanges} tail ${f(t.tailPx)} follow ${f(t.followMedianPx)} | ${t.pass ? 'GREEN' : `RED ${t.fails.join('; ')}`}`);
}

test(`a pointer on a node of Explore's 1k view leaves the other nodes calm (${RUNS} run${RUNS === 1 ? '' : 's'}: hover, click, drag)`, { skip: reason || false }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), GIVEN_URL ? null : startServer({ dist: DIST, port: PORT })]);
  const url = GIVEN_URL || `http://127.0.0.1:${PORT}/`;
  const results = [];
  let sizes = null;
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
      const page = await ctx.newPage();
      await page.goto(`${url}#/explore?mode=relate`, { waitUntil: 'load' });
      await page.waitForFunction(() => { const d = window.__graphBench?.debug(); return d && d.nodes === 800 && d.settled && d.queue === 0 && !d.staging && !d.raf; }, null, { timeout: 120_000, polling: 100 })
        .catch(() => { throw new Error('window.__graphBench is missing or the 1k view never settled: the URL must serve a bench build (VITE_GRAPH_BENCH=1)'); });
      const picked = pick(await snapshot(page));
      await ctx.close();
      sizes = picked.sizes;
      console.log(`pointer-calm 1k view: ${JSON.stringify(picked.sizes)}; cases: ${picked.cases.map((c) => `${c.name}=${c.node}`).join(' ')}`);
      for (let run = 1; run <= RUNS; run++) {
        for (const c of picked.cases) {
          if (ONLY.length && !ONLY.some((o) => c.name === o || c.kind === o)) continue;
          const t = await runCase(browser, picked, c, url);
          results.push({ run, ...t });
          print(run, t);
        }
      }
    } finally { await browser.close(); }
  } finally {
    if (server) await server.close();
    if (process.env.VEIL_E2E_OUT) writeFileSync(process.env.VEIL_E2E_OUT, JSON.stringify({ url: GIVEN_URL || `local dist ${DIST}`, sizes, bars: { MAX_PX, MAX_FLIPS, MAX_TURN_DEG, MAX_TAIL_PX }, results }, null, 2) + '\n');
  }
  const red = results.filter((r) => !r.pass);
  assert.equal(red.length, 0, `${red.length} of ${results.length} pointer cases are not calm:\n${red.map((r) => `run ${r.run} ${r.name}: ${r.fails.join('; ')}`).join('\n')}`);
});
