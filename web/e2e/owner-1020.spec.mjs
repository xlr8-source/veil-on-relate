// OWNER-1020 (owner #1020): Trace opens on ONE start state, in the demo and on an uploaded file, and its company list fills the pane.
// The start state: the search box, one hint line, and "Browse companies" down to the bottom of the pane. The page size is what the pane's height holds
// (rows are one fixed height), it re-fits when the pane's height changes, and the pager stays at the bottom. Before, the demo opened straight into one company
// (Ostrevan Logistics Ltd) and an uploaded file opened on a list of 8 rows with a big empty area under it.
// OWNER-1024 and OWNER-1026 (owner #1024, #1026) are at the end: every sort of the list in a real browser (the page-height rules hold under each), and the light of a jump in both
// themes, with and without reduced motion.
// OWNER-1038 (owner #1038) is the last test: after an Ask answer, and after a node picked in Ask, a plain switch to Trace shows the start state with no node card over it.
// Also here: the named-company paths still land on their company (a deep link, a saved case, a pick from the list), and a click on a node of the graph moves Trace
// to it (the hint says so, so the spec clicks real nodes: dense ink on the stage, confirmed by the hover card).
// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium (VEIL_E2E_PORT, default 4977).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const SECOND = fileURLToPath(new URL('../../samples/second-demo.rl', import.meta.url));
const DEMO_RL = fileURLToPath(new URL('../public/data/demo/relate-demo.rl', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4977);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const BRINDLE = 'c:ZZ030010';
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

let server;
let browser;
before(async () => {
  if (skip) return;
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  server = await startServer({ dist: DIST, port: PORT });
  browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => { try { await browser?.close(); } finally { await server?.close(); } });

/** A fresh context on a viewport; only the local origin is reachable. The camera hooks tell when the picture is at rest (sigma draws only while something moves). */
async function visit(size, fn, { reducedMotion = 'reduce' } = {}) {
  const phone = size.width < 600;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, reducedMotion, serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
  const foreign = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    foreign.push(url.href);
    return route.abort();
  });
  await context.addInitScript(() => {
    const names = new WeakMap();
    window.__frames = 0;
    const frame = () => { window.__frames++; requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
    const p = WebGL2RenderingContext.prototype;
    const get = p.getUniformLocation, set = p.uniformMatrix3fv;
    p.getUniformLocation = function (program, name) { const loc = get.call(this, program, name); if (loc) names.set(loc, name); return loc; };
    p.uniformMatrix3fv = function (loc, transpose, value) {
      if (names.get(loc) === 'u_matrix') { window.__camera = Array.from(value); window.__cameraAt = performance.now(); window.__cameraFrame = window.__frames; }
      return set.call(this, loc, transpose, value);
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  try {
    await fn(page, { phone });
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only asked for local resources');
  } finally { await context.close(); }
}

const PANE = '#explore-panel-relate';
const report = page => page.locator(`${PANE} [data-report]`);
const browse = page => report(page).getByRole('region', { name: 'Browse companies' });
const searchBox = page => report(page).getByRole('searchbox', { name: 'Find a company, person or holding' });
const rest = page => page.waitForFunction(() => window.__cameraAt !== undefined && performance.now() - window.__cameraAt > 1000 && window.__frames - window.__cameraFrame >= 10, null, { timeout: 120_000, polling: 100 });

/** Trace on the demo, opened by its plain address (no subject). On a phone the sheet is opened first. */
async function openDemoTrace(page, phone, hash = '#/explore?mode=relate') {
  await page.goto(`${ORIGIN}/${hash}`);
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ state: 'visible', timeout: 90_000 });
  await openSheet(page, phone);
}
async function openSheet(page, phone) {
  const opener = page.locator('[data-control="sheet-open"]');
  if (phone && await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  await page.locator(PANE).waitFor({ state: 'visible', timeout: 30_000 });
}
/** Trace on the uploaded second-demo.rl: upload from Ask's view, then the Trace tab. */
async function openFileTrace(page, phone) {
  await page.goto(`${ORIGIN}/#/explore`);
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ state: 'visible', timeout: 90_000 });
  const opener = page.locator('[data-control="sheet-open"]');
  if (phone && await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  const scope = phone ? '[data-sheet="root"] ' : '';
  await page.locator(`${scope}[data-control="save-case"]`).first().waitFor({ state: 'visible', timeout: 30_000 });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator(`${scope}[data-control="open-data"]`).first().click()]);
  await chooser.setFiles(SECOND);
  await page.locator('[data-control="file-menu"]', { hasText: 'second-demo.rl' }).first().waitFor({ timeout: 120_000 });
  const tab = page.getByRole('tab', { name: 'Trace', exact: true });
  // On a 390 px phone with a file open the sheet's bar holds seven controls and the Save case icons lie over the Trace tab (Playwright: "subtree intercepts pointer
  // events"). That is the bar's layout, not Trace's (OWNER-1019's lane): the tab is pressed by its click event, which is what a keyboard press sends too.
  if (phone) await tab.dispatchEvent('click'); else await tab.click();
  await page.locator(PANE).waitFor({ state: 'visible', timeout: 30_000 });
}

/** Where things are, as the reader sees them: the pane (the Trace panel), the list rows, the pager, and whether the report scrolls. */
const layout = page => page.evaluate(PANE_SEL => {
  const pane = document.querySelector(PANE_SEL).getBoundingClientRect();
  const rows = [...document.querySelectorAll(`${PANE_SEL} .report-companies-list li`)].map(li => li.getBoundingClientRect());
  const pagerBox = document.querySelector(`${PANE_SEL} .report-companies-pager`)?.getBoundingClientRect();
  const article = document.querySelector(`${PANE_SEL} [data-report]`);
  const status = document.querySelector(`${PANE_SEL} .report-companies-pager [role="status"]`)?.textContent ?? '';
  return {
    paneTop: pane.top, paneBottom: pane.bottom, vh: innerHeight,
    n: rows.length, firstRowTop: rows[0]?.top ?? null, lastRowBottom: rows.at(-1)?.bottom ?? null, rowHeight: rows[0]?.height ?? null,
    pagerTop: pagerBox?.top ?? null, pagerBottom: pagerBox?.bottom ?? null,
    scrolls: article.scrollHeight - article.clientHeight,
    status, first: document.querySelector(`${PANE_SEL} .report-companies-list li span`)?.textContent ?? '',
    hint: document.querySelector(`${PANE_SEL} [data-report-hint="start"]`)?.innerText ?? '', subject: article.getAttribute('data-subject'),
  };
}, PANE);

/** The start state, once: the search box, the one hint line, the list, and the list and pager down at the bottom of the pane. Returns the layout. */
async function assertStart(page, what, { total } = {}) {
  await browse(page).waitFor({ state: 'visible', timeout: 30_000 });
  await browse(page).locator('.report-companies-list li').first().waitFor({ state: 'visible', timeout: 30_000 });
  await searchBox(page).waitFor({ state: 'visible', timeout: 5_000 });
  // the page size settles on the pane's height: wait until two reads a moment apart agree
  let m = await layout(page);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const next = await layout(page);
    const same = next.n === m.n && next.pagerBottom === m.pagerBottom;
    m = next;
    if (same && i > 1) break;
  }
  assert.equal(m.subject, '', `${what}: the report holds no subject`);
  assert.match(m.hint, /^Search, pick a company below, or (click|tap) a node in the graph\.?$/, `${what}: one hint line`);
  assert.equal(await report(page).locator('[data-report-hint]').count(), 1, `${what}: exactly one hint`);
  assert.equal(await report(page).locator('.report-companies-list').count(), 1, `${what}: one list`);
  assert.match(m.status, total ? new RegExp(`^1–${m.n} of ${total} companies$`) : new RegExp(`^1–${m.n} of [\\d,]+ companies$`), `${what}: the pager counts the rows shown (${m.status})`);
  assert.ok(m.paneBottom <= m.vh + 1, `${what}: the pane ends inside the window (${m.paneBottom} vs ${m.vh})`);
  assert.ok(m.scrolls <= 1, `${what}: the pane does not scroll (${m.scrolls} px over)`);
  const below = m.paneBottom - m.pagerBottom;
  assert.ok(below >= -1 && below <= 24, `${what}: the pager sits within 24 px of the pane's bottom (${below.toFixed(1)} px)`);
  const gap = m.pagerTop - m.lastRowBottom;
  assert.ok(gap >= -1 && gap <= 16, `${what}: the list ends right above the pager, no empty area (${gap.toFixed(1)} px)`);
  assert.ok(m.paneBottom - m.lastRowBottom <= 24 + (m.pagerBottom - m.pagerTop) + 16, `${what}: the list bottom is within 24 px of the pane's bottom, the pager aside`);
  assert.ok(m.n >= 1, `${what}: at least one row (${m.n})`);
  return m;
}

/** The page size follows the pane: a shorter window holds fewer rows, the first company stays first, the window as it was holds the rows it held. */
async function assertResize(page, size, what, drop = 280) {
  const tall = await assertStart(page, `${what}, tall`);
  const shortSize = { width: size.width, height: size.height - drop };
  await page.setViewportSize(shortSize);
  await page.waitForFunction(n => document.querySelectorAll('#explore-panel-relate .report-companies-list li').length !== n, tall.n, { timeout: 15_000 }).catch(() => {});
  const short = await assertStart(page, `${what}, shorter window`);
  assert.ok(short.n < tall.n, `${what}: a shorter window holds fewer rows (${short.n} vs ${tall.n})`);
  assert.equal(short.first, tall.first, `${what}: the first company stays first`);
  await page.setViewportSize(size);
  await page.waitForFunction(n => document.querySelectorAll('#explore-panel-relate .report-companies-list li').length !== n, short.n, { timeout: 15_000 }).catch(() => {});
  const again = await assertStart(page, `${what}, tall again`);
  assert.equal(again.n, tall.n, `${what}: the same window holds the same rows again (${again.n} vs ${tall.n})`);
  console.log(`${what}: ${tall.n} rows at ${size.height} px, ${short.n} rows at ${shortSize.height} px, pager ${((tall.paneBottom - tall.pagerBottom)).toFixed(1)} px from the bottom`);
  return tall;
}

/** Next moves the window of rows, never the pager. */
async function assertNext(page, what) {
  const before = await layout(page);
  await browse(page).getByRole('button', { name: 'Next', exact: true }).click();
  await page.waitForFunction(first => document.querySelector('#explore-panel-relate .report-companies-list li span')?.textContent !== first, before.first, { timeout: 10_000 });
  const after = await layout(page);
  assert.ok(Math.abs(after.pagerBottom - before.pagerBottom) <= 1, `${what}: the pager stays where it was after Next`);
  assert.match(after.status, new RegExp(`^${before.n + 1}–${before.n * 2} of`), `${what}: the second page follows the first (${after.status})`);
  await browse(page).getByRole('button', { name: 'Previous', exact: true }).click();
  await page.waitForFunction(first => document.querySelector('#explore-panel-relate .report-companies-list li span')?.textContent === first, before.first, { timeout: 10_000 });
}

/** The phone's sheet opens at half (about 430 px of pane): the start state already fits it, and a pull of the handle to full gives the list more rows. */
async function phoneSheet(page, what, total) {
  const half = await assertStart(page, `${what} half sheet`, { total });
  assert.equal(await page.locator('[data-sheet="root"]').getAttribute('data-snap'), 'half', `${what}: the sheet opens at half`);
  await page.locator('[data-sheet="handle"]').click();
  await page.locator('[data-sheet="root"][data-snap="full"]').waitFor({ timeout: 10_000 });
  await page.waitForFunction(n => document.querySelectorAll('#explore-panel-relate .report-companies-list li').length > n, half.n, { timeout: 15_000 });
  console.log(`${what}: ${half.n} rows at half, more at full`);
  return half;
}

const SIZES = { desktop: { width: 1440, height: 1080 }, phone: { width: 390, height: 844 } };

test('demo, 1440x1080: Trace opens on the start state and the list fills the pane', { skip, timeout: 300_000 }, async () => {
  await visit(SIZES.desktop, async (page, { phone }) => {
    await openDemoTrace(page, phone);
    const m = await assertResize(page, SIZES.desktop, 'demo 1440');
    assert.ok(m.n > 8, `the list is longer than the old 8 rows (${m.n})`);
    await assertNext(page, 'demo 1440');
  });
});

test('demo, 390 wide: Trace opens on the start state and the list fills the sheet', { skip, timeout: 300_000 }, async () => {
  await visit(SIZES.phone, async (page, { phone }) => {
    await openDemoTrace(page, phone);
    await phoneSheet(page, 'demo 390');
    await assertResize(page, SIZES.phone, 'demo 390 full sheet', 140);
    await assertNext(page, 'demo 390');
  });
});

test('uploaded second-demo.rl, 1440x1080: the same start state, 647 companies', { skip, timeout: 400_000 }, async () => {
  await visit(SIZES.desktop, async (page, { phone }) => {
    await openFileTrace(page, phone);
    const m = await assertResize(page, SIZES.desktop, 'file 1440');
    assert.match(m.status, /of 647 companies$/);
    assert.ok(m.n > 8, `the list is longer than the old 8 rows (${m.n})`);
    await assertNext(page, 'file 1440');
    const first = browse(page).locator('.report-companies-list li button').first();
    const name = await first.locator('span').innerText();
    await first.click();
    await report(page).getByRole('heading', { name, exact: true }).waitFor({ timeout: 30_000 });
    assert.match(await report(page).getAttribute('data-subject'), /^c:/, 'a pick from the file list opens that company');
  });
});

test('uploaded second-demo.rl, 390 wide: the same start state in the sheet', { skip, timeout: 400_000 }, async () => {
  await visit(SIZES.phone, async (page, { phone }) => {
    await openFileTrace(page, phone);
    const half = await phoneSheet(page, 'file 390', '647');
    assert.match(half.status, /of 647 companies$/);
    const m = await assertResize(page, SIZES.phone, 'file 390 full sheet', 140);
    assert.match(m.status, /of 647 companies$/);
    await assertNext(page, 'file 390');
  });
});

test('a named company still opens on its company: a deep link and a saved case', { skip, timeout: 300_000 }, async () => {
  await visit(SIZES.desktop, async (page, { phone }) => {
    // a deep link to a company
    await openDemoTrace(page, phone, `#/explore?mode=relate&subject=${encodeURIComponent(BRINDLE)}`);
    await page.locator(`${PANE} [data-report][data-subject="${BRINDLE}"]`).waitFor({ timeout: 60_000 });
    await report(page).getByRole('heading', { name: 'Brindle Property Ltd', exact: true }).waitFor();
    assert.equal(await browse(page).count(), 0, 'a report on a company shows no start list');
    assert.equal(await report(page).locator('[data-report-hint="start"]').count(), 0, 'and no start hint');
    // a saved case that names the company, opened from its address
    const saved = Buffer.from(JSON.stringify({ v: 1, d: 'demo', t: BRINDLE, w: { s: '1k' } })).toString('base64url');
    await page.goto(`${ORIGIN}/#/explore?mode=relate&case=${saved}`);
    await page.reload();
    await page.locator(`${PANE} [data-report][data-subject="${BRINDLE}"]`).waitFor({ timeout: 60_000 });
    await report(page).getByRole('heading', { name: 'Brindle Property Ltd', exact: true }).waitFor();
  });
});

test('a pick from the start list opens that company, and Back returns to the start state', { skip, timeout: 300_000 }, async () => {
  await visit(SIZES.desktop, async (page, { phone }) => {
    await openDemoTrace(page, phone);
    await assertStart(page, 'demo before a pick');
    const first = browse(page).locator('.report-companies-list li button').first();
    const name = await first.locator('span').innerText();
    await first.click();
    await report(page).getByRole('heading', { name, exact: true }).waitFor({ timeout: 30_000 });
    assert.match(await report(page).getAttribute('data-subject'), /^c:/);
    await report(page).getByRole('button', { name: 'Back to the previous view' }).click();
    await assertStart(page, 'demo after Back');
  });
});

// The steps of .factory/submission/VIDEO-SCRIPT.md that open Trace, in the script's own window (1440 x 900) and its own address.
test('VIDEO-SCRIPT: the steps that open Trace still land on Brindle Property Ltd, and the steps after them still work', { skip, timeout: 400_000 }, async () => {
  await visit({ width: 1440, height: 900 }, async (page, { phone }) => {
    const step = (name) => console.log(`VIDEO-SCRIPT ${name}: pass`);
    // "Before you film" step 5: Window B = the address with the worked example's subject; the line under the search box reads "Relate ran N queries in your browser tab"; press Focus
    await openDemoTrace(page, phone, '#/explore?mode=relate&subject=c%3AZZ030010');
    await page.locator(`${PANE} [data-report][data-subject="${BRINDLE}"]`).waitFor({ timeout: 60_000 });
    await report(page).getByRole('heading', { name: 'Brindle Property Ltd', exact: true }).waitFor();
    await report(page).locator('[data-report-live]').waitFor({ timeout: 120_000 });
    assert.match(await report(page).locator('[data-report-live]').innerText(), /^Relate ran \d+ quer(y|ies) in your browser tab/);
    await page.locator('.gc-seg', { hasText: /^Focus$/ }).click();
    await page.waitForFunction(() => document.querySelector('.gc-seg[aria-checked="true"]')?.textContent === 'Focus');
    assert.equal(await report(page).locator('[data-report-hint="start"]').count(), 0, 'the opened company shows no start hint');
    step('before-film step 5 (address with subject, Relate ran line, Focus)');

    // row 0:36-0:54: header Brindle Property Ltd; the box "Ultimate owner chains" lists both chains; the line "Cypher · 2 rows · Relate ran this in your browser tab in N ms" opens the query
    const chains = report(page).locator('[data-report-section="C4"][data-status="ok"]');
    await chains.waitFor({ timeout: 120_000 });
    assert.equal((await chains.locator('h3').innerText()).trim(), 'Ultimate owner chains');
    const text = (await chains.innerText()).replace(/\s+/g, ' ');
    for (const part of ['Ostrel B.', 'Brindle Group Plc', 'Kesvik C.']) assert.ok(text.includes(part), `the chains box names ${part}: ${text.slice(0, 300)}`);
    const cypher = chains.locator('summary');
    assert.match((await cypher.innerText()).trim(), /^Cypher · 2 rows · Relate ran this in your browser tab in (<1|[\d.]+) ms$/);
    await cypher.click();
    await chains.locator('details[open] pre').first().waitFor();
    step('row 0:36-0:54 (header, chains box, Cypher line opens)');

    // row 0:54-1:07: the Ask tab, the chip "Are there ownership loops anywhere?", the card "Ownership loops in the graph"
    await page.getByRole('tab', { name: 'Ask', exact: true }).click();
    await page.locator('#explore-panel-ai:not([hidden])').waitFor();
    await page.getByRole('button', { name: 'Are there ownership loops anywhere?' }).click();
    await page.locator('#explore-panel-ai').getByText('Ownership loops in the graph').first().waitFor({ timeout: 120_000 });
    step('row 0:54-1:07 (Ask tab, loops chip, loops card)');

    // row 1:19-1:27: Upload your .rl file -> second-demo.rl; the readout; the footer; Back to the demo (the script starts in Window B, which is the Trace window)
    await page.getByRole('tab', { name: 'Trace', exact: true }).click();
    await page.locator(`${PANE} [data-report][data-subject="${BRINDLE}"]`).waitFor({ timeout: 60_000 });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator('[data-control="open-data"]').first().click()]);
    await chooser.setFiles(SECOND);
    await page.locator('[data-control="file-menu"]', { hasText: 'second-demo.rl' }).first().waitFor({ timeout: 120_000 });
    await page.waitForFunction(() => /1,000 of 1,000 nodes shown/.test(document.querySelector('[data-testid="graph-count"]')?.textContent ?? ''), null, { timeout: 120_000 });
    const foot = (await page.locator('[data-footer="data-label"]').first().textContent()) ?? '';
    assert.ok(foot.startsWith('Your file: second-demo.rl. Read in this tab; nothing leaves this machine.'), `the footer names the file: ${foot}`);
    await browse(page).waitFor({ state: 'visible', timeout: 30_000 }); // Trace, on the file: the start state with the file's own list
    assert.match(await browse(page).innerText(), /647/);
    await page.getByRole('button', { name: 'Back to the demo' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-control="file-menu"]'), null, { timeout: 60_000 });
    await page.waitForFunction(() => /800 of 800 nodes shown/.test(document.querySelector('[data-testid="graph-count"]')?.textContent ?? ''), null, { timeout: 120_000 });
    const back = await report(page).getAttribute('data-subject');
    console.log(`VIDEO-SCRIPT after Back to the demo, Trace shows subject ${JSON.stringify(back)}`);
    step('row 1:19-1:27 (upload, readout, footer, Back to the demo)');
  });
});

// ---- a click on a node (the hint: "click a node in the graph") ----
function pngPixels(buf) {
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), channels = buf[25] === 6 ? 4 : 3;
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
      out[row + x] = v & 255;
    }
  }
  return { w, h, channels, pixels: out };
}
async function ink(page, box) {
  const { w, h, channels, pixels } = pngPixels(await page.screenshot({ clip: box }));
  const away = i => Math.abs(pixels[i] - pixels[0]) + Math.abs(pixels[i + 1] - pixels[1]) + Math.abs(pixels[i + 2] - pixels[2]);
  const points = [];
  for (let y = 8; y < h - 8; y += 2) for (let x = 8; x < w - 8; x += 2) if (away((y * w + x) * channels) > 60) points.push({ x: box.x + x, y: box.y + y });
  return points;
}
async function nodePoints(page, box) {
  const clusters = [];
  for (const { x, y } of await ink(page, box)) {
    if (x < box.x + 30 || x > box.x + box.width - 30 || y < box.y + 70 || y > box.y + box.height - 90) continue;
    let c = clusters.find(k => Math.hypot(k.x - x, k.y - y) <= 10);
    if (!c) clusters.push(c = { x, y, n: 0, sx: 0, sy: 0 });
    c.sx += x; c.sy += y; c.n++; c.x = c.sx / c.n; c.y = c.sy / c.n;
  }
  return clusters.sort((a, b) => b.n - a.n);
}
/** In Trace, a click on a node moves the report to it: the report holds a subject. */
const defaultLanded = page => page.waitForFunction(() => !!document.querySelector('#explore-panel-relate [data-report]')?.getAttribute('data-subject'), null, { timeout: 15_000 });
/** Click a real node of the picture (its hover card shows the same words twice) and return the card's title. `landed` waits for what the click does (by default: Trace is on that node). */
async function clickNode(page, wantKind, landed = defaultLanded) {
  await rest(page);
  const box = await page.locator('[data-testid="graph-stage"]').boundingBox();
  const card = page.locator('.node-card-hover');
  const shows = () => card.waitFor({ state: 'visible', timeout: 800 }).then(() => true, () => false);
  const away = async () => { await page.mouse.move(box.x + 12, box.y + box.height - 12); await card.waitFor({ state: 'hidden', timeout: 2_000 }).catch(() => {}); };
  const seen = {};
  for (const { x, y } of (await nodePoints(page, box)).slice(0, 300)) {
    await away();
    await page.mouse.move(x, y);
    if (!await shows()) continue;
    const words = await card.innerText();
    const kind = words.split(',').at(-1).trim();
    seen[kind] = (seen[kind] ?? 0) + 1;
    if (words.startsWith('Protected person') || (wantKind && !wantKind.test(words))) continue;
    await away();
    await page.mouse.move(x, y);
    if (!await shows() || await card.innerText() !== words) continue;
    await page.mouse.click(x, y);
    const title = words.split(',')[0].split('\n')[0].trim();
    await landed(page);
    return { title, words };
  }
  assert.fail(`a node of the picture could be clicked (hover cards seen: ${JSON.stringify(seen)})`);
}

test('demo: a click on a company node and on a person node moves Trace from the start state to it', { skip, timeout: 400_000 }, async () => {
  await visit(SIZES.desktop, async (page, { phone }) => {
    await openDemoTrace(page, phone);
    await assertStart(page, 'demo before a node click');
    const company = await clickNode(page, /compan/i);
    await report(page).getByRole('heading', { name: company.title, exact: true }).waitFor({ timeout: 30_000 });
    assert.match(await report(page).getAttribute('data-kind'), /^(company)$/);
    console.log(`node click (demo): "${company.title}" opened Trace as a company`);
    await report(page).getByRole('button', { name: 'Back to the previous view' }).click();
    await assertStart(page, 'demo after the node click and Back');
    const person = await clickNode(page, /person|officer|agent/i);
    await report(page).getByRole('heading', { name: person.title, exact: true }).waitFor({ timeout: 30_000 });
    console.log(`node click (demo): "${person.title}" opened Trace as ${await report(page).getAttribute('data-kind')}`);
  });
});

test('uploaded file: a click on a node moves Trace from the start state to it', { skip, timeout: 400_000 }, async () => {
  await visit(SIZES.desktop, async (page, { phone }) => {
    await openFileTrace(page, phone);
    await assertStart(page, 'file before a node click', { total: '647' });
    const node = await clickNode(page);
    await report(page).getByRole('heading', { name: node.title, exact: true }).waitFor({ timeout: 30_000 });
    console.log(`node click (file): "${node.title}" opened Trace as ${await report(page).getAttribute('data-kind')}`);
  });
});


// ---- OWNER-1024: every real sort of the list ----
const ALL_SORTS = ['name', 'number', 'sector', 'status', 'country', 'newest', 'oldest', 'flags', 'owners', 'chain'];
const relateNames = (database, text) => execFileSync(process.env.RELATE_CLI || 'relate', ['query', '--database', database, '--read-only', '--jsonl', '--max-rows', '0', text],
  { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } }).split('\n').filter(Boolean).map(line => JSON.parse(line).name);
const picker = page => browse(page).locator('select');
/** The sorts the select offers once Relate has read the file. OWNER-1064: the demo's options are in the select at once, before its values are read, so "read" is waited for by picking the sort of
 * the last read (the nine flags) and waiting for the "Sorting" note to go; then the list is back on the name sort. */
async function sortsReady(page) {
  await page.waitForFunction(() => !!document.querySelector('#explore-panel-relate .report-companies select option[value="flags"]'), null, { timeout: 120_000 });
  await picker(page).selectOption('flags');
  await page.waitForFunction(() => !(document.querySelector('#explore-panel-relate .report-companies-pager [role="status"]')?.textContent ?? '').includes('Sorting'), null, { timeout: 120_000 });
  await picker(page).selectOption('name');
  return picker(page).locator('option').evaluateAll(options => options.map(option => option.value));
}
/** Pick each sort: the page-height rules of OWNER-1020 hold under it, and every row carries its small grey line. */
async function eachSort(page, what, values, total) {
  for (const id of values) {
    await picker(page).selectOption(id);
    await page.waitForFunction(want => document.querySelector('#explore-panel-relate .report-companies select')?.value === want, id);
    const m = await assertStart(page, `${what} sorted by ${id}`, total ? { total } : {});
    assert.equal(await browse(page).locator('.report-companies-list li').evaluateAll(rows => rows.filter(row => !row.querySelector('small')?.textContent).length), 0, `${what}, ${id}: every row shows the value it is sorted on`);
    console.log(`${what}, ${id}: ${m.n} rows, first "${m.first}", grey line "${await browse(page).locator('.report-companies-list li small').first().innerText()}"`);
  }
}

test('OWNER-1024 demo, 1440x1080: every sort is offered, the first rows are what Relate puts first, and the page-height rules hold under each', { skip, timeout: 400_000 }, async () => {
  await visit(SIZES.desktop, async (page, { phone }) => {
    await openDemoTrace(page, phone);
    await assertStart(page, 'demo');
    const values = await sortsReady(page);
    assert.deepEqual(values, ALL_SORTS, 'the demo offers all ten sorts, in the fixed order');
    await eachSort(page, 'demo 1440', values);
    for (const [id, query] of [
      ['newest', 'MATCH (c:Company) RETURN c.name AS name, c.incorporated AS k ORDER BY k DESC, name LIMIT 3'],
      ['owners', 'MATCH (c:Company) OPTIONAL MATCH (h)-[:CONTROLS]->(c) WITH c, count(DISTINCT h) AS k RETURN c.name AS name, k ORDER BY k DESC, name LIMIT 3'],
    ]) {
      await picker(page).selectOption(id);
      await page.waitForFunction(want => document.querySelector('#explore-panel-relate .report-companies-list li span')?.textContent === want, relateNames(DEMO_RL, query)[0]);
      assert.deepEqual(await browse(page).locator('.report-companies-list li span').evaluateAll(spans => spans.slice(0, 3).map(span => span.textContent)), relateNames(DEMO_RL, query), `${id}: the first three are Relate's`);
    }
  });
});

test('OWNER-1024 demo, 390 wide: the longest sort name fits the sheet, and the list still fills it', { skip, timeout: 400_000 }, async () => {
  await visit(SIZES.phone, async (page, { phone }) => {
    await openDemoTrace(page, phone);
    await assertStart(page, 'demo 390');
    await sortsReady(page);
    for (const id of ['owners', 'flags', 'sector']) {
      await picker(page).selectOption(id);
      await assertStart(page, `demo 390 sorted by ${id}`);
      const box = await picker(page).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= SIZES.phone.width, `the Sort by box stays inside the window (${box.x}, ${box.width})`);
      // the title's TEXT (its box is only its grid column, and a nowrap title runs out of it) must end before Sort by starts
      const room = await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('#explore-panel-relate .report-companies h3'));
        return document.querySelector('#explore-panel-relate .report-companies-sort').getBoundingClientRect().left - range.getBoundingClientRect().right;
      });
      assert.ok(room >= -1, `${id}: the title Browse companies and Sort by do not overlap (${room.toFixed(1)} px between them)`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page does not scroll sideways');
    }
  });
});

test('OWNER-1024 uploaded second-demo.rl: every sort but country (all 647 are UK)', { skip, timeout: 400_000 }, async () => {
  await visit(SIZES.desktop, async (page, { phone }) => {
    await openFileTrace(page, phone);
    await assertStart(page, 'file', { total: '647' });
    const values = await sortsReady(page);
    assert.deepEqual(values, ALL_SORTS.filter(id => id !== 'country'), 'no country sort: the file holds one country');
    await eachSort(page, 'file 1440', values, '647');
  });
});

// ---- OWNER-1026: the light of a "Jump to section" pick ----
for (const [reducedMotion, theme] of [['reduce', 'light'], ['reduce', 'dark'], ['no-preference', 'light'], ['no-preference', 'dark']]) {
  test(`OWNER-1026 ${theme} theme, motion ${reducedMotion}: a jump lights its section for a second and focuses its heading; a second pick lights it again`, { skip, timeout: 300_000 }, async () => {
    await visit(SIZES.desktop, async (page, { phone }) => {
      await openDemoTrace(page, phone, `#/explore?mode=relate&subject=${encodeURIComponent(BRINDLE)}`);
      await report(page).getByRole('heading', { name: 'Brindle Property Ltd', exact: true }).waitFor({ timeout: 60_000 });
      await report(page).locator('[data-report-section="C9"]').waitFor({ timeout: 60_000 });
      if (theme === 'dark') await page.locator('[data-control="theme"]').click();
      await page.waitForFunction(want => document.documentElement.dataset['theme'] === want, theme);
      const soft = await page.evaluate(() => { const probe = document.createElement('i'); probe.style.backgroundColor = 'var(--live-soft)'; document.body.append(probe); const c = getComputedStyle(probe).backgroundColor; probe.remove(); return c; });
      // The pick is made from inside the page, and the section is read in the same turn, so no round trip is spent out of the second the light lasts (the box paints the
      // graph in software and is shared); the mouse never moves either (a pointer left over the section would give it its hover tint, the same soft colour).
      const pick = () => page.evaluate(async () => {
        const settle = () => new Promise(done => setTimeout(done, 0));
        const trigger = document.querySelector('#explore-panel-relate [data-report-menu="sections"]');
        if (trigger.getAttribute('aria-expanded') !== 'true') { trigger.click(); await settle(); await settle(); }
        [...document.querySelectorAll('[data-report-menu-list="sections"] button')].find(button => /^Sister companies/.test(button.textContent)).click();
        await settle();
        const el = document.querySelector('#explore-panel-relate [data-report-section="C9"]');
        const style = getComputedStyle(el);
        return { on: el.classList.contains('report-flash'), animation: style.animationName, background: style.backgroundColor, focus: document.activeElement?.tagName + ':' + (document.activeElement?.textContent ?? '') };
      });
      const calm = () => page.locator(`${PANE} [data-report-section="C9"]`).evaluate(el => ({ on: el.classList.contains('report-flash'), background: getComputedStyle(el).backgroundColor }));
      assert.equal((await calm()).on, false, 'not lit before a pick');
      const first = await pick();
      assert.equal(first.on, true, 'lit right after the pick');
      assert.match(first.focus, /^H3:Sister companies/, 'focus is on the section heading');
      // the jump lands the section just under the sticky head, so its heading can be read (the head is taller than the 12rem the sheet assumed)
      await page.waitForFunction(() => document.querySelector('#explore-panel-relate [data-report-section="C9"] h3').getBoundingClientRect().top >= document.querySelector('#explore-panel-relate .report-head').getBoundingClientRect().bottom - 1, null, { timeout: 5_000 });
      assert.notEqual(first.background, 'rgba(0, 0, 0, 0)', 'a background shows');
      const still = reducedMotion === 'reduce';
      if (still) {
        assert.equal(first.animation, 'none', 'no animation under reduced motion');
        assert.equal(first.background, soft, 'the soft accent of this theme, held still');
      } else {
        assert.equal(first.animation, 'report-flash', 'the fade runs');
      }
      const whileLit = await pick(); // a second pick while it is still lit starts the second over
      assert.equal(whileLit.on, true);
      assert.equal(whileLit.animation, still ? 'none' : 'report-flash-again', still ? 'still no animation' : 'the fade starts over under its other name');
      await page.waitForFunction(() => !document.querySelector('#explore-panel-relate [data-report-section="C9"]').classList.contains('report-flash'), null, { timeout: 15_000 });
      assert.equal((await calm()).background, 'rgba(0, 0, 0, 0)', 'the light is gone after the second');
      const again = await pick(); // and a pick after it went off lights it again
      assert.equal(again.on, true, 'a second pick lights it again');
      assert.equal(again.animation, still ? 'none' : 'report-flash');
      console.log(`OWNER-1026 ${theme}/${reducedMotion}: lit ${soft}, animation ${first.animation} then ${whileLit.animation} then ${again.animation}, focus ${first.focus}`);
    }, { reducedMotion });
  });
}

// ---- OWNER-1038 (owner #1038): Trace opens on its start state after an Ask answer too ----
// The owner's words: Trace must open on the company list with the search box in BOTH cases, a fresh open (tests above) and a plain switch from Ask after an answer. A node
// the visitor picked in Ask (its card pinned on the graph) is not Trace's: before this change the card stayed up over Trace's start state, so Trace "opened on a selected node".
// What an explicit action asks for is not touched: a pick from the list, a deep link, a saved case, and a click on a node while Trace is open (tests above) still open that company.
const pinnedCards = page => page.locator('.node-card[data-variant="pinned"]');
const addressHash = page => page.evaluate(() => location.hash);
const askTab = page => page.getByRole('tab', { name: 'Ask', exact: true });
const traceTab = page => page.getByRole('tab', { name: 'Trace', exact: true });
async function switchToTrace(page) {
  await traceTab(page).click();
  await page.locator(PANE).waitFor({ state: 'visible', timeout: 30_000 });
}

test('OWNER-1038 demo: a plain switch from Ask to Trace, after an answer and after a node picked in Ask, opens the start state with no node selected', { skip, timeout: 600_000 }, async () => {
  await visit(SIZES.desktop, async (page) => {
    await page.goto(`${ORIGIN}/#/explore`);
    await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ state: 'visible', timeout: 90_000 });
    await page.locator('#explore-panel-ai:not([hidden])').waitFor();
    // An Ask answer that lights the graph: the worked example about Brindle Property Ltd (its chain runs through Ostrel B.)
    await page.getByRole('button', { name: 'Who controls Brindle Property Ltd?' }).click();
    await page.locator('#explore-panel-ai').getByRole('button', { name: 'Ostrel B.', exact: true }).first().waitFor({ timeout: 120_000 });
    await page.waitForFunction(() => document.querySelectorAll('.gc-key-glow').length > 0, null, { timeout: 60_000 }); // the answer is lit on the graph while Ask is open

    // (a) a plain switch right after the answer
    await switchToTrace(page);
    await assertStart(page, 'Trace after an Ask answer');
    assert.equal(await pinnedCards(page).count(), 0, 'no node card is up over Trace after an answer');
    assert.equal(await page.locator('.gc-key-glow').count(), 0, 'the answer is no longer lit on the graph in Trace');
    assert.equal(await addressHash(page), '#/explore?mode=relate', 'the address names no company');

    // (b) a node picked in Ask: its card is pinned on the graph; Trace's start state must not carry it
    await askTab(page).click();
    await page.locator('#explore-panel-ai:not([hidden])').waitFor();
    await page.locator('#explore-panel-ai').getByRole('button', { name: 'Ostrel B.', exact: true }).first().click(); // zoom to the node
    const picked = await clickNode(page, undefined, p => pinnedCards(p).first().waitFor({ state: 'visible', timeout: 15_000 }));
    assert.equal(await pinnedCards(page).count(), 1, `in Ask the pick (${picked.title}) is a pinned card`);
    assert.equal(await addressHash(page), '#/explore', 'a click in Ask does not give Trace a company (the address still names none)');
    await switchToTrace(page);
    await assertStart(page, 'Trace after a node was picked in Ask');
    assert.equal(await pinnedCards(page).count(), 0, `the card of ${picked.title} is not left up over Trace's start state`);
    assert.equal(await addressHash(page), '#/explore?mode=relate', 'the address names no company');

    // an explicit action in Trace still asks for a company: a pick from the list opens it
    const first = browse(page).locator('.report-companies-list li button').first();
    const name = await first.locator('span').innerText();
    await first.click();
    await report(page).getByRole('heading', { name, exact: true }).waitFor({ timeout: 30_000 });
    assert.match(await report(page).getAttribute('data-subject'), /^c:/, 'a pick from the list still opens that company');
    // owner #1051 ruling 1 (b): a company the visitor opened in Trace by a pick from the list is the same company after a visit to Ask
    const openedId = await report(page).getAttribute('data-subject');
    await askTab(page).click();
    await page.locator('#explore-panel-ai:not([hidden])').waitFor();
    await switchToTrace(page);
    await report(page).getByRole('heading', { name, exact: true }).waitFor({ timeout: 30_000 });
    assert.equal(await report(page).getAttribute('data-subject'), openedId, 'the company picked in Trace is still open after Ask and back');
    console.log(`OWNER-1038: after an answer and after a pick of "${picked.title}" in Ask, Trace opened on its start state; a list pick then opened "${name}", and it stayed open across Ask`);
  });
});
