// TRACE-LIFE-948 (owner #948 on the Trace report): nothing in Trace scrolls sideways, and the choices under the search open as a menu
// that shows every choice at once, with no scroll. Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4966);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SUBJECT = 'c:ZZ035002';
const HINT = 'Hover a line to see it on the graph. Click Show on graph to keep it.';
const WIDTHS = [[1440, 900], [1280, 800], [960, 800], [390, 844]];
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

/** Every element of the open Trace panel that is wider inside than its box. */
const sideways = page => page.evaluate(() => {
  const panel = document.getElementById('explore-panel-relate');
  const els = [panel, ...panel.querySelectorAll('*')];
  const out = els.filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth)
    .map(el => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}${el.dataset.reportSection ? `[${el.dataset.reportSection}]` : ''} ${el.scrollWidth}>${el.clientWidth}`);
  if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}>${innerWidth}`);
  return out;
});

/** A menu that opened: no scroll of its own, every choice inside the viewport and on top (a click there reaches it, nothing clips it). */
const menuFits = async (page, selector) => {
  // the phone sheet may still be growing to give the menu room: let the layout settle for up to 2 s
  let problems = [];
  for (const end = Date.now() + 2000; Date.now() < end;) {
    problems = await menuProblems(page, selector);
    if (!problems.length) break;
    await page.waitForTimeout(100);
  }
  return problems;
};
const menuProblems = (page, selector) => page.locator(selector).evaluate(menu => {
  const problems = [];
  if (menu.scrollHeight > menu.clientHeight) problems.push(`menu scrolls ${menu.scrollHeight}>${menu.clientHeight}`);
  if (menu.scrollWidth > menu.clientWidth) problems.push(`menu scrolls sideways ${menu.scrollWidth}>${menu.clientWidth}`);
  const items = [...menu.querySelectorAll('button')];
  if (!items.length) problems.push('no choices');
  for (const item of items) {
    const r = item.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) problems.push(`${item.textContent} outside the viewport`);
    else if (!item.contains(document.elementFromPoint(x, y))) problems.push(`${item.textContent} covered or clipped`);
  }
  return problems;
});

// OWNER-963 (owner #963): the question form behind "Open question form" is gone, so there is no form to walk here. Trace is the report alone.

for (const [width, height] of WIDTHS) {
  test(`Trace at ${width} px: no sideways scroll, a first-use line, and choices that open with no scroll`, { skip, timeout: 240_000 }, async () => {
    const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
    const server = await startServer({ dist: DIST, port: PORT });
    const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      const phone = width < 600;
      const context = await browser.newContext({
        viewport: { width, height }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0',
      });
      await context.route('**/*', route => (new URL(route.request().url()).origin === ORIGIN ? route.continue() : route.abort()));
      const page = await context.newPage();
      await page.goto(`${ORIGIN}/#/explore?mode=relate&subject=${SUBJECT}`);
      const opener = page.locator('[data-control="sheet-open"]');
      await page.locator('[data-report]').first().waitFor({ state: 'attached', timeout: 60_000 });
      if (await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
      const report = page.locator(`[data-report][data-subject="${SUBJECT}"][data-settled="true"]`);
      await report.waitFor({ timeout: 120_000 });
      await page.evaluate(() => document.fonts.ready);

      // every check is collected, so one run names every problem at this width
      const problems = [];
      const check = (ok, text) => { if (!ok) problems.push(text); };

      // Prove the same scan used below finds a box with real horizontal overflow.
      await page.evaluate(() => {
        const box = document.createElement('div');
        box.className = 'zz-control';
        box.style.cssText = 'width: 50px; overflow-x: auto';
        box.innerHTML = '<div style="width: 200px">x</div>';
        document.getElementById('explore-panel-relate').append(box);
      });
      try {
        check((await sideways(page)).includes('div.zz-control 200>50'), 'the sideways check sees a box that scrolls');
      } finally {
        await page.locator('.zz-control').evaluate(box => box.remove());
      }

      // nothing scrolls sideways, with every Cypher fold open too
      await report.locator('details').evaluateAll(folds => folds.forEach(fold => { fold.open = true; }));
      for (const item of await sideways(page)) problems.push(`sideways: ${item}`);
      await report.locator('details').evaluateAll(folds => folds.forEach(fold => { fold.open = false; }));
      await page.evaluate(() => document.querySelector('[data-report]').scrollTo(0, 0));

      // the first-use line says how the report and the graph work together
      const hint = report.locator('[data-report-hint]');
      check(await hint.isVisible(), 'the first-use line is shown');
      if (!phone && await hint.count()) check((await hint.innerText()).trim() === HINT, `the first-use line reads: ${HINT}`);

      // the search says what it finds and shows an example of what to type
      const search = report.getByRole('searchbox', { name: 'Find a company, person or holding' });
      check(/e\.g\. /.test(await search.getAttribute('placeholder') ?? ''), 'the search placeholder shows an example');

      // each choice row opens as a menu that shows every choice at once
      for (const name of ['examples', 'sections']) {
        const trigger = report.locator(`[data-report-menu="${name}"]`);
        if (await trigger.count() !== 1) { problems.push(`no ${name} menu button`); continue; }
        await trigger.click();
        check(await trigger.getAttribute('aria-expanded') === 'true', `the ${name} menu opens`);
        for (const item of await menuFits(page, `[data-report-menu-list="${name}"]`)) problems.push(`${name} menu: ${item}`);
        for (const item of await sideways(page)) problems.push(`sideways with the ${name} menu open: ${item}`);
        await page.keyboard.press('Escape');
        check(await trigger.getAttribute('aria-expanded') === 'false', `Escape closes the ${name} menu`);
      }

      if (!problems.length) {
        // a section picked from the menu is brought into view and the menu closes
        await report.locator('[data-report-menu="sections"]').click();
        await page.locator('[data-report-menu-list="sections"] button').last().click();
        check(await report.locator('[data-report-menu-list="sections"]').count() === 0, 'the sections menu closes on a pick');

        // an example picked from the menu becomes the subject
        await report.locator('[data-report-menu="examples"]').click();
        await page.locator('[data-report-menu-list="examples"] [data-report-example="person"]').click();
        await page.locator('[data-report][data-subject="p:W0001"]').waitFor({ timeout: 60_000 });
      }

      // the search's matches open with no scroll either
      const again = page.getByRole('searchbox', { name: 'Find a company, person or holding' });
      await again.fill('Ltd');
      for (const item of await menuFits(page, '.report-options')) problems.push(`search matches: ${item}`);

      // the owner's rule is no sideways scroll anywhere in Trace; and Trace is the report alone: no question form, no switch to one
      check(await page.locator('.report-switch, [data-rp], #explore-panel-relate [role="radiogroup"]').count() === 0, 'Trace has no question form and no switch to one');
      assert.deepEqual(problems, []);
    } finally {
      try { await browser.close(); } finally { await server.close(); }
    }
  });
}

// Fix (f), owner #950: a case saved while the report shows the Person example reopens on the Person example, with the same graph size step.
const PERSON = '[data-report][data-subject="p:W0001"][data-kind="person"][data-settled="true"]';
const COMPANY = `[data-report][data-subject="${SUBJECT}"][data-settled="true"]`;
const newPage = async (browser, ctx = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0', ...ctx });
  await context.route('**/*', route => (new URL(route.request().url()).origin === ORIGIN ? route.continue() : route.abort()));
  return context.newPage();
};
const launch = async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  return { browser, server, close: async () => { try { await browser.close(); } finally { await server.close(); } } };
};
const pickExample = async (page, name) => {
  await page.locator('[data-report-menu="examples"]').click();
  await page.locator(`[data-report-example="${name}"]`).click();
};
/** Save the case with the keyboard: Save case, the name field's own name, Enter. Returns the name the case was proposed under. */
const saveByKeyboard = async page => {
  await page.locator('[data-control="save-case"]').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-control="case-name"]:focus').waitFor({ timeout: 5_000 });
  const name = await page.locator('[data-control="case-name"]').inputValue();
  await page.keyboard.press('Enter');
  await page.locator('[data-control="case-name"]').waitFor({ state: 'detached', timeout: 5_000 });
  return name;
};
/** Open the report on the default company, pick the Person example and save the case by keyboard. Returns the graph size step it was saved at. */
const savePersonCase = async page => {
  await page.goto(`${ORIGIN}/#/explore?mode=relate&subject=${SUBJECT}`);
  await page.locator(COMPANY).waitFor({ timeout: 120_000 });
  await pickExample(page, 'person');
  await page.locator(PERSON).waitFor({ timeout: 60_000 });
  const size = await page.locator('.gc-seg[aria-checked="true"]').innerText();
  assert.match(await saveByKeyboard(page), /Trace/);
  return size;
};
const openSavedCase = async page => {
  await page.locator('[data-control="saved-cases"]').click();
  await page.locator('[data-saved="open"]').first().click();
};

test('Trace fix (f): a case saved in the Person view reopens in the Person view after a reload', { skip, timeout: 240_000 }, async () => {
  const run = await launch();
  try {
    const page = await newPage(run.browser);
    const size = await savePersonCase(page);

    // back to the report's start state (OWNER-1020: no subject, not the example company), and a reload: the person is gone from screen
    await page.goto(`${ORIGIN}/#/explore?mode=relate`);
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-report][data-start]').waitFor({ timeout: 120_000 });

    await openSavedCase(page);
    await page.locator(PERSON).waitFor({ timeout: 60_000 });
    assert.equal(await page.locator('.gc-seg[aria-checked="true"]').innerText(), size, 'the same graph size step');
    const hash = await page.evaluate(() => location.hash);
    const saved = JSON.parse(Buffer.from(hash.split('case=')[1].split('&')[0], 'base64url').toString());
    assert.equal(saved.t, 'person');
    assert.ok(!JSON.stringify(saved).includes('p:'), 'no person id in the case');
  } finally {
    await run.close();
  }
});

// Review P1-1: the owner's own flow is open the case, click around, open it again. Picking a subject rewrites the address without a hashchange,
// so the second open must bring the case's subject back by itself, not only after a reload.
// Round 2 P1-1: and the address a pick leaves holds `subject=`, which a case address does not: the case, not the old address, owns the subject.
// So the case is opened from that address with no reload in between (the reload comes next).
test('Trace fix (f): a case opened again after another subject was picked, or from its address, shows its own subject', { skip, timeout: 300_000 }, async () => {
  const run = await launch();
  try {
    const page = await newPage(run.browser);
    await savePersonCase(page); // the page arrived on ?subject= and is on the Person example: no reload from here on

    const shown = () => page.locator('[data-report]').first().getAttribute('data-subject');
    const subjectOf = { company: SUBJECT, holding: 'e:W0602' };
    // each pick shows another subject first, so the open must move the report to Person
    for (const other of ['holding', 'company', 'holding']) {
      await pickExample(page, other);
      await page.locator(`[data-report][data-subject="${subjectOf[other]}"][data-settled="true"]`).waitFor({ timeout: 60_000 });
      await openSavedCase(page);
      await page.locator(PERSON).waitFor({ timeout: 30_000 }).catch(() => {});
      assert.equal(await shown(), 'p:W0001', `the case opens on its Person subject after the ${other} was picked`);
    }

    // the shareable address: the same case opened cold, in another tab, lands on its subject too
    const link = await page.evaluate(() => location.hash);
    assert.ok(link.includes('case='), `the opened case is in the address: ${link}`);
    const cold = await page.context().newPage();
    await cold.goto(`${ORIGIN}/${link}`);
    await cold.locator(PERSON).waitFor({ timeout: 120_000 });
  } finally {
    await run.close();
  }
});

// Round 2 P1-1, the other way in: a reload on a `subject=` address (the address any pick leaves, and any "Open in Explore" link), then the case from the list.
test('Trace fix (f): a case opened from the list after a reload on a subject address shows its own subject', { skip, timeout: 300_000 }, async () => {
  const run = await launch();
  try {
    const page = await newPage(run.browser);
    await savePersonCase(page);
    await page.goto(`${ORIGIN}/#/explore?mode=relate&subject=e%3AW0602`);
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-report][data-subject="e:W0602"][data-settled="true"]').waitFor({ timeout: 120_000 });
    await openSavedCase(page);
    await page.locator(PERSON).waitFor({ timeout: 30_000 }).catch(() => {});
    assert.equal(await page.locator('[data-report]').first().getAttribute('data-subject'), 'p:W0001', 'the case opens on its Person subject after a reload on a subject address');
  } finally {
    await run.close();
  }
});

// Round 2 P2-1: a case that cannot keep its subject (a person who is not one of the examples) has no `t`, and says so on save: "It opens Trace at its
// start" (OWNER-1020: before, "on the example company"). That has to be true after another subject was picked too, and for a case saved before the subject was kept.
test('Trace fix (f): a case saved on a subject it cannot keep opens on Trace\'s start state, also after another subject was picked', { skip, timeout: 300_000 }, async () => {
  const run = await launch();
  try {
    const page = await newPage(run.browser);
    await page.addInitScript(() => {
      window.__notes = [];
      new MutationObserver(() => { const t = document.querySelector('[data-explore="save-note"]')?.textContent; if (t && window.__notes.at(-1) !== t) window.__notes.push(t); })
        .observe(document, { subtree: true, childList: true, characterData: true });
    });
    const shown = () => page.locator('[data-report]').first().getAttribute('data-subject');
    // arrive with no subject in the address, as a reader does, then search for a person who is not one of the examples (the pick leaves `subject=` in the address
    // with no hashchange, so the page's own address props stay empty)
    await page.goto(`${ORIGIN}/#/explore?mode=relate`);
    await page.locator('[data-report][data-start]').waitFor({ timeout: 120_000 });
    await page.getByRole('searchbox', { name: 'Find a company, person or holding' }).fill('Kesvik');
    await page.locator('.report-options button', { hasText: 'Kesvik' }).first().click();
    await page.locator('[data-report][data-subject="p:W0002"][data-settled="true"]').waitFor({ timeout: 60_000 });
    await saveByKeyboard(page);
    await page.waitForFunction(() => (window.__notes || []).some(t => /It opens Trace at its start/.test(t)), null, { timeout: 30_000, polling: 250 });

    await pickExample(page, 'holding');
    await page.locator('[data-report][data-subject="e:W0602"][data-settled="true"]').waitFor({ timeout: 60_000 });
    await openSavedCase(page);
    await page.locator('[data-report][data-start]').waitFor({ timeout: 30_000 });
    assert.equal(await shown(), '', 'the case with no subject opens on the start state after the holding was picked');
  } finally {
    await run.close();
  }
});
