// E2E for Relate in the tab (R1 W3, RELATE-DESIGN sec 1 and 5.2). Run with: node --test e2e/tab-runtime.spec.mjs   (after npm run build:site)
//   VEIL_CHROMIUM=<path to a chromium binary>   needed; without it the browser tests skip and print why
//   VEIL_PLAYWRIGHT=<path to a playwright module>   optional; default is the playwright-core devDependency
//   VEIL_E2E_PORT=<port>   optional; default 4987 (two lanes under the heavy lock never need the same port)
//   VEIL_E2E_OUT=<file>   optional: the measured numbers as JSON (report only, never a pass/fail line except the 2x budget ceilings)
// Server: e2e/serve.mjs on 127.0.0.1 only, port VEIL_E2E_PORT (default 4987), with exactly web/public/_headers. Two dists:
//   1. the real dist-site: Explore starts Relate after its first paint (one worker, one wasm, the descriptor and the pack); the second visit opens
//      the store from OPFS (no pack request); Landing starts nothing.
//   2. a harness build into a temp folder: one page that imports src/core/relate/index.ts and exposes tabRuntime('demo') to the test, built with
//      the same worker settings, plus the demo tab pack. It measures ReadyMsg.ms first and cached, every template and helper (engine ms p50/p95),
//      renderer memory, and runs the W2-T2 checks on the real worker in Chromium: a late close frees the store lock, and a pack from another
//      origin is refused before any request.
// The user agent is plain Mozilla/5.0; every request goes to 127.0.0.1 only (anything else is aborted and fails the test).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const DIST = join(WEB, 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 4987);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error(`VEIL_E2E_PORT must be a port from 1024 to 65534 (got ${process.env.VEIL_E2E_PORT})`);
const BASE = `http://127.0.0.1:${PORT}`;
const DEMO = join(WEB, 'public', 'data', 'demo');
const OUT = process.env.VEIL_E2E_OUT || null;
const measured = {};

const distReason = existsSync(join(DIST, 'index.html')) ? false : 'dist-site is not built; run npm run build:site first';
const chromiumReason = process.env.VEIL_CHROMIUM ? (existsSync(process.env.VEIL_CHROMIUM) ? false : `VEIL_CHROMIUM points at a missing file: ${process.env.VEIL_CHROMIUM}`) : 'VEIL_CHROMIUM is not set, so the real-browser checks are skipped';
if (chromiumReason) console.log(`e2e skip: ${chromiumReason}`);

async function launch() {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  return chromium.launch({
    executablePath: process.env.VEIL_CHROMIUM,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
}
/** The server, then the browser. If Chromium fails to launch, the server is closed before the error goes on (R1 W3 fix1, review SHOULD-3):
 *  otherwise it keeps the port, the next tests fail EADDRINUSE and node never exits. */
async function serveAndLaunch(dist) {
  const server = await startServer({ dist, port: PORT });
  try {
    return { server, browser: await launch() };
  } catch (e) {
    await server.close();
    throw e;
  }
}
/** A fresh context (its own OPFS) that lets only 127.0.0.1 through and records everything else it was asked for. */
async function context(browser, foreign) {
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0' });
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1' && u.port === String(PORT)) return route.continue();
    foreign.push(u.href);
    return route.abort();
  });
  return ctx;
}
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const round = (x) => Math.round(x * 10) / 10;

// ---- 1. the real site ----
test('site: Explore starts Relate after first paint (one worker, one wasm, descriptor, pack); the second visit opens it from OPFS; Landing starts nothing', { skip: distReason || chromiumReason }, async () => {
  const { server, browser } = await serveAndLaunch(DIST);
  const foreign = [];
  try {
    const ctx = await context(browser, foreign);
    await ctx.addInitScript(() => {
      const proof = globalThis.__relateProof = { sent: [], returned: [], firstGraph: null, counts: null };
      const NativeWorker = globalThis.Worker;
      globalThis.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', ({ data }) => {
            if (data.op === 'rows') proof.returned.push({ id: data.id, rows: data.rows.length });
            if (data.op === 'ready') proof.counts = data.store.counts;
          });
        }
        postMessage(message, ...args) {
          if (message.op === 'query') proof.sent.push({ id: message.id, text: message.text, params: message.params, landed: proof.returned.length });
          return super.postMessage(message, ...args);
        }
      };
      new MutationObserver(() => {
        const stage = document.querySelector('[data-testid="graph-stage"]');
        const shown = /^Ownership graph: ([\d,]+) of /.exec(stage?.getAttribute('aria-label') ?? '')?.[1];
        if (Number(shown?.replaceAll(',', '')) > 0 && !proof.firstGraph) {
          proof.firstGraph = { shown, queries: proof.sent.length, returned: [...proof.returned] };
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label'] });
    });
    const visit = async (hash) => {
      const page = await ctx.newPage();
      const req = [];
      const workers = [];
      const wasm = [];
      page.on('request', (r) => req.push(new URL(r.url()).pathname));
      page.on('worker', (w) => workers.push(new URL(w.url()).pathname));
      page.on('response', (r) => { if (/\.wasm$/.test(new URL(r.url()).pathname)) wasm.push(r.headers()['content-type']); });
      await page.goto(`${BASE}/${hash}`, { waitUntil: 'load' });
      return { page, req, workers, wasm };
    };
    // Landing first: nothing starts within the idle window
    const land = await visit('#/');
    await land.page.waitForTimeout(1500);
    assert.deepEqual(land.workers, [], 'Landing spawned a worker');
    assert.ok(!land.req.some((p) => /\.wasm$|tab-store|store-[0-9a-f]+\.jsonl/.test(p)), `Landing fetched Relate files: ${land.req.filter((p) => /wasm|store/.test(p))}`);
    await land.page.close();
    // Explore, first visit: the store is built (marker written) in OPFS
    const t0 = Date.now();
    // Make the generated graph disagree with the store. A plan indexed by the page now rejects the real focus.
    let changedExport = false;
    await ctx.route(/\/assets\/graph-[^/]+\.js$/, async route => {
      const response = await route.fetch();
      const original = await response.text();
      const body = original.replaceAll('c:ZZ', 'c:XX');
      changedExport ||= body !== original;
      await route.fulfill({ response, body });
    });
    const first = await visit('#/explore');
    const marker = async (page) => page.evaluate(async () => {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('veil-cache');
        const names = [];
        for await (const [n] of dir.entries()) names.push(n);
        return names;
      } catch { return []; }
    });
    let names = [];
    for (let i = 0; i < 100 && names.length === 0; i++) { await first.page.waitForTimeout(200); names = await marker(first.page); }
    measured.site_first_visit_marker_wall_ms = Date.now() - t0;
    assert.equal(first.workers.length, 1, `workers: ${first.workers}`);
    assert.match(first.workers[0], /\/assets\/worker-[A-Za-z0-9_-]{8}\.js$/);
    assert.equal(first.wasm.length, 1, 'exactly one wasm fetched');
    assert.equal(first.wasm[0], 'application/wasm');
    assert.equal(first.req.filter((p) => p === '/data/demo/tab-store.json').length, 1);
    assert.equal(first.req.filter((p) => /^\/data\/demo\/store-[0-9a-f]{12}\.jsonl\.gz$/.test(p)).length, 1);
    assert.equal(names.length, 1, `one marker in OPFS: ${names}`);
    assert.match(names[0], /^veil-demo-[0-9a-f]{16}-[A-Za-z0-9_-]{1,10}-a\.json$/);
    await first.page.waitForFunction(() => globalThis.__relateProof.firstGraph, null, { timeout: 20_000 });
    assert.ok(await first.page.locator('[data-testid="graph-stage"] canvas').count(), 'the first graph used the canvas renderer');
    const before = await first.page.evaluate(() => globalThis.__relateProof);
    assert.ok(changedExport, 'tested with conflicting company IDs in the page export');
    // INSIGHTS-STORE: the first picture is the page's own graph, drawn at once, before any of Relate's rows (it never claims Relate's numbers early).
    // The page export holds XX ids and the store ZZ ids, so the rows differ and replace it: the picture the visitor ends on is built from store ids by a
    // Focus plan (nbr_hop on c:ZZ ids), asked after the node and link rows landed.
    await first.page.waitForFunction(() => {
      const p = globalThis.__relateProof;
      const hops = p.sent.filter((q) => q.text.includes('RETURN a.id AS a, b.id AS b') && q.params.ids?.some((id) => id.startsWith('c:ZZ')));
      return hops.some((q) => p.returned.some((r) => r.id === q.id && r.rows > 0));
    }, null, { timeout: 20_000 });
    const settled = await first.page.evaluate(() => globalThis.__relateProof);
    const nodeQuery = settled.sent.find((q) => q.text.includes('labels(n) AS labels'));
    const linkQuery = settled.sent.find((q) => q.text.includes('r.appointed_on AS appointed_on'));
    const landedAt = (q) => settled.returned.findIndex((r) => r.id === q.id);
    const projectionLanded = Math.max(landedAt(nodeQuery), landedAt(linkQuery)) + 1;
    assert.ok(!before.firstGraph.returned.some((r) => [nodeQuery?.id, linkQuery?.id].includes(r.id)), 'the first picture was drawn before Relate\'s node and link rows');
    assert.ok(projectionLanded > 0, 'Relate returned the node and link rows');
    const storeFocus = settled.sent.filter((q) => q.text.includes('RETURN a.id AS a, b.id AS b') && q.params.ids?.some((id) => id.startsWith('c:ZZ')));
    assert.ok(storeFocus.some((q) => q.landed >= projectionLanded && settled.returned.some((r) => r.id === q.id && r.rows > 0)), 'the final graph was built by a Focus plan on store IDs, asked after Relate\'s rows landed');
    assert.deepEqual(settled.returned.filter((r) => [nodeQuery?.id, linkQuery?.id].includes(r.id)).map((r) => r.rows), [800, 709]);
    assert.deepEqual(settled.counts, JSON.parse(readFileSync(join(DEMO, 'tab-store.json'), 'utf8')).counts);
    measured.browser_store_counts = settled.counts;
    measured.first_graph = { shown: before.firstGraph.shown, worker_queries: before.firstGraph.queries, projection_rows: [800, 709] };

    await first.page.getByRole('button', { name: 'Who controls Brindle Property Ltd?' }).click();
    await first.page.locator('[data-role="answer"] [data-relate]').waitFor({ timeout: 20_000 });
    const after = await first.page.evaluate(() => globalThis.__relateProof);
    const exampleQueries = after.sent.slice(settled.sent.length).filter((q) => q.params.id === 'c:ZZ030010' && q.text.includes('RETURN [x IN nodes(p)'));
    assert.equal(exampleQueries.length, 1, 'the worked ownership Cypher ran on the worker');
    const exampleRows = after.returned.find((r) => r.id === exampleQueries[0].id)?.rows;
    assert.ok(exampleRows > 0);
    const exampleLabel = await first.page.locator('[data-role="answer"] [data-relate]').innerText();
    assert.match(exampleLabel, /Relate ran this in your browser tab/);
    assert.ok(!first.req.some((p) => p.includes('demo-owners-')), 'the live example never fetched its recording');
    measured.worked_example = { worker_queries: exampleQueries.length, rows: exampleRows, label: exampleLabel };
    console.log(`e2e RELATE-RUNS-ALL: first graph ${JSON.stringify(measured.first_graph)}, worked example ${JSON.stringify(measured.worked_example)}`);
    await first.page.close();
    // Explore, second visit, same profile: the marker is hit, so the pack is not fetched again
    const second = await visit('#/explore');
    await second.page.waitForFunction(() => globalThis.__relateProof.counts !== null);
    assert.equal(second.workers.length, 1);
    assert.equal(second.req.filter((p) => p === '/data/demo/tab-store.json').length, 1, 'the descriptor is read each visit (no-cache)');
    assert.equal(second.req.filter((p) => /store-[0-9a-f]{12}\.jsonl\.gz$/.test(p)).length, 0, 'the second visit fetched the pack again');
    await second.page.close();
    assert.deepEqual(foreign, [], 'a request left 127.0.0.1');
    console.log(`e2e site: Explore built the store in ${measured.site_first_visit_marker_wall_ms} ms wall (first visit, marker written); second visit no pack request`);
  } finally {
    await browser.close();
    await server.close();
  }
});

// ---- 1b. the graph prints no caption over itself; its controls row stays on one line (OWNER-963, owner #963; was: the run line stays inside the stage) ----
// Relate ready in the tab, 1k pressed twice. The caption that said what picked the ids ("Relate returned these 1,000 nodes and their links in your browser tab...") is gone: no
// `.gc-run` box and none of its words anywhere in the stage. The controls row does not wrap at 1280x800, and the phone keeps its tools inside the stage.
test('site: the graph prints no run line at 1280, 1024, 901, 1366 and 390 with the chat open, and the controls row does not wrap at 1280x800', { skip: distReason || chromiumReason }, async () => {
  const { server, browser } = await serveAndLaunch(DIST);
  const foreign = [];
  try {
    for (const [w, h] of [[1280, 800], [1024, 768], [901, 800], [1366, 768], [390, 844]]) {
      const ctx = await context(browser, foreign);
      try {
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.setViewportSize({ width: w, height: h });
        await page.goto(`${BASE}/#/explore`, { waitUntil: 'load' });
        // D-61: Explore opens on the 1k step; wait for the 1k picture, then press 1k again (the same step, from the graph Relate read)
        await page.waitForFunction(() => /^800 of /.test(document.querySelector('[data-testid="graph-count"]')?.textContent?.trim() ?? ''), null, { timeout: 40000 });
        await page.locator('.gc-seg', { hasText: 'Full' }).click({ timeout: 10000 });
        await page.waitForTimeout(1500);
        const m = await page.evaluate(() => {
          const stage = document.querySelector('.explore-stage');
          const rowH = document.querySelector('.graph-controls').getBoundingClientRect().height;
          const zoomH = document.querySelector('.graph-controls .gc-group').getBoundingClientRect().height;
          const sb = stage.getBoundingClientRect();
          const tools = [...document.querySelectorAll('.graph-controls button')].map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right }; });
          return { chat: document.querySelector('.explore')?.getAttribute('data-chat') ?? null, runBox: document.querySelectorAll('.gc-run, .gc-run-text, [data-testid="graph-run"]').length, stageText: stage.textContent, stage: { l: sb.left, r: sb.right }, tools, rowH, zoomH };
        });
        const at = `${w}x${h}`;
        assert.deepEqual(errors, [], `${at}: page errors`);
        assert.equal(m.runBox, 0, `${at}: no run box over the graph`);
        assert.doesNotMatch(m.stageText, /Relate (returned|found|picked)|in your browser tab|Picked on this page|islands are grouped|Ringed:/, `${at}: no caption words in the stage`);
        assert.ok(m.tools.every((t) => t.l >= m.stage.l - 0.5 && t.r <= m.stage.r + 0.5), `${at}: every control is inside the stage`);
        if (w >= 901) assert.equal(m.chat, 'open', `${at}: desktop starts with the chat open`);
        // the size and count controls stay on one line at the common laptop view: the row is no taller than the zoom group (44 px)
        if (w === 1280) assert.ok(m.rowH <= m.zoomH + 0.5, `${at}: the controls row wraps (row ${m.rowH} px, zoom group ${m.zoomH} px)`);
        if (w === 1280) assert.ok(Math.abs(m.zoomH - 44) <= 1, `1280: the zoom group is 44 px tall (${m.zoomH})`);
        console.log(`e2e graph ${at}: chat=${m.chat}, no run box, controls row ${Math.round(m.rowH)} px (zoom group ${Math.round(m.zoomH)} px)`);
      } finally {
        await ctx.close();
      }
    }
    assert.deepEqual(foreign, [], 'a request left 127.0.0.1');
  } finally {
    await browser.close();
    await server.close();
  }
});

// ---- 2. the harness ----
let harness = null;
async function buildHarness() {
  if (harness) return harness;
  const { build } = await import('vite');
  const dir = mkdtempSync(join(tmpdir(), 'tab-harness-'));
  const index = JSON.stringify(join(WEB, 'src', 'core', 'relate', 'index.ts'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><title>tab harness</title></head><body><script type="module" src="./h.ts"></script></body></html>');
  writeFileSync(join(dir, 'h.ts'), `import { tabRuntime } from ${index};\n(globalThis as unknown as { __tab: unknown }).__tab = { rt: tabRuntime('demo') };\n`);
  await build({
    configFile: false, root: dir, base: './', logLevel: 'error',
    esbuild: { jsx: 'automatic', jsxImportSource: 'preact' }, worker: { format: 'es' },
    define: { __TARGET__: '"site"', __BRAND__: 'false', __DEV_SERVER__: 'false' },
    build: { outDir: join(dir, 'dist'), emptyOutDir: true },
  });
  const dist = join(dir, 'dist');
  mkdirSync(join(dist, 'data', 'demo'), { recursive: true });
  const desc = JSON.parse(readFileSync(join(DEMO, 'tab-store.json'), 'utf8'));
  for (const f of ['tab-store.json', desc.pack.path]) copyFileSync(join(DEMO, f), join(dist, 'data', 'demo', f));
  copyFileSync(join(WEB, 'public', '_headers'), join(dist, '_headers'));
  const worker = readdirSync(join(dist, 'assets')).find((f) => /^worker-.*\.js$/.test(f));
  assert.ok(worker, 'the harness build has no worker chunk');
  assert.equal(readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.wasm')).length, 1);
  harness = { dir, dist, worker, desc };
  return harness;
}

/** Sum of RSS (kB) of the renderer processes of this Chromium binary (a dedicated worker runs in its page's renderer); 0 where /proc is missing.
 *  Run it under the heavy lock (the gates hold it), so no other run of this binary is counted. */
function rendererRssKb() {
  const exe = process.env.VEIL_CHROMIUM;
  if (!exe || !existsSync('/proc')) return 0;
  let total = 0;
  for (const pid of readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      if (!cmd.startsWith(exe) || !cmd.includes('--type=renderer')) continue;
      const m = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'));
      if (m) total += Number(m[1]);
    } catch { /* gone */ }
  }
  return total;
}

test('harness: ready first and cached, every template and helper on the real worker, memory (report only)', { skip: chromiumReason }, async () => {
  const h = await buildHarness();
  const { server, browser } = await serveAndLaunch(h.dist);
  const foreign = [];
  try {
    const ctx = await context(browser, foreign);
    const open = async () => {
      const page = await ctx.newPage();
      await page.goto(`${BASE}/`, { waitUntil: 'load' });
      await page.waitForFunction(() => globalThis.__tab);
      return page;
    };
    const ready = (page) => page.evaluate(() => new Promise((ok, fail) => {
      const rt = globalThis.__tab.rt;
      const t0 = performance.now();
      const done = (s) => { if (s.s === 'ready') ok({ ms: s.ms, mode: s.store.mode, key: s.store.key, wall: performance.now() - t0 }); else if (s.s === 'failed') fail(new Error(`failed ${s.code}`)); };
      rt.subscribe(done);
      rt.start();
      done(rt.state());
    }));
    const p1 = await open();
    const rss0 = rendererRssKb();
    const r1 = await ready(p1);
    const rss1 = rendererRssKb();
    assert.equal(r1.mode, 'ro_built');
    assert.match(r1.key, /-a$/);
    await p1.evaluate(() => globalThis.__tab.rt.close());
    await p1.close();
    const p2 = await open();
    const r2 = await ready(p2);
    assert.equal(r2.mode, 'ro_cached');
    measured.ready_first = r1.ms;
    measured.ready_cached = r2.ms;
    measured.renderer_rss_kb = { before: rss0, after_first_ready: rss1, delta: rss1 - rss0 };

    // every template and helper, engine ms (RunResult.ms) and wall ms, 20 samples each
    const runs = await p2.evaluate(async () => {
      const rt = globalThis.__tab.rt;
      const cos = ['c:ZZ030001', 'c:ZZ030004', 'c:ZZ030005', 'c:ZZ030006', 'c:ZZ030007'];
      const nodes = (await rt.fixed({ source: 'helper', id: 'all_nodes' }, {})).rows.map((r) => r.id).filter((id) => id.startsWith('c:'));
      const group = (await rt.fixed({ source: 'template', id: 'group', values: { company: 'c:ZZ030004' } }, {})).rows.map((r) => r.id);
      const cases = {
        'template owners (8)': (i) => [{ source: 'template', id: 'owners', values: { company: cos[i % 5], n: 8 } }, {}],
        'template path': () => [{ source: 'template', id: 'path', values: { a: 'c:ZZ030011', b: 'c:ZZ030014' } }, {}],
        'template loops': (i) => [{ source: 'template', id: 'loops', values: { company: cos[i % 5] } }, {}],
        'template outside': (i) => [{ source: 'template', id: 'outside', values: { company: cos[i % 5] } }, {}],
        'template group': (i) => [{ source: 'template', id: 'group', values: { company: cos[i % 5] } }, {}],
        'helper group_edges': () => [{ source: 'helper', id: 'group_edges' }, { ids: ['c:ZZ030004', ...group] }],
        'helper counts_nodes': () => [{ source: 'helper', id: 'counts_nodes' }, {}],
        'helper counts_rels': () => [{ source: 'helper', id: 'counts_rels' }, {}],
        'helper nbr_hop (300 ids)': (i) => [{ source: 'helper', id: 'nbr_hop' }, { ids: nodes.slice(i * 7, i * 7 + 300) }],
        'helper all_links': () => [{ source: 'helper', id: 'all_links' }, {}],
        'helper all_nodes': () => [{ source: 'helper', id: 'all_nodes' }, {}],
        'helper find_company': (i) => [{ source: 'helper', id: 'find_company' }, { q: ['ltd', 'holdings', 'harbor', '030', 'a'][i % 5] }],
        // AI-BRAIN B1 (RELATE-RUNS-ALL): the ten whole-graph helpers on the real worker
        'helper entity_countries': () => [{ source: 'helper', id: 'entity_countries' }, {}],
        'helper top_holders': () => [{ source: 'helper', id: 'top_holders' }, {}],
        'helper holder_total': () => [{ source: 'helper', id: 'holder_total' }, {}],
        'helper officer_counts': () => [{ source: 'helper', id: 'officer_counts' }, {}],
        'helper officer_total': () => [{ source: 'helper', id: 'officer_total' }, {}],
        'helper board_right': () => [{ source: 'helper', id: 'board_right' }, {}],
        'helper deepest_chain': () => [{ source: 'helper', id: 'deepest_chain' }, {}],
        'helper find_anyone': (i) => [{ source: 'helper', id: 'find_anyone' }, { q: ['ltd', 'harlow', 'zz03118', 'amara', 'park'][i % 5] }],
        'helper nbr_typed_out (300 ids)': (i) => [{ source: 'helper', id: 'nbr_typed_out' }, { ids: nodes.slice(i * 7, i * 7 + 300) }],
        'helper nbr_typed_in (300 ids)': (i) => [{ source: 'helper', id: 'nbr_typed_in' }, { ids: nodes.slice(i * 7, i * 7 + 300) }],
      };
      const out = {};
      for (const [name, mk] of Object.entries(cases)) {
        const ms = [];
        const wall = [];
        let rows = 0;
        let columns = [];
        for (let i = 0; i < 20; i++) {
          const [ref, params] = mk(i);
          const r = await rt.fixed(ref, params);
          ms.push(r.ms);
          wall.push(r.wall_ms);
          rows = r.rows.length;
          columns = r.columns;
          if (r.where !== 'tab' || r.dataset !== 'demo') throw new Error(`${name}: not a tab result`);
        }
        out[name] = { ms, wall, rows, columns };
      }
      // the door, in the real worker: a foreign ref and the tool source are refused before posting
      const refusals = [];
      for (const ref of [{ source: 'helper', id: 'drop_all' }, { source: 'tool', id: 'owners_of' }, { source: 'analytics', id: '__proto__' }]) {
        try { await rt.fixed(ref, {}); refusals.push('ran'); } catch (e) { refusals.push(`${e.code}/${e.refusal}`); }
      }
      try { await rt.fixed({ source: 'helper', id: 'find_company' }, { q: '' }); refusals.push('ran'); } catch (e) { refusals.push(`${e.code}/${e.refusal}`); }
      return { out, refusals };
    });
    assert.deepEqual(runs.refusals, ['refused/not_fixed', 'refused/not_fixed', 'refused/not_fixed', 'bad_params/null']);
    const table = {};
    for (const [name, r] of Object.entries(runs.out)) {
      table[name] = { rows: r.rows, columns: r.columns.join(','), engine_p50: round(pct(r.ms, 50)), engine_p95: round(pct(r.ms, 95)), wall_p50: round(pct(r.wall, 50)), wall_p95: round(pct(r.wall, 95)) };
    }
    measured.queries = table;
    assert.equal(table['helper all_nodes'].rows, 800);
    assert.equal(table['helper all_links'].rows, 709);
    assert.equal(table['helper all_links'].columns, 'id,a,b');
    assert.equal(table['helper nbr_hop (300 ids)'].columns, 'a,b');
    assert.equal(table['helper find_company'].columns, 'id');
    // AI-BRAIN B1: the shapes of the ten whole-graph helpers on the demo store, and none anywhere near the 5 s watchdog (deepest_chain is written from the company end: about 150 ms)
    assert.deepEqual([table['helper top_holders'].rows, table['helper holder_total'].rows, table['helper officer_counts'].rows, table['helper officer_total'].rows], [100, 1, 100, 1]);
    assert.equal(table['helper deepest_chain'].rows, 122);  // OWNER-998B: the 800-node cut (was 885)
    assert.equal(table['helper board_right'].rows, 62);  // OWNER-998B: the 800-node cut (was 471)
    assert.equal(table['helper entity_countries'].columns, 'country,k');
    assert.equal(table['helper find_anyone'].columns, 'id');
    assert.equal(table['helper nbr_typed_out (300 ids)'].columns, 'r,t,a,b');
    assert.equal(table['helper nbr_typed_in (300 ids)'].columns, 'r,t,a,b,bands');
    for (const name of Object.keys(table).filter((k) => /entity_countries|top_holders|holder_total|officer_|board_right|deepest_chain|find_anyone|nbr_typed/.test(k))) {
      assert.ok(table[name].engine_p95 <= 2500, `${name}: engine p95 ${table[name].engine_p95} ms is over half the 5 s watchdog`);
    }
    // sec 5.2 budgets are report-only; only 2x over them fails
    for (const [name, r] of Object.entries(table)) {
      const budget = name.startsWith('template') ? 300 : name === 'helper find_company' ? 1000 : name === 'helper all_links' ? 500 : null;
      if (budget) assert.ok(r.engine_p95 <= 2 * budget, `${name}: engine p95 ${r.engine_p95} ms is over twice the ${budget} ms budget`);
    }
    assert.ok(r1.ms.total <= 2 * 5000, `first ready ${r1.ms.total} ms is over twice the 5 s budget`);
    assert.ok(r2.ms.total <= 2 * 1500, `cached ready ${r2.ms.total} ms is over twice the 1.5 s budget`);
    await p2.close();
    assert.deepEqual(foreign, [], 'a request left 127.0.0.1');
    console.log(`e2e harness: ready first ${JSON.stringify(r1.ms)} cached ${JSON.stringify(r2.ms)}; renderer RSS +${rss1 - rss0} kB`);
    for (const [name, r] of Object.entries(table)) console.log(`e2e harness: ${name.padEnd(26)} rows ${String(r.rows).padStart(5)}  engine p50 ${r.engine_p50} p95 ${r.engine_p95}  wall p50 ${r.wall_p50} p95 ${r.wall_p95}`);
  } finally {
    await browser.close();
    await server.close();
  }
});

/** Post to a raw module worker (the harness build's worker chunk) and collect its replies. Runs in the page. */
const RAW = `
  globalThis.__raw = (url) => {
    const w = new Worker(url, { type: 'module' });
    const got = [];
    w.onmessage = (e) => got.push(e.data);
    return { w, got };
  };
`;

test('W2-T2 in Chromium: a late close (during the start) answers closed, never ready, and frees the store lock (the next start gets slot a)', { skip: chromiumReason }, async () => {
  const h = await buildHarness();
  const { server, browser } = await serveAndLaunch(h.dist);
  const foreign = [];
  try {
    const ctx = await context(browser, foreign);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    const result = await page.evaluate(async ({ RAW, worker, desc, base }) => {
      (0, eval)(RAW);
      const until = (got, f, ms) => new Promise((ok) => { const t0 = performance.now(); const tick = () => { const m = got.find(f); if (m || performance.now() - t0 > ms) ok(m ?? null); else setTimeout(tick, 20); }; tick(); });
      const a = globalThis.__raw(`./assets/${worker}`);
      a.w.postMessage({ v: 1, id: 1, op: 'init', dataset: 'demo', base, descriptor: desc, cache: 'auto' });
      const mid = await until(a.got, (m) => m.op === 'progress' && (m.phase === 'nodes' || m.phase === 'rels'), 15000);
      a.w.postMessage({ v: 1, id: 2, op: 'close' });
      const closed = await until(a.got, (m) => m.op === 'closed', 15000);
      await new Promise((r) => setTimeout(r, 1500));
      const afterClose = a.got.slice(a.got.indexOf(closed) + 1).map((m) => m.op);
      const readyA = a.got.some((m) => m.op === 'ready');
      a.w.terminate();
      const b = globalThis.__raw(`./assets/${worker}`);
      b.w.postMessage({ v: 1, id: 1, op: 'init', dataset: 'demo', base, descriptor: desc, cache: 'auto' });
      const ready = await until(b.got, (m) => m.op === 'ready' || m.op === 'error', 20000);
      b.w.terminate();
      return { midPhase: mid?.phase ?? null, closed: !!closed, afterClose, readyA, second: ready };
    }, { RAW, worker: h.worker, desc: h.desc, base: `${BASE}/data/demo/tab-store.json` });
    assert.ok(result.midPhase, 'the build never reached nodes/rels before the close');
    assert.equal(result.closed, true, 'no closed reply');
    assert.equal(result.readyA, false, 'the closed worker still said ready');
    // FINDING (R1 W3): worker.ts still posts `progress` lines after `closed` (the cache steps report their phase without checking the close).
    // Nothing else may follow: no ready, no rows, no error. The page client drops all of it (it listens for `closed` only, then terminates).
    measured.late_close_progress_after_closed = result.afterClose.length;
    assert.deepEqual(result.afterClose.filter((op) => op !== 'progress'), [], `the closed worker posted more than progress: ${result.afterClose}`);
    assert.equal(result.second?.op, 'ready', `second start: ${JSON.stringify(result.second)}`);
    // The build itself is one synchronous run, so a close lands after it: a build that passed its count check may keep its marker (ro_cached
    // next), one that did not leaves none (ro_built next). Either way the slot a lock must be free, or the next start would fall to slot b.
    assert.ok(['ro_built', 'ro_cached'].includes(result.second.store.mode), `next start mode ${result.second.store.mode}`);
    assert.match(result.second.store.key, /-a$/, 'the closed worker kept the slot a lock');
    measured.late_close_next_start = { mode: result.second.store.mode, key_slot: result.second.store.key.slice(-1) };
    assert.deepEqual(foreign, []);
    console.log(`e2e W2-T2 late close: closed during ${result.midPhase}, after closed only ${result.afterClose.length} progress line(s) and no ready, next start ${result.second.store.mode} ${result.second.store.key}`);
  } finally {
    await browser.close();
    await server.close();
  }
});

test('W2-T2 in Chromium: a pack from another origin is refused fetch_failed, and no request leaves 127.0.0.1', { skip: chromiumReason }, async () => {
  const h = await buildHarness();
  const { server, browser } = await serveAndLaunch(h.dist);
  const foreign = [];
  try {
    const ctx = await context(browser, foreign);
    const page = await ctx.newPage();
    const req = [];
    page.on('request', (r) => req.push(r.url()));
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    const replies = await page.evaluate(async ({ RAW, worker, desc, port }) => {
      (0, eval)(RAW);
      const out = [];
      for (const base of ['https://pack.example.invalid/data/demo/tab-store.json', `http://localhost:${port}/data/demo/tab-store.json`, `http://127.0.0.1:${port + 1}/data/demo/tab-store.json`]) {
        const a = globalThis.__raw(`./assets/${worker}`);
        a.w.postMessage({ v: 1, id: 1, op: 'init', dataset: 'demo', base, descriptor: desc, cache: 'auto' });
        const t0 = performance.now();
        while (!a.got.some((m) => m.op === 'error' || m.op === 'ready') && performance.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 20));
        out.push(a.got.find((m) => m.op === 'error' || m.op === 'ready') ?? null);
        a.w.terminate();
      }
      return out;
    }, { RAW, worker: h.worker, desc: h.desc, port: PORT });
    for (const r of replies) assert.deepEqual([r?.op, r?.code], ['error', 'fetch_failed'], JSON.stringify(r));
    assert.ok(!req.some((u) => /store-[0-9a-f]{12}\.jsonl\.gz/.test(u)), `a pack was requested: ${req.filter((u) => /store-/.test(u))}`);
    assert.deepEqual(foreign, [], `requests left 127.0.0.1:${PORT}: ${foreign}`);
    console.log('e2e W2-T2 origin: 3 foreign pack origins refused fetch_failed, 0 requests to them');
  } finally {
    await browser.close();
    await server.close();
  }
});

// After every test, even when Chromium never launched (R1 W3 fix1): write the numbers and remove the harness build from the temp folder.
after(() => {
  if (OUT) writeFileSync(OUT, `${JSON.stringify(measured, null, 2)}\n`);
  if (harness) rmSync(harness.dir, { recursive: true, force: true });
});
