// FX0-T6 (Orbit ruling), in a real browser: the busy look after Enter moves nothing. The busy AskBox differs from the typed one by exactly
// two attributes (aria-busy on the field, aria-disabled on the send button); the page toggles those on the live field and checks that the
// field, the text and the button keep their boxes to the pixel and that no layout shift is recorded, at 1440x900 and 390x844, light and
// dark (the lockup above the field). It also checks that the look does change (the button is held pressed, the
// question dims) and that nothing animates, with and without reduced motion.
// It renders the real header bar, lockup, headline, sub line and ask box with the real stylesheets. It needs Chrome; with no Chrome on the
// machine the whole file is skipped (and says so). Chrome path: CHROME_PATH, else /usr/bin/google-chrome.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../app/shell';
import { createFixtureBackend } from '../../backend/fixture';
import { WEB } from '../../testing/contracts';
import { P } from '../shared/strings';
import { AskBox } from './AskBox';
import { HeroLockup } from './HeroLockup';

const ORIGIN = 'http://busy.test';
const css = [
  'theme/tokens.css', 'theme/typography.css', 'theme/motion.css', 'theme/ask.css', 'theme/header.css', 'pages/shared/page.css', 'app/shell.css',
  'chat/chat.css', 'pages/landing/landing.css',
].map((f) => readFileSync(join(WEB, 'src', f), 'utf-8')).join('\n').replace(/url\("\/fonts\//g, `url("${ORIGIN}/fonts/`);
const chrome = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const HAVE = existsSync(chrome);
if (!HAVE) process.stderr.write(`askBusy.browser.test: skipped, no Chrome at ${chrome} (set CHROME_PATH)\n`);

const Q = 'Who controls Eddy Park Health Ltd?';
const noop = () => undefined;
const box = (busy: boolean) => renderToString(h(AskBox, { value: Q, onInput: noop, onSubmit: noop, placeholder: P.landing.askPlaceholderDemo, busy }));
const served = (html: string) => html
  .replace(/src="[^"]*?\/public\/(brand\/[^"]+)"/g, `src="${ORIGIN}/$1"`)
  .replace(/src="[^"]*?\/brand-neo4j\/([^"]+)"/g, `src="${ORIGIN}/brand-neo4j/$1"`);
const header = /<header[\s\S]*?<\/header>/.exec(renderToString(h(App, { backend: createFixtureBackend(), path: '/explore' })))![0];
const page = (theme: 'light' | 'dark') =>
  `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css} body{margin:0;background:var(--ground)}</style></head><body>` +
  `<div class="shell" data-page="landing">${served(header)}<main class="landing"><section class="landing-hero-section"><div class="landing-hero-copy">` +
  served(renderToString(h(HeroLockup, {}))) +
  `<div class="landing-hero-zone"><h1 class="landing-headline">${P.landing.headline}</h1><p class="landing-sub">${P.landing.subDemo}</p>` +
  `<div class="landing-ask" role="search">${box(false)}</div></div></div></section></main></div></body></html>`;

describe('the busy AskBox is the typed one plus two attributes', () => {
  it('aria-busy="true" on the field and aria-disabled="true" on the send button, nothing else', () => {
    const strip = (s: string) => s.replace(' aria-busy="true"', '').replace(' aria-disabled="true"', '');
    expect(box(true)).toContain('aria-busy="true"');
    expect(box(true)).toContain('aria-disabled="true"');
    expect(box(false)).not.toContain('aria-busy');
    expect(box(false)).not.toContain('aria-disabled');
    expect(strip(box(true))).toBe(box(false));
  });
});

describe.skipIf(!HAVE)('FX0-T6: the busy look moves no box and shifts no layout (real browser)', () => {
  let browser: Browser;
  let pg: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-gpu'] });
    pg = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: 'Mozilla/5.0' });
    await pg.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== ORIGIN) return route.abort(); // nothing leaves the machine
      const path = decodeURIComponent(url.pathname);
      if (path === '/') return route.fulfill({ status: 200, body: html, headers: { 'content-type': 'text/html' } });
      const file = path.startsWith('/brand-neo4j/') ? join(WEB, path) : join(WEB, 'public', path);
      if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
      const type = file.endsWith('.svg') ? 'image/svg+xml' : file.endsWith('.woff2') ? 'font/woff2' : 'text/plain';
      return route.fulfill({ status: 200, body: readFileSync(file), headers: { 'content-type': type, 'access-control-allow-origin': '*' } });
    });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });
  let html = '';

  type Look = { boxes: number[][]; send: string; text: string; anims: number };
  /** The page at that size and look, then the busy attributes toggled on the live field; boxes and the layout shifts over two frames. */
  async function toggle(w: number, hgt: number, theme: 'light' | 'dark', reduce: boolean) {
    html = page(theme);
    await pg.setViewportSize({ width: w, height: hgt });
    await pg.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
    await pg.goto(`${ORIGIN}/`);
    await pg.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; })))); });
    await pg.focus('.landing-ask-text'); // Enter is pressed in the focused field
    return pg.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
      const shifts: number[] = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) shifts.push((e as unknown as { value: number }).value); }).observe({ type: 'layout-shift', buffered: true });
      await frame(); await frame();
      const before = shifts.length;
      const field = document.querySelector('[data-ask="field"]') as HTMLElement;
      const send = document.querySelector('[data-ask="send"]') as HTMLElement;
      const text = document.querySelector('.landing-ask-text') as HTMLElement;
      const look = (): Look => ({
        boxes: [field, text, send].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }),
        send: getComputedStyle(send).boxShadow, text: getComputedStyle(text).color, anims: document.getAnimations().length,
      });
      const rest = look();
      field.setAttribute('aria-busy', 'true');
      send.setAttribute('aria-disabled', 'true');
      const busy = look();
      await frame(); await frame();
      const later = look();
      return { rest, busy, later, shifts: shifts.slice(before) };
    });
  }

  for (const [w, hgt] of [[1440, 900], [390, 844]] as const) {
    for (const theme of ['light', 'dark'] as const) {
      it(`${w}x${hgt} ${theme}: same boxes, no layout shift, a pressed button and a dimmed question, nothing animates`, async () => {
        const r = await toggle(w, hgt, theme, false);
        expect(r.busy.boxes).toEqual(r.rest.boxes);
        expect(r.later.boxes).toEqual(r.rest.boxes);
        expect(r.shifts).toEqual([]);
        expect(r.busy.send).not.toBe(r.rest.send); // the button is held pressed (the inset press shadow)
        expect(r.busy.send).toContain('inset');
        expect(r.busy.text).not.toBe(r.rest.text); // the question dims to the placeholder colour
        expect(r.later.anims).toBe(0);
      }, 30_000);
    }
  }
  it('390x844 with reduced motion: the same look and boxes, nothing animates', async () => {
    const r = await toggle(390, 844, 'light', true);
    expect(r.busy.boxes).toEqual(r.rest.boxes);
    expect(r.shifts).toEqual([]);
    expect(r.busy.send).not.toBe(r.rest.send);
    expect(r.later.anims).toBe(0);
  }, 30_000);
});
