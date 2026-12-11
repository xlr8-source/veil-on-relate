// E2E for "Upload your .rl file" with a real Relate file (.rl), through the real worker (17c .rl). Run with: node --test e2e/open-rl.spec.mjs   (after the site build: dist-site)
//   VEIL_CHROMIUM=<path to a chromium binary>   needed; without it the browser tests skip and print why
//   VEIL_E2E_PORT=<port>   optional; default 5386 (this lane may use 5386 to 5399; never 5060 or 5061)
//   RELATE_CLI=<path>   the Relate CLI used for the expected figures (default: relate on PATH)
// Fixtures: tests/fixtures/byod (small.rl, wrong-schema.rl, parquet-codec.rl) and the shipped demo database web/public/data/demo/relate-demo.rl.
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const REPO = resolve(WEB, '..');
const DIST = join(WEB, 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 5386);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534 || PORT === 5060 || PORT === 5061) throw new Error(`VEIL_E2E_PORT must be a safe port from 1024 to 65534 (got ${process.env.VEIL_E2E_PORT})`);
const BASE = `http://127.0.0.1:${PORT}`;
const CLI = process.env.RELATE_CLI || 'relate';
const ENV = { ...process.env, RELATE_TELEMETRY: 'off', DO_NOT_TRACK: '1' };
const FIX = join(REPO, 'tests', 'fixtures', 'byod');
const SMALL = join(FIX, 'small.rl');
const WRONG = join(FIX, 'wrong-schema.rl');
const PARQUET = join(FIX, 'parquet-codec.rl');
const DEMO_RL = join(WEB, 'public', 'data', 'demo', 'relate-demo.rl');

const distReason = existsSync(join(DIST, 'index.html')) ? false : 'dist-site is not built; build it first';
const chromiumReason = process.env.VEIL_CHROMIUM ? (existsSync(process.env.VEIL_CHROMIUM) ? false : `VEIL_CHROMIUM points at a missing file: ${process.env.VEIL_CHROMIUM}`) : 'VEIL_CHROMIUM is not set, so the browser check is skipped';
if (chromiumReason) console.log(`e2e skip: ${chromiumReason}`);

// the words the page must show, read from the source so a changed sentence is a changed test
const strings = readFileSync(join(WEB, 'src', 'byod', 'strings.ts'), 'utf-8');
const schemaWords = await import(join(WEB, 'src', 'byod', 'schemaCheck.mjs'));
const CLONE = /CLONE_LINE = '([^']+)'/.exec(strings)[1];
const PARQUET_WORDS = `That file is in the Parquet format the Relate command line saves by default. The tab reads only JSON. Run ${CLONE}, then open out.rl.`;
assert.ok(strings.includes(PARQUET_WORDS.replace(CLONE, '${CLONE_LINE}')), 'the Parquet refusal sentence changed: update this spec');

const cliRows = (db, q) => execFileSync(CLI, ['query', '--database', db, '--read-only', '--jsonl', q], { env: ENV, encoding: 'utf-8' }).trim().split('\n').map((l) => JSON.parse(l));
const figures = (db) => {
  const byLabel = Object.fromEntries(cliRows(db, 'MATCH (n) RETURN labels(n)[0] AS l, count(*) AS c ORDER BY l').map((r) => [r.l, r.c]));
  const byType = Object.fromEntries(cliRows(db, 'MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS c ORDER BY t').map((r) => [r.t, r.c]));
  return { byLabel, byType };
};

async function session() {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const foreign = [];
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0', viewport: { width: 1440, height: 900 } });
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if ((u.hostname === '127.0.0.1' && u.port === String(PORT)) || u.protocol === 'blob:' || u.protocol === 'data:') return route.continue();
    foreign.push(u.href);
    return route.abort();
  });
  await ctx.addInitScript(() => {
    const proof = globalThis.__proof = { ready: [], inits: [] };
    const Native = globalThis.Worker;
    globalThis.Worker = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', ({ data }) => { if (data.op === 'ready') proof.ready.push({ key: data.store.key, mode: data.store.mode, counts: data.store.counts }); });
      }
      postMessage(message, ...rest) {
        if (message.op === 'init') proof.inits.push(message.descriptor.pack.path);
        return super.postMessage(message, ...rest);
      }
    };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/#/explore`, { waitUntil: 'load' });
  const waitFor = async (what, fn, ms = 120_000) => {
    const t0 = Date.now();
    for (;;) {
      const v = await fn();
      if (v) return v;
      if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
      await page.waitForTimeout(250);
    }
  };
  const proof = () => page.evaluate(() => globalThis.__proof);
  const pick = async (file, control = 'open-data') => {
    if (control === 'replace-file') await page.locator('[data-control="file-menu"]').click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator(`[data-control="${control}"]`).first().click()]);
    await chooser.setFiles(file);
  };
  const text = async (sel) => (await page.locator(sel).first().textContent({ timeout: 60_000 }))?.trim();
  // OWNER-963 (owner #963): the store line over the graph is gone; the figures are in the facts box behind the "?" button next to Save case (read from the page, open or not)
  const facts = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-facts]')].map((e) => [e.getAttribute('data-facts'), e.textContent.trim()])));
  const stage = async () => (await page.locator('[data-testid="graph-stage"]').first().getAttribute('aria-label')) ?? '';
  const demo = await waitFor('the demo store', async () => (await proof()).ready[0]);
  await waitFor('the first picture', async () => /^Ownership graph: [\d,]+ of /.test(await stage()));
  const close = async () => { await browser.close(); await server.close(); };
  return { page, errors, foreign, waitFor, proof, pick, text, facts, stage, demo, close };
}

test('Explore: a real .rl file (small.rl) opens in the tab, draws the same graph as the CLI counts, the shipped demo database round trips, and Back to the demo needs no rebuild', { skip: distReason || chromiumReason, timeout: 420_000 }, async () => {
  const small = figures(SMALL);
  assert.deepEqual([small.byLabel.Company, small.byLabel.Entity, small.byLabel.Person, small.byLabel.Meta], [34, 5, 6, 1]);
  const links = Object.values(small.byType).reduce((a, b) => a + b, 0);
  assert.equal(links, 41);
  const s = await session();
  try {
    // small.rl: the worker writes the store from the file and counts it; the page draws the 45 nodes Explore shows (Meta is never drawn: 46 in the store)
    await s.pick(SMALL);
    assert.equal(await s.text('[data-control="file-menu"]'), 'small.rl');
    const p1 = await s.waitFor('the file store ready', async () => { const p = await s.proof(); return p.ready.length >= 2 ? p : null; });
    assert.match(p1.inits[1], new RegExp(`^blob:${BASE.replace(/[.]/g, '\\.')}/[0-9a-f-]{36}#store-[0-9a-f]{12}\\.rl$`));
    assert.equal(p1.ready[1].mode, 'ro_built');
    assert.notEqual(p1.ready[1].key, s.demo.key);
    assert.deepEqual(p1.ready[1].counts.nodes, { Company: 34, Entity: 5, Person: 6 });
    assert.equal(Object.values(p1.ready[1].counts.rels).reduce((a, b) => a + b, 0), links);
    await s.waitFor('the picture of the file', async () => /^Ownership graph: [\d,]+ of 45\b/.test(await s.stage()));
    await s.waitFor('the facts of the file', async () => { const f = await s.facts(); return f.name === 'small.rl' && f.companies === '34' && f.links === String(small.byType.CONTROLS) ? true : null; });
    assert.equal((await s.facts()).fictional, undefined, 'a file of the visitor is not called fictional');

    // a refused replacement keeps the file: Parquet (the command shown as code, copyable) and a file of another schema
    await s.pick(PARQUET, 'replace-file');
    await s.waitFor('the Parquet message', async () => ((await s.text('[data-byod="error"]')) === PARQUET_WORDS ? true : null));
    assert.equal(await s.text('[data-byod="fix-command"]'), CLONE);
    assert.equal(await s.page.locator('[data-control="copy-command"]').count(), 1);
    assert.equal((await s.page.locator('[data-control="copy-command"]').first().boundingBox()).height >= 44, true, 'the Copy button is under 44 px');
    assert.match(await s.text('[data-control="file-menu"]'), /small\.rl/);
    await s.pick(WRONG, 'replace-file');
    await s.waitFor('the wrong-schema message', async () => ((await s.text('[data-byod="error"]')) === schemaWords.SCHEMA_WORDS.noNodes('Company') + ' ' + schemaWords.SCHEMA_WORDS.noNodes('Entity') + ' ' + schemaWords.SCHEMA_WORDS.noNodes('Person') + ' ' + schemaWords.SCHEMA_WORDS.noLinks('CONTROLS') + ' ' + schemaWords.SCHEMA_WORDS.noLinks('OFFICER_OF') ? true : null));
    assert.match(await s.text('[data-control="file-menu"]'), /small\.rl/);

    // ROUND TRIP: our own download opens and gives the demo back; the expected counts are what the Relate CLI reads from that same file (Meta is never drawn)
    const demo = figures(DEMO_RL);
    await s.pick(DEMO_RL, 'replace-file');
    const p2 = await s.waitFor('the demo database as a file', async () => { const p = await s.proof(); return p.ready.length >= 4 ? p : null; });   // ready: demo, small.rl, wrong-schema.rl (opened, then refused by its counts), this file
    const d = p2.ready[3].counts;
    assert.deepEqual(d.nodes, { Company: demo.byLabel.Company, Entity: demo.byLabel.Entity, Person: demo.byLabel.Person });
    assert.equal(demo.byLabel.Meta, 1);
    assert.equal(Object.values(d.rels).reduce((a, b) => a + b, 0), Object.values(demo.byType).reduce((a, b) => a + b, 0));
    // the name changes only once the file's graph is read (loaded.ts openFile publishes name, counts and graph together), so wait for it
    await s.waitFor('the name of the demo file', async () => ((await s.text('[data-control="file-menu"]')) === 'relate-demo.rl' ? true : null));

    // Back to the demo: its own cached store, no fetch, no build
    await s.page.locator('[data-control="file-menu"]').click();
    await s.page.locator('[data-control="back-to-demo"]').first().click();
    const p3 = await s.waitFor('the demo ready again', async () => { const p = await s.proof(); return p.ready.length >= 5 ? p : null; });
    assert.equal(p3.ready[4].key, s.demo.key);
    assert.equal(p3.ready[4].mode, 'ro_cached');
    assert.deepEqual(s.errors, [], `page errors: ${s.errors}`);
    assert.deepEqual(s.foreign, [], `requests left 127.0.0.1: ${s.foreign}`);
  } finally {
    await s.close();
  }
});

test('Explore: a Relate file saved as Parquet (the command line default) is refused in words with the one-line fix, and the demo stays', { skip: distReason || chromiumReason, timeout: 300_000 }, async () => {
  const s = await session();
  try {
    await s.pick(PARQUET);
    await s.waitFor('the Parquet message', async () => ((await s.text('[data-byod="error"]').catch(() => '')) === PARQUET_WORDS ? true : null));
    assert.equal(await s.text('[data-byod="fix-command"]'), CLONE);
    assert.equal(await s.page.locator('[data-control="file-menu"]').count(), 0);
    assert.equal((await s.proof()).inits.length, 1, 'a second worker was started for a file the guard refuses');
    assert.equal(await s.page.locator('[data-control="open-data"]').count(), 1);
    assert.deepEqual(s.errors, [], `page errors: ${s.errors}`);
    assert.deepEqual(s.foreign, [], `requests left 127.0.0.1: ${s.foreign}`);
  } finally {
    await s.close();
  }
});
