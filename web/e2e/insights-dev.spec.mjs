// INSIGHTS-STORE (28 Nov): Insights on the DEV server (vite, no COOP/COEP, no hashed worker name). The dev worker used to hold the tab store in memory, and the Insights and People
// reads are refused on a memory store, so the page said "Relate is not running" and People stayed empty. Now it builds into OPFS and reopens read-only like a built site.
//   VEIL_CHROMIUM=/usr/bin/google-chrome VEIL_E2E_PORT=4986 node --test e2e/insights-dev.spec.mjs      (no build needed; the dev server is started here, on 127.0.0.1)
// A fresh context (own OPFS), plain user agent, only 127.0.0.1:<port> allowed. The page is cross-origin isolated NOWHERE here: the check asserts that, so the fix never leans on SharedArrayBuffer.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.VEIL_E2E_PORT || 4986);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error('VEIL_E2E_PORT must be a port from 1024 to 65534');
const ORIGIN = `http://127.0.0.1:${PORT}`;
const reason = !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);

let session;
async function start() {
  const server = await createServer({ configFile: join(WEB, 'vite.config.ts'), logLevel: 'silent', server: { host: '127.0.0.1', port: PORT, strictPort: true, hmr: false } });
  await server.listen();
  try {
    const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    return { browser, server };
  } catch (e) { await server.close(); throw e; }
}
after(async () => {
  if (!session) return;
  const { browser, server } = await session;
  try { await browser.close(); } finally { await server.close(); }
});

test('dev serve: Insights says Relate ran in the tab with real ms, and People is filled', { skip: reason || false, timeout: 240_000 }, async () => {
  const { browser } = await (session ??= start());
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0', serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
  const foreign = [];
  try {
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if ((u.hostname === '127.0.0.1' && u.port === String(PORT)) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
    assert.deepEqual(await page.evaluate(() => [self.crossOriginIsolated, typeof SharedArrayBuffer]), [false, 'undefined'], 'the dev server sends no COOP/COEP, and the fix needs none');
    await page.locator('[data-tile="people-mix"] .ins-big').waitFor({ state: 'attached', timeout: 150_000 });
    await page.waitForFunction(() => document.querySelectorAll('main.ins [role="status"][data-state]').length === 0, null, { timeout: 60_000 });
    const text = await page.locator('main.ins').innerText();
    assert.match(text, /Data door: live\. Relate runs these queries in this tab\./);
    assert.match(text, /Relate ran this in your browser tab in (<1|\d+) ms/);
    assert.doesNotMatch(text, /Relate is not running|nothing was run|Shown only while Relate runs/);
    for (const id of ['people-layers', 'people-officers', 'people-deep', 'people-abroad', 'people-mix']) {
      assert.ok((await page.locator(`[data-tile="${id}"] .ins-big`).count()) > 0, `${id} has its figure`);
    }
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally { await context.close(); }
});
