import { describe, expect, it } from 'vitest';
import { FALLBACK_THEME, readTheme, withAlpha } from './theme';
import { contrast, DARK, deltaE, deuteranopia, LIGHT, parseHex } from './testing/contrast';
import { KIND_LOOK, NODE_KINDS } from './kinds';
import { BIG_VIEW, HOVER_LINK_WIDTH, NO_HOVER, RING_MODE, edgeAttrs, hoverDimFor, kindOf, nodeAttrs, nodeRadius, type HoverState } from './visuals';

const T = FALLBACK_THEME;
const normal = { mark: 'normal', glow: null } as const;
const dim = { mark: 'dim', glow: null } as const;
const lit = { mark: 'lit', glow: 0 } as const;
const co = { text: 'Brindle Mill Foods Ltd', label: 'Company' } as const;
const opts = {};

describe('graph theme tokens', () => {
  it('reads graph tokens and falls back for a missing one', () => {
    const t = readTheme((n) => ({ '--node': ' #111111 ', '--link-width': '1.5px' } as Record<string, string>)[n] ?? '');
    expect(t.node).toBe('#111111');
    expect(t.linkWidth).toBeCloseTo(1.5);
    expect(t.chain).toBe(FALLBACK_THEME.chain);
    // the colours of the company and holding kinds come from their own tokens
    const k = readTheme((n) => ({ '--node-company': '#123456', '--node-holding': '#654321' } as Record<string, string>)[n] ?? '');
    expect([k.nodeCompany, k.nodeHolding]).toEqual(['#123456', '#654321']);
    expect(readTheme(() => '').nodeHolding).toBe(FALLBACK_THEME.nodeHolding);
  });
  it('makes rgba from hex and leaves other colours alone', () => {
    expect(withAlpha('#9247cc', 0.5)).toBe('rgba(146, 71, 204, 0.5)');
    expect(withAlpha('#fff', 1)).toBe('rgba(255, 255, 255, 1)');
    expect(withAlpha('Highlight', 0.5)).toBe('Highlight');
  });
});

// Owner ruling A item 4 (ask #369): the three kinds' colours pass contrast on the stage in light and in dark, and stay apart for a viewer with
// deuteranopia (each also has its own shape inside the circle, so colour is never the only cue).
describe('the colours of the three node kinds', () => {
  const themes = [['light', LIGHT()], ['dark', DARK()]] as const;
  it('every kind\'s colour is 3 to 1 or more on the stage (--well) and on the page ground, in light and in dark', () => {
    for (const [name, t] of themes) {
      for (const k of NODE_KINDS) {
        const c = parseHex(t[KIND_LOOK[k].token]!);
        for (const bg of ['--well', '--ground']) {
          const r = contrast(c, parseHex(t[bg]!));
          console.log(`${name} ${k} ${t[KIND_LOOK[k].token]} on ${bg}: ${r.toFixed(2)}`);
          expect(r, `${name} ${k} on ${bg}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
  it('under a deuteranopia filter the three kinds stay distinct colours (CIE76 difference of 20 or more), and each stays apart from the chain', () => {
    for (const [name, t] of themes) {
      const seen = NODE_KINDS.map((k) => [k, deuteranopia(parseHex(t[KIND_LOOK[k].token]!))] as const);
      for (let i = 0; i < seen.length; i++) {
        for (let j = i + 1; j < seen.length; j++) {
          const d = deltaE(seen[i]![1], seen[j]![1]);
          console.log(`${name} deuteranopia ${seen[i]![0]} vs ${seen[j]![0]}: ${d.toFixed(1)}`);
          expect(d, `${name} ${seen[i]![0]} vs ${seen[j]![0]}`).toBeGreaterThanOrEqual(20);
        }
        // lit nodes preserve their type colour; the glow is the answer cue
        const chain = deltaE(seen[i]![1], deuteranopia(parseHex(t['--live-strong']!)));
        console.log(`${name} deuteranopia ${seen[i]![0]} vs the chain: ${chain.toFixed(1)}`);
        expect(chain, `${name} ${seen[i]![0]} vs the chain`).toBeGreaterThanOrEqual(15);
      }
    }
  });
  it('the fallback theme carries the light colours of the three kinds', () => {
    const t = LIGHT();
    expect([T.node, T.nodeCompany, T.nodeHolding]).toEqual(NODE_KINDS.map((k) => t[KIND_LOOK[k].token]));
  });
});

describe('what a node and an edge look like', () => {
  // owner ruling A item 2 (ask #369): every node round; Person a solid circle, Company a ring with an empty centre, Holding a ring with a centre
  // dot; each kind in its own colour as well, never by colour alone
  it('person is a solid disc, company a ring with an empty centre, holding a ring with a centre dot, each in its own colour', () => {
    expect(RING_MODE).toEqual({ person: 0, company: 1, holding: 2 });
    expect(kindOf('Person')).toBe('person');
    const p = nodeAttrs({ text: 'Jane D.', label: 'Person' }, 1, normal, NO_HOVER, 'p:1', T, opts);
    const c = nodeAttrs(co, 1, normal, NO_HOVER, 'c:1', T, { kind: 'company' });
    const h = nodeAttrs({ text: 'Tamarisk', label: 'Entity' }, 1, normal, NO_HOVER, 'e:1', T, { kind: 'holding' });
    expect([p.ring, c.ring, h.ring]).toEqual([0, 1, 2]);
    expect([p.color, c.color, h.color]).toEqual([T.node, T.nodeCompany, T.nodeHolding]);
    expect(new Set([T.node, T.nodeCompany, T.nodeHolding]).size).toBe(3);
    // the empty centre (and the gap round the dot) is the stage colour, so a link's end never shows inside the ring
    for (const a of [p, c, h]) expect(a.hole).toBe(T.well);
    // with no kind given a node takes the kind its label allows: a person, or a company (never a holding, which needs its links)
    expect(nodeAttrs({ text: 'Tamarisk', label: 'Entity' }, 1, normal, NO_HOVER, 'e:1', T, opts).ring).toBe(1);
    expect(nodeAttrs(co, 1, normal, NO_HOVER, 'c:1', T, opts).ring).toBe(1);
    // a lit node keeps its kind colour and shape; the halo indicates answer membership
    expect(nodeAttrs(co, 1, lit, NO_HOVER, 'c:1', T, { kind: 'holding' })).toMatchObject({ color: T.nodeHolding, ring: 2, halo: 'visible' });
    expect(nodeAttrs(co, 1, dim, NO_HOVER, 'c:1', T, { kind: 'company' })).toMatchObject({ color: T.nodeDim, ring: 1 });
  });
  // ORBIT RULING 28 Nov item 1 (owner D-62 point 2: the other nodes looked too small): an answer's lit node is shown by its halo ring, not
  // by size; a hovered node grows half a pixel at most (on the earlier build: both 1.5 px over the rest).
  it('a lit node is drawn at its own size (its cue is the halo ring) and a hovered one at most 0.5 px bigger', () => {
    const plain = nodeAttrs(co, 2, normal, NO_HOVER, 'c:1', T, opts);
    expect(nodeAttrs(co, 2, lit, NO_HOVER, 'c:1', T, opts).size).toBe(plain.size);
    const hover: HoverState = { node: 'c:1', near: new Set(), nearEdges: new Set() };
    expect(nodeAttrs(co, 2, normal, hover, 'c:1', T, opts).size - plain.size).toBeLessThanOrEqual(0.5);
  });
  it('hubs are bigger and size is capped', () => {
    expect(nodeRadius('company', 40)).toBeGreaterThan(nodeRadius('company', 1));
    expect(nodeRadius('company', 100000)).toBeLessThanOrEqual(12);
    expect(nodeRadius('person', 1)).toBeLessThan(nodeRadius('company', 1));
  });
  it('a lit node keeps its type colour, gets a halo and is never dimmed; a dim node is faded', () => {
    const a = nodeAttrs(co, 2, lit, NO_HOVER, 'c:1', T, opts);
    expect(a.color).toBe(T.nodeCompany);
    expect(a.halo).toBe('visible');
    expect(a.opacity).toBe(1);
    expect(a.labelVisibility).toBe('auto'); // OWNER-981: lit is a ring, never a name
    const d = nodeAttrs(co, 2, dim, NO_HOVER, 'c:2', T, opts);
    expect(d.color).toBe(T.nodeDim);
    expect(d.opacity).toBeLessThan(0.5);
    expect(d.halo).toBe('hidden');
  });

  it('a lit node uses a thin solid answer ring with no halo fill or blur (#427)', () => {
    expect(nodeAttrs(co, 2, lit, NO_HOVER, 'c:1', T, opts)).toMatchObject({
      halo: 'visible', haloBorder: T.chain, haloBorderWidth: 2,
    });
  });
  it('a glow node that is not highlighted still counts as lit (it is in the ranked list)', () => {
    expect(nodeAttrs(co, 1, { mark: 'normal', glow: 2 }, NO_HOVER, 'c:3', T, opts).halo).toBe('visible');
  });
  it('hover dims context nodes and uses a quieter opaque stroke for context links', () => {
    const hover: HoverState = { node: 'c:1', near: new Set(['c:2']), nearEdges: new Set(['r:1']) };
    expect(nodeAttrs(co, 1, normal, hover, 'c:1', T, opts).opacity).toBe(1);
    expect(nodeAttrs(co, 1, normal, hover, 'c:2', T, opts).opacity).toBe(1);
    expect(nodeAttrs(co, 1, normal, hover, 'c:9', T, opts).opacity).toBeLessThan(0.5);
    expect(edgeAttrs({ text: null }, { mark: 'normal', order: null }, hover, 'r:1', T).color).toBe(T.linkHover);
    expect(edgeAttrs({ text: null }, { mark: 'normal', order: null }, hover, 'r:9', T)).toMatchObject({
      color: T.linkDim, size: T.linkWidth * 0.9,
    });
  });
  // EXPLORE-1K-LABELS (owner, item 2a): at 1k a hover no longer dims the whole picture. The hovered node and its links stand out;
  // every other node keeps at least 85% of its strength. The strong dim stays in Focus and in views under BIG_VIEW nodes.
  it('the hover regime goes by node count: strong in Focus and under 150 nodes, none in a big view (owner #874 flaw A: the soft fade flickered every node)', () => {
    expect(BIG_VIEW).toBe(150);
    expect(hoverDimFor(11, true)).toBe('strong');
    expect(hoverDimFor(149, false)).toBe('strong');
    expect(hoverDimFor(300, true)).toBe('strong'); // Focus keeps the strong dim at any size
    expect(hoverDimFor(150, false)).toBe('none');
    expect(hoverDimFor(1000, false)).toBe('none');
    expect(hoverDimFor(1201, false)).toBe('none');
  });
  it('a big view\'s hover leaves every other node and link as it was; the hovered node and its links stand out', () => {
    const hover: HoverState = { node: 'c:1', near: new Set(['c:2']), nearEdges: new Set(['r:1']) };
    const none = { ...opts, hoverDim: 'none' as const };
    const other = nodeAttrs(co, 1, normal, hover, 'c:9', T, none);
    expect(other).toEqual(nodeAttrs(co, 1, normal, NO_HOVER, 'c:9', T, none));
    const hovered = nodeAttrs(co, 1, normal, hover, 'c:1', T, none);
    expect(hovered.size).toBeGreaterThan(other.size);
    expect(hovered.zIndex).toBeGreaterThan(other.zIndex);
    const near = edgeAttrs({ text: null }, { mark: 'normal', order: null }, hover, 'r:1', T, 'none');
    const far = edgeAttrs({ text: null }, { mark: 'normal', order: null }, hover, 'r:9', T, 'none');
    expect(near.size).toBeGreaterThan(far.size);
    expect(far).toEqual(edgeAttrs({ text: null }, { mark: 'normal', order: null }, NO_HOVER, 'r:9', T, 'none'));
    // the answer's own dim is not a hover dim: it stays as strong as before in every regime
    expect(nodeAttrs(co, 1, dim, hover, 'c:9', T, none).opacity).toBeLessThan(0.5);
  });
  // EXPLORE-1K-LABELS-2: the accent and the width identify a hovered node's incident links.
  it('big view hover: the hovered node\'s own links take the accent colour and a wider line; the other links keep their own colour and width', () => {
    const hover: HoverState = { node: 'c:1', near: new Set(['c:2']), nearEdges: new Set(['r:1']) };
    const near = edgeAttrs({ text: null }, { mark: 'normal', order: null }, hover, 'r:1', T, 'none');
    const far = edgeAttrs({ text: null }, { mark: 'normal', order: null }, hover, 'r:9', T, 'none');
    expect(near.color).toBe(T.linkHover);
    expect(near.size).toBe(HOVER_LINK_WIDTH);
    expect(HOVER_LINK_WIDTH).toBeGreaterThan(T.linkWidth);
    expect(HOVER_LINK_WIDTH).toBeGreaterThanOrEqual(2 * T.linkWidth - 0.2);
    expect(far.color).toBe(T.link);
    expect(far.size).toBe(T.linkWidth);
    expect(edgeAttrs({ text: null }, { mark: 'normal', order: null }, hover, 'r:1', T, 'strong').color).toBe(T.linkHover);
  });
  it.each([['light', LIGHT()], ['dark', DARK()]] as const)('%s: all visible link states meet 3:1 and hover stands apart', (_mode, tokens) => {
    const theme = readTheme((name) => tokens[name] ?? '');
    const hover: HoverState = { node: 'c:1', near: new Set(['c:2']), nearEdges: new Set(['r:1']) };
    const link = (mark: 'normal' | 'dim' | 'lit', hovered = NO_HOVER, id = 'r:1') =>
      edgeAttrs({ text: null }, { mark, order: null }, hovered, id, theme);
    const states = {
      resting: link('normal'), context: link('dim'), answer: link('lit'),
      accent: link('normal', hover), away: link('normal', hover, 'r:9'),
    };
    for (const bg of [theme.well, theme.ground]) {
      const background = parseHex(bg);
      const pixel = ({ color }: ReturnType<typeof link>) => parseHex(color);
      for (const [state, style] of Object.entries(states)) {
        expect(style.color, `${state} stroke is opaque`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(contrast(pixel(style), background), `${state} on ${bg}`).toBeGreaterThanOrEqual(3);
      }
      expect(contrast(pixel(states.accent), background)).toBeGreaterThanOrEqual(4.5);
      for (const resting of [states.resting, states.context]) {
        expect(contrast(pixel(states.accent), pixel(resting)), 'hover against resting or context links').toBeGreaterThanOrEqual(3);
      }
    }
  });
  it('no hover dim above the live limit: only the pointer\'s neighbourhood changes', () => {
    const hover: HoverState = { node: 'c:1', near: new Set(['c:2']), nearEdges: new Set(['r:1']) };
    expect(nodeAttrs(co, 1, normal, hover, 'c:9', T, { ...opts, hoverDim: 'none' }).opacity).toBe(1);
    expect(edgeAttrs({ text: null }, { mark: 'normal', order: null }, hover, 'r:9', T, 'none').color).toBe(T.link);
  });
  // owner ruling A item 1: no node text at rest; names come only past the zoom threshold (the renderer decides that, for 'auto'), and a hover
  // shows the one name at any zoom. A hub, a neighbour of the hovered node or a Focus view asks for no name of its own any more.
  // OWNER-981 (owner #981, #982): highlighting never forces a name. 135 lit companies drew 135 names in one pile. Only the node the pointer is on
  // is named at any zoom; a lit node, the asked (ringed) company, a hub or a neighbour of the hovered node waits for the zoom like any other.
  it('only the hovered node forces its name; a lit node, the asked company, a hub and the hovered node\'s neighbours wait for the zoom', () => {
    const hover: HoverState = { node: 'c:1', near: new Set(['c:2']), nearEdges: new Set(['r:1']) };
    expect(nodeAttrs(co, 1, normal, NO_HOVER, 'c:1', T, opts).labelVisibility).toBe('auto');
    expect(nodeAttrs(co, 60, normal, NO_HOVER, 'c:1', T, opts).labelVisibility).toBe('auto');
    expect(nodeAttrs(co, 1, normal, hover, 'c:2', T, opts).labelVisibility).toBe('auto');
    expect(nodeAttrs(co, 1, normal, hover, 'c:1', T, opts).labelVisibility).toBe('visible');
    expect(nodeAttrs(co, 1, lit, NO_HOVER, 'c:5', T, opts).labelVisibility).toBe('auto');
    expect(nodeAttrs(co, 1, { mark: 'normal', glow: 2 }, NO_HOVER, 'c:5', T, opts).labelVisibility).toBe('auto');
    expect(nodeAttrs(co, 1, normal, NO_HOVER, 'c:6', T, { asked: true }).labelVisibility).toBe('auto');
    expect(nodeAttrs(co, 1, lit, NO_HOVER, 'c:6', T, { asked: true }).labelVisibility).toBe('auto');
    // the pointer on a lit node still names it
    const onLit: HoverState = { node: 'c:5', near: new Set(), nearEdges: new Set() };
    expect(nodeAttrs(co, 1, lit, onLit, 'c:5', T, opts).labelVisibility).toBe('visible');
  });
  it('lighting a node changes its look (ring, colour) and not its name: every look field but the label decision is what it was', () => {
    const a = nodeAttrs(co, 1, lit, NO_HOVER, 'c:5', T, opts);
    expect([a.halo, a.haloBorderWidth, a.color, a.opacity, a.zIndex]).toEqual(['visible', 2, T.nodeCompany, 1, 3]);
    const asked = nodeAttrs(co, 1, normal, NO_HOVER, 'c:6', T, { asked: true });
    expect([asked.halo, asked.haloBorderWidth, asked.opacity]).toEqual(['visible', 2, 1]);
  });
  it('a lit edge is thicker, in the chain colour, on top, with its band wording; a plain edge is thin and silent', () => {
    const l = edgeAttrs({ text: '75 percent or more' }, { mark: 'lit', order: 0 }, NO_HOVER, 'r:1', T);
    expect(l.size).toBeGreaterThan(T.linkWidth);
    expect(l.color).toBe(T.chain);
    expect(l.depth).toBe('topEdges');
    expect(l.label).toBe('75 percent or more');
    const p = edgeAttrs({ text: '75 percent or more' }, { mark: 'normal', order: null }, NO_HOVER, 'r:2', T);
    expect(p.size).toBe(T.linkWidth);
    expect(p.label).toBe('');
    expect(p.labelVisibility).toBe('hidden');
  });
});
