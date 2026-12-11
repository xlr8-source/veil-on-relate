// OWNER-1019 B (owner #1019): the copy button beside the company name in Insights > Ranked list > Selected company, proved in a real browser.
// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium:
//   VEIL_CHROMIUM=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome node --test e2e/copy-name-1019.spec.mjs        (VEIL_E2E_PORT, default 4976)
//   VEIL_E2E_SHOTS=<dir>   optional: a picture of the title row in each theme is written there
//   1 the button copies the exact name (the browser's own clipboard, granted), says "Copy name" on hover and "Copied" after, and the name pasted into Trace finds that company
//   2 the keyboard: a Tab from the name reaches the button with a visible focus ring; Enter copies, and Space copies
//   3 light and dark: the icon, the hover and the focus ring read (the icon and its hover 4.5:1, the ring 3:1), the button is 32 px (44 px on a phone), the name's first line and the icon share a middle, and a long name leaves nothing off the card
// The page runs against the demo's Relate in the tab (live). Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4976);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.VEIL_E2E_SHOTS || '';
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

async function visit(width, height, fn) {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
    const foreign = [];
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await fn(page);
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally {
    await browser.close();
    await server.close();
  }
}

/** Insights with its reads running (live) and the selected-company pane drawn. Not a role query: the list can hold every company (a getByRole over it blocks the page for a minute, P-31). */
async function openInsights(page) {
  await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
  await page.locator('main[data-route="insights"] .ins-door[data-door="live"]').waitFor({ state: 'attached', timeout: 240_000 });
  await page.locator('[data-pane] [data-copy-name]').waitFor({ state: 'attached', timeout: 60_000 });
}

const paneName = (page) => page.locator('[data-pane] h3').evaluate((h) => h.textContent);
const readClipboard = (page) => page.evaluate(() => navigator.clipboard.readText());
const setClipboard = (page, text) => page.evaluate((t) => navigator.clipboard.writeText(t), text);
const shot = async (page, name) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.locator('[data-pane]').screenshot({ path: `${SHOTS}/${name}.png` });
};
const tip = (page) => page.locator('.ins-tip[data-open]');

test('1 the button copies the exact name, says Copy name then Copied, and the name pasted into Trace finds the company', { skip, timeout: 400_000 }, async () => {
  await visit(1440, 900, async (page) => {
    await openInsights(page);
    const name = await paneName(page);
    assert.ok(name.length > 2, `the pane shows a company: ${JSON.stringify(name)}`);
    const button = page.locator('[data-pane] [data-copy-name]');
    assert.equal(await button.evaluate((b) => b.tagName), 'BUTTON');
    assert.equal(await button.getAttribute('type'), 'button');
    assert.equal(await button.getAttribute('aria-label'), 'Copy name');
    assert.equal(await button.locator('svg.ins-ico').count(), 1, 'the icon is the page\'s own set');
    await setClipboard(page, 'before the press');
    await button.hover();
    await tip(page).waitFor({ timeout: 5000 });
    assert.equal(await tip(page).locator('b').innerText(), 'Copy name', 'the tooltip on hover');
    await button.click();
    assert.equal(await readClipboard(page), name, 'the clipboard holds the exact name');
    await page.locator('[data-pane] [data-copy-name][data-copied]').waitFor({ timeout: 5000 });
    assert.equal(await tip(page).locator('b').innerText(), 'Copied', 'the open tooltip says Copied');
    assert.equal(await page.locator('[data-pane] [role="status"]').innerText(), 'Copied', 'a status line says it too');
    await page.locator('[data-pane] [data-copy-name]:not([data-copied])').waitFor({ timeout: 6000 });
    assert.equal(await tip(page).locator('b').innerText(), 'Copy name', 'back to Copy name');
    assert.equal(await page.locator('[data-pane] [role="status"]').innerText(), '');

    // Trace: the name is pasted into its search box and the company is found
    await page.evaluate(() => { location.hash = '#/explore'; });
    await page.getByRole('tab', { name: 'Trace', exact: true }).click({ timeout: 120_000 });
    const report = page.locator('[data-report]');
    const search = page.getByRole('searchbox', { name: 'Find a company, person or holding' });
    await search.waitFor({ timeout: 120_000 });
    await search.click();
    await page.keyboard.press('Control+V');
    await page.waitForFunction((n) => document.querySelector('[data-report] input[type="search"], [data-report] [role="searchbox"]')?.value === n, name, { timeout: 5000 });
    const match = report.getByRole('list', { name: 'Matching subjects' }).getByRole('button', { name: `${name} Company`, exact: true });
    await match.waitFor({ timeout: 60_000 });
    await match.click();
    await report.getByRole('heading', { name, exact: true }).waitFor({ timeout: 60_000 });
  });
});

test('2 the keyboard: Tab from the name reaches the button with a focus ring, Enter copies, Space copies', { skip, timeout: 400_000 }, async () => {
  await visit(1440, 900, async (page) => {
    await openInsights(page);
    const name = await paneName(page);
    const button = page.locator('[data-pane] [data-copy-name]');
    await page.locator('[data-pane] h3').click();           // the reader's place is the name; the next Tab is the button
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-copy-name')), true, 'Tab from the name lands on the copy button');
    const ring = await button.evaluate((b) => { const s = getComputedStyle(b); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), focusVisible: b.matches(':focus-visible') }; });
    assert.ok(ring.focusVisible && ring.style !== 'none' && ring.width >= 2, `a visible focus ring ${JSON.stringify(ring)}`);
    await tip(page).waitFor({ timeout: 5000 });
    assert.equal(await tip(page).locator('b').innerText(), 'Copy name', 'the keyboard focus shows the tooltip');
    for (const key of ['Enter', 'Space']) {
      await page.locator('[data-pane] [data-copy-name]:not([data-copied])').waitFor({ timeout: 6000 });
      await setClipboard(page, `before ${key}`);
      await page.keyboard.press(key);
      await page.locator('[data-pane] [data-copy-name][data-copied]').waitFor({ timeout: 5000 });
      assert.equal(await readClipboard(page), name, `${key} copies the exact name`);
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-copy-name')), true, `${key} leaves the focus on the button`);
    }
  });
});

// WCAG contrast of two [r, g, b] colours
const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** The button's icon colour, its fill, the ring's colour and what the card is behind it, all as [r, g, b] (a canvas turns any CSS colour into sRGB), with its box and the name's first line. */
const readButton = (page) => page.locator('[data-pane] [data-copy-name]').evaluate((b) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (css) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = css; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data]; };
  const s = getComputedStyle(b);
  let card = b.parentElement, back = rgba(getComputedStyle(card).backgroundColor);
  while (card && back[3] < 250) { card = card.parentElement; back = card ? rgba(getComputedStyle(card).backgroundColor) : [255, 255, 255, 255]; }
  const fill = rgba(s.backgroundColor);
  const r = b.getBoundingClientRect(), h3 = b.parentElement.querySelector('h3'), hr = h3.getBoundingClientRect(), pane = b.closest('[data-pane]').getBoundingClientRect();
  const line = parseFloat(getComputedStyle(h3).lineHeight);
  const ico = b.querySelector('svg').getBoundingClientRect();
  return {
    icon: rgba(s.color).slice(0, 3), fill: fill[3] > 250 ? fill.slice(0, 3) : null, back: back.slice(0, 3), ring: rgba(s.outlineColor).slice(0, 3),
    box: { w: r.width, h: r.height, left: r.left, right: r.right }, iconMidY: ico.top + ico.height / 2, lineMidY: hr.top + line / 2,
    pane: { left: pane.left, right: pane.right }, paneOverflow: b.closest('[data-pane]').scrollWidth - b.closest('[data-pane]').clientWidth, h3: { left: hr.left, right: hr.right },
    ringStyle: s.outlineStyle, ringWidth: parseFloat(s.outlineWidth), cursor: s.cursor,
  };
});

for (const theme of ['light', 'dark']) {
  test(`3 ${theme}: the icon, the hover and the focus ring read; the button is 32 px; the icon sits on the name's first line; a long name leaves nothing off the card`, { skip, timeout: 400_000 }, async () => {
    await visit(1440, 900, async (page) => {
      await openInsights(page);
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.mouse.move(5, 5);
      const button = page.locator('[data-pane] [data-copy-name]');
      await page.waitForTimeout(400);
      const rest = await readButton(page);
      const cRest = contrast(rest.icon, rest.back);
      assert.ok(cRest >= 4.5, `${theme}: the icon at rest ${rest.icon} on ${rest.back} is ${cRest.toFixed(2)}:1, needs 4.5:1`);
      assert.ok(Math.abs(rest.box.w - 32) <= 0.5 && Math.abs(rest.box.h - 32) <= 0.5, `${theme}: a 32 px button, got ${rest.box.w} x ${rest.box.h}`);
      assert.ok(Math.abs(rest.iconMidY - rest.lineMidY) <= 1.5, `${theme}: the icon's middle ${rest.iconMidY} is on the name's first line ${rest.lineMidY}`);
      assert.ok(rest.box.left >= rest.h3.left && rest.box.right <= rest.pane.right, `${theme}: the button is beside the name and on the card`);
      assert.equal(rest.cursor, 'pointer');
      await shot(page, `pane-${theme}-rest`);
      await button.hover();
      await page.waitForTimeout(400);
      const hover = await readButton(page);
      const cHover = contrast(hover.icon, hover.fill ?? hover.back);
      assert.ok(hover.fill, `${theme}: the hover has a fill`);
      assert.ok(cHover >= 4.5, `${theme}: the icon on hover ${hover.icon} on ${hover.fill} is ${cHover.toFixed(2)}:1, needs 4.5:1`);
      await shot(page, `pane-${theme}-hover`);
      await page.mouse.move(5, 5);
      await button.focus();
      await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');   // a keyboard focus, so :focus-visible matches
      await page.waitForTimeout(400);
      const focus = await readButton(page);
      const cRing = contrast(focus.ring, focus.back);
      assert.ok(focus.ringStyle !== 'none' && focus.ringWidth >= 2, `${theme}: the focus ring is drawn ${focus.ringStyle} ${focus.ringWidth}`);
      assert.ok(cRing >= 3, `${theme}: the focus ring ${focus.ring} on ${focus.back} is ${cRing.toFixed(2)}:1, needs 3:1`);
      await shot(page, `pane-${theme}-focus`);
      await button.evaluate((b) => b.blur());
      // the longest name in the list: it wraps, the button stays beside its first line and nothing is pushed off the card
      const longest = await page.evaluate(() => {
        let best = null;
        for (const row of document.querySelectorAll('[data-row]')) { const t = row.querySelector('button.ins-co b')?.textContent ?? ''; if (t && (!best || t.length > best.t.length)) best = { id: row.getAttribute('data-row'), t }; }
        return best;
      });
      assert.ok(longest, 'the list has a company');
      await page.locator(`[data-row="${longest.id}"] button.ins-co`).click();
      await page.waitForFunction((id) => document.querySelector(`[data-row="${id}"]`)?.getAttribute('aria-selected') === 'true', longest.id);
      await page.waitForFunction((n) => document.querySelector('[data-pane] h3')?.textContent === n, longest.t);
      const long = await readButton(page);
      assert.ok(long.paneOverflow <= 0, `${theme}: the card does not scroll sideways with "${longest.t}" (${long.paneOverflow})`);
      assert.ok(long.box.right <= long.pane.right && long.h3.right <= long.box.left + 0.5, `${theme}: the name ends before the button, the button before the card's edge`);
      assert.ok(Math.abs(long.iconMidY - long.lineMidY) <= 1.5, `${theme}: the icon is on the first line of "${longest.t}"`);
      await shot(page, `pane-${theme}-long`);
    });
  });
}

test('3 a phone: the button is a 44 px target on one row with the name, and nothing scrolls sideways', { skip, timeout: 400_000 }, async () => {
  await visit(390, 844, async (page) => {
    await openInsights(page);
    const phone = await readButton(page);
    assert.ok(phone.box.w >= 43.5 && phone.box.h >= 43.5, `390 px: a 44 px target, got ${phone.box.w} x ${phone.box.h}`);
    assert.ok(Math.abs(phone.iconMidY - phone.lineMidY) <= 1.5, '390 px: the icon is on the first line of the name');
    assert.ok(phone.box.right <= phone.pane.right, '390 px: the button is on the card');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(wide <= 0, `390 px: no sideways scroll (${wide})`);
  });
});
