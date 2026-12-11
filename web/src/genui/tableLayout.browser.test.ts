// RV19, in a real browser: the ranked table (and every other table the cards draw) at the width of its PANEL, 320 to 1440.
// It renders the real component to HTML, loads the real stylesheets, and measures the boxes. It needs Chrome; with no Chrome on the machine
// the whole file is skipped (and says so), it never passes on nothing. Chrome path: CHROME_PATH, else /usr/bin/google-chrome.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseUiPayload, type Table } from '../contracts/ui';
import { exampleFiles } from '../testing/contracts';
import { TableView } from './table';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = ['theme/tokens.css', 'theme/typography.css', 'theme/motion.css', 'genui/genui.css']
  .map((f) => readFileSync(join(SRC, f), 'utf-8'))
  .join('\n')
  .replace(/@font-face\s*\{[^}]*\}/g, '');
// RV19b: the laptop case is a fit of real text in real pixels, so it is measured with the font the site ships (Figtree, inlined); every other
// test keeps the system fallback, which is wider, so a font that fails to load is covered too.
const FIGTREE = `@font-face{font-family:"Figtree";src:url(data:font/woff2;base64,${readFileSync(join(SRC, '..', 'public', 'fonts', 'figtree', 'Figtree-wght.woff2')).toString('base64')}) format("woff2");font-weight:300 900;font-display:block}`;
const chrome = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const HAVE = existsSync(chrome);

const example = parseUiPayload(exampleFiles('ui').find((f) => f.name === 'table.json')!.data);
const tables = example.components.filter((c): c is Table => c.kind === 'table');
const fixture = parseUiPayload((JSON.parse(readFileSync(join(SRC, 'fixtures', 'agent_run.json'), 'utf-8')) as { ui: unknown }).ui);
const rankedFixture = fixture.components.find((c): c is Table => c.kind === 'table' && c.variant === 'ranked')!;
const page = (t: Table, width: number, theme: 'light' | 'dark', font = false) =>
  `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><style>${font ? FIGTREE : ''}${css} *{animation:none!important;transition:none!important}body{margin:0;background:var(--p1,#fff)}</style></head><body>` +
  `<div id="panel" style="width:${width}px"><div class="gu-stack">${renderToString(createElement(TableView, { c: t, index: 0 }))}</div></div></body></html>`;

interface Measure {
  display: { table: string; row: string };
  wrap: number;
  head: { tops: number[]; labels: string[]; lines: number[]; right: number };
  overflow: number;
  wide: string;
  rows: { lines: number; tops: number[]; rank: number; name: number; of: number; sub: number; bar: number; count: number }[];
  crushed: { text: string; words: number; lines: number }[];
}
/** Boxes of the first table: its display, any sideways overflow, per row the distinct line tops of its leaf boxes, and any text that breaks into too many lines. */
function measure(): Measure {
  const p = document.getElementById('panel')!;
  const tab = p.querySelector('table')!;
  const rect = (el: Element) => el.getBoundingClientRect();
  const rows = [...tab.querySelectorAll('tbody tr')].map((tr) => {
    const tops: number[] = [];
    const walker = document.createTreeWalker(tr, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent!.trim()) continue;
      const parent = n.parentElement!;
      if (getComputedStyle(parent).display === 'none') continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.height > 0 && !tops.some((t) => Math.abs(t - r.top) < 9)) tops.push(r.top);
    }
    // the stake bar is a line of its own kind: count it too
    for (const bar of tr.querySelectorAll('.gu-range')) {
      const r = rect(bar);
      if (r.height > 0 && getComputedStyle(bar).display !== 'none' && !tops.some((t) => Math.abs(t - r.top) < 9)) tops.push(r.top);
    }
    tops.sort((a, b) => a - b);
    const top = (sel: string) => { const e = tr.querySelector(sel); return e && getComputedStyle(e).display !== 'none' ? rect(e).top : NaN; };
    return {
      lines: tops.length, tops, rank: top('.gu-rank'), name: top('.gu-cell-first'), of: top('.gu-cell-of'), sub: top('.gu-cell-sub'),
      bar: top('.gu-range'), count: top('.gu-td-int, .gu-td-text:last-child'),
    };
  });
  const crushed: Measure['crushed'] = [];
  for (const el of tab.querySelectorAll('td span, td button, th span')) {
    if ([...el.children].length) continue;
    if (getComputedStyle(el).display === 'none') continue;
    const text = el.textContent!.trim();
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words < 2) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set<number>();
    for (const r of range.getClientRects()) if (r.height > 0) tops.add(Math.round(r.top / 4));
    crushed.push({ text, words, lines: tops.size });
  }
  // the sort buttons drawn above the rows: the distinct line tops they sit on, their screen reader names, the lines of each label, and how far right they reach
  const sorts = [...tab.querySelectorAll('thead .gu-sort')].filter((b) => rect(b).height > 0 && rect(b).width > 1);
  const headTops: number[] = [];
  for (const b of sorts) { const top = rect(b).top; if (!headTops.some((x) => Math.abs(x - top) < 6)) headTops.push(top); }
  const head = {
    tops: headTops,
    labels: sorts.map((b) => b.getAttribute('aria-label') ?? ''),
    lines: sorts.map((b) => {
      const range = document.createRange();
      range.selectNodeContents(b.querySelector('span')!);
      const tops = new Set<number>();
      for (const r of range.getClientRects()) if (r.height > 0) tops.add(Math.round(r.top / 4));
      return tops.size;
    }),
    right: sorts.length ? Math.max(...sorts.map((b) => rect(b).right)) - rect(p).right : 0,
  };
  const t = getComputedStyle(tab);
  const tr = getComputedStyle(tab.querySelector('tbody tr')!);
  const edge = rect(p).right;
  const wide = [...p.querySelectorAll('*')].filter((e) => rect(e).right > edge + 1 && getComputedStyle(e).position !== 'absolute').slice(0, 3).map((e) => `${e.tagName}.${e.className}`).join(' | ');
  return { display: { table: t.display, row: tr.display }, wrap: Math.round(rect(p.querySelector('.gu-table-wrap')!).width), head, overflow: p.scrollWidth - p.clientWidth, wide, rows, crushed };
}

describe.skipIf(!HAVE)('RV19 tables at the width of their panel (real browser)', () => {
  let browser: Browser;
  let pg: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
    pg = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });
  const at = async (t: Table, width: number, theme: 'light' | 'dark' = 'light', font = false): Promise<Measure> => {
    await pg.setContent(page(t, width, theme, font));
    if (font) {
      const ok = await pg.evaluate(async () => {
        await Promise.all(['400 13px Figtree', '600 13px Figtree'].map((f) => document.fonts.load(f)));
        await document.fonts.ready;
        return document.fonts.check('600 13px Figtree');
      });
      expect(ok, 'Figtree loaded').toBe(true);
    }
    return pg.evaluate(measure);
  };

  it('RV19b: in the stacked form the sort control is one line (no label drops to a second line), at any card width, and each button keeps its screen reader name', async () => {
    for (const w of [280, 300, 320, 340, 360, 380, 420, 480, 560, 600]) {
      for (const theme of ['light', 'dark'] as const) {
        const m = await at(rankedFixture, w, theme);
        const why = `${w} ${theme}: ${JSON.stringify(m.head)}`;
        expect(m.display.table, why).not.toBe('table');
        expect(m.head.labels, why).toEqual(rankedFixture.columns.filter((c) => c.sortable).map((c) => `Sort by ${c.label}`));
        expect(m.head.tops.length, why).toBe(1);
        for (const n of m.head.lines) expect(n, why).toBe(1);
        expect(m.overflow, why).toBeLessThanOrEqual(0);
      }
    }
  }, 120_000);

  it('no text breaks into a word per line at any card width 320 to 1440, for every table the cards draw', async () => {
    const all: [string, Table][] = [['ranked', rankedFixture], ...tables.map((t): [string, Table] => [t.variant, t])];
    for (const [name, t] of all) {
      for (const w of [320, 360, 390, 480, 560, 640, 768, 1024, 1440]) {
        for (const theme of ['light', 'dark'] as const) {
          const m = await at(t, w, theme);
          for (const c of m.crushed) {
            // a text of N words may use at most ceil(N/2) lines, and never one line per word once it has three words or more
            expect(c.lines, `${name} @${w} ${theme}: "${c.text}"`).toBeLessThanOrEqual(c.words >= 3 ? Math.ceil(c.words / 2) : 1);
          }
          expect(m.overflow, `${name} @${w}: ${m.wide}`).toBeLessThanOrEqual(0);
        }
      }
    }
  }, 300_000);
});
