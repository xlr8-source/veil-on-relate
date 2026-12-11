// RV42, in a real browser: over the hero's text zone (headline, sub line, ask field) and over the lockup above it (HERO-LOCKUP MUST-2) the
// pointer never picks a node or wakes a name tag, and outside them the graph still does. Run with: node --test e2e/hero-text-zone.spec.mjs   (after npm run build:site)
//   VEIL_CHROMIUM=<path to a chromium binary>   needed; without it the test skips and prints why
//   VEIL_PLAYWRIGHT=<path to a playwright module>   optional; default is the playwright-core devDependency
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, DEFAULT_PORT } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '..', 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || DEFAULT_PORT);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65534) throw new Error('VEIL_E2E_PORT must be a port from 1024 to 65534');
const BASE = `http://127.0.0.1:${PORT}`;
const distReason = existsSync(join(DIST, 'index.html')) ? false : 'dist-site is not built; run npm run build:site first';
const chromiumReason = process.env.VEIL_CHROMIUM ? (existsSync(process.env.VEIL_CHROMIUM) ? false : `VEIL_CHROMIUM points at a missing file: ${process.env.VEIL_CHROMIUM}`) : 'VEIL_CHROMIUM is not set, so the browser test is skipped';
if (chromiumReason) console.log(`e2e skip: ${chromiumReason}`);

test('browser: a pointer over the hero text zone or the lockup never picks a node; outside them the graph still does', { skip: distReason || chromiumReason }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: process.env.VEIL_CHROMIUM, args: ['--disable-gpu'] });
  try {
    for (const [w, h] of [[1440, 900], [1366, 657], [1024, 768]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, userAgent: 'Mozilla/5.0' });
      await page.goto(`${BASE}/#/`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-hero="live"]', { timeout: 20000 });
      await page.waitForTimeout(2500); // the reveal has run and the field is at rest
      const zone = await page.evaluate(() => { const b = document.querySelector('[data-hero-zone]').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
      const stage = page.locator('.hh-stage');
      const cursorAt = async (x, y) => { await page.mouse.move(x, y); return stage.evaluate((el) => el.style.cursor || getComputedStyle(el).cursor); };
      // the zone holds what it says and no more: each of its sides touches one of the three
      const fit = await page.evaluate(() => {
        const z = document.querySelector('[data-hero-zone]').getBoundingClientRect();
        const kids = ['.landing-headline', '.landing-sub', '.landing-ask'].map((s) => document.querySelector(s).getBoundingClientRect());
        return { top: Math.abs(z.top - Math.min(...kids.map((k) => k.top))), bottom: Math.abs(z.bottom - Math.max(...kids.map((k) => k.bottom))), left: Math.abs(z.left - Math.min(...kids.map((k) => k.left))), right: z.right - Math.max(...kids.map((k) => k.right)) };
      });
      assert.ok(fit.top < 1 && fit.bottom < 1 && fit.left < 1 && fit.right < 1, `${w}: the zone is the box of the three: ${JSON.stringify(fit)}`);
      // inside: a grid of points 12 px apart; the element under each is in the zone, and the stage never shows the grab cursor
      let inside = 0;
      for (let y = zone.y + 2; y < zone.y + zone.h - 1; y += 12) {
        for (let x = zone.x + 2; x < zone.x + zone.w - 1; x += 12) {
          const inZone = await page.evaluate(([px, py]) => { const el = document.elementFromPoint(px, py); return !!el && !!el.closest('[data-hero-zone]'); }, [x, y]);
          assert.ok(inZone, `${w}: the element at ${Math.round(x)},${Math.round(y)} is not in the text zone`);
          const cur = await cursorAt(x, y);
          assert.ok(!/grab/.test(cur), `${w}: a node was picked at ${Math.round(x)},${Math.round(y)} inside the text zone (cursor ${cur})`);
          inside++;
        }
      }
      assert.ok(inside > 300, `${w}: only ${inside} points scanned`);
      // a press and a drag that start inside move nothing: no node is grabbed
      await page.mouse.move(zone.x + 40, zone.y + 30);
      await page.mouse.down();
      await page.mouse.move(zone.x + 140, zone.y + 60, { steps: 4 });
      assert.ok(!/grab/.test(await stage.evaluate((el) => el.style.cursor)), `${w}: a drag from inside the zone grabbed a node`);
      await page.mouse.up();
      // HERO-LOCKUP MUST-2: the lockup row above the zone takes the pointer too: over the logos no node is picked, no name tag wakes, and a
      // press and drag that start there grab nothing (the copy column itself takes no pointer, RV42)
      const row = await page.evaluate(() => { const b = document.querySelector('.landing-lockup-row').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
      const nameShown = () => page.evaluate(() => { const t = document.querySelector('.hh-name'); return t && parseFloat(t.style.opacity || '0') > 0 ? t.textContent : null; });
      // #667: the row is the VEIL logo alone now (it was the logo, a hairline and the credit text), so it is about 198 x 56 px; a 4 px grid keeps
      // the scan above 300 points (686 at that size), and every logo must lie inside the row so the scan covers the whole lockup
      const logos = await page.evaluate(() => [...document.querySelectorAll('.landing-lockup-row img')].filter((i) => i.getBoundingClientRect().width > 0).map((i) => { const b = i.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; }));
      assert.ok(logos.length > 0, `${w}: no logo is shown in the lockup row`);
      for (const g of logos) assert.ok(g.l >= row.x - 1 && g.t >= row.y - 1 && g.r <= row.x + row.w + 1 && g.b <= row.y + row.h + 1, `${w}: a logo lies outside the lockup row: ${JSON.stringify(g)}`);
      let onRow = 0;
      for (let y = row.y + 2; y < row.y + row.h - 1; y += 4) {
        for (let x = row.x + 2; x < row.x + row.w - 1; x += 4) {
          const cur = await cursorAt(x, y);
          assert.ok(!/grab/.test(cur), `${w}: a node was picked at ${Math.round(x)},${Math.round(y)} over the lockup (cursor ${cur})`);
          const tag = await nameShown();
          assert.ok(!tag, `${w}: the name tag "${tag}" woke at ${Math.round(x)},${Math.round(y)} over the lockup`);
          onRow++;
        }
      }
      assert.ok(onRow > 300, `${w}: only ${onRow} points scanned over the lockup`);
      await page.mouse.move(row.x + row.w / 2, row.y + row.h / 2);
      await page.mouse.down();
      await page.mouse.move(row.x + row.w / 2 + 80, row.y + row.h / 2 + 50, { steps: 4 });
      assert.ok(!/grab/.test(await stage.evaluate((el) => el.style.cursor)), `${w}: a drag from the lockup grabbed a node`);
      await page.mouse.up();
      // outside: the right half of the hero still picks nodes (the scan finds a grab cursor)
      const hero = await page.evaluate(() => { const b = document.querySelector('.hh-stage').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
      let grabs = 0;
      for (let y = hero.y + 60; y < hero.y + Math.min(hero.h, h - hero.y) - 40 && grabs === 0; y += 9) {
        for (let x = hero.x + hero.w * 0.62; x < hero.x + hero.w - 40; x += 9) {
          if (/grab/.test(await cursorAt(x, y))) { grabs++; break; }
        }
      }
      assert.ok(grabs > 0, `${w}: no node could be picked outside the text zone`);
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
});
