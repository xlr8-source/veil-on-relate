// OWNER-1041 (Lane G): the three new answer parts (facts, flags, next) and the grouping the composed view does around them (tile rows, numbered
// sections, a right-to-left card). Real components, real markup; the layout itself is measured in a real browser in composedLayout.browser.test.ts.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import type { BarItem, BoundBlock, BoundView, FlagItem, RankedRow } from '../contracts/card';
import { createActionHub } from './actions';
import { BarsView, FactsView, FlagsView, NextView } from './cardParts';
import { CARD_TEXT } from './cardStrings';
import { ComposedView } from './composed';
import { GenUiContext, type GenUiContextValue } from './context';
import { GenUiPayload } from './render';
import { graphDouble, installDom, mount } from './testdom';
import { EMPTY_SYNC } from './context';

type Facts = Extract<BoundBlock, { k: 'facts' }>;
type Flags = Extract<BoundBlock, { k: 'flags' }>;
type Next = Extract<BoundBlock, { k: 'next' }>;
type Bars = Extract<BoundBlock, { k: 'bars' }>;

const lit = { nodes: ['c:ONE'], edges: [] };
const side = (id: string, text: string) => ({ id, text, lit: { nodes: [id], edges: [] } });
const html = (v: unknown) => renderToString(v as never);
const textOf = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const view = (blocks: BoundBlock[], extra: Partial<BoundView> = {}): BoundView => ({ lead: 'Lark Labs Ltd is a company.', blocks, footer: null, lit, ...extra });
const row = (id: string, name: string, text = 'Control link to the subject'): RankedRow => ({ id, name, kind: 'Company', text, lit: { nodes: [id], edges: [] } });
const flag = (over: Partial<FlagItem> = {}): FlagItem => ({ flag: 'loop', title: 'Ownership loop', reason: 'Control runs in a circle back to the company.', weak: false, rows: [row('c:A', 'Alder Ltd')], note: null, ...over });

const oneSide: Facts = {
  k: 'facts', sides: [],
  rows: [
    { label: 'Filed status', cells: ['Active'] },
    { label: 'Registered office', cells: [{ text: 'Shared with Pine Health Ltd', node: 'c:PINE' }] },
    { label: 'Accounts', cells: [''] },
  ],
};
const twoSides: Facts = {
  k: 'facts', sides: [side('c:LARK', 'Lark Labs Ltd'), side('c:PINE', 'Pine Health Ltd')],
  rows: [
    { label: 'Direct holders', cells: ['2', '1'] },
    { label: 'Officers', cells: ['3', ''] },
    { label: 'Sister companies', cells: ['', ''] },
  ],
};

describe('facts: label and value rows, one side or two', () => {
  it('draws one row per fact with a non-empty value, label first, in order', () => {
    const h = html(<FactsView b={oneSide} />);
    expect(h).toContain('<dt class="gu-cv-fact-label">Filed status</dt>');
    expect(h).toContain('Active');
    expect(h).toContain('Registered office');
    expect(h).not.toContain('Accounts'); // its only value is empty: nothing to show, so no row
    expect(h.indexOf('Filed status')).toBeLessThan(h.indexOf('Registered office'));
  });

  it('a value that names a node is a graph target (a button with data-node); a plain value is not', () => {
    const h = html(<FactsView b={oneSide} />);
    expect(h).toMatch(/<button[^>]*data-node="c:PINE"[^>]*>Shared with Pine Health Ltd<\/button>/);
    expect((h.match(/<button/g) ?? []).length).toBe(1);
  });

  it('a long value takes the whole row under its label (is-long), a short one does not', () => {
    const long: Facts = { k: 'facts', sides: [], rows: [{ label: 'Activity', cells: ['Other business support service activities not elsewhere classified'] }, { label: 'Status', cells: ['Active'] }] };
    const h = html(<FactsView b={long} />);
    expect(h).toMatch(/<div class="gu-cv-fact is-long">\s*<dt[^>]*>Activity/);
    expect(h).toMatch(/<div class="gu-cv-fact">\s*<dt[^>]*>Status/);
  });

  it('two sides: the two names head the columns as graph targets, each row holds one value per side, an empty side is an en dash', () => {
    const h = html(<FactsView b={twoSides} />);
    expect(h).toContain('is-compare');
    expect(h).toMatch(/<button[^>]*data-node="c:LARK"[^>]*>Lark Labs Ltd<\/button>/);
    expect(h).toMatch(/<button[^>]*data-node="c:PINE"[^>]*>Pine Health Ltd<\/button>/);
    const officers = h.slice(h.indexOf('>Officers<'), h.indexOf('Sister companies') > 0 ? h.indexOf('Sister companies') : undefined);
    expect((officers.match(/<dd /g) ?? []).length).toBe(2);
    expect(textOf(officers)).toContain('–'); // en dash, U+2013
  });

  it('two sides: a row with both sides empty is not drawn, and each value also carries its side name (read by a screen reader, shown when the sides stack)', () => {
    const h = html(<FactsView b={twoSides} />);
    expect(h).not.toContain('Sister companies');
    expect((h.match(/class="gu-cv-fact-side"/g) ?? []).length).toBe(4); // 2 rows x 2 sides
    expect(h).toMatch(/<dd class="gu-cv-fact-value"><span class="gu-cv-fact-side">Lark Labs Ltd<\/span>2<\/dd>/);
  });

  it('a block with no row to show draws nothing at all', () => {
    expect(html(<FactsView b={{ k: 'facts', sides: [], rows: [{ label: 'Accounts', cells: [''] }] }} />)).toBe('');
    expect(html(<FactsView b={{ k: 'facts', sides: [], rows: [] }} />)).toBe('');
  });

  it('every string is text: a company named like markup is not markup', () => {
    const h = html(<FactsView b={{ k: 'facts', sides: [], rows: [{ label: 'Activity', cells: ['<script>alert(1)</script>'] }] }} />);
    expect(h).not.toContain('<script>');
    expect(h).toContain('&lt;script');
  });
});

describe('flags: one group per flag, why it is there, the companies that carry it', () => {
  const two: Flags = { k: 'flags', items: [flag(), flag({ flag: 'officer', title: 'Shared officer', reason: 'The same officer sits on both boards.', weak: true, rows: [row('c:B', 'Birch Ltd', 'Control link to the subject'), row('c:C', 'Cedar Ltd')] })] };

  it('draws the title, the reason and the evidence rows of each group, in the order given', () => {
    const h = html(<FlagsView b={two} />);
    expect(h).toContain('Ownership loop');
    expect(h).toContain('Control runs in a circle back to the company.');
    expect(h).toContain('Alder Ltd');
    expect(h.indexOf('Ownership loop')).toBeLessThan(h.indexOf('Shared officer'));
    expect((h.match(/gu-cv-hit/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('every evidence row is a graph target with its own node (the existing row, unchanged)', () => {
    const h = html(<FlagsView b={two} />);
    for (const id of ['c:A', 'c:B', 'c:C']) expect(h).toMatch(new RegExp(`<button[^>]*data-node="${id}"`));
  });

  it('a weak flag says so in words and in its edge pattern (is-weak plus a word tag); a normal one does not', () => {
    const h = html(<FlagsView b={two} />);
    expect((h.match(/class="gu-cv-flag is-weak"/g) ?? []).length).toBe(1);
    expect((h.match(new RegExp(`class="gu-cv-tag">${CARD_TEXT.weakSignal}<`, 'g')) ?? []).length).toBe(1);
  });

  it('the caveat line closes the part, once', () => {
    const h = html(<FlagsView b={two} />);
    expect(CARD_TEXT.flagCaveat).toBe('Flags are signals to check, not proof of wrongdoing. This data holds no sanctions or PEP lists.');
    expect((h.match(/gu-cv-caveat/g) ?? []).length).toBe(1);
    expect(h.lastIndexOf('gu-cv-caveat')).toBeGreaterThan(h.lastIndexOf('Cedar Ltd'));
    expect(textOf(h)).toContain(CARD_TEXT.flagCaveat);
  });

  it('a group with no rows is never drawn, and with no group left nothing is drawn, not even the caveat', () => {
    const h = html(<FlagsView b={{ k: 'flags', items: [flag({ rows: [] }), flag({ flag: 'chain', title: 'Long chain', rows: [row('c:D', 'Dale Ltd')] })] }} />);
    expect(h).not.toContain('Ownership loop');
    expect(h).toContain('Long chain');
    expect(html(<FlagsView b={{ k: 'flags', items: [flag({ rows: [] })] }} />)).toBe('');
    expect(html(<FlagsView b={{ k: 'flags', items: [] }} />)).toBe('');
  });

  it('a group cut to its first rows says so with the page\'s own note', () => {
    const h = html(<FlagsView b={{ k: 'flags', items: [flag({ note: 'Showing the top 5 of 9' })] }} />);
    expect(h).toContain('Showing the top 5 of 9');
  });
});

describe('next: question chips', () => {
  const next: Next = { k: 'next', title: 'Ask next', items: ['What does Nadia Y. hold?', 'Which companies share a holder with Lark Labs Ltd?'] };

  it('with no way to ask, the questions are a plain list, no button', () => {
    const h = html(<NextView b={next} />);
    expect(h).toContain('Ask next');
    expect(h).toContain('What does Nadia Y. hold?');
    expect(h).not.toContain('<button');
    expect((h.match(/<li/g) ?? []).length).toBe(2);
  });

  it('with onAsk, each question is a button that asks that exact text, labelled "Ask: ..."', async () => {
    const restore = installDom();
    try {
      const asked: string[] = [];
      const value: GenUiContextValue = { hub: createActionHub({ graph: graphDouble(), base: EMPTY_SYNC }), tools: [], lookup: { nodes: new Map(), edges: new Map() }, relate: null, recorded: false, onAsk: (q) => { asked.push(q); } };
      const root = await mount(<GenUiContext.Provider value={value}><NextView b={next} /></GenUiContext.Provider>);
      const buttons = root.byTag('button');
      expect(buttons.map((b) => b.text)).toEqual(next.items);
      expect(buttons[0]!.getAttribute('aria-label')).toBe('Ask: What does Nadia Y. hold?');
      expect(buttons[0]!.getAttribute('type')).toBe('button');
      buttons[1]!.click();
      expect(asked).toEqual(['Which companies share a holder with Lark Labs Ltd?']);
    } finally {
      restore();
    }
  });

  it('GenUiPayload hands its onAsk prop to the chips of the card it draws', async () => {
    const restore = installDom();
    try {
      const asked: string[] = [];
      const payload = { components: [], sync: { highlight: { nodes: [], edges: [] }, glow: [], focus: null }, source: { tools: [] } } as never;
      const root = await mount(<GenUiPayload payload={payload} hub={createActionHub({ graph: graphDouble(), base: EMPTY_SYNC })} applySync={false} view={view([next])} onAsk={(q) => { asked.push(q); }} />);
      root.byTag('button')[0]!.click();
      expect(asked).toEqual(['What does Nadia Y. hold?']);
    } finally {
      restore();
    }
  });

  it('a new onAsk on a later render is the one a click calls (the page passes a fresh function each render)', async () => {
    const restore = installDom();
    try {
      const calls: string[] = [];
      const hub = createActionHub({ graph: graphDouble(), base: EMPTY_SYNC });
      const payload = { components: [], sync: { highlight: { nodes: [], edges: [] }, glow: [], focus: null }, source: { tools: [] } } as never;
      const root = await mount(<GenUiPayload payload={payload} hub={hub} applySync={false} view={view([next])} onAsk={(q) => { calls.push(`first ${q}`); }} />);
      await act(() => { render(<GenUiPayload payload={payload} hub={hub} applySync={false} view={view([next])} onAsk={(q) => { calls.push(`second ${q}`); }} />, root as never); });
      root.byTag('button')[0]!.click();
      expect(calls).toEqual(['second What does Nadia Y. hold?']);
    } finally {
      restore();
    }
  });

  it('nothing to ask draws nothing', () => {
    expect(html(<NextView b={{ k: 'next', title: 'Ask next', items: [] }} />)).toBe('');
  });
});

describe('the composed view groups its blocks', () => {
  const stat = (text: string, label: string, scope = ''): BoundBlock => ({ k: 'stat', text, label, scope });
  const sec = (title: string): BoundBlock => ({ k: 'section', title });
  const list = (id: string, name: string): BoundBlock => ({ k: 'ranked', rows: [row(id, name)], note: null });

  it('a run of 2 or more adjacent stats is one tile row; a lone stat is not wrapped', () => {
    const h = html(<ComposedView view={view([stat('3', 'owners up the chain'), stat('2', 'direct holders'), stat('1', 'officers')])} />);
    expect((h.match(/class="gu-cv-tiles"/g) ?? []).length).toBe(1);
    expect((h.match(/class="gu-cv-stat"/g) ?? []).length).toBe(3);
    const lone = html(<ComposedView view={view([stat('10', 'owners ranked')])} />);
    expect(lone).not.toContain('gu-cv-tiles');
    expect(lone).toContain('class="gu-cv-stat"');
  });

  it('a shared scope line is drawn once under the row; different scopes go under each label', () => {
    const same = html(<ComposedView view={view([stat('3', 'a', 'Up to 8 layers'), stat('2', 'b', 'Up to 8 layers')])} />);
    expect((same.match(/Up to 8 layers/g) ?? []).length).toBe(1);
    expect(same.indexOf('Up to 8 layers')).toBeGreaterThan(same.lastIndexOf('gu-cv-stat'));
    const diff = html(<ComposedView view={view([stat('3', 'a', 'Up to 8 layers'), stat('2', 'b', 'Direct only')])} />);
    expect(diff).toContain('Up to 8 layers');
    expect(diff).toContain('Direct only');
    const tiles = diff.slice(diff.indexOf('gu-cv-tiles')).split('class="gu-cv-stat"');
    expect(tiles[1]).toContain('Up to 8 layers');
    expect(tiles[2]).toContain('Direct only');
  });

  it('two stats separated by another block are two single stats, not a row', () => {
    const h = html(<ComposedView view={view([stat('3', 'a'), list('c:A', 'Alder Ltd'), stat('2', 'b')])} />);
    expect(h).not.toContain('gu-cv-tiles');
  });

  it('each section is one element holding its title and the blocks up to the next section; blocks before the first stay outside', () => {
    const h = html(<ComposedView view={view([list('c:Z', 'Zinc Ltd'), sec('Control chain'), list('c:A', 'Alder Ltd'), sec('Owners up the chain'), list('c:B', 'Birch Ltd')])} />);
    expect((h.match(/<section class="gu-cv-sec"/g) ?? []).length).toBe(2);
    const first = h.indexOf('<section class="gu-cv-sec"');
    expect(h.indexOf('Zinc Ltd')).toBeLessThan(first);
    const secs = h.slice(first).split('<section class="gu-cv-sec"').slice(1);
    expect(secs[0]).toContain('Control chain');
    expect(secs[0]).toContain('Alder Ltd');
    expect(secs[0]).not.toContain('Birch Ltd');
    expect(secs[1]).toContain('Owners up the chain');
    expect(secs[1]).toContain('Birch Ltd');
  });

  it('station numbers 01, 02 appear only when the card has two or more sections', () => {
    const two = html(<ComposedView view={view([sec('Control chain'), list('c:A', 'Alder Ltd'), sec('Owners up the chain'), list('c:B', 'Birch Ltd')])} />);
    expect(two).toContain('<span class="gu-cv-station" aria-hidden="true">01</span>');
    expect(two).toContain('<span class="gu-cv-station" aria-hidden="true">02</span>');
    const one = html(<ComposedView view={view([sec('Owners up the chain'), list('c:B', 'Birch Ltd')])} />);
    expect(one).toContain('Owners up the chain');
    expect(one).not.toContain('gu-cv-station');
  });

  it('a section with nothing under it is not drawn and takes no number', () => {
    const h = html(<ComposedView view={view([sec('Empty one'), sec('Control chain'), list('c:A', 'Alder Ltd'), sec('Owners up the chain'), list('c:B', 'Birch Ltd')])} />);
    expect(h).not.toContain('Empty one');
    expect(h).toContain('>01</span>');
    expect(h).toContain('>02</span>');
    expect(h).not.toContain('>03</span>');
  });

  it('the next questions end the last section: they stand on their own, not inside it', () => {
    const h = html(<ComposedView view={view([sec('Red flags'), { k: 'flags', items: [flag()] }, { k: 'next', title: 'Ask next', items: ['Tell me everything about Lark Labs Ltd'] }])} />);
    expect(h).toMatch(/<\/p><\/div><\/section><div class="gu-cv-block gu-cv-next">/); // the section closes, then the chips
  });

  it('a block of a kind this renderer does not know draws nothing and does not throw', () => {
    expect(() => html(<ComposedView view={view([{ k: 'mystery' } as never, list('c:A', 'Alder Ltd')])} />)).not.toThrow();
    expect(html(<ComposedView view={view([{ k: 'mystery' } as never])} />)).not.toContain('mystery');
  });

  it('keeps every hook the answer tests and the page read: data-genui, lead, more, footer', () => {
    const h = html(<ComposedView view={view([list('c:A', 'Alder Ltd')], { more: 'One more sentence.', footer: 'Relate ran it.' })} />);
    for (const hook of ['data-genui="composed"', 'gu-cv-lead', 'gu-cv-more', 'gu-cv-footer', 'gu-cv-hit']) expect(h).toContain(hook);
  });

  it('draws the new parts inside a card, in the order given', () => {
    const h = html(<ComposedView view={view([stat('3', 'a'), stat('2', 'b'), oneSide, sec('Red flags'), { k: 'flags', items: [flag()] }, { k: 'next', title: 'Ask next', items: ['Tell me everything about Lark Labs Ltd'] }], { footer: 'Relate ran it.' })} />);
    const at = ['gu-cv-tiles', 'gu-cv-facts', 'gu-cv-sec', 'gu-cv-flags', 'gu-cv-next', 'gu-cv-footer'].map((c) => h.indexOf(c));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe('a composed table that is wide enough to stack', () => {
  const table = (cols: string[]): BoundBlock => ({ k: 'table', cols, rows: [{ cells: cols.map((c, i) => (i === 0 ? { text: 'Alder Ltd', node: 'c:A' } : `${c} value`)) }], note: null });

  it('more than 2 columns: the table is marked is-wide, keeps its table roles, and every cell names its column for the stacked form', () => {
    const h = html(<ComposedView view={view([table(['Who', 'Stake', 'Test'])])} />);
    expect(h).toMatch(/<table class="gu-cv-table is-wide" role="table"/);
    expect(h).toMatch(/<td role="cell" data-label="Who">/);
    expect(h).toMatch(/<td role="cell" data-label="Test">/);
    expect((h.match(/role="columnheader"/g) ?? []).length).toBe(3);
    expect(h).toMatch(/<tr role="row">/);
  });

  it('2 columns or fewer: the plain table, as before', () => {
    const h = html(<ComposedView view={view([table(['Who', 'Stake'])])} />);
    expect(h).toContain('<table class="gu-cv-table">');
    expect(h).not.toContain('is-wide');
    expect(h).not.toContain('data-label');
  });
});

describe('a card names its language and never sets a direction', () => {
  it('lang fr sets the language only; no lang sets neither', () => {
    const fr = html(<ComposedView view={view([], { lang: 'fr' })} />);
    expect(fr).toMatch(/<section[^>]*lang="fr"/);
    expect(fr).not.toContain('dir=');
    const none = html(<ComposedView view={view([])} />);
    expect(none).not.toMatch(/<section[^>]*(lang|dir)=/);
  });
});

// ---- OWNER-1041 pass 2: the bar chart part (design sec 7.6). The page builds every word and figure; the view only draws them. ----
const bar = (label: string, value: number, text = String(value), over: Partial<BarItem> = {}): BarItem => ({ label, value, text, aria: `${label}: ${text} companies`, others: false, lit: { nodes: [`c:${label}`], edges: [] }, ...over });
/** The demo's chart C01 (reports/U2-CHART-QUESTIONS.json, Relate CLI rows): counts of companies by owner country, the last 9 places folded into Others. */
const C01: Bars = {
  k: 'bars', title: 'Companies held from outside the UK, by country', mode: 'count', scope: 'A company held from two places counts in each. 17 companies have an owner whose country is not stated.',
  bars: [bar('United States', 42), bar('Germany', 7), bar('Luxembourg', 7), bar('Cayman Islands', 5), bar('Switzerland', 5), bar('British Virgin Islands', 3), bar('Netherlands', 3), bar('United Arab Emirates', 3),
    bar('Others (9 places)', 13, '13', { others: true, lit: { nodes: ['c:X1', 'c:X2'], edges: [] } })],
};
const widthOf = (h: string, label: string): number => {
  const li = h.slice(h.indexOf(label));
  return Number(/class="gu-cv-fill[^"]*" style="width:([\d.]+)%/.exec(li)![1]);
};

describe('bars: one bar per group, drawn from the figures the page built', () => {
  it('a caption, an ordered list with one row per bar in the order given, and the scope line last', () => {
    const h = html(<BarsView b={C01} />);
    expect(h).toMatch(/^<figure class="gu-cv-block gu-cv-bars[^"]*" data-part="bars" data-mode="count">/);
    expect(h).toMatch(/<figcaption class="gu-cv-bars-cap">Companies held from outside the UK, by country<\/figcaption>/);
    expect((h.match(/<li /g) ?? []).length).toBe(9);
    expect(h.indexOf('United States')).toBeLessThan(h.indexOf('Germany'));
    expect(h.indexOf('Cayman Islands')).toBeLessThan(h.indexOf('Others (9 places)'));
    expect(h.lastIndexOf('gu-cv-scope')).toBeGreaterThan(h.lastIndexOf('</ol>'));
    expect(h).toContain('17 companies have an owner whose country is not stated.');
  });

  it('prints the page\'s own figure text and never formats a number: "95.3%" stays "95.3%", 1234 stays "1,234"', () => {
    const share: Bars = { k: 'bars', title: 'Companies by filed status', mode: 'share', scope: 'Shares of 488 companies.', bars: [bar('Active', 465, '95.3%'), bar('Liquidation', 14, '2.9%'), bar('Dissolved', 9, '1.8%')] };
    const h = html(<BarsView b={share} />);
    expect(h).toContain('data-mode="share"');
    for (const t of ['95.3%', '2.9%', '1.8%']) expect(h).toMatch(new RegExp(`<span class="gu-cv-bars-fig">${t.replace('.', '\\.')}</span>`));
    expect(h).not.toContain('465<'); // the value only sets the width
    const big = html(<BarsView b={{ ...C01, bars: [bar('Active', 1234, '1,234'), bar('Dissolved', 3)] }} />);
    expect(big).toContain('<span class="gu-cv-bars-fig">1,234</span>');
  });

  it('the scale starts at zero: the longest bar is the whole track and every other is its share of it, Others included, never a cut axis', () => {
    const h = html(<BarsView b={C01} />);
    expect(widthOf(h, 'United States')).toBe(100); // 42 of 42
    expect(widthOf(h, 'Germany')).toBeCloseTo((7 / 42) * 100, 1);
    expect(widthOf(h, 'British Virgin Islands')).toBeCloseTo((3 / 42) * 100, 1);
    expect(widthOf(h, 'Others (9 places)')).toBeCloseTo((13 / 42) * 100, 1);
    // Others is the longest here, so it sets the scale for every bar, not only for itself
    const others: Bars = { ...C01, bars: [bar('A', 5), bar('Others (3 places)', 20, '20', { others: true })] };
    const o = html(<BarsView b={others} />);
    expect(widthOf(o, 'Others (3 places)')).toBe(100);
    expect(widthOf(o, '>A<')).toBe(25);
    // a minimum is not a cut: a small value is still drawn from zero (its true width is at least 3 px by the stylesheet)
    const tiny = html(<BarsView b={{ ...C01, bars: [bar('Big', 1000), bar('Small', 1)] }} />);
    expect(widthOf(tiny, 'Small')).toBeCloseTo(0.1, 1);
  });

  it('a bar of no length draws no fill at all, and a value that is not a number is a bar of no length', () => {
    const h = html(<BarsView b={{ ...C01, bars: [bar('Some', 4), bar('None', 0, '0'), bar('Odd', Number.NaN, '?')] }} />);
    expect((h.match(/class="gu-cv-fill/g) ?? []).length).toBe(1);
    expect(h).toContain('None');
  });

  it('the Others bar is marked and only it: the class that gives it the soft fill and the 1.5 px outline', () => {
    const h = html(<BarsView b={C01} />);
    expect((h.match(/is-others/g) ?? []).length).toBe(2); // its row and its fill
    expect(h).toMatch(/<li class="gu-cv-bars-row is-others"[^>]*aria-label="Others \(9 places\): 13 companies"/);
    expect(h).toMatch(/<li class="gu-cv-bars-row"[^>]*aria-label="United States: 42 companies"/);
    expect(h).toMatch(/class="gu-cv-fill is-others"/);
  });

  it('every row carries the page\'s whole line as its accessible name, the track is hidden from assistive tech, and the label is isolated', () => {
    const h = html(<BarsView b={C01} />);
    expect((h.match(/<li [^>]*aria-label="[^"]+"/g) ?? []).length).toBe(9);
    expect(h).toContain('aria-label="United States: 42 companies"');
    expect((h.match(/class="gu-cv-bars-track" aria-hidden="true"/g) ?? []).length).toBe(9);
    expect(h).toContain('<bdi>United States</bdi>');
  });

  it('a row with companies to light is a graph target; a row with no lit nodes is not a button', () => {
    const mixed: Bars = { ...C01, bars: [bar('United States', 42), bar('Nowhere', 7, '7', { lit: null }), bar('Empty', 5, '5', { lit: { nodes: [], edges: [] } })] };
    const h = html(<BarsView b={mixed} />);
    expect((h.match(/<button/g) ?? []).length).toBe(1);
    expect(h).toMatch(/<button[^>]*>[\s\S]*United States/);
    expect(h).toMatch(/<div class="gu-cv-bars-hit is-plain"[^>]*>[\s\S]*Nowhere/);
    expect(h).toMatch(/<div class="gu-cv-bars-hit is-plain"[^>]*>[\s\S]*Empty/);
  });

  it('hover lights the group on the graph, leave lets go, and a click shows it (the same hub calls as a list row)', async () => {
    const restore = installDom();
    try {
      const calls: string[] = [];
      const hub = { show: (r: unknown) => calls.push(`show ${JSON.stringify(r)}`), hover: (a: unknown) => calls.push(`hover ${a === null ? 'null' : JSON.stringify(a)}`) };
      const value = { hub, tools: [], lookup: { nodes: new Map(), edges: new Map() }, relate: null, recorded: false, onAsk: null } as unknown as GenUiContextValue;
      const root = await mount(<GenUiContext.Provider value={value}><BarsView b={C01} /></GenUiContext.Provider>);
      const first = root.byTag('button')[0]!;
      first.hover();
      first.click();
      first.unhover();
      expect(calls).toEqual([
        'hover {"do":"highlight","nodes":["c:United States"],"edges":[]}',
        'show {"nodes":["c:United States"],"edges":[]}',
        'hover null',
      ]);
    } finally {
      restore();
    }
  });

  it('3 bars or fewer get the thicker track (is-few); 4 or more do not', () => {
    expect(html(<BarsView b={{ ...C01, bars: C01.bars.slice(0, 3) }} />)).toMatch(/class="gu-cv-block gu-cv-bars is-few"/);
    expect(html(<BarsView b={{ ...C01, bars: C01.bars.slice(0, 4) }} />)).not.toContain('is-few');
  });

  it('every string is text: a country named like markup is not markup', () => {
    const h = html(<BarsView b={{ ...C01, bars: [bar('<img src=x onerror=alert(1)>', 3), bar('Peru', 2)] }} />);
    expect(h).not.toContain('<img');
    expect(h).toContain('&lt;img');
  });

  it('nothing to draw draws nothing: no bars, or every bar of no length', () => {
    expect(html(<BarsView b={{ ...C01, bars: [] }} />)).toBe('');
    expect(html(<BarsView b={{ ...C01, bars: [bar('A', 0, '0'), bar('B', 0, '0')] }} />)).toBe('');
  });

  it('the composed view draws a bars block (it was a silent null before pass 2), loose or inside a numbered section', () => {
    const loose = html(<ComposedView view={view([C01])} />);
    expect(loose).toContain('data-part="bars"');
    expect(loose).toContain('Others (9 places)');
    const sec = html(<ComposedView view={view([{ k: 'section', title: 'By country' }, C01, { k: 'section', title: 'By status' }, { k: 'stat', text: '488', label: 'Companies', scope: '' }])} />);
    expect(sec).toMatch(/<section class="gu-cv-sec"[^>]*>[\s\S]*data-part="bars"/);
  });
});
