// OWNER-1001 (owner #1001): the Save case box (the name field) and the Saved cases menu hang from their own button like the "?" box (OWNER-987), measured in a real browser at 1816 px and
// 390 px, in the light and the dark theme. Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium:
//   VEIL_CHROMIUM=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome node --test e2e/owner-1001.spec.mjs      (VEIL_E2E_PORT, default 4977; VEIL_E2E_DIST to serve another build;
//   VEIL_EVIDENCE=<dir> keeps screenshots)
// For each of the three boxes ("?", Save case, Saved cases) it reads where the button, the box and the pointer are and asserts: the box opens right under its own button on the button's start
// corner (the end corner where the start one would pass what clips it), the pointer is a small triangle joined to the box and aimed at the middle of the button, the box is inside the window
// and the stage that clips it and nothing covers it, it is already in place the first moment it is shown (reduced motion), it looks like the "?" box (border, radius, fill, shadow, gap, pointer),
// and it stays open, unmoved, while the mouse goes from the button down into the box and rests there.
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0. Never use getByRole here: every control is found by [data-control] or CSS.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = process.env.VEIL_E2E_DIST || fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4977);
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

/** Explore with its graph drawn; on a phone the sheet is opened, because the bar lives in it. */
async function openExplore(page, phone, hash = '#/explore') {
  await page.goto(`${ORIGIN}/${hash}`, { waitUntil: 'load' });
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
  const opener = page.locator('[data-control="sheet-open"]');
  if (phone && await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  await page.locator('[data-control="save-case"]').waitFor({ state: 'visible', timeout: 30_000 });
}
const shot = (page, name) => (EVIDENCE ? page.screenshot({ path: `${EVIDENCE}/${name}.png`, animations: 'disabled' }) : null);

// the three boxes: the "?" (the reference), Save case's name box, Saved cases' menu
const FACTS = { key: 'facts', label: 'the "?"', button: '[data-control="data-facts"]', box: '[data-facts="popover"]', tip: '[data-facts="tip"], [data-hang="tip"]' };
const SAVE = { key: 'save', label: 'Save case', button: '[data-control="save-case"]', box: '.explore-save-namebox', tip: '[data-hang="tip"]' };
const SAVED = { key: 'saved', label: 'Saved cases', button: '[data-control="saved-cases"]', box: '#explore-saved-cases', tip: '[data-hang="tip"]' };

/** Watch for the moment the box is first shown: a mutation observer fires as the render that shows it ends, before any frame is drawn, and records where the box is then. */
const arm = (page, cfg) => page.evaluate((c) => {
  window.__first = new Promise((resolve) => {
    const seen = () => { const b = document.querySelector(c.box); return b && !b.hasAttribute('hidden') && getComputedStyle(b).display !== 'none' ? b : null; };
    const o = new MutationObserver(() => { const b = seen(); if (!b) return; o.disconnect(); resolve(b.getBoundingClientRect().toJSON()); });
    o.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  });
}, cfg);

/** Where everything is, as the box is open: the button, the box, the pointer, what clips the box, the window, and how the box and its pointer are drawn. */
const read = (page, cfg) => page.evaluate((c) => {
  const rect = (e) => e.getBoundingClientRect().toJSON();
  const btn = document.querySelector(c.button);
  const box = document.querySelector(c.box);
  const tip = [...document.querySelectorAll(c.tip)].find((e) => btn.parentElement.contains(e)) ?? null;
  const hit = (r) => document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 30));
  const boxRect = rect(box);
  // the room the box has: the window, cut down by every ancestor that clips sideways (the graph stage, the phone sheet)
  let clip = { left: 0, right: innerWidth };
  for (let e = btn.parentElement; e; e = e.parentElement) {
    if (getComputedStyle(e).overflowX === 'visible') continue;
    const r = e.getBoundingClientRect();
    if (r.width === 0) continue;
    clip = { left: Math.max(clip.left, r.left), right: Math.min(clip.right, r.right) };
  }
  const cs = (e, props) => { const s = getComputedStyle(e); return Object.fromEntries(props.map((p) => [p, s[p]])); };
  return {
    button: rect(btn),
    pop: boxRect,
    tip: tip ? rect(tip) : null,
    tipHidden: !tip || tip.hasAttribute('hidden') || getComputedStyle(tip).display === 'none',
    align: box.getAttribute('data-align'),
    clip,
    vw: innerWidth, vh: innerHeight,
    onTop: box.contains(hit(boxRect)),
    fits: box.scrollWidth <= box.clientWidth + 1,
    expanded: btn.getAttribute('aria-expanded'),
    look: cs(box, ['borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderTopLeftRadius', 'backgroundColor', 'boxShadow']),
    tipLook: tip ? { ...cs(tip, ['width', 'height', 'borderTopColor', 'borderTopWidth', 'backgroundColor', 'transform']) } : null,
    rows: box.querySelectorAll('[data-saved="open"]').length,
  };
}, cfg);

/** Open the box with a click on its button and read it (with where it was the first moment it was shown). */
async function open(page, cfg) {
  await arm(page, cfg);
  await page.locator(cfg.button).click();
  const first = await page.evaluate(() => window.__first);
  await page.locator(cfg.box).waitFor({ state: 'visible', timeout: 10_000 });
  return { ...(await read(page, cfg)), first };
}

/** The pointer is a square turned 45 degrees, so its box is a diamond: its middle is x, and its upper corner is the tip. */
function check(label, cfg, f, { phone }) {
  const btnMid = f.button.left + f.button.width / 2;
  const tipMid = f.tip ? f.tip.left + f.tip.width / 2 : NaN;
  const atStart = Math.abs(f.pop.left - f.button.left) <= 1;
  const atEnd = Math.abs(f.pop.right - f.button.right) <= 1;
  assert.ok(!f.tipHidden, `${label}: the pointer is drawn`);
  assert.ok(f.pop.top >= f.button.bottom + 4 && f.pop.top <= f.button.bottom + 20, `${label}: the box top ${f.pop.top} is just under ${cfg.label} (bottom ${f.button.bottom})`);
  assert.ok(atStart || atEnd || phone, `${label}: the box hangs from a corner of ${cfg.label}: left ${f.pop.left} (button ${f.button.left}), right ${f.pop.right} (button ${f.button.right})`);
  if (f.align === 'end') assert.ok(atEnd || phone, `${label}: data-align=end puts the box's right edge ${f.pop.right} on the button's right edge ${f.button.right}`);
  assert.ok(Math.abs(tipMid - btnMid) <= 1.5, `${label}: the pointer's middle ${tipMid} aims at the middle of ${cfg.label} ${btnMid}`);
  assert.ok(tipMid >= f.pop.left + 10 && tipMid <= f.pop.right - 10, `${label}: the pointer sits on the box's top edge, clear of its rounded corner`);
  assert.ok(f.tip.top >= f.button.bottom && f.tip.top < f.pop.top, `${label}: the pointer's tip ${f.tip.top} is between the button (${f.button.bottom}) and the box (${f.pop.top})`);
  assert.ok(f.tip.bottom > f.pop.top, `${label}: the pointer is joined to the box (it reaches ${f.tip.bottom}, below the box top ${f.pop.top})`);
  assert.ok(f.tip.bottom - f.tip.top <= 16, `${label}: the pointer is small`);
  assert.ok(f.pop.left >= 0 && f.pop.right <= f.vw && f.pop.top >= 0 && f.pop.bottom <= f.vh, `${label}: the box is inside the window ${JSON.stringify(f.pop)}`);
  assert.ok(f.pop.left >= f.clip.left - 0.5 && f.pop.right <= f.clip.right + 0.5, `${label}: the box is inside what clips it ${JSON.stringify(f.clip)}`);
  assert.ok(f.onTop, `${label}: nothing covers the box`);
  assert.ok(f.fits, `${label}: no sideways scroll in the box`);
  assert.ok(Math.abs(f.first.left - f.pop.left) <= 0.5 && Math.abs(f.first.right - f.pop.right) <= 0.5, `${label}: the box is already in place the first moment it is shown ${JSON.stringify(f.first)}, not ${JSON.stringify(f.pop)} a frame later`);
  return atStart ? 'start' : atEnd ? 'end' : 'nudged';
}

/** The same look as the "?" box: border, radius, fill, shadow, the gap under the button, the pointer's size, border and fill. */
function sameLook(label, f, ref) {
  assert.deepEqual(f.look, ref.look, `${label}: the box is drawn like the "?" box`);
  assert.deepEqual(f.tipLook, ref.tipLook, `${label}: the pointer is drawn like the "?" pointer`);
  assert.ok(Math.abs((f.pop.top - f.button.bottom) - (ref.pop.top - ref.button.bottom)) <= 0.5, `${label}: the gap under the button ${f.pop.top - f.button.bottom} is the "?" box's ${ref.pop.top - ref.button.bottom}`);
  assert.ok(Math.abs((f.tip.bottom - f.pop.top) - (ref.tip.bottom - ref.pop.top)) <= 0.5, `${label}: the pointer reaches into the box as far as the "?" pointer does`);
}

/** The mouse goes from the button, down the gap and into the box, and rests there: the box stays open and does not move. */
async function holdUnderMouse(page, cfg, f, label) {
  const b = f.button;
  const p = f.pop;
  await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2);
  const x = p.left + Math.min(p.width / 2, 120);
  const y = p.top + Math.min(p.height / 2, 40);
  await page.mouse.move(x, y, { steps: 14 });
  await page.waitForTimeout(600);
  const now = await read(page, cfg);
  const under = await page.evaluate(([px, py, sel]) => document.querySelector(sel).contains(document.elementFromPoint(px, py)), [x, y, cfg.box]);
  assert.ok(under, `${label}: the mouse rests on the box`);
  assert.ok(!now.tipHidden, `${label}: the pointer is still drawn under the mouse`);
  assert.ok(Math.abs(now.pop.left - p.left) <= 0.5 && Math.abs(now.pop.top - p.top) <= 0.5, `${label}: the box did not move under the mouse`);
  if (cfg.key !== 'save') assert.equal(now.expanded, 'true', `${label}: ${cfg.label} still says it is open`);
  // and it is still there after the mouse crosses back over the button
  await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2, { steps: 8 });
  await page.waitForTimeout(200);
  assert.equal((await read(page, cfg)).tipHidden, false, `${label}: the box is still open with the mouse back on the button`);
}

const close = async (page, cfg) => {
  if (cfg.key === 'save') await page.locator('[data-control="case-name-cancel"]').click();
  else await page.locator(cfg.button).click();
  await page.locator(cfg.box).waitFor({ state: 'hidden', timeout: 10_000 });
  await page.mouse.move(2, 400);
};

for (const [width, height] of [[1816, 1098], [390, 844]]) {
  test(`${width} px: Save case and Saved cases open under their own button with a pointer at it, like the "?" box, in light and dark`, { skip }, async () => {
    const rows = [];
    await visit(width, height, async (page, { phone }) => {
      await openExplore(page, phone);
      let saved = false;
      for (const theme of ['light', 'dark']) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.mouse.move(2, 400);
        const reference = await open(page, FACTS);
        check(`${width} ${theme} the "?"`, FACTS, reference, { phone });
        await close(page, FACTS);
        for (const cfg of [SAVE, SAVED]) {
          const label = `${width} ${theme} ${cfg.label}`;
          if (cfg === SAVED && !saved) throw new Error('the case was not saved before the list was read');
          const f = await open(page, cfg);
          const corner = check(label, cfg, f, { phone });
          sameLook(label, f, reference);
          if (cfg === SAVED) assert.ok(f.rows >= 1, `${label}: the list shows the saved case (${f.rows} rows)`);
          await shot(page, `${cfg.key}-${width}-${theme}`);
          await holdUnderMouse(page, cfg, f, label);
          rows.push(`${label}: ${corner}, box ${Math.round(f.pop.left)}..${Math.round(f.pop.right)} x ${Math.round(f.pop.width)} px, ${Math.round(f.pop.top - f.button.bottom)} px under the button (${Math.round(f.button.left)}..${Math.round(f.button.right)}), pointer ${(f.tip.left + f.tip.width / 2 - (f.button.left + f.button.width / 2)).toFixed(1)} px off its middle`);
          if (cfg === SAVE && !saved) {
            // keep this case, so the list has a row
            await page.locator('[data-control="case-name"]').fill(`Brindle look ${width}`);
            await page.locator('[data-control="case-name-save"]').click();
            await page.locator('[data-control="case-name"]').waitFor({ state: 'detached', timeout: 10_000 });
            saved = true;
          } else await close(page, cfg);
        }
      }
    });
    console.log(rows.join('\n'));
  });
}
