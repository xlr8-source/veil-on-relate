// Run against the local site build. The archive gate reuses the route checks.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { checkReport, checkWorldDownload } from './report-path.mjs';
import { startServer } from './serve.mjs';

const json = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const examples = await json('../../contracts/report_examples.json');
const download = await json('../../contracts/golden/demo_download.json');
const dist = process.env.JOB8_SITE_DIST ?? fileURLToPath(new URL('../dist-site/', import.meta.url));
const evidence = process.env.JOB8_BROWSER_EVIDENCE;

test('fictional report on read-only OPFS, an old company address and download over loopback', async () => {
  const server = await startServer({ dist, port: Number(process.env.VEIL_E2E_PORT || 0) });
  let browser;
  const errors = [];
  try {
    const origin = `http://127.0.0.1:${server.port}`;
    browser = await chromium.launch({
      ...(process.env.VEIL_CHROMIUM ? { executablePath: process.env.VEIL_CHROMIUM } : {}),
      args: ['--no-sandbox', '--disable-gpu'],
    });
    const context = await browser.newContext({ userAgent: 'Mozilla/5.0', viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    await context.route('**/*', route => {
      const request = new URL(route.request().url());
      if (request.origin === origin) return route.continue();
      errors.push(`Outside request ${request.origin}`);
      return route.abort();
    });
    await context.routeWebSocket(/.*/, ws => { errors.push('WebSocket request'); ws.close(); });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`); });
    const go = hash => page.goto(origin + '/' + hash);
    const shot = async name => {
      if (!evidence) return;
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/${name}.png`, animations: 'disabled' });
    };
    await go(`#/explore?mode=relate&subject=${examples.company}`);
    let report = await checkReport(page, { id: examples.company, kind: 'company', live: true });
    assert.equal(await page.locator('[data-split-handle]').count(), 0, 'the report view has no divider: its panel is the fixed width of the Ask panel (owner #987; e2e/owner-987.spec.mjs measures it)');
    assert.match(await report.locator('[data-report-section="C2"]').innerText(), /Velnor/);
    await report.getByRole('combobox', { name: 'Layers' }).selectOption('1');
    await report.locator('[data-report-section="C4"] .report-rows').waitFor();
    assert.match(await report.locator('[data-report-section="C4"] .report-rows').innerText(), /Holdings/);
    assert.doesNotMatch(await report.locator('[data-report-section="C4"] .report-rows').innerText(), /Velnor/);
    await report.locator('[data-report-section="C2"][data-status="ok"]').waitFor();
    assert.match(await report.locator('[data-report-section="C2"]').innerText(), /Velnor/);
    await report.getByRole('combobox', { name: 'Layers' }).selectOption('8');
    const path = report.getByRole('searchbox', { name: 'Find another company' });
    await path.fill('ZZ035003');
    await path.press('Enter');
    await report.locator('[data-report-section="C11"][data-status="ok"]').waitFor();
    await report.locator('[data-report-section="C11"] summary').click();
    assert.match(await report.locator('[data-report-section="C11"] code').innerText(), /MATCH/);
    await page.evaluate(() => document.querySelector('[data-report]').scrollTo(0, 0));
    for (const [width, height] of [[1440, 900], [1366, 657], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
        await checkReport(page, { id: examples.company, kind: 'company', live: true, pathSelected: true });
        assert.ok(await report.locator('.report-head').isVisible());
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        const head = await report.locator('.report-head').boundingBox();
        assert.ok(head.width > 0 && head.width <= width && head.height < height / 2);
        if (width === 390) {
          const facts = await report.locator('[data-report-section="C1"] h3').boundingBox();
          assert.ok(facts.y >= head.y + head.height && facts.y + facts.height <= height, 'first section heading fits in the phone sheet');
        }
        await shot(`report-${width}-${theme}`);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    // Each chip updates the shareable hash and replaces the prior report's evidence.
    for (const [kind, id] of Object.entries(examples).slice(1)) {
      await report.locator('[data-report-menu="examples"]').click(); // TRACE-LIFE-948: the examples open as a menu
      await page.locator(`[data-report-example="${kind}"]`).click();
      report = await checkReport(page, { id, kind, live: true });
      assert.equal(new URL(page.url()).search, '');
      assert.equal(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('subject'), id);
      await shot(`subject-${kind}`);
    }
    assert.match(await report.locator('[data-report-section="A1"]').innerText(), /Showing 20 of 120 · Show on graph lights all 120/);
    const search = report.getByRole('searchbox', { name: 'Find a company, person or holding' });
    await search.fill('Protected person');
    await report.getByText('No matching subjects.').waitFor();
    await search.fill('Ostrevan Logistics Limited');
    await search.press('Enter');
    await checkReport(page, { id: examples.company, kind: 'company', live: true });
    assert.equal(await page.getByRole('link', { name: /company page/i }).count(), 0, 'a company\'s report links to no company page: there is none (owner #1061)');
    await checkWorldDownload(page, download);
    await shot('company');
    // owner #1061: the company page is gone. An old address of it opens Trace on that company, or the Trace list when the number is no company number.
    await go('#/explore');
    await go(`#/company/${examples.company.slice(2)}`);
    report = await checkReport(page, { id: examples.company, kind: 'company', live: true });
    await page.waitForFunction(id => location.hash === `#/explore?mode=relate&subject=${encodeURIComponent(id)}`, examples.company); // the address is replaced by the Trace address
    await go('#/company/a');
    await page.waitForFunction(() => location.hash === '#/explore?mode=relate');
    await page.locator('[data-report][data-start]').waitFor();

    const fallback = await browser.newContext({ userAgent: 'Mozilla/5.0', serviceWorkers: 'block' });
    await fallback.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await fallback.routeWebSocket(/.*/, ws => { errors.push('Fallback WebSocket request'); ws.close(); });
    await fallback.addInitScript(() => { Object.defineProperty(window, 'Worker', { value: undefined, configurable: true }); });
    const pageOnly = await fallback.newPage();
    pageOnly.on('pageerror', error => errors.push(error.message));
    await pageOnly.goto(`${origin}/#/explore?mode=relate&subject=${examples.company}`);
    const reportOnly = await checkReport(pageOnly, { id: examples.company, kind: 'company', live: false });
    assert.match(await reportOnly.locator('[data-report-section="C4"]').innerText(), /Worked out in this page/);
    assert.deepEqual(errors, []);
  } catch (error) {
    if (errors.length) console.error(errors.join('\n'));
    throw error;
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});
