// E7: hover shows a small popover beside the node, a click pins a card with that node's information; no "selected" strip. The card lives
// in the graph's own strings; a person shows the first name and initial, nationality and residence and nothing else.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import type { NodeChip } from '../contracts/ui';
import { privacyLeaks, textOf, voiceViolations } from '../pages/testkit';
import { nodeLine } from '../pages/explore/personLine';
import { CARD_GAP, CARD_PAD, NODE_CLEAR, NodeCard, cardLines, nextPinned, placeCard, placeInStage, stageBoxOf } from './NodeCard';
import { GraphPanelView, type GraphPanelViewProps } from './GraphPanel';
import { kindName, kindNames } from './kindName';
import { KIND_LOOK, nodeKinds } from './kinds';
import { indexGraph } from './logic';
import { G, SAMPLE_STRINGS } from './strings';
import { listHtml, listRowOf } from './fallback';
import { computeState } from './graphState';

const data = graph as unknown as GraphData;
const ix = indexGraph(data);
const company = data.nodes.find((n) => n.id === 'c:ZZ000501')!;
const person = data.nodes.find((n) => n.id === 'p:P501')!;
const html = (node: NodeChip, variant: 'hover' | 'pinned', controllers: number | null = null) => renderToString(<NodeCard node={node} variant={variant} controllers={controllers} anchorOf={() => null} />);

describe('the hover popover', () => {
  it('is one line: the name and what it is, in a tooltip that never takes the pointer or the tab key', () => {
    const h = html(company, 'hover');
    expect(h).toContain('role="tooltip"');
    expect(textOf(h)).toBe('Brindle Mill Foods Ltd, company');
    expect(h).not.toMatch(/<button|tabindex/);
    expect(textOf(html(person, 'hover'))).toBe(`${person.text}, person`);
    const entity = { id: 'e:E501', label: 'Entity' as const, text: 'Acme Holdings SA', sub: 'Entity, Jersey', badge: null };
    // OWNER-1027: an entity is an entity, held or not (it adds "holding" to its card line, never "Company"); a company that holds shares is a holding
    expect(textOf(html(entity, 'hover'))).toBe('Acme Holdings SA, entity');
    expect(textOf(renderToString(<NodeCard node={entity} kind="holding" variant="hover" anchorOf={() => null} />))).toBe('Acme Holdings SA, entity');
    expect(textOf(renderToString(<NodeCard node={company} kind="holding" variant="hover" anchorOf={() => null} />))).toBe('Brindle Mill Foods Ltd, holding');
  });
});

describe('the kind in words (owner ruling A item 3, OWNER-1027): Person, Company, Holding or Entity, on the card and in the tooltip, from the links of the data', () => {
  const kinds = nodeKinds(data);
  it('every node of the fixture data: the pinned card names its kind as kindName does (the legend word for a person or company), and the tooltip says its head in lower case', () => {
    let holdings = 0, entities = 0;
    const kindLine = (html: string) => /<p class="node-card-kind">([^<]*)<\/p>/.exec(html)?.[1];
    for (const n of data.nodes) {
      const k = kinds.get(n.id)!;
      if (k === 'holding') holdings++;
      const pinned = renderToString(<NodeCard node={n} kind={k} variant="pinned" controllers={null} anchorOf={() => null} />);
      const hover = textOf(renderToString(<NodeCard node={n} kind={k} variant="hover" anchorOf={() => null} />));
      if (n.label === 'Entity') {
        // an entity is an Entity with its jurisdiction, and "holding" when it holds shares; never a Company
        expect(kindLine(pinned), n.id).toBe(kindName(n, { holds: k === 'holding' }).text);
        expect(kindLine(pinned), n.id).toMatch(/^Entity\b/);
        expect(hover, n.id).toBe(`${n.text}, entity`);
        entities++;
      } else {
        expect(pinned, n.id).toContain(`<p class="node-card-kind">${KIND_LOOK[k].word}</p>`);
        expect(hover, n.id).toBe(`${n.text}, ${KIND_LOOK[k].word.toLowerCase()}`);
      }
    }
    expect(holdings).toBeGreaterThan(0);
    expect(entities).toBeGreaterThan(0);
  });
  it('a holding company keeps its number and controllers on the card; only the kind line changes', () => {
    const t = textOf(renderToString(<NodeCard node={company} kind="holding" variant="pinned" controllers={2} anchorOf={() => null} />));
    expect(t).toContain('Holding');
    expect(t).toContain(`${G.numberLabel} ${company.sub}`);
    expect(t).toContain(`${G.controllersLabel} 2`);
    expect(cardLines(company, 2, 'holding').kind).toBe('Holding');
    expect(cardLines(person, null).kind).toBe('Person');
  });
});

describe('the panel passes each node its kind (GraphPanel kinds to both cards, LABELS-3)', () => {
  // the fixture's entity holds shares in a company, so it is a holding; a second entity with no link at all holds nothing
  const bare = { id: 'e:E502', label: 'Entity' as const, text: 'Bare Quay Limited', sub: 'Entity, Jersey', badge: null };
  const world = { nodes: [...data.nodes, bare], edges: data.edges } as unknown as GraphData;
  const kinds = nodeKinds(world);
  const holding = data.nodes.find((n) => n.id === 'e:E501')!;
  const base: GraphPanelViewProps = {
    stageRef: undefined, panelRef: undefined, view: null, counts: { loaded: { nodes: 9, edges: 9 }, shown: { nodes: 9, edges: 9 }, step: 'focus' }, reduced: true,
    notice: '', summary: undefined, hoverNode: null, pinnedNode: null, kinds, controllers: null, fromKeyboard: false, docked: false,
    anchorOf: () => () => null, onClose() {}, onKeyDown() {},
  };
  const panel = (over: Partial<GraphPanelViewProps>) => renderToString(<GraphPanelView {...base} {...over} />);
  const kindLine = (html: string) => /<p class="node-card-kind">([^<]*)<\/p>/.exec(html)?.[1];

  it('a holding entity reads "entity" on the hover tooltip and "Entity, Jersey · holding" on the pinned card; a holding company reads "holding" and "Holding"', () => {
    expect(kinds.get(holding.id)).toBe('holding');
    expect(textOf(panel({ hoverNode: holding }))).toBe(`${holding.text}, entity`);
    expect(kindLine(panel({ pinnedNode: holding }))).toBe('Entity, Jersey · holding');
    expect(textOf(panel({ hoverNode: company, kinds: new Map([[company.id, 'holding' as const]]) }))).toBe(`${company.text}, holding`);
    expect(kindLine(panel({ pinnedNode: company, kinds: new Map([[company.id, 'holding' as const]]) }))).toBe('Holding');
  });

  it('an entity that holds nothing reads "entity" on the hover tooltip and "Entity, Jersey" on the pinned card, never Company (OWNER-1027)', () => {
    expect(kinds.get(bare.id)).toBe('company'); // the circle is a company's ring; the words are not
    expect(textOf(panel({ hoverNode: bare }))).toBe('Bare Quay Limited, entity');
    expect(kindLine(panel({ pinnedNode: bare }))).toBe('Entity, Jersey');
    expect(panel({ pinnedNode: bare })).not.toContain('Company');
  });

  it('both cards at once each carry their own node\'s kind', () => {
    const html = panel({ hoverNode: bare, pinnedNode: holding });
    expect(html).toContain('Bare Quay Limited, entity');
    expect(kindLine(html)).toBe('Entity, Jersey · holding');
  });

  it('the names the page works out (kindNames) reach both cards: an officer entity says so on the card and the tip', () => {
    const officer = { ...bare, id: 'e:E503', text: 'Quill Nominees Limited' };
    const links = [...data.edges, { id: 'o:E503', type: 'OFFICER_OF' as const, src: officer.id, dst: 'c:ZZ000501', lo: null, hi: null, text: null }];
    const served = { nodes: [...data.nodes, officer], edges: links } as unknown as GraphData;
    const names = kindNames(served);
    const props = { names, kinds: nodeKinds(served) };
    expect(kindLine(panel({ ...props, pinnedNode: officer }))).toBe('Entity, Jersey · corporate officer');
    expect(textOf(panel({ ...props, hoverNode: officer }))).toBe('Quill Nominees Limited, entity');
  });
});

describe('the pinned card', () => {
  it('is a named group with a Close button; a company shows its name and its number as the data has it', () => {
    const h = html(company, 'pinned', 2);
    expect(h).toMatch(/role="group"/);
    expect(h).toContain('aria-label="Details of Brindle Mill Foods Ltd"');
    expect(h).toMatch(/<button[^>]*aria-label="Close"/);
    const t = textOf(h);
    expect(t).toContain('Company');
    expect(t).toContain('Brindle Mill Foods Ltd');
    expect(t).toContain(`${G.numberLabel} ${company.sub}`);
    expect(t).toContain(`${G.controllersLabel} 2`);
  });

  it('controllers are shown only when the data has some: none, or no count, shows no line', () => {
    expect(textOf(html(company, 'pinned', 0))).not.toContain(G.controllersLabel);
    expect(textOf(html(company, 'pinned', null))).not.toContain(G.controllersLabel);
    // from the loaded graph: the controlling links into the company
    expect((ix.inControls.get('c:ZZ000501') ?? []).length).toBeGreaterThan(0);
    expect((ix.inControls.get('c:ZZ000503') ?? []).length).toBe(1);
  });

  it('a company without a number shows no number line, never a guess', () => {
    expect(cardLines({ label: 'Company', text: 'No Number Ltd', sub: null }, null).rows).toEqual([]);
    expect(cardLines({ label: 'Company', text: 'No Number Ltd', sub: '  ' }, 3).rows).toEqual([{ key: G.controllersLabel, value: '3' }]);
  });

  it('a person reads as first name and initial, nationality, residence, from personLine.nodeLine; nothing else', () => {
    const t = textOf(html(person, 'pinned'));
    expect(cardLines(person, null).title).toBe(nodeLine(person));
    expect(t).toContain(nodeLine(person));
    expect(t).toBe(`Person ${nodeLine(person)} Close`.replace(' Close', ''));
  });

  it('fictional persons rule: no birth, title, middle name or officer id ever reaches the card, even if the chip carries them', () => {
    const leaky = { ...person, birth: '1980-01', dob: '1980-01-02', title: 'Mrs', middle_name: 'Quentin', officer_id: 'AbCdEfGhIjKlMnOpQrStUvWxYz0', officer_path: '/officers/AbC/appointments' } as unknown as NodeChip;
    const t = textOf(html(leaky, 'pinned', null));
    expect(privacyLeaks({ t })).toEqual([]);
    expect(t).not.toMatch(/\b(born|birth|dob|middle name|Mrs|Quentin|1980)\b/i);
    expect(t).not.toMatch(/officers?\/|appointments|AbCdEf/);
    expect(cardLines(leaky, null)).toEqual({ kind: 'Person', title: nodeLine(person), rows: [] });
    // every person of the sample world
    for (const n of data.nodes.filter((x) => x.label === 'Person')) expect(privacyLeaks({ t: textOf(html(n, 'pinned')) }), n.id).toEqual([]);
  });

  it('is reachable by keyboard: a focusable group, and a Close button that is a button', () => {
    const h = html(company, 'pinned');
    expect(h).toMatch(/role="group"[^>]*tabindex="-1"|tabindex="-1"[^>]*role="group"/);
    expect(h).toMatch(/<button type="button" class="node-card-close"/);
  });
});

describe('every string of the graph chrome follows the voice rules', () => {
  it('SAMPLE_STRINGS are clean', () => {
    for (const s of SAMPLE_STRINGS) expect(voiceViolations(s), s).toEqual([]);
    for (const n of data.nodes) for (const k of ['person', 'company', 'holding'] as const) { const l = G.popover(n.text, k); expect(voiceViolations(l), l).toEqual([]); }
  });
  it('the visible card text of every kind is clean too', () => {
    for (const n of data.nodes) for (const v of ['hover', 'pinned'] as const) for (const line of textOf(html(n, v, 1)).split(/(?<=\.)\s/)) expect(voiceViolations(line), `${n.id} ${v}`).toEqual([]);
  });
  it('the readout pieces join to the screen reader sentence', () => {
    const joined = `${G.countLead(7, 10)}, ${G.countLinks(6)}`;
    expect(joined).toBe(G.countSentence(7, 10, 6));
    expect(`7 ${G.countParts.of} 10 ${G.countParts.shown} 6 ${G.countParts.links}`).toBe(G.countSentence(7, 10, 6));
  });
  it('the stage summary names how much is shown and how many are highlighted', () => {
    expect(G.stageSummary(7, 10, 0)).toBe('Ownership graph: 7 of 10 shown, none highlighted');
    expect(G.stageSummary(7, 10, 3)).toBe('Ownership graph: 7 of 10 shown, 3 highlighted');
    expect(G.countSentence(7, 10, 6)).toBe('7 of 10 nodes shown, 6 links');
  });
});

describe('where the card goes: inside the stage on every side', () => {
  it('beside the node, flipping to the left when there is no room on the right, clamped on every side', () => {
    const stage = { w: 390, h: 400 };
    const card = { w: 240, h: 120 };
    expect(placeCard({ x: 40, y: 200 }, stage, card)).toEqual({ x: 40 + CARD_GAP, y: 140 });
    expect(placeCard({ x: 380, y: 200 }, stage, card).x).toBe(380 - CARD_GAP - 240 < CARD_PAD ? CARD_PAD : 380 - CARD_GAP - 240);
    expect(placeCard(null, stage, card)).toEqual({ x: CARD_PAD, y: CARD_PAD });
  });
  it('for any anchor, on or off the stage, at 390 and at 1366, the card stays inside with its padding', () => {
    for (const [W, H, cw, ch] of [[390, 400, 240, 150], [390, 300, 358, 130], [1366, 510, 260, 140], [900, 500, 300, 200]] as const) {
      for (let xi = -2; xi <= 12; xi++) for (let yi = -2; yi <= 12; yi++) {
        const p = placeCard({ x: (xi / 10) * W, y: (yi / 10) * H }, { w: W, h: H }, { w: cw, h: ch });
        expect(p.x, `${W}x${H} ${xi},${yi}`).toBeGreaterThanOrEqual(CARD_PAD);
        expect(p.y).toBeGreaterThanOrEqual(CARD_PAD);
        expect(p.x + cw).toBeLessThanOrEqual(W - CARD_PAD);
        expect(p.y + ch).toBeLessThanOrEqual(H - CARD_PAD);
      }
    }
  });
});

describe('the card never sits on the node it is about', () => {
  const covers = (p: { x: number; y: number }, c: { w: number; h: number }, a: { x: number; y: number }) => a.x > p.x - NODE_CLEAR && a.x < p.x + c.w + NODE_CLEAR && a.y > p.y - NODE_CLEAR && a.y < p.y + c.h + NODE_CLEAR;
  it('on a phone stage (358 x 240, a card 240 x 97) neither side has room: it goes above or below, and the node stays uncovered', () => {
    const stage = { w: 358, h: 240 };
    const card = { w: 240, h: 97 };
    let tried = 0;
    for (let x = 12; x <= 346; x += 17) for (let y = 12; y <= 228; y += 12) {
      const p = placeCard({ x, y }, stage, card);
      tried++;
      expect(covers(p, card, { x, y }), `node at ${x},${y}`).toBe(false);
      expect(p.x).toBeGreaterThanOrEqual(CARD_PAD);
      expect(p.x + card.w).toBeLessThanOrEqual(stage.w - CARD_PAD);
      expect(p.y).toBeGreaterThanOrEqual(CARD_PAD);
      expect(p.y + card.h).toBeLessThanOrEqual(stage.h - CARD_PAD);
    }
    expect(tried).toBeGreaterThan(200);
  });
  it('on a wide stage it stays beside the node', () => {
    const p = placeCard({ x: 300, y: 250 }, { w: 900, h: 500 }, { w: 240, h: 97 });
    expect(p.x).toBe(300 + CARD_GAP);
  });
});

describe('unpinning', () => {
  it('a click pins; a second click on the same node unpins; another node moves the card', () => {
    expect(nextPinned(null, { type: 'select', id: 'c:A' })).toBe('c:A');
    expect(nextPinned('c:A', { type: 'select', id: 'c:A' })).toBeNull();
    expect(nextPinned('c:A', { type: 'select', id: 'p:B' })).toBe('p:B');
  });
  it('a click on the empty graph, Escape and Close all unpin', () => {
    for (const type of ['empty', 'escape', 'close'] as const) expect(nextPinned('c:A', { type })).toBeNull();
    expect(nextPinned(null, { type: 'escape' })).toBeNull();
  });
  it('the panel wires them: the empty graph is onSelect(null), Escape on the panel closes the card first, then goes on to the page', () => {
    const src = readFileSync(join(__dirname, 'GraphPanel.tsx'), 'utf-8');
    expect(src).toMatch(/id === null \? nextPinned\(p, \{ type: 'empty' \}\)/);
    expect(src).toMatch(/e\.key === 'Escape' && pinned\)[\s\S]*?stopPropagation/);
    expect(src).toMatch(/onClose=\{\(\) => setPinned\(nextPinned\(pinned, \{ type: 'close' \}\)\)\}/);
  });
});

describe('the list view rows open the same card', () => {
  it('each node row is a button carrying the node id; a lit row keeps data-lit', () => {
    const marks = computeState(data, { highlight: { nodes: ['p:P501'], edges: [] }, glow: [], focus: null });
    const h = listHtml(data.nodes, data.edges, marks, { nodes: data.nodes.length, edges: data.edges.length });
    expect(h).toMatch(/<li data-id="p:P501" data-lit="true"><button type="button" class="graph-list-open" data-open="p:P501">/);
    for (const n of data.nodes) expect(h).toContain(`data-open="${n.id}"`);
  });
});

describe('graph.css: the card', () => {
  const css = readFileSync(join(__dirname, 'graph.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (sel: string) => new RegExp(`${sel.replace(/[.[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g');
  it('the close target is 44 px square at every width (the 390 requirement)', () => {
    const body = [...css.matchAll(rule('.node-card-close'))].map((m) => m[1]).join(' ');
    expect(body).toMatch(/min-width:\s*44px/);
    expect(body).toMatch(/min-height:\s*44px/);
  });
  it('the card is positioned in the stage, takes no pointer for the hover popover, and never scrolls inside', () => {
    expect(css).toMatch(/\.node-card\s*\{[^}]*position:\s*absolute/);
    expect(css).toMatch(/\.node-card-hover\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.node-card\s*\{[^}]*max-width:/);
    const card = [...css.matchAll(rule('.node-card'))].map((m) => m[1]).join(' ');
    expect(card).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
  });
});

describe('M1: the card is kept inside the stage box, not inside the whole panel', () => {
  // on a phone the panel holds the stage and then the control rows, so the panel is taller than the stage
  const box = (offsetTop: number, offsetLeft = 0) => ({ offsetLeft, offsetTop, clientWidth: 358, clientHeight: 196 });
  const card = { w: 240, h: 110 };
  it('a 358 x 196 stage in a 340 px panel: for nodes at y 100, 130, 150 and 180 every card ends inside the stage', () => {
    for (const y of [100, 130, 150, 180]) for (const x of [20, 179, 340]) {
      const p = placeInStage({ x, y }, box(0), card);
      expect(p.y, `y ${y}`).toBeGreaterThanOrEqual(CARD_PAD);
      expect(p.y + card.h, `y ${y} x ${x}`).toBeLessThanOrEqual(196 - CARD_PAD);
      expect(p.x + card.w).toBeLessThanOrEqual(358 - CARD_PAD);
    }
  });
  it('a stage that does not start at the panel corner: the answer is the card place plus the stage offset', () => {
    const at = placeInStage({ x: 100, y: 180 }, box(30, 16), card);
    const inside = placeCard({ x: 100, y: 180 }, { w: 358, h: 196 }, card);
    expect(at).toEqual({ x: inside.x + 16, y: inside.y + 30 });
    expect(at.y + card.h).toBeLessThanOrEqual(30 + 196 - CARD_PAD);
  });
  it('with no anchor it docks at the stage top left, not the panel top left', () => {
    expect(placeInStage(null, box(30, 16), card)).toEqual({ x: 16 + CARD_PAD, y: 30 + CARD_PAD });
  });
});

describe('M1 pinned: the card finds the stage, never the panel', () => {
  // a fake card whose parent is a 358 x 340 panel; the panel's querySelector hands back the 358 x 196 stage
  const stageEl = { offsetLeft: 0, offsetTop: 0, clientWidth: 358, clientHeight: 196 };
  const panel = (asked: string[], answer: unknown = stageEl) => ({ clientWidth: 358, clientHeight: 340, querySelector: (q: string) => { asked.push(q); return q === ':scope > .graph-stage' ? answer : null; } });
  const cardIn = (parent: unknown) => ({ parentElement: parent }) as unknown as HTMLElement;
  it('returns the stage the panel holds, asked for as a direct child with the graph-stage class', () => {
    const asked: string[] = [];
    expect(stageBoxOf(cardIn(panel(asked)))).toBe(stageEl);
    expect(asked).toEqual([':scope > .graph-stage']);
  });
  it('has no fallback to the panel: no stage found (or no card, or no parent) is null', () => {
    expect(stageBoxOf(cardIn(panel([], null)))).toBeNull();
    expect(stageBoxOf(null)).toBeNull();
    expect(stageBoxOf(cardIn(null))).toBeNull();
  });
  it('a card for a node at y 180 placed through the box it finds ends at most at 196 - CARD_PAD, not at the 340 px panel', () => {
    const box = stageBoxOf(cardIn(panel([])))!;
    const card = { w: 288, h: 79 };
    for (const x of [20, 179, 340]) {
      const p = placeInStage({ x, y: 180 }, box, card);
      expect(p.y + card.h, `x ${x}`).toBeLessThanOrEqual(196 - CARD_PAD);
    }
  });
  it('place() takes the box from stageBoxOf (not the card parent), and the panel renders the card beside the graph-stage div, not inside it', () => {
    const card = readFileSync(join(__dirname, 'NodeCard.tsx'), 'utf8');
    expect(card).toContain('const stage = stageBoxOf(card);');
    expect(card).not.toMatch(/const stage = card\??\.parentElement/);
    const panelSrc = readFileSync(join(__dirname, 'GraphPanel.tsx'), 'utf8');
    expect(panelSrc).toMatch(/<div class="graph-stage"[^>]*\/>/); // the stage div is closed on its own line: nothing is rendered in it
    expect(panelSrc.indexOf('<NodeCard')).toBeGreaterThan(panelSrc.indexOf('class="graph-stage"'));
    expect(readFileSync(join(__dirname, 'graph.css'), 'utf8')).toContain('.graph-stage');
  });
});

describe('the list row that opened a card gets the focus back', () => {
  it('finds the row button by its node id, and nothing when it is not on the page', () => {
    const asked: string[] = [];
    const root = { querySelector: (q: string) => { asked.push(q); return q.includes('c:ZZ000501') ? { tag: 'row' } : null; } };
    expect(listRowOf(root as unknown as ParentNode, 'c:ZZ000501')).toEqual({ tag: 'row' });
    expect(listRowOf(root as unknown as ParentNode, 'p:none')).toBeNull();
    expect(asked[0]).toBe('[data-open="c:ZZ000501"]');
    expect(asked[1]).toBe('[data-open="p:none"]');
  });
  it('an id with a quote or bracket cannot break out of the selector', () => {
    const asked: string[] = [];
    listRowOf({ querySelector: (q: string) => { asked.push(q); return null; } } as unknown as ParentNode, 'a"] , [x="');
    expect(asked[0]).toBe('[data-open="a\\"] , [x=\\""]');
  });
});

describe('the list pager name is a graph string held to the voice rules', () => {
  it('is G.pagerName, used by the list HTML, and passes voiceViolations', () => {
    expect(G.pagerName).toBe('Pages of the list');
    expect(SAMPLE_STRINGS).toContain(G.pagerName);
    expect(voiceViolations(G.pagerName)).toEqual([]);
    expect(readFileSync(join(__dirname, 'fallback.ts'), 'utf8')).not.toContain('aria-label="Pages of the list"');
  });
});

// R1 S7 (R1-DESIGN-1202 sec S7; truth rule R4, owner #870): the pinned card says "Read by Relate in your tab, {ms} ms" ONLY
// when they are handed a Relate read (GraphPanel asks the source while Relate is ready); the element carries data-relate-run and a whole
// data-relate-ms. Without a read: no line, no time, and the card is as before.
describe('the cards read by Relate (S7)', () => {
  const W = uiText.graph.card.relate;
  const pinned = (relate?: { ms: number } | null, controllers: number | null = 2) =>
    renderToString(<NodeCard node={company} variant="pinned" controllers={controllers} relate={relate} anchorOf={() => null} />);
  const proof = (h: string) => /<p[^>]*data-relate-run="([^"]+)"[^>]*data-relate-ms="([^"]+)"[^>]*>([^<]*)<\/p>/.exec(h);

  it('the pinned company card: the line with the engine ms, on an element that carries company_control and a whole ms', () => {
    const h = pinned({ ms: 12.4 });
    expect(proof(h)?.slice(1)).toEqual(['company_control', '12', 'Read by Relate in your tab, 12 ms']);
    expect(textOf(h)).toContain(`${G.controllersLabel} 2`);
    expect(proof(pinned({ ms: 0.2 }))?.slice(2)).toEqual(['0', 'Read by Relate in your tab, &lt;1 ms']); // the HTML escapes the <
    expect(W).toBe('Read by Relate in your tab, {ms} ms');
  });

  it('on a phone (docked) the line sits with the rows, in the row strip under the title', () => {
    const h = renderToString(<NodeCard node={company} variant="pinned" controllers={2} relate={{ ms: 5 }} docked anchorOf={() => null} />);
    expect(h).toMatch(/<div class="node-card-rows">(?:(?!<\/div>).)*data-relate-run="company_control"/s);
  });

  it('no read (Relate not ready, a non-company, a cut or failed read): no line, no time, no Relate word', () => {
    for (const h of [pinned(), pinned(null), renderToString(<NodeCard node={person} variant="pinned" anchorOf={() => null} />)]) {
      expect(h).not.toContain('data-relate');
      expect(textOf(h)).not.toMatch(/Relate/);
    }
  });

  it('the hover popover never carries the line, even with a read', () => {
    const h = renderToString(<NodeCard node={company} variant="hover" relate={{ ms: 5 }} anchorOf={() => null} />);
    expect(h).not.toContain('data-relate');
    expect(textOf(h)).toBe('Brindle Mill Foods Ltd, company');
  });

  it('the panel view hands the pinned card its read', () => {
    const base: GraphPanelViewProps = {
      stageRef: undefined, panelRef: undefined, view: null, counts: { loaded: { nodes: 9, edges: 9 }, shown: { nodes: 9, edges: 9 }, step: 'focus' }, reduced: true,
      notice: '', summary: undefined, hoverNode: null, pinnedNode: company, controllers: 2, fromKeyboard: false, docked: false,
      anchorOf: () => () => null, onClose() {}, onKeyDown() {},
    };
    expect(proof(renderToString(<GraphPanelView {...base} cardRelate={{ ms: 8 }} />))?.slice(1, 3)).toEqual(['company_control', '8']);
    expect(renderToString(<GraphPanelView {...base} />)).not.toContain('data-relate');
  });

  it('the line follows the voice rules', () => {
    expect(voiceViolations(W.replace('{ms}', '12'))).toEqual([]);
  });
});
