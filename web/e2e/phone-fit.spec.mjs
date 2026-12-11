// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium binary.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4987);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 390, height: 844 };
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

async function assertPhoneWidth(page, label) {
  const widths = await page.evaluate(async () => {
    await document.fonts.ready;
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth };
  });
  const { scrollWidth, innerWidth } = widths;
  assert.ok(scrollWidth <= innerWidth, `${label}: scrollWidth ${scrollWidth} exceeds innerWidth ${innerWidth}`);
  assert.equal(innerWidth, VIEWPORT.width, `${label}: overflow must not widen the mobile layout viewport`);
}

test('landing and an opened Explore case fit a touch phone', { skip, timeout: 90_000 }, async (t) => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  let browser;
  t.after(async () => {
    try { await browser?.close(); } finally { await server.close(); }
  });
  browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({
    viewport: VIEWPORT,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0',
  });
  let foreignRequests = 0;
  await context.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === ORIGIN) return route.continue();
    foreignRequests++;
    return route.abort();
  });
  const page = await context.newPage();

  await t.test('Landing fits the viewport', async () => {
    await page.goto(ORIGIN);
    await page.locator('[data-route="landing"] [data-diagram]').waitFor({ timeout: 30_000 });
    await assertPhoneWidth(page, 'Landing');
  });

  await t.test('Explore fits and Save case receives a tap at its centre', async () => {
    // A shareable Ask case whose Focus step differs from Explore's default 1k.
    const saved = Buffer.from(JSON.stringify({ v: 1, d: 'demo', w: { s: 'focus' } })).toString('base64url');
    await page.goto(`${ORIGIN}/#/explore?case=${saved}`);
    await page.getByRole('radio', { name: 'Focus', checked: true, exact: true }).waitFor({ timeout: 30_000 });
    await assertPhoneWidth(page, 'Explore with the case restored');
    await page.locator('[data-control="sheet-open"]').tap();

    const save = page.locator('[data-sheet="root"][role="dialog"] [data-control="save-case"]');
    await save.waitFor();
    await assertPhoneWidth(page, 'Explore with the sheet open');
    const { x, y, hitsButton } = await save.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      return { x, y, hitsButton: button.contains(document.elementFromPoint(x, y)) };
    });
    assert.ok(x >= 0 && x < VIEWPORT.width && y >= 0 && y < VIEWPORT.height, `Save case centre (${x}, ${y}) is outside the viewport`);
    assert.ok(hitsButton, `Save case is covered at its centre (${x}, ${y})`);
    await page.touchscreen.tap(x, y);
    await page.locator('[data-control="case-name"]').waitFor();
  });

  assert.equal(foreignRequests, 0, 'all browser requests stayed on the local origin');
});
