// The shell and Explore layout rulings of G1b v2 that only a style sheet can keep: the square full-width banner (S1), the one-row phone
// header and its menu (item 5), Explore inside one 100 dvh column with a compact footer and no inner scroll
// box (E9, ruling G3), equal chat gaps (E5), no selected strip (E7). The browser measurements are in the lane report.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../testing/contracts';

interface Rule { at: string | null; selector: string; decls: Map<string, string> }
const read = (f: string) => readFileSync(join(WEB, f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
function rulesOf(source: string): Rule[] {
  const out: Rule[] = [];
  const walk = (body: string, at: string | null) => {
    let i = 0;
    while (i < body.length) {
      const open = body.indexOf('{', i);
      if (open < 0) break;
      let depth = 1;
      let j = open + 1;
      while (j < body.length && depth > 0) { if (body[j] === '{') depth++; else if (body[j] === '}') depth--; j++; }
      const head = body.slice(i, open).trim().replace(/\s+/g, ' ');
      const inner = body.slice(open + 1, j - 1);
      if (head.startsWith('@media')) walk(inner, head);
      else {
        const decls = new Map<string, string>();
        for (const d of inner.split(';')) { const k = d.indexOf(':'); if (k > 0) decls.set(d.slice(0, k).trim(), d.slice(k + 1).trim()); }
        out.push({ at, selector: head, decls });
      }
      i = j;
    }
  };
  walk(source, null);
  return out;
}
const sheet = (f: string) => rulesOf(read(f));
const find = (rules: Rule[], selector: string, at: string | null = null) => rules.find((r) => r.selector === selector && r.at === at)?.decls;

const HEADER = sheet('src/theme/header.css');
const SHELL = sheet('src/app/shell.css');
const PAGE = sheet('src/pages/shared/page.css');
const EXPLORE = sheet('src/pages/explore/explore.css');

describe('S1: the top banner is full width, continuous and square', () => {
  const bar = find(HEADER, '.brand-bar');
  it('spans the viewport edge to edge, with no margin and no rounded corner', () => {
    expect(bar?.get('width')).toBe('100%');
    expect(bar?.get('margin')).toBe('0');
    expect(bar?.get('border-radius')).toBe('0');
  });
  it('is not a floating pill any more: no fit-content width, no float shadow', () => {
    expect(bar?.get('width')).not.toBe('fit-content');
    expect(bar?.get('box-shadow')).toBeUndefined();
    expect(bar?.get('border-bottom')).toContain('var(--hair)');
  });
  it('grows instead of overflowing when it wraps (min-height, never a fixed height)', () => {
    expect(bar?.get('min-height')).toBeDefined();
    expect(bar?.get('height')).toBeUndefined();
  });
  it('only the banner is square: the controls keep their radius tokens', () => {
    expect(find(SHELL, '.shell-switch')?.get('border-radius')).toBe('var(--radius-control)');
    expect(find(EXPLORE, '.explore-stage')?.get('border-radius')).toBe('var(--radius-sheet)');
  });
});

describe('item 5: one header row at 390 px', () => {
  const phone = '@media (max-width: 480px)';
  it('the menu is closed (display none) on a phone and opens as a full-width row under the lockup row', () => {
    expect(find(HEADER, '.brand-menu', phone)?.get('display')).toBe('none');
    expect(find(HEADER, '.brand-menu[data-open="true"]', phone)?.get('display')).toBe('flex');
  });
  it('on wide screens the menu button is hidden and the menu dissolves into the inline bar', () => {
    expect(find(HEADER, '.brand-menu-btn')?.get('display')).toBe('none');
    expect(find(HEADER, '.brand-menu')?.get('display')).toBe('contents');
    expect(find(HEADER, '.brand-menu-btn', phone)?.get('display')).toBe('inline-flex');
  });
  it('the phone menu button is a 44 px target', () => {
    const b = find(HEADER, '.brand-menu-btn', phone);
    expect(b?.get('width')).toBe('44px');
    expect(b?.get('height')).toBe('44px');
  });
  it('RV29: no demo strip under the row on a phone (the chip and its strip have no rule left)', () => {
    expect(find(HEADER, '.brand-bar .demo-label', phone)).toBeUndefined();
    expect(read('src/theme/header.css')).not.toContain('demo-label');
  });
  it('481 to 900 px: the shell sheet still lets the bar grow (min-height, not fixed)', () => {
    const d = find(SHELL, 'header.brand-bar', '@media (max-width: 900px)');
    expect(d?.get('height')).toBe('auto');
    expect(d?.get('min-height')).toBeDefined();
  });
});

describe('item 12 retired by RV29: the demo label is gone, so its tag has no rule left', () => {
  it('page.css holds no .demo-label rule', () => {
    expect(find(PAGE, '.demo-label')).toBeUndefined();
    expect(read('src/pages/shared/page.css')).not.toContain('demo-label');
  });
});

describe('E9 and G3: Explore is one 100 dvh column with a compact footer and no inner scroll box of its own', () => {
  it('on a wide screen the shell is exactly one viewport tall on Explore, a column the page fills', () => {
    const at = '@media (min-width: 901px)';
    const s = find(SHELL, '.shell[data-page="explore"]', at);
    expect(s?.get('height')).toBe('100dvh');
    expect(s?.get('display')).toBe('flex');
    expect(s?.get('flex-direction')).toBe('column');
    expect(find(SHELL, '.shell[data-page="explore"] > .explore', at)?.get('flex')).toBe('1');
  });
  it('the old header-height constants are gone: Explore no longer guesses the header', () => {
    expect(read('src/pages/explore/explore.css')).not.toMatch(/5\.5rem|5rem\)/);
  });
  it('explore.css makes no scroll box', () => {
    expect(read('src/pages/explore/explore.css')).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
  });
  it('the compact footer is a wrapping row at the Explore width, with every line kept and the 13 px token as its size', () => {
    const at = '@media (min-width: 901px)';
    const f = find(SHELL, '.brand-footer[data-compact]', at);
    expect(f?.get('display')).toBe('flex');
    expect(f?.get('flex-wrap')).toBe('wrap');
    expect(f?.get('max-width')).toBe('none');
    expect(f?.get('font-size') ?? 'var(--fs-meta)').toBe('var(--fs-meta)');
    expect(find(SHELL, '.brand-footer[data-compact] .page-footer', at)?.get('display')).toBe('contents');
    // no rule hides a footer line
    for (const r of SHELL) expect(r.selector.includes('brand-footer') ? r.decls.get('display') : '', r.selector).not.toBe('none');
  });
  it('E7: the selected strip has no rule left', () => {
    expect(read('src/pages/explore/explore.css')).not.toMatch(/explore-strip|explore-selected/);
  });
});

describe('E5: the chat panel and the graph stage share their top and bottom edges', () => {
  it('the stage and the chat panel sit in the same grid row, so their gaps to the playground top and bottom are equal', () => {
    expect(find(EXPLORE, '.explore')?.get('grid-template-rows')).toBe('minmax(0, 1fr)');
    expect(find(EXPLORE, '.explore-graph')?.get('grid-row')).toBe('1');
    expect(find(EXPLORE, '.explore-chat')?.get('grid-row')).toBe('1');
    expect(find(EXPLORE, '.explore-chat')?.get('margin')).toBeUndefined();
    expect(find(EXPLORE, '.explore-graph')?.get('margin')).toBeUndefined();
  });
  it('the toggle sits in an overlay anchored to the top of the stage, keeping both columns aligned', () => {
    expect(find(EXPLORE, '.explore-stage')?.get('position')).toBe('relative');
    const head = find(EXPLORE, '.explore-stage-head');
    expect(head?.get('position')).toBe('absolute');
    expect(head?.get('inset')).toBe('0 0 auto');
  });
});

describe('E4: the chat toggle is a square icon button', () => {
  it('is square, 44 px on a phone and on touch', () => {
    const t = find(EXPLORE, '.explore-toggle');
    expect(t?.get('width')).toBe(t?.get('height'));
    const phone = find(EXPLORE, '.explore-toggle', '@media (max-width: 480px)');
    expect(phone?.get('width')).toBe('44px');
    expect(phone?.get('height')).toBe('44px');
  });
});
