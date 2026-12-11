// AI-KEY-954 (owner #954, #955) in a real browser on the site build (no door URL). (a) No key: no text field in the chat, the worked examples
// play, the key line shows. (b) Pasting a fake key brings the field back; a question goes to api.anthropic.com only (mocked here: every other
// host is refused, and no real request leaves), and the key is in no URL, no localStorage and no console line. (c) Forget key goes back
// to (a). A refused key reopens the dialog with one plain line. Nothing scrolls sideways, with the dialog open, at a wide or a phone width.
// FIX1 (review P1 and its test gaps): an own key whose account has no credit keeps Forget key and says so in one own-key line; and a turn
// that reads (tool_use) and then presents answers with a Cypher block.
// Build with npm run build:site, then run with VEIL_CHROMIUM set to an installed Chromium and VEIL_E2E_PORT to a free port.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const DIST = fileURLToPath(new URL('../dist-site/', import.meta.url));
const PORT = Number(process.env.VEIL_E2E_PORT || 4967);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const FAKE = 'test-fake-key-not-real-e2e-0005';
const API = 'https://api.anthropic.com/v1/messages';
const LINE = 'Run Ask locally with your own AI key.';
const COMMAND = 'ANTHROPIC_API_KEY=your-key make ai-dev';
const REFUSED = 'That key did not work. Check it and paste it again.';
const NO_CREDIT = 'Your Anthropic account has no credit. Add credit in the Anthropic console, then add your AI key again, or Forget key.';
const chrome = process.env.VEIL_CHROMIUM;
const skip = !existsSync(new URL('../dist-site/index.html', import.meta.url)) ? 'run npm run build:site first'
  : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access, content-type',
};
const TEXT_REPLY = {
  id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'end_turn',
  content: [{ type: 'text', text: 'Hello from the mock.' }], usage: { input_tokens: 1, output_tokens: 1 },
};

const toolTurn = (id, name, input) => ({
  id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id, name, input }], usage: { input_tokens: 1, output_tokens: 1 },
});
// the view spec the model would give `present`: the top owners as a ranked list, led by the first one's name
const SPEC = JSON.stringify({ v: 1, lead: { t: '{0} holds the most.', s: ['r1.1.name'] }, blocks: [{ k: 'ranked', r: 'r1', name: 'name', value: 'held', top: 3 }] });

/** One page on a fresh context: every request outside the local server is refused but Anthropic's, which `api` answers (mocked):
 * 'ok' a text reply, 'refuse' a 401, 'credit' a 400 "credit balance is too low" (the visitor's own account is empty), 'answer' a read
 * (top_owners) and then, on every later call, `present` (the model's own answer). */
async function openPage(browser, { width = 1440, height = 900, api = 'ok' } = {}) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
  const page = await context.newPage();
  const seen = { requests: [], api: [], console: [] };
  let calls = 0;
  page.on('console', (m) => seen.console.push(m.text()));
  page.on('pageerror', (e) => seen.console.push(String(e)));
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    seen.requests.push({ url: req.url(), method: req.method(), headers: await req.allHeaders(), body: req.postData() ?? '' });
    if (url.origin === ORIGIN) return route.continue();
    if (req.url() === API) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      seen.api.push({ headers: await req.allHeaders(), body: req.postData() ?? '' });
      calls++;
      if (api === 'refuse') return route.fulfill({ status: 401, headers: CORS, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
      if (api === 'credit') return route.fulfill({ status: 400, headers: CORS, json: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } } });
      if (api === 'answer') return route.fulfill({ status: 200, headers: CORS, json: calls === 1 ? toolTurn('toolu_e2e_1', 'top_owners', { k: 3 }) : toolTurn(`toolu_e2e_${calls}`, 'present', { spec: SPEC }) });
      return route.fulfill({ status: 200, headers: CORS, json: TEXT_REPLY });
    }
    return route.abort();
  });
  await page.goto(`${ORIGIN}/#/explore`);
  await page.locator('main[data-mode="ai"]').waitFor();
  await page.locator('[data-chat="key-line"]').waitFor({ state: 'attached' });
  // on a phone the chat sits in the bottom sheet: open it, as a visitor would
  const opener = page.locator('[data-control="sheet-open"]');
  if (await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  await page.locator('[data-chat="key-line"]').waitFor();
  return { context, page, seen };
}

/** Every box this lane draws (the key gate, the key line, the dialog) or the chat panel holds that scrolls sideways (overflow-x auto or
 * scroll and wider inside), and the page itself. Clipped boxes (overflow hidden: the screen-reader line, the decoration) do not scroll, so
 * they are not counted (P-45). On a phone at half height, once the thread holds a turn, the chips row is one row that scrolls sideways
 * by design (sheet.css, RV19c: a fade and a chevron say so); this lane does not touch it, so `allowChipRow` leaves it out there. */
const sideways = (page, { allowChipRow = false } = {}) => page.evaluate((allowChipRow) => {
  const out = [...document.querySelectorAll('.chat-panel, .chat-panel *, .chat-keydlg, .chat-keydlg *')]
    .filter((el) => !(allowChipRow && el.matches('.explore-sheet[data-snap="half"] .chat-chips')))
    .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowX))
    .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${el.scrollWidth}>${el.clientWidth}`);
  if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}>${innerWidth}`);
  return out;
}, allowChipRow);

/** (a): no text field in the chat at all, the key line and the button are shown, and a worked example plays from its chip. */
async function assertNoKey(page) {
  assert.equal(await page.locator('[data-chat="field"]').count(), 0, 'no Ask field without a key');
  assert.equal(await page.locator('.chat-foot input, .chat-foot textarea').count(), 0, 'no input of any kind in the chat foot');
  assert.equal((await page.locator('[data-chat="key-line"]').innerText()).trim(), LINE);
  assert.ok(await page.locator('[data-chat="key-add"]').isVisible());
  // OWNER-1015: the shell command leads (above the in-tab button), and the gate holds no link to a repo file (owner #1016)
  assert.equal((await page.locator('[data-chat="key-cmd"]').innerText()).trim(), COMMAND);
  assert.equal(await page.locator('[data-chat="key-self"] code').innerText(), 'README.md');
  assert.equal(await page.locator('[data-chat="key-gate"] a').count(), 0, 'the gate has no link');
  // top to bottom: line, command, pointer, then the in-tab line and its button share the last row (the button is taller, so compare with the pointer's bottom)
  const [line, cmd, self, or, add] = await page.evaluate(() => ['key-line', 'key-cmd', 'key-self', 'key-or', 'key-add'].map((n) => { const b = document.querySelector(`[data-chat="${n}"]`).getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; }));
  assert.ok(line.bottom <= cmd.top && cmd.bottom <= self.top && self.bottom <= or.top && self.bottom <= add.top, 'the gate reads top to bottom: line, command, pointer, in-tab option');
}

async function addKey(page, key = FAKE) {
  await page.locator('[data-chat="key-add"]').click();
  const dialog = page.locator('[data-chat="key-dialog"]');
  await dialog.waitFor();
  await dialog.locator('input').fill(key);
  await page.locator('[data-chat="key-save"]').click();
  await page.locator('[data-chat="field"] input').waitFor({ timeout: 60_000 });
}

/** The key is nowhere a page leaks it: the address, localStorage, a console line, or any request but Anthropic's own header. */
async function assertKeyStaysPut(page, seen) {
  assert.ok(!page.url().includes(FAKE), 'the key is not in the address');
  const local = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  assert.ok(!local.includes(FAKE), 'the key is not in localStorage');
  assert.ok(!seen.console.some((l) => l.includes(FAKE)), 'the key is not in the console');
  for (const r of seen.requests) {
    assert.ok(!r.url.includes(FAKE), `no URL holds the key: ${r.url}`);
    assert.ok(!r.body.includes(FAKE), `no request body holds the key: ${r.url}`);
    if (r.url !== API) assert.ok(!Object.values(r.headers).some((v) => v.includes(FAKE)), `only Anthropic gets the key header: ${r.url}`);
  }
}

test('AI-KEY-954: no key, add a key, ask (to Anthropic only, mocked), forget the key', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const { context, page, seen } = await openPage(browser);
    // (a)
    await assertNoKey(page);
    const chip = page.locator('[data-chat="chip"]').first();
    assert.ok(await chip.isEnabled(), 'a worked example can be picked');
    await chip.click();
    await page.locator('[data-chat="turn"]').first().waitFor({ timeout: 30_000 });
    assert.equal(seen.api.length, 0, 'a worked example calls no API');

    // (b)
    await page.locator('[data-chat="key-add"]').click();
    const dialog = page.locator('[data-chat="key-dialog"]');
    await dialog.waitFor();
    assert.equal(await dialog.locator('a').getAttribute('href'), 'https://console.anthropic.com/settings/keys');
    assert.match(await dialog.innerText(), /Your tab sends the key only to Anthropic\. Calls are billed to your Anthropic account\. Your key stays in this tab until you close it or choose Forget key\./);
    assert.deepEqual(await sideways(page), [], 'nothing scrolls sideways with the dialog open');
    await dialog.locator('input').fill(FAKE);
    await page.locator('[data-chat="key-save"]').click();
    const field = page.locator('[data-chat="field"] input');
    await field.waitFor({ timeout: 60_000 });
    assert.equal(await page.locator('[data-chat="key-dialog"]').count(), 0);
    await field.fill('Who owns Brindle Property Ltd?');
    await field.press('Enter');
    for (const end = Date.now() + 90_000; seen.api.length === 0 && Date.now() < end;) await page.waitForTimeout(250);
    assert.ok(seen.api.length >= 1, 'the question reached the (mocked) Anthropic API');
    const call = seen.api[0];
    assert.equal(call.headers['x-api-key'], FAKE);
    assert.equal(call.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.ok(!call.body.includes(FAKE), 'the key is not in the body');
    const outside = seen.requests.filter((r) => new URL(r.url).origin !== ORIGIN).map((r) => new URL(r.url).host);
    assert.deepEqual([...new Set(outside)], ['api.anthropic.com'], 'the only host outside the page is api.anthropic.com');
    await assertKeyStaysPut(page, seen);
    const session = await page.evaluate(() => Object.keys(sessionStorage));
    assert.ok(session.includes('veil.aiKey'), 'the key lives in this tab (sessionStorage)');

    // (c)
    await page.locator('[data-chat="key-forget"]').click();
    await page.locator('[data-chat="key-line"]').waitFor({ timeout: 30_000 });
    await assertNoKey(page);
    assert.ok(!(await page.evaluate(() => JSON.stringify(Object.entries(sessionStorage)))).includes(FAKE), 'Forget key empties the tab storage');
    await assertKeyStaysPut(page, seen);
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
});

test('AI-KEY-954: a refused key ends on one plain line and opens the dialog again; the phone width has no sideways scroll', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const { context, page, seen } = await openPage(browser, { width: 390, height: 844, api: 'refuse' });
    await page.evaluate(() => document.querySelector('[data-chat="key-line"]')?.scrollIntoView());
    await assertNoKey(page);
    assert.deepEqual(await sideways(page), [], 'no sideways scroll at 390 px with no key');
    await addKey(page);
    const field = page.locator('[data-chat="field"] input');
    await field.fill('Who owns Brindle Property Ltd?');
    await field.press('Enter');
    const dialog = page.locator('[data-chat="key-dialog"]');
    await dialog.waitFor({ timeout: 90_000 });
    const alerts = dialog.locator('[role="alert"]');
    assert.equal(await alerts.count(), 1);
    assert.equal((await alerts.innerText()).trim(), REFUSED);
    assert.deepEqual(await sideways(page, { allowChipRow: true }), [], 'no sideways scroll at 390 px with the dialog open');
    const box = await dialog.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, `the dialog fits the phone width: ${JSON.stringify(box)}`);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('veil.aiKey')), null, 'a refused key is forgotten');
    await assertKeyStaysPut(page, seen);
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
});

test('AI-KEY-954 FIX1: an own key with no credit keeps Forget key in the gate and says so in one own-key line', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const { context, page, seen } = await openPage(browser, { api: 'credit' });
    await addKey(page);
    const field = page.locator('[data-chat="field"] input');
    await field.fill('Who owns Brindle Property Ltd?');
    await field.press('Enter');
    // the live path drops to the worked examples (the gate comes back) while the key is still held
    await page.locator('[data-chat="key-gate"]').waitFor({ timeout: 90_000 });
    assert.ok(seen.api.length >= 1, 'the question reached the (mocked) Anthropic API');
    assert.equal(await page.locator('[data-chat="field"]').count(), 0, 'the field is gone in the gate');
    // a live turn's notice is a card in an answer turn (.gu-notice-text), not one of the page's own notice turns
    const notice = page.locator('.gu-notice-text').last();
    assert.equal((await notice.innerText()).trim(), NO_CREDIT, 'one own-key line, not the site budget');
    assert.ok(await page.locator('[data-chat="key-forget"]').isVisible(), 'Forget key is reachable inside the gate');
    assert.notEqual(await page.evaluate(() => sessionStorage.getItem('veil.aiKey')), null, 'the key is still held');
    await assertKeyStaysPut(page, seen);
    await page.locator('[data-chat="key-forget"]').click();
    await page.locator('[data-chat="key-forget"]').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => sessionStorage.getItem('veil.aiKey')), null, 'Forget key empties the tab storage');
    assert.ok(await page.locator('[data-chat="key-add"]').isVisible(), 'the gate offers Add your AI key again');
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
});

test('AI-KEY-954 FIX1: a turn that reads (tool_use) and then presents is an answer with a Cypher block', { skip, timeout: 300_000 }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const { context, page, seen } = await openPage(browser, { api: 'answer' });
    await addKey(page);
    const field = page.locator('[data-chat="field"] input');
    await field.fill('Which owners hold the most companies?');
    await field.press('Enter');
    const answer = page.locator('[data-chat="turn"][data-role="answer"]').first();
    await answer.waitFor({ timeout: 120_000 });
    assert.ok(seen.api.length >= 2, `the read and the present were two calls to the (mocked) API: ${seen.api.length}`);
    const second = JSON.parse(seen.api[1].body);
    assert.ok(second.messages.some((m) => m.role === 'user' && Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result')), 'the second call carried the read result back');
    assert.equal(await page.locator('[data-kind="notice"]').count(), 0, 'no notice card (relate_required and the rest): the question was answered');
    const code = answer.locator('[data-kind="cypher_block"] [data-code]').first();
    assert.match(await code.innerText(), /MATCH/, 'the answer shows the Cypher that ran');
    assert.ok(await page.locator('[data-chat="key-forget"]').isVisible(), 'the key is still on, with Forget key');
    assert.equal(await page.locator('[data-chat="key-gate"]').count(), 0, 'the live path stays up after an answer');
    await assertKeyStaysPut(page, seen);
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
});
