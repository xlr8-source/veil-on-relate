import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';

const ai = process.env.VEIL_NEW_CASE_AI === 'on';
const port = Number(process.env.VEIL_E2E_PORT || (ai ? 4988 : 4987));
const origin = `http://127.0.0.1:${port}`;
const dist = fileURLToPath(new URL('../dist-site', import.meta.url));
const stills = process.env.VEIL_NEW_CASE_STILLS;
const subject = 'Who controls Brindle Property Ltd?';

async function mockAgent(context) {
  const { canonicalSha256 } = await import('../src/agent/canonical.ts');
  const contract = JSON.parse(await readFile(new URL('../../contracts/agent/chat.json', import.meta.url), 'utf8'));
  const [prompt, tools] = await Promise.all([canonicalSha256(contract.prompt), canonicalSha256(contract.tools)]);
  let turns = 0;
  await context.route(`${origin}/v1/health`, (route) => route.fulfill({ json: {
    format: 'ubograph-door-health/1', ok: true, key: 'own', budget: 'ok',
    prompt_version: prompt.slice(0, 16), tool_schema: tools.slice(0, 16),
  } }));
  await context.route(`${origin}/v1/agent/turn`, (route) => {
    const { messages } = route.request().postDataJSON();
    const usedTool = messages.at(-1).content.some((part) => part.type === 'tool_result');
    turns += 1;
    return route.fulfill({ json: {
      content: usedTool
        ? [{ type: 'text', text: 'Here is the ownership path for Brindle Property Ltd.' }]
        : [{ type: 'tool_use', id: 'owners', name: 'owners_of', input: { id: 'c:ZZ030010' } }],
      stop_reason: usedTool ? 'end_turn' : 'tool_use',
      usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 },
      spent_micro: 0, sig: 'fixture', quota: null,
    } });
  });
  return () => turns;
}

const viewports = [
  { width: 1440, height: 900, colorScheme: 'light' },
  { width: 1440, height: 900, colorScheme: 'dark' },
  { width: 390, height: 844, colorScheme: 'light' },
  { width: 390, height: 844, colorScheme: 'dark' },
];

test(`New case with AI ${ai ? 'on' : 'off'}`, async (t) => {
  const server = await startServer({ dist, port });
  t.after(() => server.close());
  const browser = await chromium.launch({
    executablePath: process.env.VEIL_CHROMIUM || '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  for (const { width, height, colorScheme } of viewports) {
    await t.test(`${width} px, ${colorScheme}`, async () => {
      const context = await browser.newContext({
        viewport: { width, height }, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block',
        isMobile: width < 640, hasTouch: width < 640, userAgent: 'Mozilla/5.0',
      });
      // VEIL takes its theme from <html data-theme> and starts light without it: the browser's colour preference alone leaves a dark scenario light.
      // The init script runs before <html> exists, so it waits for it, still ahead of the app's first render.
      if (colorScheme === 'dark') {
        await context.addInitScript(() => {
          const dark = () => { document.documentElement.dataset.theme = 'dark'; };
          if (document.documentElement) dark();
          else new MutationObserver((_, watch) => { if (document.documentElement) { watch.disconnect(); dark(); } }).observe(document, { childList: true });
        });
      }
      try {
        const foreign = [];
        await context.route('**/*', (route) => {
          if (new URL(route.request().url()).origin === origin) return route.continue();
          foreign.push(new URL(route.request().url()).origin);
          return route.abort();
        });
        const agentTurns = ai ? await mockAgent(context) : () => 0;
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        await page.goto(`${origin}/#/explore`, { waitUntil: 'load' });
        await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 60_000 });
        assert.equal(await page.locator('html').getAttribute('data-theme'), colorScheme, `the app is in ${colorScheme}, not only the browser`);
        if (width < 640) await page.locator('[data-control="sheet-open"]').click();
        const save = page.getByRole('button', { name: 'Save case', exact: true });
        const fresh = page.getByRole('button', { name: 'New case', exact: true });
        const saved = page.getByRole('button', { name: 'Saved cases', exact: true });
        const input = page.locator('#explore-panel-ai .chat-text');
        // Where New case leaves the cursor (AI-KEY-954, owner #954): with an AI door the question box; with no key the box is not drawn, so it is the chat's next
        // step, the first worked example.
        const next = ai ? input : page.locator('#explore-panel-ai [data-chat="chip"]').first();
        const chat = page.locator('#explore-panel-ai [data-chat="turn"]');
        const messages = () => chat.evaluateAll((turns) => turns.map((turn) => {
          const copy = turn.cloneNode(true);
          copy.querySelectorAll('[data-relate]').forEach((timing) => timing.remove());
          return copy.textContent;
        }));
        const answer = page.locator('#explore-panel-ai [data-role="answer"]');
        const chain = page.locator('.gc-key-chain');
        const ask = async () => {
          if (ai) {
            await page.waitForFunction(() => !document.querySelector('#explore-panel-ai .chat-text')?.disabled && !document.querySelector('#explore-panel-ai .chat-text')?.readOnly, { timeout: 60_000 });
            await input.fill(subject);
            await input.press('Enter');
          } else {
            await page.locator('#explore-panel-ai [data-chat="chip"]').filter({ hasText: /Brindle Property/ }).first().click();
          }
          await answer.last().waitFor({ timeout: 60_000 });
          await chain.first().waitFor({ state: 'attached', timeout: 60_000 });
        };
        // What the graph lights, read from the stage's own text alternative ("Ownership graph: 800 of 800 shown, 7 highlighted"): the Show as list
        // switch that used to list the lit ids is gone (OWNER-963), so the count of highlighted nodes is what the comparison below keeps.
        // A pointer left resting on a card row (the click that asked, or the click that reopened the case) lights that row's nodes while it is there, and the
        // graph says so in its text alternative. So the count of the answer's own lit nodes is read with the pointer parked off the page's rows, two frames
        // after it left (the card puts its answer back one frame after the pointer leaves).
        const lit = async () => {
          await page.mouse.move(1, 1);
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(undefined)))));
          const label = await page.locator('[data-testid="graph-stage"]').getAttribute('aria-label');
          const highlighted = /(\d[\d,]*) highlighted$/.exec(label ?? '');
          return { highlighted: highlighted ? Number(highlighted[1].replaceAll(',', '')) : 0 };
        };
        const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await ask();
        assert.equal(agentTurns(), ai ? 2 : 0, 'the original question used the selected answer path');
        const original = await messages();
        assert.ok(original[0].includes(subject));
        const lights = await lit();
        assert.ok(lights.highlighted > 0, 'the answer lights nodes, so the comparison below is not empty');
        // The keyboard order is the order on the bar: Save case, the "?" facts button right of it (OWNER-963 item 6, owner #963), then New case.
        const facts = page.locator('[data-control="data-facts"]');
        const focused = (button) => button.evaluate((e) => e === document.activeElement);
        await save.focus();
        await page.keyboard.press('Tab');
        assert.equal(await focused(facts), true, 'Tab from Save case reaches the facts button');
        await page.keyboard.press('Tab');
        assert.equal(await focused(fresh), true, 'then New case');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await focused(facts), true);
        await page.keyboard.press('Shift+Tab');
        assert.equal(await focused(save), true);
        await page.keyboard.press('Enter');
        const name = page.getByRole('textbox', { name: 'Name this case' });
        await name.fill('Brindle ownership');
        await name.press('Enter');
        await fresh.click();
        await chain.first().waitFor({ state: 'detached' });
        await chat.first().waitFor({ state: 'detached' });
        assert.equal(await next.evaluate((e) => e === document.activeElement), true, ai ? 'the cursor is in the question box' : 'the cursor is on the first worked example');
        assert.equal(await page.getByRole('button', { name: 'Undo', exact: true }).count(), 0);
        await saved.click();
        const row = page.getByRole('link', { name: 'Brindle ownership' });
        await row.click();
        await chain.first().waitFor({ state: 'attached', timeout: 60_000 });
        await answer.last().waitFor();
        assert.deepEqual(await messages(), original);
        assert.deepEqual(await lit(), lights, 'reopening lights the same number of nodes');
        assert.equal(agentTurns(), ai ? 2 : 0, 'reopening asks no model to recreate a saved answer');
        await saved.click();
        assert.equal(await row.getAttribute('aria-current'), 'true');
        assert.ok(await row.locator('time').getAttribute('datetime'));
        assert.equal(await noOverflow(), 0);
        if (stills && !ai && (width === 1440 || colorScheme === 'light')) {
          await page.screenshot({ path: join(stills, `${width}-${colorScheme}.png`) });
        }
        await saved.click();
        await row.getByText('Brindle ownership').waitFor({ state: 'hidden' });
        await ask();
        await page.waitForFunction(() => document.querySelectorAll('#explore-panel-ai [data-role="answer"]').length === 2);
        const unsaved = await messages();
        await fresh.click();
        const undo = page.getByRole('button', { name: 'Undo', exact: true });
        await undo.click();
        await answer.last().waitFor();
        await chain.first().waitFor({ state: 'attached' });
        assert.deepEqual(await messages(), unsaved);
        assert.equal(await noOverflow(), 0);
        assert.deepEqual(errors, []);
        assert.deepEqual(foreign, []);
      } finally {
        await context.close();
      }
    });
  }
});
