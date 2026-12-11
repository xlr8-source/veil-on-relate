// INSIGHTS-LIFE checks in a real browser (owner #792): the jump bar, the query pop-up, the chart tooltips and the entrance of a chart. Run after `npm run build:site` with VEIL_CHROMIUM set:
//   node --test e2e/insights-life.spec.mjs
// VEIL_E2E_PORT defaults to 5026. All requests are restricted to this local server. Relate is withheld from the page (Worker removed), so the page shows the recorded rows of the demo:
// the charts are drawn in every run, and nothing here depends on how long Relate takes to start.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = process.env.VEIL_DIST ? process.env.VEIL_DIST : join(here, '..', 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 5026);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error('VEIL_E2E_PORT must be a port from 1024 to 65534');
const ORIGIN = `http://127.0.0.1:${PORT}`;
// AI on: the hosted build asks its door Worker for health. The door is a loopback address with nothing behind it (VEIL_AGENT_ORIGIN); the request is refused here and does not count as foreign.
const AGENT_ORIGIN = process.env.VEIL_AGENT_ORIGIN || '';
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

/** One visit on the recorded rows (no Worker). `reducedMotion` is the visitor's setting. */
async function open(viewport, fn, { theme = 'light', reducedMotion = 'no-preference' } = {}) {
  const { browser } = await (session ??= start());
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0', serviceWorkers: 'block', viewport, colorScheme: theme, reducedMotion });
  await context.addInitScript(() => { window.Worker = undefined; });
  const foreign = [];
  try {
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if ((u.hostname === '127.0.0.1' && u.port === String(PORT)) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (AGENT_ORIGIN && u.origin === AGENT_ORIGIN) return route.abort();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
    await page.locator('[data-tile="loops"] .ins-bar, [data-tile="loops"] .ins-hbar').first().waitFor({ state: 'attached', timeout: 60_000 });
    await page.locator('[data-card="status"] .ins-donut').waitFor({ state: 'attached', timeout: 30_000 });
    await fn(page);
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally { await context.close(); }
}
/** What the open tooltip says (its two lines). Read from the text nodes, after both lines have been set. */
const tipText = async (page) => {
  await page.waitForFunction(() => document.querySelector('.ins-tip[data-open]')?.textContent.trim());
  return page.locator('.ins-tip[data-open]').evaluate((e) => [...e.children].map((c) => c.textContent).join(' | '));
};

test('jump bar: one sticky bar of nine chips, a click lands the section under the bar, the current chip follows, Enter works from the keyboard', { skip: reason || false }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    const chips = page.locator('.ins-jump [data-jump]');
    assert.equal(await chips.count(), 9);
    assert.equal(await page.locator('.ins-jump [data-jump] svg').count(), 9, 'each chip has its icon');
    assert.equal(await page.locator('.ins-jump [aria-current]').getAttribute('data-jump'), 'dataset');
    const barBottom = async () => (await page.locator('.ins-jump').boundingBox()).y + 48;
    await chips.nth(3).click();               // offshore
    await page.waitForFunction(() => document.querySelector('.ins-jump [aria-current]')?.getAttribute('data-jump') === 'offshore');
    await page.waitForTimeout(900);           // the smooth scroll settles
    const head = await page.locator('h3#offshore').boundingBox();
    assert.ok(head.y >= (await barBottom()) - 1, `the heading is not hidden under the stuck bar: ${head.y} vs ${await barBottom()}`);
    assert.ok(head.y < (await barBottom()) + 120, 'and it is near the top of the screen');
    const bar = await page.locator('.ins-jump').boundingBox();
    assert.ok(bar.y > 40 && bar.y < 80, `the bar stays stuck under the header: ${bar.y}`);
    await page.getByRole('button', { name: 'People', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.ins-jump [aria-current]')?.getAttribute('data-jump') === 'people');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'people');
    // the keyboard: focus a chip, Enter jumps, the current chip moves, the heading takes focus
    await page.locator('.ins-jump [data-jump="queue"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.ins-jump [aria-current]')?.getAttribute('data-jump') === 'queue');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'queue');
    // scrolling back to the top returns the mark to the first section
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForFunction(() => document.querySelector('.ins-jump [aria-current]')?.getAttribute('data-jump') === 'dataset');
  });
});

test('pop-up: opens over the page without moving the card, locks the page, closes on Esc, the X and the backdrop, focus returns', { skip: reason || false }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    const tile = page.locator('[data-tile="loops"]');
    const toggle = tile.locator('[data-query-toggle]');
    await toggle.scrollIntoViewIfNeeded();
    const before = await tile.boundingBox();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await toggle.click();
    const dlg = page.locator('dialog[data-query-dialog][open]');
    await dlg.waitFor();
    assert.deepEqual(await tile.boundingBox(), before, 'the card keeps its shape and place');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('ins-locked')), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'hidden');
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, 'the page behind does not scroll');
    assert.match(await dlg.locator('[data-cypher]').innerText(), /MATCH/);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-query-close')), '', 'focus is inside the dialog, on its X');
    const box = await dlg.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 1440 && box.y >= 0 && box.y + box.height <= 900, 'inside the window');
    // Esc
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-query-toggle')), '', 'focus returns to the button');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('ins-locked')), false);
    // the X
    await toggle.click();
    await dlg.waitFor();
    await dlg.locator('[data-query-close]').click();
    await dlg.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('[data-tile="loops"] [data-query-toggle]')), true);
    // the backdrop
    await toggle.click();
    await dlg.waitFor();
    await page.mouse.click(5, 5);
    await dlg.waitFor({ state: 'detached' });
    // every tile and strip card opens one
    for (const sel of ['[data-card="status"]', '[data-card="years"]', '[data-card="sectors"]', '[data-card="bands"]', '[data-tile="chains"]', '[data-tile="offshore"]', '[data-tile="address"]', '[data-tile="phoenix"]', '[data-tile="holdings"]']) {
      await page.locator(`${sel} [data-query-toggle]`).click();
      await dlg.waitFor();
      assert.ok((await dlg.locator('[data-query-title]').innerText()).length > 2, `${sel} names itself`);
      await page.keyboard.press('Escape');
      await dlg.waitFor({ state: 'detached' });
    }
  });
});

test('pop-up at 390: fits the window, the Cypher scrolls inside it, the X is a 44 px target', { skip: reason || false }, async () => {
  await open({ width: 390, height: 844 }, async (page) => {
    await page.locator('[data-tile="offshore"] [data-query-toggle]').click();
    const dlg = page.locator('dialog[data-query-dialog][open]');
    await dlg.waitFor();
    const box = await dlg.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844, `inside the window: ${JSON.stringify(box)}`);
    await page.waitForTimeout(500);           // the pop-up has finished opening
    const x = await dlg.locator('[data-query-close]').boundingBox();
    assert.ok(x.width >= 44 && x.height >= 44, `a close target: ${x.width}x${x.height}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'no sideways scroll');
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
  }, {});
});

test('tooltips: every kind of chart part shows its name, count and percent on hover and on keyboard focus, and Esc hides it', { skip: reason || false }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    const kinds = [
      ['column bar', '[data-tile="chains"] .ins-bar'],
      ['ranked row', '[data-tile="loops"] .ins-hbar'],
      ['map dot', '[data-tile="offshore"] circle[data-tip]'],
      ['two-series band', '[data-card="bands"] .ins-bar'],
      ['ring slice', '[data-card="status"] circle[data-tip]'],
      ['ring legend row', '[data-card="status"] .ins-donut li'],
      ['year column', '[data-card="years"] .ins-years li'],
      ['sector row', '[data-card="sectors"] .ins-pair-row[data-tip]'],
    ];
    for (const [name, sel] of kinds) {
      const el = page.locator(sel).first();
      await el.scrollIntoViewIfNeeded();
      // a ring slice is hovered on its stroke (the middle of its box is the hole, with the total in it)
      if (name === 'ring slice') { await page.waitForTimeout(900); const b = await el.boundingBox(); await page.mouse.move(b.x + b.width / 2 + 8, b.y + 3); } else await el.hover();
      await page.locator('.ins-tip[data-open]').waitFor();
      const hover = await tipText(page);
      assert.match(hover, /\d/, `${name}: a count`);
      assert.match(hover, /%/, `${name}: a percent`);
      const tipBox = await page.locator('.ins-tip[data-open]').boundingBox();
      assert.ok(tipBox.x >= 0 && tipBox.x + tipBox.width <= 1440 && tipBox.y >= 0, `${name}: the tooltip is inside the window`);
      await page.mouse.move(2, 2);
      await page.locator('.ins-tip[data-open]').waitFor({ state: 'detached' });
    }
    // keyboard: a chart is one stop, the arrows move through its parts, the tooltip says the same as on hover
    const first = page.locator('[data-tile="chains"] .ins-bar').first();
    await first.focus();
    await page.locator('.ins-tip[data-open]').waitFor();
    const a = await tipText(page);
    await page.keyboard.press('ArrowRight');
    const b = await tipText(page);
    assert.notEqual(a, b, 'the next bar says its own thing');
    assert.equal(await page.locator('[data-tile="chains"] .ins-bar[tabindex="0"]').count(), 1, 'one tab stop in the chart');
    await page.keyboard.press('Escape');
    await page.locator('.ins-tip[data-open]').waitFor({ state: 'detached' });
    await first.hover();
    assert.equal(await tipText(page), a, 'hover and focus say the same');
  });
});

test('entrance: a chart below the fold waits, then plays once when it scrolls into view', { skip: reason || false }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    const sel = '[data-tile="holdings"] .ins-chart-body';
    assert.equal(await page.locator(sel).getAttribute('data-anim'), 'wait', 'below the fold it is waiting');
    const h0 = await page.locator('[data-tile="holdings"] .ins-bar i').first().evaluate((i) => i.getBoundingClientRect().height);
    assert.ok(h0 < 3, `its bars have not grown yet: ${h0}`);
    await page.locator(sel).scrollIntoViewIfNeeded();
    await page.waitForFunction((s) => document.querySelector(s)?.getAttribute('data-anim') === 'go', sel);
    await page.waitForTimeout(1400);
    const h1 = await page.locator('[data-tile="holdings"] .ins-bar i').nth(0).evaluate((i) => i.getBoundingClientRect().height);
    assert.ok(h1 > 3, `the bars grew: ${h1}`);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(100);
    assert.equal(await page.locator(sel).getAttribute('data-anim'), 'go', 'it does not replay');
  });
});

test('reduced motion: no chart waits or moves, and the tooltips and the pop-up still work', { skip: reason || false }, async () => {
  await open({ width: 1440, height: 900 }, async (page) => {
    assert.equal(await page.locator('[data-anim]').count(), 0, 'nothing is set to animate');
    const h = await page.locator('[data-tile="holdings"] .ins-bar i').first().evaluate((i) => i.getBoundingClientRect().height);
    assert.ok(h > 3, `bars are drawn at once: ${h}`);
    const el = page.locator('[data-tile="chains"] .ins-bar').first();
    await el.scrollIntoViewIfNeeded();
    await el.hover();
    await page.locator('.ins-tip[data-open]').waitFor();
    assert.match(await tipText(page), /%/);
    await page.locator('[data-tile="loops"] [data-query-toggle]').click();
    await page.locator('dialog[data-query-dialog][open]').waitFor();
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('dialog[open]')).animationName), 'none');
    await page.keyboard.press('Escape');
  }, { reducedMotion: 'reduce' });
});

for (const theme of ['light', 'dark']) {
  test(`390 ${theme}: the jump bar is one row of chips that scrolls sideways, the current chip is in view, and the page does not scroll sideways`, { skip: reason || false }, async () => {
    await open({ width: 390, height: 844 }, async (page) => {
      const items = page.locator('.ins-jump-items');
      const dims = await items.evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
      assert.ok(dims.sw > dims.cw, `the row scrolls: ${dims.sw} > ${dims.cw}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
      const h = await page.locator('.ins-jump [data-jump]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      assert.ok(h.every((x) => x >= 44), `chips are 44 px or more: ${h}`);
      await page.locator('.ins-jump [data-jump="phoenix"]').click();
      await page.waitForFunction(() => document.querySelector('.ins-jump [aria-current]')?.getAttribute('data-jump') === 'phoenix');
      await page.waitForTimeout(900);
      const chip = await page.locator('.ins-jump [aria-current]').boundingBox();
      assert.ok(chip.x >= 0 && chip.x + chip.width <= 390, `the current chip is in view: ${chip.x}`);
    }, { theme });
  });
}
