import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { startServer } from './serve.mjs';

test('Explore with AI clears Send while the door response is pending', { timeout: 60_000 }, async (t) => {
  const { VEIL_CHAT_885_DOOR: door, VEIL_CHROMIUM: executablePath } = process.env;
  const port = Number(process.env.VEIL_E2E_PORT);
  assert.match(door ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(executablePath && port, 'Set VEIL_CHROMIUM and VEIL_E2E_PORT');
  // The page only has a live door when the build baked one in. A build without it opens the no-key Ask (field disabled) and the run below would
  // wait on the field for the whole 60 s with no word about why.
  const assets = new URL('../dist-public/assets/', import.meta.url);
  const baked = existsSync(assets) && readdirSync(assets).some((name) => /^main-.*\.js$/.test(name) && readFileSync(new URL(name, assets), 'utf8').includes(door));
  assert.ok(baked, `dist-public was not built for this door. Build it first: VITE_AGENT_URL=${door} npm run build:hosted`);

  const server = await startServer({ dist: new URL('../dist-public/', import.meta.url).pathname, port });
  t.after(() => server.close());
  const { runnerImport } = await import('vite');
  const { module: { hashes, HEALTH_FORMAT, ARM } } = await runnerImport(
    fileURLToPath(new URL('../src/agent/contract.ts', import.meta.url)),
    { envDir: false, logLevel: 'error' },
  );
  // key 'own': the first POST goes out with no human proof. A 'site' door makes the hosted client ask for Turnstile proof first; this offline
  // build has no site key and no widget, so the question would end in verification_failed before any POST and the asserts below would never run.
  const health = {
    format: HEALTH_FORMAT, arm: ARM, ok: true, code: null, model: 'claude-haiku-5-5',
    ...await hashes(), budget: 'ok', key: 'own',
    limits: { questions_per_day: 50, max_turns: 6, max_tokens: 768 },
  };

  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const origin = `http://127.0.0.1:${port}`;
  let holdTurn;
  const pending = new Promise((resolve) => { holdTurn = resolve; });
  const cors = {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
  };
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.href === `${door}/v1/health`) return route.fulfill({ json: health, headers: cors });
    if (url.href === `${door}/v1/agent/turn`) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      holdTurn(route);
      return;
    }
    return route.abort();
  });

  await page.goto(`${origin}/#/explore`);
  await page.locator('main[data-mode="ai"]').waitFor();
  const field = page.locator('[data-chat="field"] input');
  const question = 'Who owns Jasper Cross Security Ltd?';
  await field.fill(question);
  await page.locator('button[data-chat="send"]').click();
  await page.locator('[data-chat="pending"]').waitFor();
  const request = await pending;
  try {
    assert.equal(await field.inputValue(), '', 'The field must clear before the door responds');
    const userTurn = page.locator('[data-chat="turn"][data-role="user"]').last();
    assert.ok((await userTurn.innerText()).trim().endsWith(question));
  } finally {
    await request.abort();
  }
});
