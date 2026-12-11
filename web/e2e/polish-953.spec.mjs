// POLISH-953 (owner #953): four fixes, one browser test each, on the site build.
//   1 the file button reads "Upload your .rl file" and sits in the top bar beside Save case / New case, once, with "Open your data" gone everywhere
//   2 New case empties the chat and the graph highlights and shows no Insights button
//   3 Insights has no "Fictional" tag or fictional wording on its cards and rows; the footer keeps the one line that says how the data was made
//   4 "About the data" in every page footer opens the in-app About page (site header, footer, fonts), not a raw text file
// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium:
//   node --test e2e/polish-953.spec.mjs        (VEIL_E2E_PORT, default 4967)
// Every request goes to 127.0.0.1 only; anything else is aborted and fails the test. The user agent is plain Mozilla/5.0.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4967);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const LABEL = 'Upload your .rl file';
const OLD_LABEL = 'Open your data';
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

/** One visit: a server on the site build, a plain Chromium, every foreign request refused and counted. `fn(page, { phone })` runs the checks. */
async function visit(width, height, fn, { noWorker = false } = {}) {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const phone = width < 600;
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0',
    });
    // Insights is read from its recorded rows when Relate is withheld: the page is drawn in every run and nothing depends on how long Relate takes
    if (noWorker) await context.addInitScript(() => { window.Worker = undefined; });
    const foreign = [];
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await context.newPage();
    await fn(page, { phone });
    assert.deepEqual(foreign, [], 'the browser only requested local resources');
  } finally {
    await browser.close();
    await server.close();
  }
}

/** Explore with its graph drawn; on a phone the sheet is opened, because the bar (Save case, New case, the file button) lives in it. */
async function openExplore(page, phone, query = '') {
  await page.goto(`${ORIGIN}/#/explore${query}`, { waitUntil: 'load' });
  await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
  const opener = page.locator('[data-control="sheet-open"]');
  if (phone && await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  await page.locator('[data-control="save-case"]').waitFor({ state: 'visible', timeout: 30_000 });
}

/** The page's own width problems: the document wider than the window, or any bar wider inside than its box. */
const sideways = (page, bars) => page.evaluate((selectors) => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}>${innerWidth}`);
  for (const sel of selectors) for (const el of document.querySelectorAll(sel)) if (el.scrollWidth > el.clientWidth) out.push(`${sel} ${el.scrollWidth}>${el.clientWidth}`);
  return out;
}, bars);

/** Everything fix 1 says about the one button at the window's current width: where it is, what it is called, that nothing wraps, covers or scrolls. */
async function uploadProblems(page, width, phone) {
  const problems = [];
  const check = (ok, text) => { if (!ok) problems.push(`${width} px: ${text}`); };
  const upload = page.locator('[data-control="open-data"]');
  check(await upload.count() === 1, `exactly one file button on the page (found ${await upload.count()})`);
  const name = await upload.first().evaluate((el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim());
  check(name === LABEL, `the button is named ${LABEL} (got "${name}")`);
  const buttons = await page.locator('button, a').evaluateAll((els, word) => els.filter((el) => (el.textContent + (el.getAttribute('aria-label') ?? '')).includes(word)).length, 'Upload');
  check(buttons === 1, `one control carries the word Upload (found ${buttons})`);

  // the old words are nowhere on the page, in text, tooltips or accessible names
  const old = await page.evaluate((word) => {
    const hits = [];
    if (document.body.textContent.includes(word)) hits.push('text');
    for (const el of document.querySelectorAll('[title], [aria-label], [placeholder], [alt]')) {
      if ([el.title, el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('alt')].some((v) => v?.includes(word))) hits.push(`attribute on ${el.tagName.toLowerCase()}`);
    }
    return hits;
  }, OLD_LABEL);
  check(old.length === 0, `"${OLD_LABEL}" is gone (found in ${old.join(', ')})`);

  // the position: inside the Save case group, on the same line as the tabs, Save case and New case, to the right of them, in the bar (the graph head, or the sheet's bar on a phone)
  const at = await page.evaluate(() => {
    const mid = (el) => { const r = el.getBoundingClientRect(); return { y: r.top + r.height / 2, left: r.left, right: r.right, h: r.height }; };
    const u = document.querySelector('[data-control="open-data"]');
    const s = document.querySelector('[data-control="save-case"]');
    const n = document.querySelector('[data-control="new-case"]');
    const bar = (el) => el.closest('.explore-stage-head, .sheet-bar');
    const label = u.querySelector('.explore-save-label');
    const tabs = bar(u)?.querySelector('[role="tablist"]');
    const toggle = document.querySelector('[data-control="chat-toggle"]');
    const c = u.getBoundingClientRect();
    return {
      toggle: toggle ? mid(toggle) : null,
      inGroup: !!u.closest('[data-explore="save-case"]'), sameBar: !!bar(u) && bar(u) === bar(s), inRow: !!u.closest('.explore-byod'),
      upload: mid(u), save: mid(s), fresh: n ? mid(n) : null, tabs: tabs ? mid(tabs) : null, label: label ? label.getBoundingClientRect().width : 0,
      covered: !u.contains(document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)),
    };
  });
  check(at.inGroup, 'the button sits in the Save case group');
  check(at.sameBar, 'the button is in the same top bar as Save case');
  check(!at.inRow, 'the old second line holds no file button');
  check(Math.abs(at.upload.y - at.save.y) <= 2, `same line as Save case (${Math.round(at.upload.y)} vs ${Math.round(at.save.y)})`);
  check(at.tabs !== null && Math.abs(at.upload.y - at.tabs.y) <= 2, `same line as the Ask and Trace tabs (${Math.round(at.upload.y)} vs ${at.tabs && Math.round(at.tabs.y)}): the bar does not wrap`);
  check(phone || (at.toggle !== null && at.tabs !== null && Math.abs(at.toggle.y - at.tabs.y) <= 2), `the chat toggle stays on the tabs line (${at.toggle && Math.round(at.toggle.y)} vs ${at.tabs && Math.round(at.tabs.y)})`);
  check(at.fresh !== null && Math.abs(at.upload.y - at.fresh.y) <= 2, 'same line as New case');
  check(at.fresh !== null && at.upload.left > at.fresh.right - 1, 'to the right of New case');
  check(at.upload.left > at.save.right - 1, 'to the right of Save case');
  check(at.upload.h >= (phone ? 44 : 32), `a target of ${phone ? 44 : 32} px or more (got ${Math.round(at.upload.h)})`);
  check(at.upload.right <= width && at.upload.left >= 0, 'inside the window');
  check(!at.covered, 'nothing covers the button');
  if (width >= 1280) check(at.label > 20, `the words show beside the icon (label ${Math.round(at.label)} px wide)`);
  const wide = await sideways(page, ['.explore-stage-head', '.sheet-bar', '.explore-save', '.explore-byod']);
  check(wide.length === 0, `sideways: ${wide.join('; ')}`);
  return problems;
}

test('1 Upload button on a desktop: one "Upload your .rl file" button in the top bar beside Save case and New case at every width, no "Open your data" left', { skip, timeout: 420_000 }, async () => {
  await visit(1440, 900, async (page) => {
    const problems = [];
    await openExplore(page, false);
    for (const [width, height] of [[1920, 1000], [1440, 900], [1366, 800], [1280, 800], [1100, 800], [960, 800], [780, 800], [700, 800]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      problems.push(...await uploadProblems(page, width, false));
    }
    // it still opens the file picker, and Trace has the same one button in the same bar
    await page.setViewportSize({ width: 1440, height: 900 });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10_000 }), page.locator('[data-control="open-data"]').click()]);
    if (!chooser) problems.push('a click opens the file picker');
    await openExplore(page, false, '?mode=relate&subject=c:ZZ035002');
    if (await page.locator('[data-control="open-data"]').count() !== 1 || !await page.locator('[data-control="save-case"]').isVisible()) problems.push('Trace has the one button beside Save case');
    const traceBar = await page.evaluate(() => { const u = document.querySelector('[data-control="open-data"]').getBoundingClientRect(); const s = document.querySelector('[data-control="save-case"]').getBoundingClientRect(); return Math.abs(u.top + u.height / 2 - s.top - s.height / 2); });
    if (traceBar > 2) problems.push(`in Trace the button is ${Math.round(traceBar)} px off Save case's line`);
    assert.deepEqual(problems, [], problems.join('\n'));
  });
});

test('1 Upload button on a phone: one icon button in the sheet bar beside Save case and New case, named "Upload your .rl file", nothing scrolls sideways', { skip, timeout: 240_000 }, async () => {
  await visit(390, 844, async (page, { phone }) => {
    await openExplore(page, phone);
    const problems = await uploadProblems(page, 390, phone);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10_000 }), page.locator('[data-control="open-data"]').click()]);
    if (!chooser) problems.push('a tap opens the file picker');
    assert.deepEqual(problems, [], problems.join('\n'));
  });
});

test(`1b the About page has no "${OLD_LABEL}"`, { skip, timeout: 120_000 }, async () => {
  await visit(1440, 900, async (page) => {
    await page.goto(`${ORIGIN}/#/about`, { waitUntil: 'load' });
    await page.locator('main[data-route="about"]').waitFor({ timeout: 60_000 });
    const text = await page.locator('main[data-route="about"]').textContent();
    assert.ok(!text.includes(OLD_LABEL), `About still says ${OLD_LABEL}`);
  });
});

test('2 New case: no Insights button appears, the chat is empty and the highlights are gone', { skip, timeout: 240_000 }, async () => {
  await visit(1440, 900, async (page, { phone }) => {
    await openExplore(page, phone);
    const panel = page.locator('#explore-panel-ai');
    const insights = () => page.locator('main.explore').evaluate((main) => [...main.querySelectorAll('a, button')]
      .filter((el) => /insights/i.test(`${el.textContent} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('data-chat') ?? ''} ${el.getAttribute('href') ?? ''}`))
      .map((el) => `${el.tagName.toLowerCase()} ${el.getAttribute('data-chat') ?? ''} ${(el.textContent ?? '').trim()}`));
    const before = await insights();

    await panel.locator('[data-chat="chip"]').filter({ hasText: /Brindle Property/ }).first().click();
    await panel.locator('[data-role="answer"]').last().waitFor({ timeout: 90_000 });
    await page.locator('.gc-key-chain').first().waitFor({ state: 'attached', timeout: 60_000 });
    assert.deepEqual(await insights(), [], 'with an answer on screen there is no Insights button either');

    await page.getByRole('button', { name: 'New case', exact: true }).click();
    await page.locator('.gc-key-chain').first().waitFor({ state: 'detached', timeout: 30_000 });
    await panel.locator('[data-chat="turn"]').first().waitFor({ state: 'detached', timeout: 30_000 });
    await page.waitForTimeout(500);
    assert.deepEqual(await insights(), [], `New case shows no Insights button (before any question the page showed: ${JSON.stringify(before)})`);
    assert.equal(await panel.locator('[data-chat="key-card"]').count(), 0, 'New case draws no card of ways forward');
    assert.equal(await panel.locator('[data-chat="turn"]').count(), 0, 'the chat is empty');
    // no AI key (this build): the question box is not drawn, so New case puts the cursor on the chat's next step, the first worked example (AI-KEY-954, owner #954)
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#explore-panel-ai [data-chat="chip"]')), true, 'the cursor is on the first worked example');
    assert.deepEqual(await sideways(page, ['.explore-stage-head', '#explore-panel-ai']), []);
  });
});

// the recorded rows (Relate withheld) at both widths, and the live rows (Relate running in the tab) at 1440: the wording is read off the whole page each time
for (const [width, height, live] of [[1440, 900, false], [390, 844, false], [1440, 900, true]]) {
  test(`3 Insights at ${width} px, ${live ? 'live rows' : 'recorded rows'}: no "Fictional" tag or wording on cards and rows, the footer keeps its one line`, { skip, timeout: 420_000 }, async () => {
    await visit(width, height, async (page) => {
      await page.goto(`${ORIGIN}/#/insights`, { waitUntil: 'load' });
      await page.locator('[data-tile="loops"] .ins-bar, [data-tile="loops"] .ins-hbar').first().waitFor({ state: 'attached', timeout: 90_000 });
      await page.locator('[data-card="status"] .ins-donut').waitFor({ state: 'attached', timeout: 30_000 });
      if (live) await page.locator('.ins-door[data-door="live"]').waitFor({ state: 'attached', timeout: 240_000 });
      await page.waitForTimeout(500);
      const found = await page.evaluate(() => {
        // the footer's data line (how the data was made) and its download link are the page's footer; everything else on the page is a card, a row or a tag
        const inFooter = (el) => !!el.closest('footer');
        const outside = [];
        const footer = [];
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (!/fiction/i.test(n.textContent ?? '')) continue;
          const e = n.parentElement;
          const where = `${e.tagName.toLowerCase()}.${[...e.classList].join('.')} in ${e.closest('[data-section]')?.dataset.section ?? e.closest('[data-card]')?.dataset.card ?? 'page'}: ${JSON.stringify((n.textContent ?? '').trim().slice(0, 80))}`;
          (inFooter(e) ? footer : outside).push(where);
        }
        for (const el of document.querySelectorAll('[title], [aria-label], [alt]')) {
          const v = `${el.getAttribute('title') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('alt') ?? ''}`;
          if (/fiction/i.test(v)) (inFooter(el) ? footer : outside).push(`attribute on ${el.tagName.toLowerCase()}: ${v.trim().slice(0, 80)}`);
        }
        return { outside, footer, tags: document.querySelectorAll('[data-data-label="tag"]').length, line: document.querySelectorAll('footer [data-footer="data-label"]').length };
      });
      assert.deepEqual(found.outside, [], 'no Fictional tag or fictional wording outside the footer');
      assert.equal(found.tags, 0, 'no data-label tag on the page');
      assert.equal(found.line, 1, 'the footer keeps its one line about how the data was made');
      assert.ok(found.footer.some((line) => line.includes('Fictional data: invented')), `the footer line is the data line (footer text with the word: ${JSON.stringify(found.footer)})`);
      assert.deepEqual(await sideways(page, ['main']), []);
    }, { noWorker: !live });
  });
}

const FOOTER_PAGES = ['#/', '#/explore', '#/insights', '#/how-it-works', '#/about'];
test('4 About the data: the footer link on every page opens the in-app About page with the site header, footer and fonts, not a raw text file', { skip, timeout: 420_000 }, async () => {
  await visit(1440, 900, async (page) => {
    const problems = [];
    const fonts = (selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontFamily);
    // the other pages' fonts: the How page's heading and body copy
    await page.goto(`${ORIGIN}/#/how-it-works`, { waitUntil: 'load' });
    await page.locator('main[data-route="how"]').waitFor({ timeout: 60_000 });
    const howBody = await fonts('main[data-route="how"] p');
    const howHead = await fonts('main[data-route="how"] h1');
    const howFooter = await fonts('footer.brand-footer [data-footer="data-label"]');
    for (const hash of FOOTER_PAGES) {
      await page.goto(`${ORIGIN}/${hash}`, { waitUntil: 'load' });
      await page.locator('footer.brand-footer').waitFor({ state: 'attached', timeout: 90_000 });
      const link = page.locator('footer [data-footer-link="about"]');
      if (await link.count() !== 1) { problems.push(`${hash}: the footer has ${await link.count()} About the data links, not 1`); continue; }
      const attrs = await link.evaluate((a) => ({ href: a.getAttribute('href'), download: a.hasAttribute('download'), target: a.getAttribute('target'), text: a.textContent.trim() }));
      if (attrs.href !== '#/about' || attrs.download || attrs.target) problems.push(`${hash}: the link is ${JSON.stringify(attrs)}, not an in-app #/about link`);
      if (attrs.text !== 'About the data') problems.push(`${hash}: the link reads "${attrs.text}"`);
      const pagesBefore = page.context().pages().length;
      await link.evaluate((a) => a.click());
      await page.locator('main[data-route="about"]').waitFor({ timeout: 30_000 });
      const at = await page.evaluate(() => ({
        hash: location.hash, path: location.pathname, type: document.contentType, pre: document.querySelectorAll('pre').length,
        header: !!document.querySelector('header.brand-bar nav[aria-label="Main"] a[href="#/"]'), brandLinks: document.querySelectorAll('header.brand-bar nav a').length,
        footer: !!document.querySelector('footer.brand-footer [data-footer="data-label"]'), credit: !!document.querySelector('footer.brand-footer a.credit'),
        h1: document.querySelector('main[data-route="about"] h1')?.textContent?.trim(), licence: /Creative Commons Zero/.test(document.querySelector('main[data-route="about"]').textContent),
        wide: document.documentElement.scrollWidth - innerWidth,
      }));
      if (at.hash !== '#/about') problems.push(`${hash}: the address is ${at.hash}, not #/about`);
      if (/\.(txt|md)$/i.test(at.path) || at.type !== 'text/html') problems.push(`${hash}: a raw ${at.type} document opened at ${at.path}`);
      if (page.context().pages().length !== pagesBefore) problems.push(`${hash}: a new tab opened`);
      if (at.pre > 0) problems.push(`${hash}: a raw text block is shown`);
      if (!at.header || at.brandLinks < 4) problems.push(`${hash}: no site header on the About page`);
      if (!at.footer || !at.credit) problems.push(`${hash}: no site footer on the About page`);
      if (at.h1 !== 'About the data') problems.push(`${hash}: the page heading is "${at.h1}"`);
      if (!at.licence) problems.push(`${hash}: the page does not carry the Creative Commons Zero licence line the raw file had`);
      if (at.wide > 0) problems.push(`${hash}: the About page scrolls sideways by ${at.wide}`);
      const aboutBody = await fonts('main[data-route="about"] p');
      const aboutHead = await fonts('main[data-route="about"] h1');
      const aboutFooter = await fonts('footer.brand-footer [data-footer="data-label"]');
      if (aboutBody !== howBody) problems.push(`${hash}: body font ${aboutBody} differs from the other pages' ${howBody}`);
      if (aboutHead !== howHead) problems.push(`${hash}: heading font ${aboutHead} differs from the other pages' ${howHead}`);
      if (aboutFooter !== howFooter) problems.push(`${hash}: footer font ${aboutFooter} differs from the other pages' ${howFooter}`);
    }
    for (const [width, height] of [[1440, 900], [1280, 800], [960, 800], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.goto(`${ORIGIN}/#/about`, { waitUntil: 'load' });
      await page.locator('main[data-route="about"]').waitFor({ timeout: 30_000 });
      const wide = await sideways(page, ['main[data-route="about"]']);
      if (wide.length) problems.push(`About at ${width} px scrolls sideways: ${wide.join('; ')}`);
    }
    assert.deepEqual(problems, [], problems.join('\n'));
  });
});
