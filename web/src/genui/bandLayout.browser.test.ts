// RV26, in a real browser: the "Direct controllers" band chart in the With AI thread, at the width of its panel.
// It renders the real component inside a real .chat-thread, loads the real stylesheets, resizes 1440 -> N and measures the boxes.
// It needs Chrome; with no Chrome on the machine the whole file is skipped (and says so). Chrome path: CHROME_PATH, else /usr/bin/google-chrome.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseUiPayload, type BandChart } from '../contracts/ui';
import { BandChartView } from './bandChart';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = ['theme/tokens.css', 'theme/typography.css', 'theme/motion.css', 'genui/genui.css', 'chat/chat.css']
  .map((f) => readFileSync(join(SRC, f), 'utf-8'))
  .join('\n')
  .replace(/@font-face\s*\{[^}]*\}/g, '');
const chrome = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const HAVE = existsSync(chrome);

// The owner's case: "Who controls Brindle Mill Foods Ltd?", the Direct controllers card (Omar K. and Hollow Oak Group Ltd).
const fixture = parseUiPayload((JSON.parse(readFileSync(join(SRC, 'fixtures', 'agent_run.json'), 'utf-8')) as { ui: unknown }).ui);
const direct = fixture.components.find((c): c is BandChart => c.kind === 'band_chart' && c.mode === 'band')!;

const page = (theme: 'light' | 'dark') =>
  `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><style>${css} *{animation:none!important;transition:none!important}body{margin:0;background:var(--p1,#fff)}</style></head><body>` +
  `<div id="col" style="display:flex;flex-direction:column;height:900px"><div class="chat-thread" id="thread"><div class="chat-turn"><div class="gu-stack">` +
  `${renderToString(createElement(BandChartView, { c: direct, index: 0 }))}</div></div></div></div></body></html>`;

interface Measure {
  card: number; thread: number; wide: string;
  out: { text: string; by: number }[];
  lines: { text: string; words: number; lines: number }[];
  textBelowBar: boolean[];
}
/** Sideways overflow of the card and the thread, any bar text past the card edge, and the line count of every label and text. */
function measure(): Measure {
  const thread = document.getElementById('thread')!;
  const card = thread.querySelector('.gu-card-band_chart')!;
  const rect = (el: Element) => el.getBoundingClientRect();
  const cr = rect(card);
  const lineCount = (el: Element) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set<number>();
    for (const r of range.getClientRects()) if (r.height > 0) tops.add(Math.round(r.top / 4));
    return tops.size;
  };
  const out: Measure['out'] = [];
  const lines: Measure['lines'] = [];
  for (const el of card.querySelectorAll('.gu-bar-label, .gu-bar-text')) {
    const text = el.textContent!.trim();
    const range = document.createRange();
    range.selectNodeContents(el);
    const right = Math.max(...[...range.getClientRects()].map((r) => r.right));
    if (right > cr.right + 0.5) out.push({ text, by: Math.round(right - cr.right) });
    lines.push({ text, words: text.split(/\s+/).filter(Boolean).length, lines: lineCount(el) });
  }
  const textBelowBar = [...card.querySelectorAll('.gu-bar-hit')].map((hit) => rect(hit.querySelector('.gu-bar-text')!).top >= rect(hit.querySelector('.gu-range')!).bottom - 1);
  const wide = [...card.querySelectorAll('*')].filter((e) => rect(e).right > cr.right + 1).slice(0, 3).map((e) => `${e.tagName}.${e.className}`).join(' | ');
  return { card: card.scrollWidth - card.clientWidth, thread: thread.scrollWidth - thread.clientWidth, wide, out, lines, textBelowBar };
}

describe.skipIf(!HAVE)('RV26 the band chart fits its card in the With AI thread (real browser)', () => {
  let browser: Browser;
  let pg: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
    pg = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });
  /** Load at 1440 with the panel at its 1440 width, then resize the window and the panel to the width under test, and measure. */
  const resized = async (window: number, panel: number, theme: 'light' | 'dark'): Promise<Measure> => {
    await pg.setViewportSize({ width: 1440, height: 1000 });
    await pg.setContent(page(theme));
    await pg.evaluate(() => { document.getElementById('thread')!.style.width = '432px'; });
    await pg.setViewportSize({ width: window, height: 1000 });
    await pg.evaluate((w) => { document.getElementById('thread')!.style.width = `${w}px`; }, panel);
    return pg.evaluate(measure);
  };

  it('the owner\'s case: after a 1440 -> 1240 / 1100 / 1024 resize the card and the thread have no sideways overflow, the text stays in the card, no label is a word per line', async () => {
    // the With AI panel at those windows, measured on the real site (RV26 repro): 372, 336 and 336 px
    for (const [window, panel] of [[1240, 372], [1100, 336], [1024, 336]] as const) {
      for (const theme of ['light', 'dark'] as const) {
        const m = await resized(window, panel, theme);
        const why = `${window} (${panel}) ${theme}: ${m.wide} ${JSON.stringify(m.out)}`;
        expect(m.card, why).toBeLessThanOrEqual(0);
        expect(m.thread, why).toBeLessThanOrEqual(0);
        expect(m.out, why).toEqual([]);
        for (const l of m.lines) expect(l.lines, `${why} "${l.text}"`).toBeLessThanOrEqual(l.words >= 3 ? Math.ceil(l.words / 2) : 1);
        // a narrow card: the percent text has its own row, under the bar
        expect(m.textBelowBar, why).toEqual(m.textBelowBar.map(() => true));
      }
    }
  }, 120_000);

  it('fits at every panel width 320 to 1440, and a wide card keeps the one-line bars', async () => {
    for (let w = 320; w <= 1440; w += 40) {
      const m = await resized(Math.max(w, 1024), w, 'light');
      const why = `${w}: ${m.wide} ${JSON.stringify(m.out)}`;
      expect(m.card, why).toBeLessThanOrEqual(0);
      expect(m.thread, why).toBeLessThanOrEqual(0);
      expect(m.out, why).toEqual([]);
      for (const l of m.lines) expect(l.lines, `${why} "${l.text}"`).toBeLessThanOrEqual(l.words >= 3 ? Math.ceil(l.words / 2) : 1);
      if (w >= 640) {
        expect(m.textBelowBar, why).toEqual(m.textBelowBar.map(() => false));
        for (const l of m.lines) expect(l.lines, `${why} "${l.text}"`).toBe(1);
      }
    }
  }, 180_000);
});
