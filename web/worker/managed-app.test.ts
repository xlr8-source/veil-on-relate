import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { build } from 'vite';
import { expect, it, vi } from 'vitest';
import { startServer } from '../e2e/serve.mjs';
import type { TurnRequest } from '../src/agent/contract';
import { NOTICE } from '../src/agent/strings';
import { makeConfig } from '../vite.config';
import { chromiumPath } from './hostedTab';
import { handle } from './src/index';
import { memLedger } from './src/ledger';
import { answer, deps, env, fakeUpstream, toolUse } from './src/testkit';

const WIDGET = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const question = 'Who controls Brindle Property?';
const fixtureAnswer = 'The fictional graph holds this record.';
const chrome = chromiumPath();
if (!chrome.path) console.log(`managed app skip: ${chrome.why}`);

it.skipIf(!chrome.path)('the built app retries managed verification and continues through the signed Worker response', async () => {
  const dist = await mkdtemp(join(tmpdir(), 'managed-question-app-'));
  const model = fakeUpstream([toolUse('toolu_tab_0', 'owners_of', { id: 'c:ZZ030004' }), answer(`${fixtureAnswer} Link: https://fixture.invalid/record`)]);
  const ledger = memLedger();
  const begin = vi.spyOn(ledger, 'begin');
  const verifyFetch = vi.fn<typeof fetch>(async (_url, init) => Response.json({
    success: new URLSearchParams(String(init?.body)).get('response') === 'fixture-proof-2',
    hostname: '127.0.0.1', action: 'first_question',
  }));
  const workerDeps = deps({ fetch: model.fetch, verifyFetch, ledger });
  const turns: TurnRequest[] = [];
  const replies: Record<string, unknown>[] = [];
  const foreign: string[] = [];
  const errors: string[] = [];
  let widgetLoads = 0;
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    server = await startServer({ dist, port: 0 });
    const origin = `http://127.0.0.1:${server.port}`;
    const hostedOrigin = origin.replace('http:', 'https:');
    const workerEnv = env({ ALLOWED_ORIGINS: hostedOrigin });
    const config = makeConfig('public');
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await build({
        ...config, configFile: false, mode: 'public', logLevel: 'error',
        define: { ...config.define, 'import.meta.env.VITE_AGENT_URL': JSON.stringify(`${origin}/mock-door`),
          'import.meta.env.VITE_TURNSTILE_SITE_KEY': '"fixture-site-key"' },
        build: { ...config.build, outDir: dist },
      });
    } finally {
      vi.unstubAllEnvs();
    }
    const browser = await chromium.launch({ executablePath: chrome.path ?? undefined, args: ['--no-sandbox', '--disable-background-networking'] });
    try {
      const context = await browser.newContext({ userAgent: 'Mozilla/5.0', serviceWorkers: 'block', reducedMotion: 'reduce' });
      await context.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.href === WIDGET) {
          widgetLoads++;
          return route.fulfill({ contentType: 'application/javascript', body: `
            let renders = 0;
            window.turnstile = {
              render(_slot, options) {
                if (options.sitekey !== 'fixture-site-key' || options.action !== 'first_question') throw Error('Unexpected widget options');
                const id = ++renders;
                queueMicrotask(() => options.callback('fixture-proof-' + id));
                return String(id);
              },
              remove() {},
            };
          ` });
        }
        if (url.origin !== origin) {
          foreign.push(url.origin);
          return route.abort();
        }
        if (!url.pathname.startsWith('/mock-door/')) return route.continue();
        const body = request.postData();
        if (body) turns.push(JSON.parse(body) as TurnRequest);
        const headers = new Headers(await request.allHeaders());
        // The static fixture is HTTP loopback. Present its HTTPS equivalent to the production origin policy.
        if (headers.get('origin') === origin) headers.set('origin', hostedOrigin);
        const response = await handle(new Request(new URL(url.pathname.slice('/mock-door'.length), origin), {
          method: request.method(), headers, ...(body ? { body } : {}),
        }), workerEnv, workerDeps);
        const responseBody = await response.text();
        if (body) replies.push(JSON.parse(responseBody) as Record<string, unknown>);
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: responseBody });
      });
      const page = await context.newPage();
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(`${origin}/app/`);
      const field = page.locator('[data-chat="field"] input');
      const ask = async () => {
        await field.fill(question, { timeout: 60_000 });
        await field.press('Enter');
      };

      await field.waitFor({ state: 'visible', timeout: 60_000 });
      expect(widgetLoads).toBe(0);
      await ask();
      await page.getByText(NOTICE.verification, { exact: true }).waitFor({ timeout: 60_000 });
      expect(model.calls).toHaveLength(0);
      expect(begin).not.toHaveBeenCalled();
      expect(replies[0]).toEqual({ error: { code: 'verification_failed', message: expect.any(String) } });

      await ask();
      // The chat draws the composed view of the rows in place of the model's words (render.tsx), so the page shows the lead of c:ZZ030004's owners.
      await page.getByText(/owners? trace to Marlow Logistics Ltd/).waitFor({ timeout: 30_000 });
      expect(await page.getByText('https://fixture.invalid/record', { exact: false }).count()).toBe(0);
      expect(turns.map(({ human, sig }) => ({ human, sig }))).toEqual([
        { human: 'fixture-proof-1', sig: null }, { human: 'fixture-proof-2', sig: null },
        { human: null, sig: replies[1]?.sig },
      ]);
      expect(replies[1]).toMatchObject({ sig: expect.stringMatching(/^[a-f0-9]{64}$/), quota: { used: 1, cap: 50 } });
      expect(replies[2]).toMatchObject({ content: [{ type: 'text', text: `${fixtureAnswer} Link: [removed]` }], quota: null });
      expect(model.calls).toHaveLength(2);
      expect(verifyFetch).toHaveBeenCalledTimes(2);
      expect(widgetLoads).toBe(1);
      expect(foreign).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server?.close();
    await rm(dist, { recursive: true, force: true });
  }
}, 150_000);
