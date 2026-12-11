// E2E for Save case (SAVE-CASE, owner ask #376). Run with: node --test e2e/save-case.spec.mjs   (after npm run build:site)
//   VEIL_CHROMIUM=<path to a chromium binary>   needed; without it the browser test skips and prints why
//   VEIL_E2E_PORT=<port>                        optional; default 4945
// The real dist-site in headless Chromium, on 127.0.0.1 only, user agent Mozilla/5.0, anything else aborted and counted. One flow:
// pick a company in the Trace report and the 1k size, save by keyboard (with the name field), then open the saved address in a fresh browser context and see the same
// report subject and the same size; reopen it from the list after a reload (Save leaves the address alone); a case the data cannot fill opens Explore as usual
// with the short notice; Escape closes the list and keeps the report; and the button is in the bar at tablet width and in the sheet on a phone.
// OWNER-963 (owner #963): Trace's question form is gone, so a case holds the report's subject (t) and the view (w), and no form part.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, '..', 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 4945);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const reason = !existsSync(join(DIST, 'index.html')) ? 'dist-site is not built; run npm run build:site first'
  : !process.env.VEIL_CHROMIUM || !existsSync(process.env.VEIL_CHROMIUM) ? 'VEIL_CHROMIUM is not set to an installed Chromium binary' : false;
if (reason) console.log(`e2e skip: ${reason}`);
let session;
after(async () => { if (session) { const { browser, server } = await session; try { await browser.close(); } finally { await server.close(); } } });

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

test('a saved Trace view reopens from its address and from the list; a stale case opens Explore as usual', { skip: reason || false }, async () => {
  const [{ chromium }, server] = await Promise.all([import(process.env.VEIL_PLAYWRIGHT || 'playwright-core'), startServer({ dist: DIST, port: PORT })]);
  const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  session = Promise.resolve({ browser, server });
  const foreign = [];
  const errors = [];
  const open = async (size = { width: 1440, height: 900 }, ctx) => {
    const context = ctx ?? await browser.newContext({ serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
    if (!ctx) {
      await context.route('**/*', (route) => {
        const u = new URL(route.request().url());
        if (u.hostname === '127.0.0.1' && u.port === String(PORT)) return route.continue();
        foreign.push(u.href);
        return route.abort();
      });
    }
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.setViewportSize(size);
    return { context, page };
  };
  const ready = async (page) => { await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ state: 'visible', timeout: 30_000 }); };
  // OWNER-963: Trace is the ownership report. Its subject is the report's data-subject, its search field is the picker at the top, and "Show on graph" lights a section's chain.
  const subjectOf = (page) => page.locator('#explore-panel-relate [data-report]').first().getAttribute('data-subject');
  const pin = (page) => page.locator('#explore-panel-relate [data-report-section] .report-pin').first();
  // the chain's key entry is drawn only once a section is lit on the graph. So wait for the lit state before reading anything that depends on the graph.
  const lit = (page) => page.locator('.gc-key-chain').first().waitFor({ state: 'attached', timeout: 30_000 });
  // the size and the pinned card reach the Save button on the next effect flush (a frame, or 100 ms at most): let it pass before saving
  const settled = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 150)))));
  const field = (page) => page.locator('#explore-panel-relate .report-picker input[type="search"]').first();
  const note = (page) => page.locator('[data-explore="save-note"]');
  // The notice line is short-lived (8 s on the page's own timer), and a page busy drawing the graph under software GL answers a visibility poll late:
  // measured, an unreadable case's note was in the page for 15 s while the poll first saw it after it had gone. So for the notice a case turns away,
  // the page records every text the line held from the first byte (an observer set before the page loads) and the spec asks that record, not the clock.
  const recordNotes = (page) => page.addInitScript(() => {
    window.__notes = [];
    new MutationObserver(() => { const t = document.querySelector('[data-explore="save-note"]')?.textContent; if (t && window.__notes.at(-1) !== t) window.__notes.push(t); })
      .observe(document, { subtree: true, childList: true, characterData: true });
  });
  const saidNote = (page, word) => page.waitForFunction((src) => (window.__notes || []).some((t) => new RegExp(src).test(t)), word.source, { timeout: 60_000, polling: 250 });

  // 1. pick a company in the report, light a section, pick 1k, save with the keyboard
  const first = await open();
  const p1 = first.page;
  await p1.goto(`${ORIGIN}/#/explore?mode=relate`, { waitUntil: 'load' });
  await ready(p1);
  await field(p1).fill('Brindle Property');
  await p1.locator('#explore-panel-relate .report-options button').first().waitFor({ state: 'visible', timeout: 30_000 });
  await p1.locator('#explore-panel-relate .report-options button').first().click();
  await p1.locator('#explore-panel-relate [data-report][data-subject^="c:"]').waitFor({ timeout: 30_000 });
  const company = await subjectOf(p1);
  await pin(p1).waitFor({ state: 'visible', timeout: 60_000 });
  await pin(p1).click();
  await lit(p1);
  await p1.locator('.gc-seg', { hasText: 'Full' }).click();
  await p1.locator('.gc-seg[aria-checked="true"]', { hasText: 'Full' }).waitFor({ timeout: 10_000 });

  await settled(p1);
  const before = await p1.evaluate(() => location.hash);
  await p1.locator('[data-control="save-case"]').focus();
  await p1.keyboard.press('Enter');
  // Save case asks for a name first: the field takes the focus with its default name, and Enter keeps the case under it
  await p1.locator('[data-control="case-name"]').waitFor({ state: 'visible', timeout: 5_000 });
  // the focus reaches the field on the next effect flush (a frame, or 100 ms at most): Enter before it would land on the button again
  await p1.locator('[data-control="case-name"]:focus').waitFor({ timeout: 5_000 });
  assert.match(await p1.locator('[data-control="case-name"]').inputValue(), /Brindle Property.*, Trace, 1k/);
  await p1.keyboard.press('Enter');
  await note(p1).filter({ hasText: /\S/ }).waitFor({ timeout: 5_000 });
  // Save adds the case to the list and leaves the address alone (Orbit ruling): it is the report's own address (its subject), no case in it
  assert.equal(await p1.evaluate(() => location.hash), before, 'Save writes nothing to the address');
  assert.ok(!before.includes('case='), 'the address holds no case');
  await p1.reload({ waitUntil: 'load' });
  await ready(p1);
  // the address is the report's own (its subject), so the refresh opens the report on the same company: Save kept the case in the list, not in the address
  await p1.locator(`#explore-panel-relate [data-report][data-subject="${company}"]`).waitFor({ timeout: 60_000 });
  assert.ok(!(await p1.evaluate(() => location.hash)).includes('case='), 'the refresh holds no case in the address');

  // 2. the list: the saved row opens the same view in a click, and opening it is what puts the case (the shareable link) in the address
  await p1.locator('[data-control="saved-cases"]').click();
  const link = p1.locator('[data-saved="open"]');
  assert.equal(await link.count(), 1);
  assert.match(await link.innerText(), /Brindle Property.*, Trace, 1k/);
  await link.click();
  await p1.locator(`#explore-panel-relate [data-report][data-subject="${company}"]`).waitFor({ timeout: 60_000 });
  const saved = await p1.evaluate(() => location.hash);
  assert.ok(saved.startsWith('#/explore?mode=relate&case='), `the opened case is in the address: ${saved}`);
  assert.ok(saved.length < 260, `the address stays short: ${saved.length}`);
  const decoded = JSON.parse(Buffer.from(saved.split('case=')[1], 'base64url').toString());
  assert.equal(decoded.t, company, 'the case holds the report subject');
  assert.equal(decoded.f, undefined, 'and no question form part');
  assert.equal(decoded.w.s, '1k');
  assert.ok(!JSON.stringify(decoded).includes('Brindle'), 'a case holds ids, never names or text');

  // 3. a fresh context (no storage at all) opens that address: same report subject, same size
  const second = await open();
  const p2 = second.page;
  await p2.goto(`${ORIGIN}/${saved}`, { waitUntil: 'load' });
  await ready(p2);
  await p2.locator(`#explore-panel-relate [data-report][data-subject="${company}"]`).waitFor({ timeout: 60_000 });
  await p2.locator('.gc-seg[aria-checked="true"]', { hasText: 'Full' }).waitFor({ timeout: 10_000 });
  assert.equal(await note(p2).innerText(), '', 'a good case says nothing');
  assert.ok((await p2.evaluate(() => location.hash)).includes('case='), 'the address keeps the case: it is the link');
  await second.context.close();

  // 4. Escape closes the list, returns focus to its button and leaves the report where it was
  await p1.locator('[data-control="saved-cases"]').click();
  assert.equal(await p1.locator('[data-control="saved-cases"]').getAttribute('aria-expanded'), 'true');
  await p1.keyboard.press('Escape');
  assert.equal(await p1.locator('[data-control="saved-cases"]').getAttribute('aria-expanded'), 'false');
  assert.equal(await p1.evaluate(() => document.activeElement?.getAttribute('data-control')), 'saved-cases');
  assert.equal(await subjectOf(p1), company);

  // 5. a stale case (another dataset) and an unreadable one: Explore opens as usual, with the short notice. A case saved with the old question form (its f part) is no longer stale: it opens the report.
  for (const [text, word] of [[b64({ v: 1, d: 'uk', t: 'c:ZZ000501', w: { s: '1k' } }), /no longer matches/], ['not-a-case!', /could not be read/]]) {
    const t = await open();
    await recordNotes(t.page);
    await t.page.goto(`${ORIGIN}/#/explore?mode=relate&case=${text}`, { waitUntil: 'load' });
    await ready(t.page);
    await saidNote(t.page, word);
    assert.equal(await field(t.page).inputValue(), '');
    assert.equal(await t.page.locator('#explore-panel-relate [data-report]').count(), 1);
    // the note shows first; the address drops the case a moment after it, so give it a frame or two, then it must be the plain address
    await t.page.waitForFunction(() => location.hash === '#/explore?mode=relate', null, { timeout: 5_000 }).catch(() => {});
    assert.equal(await t.page.evaluate(() => location.hash), '#/explore?mode=relate');
    await t.context.close();
  }
  const old = await open();
  await recordNotes(old.page);
  await old.page.goto(`${ORIGIN}/#/explore?mode=relate&case=${b64({ v: 1, d: 'demo', f: { q: 'owners', a: 'c:ZZNOPE9', r: 1 }, w: { s: '1k' } })}`, { waitUntil: 'load' });
  await ready(old.page);
  await old.page.locator('#explore-panel-relate [data-report]').first().waitFor({ timeout: 30_000 });
  assert.equal(await old.page.locator('#explore-panel-relate [role="radiogroup"], .report-switch').count(), 0, 'a case with an old form part opens no form');
  assert.equal(await note(old.page).innerText(), '', 'and says nothing');
  await old.context.close();

  // 6. placement: at tablet width the button group sits in the bar, left of the toggle and not over it; on a phone it is in the sheet bar
  const tablet = await open({ width: 1000, height: 800 });
  await tablet.page.goto(`${ORIGIN}/#/explore?mode=relate`, { waitUntil: 'load' });
  await ready(tablet.page);
  const save = await tablet.page.locator('[data-control="save-case"]').boundingBox();
  const toggle = await tablet.page.locator('[data-control="chat-toggle"]').boundingBox();
  const listBox = await tablet.page.locator('[data-control="saved-cases"]').boundingBox();
  const factsBox = await tablet.page.locator('[data-control="data-facts"]').boundingBox();
  assert.ok(save && toggle && listBox && factsBox, 'all four controls are drawn');
  assert.ok(save.x + save.width <= factsBox.x + 1 && factsBox.x + factsBox.width <= listBox.x + 1 && listBox.x + listBox.width <= toggle.x + 1, 'save, then the "?" button, then the list button, then the toggle, side by side with no overlap');
  assert.ok(Math.abs((save.y + save.height / 2) - (toggle.y + toggle.height / 2)) <= 12, 'on one row');
  assert.ok(toggle.x + toggle.width <= 1000, 'inside the window');
  await tablet.context.close();

  const phone = await open({ width: 390, height: 844 });
  await phone.page.goto(`${ORIGIN}/#/explore?mode=relate`, { waitUntil: 'load' });
  await ready(phone.page);
  assert.equal(await phone.page.locator('.explore-stage-head').count(), 0);
  await phone.page.locator('.sheet-opener, [data-sheet="opener"]').first().click();
  await phone.page.locator('[data-control="save-case"]').waitFor({ state: 'visible', timeout: 10_000 });
  const pb = await phone.page.locator('[data-control="save-case"]').boundingBox();
  assert.ok(pb && pb.x >= 0 && pb.x + pb.width <= 390, 'the button is inside a 390 px window');
  await phone.context.close();

  assert.deepEqual(foreign, [], 'no request left 127.0.0.1');
  assert.deepEqual(errors, [], 'no page error');
  await first.context.close();
});
