// HERO-LOCKUP MUST-1 (Orbit 19 Nov), in a real browser: on a real phone first screen the lockup costs the hero's chain no room. The
// middle node (Holding C) and every company of the chain (Company A to Holding D) stand at or above the place
// they had before the lockup at 390x664 (iPhone Safari with its toolbars), 375x667 (iPhone SE), 390x844 and 360x740; only the
// owner, already at the top of the box, sits lower. The first screen keeps its chain, tags included: at 390x664, 375x667 and 360x740 Holding
// C (the lowest node kept there), Holding D and the owner; at 390x844 the whole chain, Company A with its tag too.
// It renders the real header bar (from the app shell), the real lockup, the real headline, sub line and ask box, and the real hero (its still) with the real
// stylesheets and fonts, then puts each chain node where the engine puts it: the phone box scaled to cover the stage (field.ts fieldFor).
// It needs Chrome; with no Chrome on the machine the whole file is skipped (and says so). Chrome path: CHROME_PATH, else /usr/bin/google-chrome.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../app/shell';
import { createFixtureBackend } from '../../backend/fixture';
import { HomeHero } from '../../home-hero/HomeHero';
import { fieldFor } from '../../home-hero/field';
import { CHAIN_AT, CHAIN_TAG_AT, TAG_H } from '../../home-hero/layout';
import { HUB_R } from '../../home-hero/look';
import { WEB } from '../../testing/contracts';
import { P } from '../shared/strings';
import { AskBox } from './AskBox';
import { HeroLockup } from './HeroLockup';

const ORIGIN = 'http://phone.test';
const css = [
  'theme/tokens.css', 'theme/typography.css', 'theme/motion.css', 'theme/ask.css', 'theme/header.css', 'pages/shared/page.css', 'app/shell.css',
  'chat/chat.css', 'pages/landing/landing.css', 'home-hero/home-hero.css',
].map((f) => readFileSync(join(WEB, 'src', f), 'utf-8')).join('\n').replace(/url\("\/fonts\//g, `url("${ORIGIN}/fonts/`);
const chrome = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const HAVE = existsSync(chrome);
if (!HAVE) process.stderr.write(`heroPhone.browser.test: skipped, no Chrome at ${chrome} (set CHROME_PATH)\n`); // a skipped file prints nothing of its own (console output is dropped)

const served = (html: string) => html
  .replace(/src="[^"]*?\/public\/(brand\/[^"]+)"/g, `src="${ORIGIN}/$1"`)
  .replace(/src="[^"]*?\/brand-neo4j\/([^"]+)"/g, `src="${ORIGIN}/brand-neo4j/$1"`);
const noop = () => undefined;
/** The real header bar, as the app renders it (its height sets where the hero starts). */
const header = /<header[\s\S]*?<\/header>/.exec(renderToString(h(App, { backend: createFixtureBackend(), path: '/explore' })))![0];
const page = () =>
  `<!doctype html><html data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css} *{animation:none!important;transition:none!important}body{margin:0;background:var(--ground)}</style></head><body>` +
  `<div class="shell" data-page="landing">${served(header)}<main class="landing"><section class="landing-hero-section"><div class="landing-hero-copy">` +
  served(renderToString(h(HeroLockup, {}))) +
  `<div class="landing-hero-zone"><h1 class="landing-headline" id="landing-headline">${P.landing.headline}</h1><p class="landing-sub">${P.landing.subDemo}</p>` +
  `<div class="landing-ask" role="search">${renderToString(h(AskBox, { value: '', onInput: noop, onSubmit: noop, placeholder: P.landing.askPlaceholderDemo }))}</div></div></div>` +
  `<div class="landing-hero-frame">${renderToString(h(HomeHero, { theme: 'light', live: false, className: 'landing-hero' }))}</div>` +
  `</section></main></div></body></html>`;

/** The chain bottom up: Company A, Holding B, Holding C (the middle node), Holding D, the owner. */
const NAMES = ['Company A', 'Holding B', 'Holding C', 'Holding D', 'Person A'] as const;
/** Node centre y in the viewport on the last build before the lockup (measured on its build, reduced motion, light). */
const BEFORE: Record<string, readonly number[]> = {
  '390x664': [809.5, 746.2, 653.5, 526.8, 395.2],
  '375x667': [792.7, 731.7, 642.6, 520.8, 394.2],
  '390x844': [809.5, 746.2, 653.5, 526.8, 395.2],
  '360x740': [775.8, 717.3, 631.8, 514.8, 393.3],
};
/** The chain nodes (by index) that must be in the first screen with their tags (that build had these, but cut Company A's tag at 390x844 by 0.5 px). */
const KEEP: Record<string, readonly number[]> = { '390x664': [2, 3, 4], '375x667': [2, 3, 4], '390x844': [0, 1, 2, 3, 4], '360x740': [2, 3, 4] };
const OWNER_HALF = 11;

describe.skipIf(!HAVE)('HERO-LOCKUP MUST-1: the phone first screen keeps the chain it had before the lockup (real browser)', () => {
  let browser: Browser;
  let pg: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-gpu'] });
    pg = await browser.newPage({ viewport: { width: 390, height: 664 } });
    await pg.route(`${ORIGIN}/**`, async (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname);
      const file = path.startsWith('/brand-neo4j/') ? join(WEB, path) : join(WEB, 'public', path);
      if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
      const type = file.endsWith('.svg') ? 'image/svg+xml' : file.endsWith('.woff2') ? 'font/woff2' : 'text/html';
      return route.fulfill({ status: 200, body: readFileSync(file), headers: { 'content-type': type, 'access-control-allow-origin': '*' } });
    });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });

  const stageAt = async (w: number, hgt: number) => {
    await pg.setViewportSize({ width: w, height: hgt });
    await pg.route(`${ORIGIN}/`, (route) => route.fulfill({ status: 200, body: page(), headers: { 'content-type': 'text/html' } }));
    await pg.goto(`${ORIGIN}/`);
    await pg.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; })))); });
    await pg.unroute(`${ORIGIN}/`);
    return pg.evaluate(() => {
      const r = document.querySelector('.hh-stage')!.getBoundingClientRect();
      return { t: r.top, w: r.width, h: r.height, scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
  };

  for (const size of Object.keys(BEFORE)) {
    const [w, hgt] = size.split('x').map(Number) as [number, number];
    it(`${size}: Holding C and the other companies at or above their places before the lockup, and the first screen keeps ${KEEP[size]!.map((k) => NAMES[k]).join(', ')} with their tags`, async () => {
      const s = await stageAt(w, hgt);
      expect(s.scroll).toBeLessThanOrEqual(0);
      const f = fieldFor('tall', s.w, s.h);
      const y = CHAIN_AT.tall.map(([, fy]) => s.t + f.offY + fy * 450 * f.scale);
      const report = y.map((v, k) => `${NAMES[k]} ${v.toFixed(1)} (was ${BEFORE[size]![k]})`).join('; ');
      expect(y[2]!, `the middle node: ${report}`).toBeLessThanOrEqual(BEFORE[size]![2]! + 0.5);
      for (const k of [0, 1, 3]) expect(y[k]!, `${NAMES[k]}: ${report}`).toBeLessThanOrEqual(BEFORE[size]![k]! + 0.5);
      for (const k of KEEP[size]!) {
        const bottom = k === 4 ? y[k]! + OWNER_HALF : Math.max(y[k]! + HUB_R * f.scale, y[k]! + CHAIN_TAG_AT.tall[k]![1]! + TAG_H);
        expect(bottom, `${NAMES[k]} and its tag in the first screen (${hgt} px): ${report}`).toBeLessThanOrEqual(hgt);
      }
    }, 30_000);
  }
});
