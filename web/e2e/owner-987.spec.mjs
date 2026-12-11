// OWNER-987 (owner #986 and #987): three front-end defects, measured in a real browser. Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium:
//   VEIL_CHROMIUM=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome node --test e2e/owner-987.spec.mjs      (VEIL_E2E_PORT, default 4975; VEIL_E2E_DIST to serve another build;
//   VEIL_EVIDENCE=<dir> keeps screenshots)
//   1 the side panel, Ask and Trace: one default width (a quarter of the window, 336 px at the least, 512 px at the most), the same in both, and none of the old divider (the edge that resizes it since owner #1025 is
//     measured in e2e/owner-1025.spec.mjs); the chat's no-key area and
//     the key dialog fit that width
//   2 the "?" box: opens directly under the "?", its pointer (a small triangle joined to the box) aims at the middle of the "?", on the start corner while it fits and on the end corner
//     where it would not, always inside the window and inside the graph stage that clips it
//   3 the Saved cases button: its text reads (4.5:1 or more) under the pointer, closed and open, in the light and the dark theme
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0. Never use getByRole here: after an upload Insights draws about
// 142,000 elements and a role query blocks the page for a minute or more (OWNER-973-FIX), so every control is found by [data-control] or CSS.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = process.env.VEIL_E2E_DIST || fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4975);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const chrome = process.env.VEIL_CHROMIUM;
const EVIDENCE = process.env.VEIL_EVIDENCE || '';
const skip = !existsSync(`${DIST}/index.html`) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;
if (skip) console.log(`e2e skip: ${skip}`);

let server;
let browser;
before(async () => {
  if (skip) return;
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  server = await startServer({ dist: DIST, port: PORT });
  browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (EVIDENCE) mkdirSync(EVIDENCE, { recursive: true });
});
after(async () => { await browser?.close(); await server?.close(); });

/** A fresh page at the given size (reduced motion, so a transition is over the moment a state is read), every outside request refused. */
async function visit(width, height, fn) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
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
  try {
    await fn(page, { phone });
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally {
    await context.close();
  }
}

/** Explore with its graph drawn; on a phone the sheet is opened, because the bar and the chat live in it. */
async function openExplore(page, phone, hash = '#/explore') {
  await page.goto(`${ORIGIN}/${hash}`, { waitUntil: 'load' });
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
  const opener = page.locator('[data-control="sheet-open"]');
  if (phone && await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  await page.locator('[data-control="save-case"]').waitFor({ state: 'visible', timeout: 30_000 });
}
const shot = (page, name) => (EVIDENCE ? page.screenshot({ path: `${EVIDENCE}/${name}.png`, animations: 'disabled' }) : null);
const rect = (page, selector) => page.locator(selector).first().evaluate((e) => e.getBoundingClientRect().toJSON());

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 1 the side panel

const panelWidth = (page) => page.locator('.explore-chat').first().evaluate((e) => e.getBoundingClientRect().width);
// the old divider (#586, D-49) stays gone; since owner #1025 the panel's own edge (a role=separator with no icon, grip or button) resizes it, and e2e/owner-1025.spec.mjs measures that
const handles = (page) => page.evaluate(() => document.querySelectorAll('[data-split-handle], .explore-split').length);
const chooseMode = async (page, mode) => {
  await page.locator(`[data-explore="tabs"] [data-mode="${mode}"]`).click();
  await page.locator(`#explore-panel-${mode}:not([hidden])`).waitFor({ timeout: 30_000 });
};

/** What of the panel's content leaves it or is cut off inside it (a control past the panel's edge, text clipped by its own box, a sideways scroll). */
const strays = (page) => page.locator('.explore-chat').first().evaluate((panel) => {
  const box = panel.getBoundingClientRect();
  const out = [];
  for (const e of panel.querySelectorAll('button, a, p, h1, h2, h3, li, input, select, [data-chat="key-card"], [data-chat="key-gate"], [data-report] section')) {
    if (e.closest('[hidden]')) continue;
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.left < box.left - 0.5 || r.right > box.right + 0.5) out.push(`${e.tagName.toLowerCase()}.${e.className} ${Math.round(r.left)}..${Math.round(r.right)} outside ${Math.round(box.left)}..${Math.round(box.right)}`);
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') out.push(`${e.tagName.toLowerCase()}.${e.className} clips its text (${e.scrollWidth} > ${e.clientWidth})`);
  }
  if (panel.scrollWidth > panel.clientWidth + 1) out.push(`the panel scrolls sideways (${panel.scrollWidth} > ${panel.clientWidth})`);
  return out;
});

test('1 the side panel starts at one fixed width, the same for Ask and Trace, with none of the old divider', { skip }, async () => {
  const seen = [];
  for (const [width, height, want] of [[1816, 1098, 454], [1440, 900, 360], [1100, 800, 336], [2560, 1200, 512]]) {
    await visit(width, height, async (page) => {
      await openExplore(page, false);
      const ask = await panelWidth(page);
      assert.ok(Math.abs(ask - want) <= 1, `${width} px, Ask: panel ${ask} px, want ${want}`);
      assert.equal(await handles(page), 0, `${width} px, Ask: none of the old divider`);
      await chooseMode(page, 'relate');
      await page.locator('[data-report]').first().waitFor({ timeout: 60_000 });
      const trace = await panelWidth(page);
      assert.ok(Math.abs(trace - ask) <= 0.5, `${width} px: Trace ${trace} px is the same as Ask ${ask} px`);
      assert.equal(await handles(page), 0, `${width} px, Trace: none of the old divider`);
      assert.deepEqual(await strays(page), [], `${width} px: nothing in the Trace report leaves the panel`);
      seen.push(`${width}px: ${Math.round(ask)} px`);
      if (width === 1816) {
        const bar = await rect(page, '.explore-chat');
        // the owner's red line is at x = 1360 of 1816, about 25% from the right; the panel's own left edge is that far from the window's right edge less the 16 px page margin
        assert.ok(bar.left >= 1340 && bar.left <= 1362, `1816 px: the panel's left edge ${bar.left} is at the owner's line (about 1360)`);
        await shot(page, 'trace-1816');
      }
    });
  }
  console.log('panel widths', seen.join(', '));
});

test('1b the chat fits the fixed width: the no-key area and the key dialog', { skip }, async () => {
  for (const [width, height] of [[1816, 1098], [1440, 900], [1100, 800]]) {
    await visit(width, height, async (page) => {
      await openExplore(page, false);
      await page.locator('[data-chat="key-add"]').waitFor({ state: 'visible', timeout: 30_000 });
      const stray = await strays(page);
      assert.deepEqual(stray, [], `${width} px: nothing in the Ask panel leaves it`);
      await shot(page, `ask-${width}`);
      await page.locator('[data-chat="key-add"]').click();
      const dialog = page.locator('[data-chat="key-dialog"]');
      await dialog.waitFor({ state: 'visible', timeout: 10_000 });
      const d = await dialog.evaluate((e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight, fits: e.scrollWidth <= e.clientWidth + 1 }; });
      assert.ok(d.left >= 0 && d.right <= d.vw && d.top >= 0 && d.bottom <= d.vh, `${width} px: the key dialog is inside the window ${JSON.stringify(d)}`);
      assert.ok(d.fits, `${width} px: the key dialog has no sideways scroll`);
      await shot(page, `key-dialog-${width}`);
    });
  }
  await visit(390, 844, async (page, { phone }) => {
    await openExplore(page, phone);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, '390 px: the page does not scroll sideways (the phone sheet is as it was)');
    assert.equal(await handles(page), 0, '390 px: no divider');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 2 the "?" box

/** Open the box and read where everything is: the "?", the box, the pointer, the graph stage that clips the box, and what the window is. */
async function openFacts(page) {
  const button = page.locator('[data-control="data-facts"]');
  // The box's rect at the very first moment it is shown: a mutation observer fires as the render that shows it ends, before any frame is drawn. A reader's eye sees that first frame, so the box
  // must already be where it stays then (reduced motion once left it one frame at its unplaced spot: a 0.01 ms margin transition is still pending until the next frame).
  await page.evaluate(() => {
    const pop = document.querySelector('[data-facts="popover"]');
    window.__factsFirst = new Promise((resolve) => {
      new MutationObserver((_, o) => { if (pop.hasAttribute('hidden')) return; o.disconnect(); resolve(pop.getBoundingClientRect().toJSON()); }).observe(pop, { attributes: true, attributeFilter: ['hidden'] });
    });
  });
  await button.click();
  const first = await page.evaluate(() => window.__factsFirst);
  await page.locator('[data-facts="popover"]').waitFor({ state: 'visible', timeout: 10_000 });
  return page.evaluate((first) => {
    const box = (e) => e.getBoundingClientRect().toJSON();
    const pop = document.querySelector('[data-facts="popover"]');
    const hit = (r) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const popBox = box(pop);
    const stage = document.querySelector('.explore-stage');
    const tipEl = document.querySelector('[data-facts="tip"]');
    return {
      first,
      button: box(document.querySelector('[data-control="data-facts"]')),
      pop: popBox,
      tip: box(tipEl),
      tipHidden: tipEl.hasAttribute('hidden') || getComputedStyle(tipEl).display === 'none',
      align: pop.getAttribute('data-align'),
      stage: stage && getComputedStyle(stage).overflow !== 'visible' && stage.contains(pop) ? box(stage) : null,
      vw: innerWidth, vh: innerHeight,
      onTop: pop.contains(hit(popBox)),
      fits: pop.scrollWidth <= pop.clientWidth + 1,
    };
  }, first);
}

/** The pointer is a square turned 45 degrees, so its box is a diamond: its middle is x, and its upper corner is the tip. */
function check(label, f, want) {
  const btnMid = f.button.left + f.button.width / 2;
  const tipMid = f.tip.left + f.tip.width / 2;
  assert.equal(f.align, want, `${label}: the box is anchored on the ${want} corner of the "?" (${f.align})`);
  assert.ok(!f.tipHidden, `${label}: the pointer is drawn`);
  assert.ok(f.pop.top >= f.button.bottom + 4 && f.pop.top <= f.button.bottom + 20, `${label}: the box top ${f.pop.top} is just under the "?" (bottom ${f.button.bottom})`);
  if (want === 'start') assert.ok(Math.abs(f.pop.left - f.button.left) <= 1, `${label}: the box's left edge ${f.pop.left} is on the "?" left edge ${f.button.left}`);
  else assert.ok(Math.abs(f.pop.right - f.button.right) <= 1, `${label}: the box's right edge ${f.pop.right} is on the "?" right edge ${f.button.right}`);
  assert.ok(Math.abs(tipMid - btnMid) <= 1.5, `${label}: the pointer's middle ${tipMid} aims at the middle of the "?" ${btnMid}`);
  assert.ok(tipMid >= f.pop.left + 10 && tipMid <= f.pop.right - 10, `${label}: the pointer sits on the box's top edge, clear of its rounded corner`);
  assert.ok(f.tip.top >= f.button.bottom && f.tip.top < f.pop.top, `${label}: the pointer's tip ${f.tip.top} is between the "?" (${f.button.bottom}) and the box (${f.pop.top})`);
  assert.ok(f.tip.bottom > f.pop.top, `${label}: the pointer is joined to the box (it reaches ${f.tip.bottom}, below the box top ${f.pop.top})`);
  assert.ok(f.tip.bottom - f.tip.top <= 16, `${label}: the pointer is small`);
  assert.ok(f.pop.left >= 0 && f.pop.right <= f.vw && f.pop.top >= 0 && f.pop.bottom <= f.vh, `${label}: the box is inside the window ${JSON.stringify(f.pop)}`);
  if (f.stage) assert.ok(f.pop.left >= f.stage.left - 0.5 && f.pop.right <= f.stage.right + 0.5, `${label}: the box is inside the graph stage that clips it`);
  assert.ok(f.onTop, `${label}: nothing covers the box`);
  assert.ok(f.fits, `${label}: no sideways scroll in the box`);
  assert.ok(Math.abs(f.first.left - f.pop.left) <= 0.5 && Math.abs(f.first.right - f.pop.right) <= 0.5, `${label}: the box is already in place the first moment it is shown ${JSON.stringify(f.first)}, not ${JSON.stringify(f.pop)} a frame later`);
}

test('2 the "?" box opens under the "?", its pointer aims at it, on the corner that keeps it on screen', { skip }, async () => {
  const corners = new Set();
  for (const [width, height, label] of [[1816, 1098, '1816'], [1440, 900, '1440'], [1100, 800, '1100'], [960, 800, '960'], [700, 800, '700']]) {
    await visit(width, height, async (page) => {
      await openExplore(page, false);
      const f = await openFacts(page);
      const want = f.pop.left - f.button.left <= 1 && f.pop.left - f.button.left >= -1 ? 'start' : 'end';
      corners.add(want);
      check(label, f, want);
      await shot(page, `facts-${label}`);
    });
  }
  assert.ok(corners.has('start') && corners.has('end'), `both corners were exercised (${[...corners]})`);
  // a phone: the box in the sheet bar, still under the "?", pointing at it, inside the screen
  await visit(390, 844, async (page, { phone }) => {
    await openExplore(page, phone);
    const f = await openFacts(page);
    const want = Math.abs(f.pop.left - f.button.left) <= 1 ? 'start' : 'end';
    const btnMid = f.button.left + f.button.width / 2;
    const tipMid = f.tip.left + f.tip.width / 2;
    assert.ok(f.first.left >= 0 && f.first.right <= f.vw, `390 px: the box is inside the screen the first moment it is shown ${JSON.stringify(f.first)}`);
    assert.ok(f.pop.left >= 0 && f.pop.right <= f.vw, `390 px: the box is inside the screen ${JSON.stringify(f.pop)}`);
    assert.ok(f.pop.top >= f.button.bottom, '390 px: the box is below the "?"');
    assert.ok(Math.abs(tipMid - btnMid) <= 1.5, `390 px: the pointer's middle ${tipMid} aims at the "?" ${btnMid} (${want})`);
    assert.ok(f.onTop && f.fits, '390 px: nothing covers the box and it does not scroll sideways');
    await shot(page, 'facts-390');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// 3 the Saved cases button under the pointer

/** WCAG contrast of two [r, g, b, a] colours (a over white is not needed: every surface here is opaque). */
const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** What the reader sees behind the button's text: the hover wash (the ::before layer, at its opacity) laid over the button's own fill. */
const readOnce = (page) => page.locator('[data-control="saved-cases"]').evaluate((b) => {
  const num = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  const fill = num(getComputedStyle(b).backgroundColor);
  const wash = getComputedStyle(b, '::before');
  const w = num(wash.backgroundColor);
  const a = Number(wash.opacity) * (w.length > 3 ? w[3] : 1);
  const behind = [0, 1, 2].map((i) => Math.round(w[i] * a + fill[i] * (1 - a)));
  const label = b.querySelector('.explore-save-label');
  return { text: num(getComputedStyle(b).color).slice(0, 3), labelText: num(getComputedStyle(label).color).slice(0, 3), behind, washOpacity: Number(wash.opacity), expanded: b.getAttribute('aria-expanded') };
});

/** The same, read once the drawn text has caught up with the button's colour (a child can lag the button by a few frames after a state change). */
async function readButton(page) {
  let s;
  for (let i = 0; i < 40; i++) {
    s = await readOnce(page);
    if (s.labelText.join() === s.text.join()) return s;
    await page.waitForTimeout(100);
  }
  return s;
}

test('3 the Saved cases text reads under the pointer, closed and open, in light and dark', { skip }, async () => {
  const rows = [];
  await visit(1816, 1098, async (page) => {
    await openExplore(page, false);
    const button = page.locator('[data-control="saved-cases"]');
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.mouse.move(5, 600); // the pointer starts away from the button, and the list is closed
      if (await button.getAttribute('aria-expanded') === 'true') { await button.click(); await page.mouse.move(5, 600); }
      const rest = await readButton(page);
      await button.hover();
      const hovered = await readButton(page);
      await button.click(); // opens the list; the pointer stays on the button
      await page.locator('#explore-saved-cases:not([hidden])').waitFor({ timeout: 10_000 });
      const openHovered = await readButton(page);
      await shot(page, `saved-open-hover-${theme}`);
      await page.mouse.move(5, 600);
      const open = await readButton(page);
      await button.hover();
      await button.click(); // closes it again
      for (const [state, s] of [['at rest', rest], ['hover', hovered], ['open, pointer on it', openHovered], ['open, pointer away', open]]) {
        const c = contrast(s.text, s.behind);
        rows.push(`${theme} ${state}: ${c.toFixed(2)}`);
        assert.equal(s.labelText.join(), s.text.join(), `${theme} ${state}: the label is the button's colour`);
        assert.ok(c >= 4.5, `${theme} ${state}: Saved cases text ${s.text} on ${s.behind} is ${c.toFixed(2)}:1, needs 4.5:1`);
      }
      assert.equal(hovered.washOpacity, 1, `${theme}: the hover wash still shows on a closed button`);
      assert.equal(openHovered.washOpacity, 0, `${theme}: the wash is off while the list is open`);
      assert.equal(openHovered.expanded, 'true');
    }
  });
  console.log(rows.join('\n'));
});
