// The Insights drag detector (D-80, D-83; owner #869): in the company box of the Insights page (web/src/pages/insights/CompanyGraph.tsx, the
// small graph of the company the queue has selected, which shares createSigmaRenderer with Explore), dragging one node moves that node only:
// every OTHER node moves under 0.5 px and the camera (x, y, ratio) stays where it was, during the drag and for 4 s after the release. Every
// frame is sampled in the page from the press to the end of that window.
// The page is opened as the owner opens it: #/insights at 1440 x 900, Relate live in the tab, the first company of the queue selected; the box is
// scrolled into view, the pointer arrives over 5 steps, presses the node, moves 144 px in 20 steps (about 30 ms apart), holds 1 s, releases.
// The demo data has no company graph of 20 or more nodes (the biggest company neighbourhood in relate-demo.rl is 8 nodes, the biggest in the
// queue 6), so the cases are the first company's two node kinds and a second company of the queue.
// Run after a bench build (the site build strips the position hook, graphBuild.test.ts):
//   VITE_GRAPH_BENCH=1 npx vite build --mode site --outDir dist-bench
//   VEIL_CHROMIUM=<chromium> node --test e2e/insights-drag.spec.mjs
// VEIL_E2E_URL=http://127.0.0.1:<port>/ drives a bench build already served instead. VEIL_BENCH_DIST (default dist-bench), VEIL_E2E_PORT
// (default 4986), VEIL_INSIGHTS_RUNS (default 3: every run must pass), VEIL_E2E_OUT=<file> (the table as JSON), VEIL_STRIP_DIR=<dir>
// (one extra drag of the first case, the box shot 8 times over 3 s from the press). All requests stay on the local server; the user agent is
// plain Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', process.env.VEIL_BENCH_DIST || 'dist-bench');
const PORT = Number(process.env.VEIL_E2E_PORT || 4986);
const GIVEN_URL = process.env.VEIL_E2E_URL || '';
const RUNS = Number(process.env.VEIL_INSIGHTS_RUNS || 3);
const STRIP = process.env.VEIL_STRIP_DIR || '';
const DRAG_PX = 144;
const AFTER_MS = 4000;
/** The bars (D-83): every other node under 0.5 screen px from where it was, the camera's shift under 0.5 px and its ratio unchanged. */
const MAX_OTHER_PX = 0.5;
const MAX_CAMERA_PX = 0.5;
const MAX_RATIO_CHANGE = 1e-6;
/** The second company: of the queue's companies with the biggest neighbourhood (6 nodes, as the first). */
const SECOND = 'c:ZZ031216';
const CASES = [
  { name: 'first-hub', company: null, pick: 'hub' },
  { name: 'first-leaf', company: null, pick: 'leaf' },
  { name: 'second-hub', company: SECOND, pick: 'hub' },
];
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

async function openInsights(browser, company) {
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
  if (company) {
    await page.locator(`[data-row="${company}"] button.ins-co`).click();
    await page.waitForFunction((id) => document.querySelector(`[data-row="${id}"]`)?.getAttribute('aria-selected') === 'true', company);
    await sleep(300);
    await atRest(page);
  }
  const selected = await page.locator('[data-row][aria-selected="true"]').getAttribute('data-row');
  await page.locator('[data-testid="company-graph"]').scrollIntoViewIfNeeded();
  await sleep(300);
  await atRest(page);
  return { context, page, foreign, selected };
}

/** The node to drag and where the pointer goes: the most linked node (hub) or a leaf, dragged 144 px to the side with more room in the box. */
async function plan(page, pick) {
  const info = await page.evaluate(() => {
    const { sigma } = window.__graphBench, g = sigma.getGraph();
    const nodes = g.nodes().map((id) => ({ id, deg: g.degree(id), screen: sigma.graphToViewport(g.getNodeAttributes(id)) }));
    return { nodes };
  });
  const stage = await page.locator('[data-testid="company-graph-stage"]').boundingBox();
  const box = await page.locator('.cg-stage-box').boundingBox();
  const sorted = [...info.nodes].sort((a, b) => (pick === 'hub' ? b.deg - a.deg : a.deg - b.deg) || (a.id < b.id ? -1 : 1));
  const inBox = (n) => { const x = stage.x + n.screen.x, y = stage.y + n.screen.y; return x > box.x + 8 && x < box.x + box.width - 8 && y > box.y + 8 && y < box.y + box.height - 8; };
  const node = sorted.find(inBox);
  assert.ok(node, `a ${pick} node is inside the company box`);
  const x = stage.x + node.screen.x, y = stage.y + node.screen.y;
  const dir = x - box.x > box.x + box.width - x ? -1 : 1;
  return { node: node.id, ids: info.nodes.map((n) => n.id), x, y, dir, count: info.nodes.length };
}

/** In the page: every frame from now until AFTER_MS after the mouse-up, each node's graph position and the screen place of one fixed graph point. */
const startRecorder = (page, ids) => page.evaluate(({ ids, after }) => {
  const { sigma } = window.__graphBench, g = sigma.getGraph();
  const rec = { frames: [], upIndex: null, done: false };
  window.__insRec = rec;
  const anchor = { ...g.getNodeAttributes(ids[0]) };
  const probe = { x: anchor.x, y: anchor.y };
  let upAt = null;
  document.addEventListener('mouseup', () => { rec.upIndex = rec.frames.length; upAt = performance.now(); }, { capture: true, once: true });
  const frame = () => {
    const cam = sigma.getCamera().getState();
    const fixed = sigma.graphToViewport(probe);
    rec.frames.push({ t: performance.now(), cam: { x: cam.x, y: cam.y, ratio: cam.ratio, angle: cam.angle }, fixed: [fixed.x, fixed.y], pos: ids.map((id) => { const a = g.getNodeAttributes(id); return [a.x, a.y]; }) });
    if (upAt !== null && performance.now() - upAt > after) { rec.done = true; return; }
    requestAnimationFrame(frame);
  };
  frame();
}, { ids, after: AFTER_MS });

async function drag(page, p, shots) {
  await page.mouse.move(p.x - 30, p.y - 20);
  await page.mouse.move(p.x, p.y, { steps: 5 });
  await sleep(150);
  await startRecorder(page, p.ids);
  const t0 = Date.now();
  const shoot = async () => { if (shots) await shots(Date.now() - t0); };
  await page.mouse.down();
  await shoot();
  for (let i = 1; i <= 20; i++) { await page.mouse.move(p.x + (p.dir * DRAG_PX * i) / 20, p.y); await sleep(30); if (i % 10 === 0) await shoot(); }
  for (let held = 0; held < 1000; held += 250) { await sleep(250); if (held === 500) await shoot(); }
  await page.mouse.up();
  for (let k = 0; k < 4; k++) { await sleep(400); await shoot(); }
  await page.waitForFunction(() => window.__insRec.done, null, { timeout: 60_000, polling: 100 });
  return page.evaluate(() => window.__insRec);
}

/** The worst other node's move from its place at the press (graph units drawn at the press's px per unit), the camera's shift, ratio change. */
function judge(rec, p) {
  const f0 = rec.frames[0];
  const scale = 1 / f0.cam.ratio; // autoRescale off: one graph unit is one px at ratio 1 (sigmaRenderer), so at the press it draws as 1/ratio px
  const iDrag = p.ids.indexOf(p.node);
  let worst = { px: 0, id: null, frame: 0, phase: null }, draggedPx = 0, camPx = 0, ratio = 0;
  rec.frames.forEach((f, k) => {
    const phase = rec.upIndex !== null && k >= rec.upIndex ? 'after' : 'during';
    f.pos.forEach(([x, y], i) => {
      const d = Math.hypot(x - f0.pos[i][0], y - f0.pos[i][1]) * scale;
      if (i === iDrag) { draggedPx = Math.max(draggedPx, d); return; }
      if (d > worst.px) worst = { px: d, id: p.ids[i], frame: k, phase };
    });
    camPx = Math.max(camPx, Math.hypot(f.fixed[0] - f0.fixed[0], f.fixed[1] - f0.fixed[1]));
    ratio = Math.max(ratio, Math.abs(f.cam.ratio / f0.cam.ratio - 1));
  });
  const end = rec.frames[rec.frames.length - 1];
  const moved = p.ids.filter((_, i) => i !== iDrag && Math.hypot(end.pos[i][0] - f0.pos[i][0], end.pos[i][1] - f0.pos[i][1]) * scale >= MAX_OTHER_PX).length;
  const ok = worst.px < MAX_OTHER_PX && camPx < MAX_CAMERA_PX && ratio < MAX_RATIO_CHANGE && draggedPx > DRAG_PX - 20;
  return { frames: rec.frames.length, afterFrames: rec.frames.length - (rec.upIndex ?? 0), draggedPx, worstOtherPx: worst.px, worstOther: worst.id, worstPhase: worst.phase, othersMovedAtEnd: moved, others: p.ids.length - 1, cameraPx: camPx, ratioChange: ratio, ok };
}

const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');

test(`a drag in the Insights company box moves only the dragged node, camera still, during and ${AFTER_MS / 1000} s after, in ${RUNS} of ${RUNS} runs`, { skip: reason || false, timeout: 1_800_000 }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), GIVEN_URL ? null : startServer({ dist: DIST, port: PORT })]);
  const rows = [];
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      for (let run = 1; run <= RUNS; run++) {
        for (const c of CASES) {
          const { context, page, foreign, selected } = await openInsights(browser, c.company);
          try {
            const p = await plan(page, c.pick);
            const r = { run, case: c.name, company: selected, node: p.node, nodes: p.count, ...judge(await drag(page, p), p) };
            assert.deepEqual(foreign, [], 'the browser only requested local resources');
            rows.push(r);
            console.log(`run ${run} ${c.name.padEnd(10)} ${selected} drag ${p.node} (${p.count} nodes): dragged ${fmt(r.draggedPx, 1)} px; worst other ${fmt(r.worstOtherPx)} px (${r.worstOther}, ${r.worstPhase}); ${r.othersMovedAtEnd}/${r.others} others moved at the end; camera ${fmt(r.cameraPx)} px, ratio ${fmt(r.ratioChange, 6)}; ${r.frames} frames: ${r.ok ? 'GREEN' : 'RED'}`);
          } finally { await context.close(); }
        }
      }
      if (STRIP) {
        mkdirSync(STRIP, { recursive: true });
        const { context, page } = await openInsights(browser, null);
        try {
          const p = await plan(page, 'hub');
          const box = await page.locator('.cg-stage-box').boundingBox();
          let k = 0;
          const shots = async (ms) => { await page.screenshot({ path: join(STRIP, `frame-${String(k++).padStart(2, '0')}-${ms}ms.png`), clip: box }); };
          await drag(page, p, shots);
          console.log(`strip: ${k} frames of ${p.node} in ${STRIP}`);
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  } finally {
    await server?.close();
    if (process.env.VEIL_E2E_OUT) writeFileSync(process.env.VEIL_E2E_OUT, JSON.stringify({ bars: { MAX_OTHER_PX, MAX_CAMERA_PX, MAX_RATIO_CHANGE, DRAG_PX, AFTER_MS }, rows }, null, 2) + '\n');
  }
  for (const r of rows) {
    assert.ok(r.draggedPx > DRAG_PX - 20, `run ${r.run} ${r.case}: the pointer dragged ${r.node} (${fmt(r.draggedPx, 1)} px)`);
    assert.ok(r.worstOtherPx < MAX_OTHER_PX, `run ${r.run} ${r.case}: ${r.worstOther} moved ${fmt(r.worstOtherPx)} px (${r.worstPhase} the drag); ${r.othersMovedAtEnd} of ${r.others} others ended away`);
    assert.ok(r.cameraPx < MAX_CAMERA_PX, `run ${r.run} ${r.case}: the camera moved the picture ${fmt(r.cameraPx)} px`);
    assert.ok(r.ratioChange < MAX_RATIO_CHANGE, `run ${r.run} ${r.case}: the camera ratio changed by ${fmt(r.ratioChange, 6)}`);
  }
});
