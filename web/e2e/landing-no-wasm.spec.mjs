// E2E for the hosted build (design note S2-wiring-design sec 4 and 5). Run with: npm run e2e   (after npm run build:site)
//   VEIL_CHROMIUM=<path to a chromium binary>   needed for the browser test; without it that test skips and prints why
//   VEIL_PLAYWRIGHT=<path to a playwright module>   optional; default is the playwright-core devDependency
// Server: e2e/serve.mjs on port 4983 only, serving dist-site with exactly web/public/_headers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHeaders, headersFor, startServer, DEFAULT_PORT } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', 'dist-site');
const HEADERS_FILE = resolve(here, '..', 'public', '_headers');
const PORT = Number(process.env.VEIL_E2E_PORT || DEFAULT_PORT);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error('VEIL_E2E_PORT must be a port from 1024 to 65534');
const BASE = `http://127.0.0.1:${PORT}`;
const UA = { 'user-agent': 'Mozilla/5.0', connection: 'close' }; // no keep-alive: the tests restart the server on the same port
const IMMUTABLE = 'public, max-age=31536000, immutable';
const BASELINE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

const distReason = existsSync(join(DIST, 'index.html')) ? false : 'dist-site is not built; run npm run build:site first';
const chromiumReason = process.env.VEIL_CHROMIUM ? (existsSync(process.env.VEIL_CHROMIUM) ? false : `VEIL_CHROMIUM points at a missing file: ${process.env.VEIL_CHROMIUM}`) : 'VEIL_CHROMIUM is not set, so the real-browser check is skipped';
if (chromiumReason) console.log(`e2e skip: ${chromiumReason}`);

// ---- the rules themselves (no server needed) ----
test('_headers: the rules are exactly the ones the design asks for, and there is no CSP', () => {
  const rules = parseHeaders(readFileSync(HEADERS_FILE, 'utf8'));
  assert.deepEqual(rules, [
    { pattern: '/assets/*.wasm', headers: [['Content-Type', 'application/wasm']] },
    { pattern: '/assets/:file', headers: [['Cache-Control', IMMUTABLE]] },
    { pattern: '/data/:ds/store-*.jsonl.gz', headers: [['Cache-Control', IMMUTABLE]] },
    { pattern: '/data/:ds/tab-store.json', headers: [['Cache-Control', 'no-cache']] },
    { pattern: '/*', headers: [['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer']] },
  ]);
  assert.ok(!/content-security-policy/i.test(readFileSync(HEADERS_FILE, 'utf8')));
});

test('_headers: each kind of path gets exactly its headers', () => {
  const rules = parseHeaders(readFileSync(HEADERS_FILE, 'utf8'));
  const at = (p) => headersFor(rules, p);
  assert.deepEqual(at('/assets/relate_wasm_bg-AbC123.wasm'), { 'content-type': 'application/wasm', 'cache-control': IMMUTABLE, ...BASELINE });
  assert.deepEqual(at('/assets/main-Dss2xkXe.js'), { 'cache-control': IMMUTABLE, ...BASELINE });
  assert.deepEqual(at('/data/demo/store-0123456789ab.jsonl.gz'), { 'cache-control': IMMUTABLE, ...BASELINE });
  assert.deepEqual(at('/data/uk/store-0123456789ab.jsonl.gz'), { 'cache-control': IMMUTABLE, ...BASELINE });
  assert.deepEqual(at('/data/demo/tab-store.json'), { 'cache-control': 'no-cache', ...BASELINE });
  assert.deepEqual(at('/index.html'), BASELINE);
  assert.deepEqual(at('/data/demo/graph.json'), BASELINE);
  // unhashed files under /assets/ (hero, mascot) must not be marked immutable
  assert.deepEqual(at('/assets/hero/a.webp'), BASELINE);
});

// ---- the test server itself ----
test('server: a malformed URL answers 400 and the server keeps serving', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-serve-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html>');
  const srv = await startServer({ dist: dir, port: PORT, headersFile: HEADERS_FILE });
  try {
    const bad = await fetch(`${BASE}/%E0%A4%A`, { headers: UA });
    assert.equal(bad.status, 400);
    assert.equal((await fetch(`${BASE}/missing.js`, { headers: UA })).status, 404);
    assert.equal((await fetch(`${BASE}/index.html`, { headers: UA })).status, 200);
  } finally {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- served over HTTP ----
test('served: real dist files carry exactly the _headers headers and no CSP', { skip: distReason }, async () => {
  const js = readdirSync(join(DIST, 'assets')).find((f) => /^main-.*\.js$/.test(f));
  assert.ok(js, 'no main-*.js in dist-site/assets');
  assert.equal(readFileSync(join(DIST, '_headers'), 'utf8'), readFileSync(HEADERS_FILE, 'utf8'), 'the build did not copy public/_headers to the dist root');
  const srv = await startServer({ dist: DIST, port: PORT });
  try {
    const rIndex = await fetch(`${BASE}/index.html`, { headers: UA });
  assert.equal(rIndex.status, 200);
  assert.equal(rIndex.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(rIndex.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(rIndex.headers.get('cache-control'), null);
  assert.equal(rIndex.headers.get('content-security-policy'), null);
  const rJs = await fetch(`${BASE}/assets/${js}`, { headers: UA });
  assert.equal(rJs.headers.get('cache-control'), IMMUTABLE);
  assert.equal(rJs.headers.get('x-content-type-options'), 'nosniff');
  assert.match(rJs.headers.get('content-type'), /^text\/javascript/);
  assert.equal(rJs.headers.get('content-security-policy'), null);
  } finally {
    await srv.close();
  }
});

test('served: a .wasm answers application/wasm only because of the rule (other files keep their own type)', async () => {
  // A throwaway dist holding one fake wasm and a copy of the real _headers, served on the same port once the first server is closed.
  const dir = mkdtempSync(join(tmpdir(), 'e2e-wasm-'));
  try {
    mkdirSync(join(dir, 'assets'), { recursive: true });
    mkdirSync(join(dir, 'data', 'demo'), { recursive: true });
    writeFileSync(join(dir, 'assets', 'relate_wasm_bg-AbC123.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
    writeFileSync(join(dir, 'data', 'demo', 'store-0123456789ab.jsonl.gz'), 'x');
    writeFileSync(join(dir, 'data', 'demo', 'tab-store.json'), '{}');
    const tmp = await startServer({ dist: dir, port: PORT, headersFile: HEADERS_FILE });
    try {
      const w = await fetch(`${BASE}/assets/relate_wasm_bg-AbC123.wasm`, { headers: UA });
      assert.equal(w.headers.get('content-type'), 'application/wasm');
      assert.equal(w.headers.get('cache-control'), IMMUTABLE);
      assert.equal(w.headers.get('x-content-type-options'), 'nosniff');
      const s = await fetch(`${BASE}/data/demo/store-0123456789ab.jsonl.gz`, { headers: UA });
      assert.equal(s.headers.get('cache-control'), IMMUTABLE);
      const t = await fetch(`${BASE}/data/demo/tab-store.json`, { headers: UA });
      assert.equal(t.headers.get('cache-control'), 'no-cache');
    } finally {
      await tmp.close();
    }
    // with no rules the same file would not be application/wasm (the server's own default is octet-stream)
    const bare = join(dir, 'none.txt');
    writeFileSync(bare, '# no rules\n');
    const noRules = await startServer({ dist: dir, port: PORT, headersFile: bare });
    try {
      const w = await fetch(`${BASE}/assets/relate_wasm_bg-AbC123.wasm`, { headers: UA });
      assert.equal(w.headers.get('content-type'), 'application/octet-stream');
    } finally {
      await noRules.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- real Chromium ----
test('browser: Landing fetches no .wasm, no worker and no pack', { skip: distReason || chromiumReason }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0' });
    const page = await ctx.newPage();
    const requested = [];
    const workers = [];
    const responses = [];
    page.on('request', (r) => requested.push(r.url()));
    page.on('worker', (w) => workers.push(w.url()));
    page.on('response', (r) => responses.push({ url: r.url(), headers: r.headers(), status: r.status() }));
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('root')?.children.length > 0);
    await page.waitForTimeout(1500); // an idle-callback start would fire within this window
    const resources = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name));
    assert.ok(resources.length > 2, 'resource timing saw almost nothing; the page did not really load');
    const bad = /\.wasm(\?|$)|worker|store-[0-9a-f]+\.jsonl|tab-store|pack-/i;
    assert.deepEqual(resources.filter((u) => bad.test(new URL(u).pathname)), [], 'resource timing');
    assert.deepEqual(requested.filter((u) => bad.test(new URL(u).pathname)), [], 'requests');
    assert.deepEqual(workers, [], 'workers');
    // the headers served to the browser are the _headers headers
    const main = responses.find((r) => /\/assets\/main-[^/]+\.js$/.test(r.url));
    assert.ok(main, 'main js response not seen');
    assert.equal(main.headers['cache-control'], IMMUTABLE);
    assert.equal(main.headers['x-content-type-options'], 'nosniff');
    assert.equal(main.headers['referrer-policy'], 'no-referrer');
    assert.equal(main.headers['content-security-policy'], undefined);
    assert.ok(responses.every((r) => r.status < 400 || /favicon/.test(r.url)), `a response failed: ${JSON.stringify(responses.filter((r) => r.status >= 400))}`);
    console.log(`e2e browser: ${resources.length} resources on Landing, 0 wasm, 0 worker, 0 pack`);
  } finally {
    await browser.close();
    await server.close();
  }
});

// HOME-FIX-3 round 2: the credits-card logo is a mask box with no intrinsic size; it was 0 x 0 (invisible) in both themes. Real layout only: jsdom cannot see this.
test('browser: the credits-card Relate logo has a non-zero box in light and dark at 1440 and 390', { skip: distReason || chromiumReason }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox'] });
  try {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0', viewport: { width, height } });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      await page.waitForSelector('.landing-t1-logo', { state: 'attached' });
      for (const theme of ['light', 'dark']) {
        if (theme === 'dark') {
          if (width < 600) await page.click("button[aria-label='Menu']");
          await page.click("button[aria-label='Dark theme']");
          await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        }
        const box = await page.locator('.landing-t1-logo').boundingBox();
        assert.ok(box && box.width > 0 && box.height > 0, `${theme} ${width}: logo box ${JSON.stringify(box)}`);
        const card = await page.locator('.landing-t1[data-credit="relate"]').boundingBox();
        assert.ok(box.width <= card.width, `${theme} ${width}: logo ${box.width} wider than its card ${card.width}`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
});
