// OWNER-1036 C, in a real browser: the composed answer (the ranked list under the lead) at the width of the With AI panel. The owner's screenshot showed the
// words of an owner row ("control through shares and the right to appoint most directors ...") in a 6rem column, one or two words per line. It renders the real
// view of a real result, loads the real stylesheets and measures the boxes. It needs Chrome; with no Chrome the whole file is skipped (and says so).
// Chrome path: CHROME_PATH, else /usr/bin/google-chrome.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fallbackView } from '../agent/present';
import { companyOf, profileView, runProfile } from '../agent/profile';
import { runTool, type ToolRun } from '../agent/tools';
import type { BoundBlock, BoundView } from '../agent/viewParts';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { createActionHub } from './actions';
import { ComposedView } from './composed';
import { EMPTY_SYNC, GenUiContext } from './context';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = ['theme/tokens.css', 'theme/typography.css', 'theme/motion.css', 'genui/genui.css']
  .map((f) => readFileSync(join(SRC, f), 'utf-8'))
  .join('\n')
  .replace(/@font-face\s*\{[^}]*\}/g, '');
const chrome = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const HAVE = existsSync(chrome);

const graph = JSON.parse(readFileSync(join(REPO, 'web/public/data/demo/graph.json'), 'utf8')) as GraphData;
const engine = createPageEngine(graph);
const LARK = graph.nodes.find((n) => n.text === 'Lark Labs Ltd')!.id; // the owner's company: one owner, 'control through shares and the right to appoint most directors'
const page = (view: BoundView, width: number, theme: 'light' | 'dark') =>
  `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><style>${css} *{animation:none!important;transition:none!important}body{margin:0;background:var(--p1,#fff)}</style></head><body>` +
  `<div id="panel" style="width:${width}px"><div class="gu-stack">${renderToString(createElement(ComposedView, { view }))}</div></div></body></html>`;

interface Measure { overflow: number; texts: { text: string; words: number; lines: number; share: number }[]; names: { text: string; lines: number }[] }
/** Sideways overflow, for every multi-word text of a list row its words, its lines and the share of its row it spans, and the lines of every short name. */
function measure(): Measure {
  const panel = document.getElementById('panel')!;
  const texts: Measure['texts'] = [];
  for (const el of panel.querySelectorAll('.gu-cv-figure')) {
    const text = el.textContent!.trim();
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words < 6) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set<number>();
    for (const r of range.getClientRects()) if (r.height > 0) tops.add(Math.round(r.top / 4));
    texts.push({ text, words, lines: tops.size, share: el.getBoundingClientRect().width / el.closest('.gu-cv-hit')!.getBoundingClientRect().width });
  }
  const names: Measure['names'] = [];
  for (const el of panel.querySelectorAll('.gu-cv-name')) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set<number>();
    for (const r of range.getClientRects()) if (r.height > 0) tops.add(Math.round(r.top / 4));
    names.push({ text: el.textContent!.trim(), lines: tops.size });
  }
  return { overflow: panel.scrollWidth - panel.clientWidth, texts, names };
}

describe.skipIf(!HAVE)('OWNER-1036 C: the composed answer at the width of its panel (real browser)', () => {
  let browser: Browser;
  let pg: Page;
  let owners: BoundView;
  let profile: BoundView;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
    pg = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    // what the owner saw: only owners_of ran, and the page drew that one result as the default view
    const only: ToolRun[] = [await runTool(engine, 'owners_of', { id: LARK, max_depth: 8 })];
    owners = fallbackView(only, engine)!;
    const tools: ToolRun[] = [await runTool(engine, 'find_anyone', { q: 'Lark Labs Limited' })];
    await runProfile(engine, tools, companyOf(tools)!);
    profile = profileView(tools, engine)!;
  }, 60_000);
  afterAll(async () => { await browser?.close(); });
  const at = async (view: BoundView, width: number, theme: 'light' | 'dark'): Promise<Measure> => {
    await pg.setContent(page(view, width, theme));
    return pg.evaluate(measure);
  };

  /** An owner row's words run along the row, not word by word: no sideways overflow, 3 or more words a line, and the words span most of the row. */
  const runAlong = async (width: number): Promise<void> => {
    for (const theme of ['light', 'dark'] as const) {
      for (const [name, view] of [['owners only', owners], ['profile', profile]] as const) {
        const m = await at(view, width, theme);
        const why = `${name} ${width} ${theme}: ${JSON.stringify(m)}`;
        expect(m.texts.length, why).toBeGreaterThan(0);
        expect(m.overflow, why).toBeLessThanOrEqual(0);
        for (const t of m.texts) {
          expect(t.words / t.lines, why).toBeGreaterThanOrEqual(3);
          expect(t.share, why).toBeGreaterThanOrEqual(0.6);
        }
      }
    }
  };

  // the screenshot's panel is about 385 px wide inside its padding; 320 is the narrowest phone, 600 the breakpoint of the narrow grid
  it.each([320, 385, 420, 600, 1000])('an owner row\'s words run along the row, not word by word, at %i px, in both themes', runAlong, 120_000);

  // the narrow grid (genui.css, max-width 600px) is chosen by the viewport, not by the panel: the cases above keep the viewport at 1600 px and only narrow the panel, so they never reach it
  it('an owner row\'s words run along the row in a 320 px wide viewport too, where the narrow grid applies (Opus review, ruling 5)', async () => {
    await pg.setViewportSize({ width: 320, height: 800 });
    try {
      await runAlong(320);
    } finally {
      await pg.setViewportSize({ width: 1600, height: 900 });
    }
  }, 120_000);

  // a row with words and no bar has no use for the bar's columns: a short company name has the room and stays on one line
  it.each([385, 420, 600, 1000])('a short name stays on one line next to its words, at %i px', async (width) => {
    for (const [name, view] of [['owners only', owners], ['profile', profile]] as const) {
      const m = await at(view, width, 'light');
      const short = m.names.filter((n) => n.text.length <= 24);
      expect(short.length, name).toBeGreaterThan(0);
      for (const n of short) expect(n.lines, `${name} ${width}: ${JSON.stringify(n)}`).toBe(1);
    }
  }, 120_000);
});


// ---- OWNER-1041 (Lane G): the new parts, tiles and sections, at the widths the panel takes, light and dark, and a card that reads right to left ----
const ctx = { hub: createActionHub({ graph: null, base: EMPTY_SYNC }), tools: [], lookup: { nodes: new Map(), edges: new Map() }, relate: null, recorded: false, onAsk: () => {} };
const pageOf = (view: BoundView, width: number, theme: 'light' | 'dark') =>
  `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><style>${css} *{animation:none!important;transition:none!important}body{margin:0;background:var(--p1,#fff)}</style></head><body>` +
  `<div id="panel" style="width:${width}px"><div class="gu-stack">${renderToString(createElement(GenUiContext.Provider, { value: ctx }, createElement(ComposedView, { view })))}</div></div></body></html>`;

const at1 = (id: string) => ({ nodes: [id], edges: [] });
const rr = (id: string, name: string, kind: string, text: string, value?: number) => ({ id, name, kind, text, ...(value === undefined ? {} : { value }), lit: at1(id) });
const stat = (text: string, label: string, scope = ''): BoundBlock => ({ k: 'stat', text, label, scope });
const WORDS = 'control through shares and the right to appoint most directors';
const LONG_Q = 'Which companies share a holder with Lark Labs Ltd and also file their accounts late every single year?';
const overviewBlocks: BoundBlock[] = [
  stat('3', 'Owners up the chain', 'Up to 8 layers'), stat('2', 'Direct holders', 'Up to 8 layers'), stat('1', 'Direct holdings', 'Up to 8 layers'), stat('4', 'Officers', 'Up to 8 layers'),
  { k: 'facts', sides: [], rows: [
    { label: 'Filed status', cells: ['Active'] },
    { label: 'Incorporated', cells: ['12 March 2015'] },
    { label: 'Accounts', cells: ['Last made up to 31 December 2025, small company'] },
    { label: 'Activity', cells: ['Other business support service activities not elsewhere classified'] },
    { label: 'Registered office', cells: [{ text: 'Shared with 3 other companies', node: 'c:ZZ030633' }] },
  ] },
  { k: 'section', title: 'Owners up the chain' },
  { k: 'ranked', rows: [rr('c:A', 'Hollow Oak Group Ltd', 'Company', WORDS), rr('p:B', 'Kesvik C.', 'Person', 'Holds 50 to 75 percent of the shares directly'), rr('c:C', 'Brindle Mill Foods and Allied Holdings (Channel Islands) Ltd', 'Company', WORDS)], note: null },
  { k: 'section', title: 'Direct holders' },
  { k: 'ranked', rows: [rr('c:A', 'Hollow Oak Group Ltd', 'Company', '75', 75), rr('p:B', 'Kesvik C.', 'Person', '25', 25), rr('c:D', 'Pine Health Ltd', 'Company', '5', 5)], note: 'Showing the top 3 of 9' },
  { k: 'section', title: 'Red flags' },
  { k: 'flags', items: [
    { flag: 'loop', title: 'Ownership loop', reason: 'Control runs in a circle: a company ends up controlling itself.', weak: false, rows: [rr('c:E', 'Alder Holdings Ltd', 'Company', 'Control link to the subject'), rr('c:F', 'Birch Holdings Ltd', 'Company', 'Control link to the subject')], note: null },
    { flag: 'officer', title: 'Shared officer', reason: 'The same officer sits on companies in this chain. Common, and rarely a problem on its own.', weak: true, rows: [rr('c:G', 'Cedar Trading Ltd', 'Company', 'Control link to the subject')], note: 'Showing the top 5 of 9' },
  ] },
  { k: 'next', title: 'Ask next', items: ['What does Kesvik C. hold?', LONG_Q, 'Show the ownership loops of Lark Labs Ltd'] },
];
const overview: BoundView = { lead: 'Lark Labs Ltd is controlled by 3 owners up the chain, through 2 direct holders.', more: 'Control passes through Hollow Oak Group Ltd, which holds most of the votes.', blocks: overviewBlocks, footer: 'Fixed queries. Relate ran them in your browser tab in 14 ms.', lit: at1('c:LARK') };
const side = (id: string, text: string) => ({ id, text, lit: at1(id) });
const compare: BoundView = {
  lead: 'Lark Labs Ltd has more owners than Pine Health Ltd.', footer: null, lit: at1('c:LARK'),
  blocks: [{ k: 'facts', sides: [side('c:LARK', 'Lark Labs Ltd'), side('c:PINE', 'Pine Health Ltd and Partners (Jersey) Limited')], rows: [
    { label: 'Owners up the chain', cells: ['3', '1'] }, { label: 'Filed status', cells: ['Active', 'Dissolved'] }, { label: 'Incorporated', cells: ['12 March 2015', '4 June 2019'] },
    { label: 'Sister companies', cells: ['', '2'] }, { label: 'Registered office', cells: ['Shared with 3 other companies', ''] },
  ] }],
};
const rank: BoundView = {
  lead: 'Hollow Oak Group Ltd holds the most companies.', footer: null, lit: at1('c:A'),
  blocks: [stat('10', 'owners ranked', 'By the companies each holds'), { k: 'ranked', rows: Array.from({ length: 10 }, (_, i) => rr(`c:R${i}`, i === 2 ? 'Brindle Mill Foods and Allied Holdings (Channel Islands) Ltd' : `Owner number ${i + 1} Ltd`, 'Company', String(40 - i * 3), 40 - i * 3)), note: 'Showing the top 10 of 52' }],
};
const table3: BoundView = {
  lead: 'Here are the ownership paths.', footer: null, lit: at1('c:A'),
  blocks: [{ k: 'table', cols: ['Who', 'Own stake', 'Test'], rows: [
    { cells: [{ text: 'Hollow Oak Group Ltd', node: 'c:A' }, '75 percent or more', 'Control through shares and the right to appoint most directors'] },
    { cells: [{ text: 'Kesvik C.', node: 'p:B' }, '25 to 50 percent', 'Control through shares'] },
  ], note: null }],
};
interface Card {
  overflow: number; outside: string[]; minFont: number; minTextContrast: number; minEdgeContrast: number;
  wordsPerLine: { text: string; words: number; lines: number; single: number }[];
  tilesFirstRow: number; tiles: number;
  hit: { kindShown: boolean; barBelowName: boolean; barBesideName: boolean; minHeight: number }[];
  sideTops: number[]; sideShown: boolean[]; headsShown: boolean;
  chips: { height: number; lines: number; clamped: boolean; wrapsBy: number }[];
  stations: string[]; sections: number;
  flagRule: { width: string; style: string; side: 'start-left' | 'start-right' | 'none' }[];
  tag: string | null; rootDir: string; rootLang: string | null; leadAlign: string; firstChipEdge: 'left' | 'right'; rankLeftOfName: boolean | null; isolated: string[];
  table: { stacked: boolean; headVisible: boolean; labels: string[] } | null;
  scopes: number;
  fillStartsAtLeft: boolean | null;
}
/** Everything the card promises, measured in the page. Runs in the browser; no closure over the test file. */
function measureCard(): Card {
  const panel = document.getElementById('panel')!;
  const root = panel.querySelector<HTMLElement>('.gu-cv')!;
  const pr = panel.getBoundingClientRect();
  const q = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const rgb = (c: string): [number, number, number, number] => { const n = c.match(/[\d.]+/g)!.map(Number); return [n[0]!, n[1]!, n[2]!, n[3] ?? 1]; };
  const lum = ([r, g, b]: number[]) => { const f = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!); };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (el: Element): number[] => { for (let e: Element | null = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3]! > 0.5) return c; } return rgb(getComputedStyle(document.body).backgroundColor); };
  const hidden = (el: Element) => { const cs = getComputedStyle(el); return cs.display === 'none' || (cs.clipPath !== 'none' && cs.position === 'absolute'); };
  const visible = (el: Element) => { for (let e: Element | null = el; e && e !== root; e = e.parentElement) if (hidden(e)) return false; return true; };

  // content outside the panel (sideways), ignoring the 1 px clip boxes that screen readers read
  const outside = q('*').filter((e) => visible(e) && !e.closest('.gu-cv-scroll')).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > pr.right + 1 || r.left < pr.left - 1); }).map((e) => `${e.className}`);

  let minFont = 99, minText = 99;
  for (const e of q('*')) {
    if (!visible(e)) continue;
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
    if (!own) continue;
    const cs = getComputedStyle(e);
    minFont = Math.min(minFont, parseFloat(cs.fontSize));
    minText = Math.min(minText, ratio(rgb(cs.color), bgOf(e)));
  }
  // state edges and bars (3:1): the flag rule, the weak tag, the bar fill against its track. Surface hairlines are decorative and are not counted.
  let minEdge = 99;
  for (const e of q('.gu-cv-flag')) minEdge = Math.min(minEdge, ratio(rgb(getComputedStyle(e).borderInlineStartColor), bgOf(e.parentElement!)));
  for (const e of q('.gu-cv-tag')) minEdge = Math.min(minEdge, ratio(rgb(getComputedStyle(e).borderTopColor), bgOf(e.parentElement!)));
  for (const e of q('.gu-cv-fill')) minEdge = Math.min(minEdge, ratio(rgb(getComputedStyle(e).backgroundColor), bgOf(e.parentElement!)));

  // words per line, for every text of 4 or more words in the answer's own words (a word is on the line its first box sits on)
  const wordsPerLine: Card['wordsPerLine'] = [];
  // (a side's name inside a compare value is measured on its own: the value under it is a line of its own by design)
  for (const e of q('p, dt, dd, h4, h5, .gu-cv-name, .gu-cv-figure, .gu-cv-side, .gu-cv-fact-side, .gu-cv-chip-plain')) {
    if (!visible(e)) continue;
    const tops: number[] = [];
    let words = 0;
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent!.trim() || !visible(n.parentElement!) || n.parentElement!.closest('.gu-cv-fact-side') !== e.closest('.gu-cv-fact-side')) continue;
      for (const m of n.textContent!.matchAll(/\S+/g)) {
        const rg = document.createRange();
        rg.setStart(n, m.index!); rg.setEnd(n, m.index! + m[0].length);
        const r = rg.getClientRects()[0];
        if (r) { tops.push(Math.round(r.top / 3)); words++; }
      }
    }
    if (words < 4) continue;
    const lines = new Map<number, number>();
    for (const t of tops) lines.set(t, (lines.get(t) ?? 0) + 1);
    const perLine = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
    // a last line of one word (an orphan) is not the word-per-line fault; a single-word line anywhere before it is
    wordsPerLine.push({ text: e.textContent!.trim().slice(0, 60), words, lines: perLine.length, single: perLine.slice(0, -1).filter((c) => c === 1).length });
  }

  const tiles = q('.gu-cv-tiles .gu-cv-stat');
  const firstTop = tiles[0]?.getBoundingClientRect().top;
  const hit = q('.gu-cv-hit:not(.is-plain)').map((h) => {
    const name = h.querySelector('.gu-cv-name')!.getBoundingClientRect(), bar = h.querySelector('.gu-cv-bar')?.getBoundingClientRect();
    return { kindShown: !hidden(h.querySelector('.gu-cv-kind')!), barBelowName: !!bar && bar.top >= name.bottom - 1, barBesideName: !!bar && bar.left >= name.right - 1, minHeight: h.getBoundingClientRect().height };
  });
  const facts = q('.gu-cv-facts.is-compare .gu-cv-fact');
  const sideTops = facts[0] ? [...facts[0].querySelectorAll('.gu-cv-fact-value')].map((d) => Math.round(d.getBoundingClientRect().top)) : [];
  const chips = q('.gu-cv-chip').map((c) => { const t = c.querySelector<HTMLElement>('.gu-cv-chip-text')!; const lh = parseFloat(getComputedStyle(t).lineHeight); return { height: c.getBoundingClientRect().height, lines: Math.round(t.getBoundingClientRect().height / lh), clamped: t.scrollHeight > t.clientHeight + 1, wrapsBy: c.getBoundingClientRect().right - pr.right }; });
  const flags = q('.gu-cv-flag').map((f) => { const cs = getComputedStyle(f); return { width: cs.borderInlineStartWidth, style: cs.borderInlineStartStyle, side: (parseFloat(cs.borderLeftWidth) > 0 ? 'start-left' : parseFloat(cs.borderRightWidth) > 0 ? 'start-right' : 'none') as 'start-left' | 'start-right' | 'none' }; });
  const t = q<HTMLTableElement>('.gu-cv-table')[0];
  const cs = getComputedStyle(root);
  const firstChip = q('.gu-cv-chip')[0]?.getBoundingClientRect();
  const rank0 = q('.gu-cv-hit .gu-cv-rank')[0]?.getBoundingClientRect(), name0 = q('.gu-cv-hit .gu-cv-name')[0]?.getBoundingClientRect();
  return {
    overflow: panel.scrollWidth - panel.clientWidth, outside, minFont, minTextContrast: minText, minEdgeContrast: minEdge, wordsPerLine,
    tilesFirstRow: tiles.filter((x) => x.getBoundingClientRect().top === firstTop).length, tiles: tiles.length, hit,
    sideTops, sideShown: q('.gu-cv-fact-side').map((x) => !hidden(x)), headsShown: q('.gu-cv-sides').some((x) => !hidden(x)),
    chips, stations: q('.gu-cv-station').map((x) => x.textContent!), sections: q('.gu-cv-sec').length, flagRule: flags,
    tag: q('.gu-cv-tag')[0]?.textContent ?? null, rootDir: cs.direction, rootLang: root.getAttribute('lang'), leadAlign: getComputedStyle(q('.gu-cv-lead')[0]!).textAlign,
    firstChipEdge: firstChip ? (Math.abs(firstChip.right - pr.right) < Math.abs(firstChip.left - pr.left) ? 'right' : 'left') : 'left',
    rankLeftOfName: rank0 && name0 ? rank0.left < name0.left : null,
    isolated: ['.gu-cv-name', '.gu-cv-figure', '.gu-cv-fact-value', '.gu-cv-chip-text'].filter((s) => q(s).length > 0 && q(s).every((x) => getComputedStyle(x).unicodeBidi === 'isolate')),
    table: t ? { stacked: getComputedStyle(t.querySelector('td')!).display === 'block', headVisible: !hidden(t.querySelector('thead')!) && t.querySelector('thead')!.getBoundingClientRect().height > 2, labels: [...t.querySelectorAll('td')].map((d) => d.getAttribute('data-label') ?? '') } : null,
    scopes: q('.gu-cv-scope').length,
    fillStartsAtLeft: q('.gu-cv-fill')[0] ? Math.abs(q('.gu-cv-fill')[0]!.getBoundingClientRect().left - q('.gu-cv-bar')[0]!.getBoundingClientRect().left) < 1 : null,
  };
}

describe.skipIf(!HAVE)('OWNER-1041: the new parts, tiles and sections at the width of the panel (real browser)', () => {
  let browser: Browser;
  let pg: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
    pg = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });
  const card = async (view: BoundView, width: number, theme: 'light' | 'dark'): Promise<Card> => {
    await pg.setContent(pageOf(view, width, theme));
    return pg.evaluate(measureCard);
  };
  const WIDTHS = [320, 385, 420, 600] as const;
  const THEMES = ['light', 'dark'] as const;

  it('every card fits its panel, reads at 13 px or more, and holds its contrast, at 320, 385, 420 and 600 px in both themes', async () => {
    for (const [name, view] of [['overview', overview], ['compare', compare], ['rank', rank], ['table', table3]] as const) {
      for (const w of WIDTHS) {
        for (const theme of THEMES) {
          const m = await card(view, w, theme);
          const why = `${name} ${w} ${theme}`;
          expect(m.overflow, why).toBeLessThanOrEqual(0);
          expect(m.outside, why).toEqual([]);
          expect(m.minFont, why).toBeGreaterThanOrEqual(13);
          expect(m.minTextContrast, why).toBeGreaterThanOrEqual(4.5);
          expect(m.minEdgeContrast, why).toBeGreaterThanOrEqual(3);
          expect(m.wordsPerLine.filter((t) => t.single > 0), why).toEqual([]);
        }
      }
    }
  }, 240_000);

  it('the tile row holds 3 to a line at 385 px and 2 at 320 px, with one shared scope line under it', async () => {
    const wide = await card(overview, 385, 'light');
    expect([wide.tiles, wide.tilesFirstRow]).toEqual([4, 3]);
    expect(wide.scopes).toBe(1); // the four tiles share "Up to 8 layers": said once
    const narrow = await card(overview, 320, 'light');
    expect(narrow.tilesFirstRow).toBe(2);
  }, 60_000);

  it('sections are numbered 01 to 03 and set apart by space; a card with one section has no number', async () => {
    const m = await card(overview, 385, 'light');
    expect(m.sections).toBe(3);
    expect(m.stations).toEqual(['01', '02', '03']);
    const one = await card({ ...overview, blocks: overviewBlocks.filter((b) => b.k !== 'section' || b.title === 'Red flags').filter((b) => b.k !== 'ranked') }, 385, 'light');
    expect(one.stations).toEqual([]);
  }, 60_000);

  it('a narrow card keeps the stake bar under the name and drops the kind; a wide one keeps both on the row', async () => {
    for (const w of [385, 420, 600]) {
      const m = await card(rank, w, 'light');
      expect(m.hit.length, `${w}`).toBe(10);
      for (const h of m.hit) { expect(h.barBelowName, `${w}`).toBe(true); expect(h.kindShown, `${w}`).toBe(false); expect(h.minHeight, `${w}`).toBeGreaterThanOrEqual(44); }
    }
    const wide = await card(rank, 1000, 'light');
    for (const h of wide.hit) { expect(h.barBesideName).toBe(true); expect(h.kindShown).toBe(true); }
  }, 60_000);

  it('compare: two columns at 385 px, each value under its label; stacked under its own name at 320 px', async () => {
    const two = await card(compare, 385, 'light');
    expect(two.headsShown).toBe(true);
    expect(two.sideTops.length).toBe(2);
    expect(two.sideTops[0]).toBe(two.sideTops[1]);
    expect(two.sideShown.every((s) => !s)).toBe(true);
    const stacked = await card(compare, 320, 'light');
    expect(stacked.headsShown).toBe(false);
    expect(stacked.sideTops[1]!).toBeGreaterThan(stacked.sideTops[0]!);
    expect(stacked.sideShown.every(Boolean)).toBe(true);
  }, 60_000);

  it('flags: an inline-start rule on every group, dashed on the weak one, with the word tag; no group is a colour', async () => {
    const m = await card(overview, 385, 'light');
    expect(m.flagRule.map((f) => [f.width, f.style])).toEqual([['2px', 'solid'], ['2px', 'dashed']]);
    expect(m.tag).toBe('Weak signal');
  }, 60_000);

  it('chips: 36 px or taller, held to two lines with the rest cut, never wider than the panel', async () => {
    for (const w of WIDTHS) {
      const m = await card(overview, w, 'light');
      expect(m.chips.length).toBe(3);
      for (const c of m.chips) { expect(c.height, `${w}`).toBeGreaterThanOrEqual(36); expect(c.lines, `${w}`).toBeLessThanOrEqual(2); expect(c.wrapsBy, `${w}`).toBeLessThanOrEqual(1); }
    }
    const narrow = await card(overview, 320, 'light');
    expect(narrow.chips[1]!.clamped).toBe(true); // the 100-character question is cut after two lines
    expect(narrow.chips[0]!.clamped).toBe(false);
  }, 60_000);

  it('a composed table of 3 columns stacks into label and value rows at 385 px, and is a table at 1000 px', async () => {
    const narrow = await card(table3, 385, 'light');
    expect(narrow.table).toEqual({ stacked: true, headVisible: false, labels: ['Who', 'Own stake', 'Test', 'Who', 'Own stake', 'Test'] });
    const wide = await card(table3, 1000, 'light');
    expect(wide.table!.stacked).toBe(false);
    expect(wide.table!.headVisible).toBe(true);
  }, 60_000);

  it('left to right: a card sets no direction and reads from the left, the rank left of the name', async () => {
    const en = await card(overview, 385, 'light');
    expect([en.rootDir, en.rootLang, en.rankLeftOfName]).toEqual(['ltr', null, true]);
    expect(en.flagRule.map((f) => f.side)).toEqual(['start-left', 'start-left']);
  }, 120_000);
});


// ---- OWNER-1041 pass 2: the bar chart at the width of the panel, light and dark (design sec 7.6, 7.8) ----
// Measured with the real Figtree (the page loads it from /fonts; here it is inlined) so a label wraps where it would in the page, not where a fallback face would.
const figtree = `@font-face{font-family:"Figtree";src:url(data:font/woff2;base64,${readFileSync(join(SRC, '..', 'public', 'fonts', 'figtree', 'Figtree-wght.woff2')).toString('base64')}) format("woff2");font-weight:300 900;font-style:normal}`;
const barsPage = (view: BoundView, width: number, theme: 'light' | 'dark') => pageOf(view, width, theme).replace('<style>', `<style>${figtree}`);

const barItem = (label: string, value: number, text = String(value), others = false) => ({ label, value, text, aria: `${label}: ${text} companies`, others, lit: at1(`c:${label}`) });
const C01_BARS = [barItem('United States', 42), barItem('Germany', 7), barItem('Luxembourg', 7), barItem('Cayman Islands', 5), barItem('Switzerland', 5), barItem('British Virgin Islands', 3), barItem('Netherlands', 3), barItem('United Arab Emirates', 3), barItem('Others (9 places)', 13, '13', true)];
const C08_BARS = [barItem('Active', 589, '91.0%'), barItem('Dissolved', 29, '4.5%'), barItem('Liquidation', 29, '4.5%')];
// the longest Insights sector names (26, 23 and 23 characters) and a 3-digit figure: the hardest honest labels
const SECTOR_BARS = [barItem('Administrative and support', 61), barItem('Professional and technical', 55), barItem('Households as employers', 40), barItem('Extraterritorial bodies', 22), barItem('Info and communication', 19), barItem('Accommodation and food', 11), barItem('Health and social work', 4), barItem('Others (6 sectors)', 9, '9', true)];
const chartView = (bars: typeof C01_BARS, title: string, mode: 'count' | 'share', scope: string, extra: Partial<BoundView> = {}): BoundView => ({
  lead: 'United States holds the most companies from outside the UK: 42.', footer: null, lit: { nodes: [], edges: [] }, blocks: [{ k: 'bars', title, mode, bars, scope }], ...extra,
});
const c01View = chartView(C01_BARS, 'Companies held from outside the UK, by country', 'count', 'A company held from two places counts in each. 17 companies have an owner whose country is not stated.');
const c08View = chartView(C08_BARS, 'Companies by filed status', 'share', 'Shares of 647 companies in this file.');
const sectorView = chartView(SECTOR_BARS, 'Companies by sector', 'count', 'A company with two sectors counts in each.');
// one in a thousand: its true width is under 1 px, so the 3 px minimum is what keeps it visible
const TINY_BARS = [barItem('Active', 1000, '1,000'), barItem('Dissolved', 1)];
const tinyView = chartView(TINY_BARS, 'Companies by filed status', 'count', 'Counts of companies in this file.');

interface BarsM {
  overflow: number; outside: string[]; minFont: number; minTextContrast: number; fillContrast: number; othersEdge: number | null; figureH: number; dir: string;
  rows: { label: string; lines: number; words: number; singleWordLines: number; labelBox: number[]; trackBox: number[]; fillBox: number[]; figRight: number; trackH: number; others: boolean; fillBg: string; rowH: number; aria: string | null; target: string }[];
  text: { text: string; words: number; lines: number; single: number }[]; scopeLast: boolean; captionFirst: boolean;
}
/** Everything the chart promises, measured in the page. Runs in the browser; no closure over the test file. */
function measureBars(): BarsM {
  const panel = document.getElementById('panel')!;
  const root = panel.querySelector<HTMLElement>('.gu-cv')!;
  const fig = root.querySelector<HTMLElement>('.gu-cv-bars')!;
  const pr = panel.getBoundingClientRect();
  const rgb = (c: string): [number, number, number, number] => { const n = c.match(/[\d.]+/g)!.map(Number); return [n[0]!, n[1]!, n[2]!, n[3] ?? 1]; };
  const lum = ([r, g, b]: number[]) => { const f = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!); };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (el: Element): number[] => { for (let e: Element | null = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3]! > 0.5) return c; } return rgb(getComputedStyle(document.body).backgroundColor); };
  const box = (e: Element) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, r.width, r.height]; };
  const lineTops = (e: Element) => {
    const tops: number[] = [];
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      for (const m of n.textContent!.matchAll(/\S+/g)) {
        const rg = document.createRange();
        rg.setStart(n, m.index!); rg.setEnd(n, m.index! + m[0].length);
        const r = rg.getClientRects()[0];
        if (r) tops.push(Math.round(r.top / 3));
      }
    }
    const per = new Map<number, number>();
    for (const t of tops) per.set(t, (per.get(t) ?? 0) + 1);
    return [...per.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
  };
  const outside = [...root.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > pr.right + 1 || r.left < pr.left - 1); }).map((e) => `${e.className}`);
  let minFont = 99, minText = 99;
  for (const e of root.querySelectorAll<HTMLElement>('*')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '')) continue;
    const cs = getComputedStyle(e);
    minFont = Math.min(minFont, parseFloat(cs.fontSize));
    minText = Math.min(minText, ratio(rgb(cs.color), bgOf(e)));
  }
  let fillContrast = 99, othersEdge: number | null = null;
  const rows = [...fig.querySelectorAll<HTMLElement>('.gu-cv-bars-row')].map((li) => {
    const label = li.querySelector<HTMLElement>('.gu-cv-bars-label')!;
    const track = li.querySelector<HTMLElement>('.gu-cv-bars-track')!;
    const fill = li.querySelector<HTMLElement>('.gu-cv-fill');
    const figure = li.querySelector<HTMLElement>('.gu-cv-bars-fig')!;
    const others = li.classList.contains('is-others');
    const cs = fill ? getComputedStyle(fill) : null;
    if (fill && cs && !others) fillContrast = Math.min(fillContrast, ratio(rgb(cs.backgroundColor), bgOf(track)));
    if (fill && cs && others) { const edge = cs.boxShadow.match(/rgba?\([^)]*\)/)?.[0]; if (edge) othersEdge = Math.min(othersEdge ?? 99, ratio(rgb(edge), bgOf(track))); }
    const per = lineTops(label);
    return {
      label: label.textContent!.trim(), lines: per.length, words: per.reduce((a, b) => a + b, 0), singleWordLines: per.length > 1 ? per.filter((c) => c === 1).length : 0,
      labelBox: box(label), trackBox: box(track), fillBox: fill ? box(fill) : [0, 0, 0, 0, 0, 0], figRight: figure.getBoundingClientRect().right, trackH: track.getBoundingClientRect().height, others,
      fillBg: cs?.backgroundColor ?? '', rowH: li.getBoundingClientRect().height, aria: li.getAttribute('aria-label'), target: li.querySelector('.gu-cv-bars-hit')!.localName,
    };
  });
  const text = [...fig.querySelectorAll<HTMLElement>('figcaption, .gu-cv-scope')].map((e) => { const per = lineTops(e); return { text: e.textContent!.trim().slice(0, 50), words: per.reduce((a, b) => a + b, 0), lines: per.length, single: per.slice(0, -1).filter((c) => c === 1).length }; });
  const kids = [...fig.children];
  return {
    overflow: panel.scrollWidth - panel.clientWidth, outside, minFont, minTextContrast: minText, fillContrast, othersEdge, figureH: fig.getBoundingClientRect().height, dir: getComputedStyle(root).direction, rows, text,
    scopeLast: kids.at(-1)?.classList.contains('gu-cv-scope') ?? false, captionFirst: kids[0]?.localName === 'figcaption',
  };
}

describe.skipIf(!HAVE)('OWNER-1041 pass 2: the bar chart at the width of the panel (real browser, real Figtree)', () => {
  let browser: Browser;
  let pg: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
    pg = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });
  const chart = async (view: BoundView, width: number, theme: 'light' | 'dark'): Promise<BarsM> => {
    await pg.setContent(barsPage(view, width, theme));
    await pg.evaluate(() => document.fonts.load('13px "Figtree"').then(() => document.fonts.load('600 13px "Figtree"')).then(() => document.fonts.ready));
    return pg.evaluate(measureBars);
  };
  const WIDTHS = [320, 385, 420, 600] as const;
  const THEMES = ['light', 'dark'] as const;
  const CASES = [['C01 counts with Others', c01View, C01_BARS], ['C08 shares', c08View, C08_BARS], ['sector names', sectorView, SECTOR_BARS], ['one in a thousand', tinyView, TINY_BARS]] as const;

  it('fits its panel at 320, 385, 420 and 600 px in both themes, reads at 13 px or more, holds 4.5:1 for text and 3:1 for the fill and the Others edge', async () => {
    for (const [name, view, bars] of CASES) {
      for (const w of WIDTHS) {
        for (const theme of THEMES) {
          const m = await chart(view, w, theme);
          const why = `${name} ${w} ${theme}`;
          expect(m.overflow, why).toBeLessThanOrEqual(0);
          expect(m.outside, why).toEqual([]);
          expect(m.minFont, why).toBeGreaterThanOrEqual(13);
          expect(m.minTextContrast, why).toBeGreaterThanOrEqual(4.5);
          expect(m.fillContrast, why).toBeGreaterThanOrEqual(3);
          if (bars.some((b) => b.others)) expect(m.othersEdge, why).toBeGreaterThanOrEqual(3); // the Others outline against the ground
          else expect(m.othersEdge, why).toBeNull();
          expect(m.captionFirst && m.scopeLast, why).toBe(true);
        }
      }
    }
  }, 300_000);

  it('every label is on 2 lines or fewer and none has a line of one word, at 385 px and every other width, in both themes', async () => {
    for (const [name, view] of CASES) {
      for (const w of WIDTHS) {
        for (const theme of THEMES) {
          const m = await chart(view, w, theme);
          for (const r of m.rows) {
            const why = `${name} ${w} ${theme} "${r.label}": ${JSON.stringify({ lines: r.lines, words: r.words, labelW: r.labelBox[4] })}`;
            expect(r.lines, why).toBeLessThanOrEqual(2);
            expect(r.singleWordLines, why).toBe(0);
          }
          for (const t of m.text) expect(t.single, `${name} ${w} ${theme} ${t.text}`).toBe(0);
        }
      }
    }
  }, 300_000);

  it('the scale starts at zero: the longest bar fills its track and every other is value over largest, Others included; the smallest fill is at least 3 px', async () => {
    for (const [name, view, bars] of CASES) {
      for (const w of WIDTHS) {
        for (const theme of THEMES) {
          const m = await chart(view, w, theme);
          const max = Math.max(...bars.map((b) => b.value));
          expect(m.rows.map((r) => r.label), name).toEqual(bars.map((b) => b.label));
          m.rows.forEach((r, i) => {
            const why = `${name} ${w} ${theme} ${r.label}`;
            const want = Math.max(3, (bars[i]!.value / max) * r.trackBox[4]!);
            expect(r.fillBox[4]!, why).toBeGreaterThanOrEqual(3);
            expect(Math.abs(r.fillBox[4]! - want), why).toBeLessThanOrEqual(1.2);
            expect(Math.abs(r.fillBox[0]! - r.trackBox[0]!), `${why}: starts at the track start`).toBeLessThanOrEqual(1);
          });
          const top = m.rows.find((r) => r.label === bars.find((b) => b.value === max)!.label)!;
          expect(top.fillBox[4]! / top.trackBox[4]!, `${name} ${w} ${theme}`).toBeGreaterThanOrEqual(0.99);
        }
      }
    }
  }, 300_000);

  it('figures end on one line and every track starts and ends together, from 320 px up', async () => {
    for (const [name, view] of CASES) {
      for (const w of WIDTHS) {
        const m = await chart(view, w, 'light');
        const why = `${name} ${w}`;
        const rights = m.rows.map((r) => r.figRight);
        expect(Math.max(...rights) - Math.min(...rights), why).toBeLessThanOrEqual(1);
        const lefts = m.rows.map((r) => r.trackBox[0]!), widths = m.rows.map((r) => r.trackBox[4]!);
        expect(Math.max(...lefts) - Math.min(...lefts), why).toBeLessThanOrEqual(1);
        expect(Math.max(...widths) - Math.min(...widths), why).toBeLessThanOrEqual(1);
        expect(Math.min(...widths), why).toBeGreaterThanOrEqual(64); // the 4rem floor of the track column
      }
    }
  }, 120_000);

  it('the label sits beside its track at 385 px and above it at 320 px (a card 20 rem wide or less gives the label its own line)', async () => {
    const wide = await chart(c01View, 385, 'light');
    for (const r of wide.rows) {
      expect(r.trackBox[0]!, r.label).toBeGreaterThanOrEqual(r.labelBox[2]! - 1);
      expect(r.labelBox[4]!, `${r.label}: about 44% of the card`).toBeGreaterThanOrEqual(112);
    }
    const narrow = await chart(c01View, 320, 'light');
    for (const r of narrow.rows) expect(r.trackBox[1]!, r.label).toBeGreaterThanOrEqual(r.labelBox[3]! - 1);
  }, 60_000);

  it('the track is 20 px tall, 26 px for 3 bars or fewer, and 9 bars with the lead fit the panel without scrolling (chart 360 px or less)', async () => {
    for (const w of [385, 420, 600]) {
      const m = await chart(c01View, w, 'light');
      for (const r of m.rows) expect(r.trackH, `${w}`).toBe(20);
      expect(m.figureH, `${w}`).toBeLessThanOrEqual(360);
      const few = await chart(c08View, w, 'light');
      for (const r of few.rows) expect(r.trackH, `${w}`).toBe(26);
    }
  }, 60_000);

  it('Others is the soft tint with its edge and the rest are the live colour; a row with lit nodes is a button, and every row is named by its whole line', async () => {
    const m = await chart(c01View, 385, 'light');
    const solid = new Set(m.rows.filter((r) => !r.others).map((r) => r.fillBg));
    expect(solid.size).toBe(1);
    const others = m.rows.find((r) => r.others)!;
    expect(solid.has(others.fillBg)).toBe(false);
    expect(m.rows.every((r) => r.target === 'button')).toBe(true);
    expect(m.rows.map((r) => r.aria)).toEqual(C01_BARS.map((b) => b.aria));
  }, 60_000);
});
