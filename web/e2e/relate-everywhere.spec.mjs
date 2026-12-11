// R1 (R1-DESIGN-1202 sec 7): one headless check that every surface which says Relate shows proof of it. Run after `npm run build:site`:
//   VEIL_CHROMIUM=<chromium binary> node --test e2e/relate-everywhere.spec.mjs
//   VEIL_E2E_PORT=<port>   optional; default 4976
// On a fresh dist-site, once Relate is ready in the tab, each surface shows an element with data-relate-run and a whole-number data-relate-ms.
// Rows so far: Explore counts (S2, now the "Read time" row of the facts box behind the "?" button next to Save case; OWNER-963 removed the strip over the graph and the picture's
// read line, so graph_projection has no element any more), the pinned card's company_control (S7, after a company is pinned by a saved case), Home owners (S6) and Ask live-top-owners (S9).
// Fallback: with Worker removed by an init script Relate cannot start, so nothing carries data-relate-ms and each surface keeps its snapshot words.
// The user agent is plain Mozilla/5.0; every request outside 127.0.0.1:<port> is aborted and fails the test.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, '..', 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 4976);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error('VEIL_E2E_PORT must be a port from 1024 to 65534');
const ORIGIN = `http://127.0.0.1:${PORT}`;
const reason = !existsSync(join(DIST, 'index.html')) ? 'dist-site is not built; run npm run build:site first'
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

let shared = null;
async function env() {
  if (shared) return shared;
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), startServer({ dist: DIST, port: PORT })]);
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    shared = { server, browser };
    return shared;
  } catch (e) { await server.close(); throw e; }
}
after(async () => { if (shared) { await shared.browser.close(); await shared.server.close(); } });

async function explore({ noWorker = false, width = 1440, hash = '#/explore' } = {}) {
  const { browser } = await env();
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0', viewport: { width, height: 900 } });
  const foreign = [];
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1' && u.port === String(PORT)) return route.continue();
    foreign.push(u.href);
    return route.abort();
  });
  if (noWorker) await ctx.addInitScript(() => { delete globalThis.Worker; });
  const page = await ctx.newPage();
  await page.goto(`${ORIGIN}/${hash}`, { waitUntil: 'load' });
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ state: 'visible', timeout: 60_000 });
  return { ctx, page, foreign };
}
const proof = (page, run) => page.evaluate((r) => {
  const el = document.querySelector(`[data-relate-run="${r}"]`);
  return el ? { ms: el.getAttribute('data-relate-ms'), text: el.textContent.replace(/\s+/g, ' ').trim() } : null;
}, run);

test('Explore: the facts box (counts) carries Relate proof once Relate is ready, and nothing says graph_projection any more', { skip: reason || false, timeout: 180_000 }, async () => {
  const { ctx, page, foreign } = await explore();
  try {
    await page.waitForSelector('[data-relate-run="counts"]', { state: 'attached', timeout: 120_000 });
    const got = await proof(page, 'counts');
    assert.ok(got, 'counts');
    assert.match(got.ms ?? '', /^\d+$/, 'counts: data-relate-ms is a whole number');
    assert.match(got.text, /^(<1|\d[\d,]*)\sms$/, 'counts: the read time reads "N ms"');
    assert.equal(await page.locator('[data-relate-run="graph_projection"], [data-explore="graph-read"], [data-explore="store"]').count(), 0, 'no strip or read line over the graph');
    // the box says what it holds, once the button is pressed
    await page.locator('[data-control="data-facts"]').click();
    await page.locator('[data-facts="popover"]').waitFor({ state: 'visible' });
    assert.equal((await page.locator('[data-facts="companies"]').textContent()).trim(), '488');
    assert.equal((await page.locator('[data-facts="links"]').textContent()).trim(), '491');
    assert.deepEqual(foreign, []);
  } finally { await ctx.close(); }
});

// S7: a company pinned on the graph (the same card a node click pins) shows what Relate read for it, once Relate is ready.
async function openCompanyCard(page) {
  // OWNER-963: the graph's "Show as a list" button is gone, so the card is pinned the way a saved case pins it: the case address names the company (w.p)
  const text = Buffer.from(JSON.stringify({ v: 1, d: 'demo', w: { s: '1k', p: 'c:ZZ030010' } })).toString('base64url');
  await page.evaluate((t) => { window.location.hash = `#/explore?case=${t}`; }, text);
  const card = page.locator('.node-card-pinned');
  await card.waitFor({ state: 'visible', timeout: 30_000 });
  return card;
}

test('Explore: the pinned company card carries Relate proof (company_control) once Relate is ready', { skip: reason || false, timeout: 180_000 }, async () => {
  const { ctx, page, foreign } = await explore();
  try {
    await page.waitForSelector('[data-relate-run="counts"]', { state: 'attached', timeout: 120_000 });
    const card = await openCompanyCard(page);
    const line = card.locator('[data-relate-run="company_control"]');
    await line.waitFor({ state: 'visible', timeout: 30_000 });
    assert.match(await line.getAttribute('data-relate-ms') ?? '', /^\d+$/, 'data-relate-ms is a whole number');
    assert.match((await line.textContent() ?? '').trim(), /^Read by Relate in your tab, (<1|\d[\d,]*) ms$/);
    assert.deepEqual(foreign, []);
  } finally { await ctx.close(); }
});

test('Explore without a Worker: the pinned company card says nothing about Relate', { skip: reason || false, timeout: 120_000 }, async () => {
  const { ctx, page, foreign } = await explore({ noWorker: true });
  try {
    const card = await openCompanyCard(page);
    await page.waitForTimeout(1500);
    assert.equal(await card.locator('[data-relate-run]').count(), 0, 'no Relate line on the card');
    assert.doesNotMatch(await card.textContent() ?? '', /Relate/);
    assert.deepEqual(foreign, []);
  } finally { await ctx.close(); }
});

// S9: Ask's live example. Once Relate is ready, the chip "Who holds the most companies?" is answered by Relate in the tab: the answer carries
// data-relate-run="live-top-owners", a whole-number data-relate-ms and Relate's ran-by line. With no Worker the page answers it, with no Relate time.
const askLive = async (page) => {
  await page.locator('[data-chat="chip"]', { hasText: 'Who holds the most companies?' }).first().click();
  await page.waitForSelector('[data-chat="turn"][data-role="answer"]', { state: 'attached', timeout: 60_000 });
};
test('Ask: the live example (live-top-owners) carries Relate proof once Relate is ready', { skip: reason || false, timeout: 180_000 }, async () => {
  const { ctx, page, foreign } = await explore();
  try {
    await page.waitForSelector('[data-relate-run="counts"]', { state: 'attached', timeout: 120_000 });
    await askLive(page);
    const got = await proof(page, 'live-top-owners');
    assert.ok(got, 'the answer carries data-relate-run="live-top-owners"');
    assert.match(got.ms ?? '', /^\d+$/, 'data-relate-ms is a whole number');
    assert.match(got.text, /Relate ran this in your browser tab in (<1|\d[\d,]*) ms/);
    assert.deepEqual(foreign, []);
  } finally { await ctx.close(); }
});
test('Ask without a Worker: the live example is answered by the page, with no Relate time', { skip: reason || false, timeout: 120_000 }, async () => {
  const { ctx, page, foreign } = await explore({ noWorker: true });
  try {
    await askLive(page);
    assert.equal(await page.locator('[data-relate-ms]').count(), 0, 'no element carries a Relate time');
    const answer = await page.locator('[data-chat="turn"][data-role="answer"]').first().textContent();
    assert.doesNotMatch(answer ?? '', /Relate ran/);
    assert.deepEqual(foreign, []);
  } finally { await ctx.close(); }
});

// STACK2-FIX1 (review P2-1), after OWNER-963: the head holds the tabs and the Save group (Save case, the "?" button, New case, Saved cases, Upload your .rl file) in Ask with the chat open. The proof
// lines that used to share it are gone (the facts are behind the "?" button), so the buttons must stay whole, inside the head, and apart.
// STACK2 recheck P2-1: the narrow stages too, Ask at 1100 and Trace's report view (the stage at half the window) at 1440.
const HEADS = [
  { width: 1440, mode: 'ai' }, { width: 1366, mode: 'ai' }, { width: 1280, mode: 'ai' }, { width: 1100, mode: 'ai' },
  { width: 1440, mode: 'relate' },
];
for (const { width, mode } of HEADS) {
  const where = mode === 'ai' ? 'Ask with the chat open' : "Trace's report view";
  test(`Explore head at ${width} px in ${where}: the Save group and the toggle stay whole and apart, and no text sits over the graph`, { skip: reason || false, timeout: 180_000 }, async () => {
    const { ctx, page, foreign } = await explore({ width, hash: mode === 'ai' ? '#/explore' : '#/explore?mode=relate' });
    try {
      await page.waitForSelector('[data-control="data-facts"]', { state: 'attached', timeout: 120_000 });
      const got = await page.evaluate(() => {
        const q = (s) => document.querySelector(s);
        const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
        const parts = { tabs: '.explore-tabs', save: '[data-control="save-case"]', facts: '[data-control="data-facts"]', fresh: '[data-control="new-case"]', saved: '[data-control="saved-cases"]', toggle: '[data-control="chat-toggle"]' };
        return {
          mode: q('.explore').getAttribute('data-mode'), chat: q('.explore').getAttribute('data-chat'), report: q('.explore').hasAttribute('data-report-view'), stage: rect(q('.explore-stage-head')),
          parts: Object.fromEntries(Object.entries(parts).map(([k, s]) => [k, q(s) ? rect(q(s)) : null])),
          toggleSize: q(parts.toggle).getBoundingClientRect().width,
          over: document.querySelectorAll('.explore-stage [data-data-label="tag"], .explore-stage [data-explore="store"], .explore-stage .explore-counts, .explore-stage [data-explore="graph-read"]').length,
        };
      });
      assert.equal(got.mode, mode, `${mode} is the open mode`);
      if (mode === 'ai') assert.equal(got.chat, 'open', 'the chat is open');
      else assert.equal(got.report, true, 'Trace opens on its report view');
      assert.equal(got.over, 0, `${width}: no data tag, store line, count chips or read line over the graph`);
      if (mode !== 'ai') delete got.parts.fresh; // New case starts a new chat: it is drawn in Ask only
      for (const [k, r] of Object.entries(got.parts)) {
        assert.ok(r && r.width > 0, `${width}: ${k} is drawn`);
        assert.ok(r.left >= got.stage.left - 0.5 && r.right <= got.stage.right + 0.5, `${width}: ${k} sits inside the head (${r.left}..${r.right} vs ${got.stage.left}..${got.stage.right})`);
      }
      assert.ok(got.toggleSize >= 32 - 0.5, `${width}: the chat toggle keeps its 32 px (${got.toggleSize})`);
      const apart = (a, b) => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
      const names = Object.keys(got.parts).filter((k) => k !== 'tabs');
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) assert.ok(apart(got.parts[names[i]], got.parts[names[j]]), `${width}: ${names[i]} and ${names[j]} do not overlap`);
      assert.deepEqual(foreign, []);
    } finally { await ctx.close(); }
  });
}

// R1 S6: Home plays the worked example recorded on the demo store, starts Relate only once the example is scrolled into view, runs the owners
// query there, and hands the running Relate to Explore in the same document.
async function home({ noWorker = false } = {}) {
  const { browser } = await env();
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0', viewport: { width: 1440, height: 900 } });
  const foreign = [];
  const workers = [];
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1' && u.port === String(PORT)) return route.continue();
    foreign.push(u.href);
    return route.abort();
  });
  if (noWorker) await ctx.addInitScript(() => { delete globalThis.Worker; });
  const page = await ctx.newPage();
  page.on('worker', (w) => workers.push(w.url()));
  await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
  await page.locator('[data-diagram-label]').first().waitFor({ state: 'attached', timeout: 60_000 });
  return { ctx, page, foreign, workers };
}
const intoView = (page) => page.evaluate(() => document.querySelector('[data-steps="first"]').scrollIntoView({ block: 'center' }));
const RECORDED = 'A recorded result of this query. make verify runs it in the terminal.';

test('Home: the worked example runs on Relate once scrolled into view (owners), and Explore then finds Relate ready', { skip: reason || false, timeout: 240_000 }, async () => {
  const { ctx, page, foreign, workers } = await home();
  try {
    await page.waitForTimeout(1500); // an idle-callback start would fire within this window
    assert.equal(await proof(page, 'owners'), null, 'no Relate proof before the example is in view');
    assert.equal(workers.length, 0, 'Relate does not start before the example is in view');
    assert.equal((await page.locator('[data-diagram-label]').first().textContent()).trim(), RECORDED);
    assert.match(await page.locator('[data-step="ask"]').first().textContent(), /Who controls Brindle Property Ltd\?/);
    await intoView(page);
    await page.waitForSelector('[data-relate-run="owners"]', { state: 'attached', timeout: 180_000 });
    const got = await proof(page, 'owners');
    assert.match(got.ms ?? '', /^\d+$/, 'owners: data-relate-ms is a whole number');
    assert.match(got.text, /^Relate ran this query in your tab: 2 paths, (<1|\d[\d,]*) ms\.$/);
    assert.match(await page.locator('[data-fact="counts"]').first().textContent(), /488 companies, 491 control links/);
    await page.evaluate(() => { window.location.hash = '#/explore'; });
    await page.waitForSelector('[data-relate-run="counts"]', { state: 'attached', timeout: 60_000 });
    assert.equal(workers.length, 1, 'Explore reuses the Relate that Home started');
    assert.deepEqual(foreign, []);
  } finally { await ctx.close(); }
});

test('Home without a Worker: scrolled into view, no Relate proof, and the label keeps saying recorded', { skip: reason || false, timeout: 120_000 }, async () => {
  const { ctx, page, foreign } = await home({ noWorker: true });
  try {
    await intoView(page);
    await page.waitForTimeout(3000);
    assert.equal(await page.locator('[data-relate-ms]').count(), 0, 'no element carries a Relate time');
    const label = (await page.locator('[data-diagram-label]').first().textContent()).trim();
    assert.ok(label === RECORDED || label === 'A recorded result of this query. Relate is starting in your tab.', label);
    assert.doesNotMatch(await page.locator('main').first().textContent(), /Relate ran/);
    assert.deepEqual(foreign, []);
  } finally { await ctx.close(); }
});

test('Explore without a Worker: no Relate proof anywhere, and the facts box counts from the snapshot with no read time', { skip: reason || false, timeout: 120_000 }, async () => {
  const { ctx, page, foreign } = await explore({ noWorker: true });
  try {
    await page.waitForSelector('[data-control="data-facts"]', { state: 'attached', timeout: 30_000 });
    await page.waitForTimeout(3000);
    assert.equal(await page.locator('[data-relate-ms]').count(), 0, 'no element carries a Relate time');
    await page.locator('[data-control="data-facts"]').click();
    await page.locator('[data-facts="popover"]').waitFor({ state: 'visible' });
    assert.equal((await page.locator('[data-facts="companies"]').textContent()).trim(), '488');
    assert.equal((await page.locator('[data-facts="links"]').textContent()).trim(), '491');
    assert.equal((await page.locator('[data-facts="read"]').textContent()).trim(), 'Not counted yet', 'no read time without Relate');
    assert.deepEqual(foreign, []);
  } finally { await ctx.close(); }
});
