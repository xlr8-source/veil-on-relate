// MODE-PANELS (a, b): the one header of both Explore panels. A mark slot (the V and Archie in the chat, a small node mark Without AI), the mode
// label and one plain line, on an opaque band with a hairline under it, so what scrolls passes cleanly under the band (direction A, Orbit
// 19 Nov). The words come from pages/explore/modeHead.ts; this component only lays them out.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeElement, installDom, mount } from '../genui/testdom';
import { MODES, contrast, parseRules } from './cssTokens';
import { ModeHead } from './ModeHead';

const DIR = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(DIR, 'modeHead.css'), 'utf-8');
const bare = source.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = parseRules(source);
const decl = (sel: string, prop: string, at: string | null = null) => rules.find((r) => r.at === at && r.selector === sel)?.decls.get(prop);
const PHONE = '@media (max-width: 40rem)';

let undo: (() => void) | null = null;
beforeEach(() => { undo = installDom(); });
afterEach(() => { undo?.(); undo = null; });

describe('the markup: one row, the mark first, then the label and the line', () => {
  it('R2 W5b: a status in the words is one more line under the line (the tab runtime); no status, no element', async () => {
    const withStatus = await mount(h(ModeHead, { mark: null, text: { label: 'Relate only', line: 'One line.', status: 'Relate is starting in this tab.' } }));
    const kids = withStatus.byClass('mode-head-text')[0]!.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
    expect(kids.map((k) => k.className)).toEqual(['mode-head-label', 'mode-head-line', 'mode-head-status']);
    expect(withStatus.byAttr('data-mode-head', 'status')[0]!.text).toBe('Relate is starting in this tab.');
    for (const status of [undefined, null, '']) {
      const none = await mount(h(ModeHead, { mark: null, text: { label: 'L', line: 'One line.', status } }));
      expect(none.byClass('mode-head-status').length).toBe(0);
    }
  });
  it('a header band with the mark slot, an h2 label and a p line, in reading order', async () => {
    const root = await mount(h(ModeHead, { mark: h('span', { class: 'probe' }), text: { label: 'Fixed queries', line: 'Worked out on this page.' } }));
    const head = root.byTag('header')[0]!;
    expect(head.className.split(' ')).toContain('mode-head');
    const kids = head.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
    expect(kids.map((k) => k.className)).toEqual(['mode-head-mark', 'mode-head-text']);
    expect(kids[0]!.byClass('probe').length).toBe(1);
    const label = kids[1]!.byTag('h2')[0]!;
    const line = kids[1]!.byTag('p')[0]!;
    expect(label.className).toBe('mode-head-label');
    expect(label.text).toBe('Fixed queries');
    expect(line.className).toBe('mode-head-line');
    expect(line.text).toBe('Worked out on this page.');
  });
  it('the panel adds its own class and hooks on the band and on the line (the Without AI line keeps data-rp="mode-line")', async () => {
    const root = await mount(h(ModeHead, { mark: null, text: { label: 'L', line: 'One line.' }, class: 'relate-head', hook: { 'data-rp': 'head' }, lineHook: { 'data-rp': 'mode-line' } }));
    const head = root.byTag('header')[0]!;
    expect(head.className).toBe('mode-head relate-head');
    expect(head.getAttribute('data-rp')).toBe('head');
    expect(root.byAttr('data-rp', 'mode-line')[0]!.text).toBe('One line.');
  });
  it('the mark slot is decoration for a reader only where the mark itself says so; with no words the band holds the mark alone', async () => {
    const root = await mount(h(ModeHead, { mark: h('svg', { 'aria-hidden': 'true' }), text: null }));
    expect(root.byTag('h2').length).toBe(0);
    expect(root.byTag('p').length).toBe(0);
    expect(root.byClass('mode-head-mark').length).toBe(1);
  });
});

describe('modeHead.css: an opaque band with a hairline (the clean top edge)', () => {
  it('the band is the panel colour, never transparent, and draws its hairline inside its own box', () => {
    expect(decl('.mode-head', 'background')).toBe('var(--p1)');
    expect(decl('.mode-head', 'border-bottom')).toBe('1px solid var(--hair)');
    expect(decl('.mode-head', 'flex')).toBe('none');
    expect(decl('.mode-head', 'box-sizing')).toBe('border-box');
  });
  it('68 px on a wide screen, 56 px on a phone, and taller when the line wraps (a minimum, never a fixed height)', () => {
    expect(decl('.mode-head', 'min-height')).toBe('68px');
    expect(decl('.mode-head', 'min-height', PHONE)).toBe('56px');
    for (const r of rules.filter((x) => x.selector.includes('mode-head'))) expect(r.decls.has('height'), r.selector).toBe(false);
  });
  it('a short wide screen (1366 x 657 and the like) gets a 48 px band, so the answer keeps its rows (RV19b)', () => {
    const SHORT = '@media (max-height: 700px) and (min-width: 40.0625rem)';
    expect(decl('.mode-head', 'min-height', SHORT)).toBe('48px');
    expect(decl('.mode-head', 'padding-block', SHORT)).toBe('var(--space-1)');
  });
  it('its top corners follow the panel it heads (12 px on a wide screen, square in the phone sheet), so no corner pokes out', () => {
    expect(decl('.mode-head', 'border-top-left-radius')).toBe('inherit');
    expect(decl('.mode-head', 'border-top-right-radius')).toBe('inherit');
  });
  it('one row: the mark, then the words; the words may shrink, the mark never does', () => {
    expect(decl('.mode-head', 'display')).toBe('flex');
    expect(decl('.mode-head', 'align-items')).toBe('center');
    expect(decl('.mode-head-mark', 'flex')).toBe('none');
    expect(decl('.mode-head-text', 'min-width')).toBe('0');
  });
  it('the label is the body size at 700, the line the meta size in --muted; both on the type scale', () => {
    expect(decl('.mode-head-label', 'font-size')).toBe('var(--fs-body)');
    expect(decl('.mode-head-label', 'font-weight')).toBe('700');
    expect(decl('.mode-head-label', 'color')).toBe('var(--text)');
    expect(decl('.mode-head-line', 'font-size')).toBe('var(--fs-meta)');
    expect(decl('.mode-head-line', 'color')).toBe('var(--muted)');
  });
  it('the line wraps on a phone and is never cut: no nowrap, no ellipsis, no clipping, no line clamp, in any rule of any sheet', () => {
    const sheets = ['chat/modeHead.css', 'chat/chat.css', 'pages/explore/explore.css', 'pages/explore/sheet/sheet.css'];
    for (const f of sheets) {
      for (const r of parseRules(readFileSync(join(DIR, '..', f), 'utf-8')).filter((x) => /mode-head/.test(x.selector))) {
        for (const [p, v] of r.decls) {
          expect(`${f} ${r.selector} { ${p}: ${v} }`).not.toMatch(/white-space: nowrap|text-overflow|line-clamp|overflow(-x|-y)?: (hidden|clip)/);
        }
      }
    }
  });
  it('tokens only: no colour, no time and no font written here', () => {
    expect(bare).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(bare).not.toMatch(/\d+m?s\b(?![^{]*\{)/);
    expect(bare).not.toMatch(/font-family/);
  });
  it('the words clear 4.5:1 on the band in every theme (label --text, line --muted, both on --p1)', () => {
    for (const m of MODES) {
      expect(contrast(m, '--text', '--p1'), m).toBeGreaterThanOrEqual(4.5);
      expect(contrast(m, '--muted', '--p1'), m).toBeGreaterThanOrEqual(4.5);
    }
  });
});
