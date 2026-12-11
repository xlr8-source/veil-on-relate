// OWNER-963-UI (owner #963): the clean-up of Explore, Trace and Insights, proved in a real browser. Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium:
//   VEIL_CHROMIUM=$HOME/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome node --test e2e/data-facts.spec.mjs        (VEIL_E2E_PORT, default 4994)
//   1 the bar: with the "?" button added, every control of the Save group and the toggle stay on the tabs' line (no wrap) every 20 px from 1920 down to 641 px, in Ask and in Trace
//   2 the facts box (the "?" button right of Save case): its words for the demo, the keyboard (the button is next in the tab order, the box takes the focus, Escape closes it and the
//     focus goes back, a press outside closes it), and no sideways scroll at 1440, 960 and 390 px (P-45), the box fully inside the window
//   3 nothing is drawn as text over the graph; no "Show as a list", no "Open question form", no stats strip
//   4 a file of the visitor (small.rl: 34 companies): the box says its name and its own figures, with no "Fictional data". (Insights' list on a file is proved in Chromium by
//     e2e/insights-upload.spec.mjs and at unit level with the real engine, src/insights/otherStore.test.ts.)
//   5 Insights "Which companies first?" lists every company of the demo (488), in one scrolling box under a header that stays, with no sideways scroll at 1440, 960 and 390 px
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const SMALL = fileURLToPath(new URL('../../tests/fixtures/byod/small.rl', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4994);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;
const DEMO_COMPANIES = 488;
// every 20 px from 1920 down to 641: the tiers that fold the Save group's labels turn over at the bar's own width, so a wrap shows only at the widths between named ones
const WIDTHS = Array.from({ length: 64 }, (_, i) => 1920 - i * 20).concat([1366, 641]); // 641 is the last width of the bar; at 640 the page is in its phone layout (the sheet)

async function visit(width, height, fn) {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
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
    await fn(page, { phone });
    assert.deepEqual(errors, [], 'no script error on the page');
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally {
    await browser.close();
    await server.close();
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

/** The facts of the open data, read off the page (the box is in the page, open or not). */
const facts = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-facts]')].map((e) => [e.getAttribute('data-facts'), e.textContent.trim()])));
const countedFacts = async (page, ms = 120_000) => {
  const t0 = Date.now();
  for (;;) {
    const f = await facts(page);
    if (/\d\sms$/.test(f.read ?? '')) return f;
    if (Date.now() - t0 > ms) throw new Error(`Relate has not counted the data: ${JSON.stringify(f)}`);
    await page.waitForTimeout(250);
  }
};
const num = (text) => Number(String(text).replace(/,/g, ''));

/** What scrolls sideways inside the given roots (and the page): a box wider inside than out that a reader can scroll. */
const sideways = (page, roots, ignore = []) => page.evaluate(([sels, skip]) => {
  const out = [];
  for (const sel of sels) {
    for (const root of document.querySelectorAll(sel)) {
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (skip.some((q) => el.matches(q))) continue;
        if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${el.scrollWidth}>${el.clientWidth}`);
      }
    }
  }
  if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}>${innerWidth}`);
  return out;
}, [roots, ignore]);

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
test('1 the bar: the Save group with its "?" button, and the toggle, stay on the tabs\' line from 1920 to 641 px, in Ask and in Trace', { skip, timeout: 420_000 }, async () => {
  await visit(1920, 900, async (page) => {
    await openExplore(page, false);
    const problems = [];
    for (const mode of ['ai', 'relate']) {
      await page.goto(`${ORIGIN}/#/explore${mode === 'relate' ? '?mode=relate' : ''}`);
      await page.locator(`.explore[data-mode="${mode}"]`).waitFor({ timeout: 30_000 });
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        if (!(await page.locator('.explore-stage-head').count())) { problems.push(`${mode} ${width}: the bar is not drawn (the page is in its phone layout: ${await page.evaluate(() => document.querySelector('.explore')?.className)})`); continue; }
        const got = await page.evaluate(() => {
          const head = document.querySelector('.explore-stage-head');
          const mid = (el) => { const r = el.getBoundingClientRect(); return { y: r.top + r.height / 2, left: r.left, right: r.right, w: r.width, h: r.height }; };
          const parts = ['[role="tablist"]', '[data-control="save-case"]', '[data-control="data-facts"]', '[data-control="new-case"]', '[data-control="open-data"]', '[data-control="saved-cases"]', '[data-control="chat-toggle"]'];
          return { head: mid(head), tiers: head.clientWidth, parts: parts.map((s) => [s, document.querySelector(s) ? mid(document.querySelector(s)) : null]) };
        });
        const tabs = got.parts[0][1];
        for (const [sel, b] of got.parts.slice(1)) {
          if (!b || b.w === 0) { if (sel !== '[data-control="new-case"]' || mode === 'ai') problems.push(`${mode} ${width}: ${sel} is not drawn`); continue; }
          if (Math.abs(b.y - tabs.y) > 2) problems.push(`${mode} ${width}: ${sel} is off the tabs' line (${Math.round(b.y)} vs ${Math.round(tabs.y)}; head ${Math.round(got.tiers)} px wide)`);
          if (b.left < got.head.left - 0.5 || b.right > got.head.right + 0.5) problems.push(`${mode} ${width}: ${sel} sticks out of the bar`);
        }
        const facts = got.parts[2][1];
        if (facts && (Math.round(facts.w) !== 32 || facts.h < 32)) problems.push(`${mode} ${width}: the "?" button is ${Math.round(facts.w)} x ${Math.round(facts.h)}, not a 32 px target`);
      }
    }
    assert.deepEqual(problems, []);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
for (const [width, height] of [[1440, 900], [960, 800], [390, 844]]) {
  test(`2 the facts box at ${width} px: the demo's own figures, keyboard and screen reader, nothing sideways`, { skip, timeout: 300_000 }, async () => {
    await visit(width, height, async (page, { phone }) => {
      await openExplore(page, phone);
      const f = await countedFacts(page);
      const problems = [];
      const check = (ok, text) => { if (!ok) problems.push(text); };
      check(f.name === 'relate-demo.rl', `the name is the demo file's (got ${f.name})`);
      check(num(f.companies) === DEMO_COMPANIES, `companies ${f.companies}`);
      check(num(f.links) === 491, `links ${f.links}`);
      check(Number.isInteger(num(f.people)) && Number.isInteger(num(f.entities)), `people ${f.people}, entities ${f.entities}`);
      check(/^(<1|\d[\d,]*)\sms$/.test(f.read), `read time ${f.read}`);
      check(f.fictional === 'Fictional data', `the demo says it is fictional (got ${f.fictional})`);
      check(/^Read in this tab\. Nothing leaves this machine\.$/.test(f.privacy), `the privacy line (got ${f.privacy})`);

      const button = page.locator('[data-control="data-facts"]');
      const box = page.locator('[data-facts="popover"]');
      // a close lands on the next render, a frame or two after the press: wait for it (a slow machine takes longer), never read it at once
      const closes = () => box.waitFor({ state: 'hidden', timeout: 3_000 }).then(() => true, () => false);
      check(await box.isHidden(), 'the box is closed until the button is pressed');
      check(await button.getAttribute('aria-expanded') === 'false', 'the button says it is closed');
      check((await button.getAttribute('aria-label') ?? '').length > 3, 'the button has a name for a screen reader');
      check((await button.evaluate((el) => el.tagName)) === 'BUTTON', 'it is a real button');
      // it is the next stop after Save case in the tab order, and Enter opens it
      await page.locator('[data-control="save-case"]').focus();
      await page.keyboard.press('Tab');
      check(await page.evaluate(() => document.activeElement?.getAttribute('data-control')) === 'data-facts', 'Tab from Save case lands on the "?" button');
      await page.keyboard.press('Enter');
      await box.waitFor({ state: 'visible', timeout: 5_000 });
      check(await button.getAttribute('aria-expanded') === 'true', 'the button says it is open');
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-facts') === 'popover', null, { timeout: 5_000 }).catch(() => problems.push('the box takes the focus when it opens'));
      // the box sits inside the window, and nothing in it or around it scrolls sideways
      const at = await box.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, fits: el.scrollWidth <= el.clientWidth, vw: innerWidth, vh: innerHeight }; });
      check(at.left >= 0 && at.right <= at.vw && at.top >= 0 && at.bottom <= at.vh, `the box sits inside the window (${Math.round(at.left)}..${Math.round(at.right)} of ${at.vw}, ${Math.round(at.top)}..${Math.round(at.bottom)} of ${at.vh})`);
      check(at.fits, 'the box has no sideways overflow');
      for (const item of await sideways(page, ['.explore-stage-head', '.sheet-bar', '[data-facts="popover"]'])) problems.push(`sideways: ${item}`);
      // nothing covers the words: the box is on top of what is under it
      const covered = await box.evaluate((el) => [...el.querySelectorAll('[data-facts="companies"], [data-facts="privacy"]')].filter((e) => { const r = e.getBoundingClientRect(); return !el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).length);
      check(covered === 0, 'something sits over the box');
      await page.waitForTimeout(150);
      // Escape closes it and the focus goes back to the button
      await page.keyboard.press('Escape');
      check(await closes(), 'Escape closes the box');
      check(await page.evaluate(() => document.activeElement?.getAttribute('data-control')) === 'data-facts', 'the focus goes back to the "?" button');
      // the button opens it with a click as well, and a press outside closes it
      await button.click();
      await box.waitFor({ state: 'visible', timeout: 5_000 });
      await page.waitForTimeout(400); // the page listens for a press outside from the next effect flush (a frame, or 100 ms at most): no hand is faster than that
      // on a phone the box fills the lower half (the sheet's), so the press goes to the picture above it; on the wider windows to the middle of the page, under the box
      await page.mouse.click(Math.round(width / 2), width < 600 ? 140 : Math.round(height * 0.75));
      check(await closes(), 'a press outside closes the box');
      // the box and the saved list do not stand open together (a press on the picture folds the phone's sheet: open it again first)
      if (phone) { const opener = page.locator('[data-control="sheet-open"]'); if (await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click(); }
      await button.waitFor({ state: 'visible', timeout: 10_000 });
      await button.click();
      await page.locator('[data-control="saved-cases"]').click();
      check(await closes(), 'the saved list takes the place of the box');
      await page.keyboard.press('Escape');
      assert.deepEqual(problems, []);
    });
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
test('3 nothing is text over the graph: no strip of counts, no read line, no caption above the controls, no "Show as a list", no "Open question form"', { skip, timeout: 300_000 }, async () => {
  await visit(1440, 900, async (page) => {
    await openExplore(page, false);
    await countedFacts(page);
    const stage = page.locator('.explore-stage').first();
    assert.equal(await stage.locator('[data-data-label="tag"], [data-explore="store"], .explore-counts, [data-explore="graph-read"], [data-relate-run="graph_projection"]').count(), 0, 'no tag, strip or read line over the graph');
    const main = (await page.locator('main.explore').first().innerText()).replace(/\s+/g, ' ');
    for (const gone of [/Show as a list/i, /Relate returned those/i, /in your browser tab/i, /Updates Explore and Insights/i, /Fictional data/i, /Open question form/i, /companies, [\d,]+ control links/i]) {
      assert.doesNotMatch(main, gone, `Explore no longer says ${gone}`);
    }
    // the controls' own words (Focus, 1K, Zoom in and out) are the buttons' names. The one readout that stays is the size control's count ("800 of 800 nodes shown, 709 links",
    // .gc-count, data-testid graph-count): it is part of the 1K row, the owner did not name it, and the report flags it. The stage draws no other readable text of its own.
    const texts = await stage.evaluate((el) => {
      const out = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const text = (n.textContent ?? '').trim();
        const e = n.parentElement;
        if (!text || !e || e.closest('button, [role="tablist"], [role="radiogroup"], .explore-stage-head, [data-facts="popover"], .gc-keycard, .gc-key-panel, .node-card, [role="status"], [role="dialog"], .gc-count, noscript, .sr-only, .visually-hidden')) continue;
        const r = e.getBoundingClientRect();
        if (r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden') out.push(`${e.tagName.toLowerCase()}.${[...e.classList].join('.')}: ${text.slice(0, 60)}`);
      }
      return out;
    });
    assert.deepEqual(texts, [], 'the stage draws no text of its own over the graph');
    assert.equal(await page.locator('.gc-list, .graph-list-host').count(), 0, 'no list switch and no list host');
    // Trace is the report alone
    await page.goto(`${ORIGIN}/#/explore?mode=relate`);
    await page.locator('[data-report]').first().waitFor({ timeout: 60_000 });
    assert.equal(await page.locator('.report-switch, [data-rp], #explore-panel-relate [role="radiogroup"]').count(), 0, 'Trace has no question form and no switch to one');
    assert.doesNotMatch((await page.locator('#explore-panel-relate').innerText()).replace(/\s+/g, ' '), /question form/i);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
test('4 a file of the visitor (small.rl): the facts box says its own figures and no "Fictional data"', { skip, timeout: 600_000 }, async () => {
  await visit(1440, 900, async (page, { phone }) => {
    await openExplore(page, phone);
    await countedFacts(page);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 20_000 }), page.locator('main[data-route="explore"] [data-control="open-data"]').first().click()]);
    await chooser.setFiles(SMALL);
    const t0 = Date.now();
    let f;
    for (;;) {
      f = await facts(page);
      if (f.name === 'small.rl' && /\d\sms$/.test(f.read ?? '')) break;
      if (Date.now() - t0 > 240_000) throw new Error(`the file's facts did not arrive: ${JSON.stringify(f)}`);
      await page.waitForTimeout(250);
    }
    assert.deepEqual([num(f.companies), num(f.links)], [34, 34], 'the file\'s own figures');
    assert.equal(f.fictional, undefined, 'a file of the visitor is not called fictional');
    assert.match(f.privacy, /^Read in this tab\. Nothing leaves this machine\.$/);
    await page.locator('[data-control="data-facts"]').click();
    await page.locator('[data-facts="popover"]').waitFor({ state: 'visible' });
    assert.deepEqual(await sideways(page, ['.explore-stage-head', '[data-facts="popover"]']), []);
    await page.keyboard.press('Escape');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
for (const [width, height] of [[1440, 900], [960, 800], [390, 844]]) {
  test(`5 Insights at ${width} px: "Which companies first?" lists all ${DEMO_COMPANIES.toLocaleString('en-US')} companies in one scrolling box, its header stays, nothing scrolls sideways`, { skip, timeout: 420_000 }, async () => {
    await visit(width, height, async (page) => {
      await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
      await page.locator('.ins-door[data-door="live"]').waitFor({ state: 'attached', timeout: 240_000 });
      await page.locator('[data-row]').first().waitFor({ timeout: 120_000 });
      const problems = [];
      const check = (ok, text) => { if (!ok) problems.push(text); };
      const rows = await page.locator('[data-row]').count();
      check(rows === DEMO_COMPANIES, `the list has ${rows} rows, the demo has ${DEMO_COMPANIES} companies`);
      check(new Set(await page.locator('[data-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')))).size === DEMO_COMPANIES, 'every row is a different company');
      const foot = (await page.locator('.ins-list-foot').innerText()).replace(/\s+/g, ' ');
      check(/488 of 488/.test(foot), `the foot says all of them (got ${foot})`);
      check((await page.locator('.ins-filter[data-filter="all"]').innerText()).includes('488'), 'the All chip counts every company');
      // one box that scrolls: it is shorter than the page, the header row stays at its top while the rows move under it
      const box = page.locator('.ins-rows');
      const sizes = await box.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }));
      // OWNER-1012 (owner #1012): the card is as tall as the panel beside it and the box takes what the card has left, with no max height of its own (the old 75 percent of the window was a proxy for a max
      // height). At 960 x 800 the card is 858 px and the box 602 px, so the rule is "the box is shorter than the window" (and, on every width, far shorter than the 25,900 px of its rows).
      check(sizes.scroll > sizes.client * 20 && sizes.client < height, `the rows scroll in a box (${sizes.client} px of ${sizes.scroll})`);
      await box.scrollIntoViewIfNeeded();
      await box.evaluate((el) => { el.scrollTop = 40_000; });
      await page.waitForTimeout(400);
      const head = await page.evaluate(() => {
        const rowsBox = document.querySelector('.ins-rows').getBoundingClientRect();
        const headRow = document.querySelector('.ins-rows .ins-row.head');
        const r = headRow.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { gap: Math.abs(r.top - rowsBox.top), opaque: getComputedStyle(headRow).backgroundColor !== 'rgba(0, 0, 0, 0)', on: !!at && headRow.contains(at) };
      });
      // on a phone each company is a card and the header row is not drawn (insights.css), so it is held to the rule only where it is drawn
      if (width >= 600) check(head.gap <= 1 && head.on && head.opaque, `the header row stays at the top of the box, opaque and on top (${JSON.stringify(head)})`);
      // a row far down is drawn and can be picked
      const picked = await page.evaluate(() => {
        const el = document.querySelector('.ins-rows').getBoundingClientRect();
        const row = [...document.querySelectorAll('.ins-rows [data-row]')].find((r) => { const b = r.getBoundingClientRect(); return b.top > el.top + 60 && b.bottom < el.bottom; });
        return row ? row.getAttribute('data-row') : null;
      });
      check(picked !== null, 'a row far down the list is drawn');
      if (picked) {
        await page.locator(`[data-row="${picked}"] button.ins-co`).click();
        check(await page.locator(`[data-row="${picked}"]`).getAttribute('aria-selected') === 'true', 'a company far down can be picked');
      }
      // the two chip rows that scroll sideways on a phone are by design (insights.css: "one row of chips that scrolls sideways"); everything else must not
      for (const item of await sideways(page, ['main.ins'], ['.ins-jump-items', '.ins-filters'])) problems.push(`sideways: ${item}`);
      assert.deepEqual(problems, []);
    });
  });
}
