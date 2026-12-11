// PAGE-TOP checks in a real browser (owner #921): switching to another page opens it at its top. The address is the hash route, so the browser keeps the scroll of the page it
// leaves and the new page starts wherever that was (clamped to its own length). Run after `npm run build:site` with VEIL_CHROMIUM set:
//   node --test e2e/page-top.spec.mjs
// Back and Forward are not checked: the browser restores the earlier place of a page on its own, and whether that lands before or after the shell goes to the top varies from run to run in Chromium.
// VEIL_E2E_PORT defaults to 5031; VEIL_DIST names another build (the red run on a main build). All requests are restricted to this local server. Relate is withheld from the page (Worker removed).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = process.env.VEIL_DIST ? process.env.VEIL_DIST : join(here, '..', 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 5031);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error('VEIL_E2E_PORT must be a port from 1024 to 65534');
const ORIGIN = `http://127.0.0.1:${PORT}`;
const reason = !existsSync(join(DIST, 'index.html')) ? 'dist-site is not built; run npm run build:site first'
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

let session;
async function start() {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), startServer({ dist: DIST, port: PORT })]);
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    return { browser, server };
  } catch (e) { await server.close(); throw e; }
}
after(async () => {
  if (!session) return;
  const { browser, server } = await session;
  try { await browser.close(); } finally { await server.close(); }
});

/** One visit starting at `hash` (no Worker, nothing but this server). */
async function open(hash, fn) {
  const { browser } = await (session ??= start());
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0', serviceWorkers: 'block', viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  await context.addInitScript(() => { window.Worker = undefined; });
  const foreign = [];
  try {
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if ((u.hostname === '127.0.0.1' && u.port === String(PORT)) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/${hash}`, { waitUntil: 'load' });
    await fn(page);
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally { await context.close(); }
}

const pageIs = (page, id) => page.waitForSelector(`.shell[data-page="${id}"]`, { state: 'attached', timeout: 30_000 });
const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));
/** Two frames and a short wait: the page has drawn, so a scroll that is going to happen has happened. */
const settle = (page) => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok, 300)))));
/** Scroll to the very end of the page and say how far that is (the test is only worth anything on a page that scrolls). */
async function toBottom(page, what) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await settle(page);
  const y = await scrollY(page);
  assert.ok(y > 600, `${what} scrolls (at its end: ${y})`);
  return y;
}
/**
 * A real mouse click on the middle of an element, with no scrolling first. Playwright's own click scrolls the element into view, and on a sticky header that can move the page to its top before the click lands, which would hide the bug.
 * The page must be where the test put it when the click lands.
 */
async function press(page, locator, expectedY) {
  const box = await locator.boundingBox();
  assert.ok(box, 'the element to press is on screen');
  assert.equal(await scrollY(page), expectedY, 'the page is still where the test left it when the click lands');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}
const nav = (page, name, y) => press(page, page.locator('nav[aria-label="Main"]').getByRole('link', { name, exact: true }), y);

test('a page switch opens the new page at its top: Home at its end to Insights', { skip: reason || false }, async () => {
  await open('#/', async (page) => {
    await pageIs(page, 'landing');
    const left = await toBottom(page, 'Home');
    await nav(page, 'Insights', left);
    await pageIs(page, 'insights');
    await settle(page);
    assert.equal(await scrollY(page), 0, 'Insights opens at its top, not where Home was');
  });
});

test('a page switch opens the new page at its top: Insights at its end to About, then to How it works', { skip: reason || false }, async () => {
  await open('#/insights', async (page) => {
    await pageIs(page, 'insights');
    await page.locator('[data-card="status"] .ins-donut').waitFor({ state: 'attached', timeout: 30_000 });
    const left = await toBottom(page, 'Insights');
    await nav(page, 'About', left);
    await pageIs(page, 'about');
    await settle(page);
    assert.equal(await scrollY(page), 0, 'About opens at its top');
    const bottom = await toBottom(page, 'About');
    await nav(page, 'How it works', bottom);
    await pageIs(page, 'how');
    await settle(page);
    assert.equal(await scrollY(page), 0, 'How it works opens at its top');
  });
});

test('the brand link opens Home at its top', { skip: reason || false }, async () => {
  await open('#/about', async (page) => {
    await pageIs(page, 'about');
    const left = await toBottom(page, 'About');
    await press(page, page.locator('a.brand-home'), left);
    await pageIs(page, 'landing');
    await settle(page);
    assert.equal(await scrollY(page), 0, 'the brand link opens Home at its top');
  });
});

test('a jump on the same page still scrolls, and a change of the address after the path does not send the page to its top', { skip: reason || false }, async () => {
  await open('#/insights', async (page) => {
    await pageIs(page, 'insights');
    await page.locator('[data-card="status"] .ins-donut').waitFor({ state: 'attached', timeout: 30_000 });
    await press(page, page.locator('.ins-jump [data-jump]').nth(3), 0);
    await page.waitForFunction(() => window.scrollY > 300);
    await page.waitForTimeout(1200); // the smooth scroll settles
    const at = await scrollY(page);
    assert.ok(at > 300, `the jump landed its section (${at})`);
    assert.equal(await page.evaluate(() => document.querySelector('.ins-jump [aria-current]')?.getAttribute('data-jump')), 'offshore');
    await page.evaluate(() => { window.location.hash = '#/insights?seen=1'; });
    await page.waitForFunction(() => window.location.hash === '#/insights?seen=1');
    await settle(page);
    assert.equal(await scrollY(page), at, 'a query that changes on the same page keeps the place');
  });
});
