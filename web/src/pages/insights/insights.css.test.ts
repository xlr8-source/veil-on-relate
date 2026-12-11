// insights.css rules (INSIGHTS-V2-BUILD-DESIGN 7.1 B, owner D-57): tokens only, one brand hue in the charts, equal columns, glow only as a data state, and the sector card fix.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../../testing/contracts';
import uiText from '../../../../contracts/ui_text.json';

const CSS = readFileSync(join(WEB, 'src', 'pages', 'insights', 'insights.css'), 'utf8');
const BARE = CSS.replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule { selector: string; body: string; at: string }
/** Every style rule, with at-rules opened up (their inner rules count like any other, and carry the at-rule head). */
export function rulesOf(css: string): Rule[] {
  const out: Rule[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const walk = (s: string, at: string): void => {
    let i = 0;
    while (i < s.length) {
      const open = s.indexOf('{', i);
      if (open < 0) return;
      let depth = 1;
      let j = open + 1;
      while (j < s.length && depth > 0) { if (s[j] === '{') depth++; else if (s[j] === '}') depth--; j++; }
      const head = s.slice(i, open).trim();
      const body = s.slice(open + 1, j - 1);
      if (head.startsWith('@')) { if (!head.startsWith('@keyframes') && !head.startsWith('@font-face')) walk(body, head); } else out.push({ selector: head, body, at });
      i = j;
    }
  };
  walk(text, '');
  return out;
}
const RULES = rulesOf(CSS);
const rule = (selector: string, at = ''): Rule => {
  const r = RULES.find((x) => x.selector === selector && x.at === at);
  if (!r) throw new Error(`no rule ${selector} ${at}`);
  return r;
};
const decl = (r: Rule, prop: string): string | null => {
  const m = new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`).exec(r.body);
  return m ? m[1]!.trim() : null;
};

const NEUTRAL_SHADOW = /^(none|var\(--(elev-\d|shadow-ring|ins-card-shadow)\))$/;
const MARK_IN_STATE = /\.ins-(node|link)\[data-state="(selected|path|live)"\]/;
/** The comma-separated layers of a box-shadow, not splitting inside var( ) or rgb( ). */
function layers(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++;
    else if (value[i] === ')') depth--;
    else if (value[i] === ',' && depth === 0) { out.push(value.slice(from, i).trim()); from = i + 1; }
  }
  out.push(value.slice(from).trim());
  return out;
}
/** A glow is a soft shadow: a blur radius above zero (a ring or an inset line has none) that is not a neutral elevation token. */
function softShadow(value: string): boolean {
  if (NEUTRAL_SHADOW.test(value)) return false;
  return layers(value).some((layer) => {
    const lengths = layer.replace(/var\([^)]*\)|rgba?\([^)]*\)/g, ' ').split(/\s+/).filter((t) => /^-?[\d.]+(px)?$/.test(t));
    const blur = Number.parseFloat(lengths[2] ?? '0');
    return blur > 0 && !/--(sh-|light-top|elev)/.test(layer);
  });
}
function glows(body: string): boolean {
  if (/--glow/.test(body)) return true;
  for (const d of body.split(';')) {
    const at = d.indexOf(':');
    if (at < 0) continue;
    const prop = d.slice(0, at).trim();
    const value = d.slice(at + 1).trim();
    if (prop === 'text-shadow' && value !== 'none') return true;
    if ((prop === 'filter' || prop === 'backdrop-filter') && /drop-shadow|blur/.test(value)) return true;
    if (prop === 'box-shadow' && softShadow(value)) return true;
  }
  return false;
}
/** The glow rules whose selector is not, in every part, a graph mark in a data state. */
export const badGlow = (css: string): string[] =>
  rulesOf(css).filter((r) => glows(r.body) && !r.selector.split(',').every((s) => MARK_IN_STATE.test(s))).map((r) => r.selector);

describe('insights.css', () => {
  it('is a real stylesheet', () => expect(RULES.length).toBeGreaterThan(80));
  it('glows only on a graph mark in a data state (it has no glow at all)', () => {
    expect(badGlow(CSS)).toEqual([]);
    expect(RULES.filter((r) => glows(r.body))).toEqual([]);
  });
  it('a planted glow on a card, text or a chart fails; one on a selected mark does not', () => {
    for (const p of ['.ins-card { box-shadow: 0 0 12px var(--glow); }', '.ins h2 { text-shadow: 0 0 8px currentColor; }', '.ins-bar { filter: drop-shadow(0 0 4px var(--live)); }']) expect(badGlow(`${CSS}\n${p}`), p).toHaveLength(1);
    expect(badGlow(`${CSS}\n.ins-link[data-state="live"] { filter: drop-shadow(0 0 2px var(--glow)); }`)).toEqual([]);
  });
  it('holds no colour literal: tokens only', () => {
    expect(BARE).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
  });
  it('holds no em dash or en dash', () => {
    expect(CSS).not.toMatch(new RegExp('[\\u2013\\u2014]'));
  });
});

describe('the palette (one brand hue)', () => {
  it('uses no orange, navy or alarm token anywhere', () => {
    for (const t of ['--node-company', '--node-holding', '--chain', '--danger', '--base', '--refusal', '--relate-']) expect(BARE, t).not.toContain(t);
  });
  it('keeps the flag colours and gives the dataset charts a separate purple tint', () => {
    expect(decl(rule('.ins'), '--ins-flag')).toBe('var(--live-text)');
    expect(decl(rule('.ins'), '--ins-flag-soft')).toBe('var(--live-soft)');
    expect(decl(rule('.ins'), '--ins-bar')).toBe('var(--edge)');
    expect(decl(rule('.ins'), '--ins-track')).toBe('var(--p3)');
    expect(decl(rule('.ins-strip'), '--ins-bar')).toBe('var(--ins-context)');
    expect(decl(rule('.ins'), '--ins-context')).toContain('var(--live-text)');
  });
});

describe('the grids', () => {
  it('the headline row has six equal columns, the tiles three, the dataset strip four (minmax(0, 1fr), so no content widens one)', () => {
    expect(decl(rule('.ins-kpis'), 'grid-template-columns')).toBe('repeat(6, minmax(0, 1fr))');
    expect(decl(rule('.ins-tiles'), 'grid-template-columns')).toBe('repeat(3, minmax(0, 1fr))');
    expect(decl(rule('.ins-strip'), 'grid-template-columns')).toBe('repeat(4, minmax(0, 1fr))');
  });
  it('the People section is a six-column grid: three cards of two columns, then two cards of three, so a short last row shares its width', () => {
    expect(decl(rule('.ins-people-grid'), 'grid-template-columns')).toBe('repeat(6, minmax(0, 1fr))');
    expect(decl(rule('.ins-people-grid > .ins-tile'), 'grid-column')).toBe('span 2');
    expect(decl(rule('.ins-people-grid > .ins-tile:nth-child(n+4)'), 'grid-column')).toBe('span 3');
  });
  it('the list and the pane are two to one', () => {
    expect(decl(rule('.ins-work'), 'grid-template-columns')).toBe('minmax(0, 2fr) minmax(0, 1fr)');
  });
  it('on a phone every grid is one column (two for the headline row); no row of the list is hidden (OWNER-963: the list holds every company)', () => {
    const at = '@media (max-width: 720px)';
    expect(decl(rule('.ins-kpis', at), 'grid-template-columns')).toBe('repeat(2, minmax(0, 1fr))');
    for (const s of ['.ins-tiles, .ins-work, .ins-strip, .ins-people-grid']) expect(decl(rule(s, at), 'grid-template-columns')).toBe('minmax(0, 1fr)');
    expect(decl(rule('.ins-people-grid > .ins-tile, .ins-people-grid > .ins-tile:nth-child(n+4)', at), 'grid-column')).toBe('auto');
    expect(RULES.filter((r) => /\.ins-row\.more|\.only-wide|\.only-narrow/.test(r.selector))).toEqual([]);
  });
  it('a phone target is at least 44 px', () => {
    const at = '@media (max-width: 720px)';
    expect(decl(rule('.ins-link-btn', at), 'min-height')).toBe('44px');
    expect(decl(rule('.ins-filter', at), 'min-height')).toBe('44px');
  });
});

describe('Which companies first? holds every company in one scrolling box (OWNER-963, owner #963)', () => {
  const at = '@media (max-width: 720px)';
  it('the rows scroll inside one box, so a file of 5,003 companies is one card and not a page: on a phone the box has a cap, beside the panel it takes what the card has left (OWNER-1012, owner #1012)', () => {
    const box = rule('.ins-rows');
    expect(decl(box, 'overflow-y')).toBe('auto');
    expect(decl(box, 'overscroll-behavior')).toBe('contain');
    // no max height of its own where the card is stretched to the panel (a cap there left an empty band under the footer line); a zero flex basis, so the rows never set the card's height
    expect(decl(box, 'max-height')).toBeNull();
    expect(decl(box, 'flex')).toBe('1 1 0');
    expect(decl(rule('.ins-list'), 'display')).toBe('flex');
    expect(decl(rule('.ins-list'), 'flex-direction')).toBe('column');
    // a phone stacks the panel below, so the card is as tall as its content and the box keeps a cap (content-sized, not a zero basis)
    expect(decl(rule('.ins-rows', at), 'max-height')).toMatch(/^min\(\d+rem, \d+dvh\)$/);
    expect(decl(rule('.ins-rows', at), 'flex')).toBe('0 1 auto');
  });
  it('the header row stays at the top of the box, on the card\'s own surface', () => {
    const head = rule('.ins-rows .ins-row.head');
    expect(decl(head, 'position')).toBe('sticky');
    expect(decl(head, 'top')).toBe('0');
    expect(decl(head, 'background')).toBe('var(--p1)');
  });
  it('a row far off screen costs nothing to draw: content-visibility with a reserved size, so 5,003 rows stay smooth', () => {
    const row = rule('.ins-rows .ins-row:not(.head)');
    expect(decl(row, 'content-visibility')).toBe('auto');
    expect(decl(row, 'contain-intrinsic-size')).toMatch(/^auto \d+px$/);
    expect(decl(rule('.ins-rows .ins-row:not(.head)', at), 'contain-intrinsic-size')).toMatch(/^auto \d+px$/);
  });
  it('the box is a keyboard stop with a visible focus ring, and a company with no flag says so in a quiet word', () => {
    expect(decl(rule('.ins-rows:focus-visible'), 'outline')).toContain('var(--focus');
    expect(decl(rule('.ins-none'), 'color')).toBe('var(--faint)');
  });
});

describe('the footer and the end of the page (owner note: a blank band above the footer, a footer narrower than the page)', () => {
  it('the footer has the page\'s width and side padding, so its lines start where the content starts', () => {
    const f = rule('.shell[data-page="insights"] .brand-footer');
    expect(decl(f, 'max-width')).toBe(decl(rule('.shell-main.ins'), 'max-width'));
    expect(decl(f, 'padding')).toContain('var(--space-10)');
    expect(decl(f, 'margin')).toBe('0 auto');
    expect(decl(rule('.shell[data-page="insights"] .brand-footer', '@media (max-width: 720px)'), 'padding')).toContain('var(--space-4)');
  });
  it('the page ends in one small gap: the main padding, the list margin and the door line add up to well under 64 px', () => {
    const px = (v: string | null) => ({ 'var(--space-3)': 12, 'var(--space-4)': 16, 'var(--space-6)': 24, '0': 0 } as Record<string, number>)[v ?? ''] ?? 99;
    const bottom = (decl(rule('.shell-main.ins'), 'padding') ?? '').split(/\s+/).slice(-1)[0] ?? null;
    const foot = (decl(rule('.ins-foot-lines'), 'margin') ?? '').split(/\s+/).slice(-1)[0] ?? null;
    const door = (decl(rule('.ins .ins-door'), 'margin') ?? '').split(/\s+/)[0] ?? null;
    const total = px(bottom) + px(foot) + px(door);
    expect(total).toBeLessThan(64);
  });
});

describe('the sector card (its body measured 3 px taller than its box in the round 3 still)', () => {
  it('the cause was the tick: it hung 3 px below the 4 px track. The track box is now as tall as the tick, so nothing leaves the body', () => {
    const track = decl(rule('.ins-two'), 'height');
    const tick = rule('.ins-two u');
    expect(track).toBe('10px');
    expect(decl(tick, 'top')).toBe('0');
    expect(decl(tick, 'height')).toBe('100%');
    expect(BARE).not.toMatch(/\.ins-two[^{]*\{[^}]*top:\s*-/);
  });
  it('the body of a card does not clip or scroll its content, so an overflow would show in the still', () => {
    expect(decl(rule('.ins-stat-body'), 'overflow')).toBeNull();
  });
});

describe('the column labels on a phone (the live holdings card was 12 px wider than the screen at 390)', () => {
  it('a column label may wrap on a phone, so a long label such as "10+ below" cannot widen the page', () => {
    expect(decl(rule('.ins-x'), 'white-space')).toBe('nowrap');
    expect(decl(rule('.ins-cols .ins-x', '@media (max-width: 720px)'), 'white-space')).toBe('normal');
  });
});

it('lets the filled Retry button use the matched foreground and background tokens', () => {
  expect(decl(rule(':where(.ins) button'), 'color')).toBe('inherit');
  expect(decl(rule('.ins-btn'), 'color')).toBe('var(--btn-ink, var(--ground))');
  expect(decl(rule('.ins-btn'), 'background')).toBe('var(--btn-bg, var(--text))');
});

describe('the tile title and its share (uiux P1-1: at 390 the share was printed over a title squeezed to one word a line)', () => {
  it('the top row wraps and the share may wrap, so a long share drops under the title instead of squeezing it', () => {
    expect(decl(rule('.ins-tile-top'), 'flex-wrap')).toBe('wrap');
    expect(decl(rule('.ins-share'), 'white-space')).toBe('normal');
  });
});

describe('the worst-three rows on a phone (uiux P2-3: name and id were centred on each other, so each row started at a different x)', () => {
  it('a pick is a column whose name and id start at its left edge', () => {
    const at = '@media (max-width: 720px)';
    expect(decl(rule('.ins-pick', at), 'flex-direction')).toBe('column');
    const align = RULES.filter((r) => r.at === at && r.selector.split(',').map((s) => s.trim()).includes('.ins-pick')).map((r) => decl(r, 'align-items')).filter((v) => v !== null);
    expect(align.at(-1)).toBe('flex-start');
  });
});

describe('the holdings column labels at 1440 (uiux P2-1: "10 or more below" ran 7 px past the card and touched its neighbour)', () => {
  it('the open-ended label is no longer than a range label, which already fits its column (73 px in 75 px)', () => {
    const w = uiText.insights.tiles.holdings;
    const plus = w.plus.replace('{from}', '10');
    const range = w.range.replace('{from}', '5').replace('{to}', '9');
    expect(plus.length).toBeLessThanOrEqual(range.length);
  });
});
