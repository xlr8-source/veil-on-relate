// E2E for "Upload your .rl file" on Explore (17c part 2). Run with: node --test e2e/open-data.spec.mjs   (after the site build: dist-site)
//   VEIL_CHROMIUM=<path to a chromium binary>   needed; without it the browser test skips and prints why
//   VEIL_E2E_PORT=<port>   optional; default 4955 (this lane may use 4955 to 4958)
//   VEIL_E2E_SHOTS=<folder>   optional: stills of the button, the filename button and the error (1440 and 390, light and dark)
//   RELATE_CLI=<path>   the Relate CLI used by `make pack` and for the expected figures (default: relate on PATH)
// The packs are made here: the small valid file (tests/fixtures/byod/small.rl) through `make pack`, and refused files built from it.
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const REPO = resolve(WEB, '..');
const DIST = join(WEB, 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 4955);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error(`VEIL_E2E_PORT must be a port from 1024 to 65534 (got ${process.env.VEIL_E2E_PORT})`);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.VEIL_E2E_SHOTS || null;
const CLI = process.env.RELATE_CLI || 'relate';
const ENV = { ...process.env, RELATE_TELEMETRY: 'off', DO_NOT_TRACK: '1' };
const SMALL = join(REPO, 'tests', 'fixtures', 'byod', 'small.rl');

const distReason = existsSync(join(DIST, 'index.html')) ? false : 'dist-site is not built; build it first';
const chromiumReason = process.env.VEIL_CHROMIUM ? (existsSync(process.env.VEIL_CHROMIUM) ? false : `VEIL_CHROMIUM points at a missing file: ${process.env.VEIL_CHROMIUM}`) : 'VEIL_CHROMIUM is not set, so the browser check is skipped';
if (chromiumReason) console.log(`e2e skip: ${chromiumReason}`);

const work = mkdtempSync(join(tmpdir(), 'open-data-e2e-'));
after(() => rmSync(work, { recursive: true, force: true }));

// ---- the words the page must show (read from the source, so a changed sentence is a changed test, not a silent drift) ----
const strings = readFileSync(join(WEB, 'src', 'byod', 'strings.ts'), 'utf-8');
const schemaWords = await import(join(WEB, 'src', 'byod', 'schemaCheck.mjs'));
const WORDS = {
  open: /open: '([^']+)'/.exec(strings)[1],
  replace: /replace: '([^']+)'/.exec(strings)[1],
  back: /back: '([^']+)'/.exec(strings)[1],
  notPack: /notPack: '([^']+)'/.exec(strings)[1],
  bomb: 'That file unpacks to more than 8 MB, so it was not opened. Make a smaller pack with make pack.',
  tooBig: 'That file is over 2 MB. Make a smaller pack with make pack.',
};

// ---- the packs ----
function cliRows(q) {
  return execFileSync(CLI, ['query', '--database', SMALL, '--read-only', '--jsonl', q], { env: ENV, encoding: 'utf-8' }).trim().split('\n').map((l) => JSON.parse(l));
}
function makePack() {
  const dir = join(work, 'packs');
  execFileSync('make', ['-s', 'pack', `DB=${SMALL}`, `PACK_DIR=${dir}`], { cwd: REPO, env: ENV, encoding: 'utf-8' });
  const name = readdirSync(dir).find((f) => /^store-[0-9a-f]{12}\.jsonl\.gz$/.test(f));
  assert.ok(name, 'make pack wrote no pack file');
  return join(dir, name);
}
const mapLines = (gz, edit) => gzipSync(Buffer.from(gunzipSync(readFileSync(gz)).toString('utf-8').split('\n').filter(Boolean).map((l) => JSON.stringify(edit(JSON.parse(l)))).join('\n') + '\n'), { level: 9 });

async function launch() {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  return chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
}

test('Explore: Upload your .rl file loads the small file, refuses the bad ones, keeps the demo, and Back to the demo needs no rebuild', { skip: distReason || chromiumReason, timeout: 420_000 }, async () => {
  // expected figures: the CLI on the same .rl
  const byLabel = Object.fromEntries(cliRows('MATCH (n) RETURN labels(n)[0] AS l, count(*) AS c ORDER BY l').map((r) => [r.l, r.c]));
  const byType = Object.fromEntries(cliRows('MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS c ORDER BY t').map((r) => [r.t, r.c]));
  assert.deepEqual([byLabel.Company, byLabel.Entity, byLabel.Person], [34, 5, 6]);
  assert.equal(Object.values(byType).reduce((a, b) => a + b, 0), 41);
  const good = makePack();
  const second = join(work, 'second.jsonl.gz');
  writeFileSync(second, mapLines(good, ([label, row]) => [label, label === 'Meta' ? { ...row, snapshot_name: 'second-file' } : row]));
  const wrongSchema = join(work, 'wrong-schema.jsonl.gz');
  writeFileSync(wrongSchema, mapLines(good, ([label, row]) => { if (label === 'Company') { const { name: _n, ...rest } = row; return [label, rest]; } return [label, row]; }));
  const notAPack = join(work, 'notes.txt');
  writeFileSync(notAPack, 'these are only my notes\n');
  const bomb = join(work, 'bomb.jsonl.gz');
  writeFileSync(bomb, gzipSync(Buffer.alloc(9 * 1024 * 1024, 0x20), { level: 9 }));
  assert.ok(readFileSync(bomb).length < 2 * 1024 * 1024, 'the bomb must be small enough to pass the size cap');
  const big = join(work, 'big.jsonl.gz');
  writeFileSync(big, Buffer.concat([Buffer.from([0x1f, 0x8b, 0x08]), Buffer.alloc(3 * 1024 * 1024, 7)]));

  const server = await startServer({ dist: DIST, port: PORT });
  let browser;
  const foreign = [];
  try {
    browser = await launch();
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
          this.addEventListener('message', ({ data }) => { if (data.op === 'ready') proof.ready.push({ key: data.store.key, mode: data.store.mode, counts: data.store.counts, ms: data.ms }); });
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
    // OWNER-963 (owner #963): the store line over the graph is gone; the same facts (name, figures, Relate's read time) are in the box behind the "?" button next to Save case
    const facts = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-facts]')].map((e) => [e.getAttribute('data-facts'), e.textContent.trim()])));
    const storeLine = async () => { const f = await facts(); return [f.name, f.companies, f.people, f.entities, f.links, f.read].join(' | '); };
    const counted = async () => { const f = await facts(); return /\d\sms$/.test(f.read ?? '') ? f : null; };
    const proof = () => page.evaluate(() => globalThis.__proof);
    const waitFor = async (what, fn, ms = 120_000) => {
      const t0 = Date.now();
      for (;;) {
        const v = await fn();
        if (v) return v;
        if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
        await page.waitForTimeout(250);
      }
    };
    // the page holds no file field: the button (or Replace file) makes one, and the browser says so with a file chooser
    const pick = async (file, control = 'open-data') => {
      if (control === 'replace-file') await page.locator('[data-control="file-menu"]').click();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator(`[data-control="${control}"]`).first().click()]);
      await chooser.setFiles(file);
    };
    const alertText = async () => (await page.locator('[data-byod="error"]').first().textContent({ timeout: 60_000 }))?.trim();
    const shot = async (name) => {
      if (!SHOTS) return;
      mkdirSync(SHOTS, { recursive: true });
      for (const scheme of ['light', 'dark']) {
        // the real theme switch, at the wide size (on a phone it lives in the menu); the choice stays when the window narrows
        await page.setViewportSize({ width: 1440, height: 900 });
        if ((await page.evaluate(() => document.documentElement.dataset.theme || 'light')) !== scheme) await page.getByRole('button', { name: /theme/i }).first().click();
        for (const [w, h] of [[1440, 900], [390, 844]]) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(600);
          await page.screenshot({ path: join(SHOTS, `${name}-${w}-${scheme}.png`) });
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      if ((await page.evaluate(() => document.documentElement.dataset.theme || 'light')) !== 'light') await page.getByRole('button', { name: /theme/i }).first().click();
    };

    // 1. the demo is up: Relate ready on the demo store, the button and its one plain line are there
    const demoReady = await waitFor('the demo store', async () => (await proof()).ready[0]);
    // The read time first says "Not counted yet", and Relate's own figure ("N ms") replaces it once Relate has read the store (a few hundred ms after ready, longer under load).
    // That swap is the demo's own first count, not a reaction to a refused file, so the facts the refusals are held to are the counted ones: taken earlier, a swap landing after
    // the first refusal read as "the facts changed" (COMBINED-FIX3-1203).
    await waitFor('the demo facts counted by Relate', counted);
    const demoLine = await storeLine();
    const demoFacts = await facts();
    assert.equal(demoFacts.name, 'relate-demo.rl');
    assert.equal(await page.locator('[data-facts="fictional"]').count(), 1, 'the demo is said to be fictional, in the box');
    assert.equal(await page.locator('[data-control="open-data"]').first().textContent(), WORDS.open);
    assert.equal((await page.locator('[data-facts="privacy"]').first().textContent())?.trim(), 'Read in this tab. Nothing leaves this machine.');
    assert.equal(await page.locator('[data-byod="privacy"]').count(), 0, 'no privacy line beside the button any more');
    assert.equal(await page.locator('[data-control="file-menu"]').count(), 0);
    await waitFor('the first picture', async () => /^Ownership graph: [\d,]+ of /.test((await page.locator('[data-testid="graph-stage"]').first().getAttribute('aria-label')) ?? ''));
    await shot('01-button');

    // 2. the refused files: a plain message each, and the demo is untouched
    const noChange = async (what) => {
      assert.equal(await storeLine(), demoLine, `${what}: the facts changed`);
      assert.equal((await proof()).ready.length, 1, `${what}: a second worker became ready`);
      assert.equal((await proof()).inits.length, 1, `${what}: a second worker was started`);
      assert.equal(await page.locator('[data-control="file-menu"]').count(), 0, `${what}: the page says a file is loaded`);
    };
    await pick(notAPack);
    assert.equal(await alertText(), WORDS.notPack);
    await noChange('wrong format');
    await shot('02-error');
    await pick(bomb);
    await waitFor('the bomb message', async () => (await alertText()) === WORDS.bomb);
    await noChange('bomb');
    await pick(big);
    await waitFor('the size message', async () => (await alertText()) === WORDS.tooBig);
    await noChange('too big');
    await pick(wrongSchema);
    await waitFor('the schema message', async () => (await alertText()) === schemaWords.SCHEMA_WORDS.noProperty('Company', 'nodes', 'name'));
    await noChange('wrong schema');
    for (const t of await page.locator('[data-byod="error"]').allTextContents()) assert.doesNotMatch(t, /\bat \S+ \(|stack|TypeError|Error:/, 'the error shows a stack or an error name');

    // 3. the good file: that file's figures, from a worker that read it through a blob URL of the page
    await pick(good);
    const nameText = await waitFor('the filename button', async () => (await page.locator('[data-control="file-menu"]').first().textContent({ timeout: 1000 }).catch(() => null)));
    assert.equal(nameText.trim(), `${good.split('/').at(-1)}`);
    const p1 = await waitFor('the file store ready', async () => { const p = await proof(); return p.ready.length >= 2 ? p : null; });
    const loaded = p1.ready[1];
    assert.deepEqual(loaded.counts.nodes, { Company: byLabel.Company, Entity: byLabel.Entity, Person: byLabel.Person });
    assert.deepEqual(loaded.counts.rels, { CONTROLS: byType.CONTROLS, MAYBE_SAME: byType.MAYBE_SAME, OFFICER_OF: byType.OFFICER_OF });
    assert.match(p1.inits[1], new RegExp(`^blob:${BASE.replace(/[.]/g, '\\.')}/[0-9a-f-]{36}#store-[0-9a-f]{12}\\.jsonl\\.gz$`));
    assert.notEqual(loaded.key, demoReady.key, 'the file store shares the demo store key');
    const fileFacts = await waitFor('the facts of the file', async () => { const f = await facts(); return f.name && f.name !== demoFacts.name ? f : null; });
    const num = (t) => Number(t.replace(/,/g, ''));
    assert.equal(fileFacts.name, good.split('/').at(-1));
    assert.deepEqual([num(fileFacts.companies), num(fileFacts.people), num(fileFacts.entities), num(fileFacts.links)], [byLabel.Company, byLabel.Person, byLabel.Entity, byType.CONTROLS], 'the facts are the file\'s own figures');
    assert.equal(await page.locator('[data-facts="fictional"]').count(), 0, 'the fictional-data tag is the demo\'s: a file of the visitor has none');
    assert.equal(await page.locator('[data-data-label="tag"]').count(), 0);
    await waitFor('the picture of the file', async () => new RegExp(`^Ownership graph: [\\d,]+ of ${byLabel.Company + byLabel.Entity + byLabel.Person}\\b`).test((await page.locator('[data-testid="graph-stage"]').first().getAttribute('aria-label')) ?? ''));
    await page.locator('[data-control="file-menu"]').click();
    assert.equal(await page.locator('[data-control="replace-file"]').first().textContent(), WORDS.replace);
    assert.equal(await page.locator('[data-control="back-to-demo"]').first().textContent(), WORDS.back);
    assert.equal(await page.locator('[data-control="open-data"]').count(), 0);
    await page.keyboard.press('Escape');
    // the footer and the phone sheet say Your file, not Fictional data, while the file is open (17c-P2 A)
    const fileName = good.split('/').at(-1);
    const dataLine = `Your file: ${fileName}. Read in this tab; nothing leaves this machine.`;
    assert.equal((await page.locator('[data-footer="data-label"]').first().textContent())?.trim(), dataLine);
    await shot('03-loaded');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.sheet-opener').first().click();
    // OWNER-963: the phone sheet no longer carries a data label of its own; the file's facts are behind the "?" button in the sheet bar, and the box fits the phone
    assert.equal(await page.locator('.sheet-data-label').count(), 0, 'no data label line in the phone sheet');
    await page.locator('.sheet-bar [data-control="data-facts"]').click();
    const box = await page.locator('.sheet-bar [data-facts="popover"]').evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, fits: el.scrollWidth <= el.clientWidth, vw: innerWidth, name: el.querySelector('[data-facts="name"]').textContent.trim() }; });
    assert.ok(box.left >= 0 && box.right <= box.vw, `the facts box sits inside the 390 px window (${box.left}..${box.right})`);
    assert.equal(box.fits, true, 'the facts box has no sideways overflow');
    assert.equal(box.name, fileName);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, '03-loaded-390-sheet-facts.png') });
    await page.keyboard.press('Escape');
    await page.locator('[data-sheet="close"]').first().click();
    await page.setViewportSize({ width: 1440, height: 900 });

    // 4. Replace file: another file takes its place, the name follows
    await pick(second, 'replace-file');
    await waitFor('the second name', async () => ((await page.locator('[data-control="file-menu"]').first().textContent())?.includes('second.jsonl.gz') ? true : null));
    assert.equal((await proof()).ready.length, 3);

    // 5. a refused replacement keeps the loaded file
    await pick(notAPack, 'replace-file');
    assert.equal(await alertText(), WORDS.notPack);
    assert.match((await page.locator('[data-control="file-menu"]').first().textContent()) ?? '', /second\.jsonl\.gz/);

    // 6. Back to the demo: the demo store is opened from its cache (same key, no fetch, no build), its figures are back
    await page.locator('[data-control="file-menu"]').click();
    await page.locator('[data-control="back-to-demo"]').first().click();
    const p2 = await waitFor('the demo ready again', async () => { const p = await proof(); return p.ready.length >= 4 ? p : null; });
    const back = p2.ready[3];
    assert.equal(back.key, demoReady.key, 'the demo store key changed');
    assert.equal(back.mode, 'ro_cached');
    assert.deepEqual([back.ms.fetch, back.ms.build], [null, null], 'the demo store was fetched or rebuilt');
    assert.deepEqual(back.counts, demoReady.counts);
    // the line ends with Relate's engine ms for the counts it has just read, and the demo's counts are read again, so the ms differ: the figures are what must be back
    const figures = (line) => line.replace(/ \| [^|]*ms$/, '');
    await waitFor('the demo facts again', async () => { const l = await storeLine(); return figures(l) === figures(demoLine) && (await counted()) ? true : null; });
    assert.equal(await page.locator('[data-control="file-menu"]').count(), 0);
    assert.equal(await page.locator('[data-control="open-data"]').count(), 1);
    assert.equal(await page.locator('[data-facts="fictional"]').count(), 1, 'the demo is said to be fictional again, in the box');
    assert.equal(await page.locator('[data-data-label="tag"]').count(), 0, 'and nothing says so over the graph');
    assert.match((await page.locator('[data-footer="data-label"]').first().textContent()) ?? '', /^Fictional data: /);
    assert.deepEqual(errors, [], `page errors: ${errors}`);
    assert.deepEqual(foreign, [], `requests left 127.0.0.1: ${foreign}`);
  } finally {
    await browser?.close();
    await server.close();
  }
});
