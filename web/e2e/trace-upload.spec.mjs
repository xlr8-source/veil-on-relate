import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const dist = fileURLToPath(new URL('../dist-site/', import.meta.url));
const file = fileURLToPath(new URL('../../samples/second-demo.rl', import.meta.url));
const port = Number(process.env.VEIL_E2E_PORT || 4986);
const origin = `http://127.0.0.1:${port}`;

test('Trace lists companies from the uploaded file and opens Tarnholt Chandlery Ltd and a person', { timeout: 240_000 }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist, port });
  try {
    const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM,
      args: ['--no-sandbox', '--disable-background-networking', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      const context = await browser.newContext({ userAgent: 'Mozilla/5.0', viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        return url.origin === origin || url.protocol === 'blob:' || url.protocol === 'data:' ? route.continue() : route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${origin}/#/explore`);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-control="open-data"]').click()]);
      await chooser.setFiles(file);
      await page.locator('[data-control="file-menu"]', { hasText: 'second-demo.rl' }).waitFor({ timeout: 120_000 });
      await page.getByRole('tab', { name: 'Trace', exact: true }).click();

      const report = page.locator('[data-report]');
      const search = page.getByRole('searchbox', { name: 'Find a company, person or holding' });
      await search.waitFor({ timeout: 60_000 });
      const browse = report.getByRole('region', { name: 'Browse companies' });
      const list = await browse.count() ? await browse.innerText() : '';
      const body = await report.locator('.report-sections').innerText();
      console.log(`Trace after upload: browse=${JSON.stringify(list)}, body=${JSON.stringify(body.slice(0, 400))}`);
      assert.match(list, /647/, 'Trace should offer the uploaded file’s company list before a subject is picked');
      assert.ok(!list.includes('Brindle Property Ltd'), 'the list belongs to the uploaded file');

      const find = async (name, kind) => {
        await search.fill(name);
        await report.getByRole('list', { name: 'Matching subjects' }).getByRole('button', { name: `${name} ${kind}`, exact: true }).click();
        await report.getByRole('heading', { name, exact: true }).waitFor();
        await report.locator('[data-report-live][data-read-mode="ro_built"]').waitFor({ timeout: 60_000 });
      };
      await find('Tarnholt Chandlery Ltd', 'Company');
      const chain = report.locator('[data-report-section="C4"][data-status="ok"]');
      await chain.getByText(/Valdrake Trust Anstalt/).first().waitFor({ timeout: 60_000 });
      await find('Dunvarrow M.', 'Person');
      await report.locator('[data-report-section="P2"][data-status="ok"]').waitFor({ timeout: 60_000 });
      await report.getByRole('button', { name: 'Back to the previous view' }).click();
      await report.getByRole('button', { name: 'Back to the previous view' }).click();
      const first = browse.getByRole('list').getByRole('button').first();
      const companyName = await first.locator('span').innerText();
      await first.click();
      await report.getByRole('heading', { name: companyName, exact: true }).waitFor();
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
