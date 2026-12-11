// Owner #829 rows P2 to P6 in the browser. The P2 rows (the Insights section bar, at 1440 and 390 px, with and without smooth scroll) are the gate of the P2 lane
// and live only here: no other spec checks the bar's scroll order or a smooth trip. P7, the fresh-clone rename, has no row here: make fresh-clone-check runs it.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';

const dist = fileURLToPath(new URL('../dist-site/', import.meta.url));
const port = Number(process.env.VEIL_E2E_PORT ?? 4988);
const origin = `http://127.0.0.1:${port}`;
const evidence = process.env.VEIL_P2P7_EVIDENCE;
let session;

async function start() {
  const server = await startServer({ dist, port });
  try {
    const browser = await chromium.launch({
      executablePath: process.env.VEIL_CHROMIUM,
      args: ['--no-sandbox', '--disable-gpu'],
    });
    return { browser, server };
  } catch (error) {
    await server.close();
    throw error;
  }
}

after(async () => {
  if (!session) return;
  const { browser, server } = await session;
  try { await browser.close(); } finally { await server.close(); }
});

async function visit(route, inspect, { width = 1440, theme = 'light', motion = 'reduce' } = {}) {
  const { browser } = await (session ??= start());
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, reducedMotion: motion, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.addInitScript(() => { window.Worker = undefined; });
  try {
    const page = await context.newPage();
    const path = route === 'how' ? 'how-it-works' : route;
    await page.goto(`${origin}/#/${path}`);
    await page.locator(`[data-route="${route}"]`).waitFor();
    await inspect(page);
  } finally {
    await context.close();
  }
}

async function still(page, name) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/${name}.png` });
}

// P2 (owner #829 #872): the section bar lights exactly the section in view while the page scrolls (every section, in page order, none skipped), and a click scrolls there and lights it.
// The recorded page (Worker withheld) has a People notice between Holdings and the ranked list, so People is a chip and a section there too.
const sections = ['dataset', 'loops', 'chains', 'offshore', 'address', 'phoenix', 'holdings', 'people', 'queue'];

/** Scroll from the top to the end in 16 px steps and read the lit chip at each stop: the lit chips in order of first sight, how many chips were lit at a stop, and whether the lit section was in view. */
const scrollPass = page => page.evaluate(async () => {
  const seen = [];
  const bad = [];
  let most = 0;
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const limit = document.documentElement.scrollHeight - innerHeight;
  const first = document.querySelector('.ins-jump [data-jump]').dataset.jump;
  window.scrollTo(0, 0);
  for (let wait = 0; wait < 30 && document.querySelector('.ins-jump [aria-current="location"]')?.dataset.jump !== first; wait++) await frame();
  if (document.querySelector('.ins-jump [aria-current="location"]')?.dataset.jump !== first) bad.push(`0: the first section is not lit at the top`);
  for (let top = 0; top <= limit + 16; top += 16) {
    window.scrollTo(0, top);
    await frame();
    const lit = document.querySelectorAll('.ins-jump [aria-current="location"]');
    most = Math.max(most, lit.length);
    const id = lit[0]?.dataset.jump;
    if (!id) { bad.push(`${Math.round(scrollY)}: no chip is lit`); continue; }
    if (!seen.includes(id)) seen.push(id);
    const bar = document.querySelector('.ins-jump').getBoundingClientRect();
    const box = document.getElementById(id).closest('[data-tile], section').getBoundingClientRect();
    // the headline row above the first section has no chip, so the first chip stays lit until its section has come up from below
    const ahead = id === document.querySelector('.ins-jump [data-jump]').dataset.jump && box.top >= bar.bottom;
    if (!ahead && !(box.bottom > bar.bottom && box.top < innerHeight)) bad.push(`${Math.round(scrollY)}: ${id} is lit but its section is not in view`);
  }
  return { seen, bad, most };
});

for (const width of [1440, 390]) {
  test(`P2 scroll lights every Insights section in order and a click lights its own at ${width}px`, async () => {
    await visit('insights', async page => {
      const nav = page.locator('.ins-jump');
      await nav.waitFor();
      await page.locator('[data-recorded]').waitFor();
      await page.locator('#people').waitFor({ state: 'attached' });
      assert.deepEqual(await nav.locator('[data-jump]').evaluateAll(items => items.map(item => item.dataset.jump)), sections);
      const pass = await scrollPass(page);
      assert.deepEqual(pass.seen, sections, 'scrolling lights each section once, in page order');
      assert.deepEqual(pass.bad, [], 'the lit chip is the section in view');
      assert.equal(pass.most, 1, 'exactly one chip is lit at a time');
      for (const id of sections) {
        await nav.locator(`[data-jump="${id}"]`).click();
        await page.waitForFunction(id => document.querySelector('.ins-jump [aria-current="location"]')?.dataset.jump === id, id);
        await page.waitForTimeout(250);   // the scroll events of the jump itself must not hand the mark to a neighbour
        assert.equal(await page.locator('.ins-jump [aria-current="location"]').evaluateAll(items => items.map(item => item.dataset.jump).join()), id, `${id} stays lit after its click`);
        assert.ok(await page.evaluate(id => {
          const bar = document.querySelector('.ins-jump').getBoundingClientRect();
          const box = document.getElementById(id).closest('[data-tile], section').getBoundingClientRect();
          return box.bottom > bar.bottom && box.top < innerHeight;
        }, id), `${id} is in view after its click`);
        if (id === 'offshore') await still(page, `insights-jump-${width}`);
      }
      // a click leaves nothing behind: scrolling on from the last click lights the sections in order again
      assert.deepEqual((await scrollPass(page)).seen, sections, 'scrolling after clicks lights each section in order');
    }, { width });
  });
}

// P2 with smooth scroll (the owner's browser, review TRAIN1 P1-1): from the page end, each chip clicked in turn up the page keeps its own mark the whole way and still holds it once the page has landed.
/** Jump to the page end, click a chip, and read the lit chip every frame (from the first, once the click has rendered) until the page has stopped for 10 frames: the lit chips seen, in order, without repeats, and the frames the page moved on. */
const smoothTrip = (page, id) => page.evaluate(async id => {
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const lit = () => [...document.querySelectorAll('.ins-jump [aria-current="location"]')].map(item => item.dataset.jump).join() || '(none)';
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  for (let i = 0; i < 5; i++) await frame();
  const seen = [];
  const note = () => { const now = lit(); if (seen.at(-1) !== now) seen.push(now); };
  document.querySelector(`.ins-jump [data-jump="${id}"]`).click();
  let still = 0;
  let moved = 0;
  let last = scrollY;
  for (let i = 0; i < 600 && still < 10; i++) {
    await frame();
    note();
    still = scrollY === last ? still + 1 : (moved++, 0);
    last = scrollY;
  }
  return { seen, moved };
}, id);

for (const width of [1440, 390]) {
  test(`P2 with smooth scroll a click from the page end lights its own section the whole way at ${width}px`, async () => {
    await visit('insights', async page => {
      await page.locator('.ins-jump').waitFor();
      await page.locator('[data-recorded]').waitFor();
      await page.locator('#people').waitFor({ state: 'attached' });
      assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), false, 'motion is not reduced');
      for (const id of [...sections].reverse()) {
        const { seen, moved } = await smoothTrip(page, id);
        assert.deepEqual(seen, [id], `${id}: the only chip lit from the click to the landing`);
        if (id === sections[0]) assert.ok(moved > 1, `${id}: the longest trip moves the page over ${moved} frames, more than one (smooth scroll is on)`);
      }
    }, { width, motion: 'no-preference' });
  });
}

const luminance = color => {
  const [r, g, b] = color.match(/[\d.]+/g).map(Number).map(value => {
    const ratio = value / 255;
    return ratio <= 0.04045 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

for (const theme of ['light', 'dark']) {
  test(`P3 Insights Retry meets 4.5:1 in ${theme}`, async () => {
    await visit('insights', async page => {
      // The app reads its theme from <html data-theme>, set by the header switch; colorScheme alone does not change it.
      const toggle = page.locator('[data-control="theme"]');
      if (theme === 'dark') await toggle.click();
      await page.waitForFunction(want => document.documentElement.dataset['theme'] === want, theme);
      assert.equal(await toggle.getAttribute('aria-pressed'), theme === 'dark' ? 'true' : 'false');
      const retry = page.getByRole('button', { name: 'Retry', exact: true }).first();
      await retry.waitFor();
      const [foreground, background] = await retry.evaluate(button => {
        const style = getComputedStyle(button);
        return [style.color, style.backgroundColor];
      });
      const [dark, light] = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
      assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, `${foreground} on ${background}`);
      await still(page, `insights-retry-${theme}`);
    }, { theme });
  });
}

const stations = ['build', 'tab', 'terminal'];
const highlighted = page => page.locator('[data-how="stations"] .how-art').evaluateAll(items =>
  items.map(item => getComputedStyle(item).outlineStyle === 'solid'));

test('P4 How rail reaches every card and scrolling leaves the drawings alone', async () => {
  await visit('how', async page => {
    for (const id of stations) {
      await page.locator(`[data-goto="how-${id}"]`).click();
      await page.mouse.move(0, 0);
      const card = page.locator(`[data-station="${id}"]`);
      const box = await card.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height / 2 < 900);
      assert.deepEqual(await highlighted(page), [false, false, false]);
      assert.equal(await page.locator('[data-how="stations"][data-story]').count(), 0);
      if (id === 'tab') await still(page, 'how-step-2');
    }
  });
});

test('P5 hovering each How card heading highlights only its drawing', async () => {
  await visit('how', async page => {
    for (const [index, id] of stations.entries()) {
      const card = page.locator(`[data-station="${id}"]`);
      await card.getByRole('heading', { level: 2 }).hover();
      assert.deepEqual(await highlighted(page), stations.map((_, i) => i === index));
      await still(page, `how-hover-${id}`);
      await page.mouse.move(0, 0);
      assert.deepEqual(await highlighted(page), [false, false, false]);
    }
  });
});

test('P6 How shows the dependency install before the Insights check', async () => {
  await visit('how', async page => {
    const commands = await page.locator('[data-section="runs"] [data-command]').evaluateAll(items => items.map(item => item.dataset.command));
    assert.deepEqual(commands, ['make verify', 'npm --prefix web ci', 'make insights-check']);
  });
});
