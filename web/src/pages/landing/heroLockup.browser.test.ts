// HERO-LOCKUP phase 2, in a real browser: the hero lockup (the VEIL logo alone; #667: the hairline and the text credit are gone) sits on ONE line above the
// headline at 320, 360, 390, 1024 and 1440 px, light and dark. Never past its column; the desktop VEIL is 56 px and the phone scales it to fit.
// It renders the real component and the real headline into the real copy column with the real stylesheets and fonts (served from web/public).
// It needs Chrome; with no Chrome on the machine the whole file is skipped (and says so). Chrome path: CHROME_PATH, else /usr/bin/google-chrome.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { P } from '../shared/strings';
import { HomeHero } from '../../home-hero/HomeHero';
import { WEB } from '../../testing/contracts';
import { HeroLockup } from './HeroLockup';

const ORIGIN = 'http://lockup.test';
const css = ['theme/tokens.css', 'theme/typography.css', 'theme/motion.css', 'theme/header.css', 'pages/landing/landing.css', 'home-hero/home-hero.css']
  .map((f) => readFileSync(join(WEB, 'src', f), 'utf-8'))
  .join('\n')
  .replace(/url\("\/fonts\//g, `url("${ORIGIN}/fonts/`);
const chrome = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const HAVE = existsSync(chrome);
if (!HAVE) process.stderr.write(`heroLockup.browser.test: skipped, no Chrome at ${chrome} (set CHROME_PATH)\n`); // a skipped file prints nothing of its own (console output is dropped)

/** Every image address points at the test origin, which serves web/public from disk. */
const served = (html: string) => html.replace(/src="[^"]*?\/public\/(brand\/[^"]+)"/g, `src="${ORIGIN}/$1"`);

/** The hero section as the page builds it: the copy column over the hero frame in the same grid cell. With `lockup` false it is the section
 * as it was before the lockup (no lockup, the copy's plain 40 px foot), the reference for the headline's y. The frame
 * holds the real hero (its still): its size sets the section's height, and a pointer that falls through the copy column lands on its stage,
 * as it would land on the graph. */
const page = (theme: 'light' | 'dark', lockup = true) =>
  `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css} *{animation:none!important;transition:none!important}body{margin:0;background:var(--ground)}</style></head><body>` +
  `<main class="landing"><section class="landing-hero-section"><div class="landing-hero-copy"${lockup ? '' : ' style="padding-bottom: var(--space-10)"'}>` +
  (lockup ? served(renderToString(h(HeroLockup, {}))) : '') +
  `<div class="landing-hero-zone"><h1 class="landing-headline" id="landing-headline">${P.landing.headline}</h1><p class="landing-sub">${P.landing.subDemo}</p>` +
  `<div class="landing-ask"><div class="landing-ask-field"></div></div></div></div>` +
  `<div class="landing-hero-frame">${renderToString(h(HomeHero, { theme, live: false, className: 'landing-hero' }))}</div></section></main></body></html>`;

interface Box { l: number; r: number; t: number; b: number; h: number; w: number }
interface Measure {
  row: Box; copy: Box; headline: Box; items: { cls: string; box: Box; src: string; loaded: boolean }[];
  headlineLines: number; scroll: number;
}
function measure(): Measure {
  const box = (el: Element): Box => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height, w: r.width }; };
  const lines = (el: Element | null) => {
    if (!el) return 0;
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set<number>();
    for (const r of range.getClientRects()) if (r.height > 0 && r.width > 0) tops.add(Math.round(r.top / 4));
    return tops.size;
  };
  const row = document.querySelector('.landing-lockup-row')!;
  const copy = document.querySelector('.landing-hero-copy')!;
  const cs = getComputedStyle(copy);
  const cb = box(copy);
  const content = { ...cb, l: cb.l + parseFloat(cs.paddingLeft), r: cb.r - parseFloat(cs.paddingRight) };
  // the visible parts of the row: the shown VEIL image
  const leaves = [...row.querySelectorAll('img')].filter((e) => getComputedStyle(e).display !== 'none');
  const items = leaves.map((e) => ({ cls: e.className, box: box(e), src: e instanceof HTMLImageElement ? e.currentSrc : '', loaded: e instanceof HTMLImageElement ? e.complete && e.naturalWidth > 0 : true }));
  const headline = document.querySelector('.landing-headline')!;
  return {
    row: box(row), copy: content, headline: box(headline), items,
    headlineLines: lines(headline), scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}

const WIDTHS = [320, 360, 390, 1024, 1440] as const;

describe.skipIf(!HAVE)('HERO-LOCKUP: the lockup is one line above the headline at every width (real browser)', () => {
  let browser: Browser;
  let pg: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-gpu'] });
    pg = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await pg.route(`${ORIGIN}/**`, async (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname);
      const file = join(WEB, 'public', path);
      if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
      const type = file.endsWith('.svg') ? 'image/svg+xml' : file.endsWith('.woff2') ? 'font/woff2' : 'text/html';
      return route.fulfill({ status: 200, body: readFileSync(file), headers: { 'content-type': type, 'access-control-allow-origin': '*' } });
    });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });

  const load = async (w: number, hgt: number, theme: 'light' | 'dark', lockup = true): Promise<void> => {
    await pg.setViewportSize({ width: w, height: hgt });
    await pg.route(`${ORIGIN}/`, (route) => route.fulfill({ status: 200, body: page(theme, lockup), headers: { 'content-type': 'text/html' } }));
    await pg.goto(`${ORIGIN}/`);
    await pg.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; })))); });
    await pg.unroute(`${ORIGIN}/`);
  };
  const at = async (w: number, theme: 'light' | 'dark'): Promise<Measure> => {
    await load(w, 900, theme);
    return pg.evaluate(measure);
  };

  // MUST-2 (review 19 Nov): the copy column takes no pointer (RV42), so the lockup row must take it back, or a pointer over the logos falls
  // through to the graph behind them, picks a node and wakes its name tag. Every point of the row, 4 px apart, hits the lockup itself.
  for (const [w, hgt] of [[1440, 900], [1366, 657], [1024, 768]] as const) {
    it(`${w}x${hgt}: a pointer anywhere over the lockup row lands on the lockup, never on the hero stage behind it`, async () => {
      await load(w, hgt, 'light');
      const r = await pg.evaluate(() => {
        const b = document.querySelector('.landing-lockup-row')!.getBoundingClientRect();
        let n = 0;
        const through: string[] = [];
        for (let y = b.top + 1; y < b.bottom - 0.5; y += 4) {
          for (let x = b.left + 1; x < b.right - 0.5; x += 4) {
            n++;
            const el = document.elementFromPoint(x, y);
            if (!el || !el.closest('.landing-lockup-row')) through.push(`${Math.round(x)},${Math.round(y)}:${el ? el.className : 'none'}`);
          }
        }
        // a control point beside the row (right of it, same height) still reaches the stage: the field next to the logos stays live
        const beside = document.elementFromPoint(Math.min(b.right + 40, innerWidth - 2), (b.top + b.bottom) / 2);
        return { n, through: through.slice(0, 5), misses: through.length, beside: beside ? beside.className : 'none' };
      });
      expect(r.n).toBeGreaterThan(300);
      expect(r.misses, `points that fall through the lockup: ${r.through.join(' ')}`).toBe(0);
      expect(r.beside).toBe('hh-stage');
    }, 30_000);
  }

  // S1 (review 19 Nov): on a desktop the lockup sits above the text and the copy takes the same height again at its foot, so the headline
  // keeps the y it had with no lockup (the hero's clear zone is measured against the words). Removing the foot padding moves it ~48 px.
  for (const [w, hgt] of [[1440, 900], [1366, 657], [1024, 768]] as const) {
    it(`${w}x${hgt}: the headline, the sub line and the field keep the y they have with no lockup`, async () => {
      const ys = async (lockup: boolean) => {
        await load(w, hgt, 'light', lockup);
        return pg.evaluate(() => ['.landing-headline', '.landing-sub', '.landing-ask'].map((q) => document.querySelector(q)!.getBoundingClientRect().top));
      };
      const without = await ys(false);
      const withLockup = await ys(true);
      withLockup.forEach((y, k) => expect(Math.abs(y - without[k]!), `part ${k}: ${y} with the lockup, ${without[k]} without`).toBeLessThan(0.5));
    }, 30_000);
  }

  for (const theme of ['light', 'dark'] as const) {
    for (const w of WIDTHS) {
      it(`${theme} ${w} px: the one VEIL logo, inside the column, the file loaded`, async () => {
        const m = await at(w, theme);
        expect(m.items.length, m.items.map((i) => i.cls).join(' | ')).toBe(1);
        for (const i of m.items) expect(i.loaded, i.cls).toBe(true);
        // the shown files follow the theme
        const veil = m.items[0]!;
        expect(veil.src).toMatch(theme === 'dark' ? /lockup-dark\.svg$/ : /lockup-light\.svg$/);
        // one line: every part is centred on the same axis, inside the row, and each starts right of the one before it (never stacked)
        const mid = (b: Box) => (b.t + b.b) / 2;
        for (const i of m.items) {
          expect(Math.abs(mid(i.box) - mid(veil.box)), `${i.cls} centre`).toBeLessThan(1);
          expect(i.box.t, `${i.cls} top`).toBeGreaterThanOrEqual(m.row.t - 0.5);
          expect(i.box.b, `${i.cls} bottom`).toBeLessThanOrEqual(m.row.b + 0.5);
        }
        expect(Math.abs(m.row.h - veil.box.h), 'the row is one VEIL logo high').toBeLessThan(1);
        // never past its column, and the page never scrolls sideways
        expect(m.row.l).toBeGreaterThanOrEqual(m.copy.l - 0.5);
        expect(veil.box.r).toBeLessThanOrEqual(m.copy.r + 0.5);
        expect(m.scroll).toBeLessThanOrEqual(0);
        // the headline sits under the lockup: the row has 16 px under it on a phone (Orbit) and 40 on a desktop, and the headline stays inside the column
        expect(m.headline.t - m.row.b).toBeGreaterThanOrEqual(w <= 700 ? 15.5 : 39.5);
        expect(m.headline.r).toBeLessThanOrEqual(m.copy.r + 0.5);
        expect(m.headlineLines).toBeLessThanOrEqual(w >= 1024 ? 3 : w >= 360 ? 4 : 5); // 320: the 40 px floor of the headline type sets 5 lines, as before the lockup
      }, 30_000);
    }
  }

  // MUST-1: the phone margin under the row is 16 px, and grows only where the margin unit allows (the wider phones, 26 px at 700)
  for (const w of [375, 390, 430, 480, 600, 700]) {
    it(`${w} px: 16 px or more under the row, 26 px at most`, async () => {
      const m = await at(w, 'light');
      expect(m.headline.t - m.row.b).toBeGreaterThanOrEqual(15.5);
      expect(m.headline.t - m.row.b).toBeLessThanOrEqual(26.5);
    }, 30_000);
  }

  for (const w of WIDTHS) {
    it(`${w} px: the sizes (desktop VEIL 56, narrower scaled to fit)`, async () => {
      const m = await at(w, 'light');
      const veil = m.items[0]!.box;
      if (w >= 1024) expect(veil.h).toBeCloseTo(56, 0);
      else expect(veil.h).toBeGreaterThanOrEqual(26); // never smaller than the 22 px header logo above it
    }, 30_000);
  }
});
