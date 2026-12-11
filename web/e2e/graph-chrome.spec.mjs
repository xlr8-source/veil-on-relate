// Graph-chrome browser regressions. Run after `npm run build:site` with VEIL_CHROMIUM set:
//   node --test e2e/graph-chrome.spec.mjs
// VEIL_E2E_PORT defaults to 4988. All requests are restricted to this local server.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, '..', 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 4988);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error('VEIL_E2E_PORT must be a port from 1024 to 65534');
const ORIGIN = `http://127.0.0.1:${PORT}`;
const reason = !existsSync(join(DIST, 'index.html')) ? 'dist-site is not built; run npm run build:site first'
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

async function start() {
  const [{ chromium }, server] = await Promise.all([
    import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'),
    startServer({ dist: DIST, port: PORT }),
  ]);
  try {
    const browser = await chromium.launch({
      executablePath: process.env.VEIL_CHROMIUM,
      args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    return { browser, server };
  } catch (e) { await server.close(); throw e; }
}
async function explore(page, viewport = { width: 1440, height: 900 }, { subject = true } = {}) {
  await page.setViewportSize(viewport);
  // OWNER-1020: a plain ?mode=relate is Trace's start state (no subject, nothing lit on the graph). Cases about the graph around an open report ask for the example company by address, as the plain address used to give. Cases that need nothing lit first pass { subject: false } and open their company from the start state.
  await page.goto(`${ORIGIN}/#/explore?mode=relate${subject ? '&subject=c%3AZZ035002' : ''}`, { waitUntil: 'load' });
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="graph-count"] strong')?.textContent?.replaceAll(',', '')) > 0);
  await page.locator('[data-report]').first().waitFor({ state: 'attached' }); // OWNER-963: Trace is the ownership report; its question form is gone
}
/** From Trace's start state: search for a company and open it (the start state has no company open). */
async function openFromStart(page, name) {
  await page.getByPlaceholder('Name or company number, e.g. Zorvex').fill(name);
  await page.getByRole('button', { name: new RegExp(name) }).first().click();
}

test('Round 1: Ask and Trace live in the graph with no band under the header, and no text is drawn over the graph (OWNER-963)', { skip: reason || false }, async () => {
  await pageWith(async (page) => {
    await explore(page);
    const stage = page.locator('.explore-stage');
    assert.equal(await page.locator('.explore-bar').count(), 0, 'the utility band is gone');
    assert.equal(await stage.locator('.explore-stage-head [role="tablist"]').count(), 1, 'Ask and Trace are inside the graph');
    // OWNER-963 (owner #963): the data tag, the store line and the count chips are gone from over the graph; the facts are behind the "?" button next to Save case
    assert.equal(await stage.locator('[data-data-label="tag"], [data-explore="store"], .explore-counts, [data-explore="graph-read"]').count(), 0, 'no text of the data is drawn over the graph');
    assert.equal(await stage.locator('.explore-stage-head .explore-save [data-control="data-facts"]').count(), 1, 'the "?" button sits in the Save case group');
    assert.equal(await page.locator('.explore-stage-head .deco-nodes').count(), 0, 'there are no decorative nodes in the header overlay');
    assert.equal(await page.locator('#explore-panel-ai .chat-body > .deco-nodes').count(), 2, 'the chat panel carries its own two faint fields (D-58)');
    assert.equal(await page.locator('.explore > .deco-nodes').count(), 0, 'the page ground round the panels carries none (D-58)');
    await page.locator('#explore-panel-ai').getByText(/Worked examples show what an AI answer looks like\./).waitFor({ state: 'attached' });
    const main = await page.locator('main.explore').boundingBox();
    const graph = await stage.boundingBox();
    assert.ok(main && graph);
    assert.ok(Math.abs(main.y - graph.y) <= 1, `the graph starts directly below the site header: ${main.y} vs ${graph.y}`);
  });
});

test('Round 1: dragging a graph node 200 px leaves the camera matrix unchanged through settle', { skip: reason || false }, async () => {
  await pageWith(async (page) => {
    await page.addInitScript(() => {
      const locations = new WeakMap();
      window.__exploreFrames = 0;
      const frame = () => { window.__exploreFrames++; requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
      const p = WebGL2RenderingContext.prototype;
      const get = p.getUniformLocation, set = p.uniformMatrix3fv;
      p.getUniformLocation = function (program, name) { const loc = get.call(this, program, name); if (loc) locations.set(loc, name); return loc; };
      p.uniformMatrix3fv = function (loc, transpose, value) {
        if (locations.get(loc) === 'u_matrix') { (window.__exploreCameraMatrices ||= []).push(Array.from(value)); window.__exploreCameraAt = performance.now(); window.__exploreCameraFrame = window.__exploreFrames; }
        return set.call(this, loc, transpose, value);
      };
    });
    await explore(page);
    await page.waitForFunction(() => window.__exploreCameraMatrices?.length > 10, null, { timeout: 30_000 });
    // the cold 1k settles on force-graph's engine (150 ticks, 40 of them before the first frame: about 2 s at 60 frames a second, longer in headless software WebGL under
    // load) and a node grabbed while it moves slips from under the pointer, so the press pans the stage. The settled picture is framed once more
    // at rest. Sigma draws only while something moves, so read the camera after that refit: a frame-free second means the picture is at rest.
    // A frame-free second must also hold 10 animation frames. Under load the main thread can stall for about a second just after the first fit,
    // and a stall had passed for rest: the camera was read before the refit at rest (R3-KEY390-1203; first fit 0.4974, refit at ~13 s 0.4296).
    await page.getByTestId('graph-count').getByText(/800 of 800/).first().waitFor({ state: 'attached', timeout: 30_000 });
    await page.waitForFunction(() => performance.now() - window.__exploreCameraAt > 1000 && window.__exploreFrames - window.__exploreCameraFrame >= 10, null, { timeout: 60_000, polling: 100 });
    const before = await page.evaluate(() => window.__exploreCameraMatrices.at(-1));
    // The opening picture is the 1k set, drawn in dim rings. A node colour pixel can sit on a ring edge (the lit nodes are ringed), so take a node
    // the hover card confirms and drag it from where the pointer stands.
    const node = await hover1kNode(page, await page.locator('[data-testid="graph-stage"]').boundingBox());
    await page.mouse.down();
    // start the captor's drag session with a one-pixel move before the full path, as the 1k drag spec below does
    await page.mouse.move(node.x + 1, node.y);
    await page.mouse.move(node.x + 200, node.y, { steps: 20 }); await page.mouse.up();
    await page.waitForTimeout(1800);
    const after = await page.evaluate(() => window.__exploreCameraMatrices.at(-1));
    assert.deepEqual(after, before, 'the graph camera position and ratio do not move while nodes settle');
  });
});
// R3 review P2-1: the head over the graph keeps Ask/Trace, Save case, the "?" facts button, Upload your .rl file and the chat toggle on one line in the report view (the stage at half the window) from
// 1100 to 1920 px, and in the stacked layout from 641 to 780 px (R3-CSS open risk 1). OWNER-963 (owner #963): the privacy row and the store line (the counts proof) are gone from the head;
// the facts are behind the "?" button, and the row for a file's status or error takes no line while it is empty.
test('R3: the stage head keeps Save case, the "?" button and the chat toggle on the tabs line in the report view from 641 to 1920 px, with no second line', { skip: reason || false }, async () => {
  await pageWith(async (page) => {
    const wrong = [];
    for (const width of [641, 700, 780, 1100, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${ORIGIN}/#/explore?mode=relate&subject=c:ZZ030010`, { waitUntil: 'load' });
      await page.locator('main.explore[data-report-view] .explore-stage-head .explore-save [data-control="data-facts"]').waitFor({ state: 'visible', timeout: 120_000 });
      const at = await page.evaluate(() => {
        const head = document.querySelector('.explore-stage-head');
        const box = (sel) => head.querySelector(sel).getBoundingClientRect();
        const mid = (sel) => { const r = box(sel); return Math.round(r.top + r.height / 2); };
        const byod = head.querySelector('.explore-byod');
        return {
          tabs: mid('[role="tablist"]'), save: mid('.explore-save [data-control="save-case"]'), facts: mid('[data-control="data-facts"]'), toggle: mid('[data-control="chat-toggle"]'), upload: mid('[data-control="open-data"]'),
          sideways: head.scrollWidth > head.clientWidth, byod: byod ? getComputedStyle(byod).display : 'none',
          factsAfterSave: box('[data-control="data-facts"]').left >= box('[data-control="save-case"]').right - 1,
        };
      });
      const off = ['save', 'facts', 'toggle', 'upload'].filter((k) => Math.abs(at[k] - at.tabs) > 2);
      if (at.sideways) off.push('sideways');
      if (at.byod !== 'none') off.push('byod row drawn while empty');
      if (!at.factsAfterSave) off.push('"?" not right of Save case');
      if (off.length) wrong.push(`${width} px: ${off.join(', ')} ${JSON.stringify(at)}`);
    }
    assert.deepEqual(wrong, [], 'Save case, the "?" button, Upload your .rl file and the chat toggle share the tabs line at every width, with no second line and no sideways scroll');
  }, false);
});

// R3 review P2-2: the empty part of the head over the graph lets hover, click and drag through to the graph canvas under it, while the buttons (Upload your .rl file, the "?") still take
// their clicks. (OWNER-963: the privacy row is gone; the empty stretch is on the tabs line, between the Save case group and the chat toggle.)
test('R3: the empty part of the head lets the pointer through to the graph, and the Upload your .rl file and "?" buttons still take their clicks', { skip: reason || false }, async () => {
  await pageWith(async (page) => {
    await explore(page);
    const hit = await page.evaluate(() => {
      const head = document.querySelector('.explore-stage-head');
      const at = (x, y) => document.elementFromPoint(x, y);
      const rect = (sel) => head.querySelector(sel).getBoundingClientRect();
      const save = rect('.explore-save'), toggle = rect('[data-control="chat-toggle"]');
      const y = save.top + save.height / 2;
      const empty = at((save.right + toggle.left) / 2, y);
      const centre = (sel) => { const r = rect(sel); return at(r.left + r.width / 2, r.top + r.height / 2)?.closest('[data-control]')?.getAttribute('data-control'); };
      return {
        gap: Math.round(toggle.left - save.right), empty: empty?.classList.contains('sigma-mouse') ? 'sigma-mouse' : `${empty?.tagName}.${empty?.className}`, inHead: !!empty?.closest('.explore-stage-head'),
        upload: centre('[data-control="open-data"]'), facts: centre('[data-control="data-facts"]'),
      };
    });
    assert.ok(hit.gap > 8, `the head has an empty stretch between the Save case group and the chat toggle (${hit.gap} px)`);
    assert.deepEqual({ upload: hit.upload, facts: hit.facts }, { upload: 'open-data', facts: 'data-facts' }, 'the buttons still take the click');
    assert.deepEqual({ empty: hit.empty, inHead: hit.inHead }, { empty: 'sigma-mouse', inHead: false }, 'the empty stretch of the head hits the graph pointer layer');
  });
});
/** OWNER-963: Trace is the ownership report, so the lit chain a picked answer used to give comes from a section's "Show on graph". The first section that can light the graph. */
const pins = '[data-report-section] .report-pin';
/** A section whose chain is kept lit on the graph (the answer the old form left on screen). */
const answerRows = '[data-report-section][data-lit="pinned"]';
async function ownersAnswer(page) {
  await page.locator(pins).first().waitFor({ state: 'visible', timeout: 60_000 });
}
/** Press the first "Show on graph": its chain is kept lit on the graph (the old row pick). */
async function pickAnswer(page) {
  await page.locator(pins).first().click();
  await page.locator('[data-report-section][data-lit="pinned"]').first().waitFor({ state: 'attached', timeout: 30_000 });
}
let session;
after(async () => {
  if (!session) return;
  const { browser, server } = await session;
  try { await browser.close(); } finally { await server.close(); }
});

async function pageWith(fn, saveData = true) {
  const { browser } = await (session ??= start());
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
  // Most layout cases use Save-Data. Tests that need live Relate results allow the tab store to start.
  await context.addInitScript((saveData) => {
    if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { value: saveData });
  }, saveData);
  const foreign = [];
  try {
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if ((u.hostname === '127.0.0.1' && u.port === String(PORT)) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    await fn(page);
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally { await context.close(); }
}

// Decode Chromium's PNG screenshot so the tests can choose real node and link pixels and measure the drawn graph during a drag.
function pngPixels(buf) {
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), depth = buf[24], type = buf[25];
  assert.equal(depth, 8); assert.ok(type === 2 || type === 6, `screenshot PNG colour type ${type}`);
  const channels = type === 6 ? 4 : 3;
  const chunks = [];
  for (let at = 8; at < buf.length;) {
    const size = buf.readUInt32BE(at), kind = buf.toString('ascii', at + 4, at + 8);
    if (kind === 'IDAT') chunks.push(buf.subarray(at + 8, at + 8 + size));
    at += 12 + size;
  }
  const bytes = inflateSync(Buffer.concat(chunks));
  const stride = w * channels, out = Buffer.alloc(stride * h);
  let src = 0;
  for (let y = 0; y < h; y++) {
    const filter = bytes[src++], row = y * stride;
    for (let x = 0; x < stride; x++) {
      const raw = bytes[src++], left = x >= channels ? out[row + x - channels] : 0, up = y ? out[row + x - stride] : 0, ul = y && x >= channels ? out[row + x - stride - channels] : 0;
      let v = raw;
      if (filter === 1) v += left;
      else if (filter === 2) v += up;
      else if (filter === 3) v += Math.floor((left + up) / 2);
      else if (filter === 4) { const p = left + up - ul, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - ul); v += a <= b && a <= c ? left : b <= c ? up : ul; }
      else assert.equal(filter, 0);
      out[row + x] = v & 255;
    }
  }
  return { w, h, channels, pixels: out };
}
async function graphInk(page) {
  const stage = page.locator('[data-testid="graph-stage"]');
  const rect = await stage.boundingBox();
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'graph stage is visible');
  const image = pngPixels(await page.screenshot({ clip: rect }));
  const { w, h, channels, pixels } = image;
  const bg = [pixels[0], pixels[1], pixels[2]];
  const card = await page.locator('.node-card').first().boundingBox().catch(() => null);
  const skipCard = (x, y) => card && x >= card.x - rect.x && x < card.x - rect.x + card.width && y >= card.y - rect.y && y < card.y - rect.y + card.height;
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (skipCard(x, y)) continue;
    const i = (y * w + x) * channels;
    if (Math.abs(pixels[i] - bg[0]) + Math.abs(pixels[i + 1] - bg[1]) + Math.abs(pixels[i + 2] - bg[2]) < 42) continue;
    sx += x; sy += y; n++;
  }
  assert.ok(n > 100, 'graph pixels are drawn in the stage');
  return { cx: sx / n, cy: sy / n };
}
const close = (a, b, tolerance, label) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a.toFixed(1)} vs ${b.toFixed(1)}`);
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const nodeColours = ['--node', '--node-company', '--node-holding'];
function colourClusters(points) {
  const clusters = [];
  for (const point of points) {
    let cluster = clusters.find((c) => Math.hypot(c.x - point.x, c.y - point.y) <= 18);
    if (!cluster) clusters.push(cluster = { x: point.x, y: point.y, n: 0, sx: 0, sy: 0 });
    cluster.sx += point.x; cluster.sy += point.y; cluster.n++;
    cluster.x = cluster.sx / cluster.n; cluster.y = cluster.sy / cluster.n;
  }
  return clusters;
}
async function graphColourPoints(page, tokens) {
  const stage = await page.locator('[data-testid="graph-stage"]').boundingBox();
  assert.ok(stage, 'graph stage is visible');
  const colours = await page.evaluate((names) => {
    const cs = getComputedStyle(document.documentElement);
    return names.map((name) => cs.getPropertyValue(name).trim().slice(1).match(/../g).map((channel) => Number.parseInt(channel, 16)));
  }, tokens);
  const { w, h, channels, pixels } = pngPixels(await page.screenshot({ clip: stage }));
  const points = [];
  for (let y = 8; y < h - 8; y += 2) for (let x = 8; x < w - 8; x += 2) {
    const i = (y * w + x) * channels;
    if (colours.some((colour) => colour.every((value, n) => Math.abs(value - pixels[i + n]) <= 2))) {
      points.push({ x: stage.x + x, y: stage.y + y, distance: Math.hypot(x - w / 2, y - h / 2) });
    }
  }
  return points.sort((a, b) => a.distance - b.distance);
}

/** Separated crossings on the same scan line distinguish two strokes from an overdrawn reciprocal pair. */
function separatedCrossings(points, across, along) {
  const lines = new Map();
  for (const point of points) {
    const hits = lines.get(point[across]) ?? [];
    hits.push(point[along]);
    lines.set(point[across], hits);
  }
  return [...lines.values()].filter((hits) => {
    hits.sort((a, b) => a - b);
    return hits.some((value, i) => i > 0 && value - hits[i - 1] >= 24);
  }).length;
}

async function assertSurface(locator) {
  const surface = await locator.evaluate((el) => {
    const card = getComputedStyle(el);
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--p1)';
    el.append(probe);
    const token = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { background: card.backgroundColor, token, border: card.borderTopWidth, shadow: card.boxShadow };
  });
  assert.match(surface.background, /^rgb\(/, 'card background is fully opaque');
  assert.equal(surface.background, surface.token);
  assert.equal(surface.border, '1px');
  assert.notEqual(surface.shadow, 'none');
}

async function hoverGraphNode(page) {
  const tooltip = page.locator('.node-card-hover');
  const candidates = colourClusters(await graphColourPoints(page, nodeColours));
  for (const { x, y } of candidates.slice(0, 24)) {
    await page.mouse.move(x, y);
    // The first hover card can take over 250 ms to show, and a picked answer leaves only a few node colour clusters to try.
    if (await tooltip.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true, () => false)) {
      return { x, y, label: await tooltip.innerText() };
    }
  }
  assert.fail('a rendered node can be picked by the pointer');
}

// The 1k view has many nodes, each drawn in the colour of its kind. Look for clusters of those colours away from the stage's edges and the
// controls, and confirm a candidate through the real hover card before a drag. The picture may still be settling (force-graph's engine
// cools in about 5 s), so a round that finds no node under the pointer is tried again on a fresh screenshot.
// Sigma resolves the hover through an async picking read, so on a loaded machine the card of one point can show after the pointer has
// moved on to the next, bare one, and a press there pans the stage. A point counts only if its card shows again after the pointer has
// been to the stage corner and the card has gone.
async function hover1kNode(page, box) {
  const tooltip = page.locator('.node-card-hover');
  const shows = () => tooltip.waitFor({ state: 'visible', timeout: 500 }).then(() => true, () => false);
  for (let round = 0; round < 4; round++) {
    const candidates = colourClusters(await graphColourPoints(page, nodeColours))
      .filter((p) => p.x >= box.x + 100 && p.x <= box.x + box.width - 250 && p.y >= box.y + 100 && p.y <= box.y + box.height - 100).slice(0, 12);
    for (const { x, y } of candidates) {
      await page.mouse.move(x, y);
      if (!await shows()) continue;
      await page.mouse.move(box.x + box.width - 12, box.y + 12);
      await tooltip.waitFor({ state: 'hidden' });
      await page.mouse.move(x, y);
      if (await shows()) return { x, y, label: await tooltip.innerText() };
    }
    await page.waitForTimeout(1500);
  }
  assert.fail('a rendered 1k node can be picked by the pointer');
}

// A point the pointer is sure to hit on a link stroke, nearest the centre: ink runs unbroken 10 px each way along a line and the ground lies 3 px to either side,
// at the point and 5 px each way along it. Text has gaps, a node ring bends and a node disc is wide, so none of them qualify. The point is also over the graph
// canvas, not a page button. R3-KEY390-1203: with 16 directions a thin link between two of them drifted off its own pixels, so at 390 px few link points
// qualified and the candidates crowded the lit hub at the centre. There the hub's outer ring and the first letter of its name lined up with ground only at the
// point between them; the ring lies outside the node's picking radius, so no hover card showed and the click hit bare stage. 64 directions, ground along the line.
// A click on bare stage leaves the answer, so there are no misses to correct.
// A thick node ring drawn large can still pass the ink test on its inner edge, and the picture's centre may hold a hub, so a candidate counts
// only if the real graph has no node under it: the pointer rests there (after leaving the stage, so no earlier card lingers) and no node
// hover card shows. Candidates are thinned to one every 6 px so a rejected ring costs a few tries, not one per pixel.
async function strokePoint(page) {
  const box = await page.locator('[data-testid="graph-stage"]').boundingBox();
  assert.ok(box, 'graph stage is visible');
  const { w, h, channels, pixels } = pngPixels(await page.screenshot({ clip: box }));
  const away = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : [0, 1, 2].reduce((sum, i) => sum + Math.abs(pixels[(y * w + x) * channels + i] - pixels[i]), 0));
  const ink = (x, y, along, across, k, side) => away(Math.round(x + k * along[0] - side * across[0]), Math.round(y + k * along[1] - side * across[1])) >= 60;
  const steps = Array.from({ length: 10 }, (_, i) => i + 1);
  const stroke = (x, y) => Array.from({ length: 64 }, (_, i) => i * Math.PI / 64).some((a) => {
    const along = [Math.cos(a), Math.sin(a)], across = [-along[1], along[0]];
    return steps.every((k) => ink(x, y, along, across, k, 0) && ink(x, y, along, across, -k, 0))
      && [-5, 0, 5].every((k) => !ink(x, y, along, across, k, 3) && !ink(x, y, along, across, k, -3));
  });
  const points = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (away(x, y) >= 100 && stroke(x, y)) points.push({ x: box.x + x, y: box.y + y, d: Math.hypot(x - w / 2, y - h / 2) });
  points.sort((a, b) => a.d - b.d);
  const spaced = [];
  for (const p of points) if (spaced.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= 6)) spaced.push(p);
  const over = await page.evaluate((list) => list.map(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('sigma-mouse') === true), spaced.slice(0, 400));
  const candidates = spaced.filter((_, i) => over[i]);
  assert.ok(candidates.length, 'the graph has a link stroke to click');
  const tooltip = page.locator('.node-card-hover');
  for (const p of candidates.slice(0, 30)) {
    await page.mouse.move(box.x + box.width / 2, box.y - 8);
    await tooltip.waitFor({ state: 'hidden' });
    await page.mouse.move(p.x, p.y);
    // The first hover card can take over 250 ms to show (hoverGraphNode), so a node is given a full second to answer.
    if (!await tooltip.waitFor({ state: 'visible', timeout: 1_000 }).then(() => true, () => false)) return p;
  }
  assert.fail('a link stroke the pointer hits with no node under it');
}

async function observeGraphCamera(page) {
  await page.addInitScript(() => {
    // Read the matrix Sigma sends to the stage's shaders through WebGL. The whole-stage pixel bounds can stay full at several zoom levels.
    const gl = WebGL2RenderingContext.prototype;
    const locations = new WeakSet();
    const lookup = gl.getUniformLocation;
    const drawMatrix = gl.uniformMatrix3fv;
    gl.getUniformLocation = function (program, name) {
      const location = lookup.call(this, program, name);
      if (name === 'u_matrix' && location && this.canvas.closest?.('[data-testid="graph-stage"]')) locations.add(location);
      return location;
    };
    gl.uniformMatrix3fv = function (location, transpose, matrix, ...offsets) {
      if (location && locations.has(location)) window.graphCameraMatrix = Array.from(matrix);
      return drawMatrix.call(this, location, transpose, matrix, ...offsets);
    };
  });
}

async function cameraMatrix(page) {
  const matrix = await page.evaluate(() => window.graphCameraMatrix);
  assert.equal(matrix?.length, 9, 'Sigma drew the graph with a camera matrix');
  return matrix;
}

const browserTest = (name, fn, timeout = 120_000) => test(name, { skip: reason, timeout }, fn);

browserTest('picked answer camera stays put across the card edge and over its node', async () => pageWith(async (page) => {
  await observeGraphCamera(page);
  await explore(page);
  await ownersAnswer(page);
  await pickAnswer(page);
  // the answer's nodes settle on force-graph's engine first: 150 ticks, 2.5 s at 60 frames a second (the wait keeps its margin for a slow headless run)
  await page.waitForTimeout(6000);
  const stage = page.locator('[data-testid="graph-stage"]');
  const box = await stage.boundingBox();
  assert.ok(box);
  const before = await cameraMatrix(page);
  await page.mouse.move(box.x + box.width - 12, box.y + 12);
  await page.waitForTimeout(80);
  await hoverGraphNode(page);
  await page.mouse.move(box.x + box.width - 12, box.y + 12);
  await page.locator('.node-card-hover').waitFor({ state: 'hidden' });
  await page.waitForTimeout(150);
  const after = await cameraMatrix(page);
  close(after[0], before[0], 0.001, 'camera scale x');
  close(after[4], before[4], 0.001, 'camera scale y');
  close(after[6], before[6], 10 / box.width, 'camera translation x');
  close(after[7], before[7], 10 / box.height, 'camera translation y');
}));

browserTest('three quick wheel zoom-ins are monotonic after a row pick', async () => pageWith(async (page) => {
  await observeGraphCamera(page);
  await explore(page);
  await ownersAnswer(page);
  await pickAnswer(page);
  await page.waitForTimeout(700);
  const box = await page.locator('[data-testid="graph-stage"]').boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const scales = [(await cameraMatrix(page))[0]];
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(65);
    await page.waitForFunction((previous) => window.graphCameraMatrix?.[0] > previous, scales[i], { timeout: 3_000 });
    scales.push((await cameraMatrix(page))[0]);
  }
  assert.ok(scales[0] > 0 && scales.slice(1).every((scale, i) => scale > scales[i]), `camera scale must grow on each zoom-in: ${scales.join(', ')}`);
  await page.waitForFunction((initial) => window.graphCameraMatrix?.[0] > initial * 1.7, scales[0], { timeout: 3_000 });
}));

browserTest('a 1k-view drag has no large frame-to-frame jump', async () => pageWith(async (page) => {
  await observeGraphCamera(page);
  await explore(page);
  await page.getByRole('radio', { name: 'Full' }).click();
  await page.getByTestId('graph-count').getByText(/800 of 800/).first().waitFor({ state: 'attached', timeout: 30_000 });
  await page.waitForTimeout(900);
  const stage = page.locator('[data-testid="graph-stage"]');
  const box = await stage.boundingBox(); assert.ok(box);
  let prior = await graphInk(page);
  const { x, y, label } = await hover1kNode(page, box);
  const camera = await cameraMatrix(page);
  const move = x + 200 < box.x + box.width ? 20 : -20;
  await page.mouse.down();
  // Start the captor's drag session with a one-pixel move before driving the full path.
  await page.mouse.move(x + Math.sign(move), y);
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(x + i * move, y);
    await page.waitForTimeout(16);
    const now = await graphInk(page);
    close(now.cx, prior.cx, box.width * 0.08, `drag frame ${i} graph centre`);
    close(now.cy, prior.cy, box.height * 0.08, `drag frame ${i} graph centre y`);
    prior = now;
  }
  // The pointer is still down at the drop, and both reads below are made now, while the node is held at the pointer. Sigma keeps the dragged node hovered for the whole
  // drag, so the card names the node that was grabbed. The card is moved to its node's live place every frame and hangs 18 px (CARD_GAP) off it, centred on it, on its
  // right or, where the stage's right edge leaves no room, on its left. So where the card hangs says where the node is drawn: beside the pointer, not at the grab point.
  // After the release the node is free: the first tick moves it about 4 px off the point and it rests up to 9 px away, so a neighbour can come under the pointer, and a card
  // read after the release names whichever node sits there when sigma's async pick resolves (COMBINED-FIX3-1203: dropped on Hugo L. the card read Hugo L. when the pick
  // came at once and Wren Meadow Education Ltd when it came 1.5 s later; the gate saw Nora R. then Nutmeg Stone Roasting Plc). Nothing here waits on the release.
  const tooltip = page.locator('.node-card-hover');
  await tooltip.waitFor({ state: 'visible', timeout: 3_000 });
  assert.equal(await tooltip.innerText(), label, 'the card names the node that was grabbed');
  const dropX = x + 10 * move;
  const cardOffsets = async () => {
    const card = await tooltip.boundingBox({ timeout: 500 }).catch(() => null);
    return card && { right: card.x - dropX, left: dropX - (card.x + card.width), centre: card.y + card.height / 2 - y };
  };
  const atDrop = (at) => at && (Math.abs(at.right - 18) <= 8 || Math.abs(at.left - 18) <= 8) && Math.abs(at.centre) <= 8;
  // the card follows on the next animation frames (4 to 8 a second in headless software WebGL under load): give it a moment to arrive; a node that is not at the pointer never lets it
  let at = await cardOffsets();
  for (const until = Date.now() + 3_000; !atDrop(at) && Date.now() < until;) {
    await page.waitForTimeout(50);
    at = await cardOffsets();
  }
  assert.ok(atDrop(at), `the dragged node is drawn at the drop: the card hangs beside the pointer, 18 px off on its right or left and level with it (offsets right, left, centre: ${JSON.stringify(at)})`);
  await page.mouse.up();
  assert.deepEqual(await cameraMatrix(page), camera, 'dragging the picked node does not pan the camera');
  await page.waitForTimeout(700);
  assert.ok(await graphInk(page), 'the graph remains drawn after the released nodes settle');
}));

browserTest('the graph responds to the OS contrast preference without a header switch', async () => pageWith(async (page) => {
  await explore(page);
  await page.emulateMedia({ contrast: 'more' });
  assert.equal(await page.locator('[data-control="contrast"]').count(), 0);
  assert.equal(await page.locator('html').getAttribute('data-contrast'), null);
  assert.equal(await page.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('--grid').trim()), 'transparent');
}));

browserTest('390 px graph toolbar controls stay in the viewport and clear of each other', async () => pageWith(async (page) => {
  await explore(page, { width: 390, height: 844 });
  const controls = page.locator('[data-testid="graph-controls"]');
  await controls.waitFor({ state: 'attached' });
  const labels = ['Zoom in', 'Zoom out', 'Fit the graph to the view', 'Graph key', 'Focus', 'Full'];
  const rects = [];
  for (const name of labels) {
    const el = page.getByRole(name === 'Focus' || name === 'Full' ? 'radio' : 'button', { name }).first();
    await el.waitFor({ state: 'visible' });
    const r = await el.boundingBox(); assert.ok(r, `${name} has a layout box`);
    assert.ok(r.height >= 44, `${name} is at least 44 px high`);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 390 && r.y + r.height <= 844, `${name} stays in the phone viewport: ${JSON.stringify(r)}`);
    rects.push({ name, ...r });
  }
  const stage = await page.locator('[data-testid="graph-stage"]').boundingBox(); assert.ok(stage);
  for (const r of rects.filter((x) => !['Focus', 'Full'].includes(x.name))) {
    const right = stage.x + stage.width;
    assert.ok(r.x >= right - 64 && r.x + r.width <= right && right - (r.x + r.width) <= 16, `${r.name} stays in the right tool column`);
  }
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;
    assert.equal(overlap, false, `${a.name} overlaps ${b.name}`);
  }
}));

for (const theme of ['light', 'dark']) {
  browserTest(`#481 ${theme}: the Aspen Mill Labs reciprocal links paint two separate strokes`, async () => pageWith(async (page) => {
    await explore(page, undefined, { subject: false });
    await page.evaluate((mode) => { document.documentElement.dataset.theme = mode; }, theme);
    await page.getByRole('radio', { name: 'Full', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="graph-count"] strong')?.textContent === '800');
    // OWNER-963: the report's Loops section (C6) lights the loop on the graph, the way the loops question did
    await openFromStart(page, 'Aspen Mill Labs LLP');
    const loops = page.locator('[data-report-section="C6"] .report-pin');
    await loops.waitFor({ state: 'visible', timeout: 60_000 });
    await loops.click();
    assert.match(await page.locator('[data-report-live]').first().innerText(), /Relate ran \d+ quer(y|ies) in your browser tab/);
    await page.mouse.move(1400, 80);
    const stage = await page.locator('[data-testid="graph-stage"]').boundingBox();
    const shots = process.env.VEIL_LOOP_SHOTS;
    let crossings = 0;
    let separatedSince = 0;
    // The answer's nodes settle off screen, a slice per rendered frame, and appear once at rest: 25 to 45 s after the rows show in software
    // rendering (measured). Every scan is a screenshot that takes a frame from that settle, so scan slowly until the strokes first show,
    // then every 500 ms to prove they stand apart for 800 ms. The poll is bounded at 150 s (4x the 25 s of a quiet box, for a box shared with other builds).
    const limit = Date.now() + 150_000;
    while (Date.now() < limit) {
      const points = (await graphColourPoints(page, ['--chain'])).filter((p) => p.distance <= Math.min(stage.width, stage.height) / 3);
      crossings = Math.max(separatedCrossings(points, 'x', 'y'), separatedCrossings(points, 'y', 'x'));
      if (crossings >= 12) {
        separatedSince ||= Date.now();
        if (Date.now() - separatedSince >= 800) break;
      } else separatedSince = 0;
      await page.waitForTimeout(separatedSince ? 500 : 3_000);
    }
    assert.ok(separatedSince && Date.now() - separatedSince >= 800, `expected two separated loop strokes near the center, saw ${crossings} qualifying scan lines`);
    if (shots) await page.screenshot({ path: join(shots, `fixed-${theme}.png`) });
  }, false), 240_000);
  for (const width of [1440, 390]) browserTest(`${width} px ${theme}: Key and a link click preserve the answer`, async () => pageWith(async (page) => {
    const phone = width === 390;
    await explore(page, { width, height: phone ? 844 : 900 }, { subject: false });
    await page.evaluate((mode) => { document.documentElement.dataset.theme = mode; }, theme);
    const workspace = await page.evaluate(() => {
      const bounds = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
      const stage = document.querySelector('.explore-stage');
      const colors = getComputedStyle(stage);
      return {
        header: bounds('.brand-bar'),
        stageHead: document.querySelector('.explore-stage-head') ? bounds('.explore-stage-head') : null,
        stage: bounds('.explore-stage'),
        panel: bounds('.explore-chat'),
        footer: bounds('.brand-footer'),
        viewport: { width: innerWidth, height: innerHeight },
        ground: colors.backgroundColor.match(/\d+/g).map(Number),
        inks: ['--link', '--link-dim', '--link-hover', '--chain'].map((name) => colors.getPropertyValue(name).trim().slice(1).match(/../g).map((byte) => Number.parseInt(byte, 16))),
      };
    });
    const luminance = (rgb) => rgb.map((n) => n / 255)
      .map((n) => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
      .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
    const ground = luminance(workspace.ground);
    for (const ink of workspace.inks) {
      const colour = luminance(ink);
      assert.ok((Math.max(ground, colour) + .05) / (Math.min(ground, colour) + .05) >= 3, 'graph link ink clears 3:1 on the real stage');
    }
    assert.equal(workspace.stage.top, workspace.header.bottom);
    if (phone) assert.equal(workspace.stageHead, null);
    else assert.ok(workspace.stageHead.top >= workspace.stage.top && workspace.stageHead.bottom <= workspace.stage.bottom);
    assert.equal(workspace.stage.bottom, workspace.footer.top);
    assert.equal(workspace.footer.bottom, workspace.viewport.height);
    if (phone) assert.equal(workspace.stage.width, workspace.viewport.width);
    else assert.equal(workspace.panel.left - workspace.stage.right, 16);
    assert.equal(await page.locator('[data-control="contrast"]').count(), 0);
    const key = page.getByRole('button', { name: 'Graph key' });
    const popover = page.locator('.gc-key-popover');
    await key.click();
    await popover.waitFor({ state: 'visible' });
    assert.equal(await popover.getByText('In this answer', { exact: true }).count(), 0);
    await key.click();
    if (phone) await page.locator('[data-control="sheet-open"]').click();
    await openFromStart(page, 'Ostrevan Logistics Ltd'); // nothing was lit above (the start state); now a company opens
    await ownersAnswer(page);
    await pickAnswer(page);
    if (phone) {
      await page.locator('[data-sheet="close"]').click();
      await page.locator('[data-control="sheet-open"][aria-expanded="false"]').waitFor({ state: 'visible' });
    }
    await key.click();
    await popover.getByText('In this answer', { exact: true }).waitFor({ state: 'visible' });
    await popover.getByText('Link on the answer path', { exact: true }).waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.activeElement === document.querySelector('.gc-key-popover'));
    await assertSurface(popover);
    const stage = page.locator('[data-testid="graph-stage"]');
    const count = page.locator('[data-testid="graph-count"]');
    async function clearOfChrome(card) {
      const box = await card.boundingBox();
      for (const region of [count, ...(phone ? [stage] : [])]) {
        const occupied = await region.boundingBox();
        assert.ok(box && occupied);
        assert.equal(overlaps(box, occupied), false, 'card stays clear of graph chrome and the phone canvas');
      }
    }
    await clearOfChrome(popover);
    async function assertAnswerMarks(message) {
      await key.click();
      await popover.waitFor({ state: 'visible' });
      assert.equal(await popover.getByText('In this answer', { exact: true }).count(), 1, message);
      await key.click();
    }
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'hidden' });
    assert.equal(await key.evaluate((el) => el === document.activeElement), true, 'Escape returns focus to Key');
    assert.ok(await page.locator(answerRows).count(), 'Escape preserves the answer');
    await assertAnswerMarks('Escape in the Key preserves the graph answer marks');

    // Focus shows the answer and its neighbours with long strokes clear of the 1k view's dense hubs.
    await page.getByRole('radio', { name: 'Focus' }).click();
    await page.getByTestId('graph-count').getByText(/^5$/).waitFor({ state: 'visible' });
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: 'Fit the graph to the view' }).click();
    await page.waitForTimeout(1500);
    const { x, y } = await strokePoint(page);
    await page.mouse.click(x, y);
    assert.equal(await page.locator('.graph-link-card').count(), 0);
    assert.ok(await page.locator(answerRows).count(), 'the link click preserves the answer');
    await assertAnswerMarks('the link click preserves the graph answer marks');
  }));
}
