// INSIGHTS-UPLOAD-1204 (owner #963/#966): Insights on a file the visitor uploads, proved in a real browser. Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium:
//   VEIL_CHROMIUM=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome node --test e2e/insights-upload.spec.mjs     (VEIL_E2E_PORT, default 4995)
//   VEIL_SECOND_RL=<path to a second .rl>   optional: the second demo file; without it only small.rl is run (the second file is not kept in this tree)
//   RELATE_CLI=<path to the Relate CLI>   used for the expected company count of each file (default: relate on PATH)
// For each file: upload it on the Insights page, then Insights draws its cards (no "too large to draw", no card in a failed state, the Flagged figure and the Phoenix figure are numbers)
// and "Which companies first?" holds one row per company of THAT file, so its count equals the company count the Relate CLI reads from the same file. The time from the file being
// chosen to the full list being drawn is printed. Before the fix small.rl drew no list: its ten companies linked in a chain (nine links) were more than the groups read's eight-link search.
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const SMALL = fileURLToPath(new URL('../../tests/fixtures/byod/small.rl', import.meta.url));
const SECOND = process.env.VEIL_SECOND_RL || null;
const PORT = Number(process.env.VEIL_E2E_PORT || 4995);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const chrome = process.env.VEIL_CHROMIUM;
const CLI = process.env.RELATE_CLI || 'relate';
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

/** The company count of a .rl, read by the Relate CLI itself (read-only), not by the page. */
function companiesIn(file) {
  const out = execFileSync(CLI, ['query', '--database', file, '--read-only', '--jsonl', 'MATCH (c:Company) RETURN count(c) AS n'], { env: { ...process.env, RELATE_TELEMETRY: 'off', DO_NOT_TRACK: '1' }, encoding: 'utf-8' });
  return JSON.parse(out.trim().split('\n')[0]).n;
}

async function visit(fn) {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
    const foreign = [];
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await fn(page);
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally {
    await browser.close();
    await server.close();
  }
}

const num = (n) => n.toLocaleString('en-US');

/** Upload `file` on the Insights page; resolve with the page's facts once the list holds every company of the file. */
async function uploadAndRead(page, file, companies) {
  const name = file.split('/').pop();
  await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
  await page.locator('main.ins [data-control="open-data"]').first().waitFor({ state: 'visible', timeout: 60_000 });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator('main.ins [data-control="open-data"]').first().click()]);
  const t0 = Date.now();
  await chooser.setFiles(file);
  const deadline = t0 + Number(process.env.VEIL_LIST_WAIT_MS || 300_000);
  let rows = 0;
  for (;;) {
    const head = await page.locator('main.ins').innerText();
    rows = await page.locator('[data-row]').count();
    // the file's own list: the head names the file and the list is as long as the file's company count (the demo's 488 rows are not it)
    const fileButton = await page.locator('main.ins [data-control="file-menu"]').allTextContents();
    if (fileButton[0] === name && rows === companies) break;
    if (Date.now() > deadline) throw new Error(`${name}: the list did not reach ${companies} rows (has ${rows}); the page says: ${head.replace(/\s+/g, ' ').slice(0, 600)}`);
    await page.waitForTimeout(250);
  }
  const drawnMs = Date.now() - t0;
  console.log(`insights-upload: ${name}: ${rows} rows drawn ${drawnMs} ms after the file was chosen`);
  return { name, rows, drawnMs };
}

async function assertDrawn(page, name, companies) {
  const problems = [];
  const text = (await page.locator('main.ins').innerText()).replace(/\s+/g, ' ');
  if (/too large to draw/i.test(text)) problems.push('a card says "too large to draw"');
  const states = await page.locator('main.ins [data-state]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-state')}`));
  // `unavailable` is not listed: the People card "Living outside their nationality's country" says so by design for a file with no nationality map (small.rl)
  if (states.some((s) => /failed|too_large|read_only/.test(s))) problems.push(`a card is in a failed state: ${states.join(',')}`);
  for (const id of ['flagged', 'phoenix', 'loops']) {
    const cell = await page.locator(`[data-kpi="${id}"]`).innerText().catch(() => '');
    if (!/\d/.test(cell)) problems.push(`the ${id} figure is not a number (got ${JSON.stringify(cell)})`);
  }
  const ids = await page.locator('[data-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')));
  if (ids.length !== companies) problems.push(`the list has ${ids.length} rows, the file has ${companies} companies`);
  if (new Set(ids).size !== companies) problems.push('a company is listed twice');
  const foot = (await page.locator('.ins-list-foot').innerText()).replace(/\s+/g, ' ');
  if (!foot.includes(`${num(companies)} of ${num(companies)}`)) problems.push(`the foot does not say all of them (got ${foot})`);
  if (!(await page.locator('.ins-filter[data-filter="all"]').innerText()).includes(num(companies))) problems.push('the All chip does not count every company');
  assert.deepEqual(problems, [], `${name}: Insights on the uploaded file`);
}

test('Insights on an uploaded small.rl draws its cards and lists all of its companies', { skip, timeout: 420_000 }, async () => {
  const companies = companiesIn(SMALL);
  assert.equal(companies, 34, 'the fixture has 34 companies');
  await visit(async (page) => {
    const got = await uploadAndRead(page, SMALL, companies);
    await assertDrawn(page, got.name, companies);
  });
});

test('Insights on the second demo file draws its cards and lists all of its companies', { skip: skip || (SECOND && existsSync(SECOND) ? false : 'set VEIL_SECOND_RL to the second demo .rl'), timeout: 600_000 }, async () => {
  const companies = companiesIn(SECOND);
  assert.ok(companies > 5000, 'the second file is the bigger one');
  await visit(async (page) => {
    const got = await uploadAndRead(page, SECOND, companies);
    await assertDrawn(page, got.name, companies);
  });
});
