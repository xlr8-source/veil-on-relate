// AI-T2i (Orbit (2), AI-T2h risk 2): no bar on a chain card without words of its own. A link filed with the board right draws the
// right's range, which on a share band under 75 percent is 50 to 100 percent, wider than the band its filed text states. AI-T2h labelled
// such a bar in the card's effective block on one-link cards and on longer cards whose chain is a majority, but 100 longer cards (the chain
// is under half, so the block rightly says no control) kept their right link's bar beside "...; right to appoint directors" with no words of
// its own: in 54 that bar is 50 to 100, 22 of them on a link filed "more than 25 up to 50 percent; right to appoint directors" (the ruling
// [3] class at link level). Every link filed with the right now says the register's conditions beside its own bar, the Orbit (c) way:
// "control through shares and the right to appoint most directors (<the bar's range>)", never "majority control". A link with no right
// adds nothing: its filed text states its bar. The sweep renders every owner card of the 5,000 demo dossiers; the oracle is the graph file
// (each link's filed text and range), not the card's words.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import demoGraph from '../../public/data/demo/graph.json';
import uiText from '../../../contracts/ui_text.json';
import { buildDossier } from '../analytics/dossier';
import type { Facts } from '../analytics/types';
import { makeWorld } from '../analytics/world';
import type { GraphData } from '../backend/types';
import type { ChainCard, UiPayload } from '../contracts/ui';
import { rangeText } from '../graph/bands.mjs';
import { WEB } from '../testing/contracts';
import { indexGraph } from '../graph/logic';
import { chainCard } from '../relate/pageEngine';
import { MAX_DEPTH, ownersWalk } from '../relate/walk';
import { createActionHub } from './actions';
import { linkWords } from './chainCard';
import { GenUiPayload } from './render';

const DEMO = demoGraph as unknown as GraphData;
const EDGE = new Map(DEMO.edges.map((e) => [e.id, e]));
const FACTS = JSON.parse(readFileSync(resolve(WEB, 'public/data/demo/facts.json'), 'utf8')) as Facts;
const WORLD = makeWorld({ graph: DEMO, facts: FACTS, runs: null });
const W = (uiText as unknown as { bands: Record<string, string> }).bands;
const CONTROL_WORDS = 'control through shares and the right to appoint most directors';
const RIGHT = 'right to appoint directors';
const RIGHT_WORDS = 'control through the right to appoint most directors';
// The range each filed share band states (DN 17.1.2), written out here as the oracle; significant influence is under 25 percent.
const STATED: Record<string, [number, number]> = {
  'more than 25 up to 50 percent': [2501, 5000], 'more than 50 and under 75 percent': [5001, 7499], '75 percent or more': [7500, 10000],
  'more than 25 percent': [2501, 10000], 'significant influence': [0, 2500],
};

/** Every owner chain card of every demo dossier, with the payload it came in. */
const CARDS: { company: string; ui: UiPayload; card: ChainCard }[] = DEMO.nodes.filter((n) => n.label === 'Company').flatMap((n) => {
  const r = buildDossier(WORLD, n.sub!);
  const ui = r.ok ? r.dossier.blocks.owners.ui : null;
  if (!ui) return [];
  return ui.components.flatMap((c) => (c.kind === 'chain_card' ? [{ company: n.id, ui, card: c }] : []));
});

/** One card drawn on its own (the server render). */
const drawn = (ui: UiPayload, card: ChainCard): string =>
  renderToString(<GenUiPayload payload={{ ...ui, components: [card] }} hub={createActionHub({ graph: null, base: ui.sync })} applySync={false} />);

/** The drawn links of one card, in order: whether a bar is drawn, the filed text and the words beside the bar. */
function drawnLinks(html: string): { bar: boolean; text: string | null; words: string | null }[] {
  return html.split('class="gu-link"').slice(1).map((chunk) => {
    const body = chunk.slice(0, chunk.indexOf('</li>'));
    return {
      bar: body.includes('class="gu-range"'),
      text: /class="gu-link-text">([^<]*)</.exec(body)?.[1] ?? null,
      words: /data-link-words(?:="")?>([^<]*)</.exec(body)?.[1] ?? null,
    };
  });
}

describe('AI-T2i (2): no bar on a chain card without words of its own (render sweep over every owner card of the demo world)', () => {
  it('every drawn bar is the range its filed text states, or has the register\'s conditions in words beside it; the one-link block stays', () => {
    let worded = 0;
    let wider = 0;
    let oneLinkBlocks = 0;
    let underHalfCards = 0;
    let underHalfWider = 0;
    let underHalf2550 = 0;
    let oneLinkUnworded = 0;
    let longerWorded = 0;
    for (const { company, ui, card } of CARDS) {
      const html = drawn(ui, card);
      const links = drawnLinks(html);
      // (3) the 'Effective control' block stays on every one-link card filed with the right, and no drawn word says "majority control"
      expect(html, `${company} ${card.key}`).not.toMatch(/majority control/i);
      if (card.layers === 1 && card.effective) {
        oneLinkBlocks++;
        const block = html.slice(html.indexOf('class="gu-effective"'));
        expect(block, `${company} ${card.key}`).toMatch(/^class="gu-effective" data-effective><div class="gu-effective-row"><span class="gu-effective-label">Effective control, from (?:filed|the control) bands<\/span>/);
        expect(block, `${company} ${card.key}`).toContain(`<span class="gu-effective-text">${CONTROL_WORDS} (`);
      }
      const edges = card.hops.flatMap((h) => (h.edge ? [EDGE.get(h.edge.id)!] : []));
      expect(links.length, `${company} ${card.key}`).toBe(edges.length);
      let cardWorded = false;
      let cardWider = false;
      let card2550 = false;
      edges.forEach((e, i) => {
        const where = `${company} ${card.key} ${e.id}`;
        const drawn = links[i]!;
        expect(drawn.bar, where).toBe(e.lo !== null && e.hi !== null);
        expect(drawn.text, where).toBe(e.text);
        const parts = (e.text ?? '').split('; ');
        const stated = STATED[parts[0]!];
        const own = stated !== undefined && stated[0] === e.lo && stated[1] === e.hi;
        if (!parts.includes(RIGHT)) {
          // no board right: the filed text states the bar exactly, and no words are added
          expect(own, `${where}: the filed text states the bar`).toBe(true);
          expect(drawn.words, where).toBeNull();
          return;
        }
        // a board right: the link says the register's conditions beside its bar, with the bar's own range (wider than its share band
        // unless that band is 75 percent or more)
        expect(own, where).toBe(parts[0] === '75 percent or more');
        // AI-T2j (review SHOULD-1, Orbit (a)): on a one-link card the words appear once, in the Effective control block below
        if (card.layers === 1 && card.effective) {
          expect(drawn.words, `${where}: the block says it`).toBeNull();
          oneLinkUnworded++;
          return;
        }
        expect(drawn.words, where).toBe(`${CONTROL_WORDS} (${rangeText(e.lo!, e.hi!, W)})`);
        worded++;
        if (!own) wider++;
        cardWorded = true;
        if (parts[0] === 'more than 25 up to 50 percent') card2550 = true;
        if (!own) cardWider = true;
      });
      for (const l of links) if (l.words) expect(l.words, company).not.toMatch(/majority control/i);
      if (cardWorded && card.layers > 1 && card.effective!.lo >= 5001) longerWorded++;
      // the cards AI-T2h left: a longer chain worked out under half, with such a link
      if (cardWorded && card.layers > 1 && card.effective!.lo < 5001) {
        underHalfCards++;
        if (cardWider) underHalfWider++;
        if (card2550) underHalf2550++;
      }
    }
    expect(CARDS.length).toBe(489);   // 4853 on main, plus the 3 companies of the job8 data annex: one owner chain each (2, 3, 3 links), no board right  // OWNER-998B: the 800-node cut (was 4856)
    expect(oneLinkBlocks).toBe(53);  // OWNER-998B: the 800-node cut (was 390)
    expect(underHalfCards).toBe(16);  // OWNER-998B: the 800-node cut (was 100)
    expect(underHalfWider).toBe(5);   // of the 100, the cards whose right link draws 50 to 100 (the others' right is on 75 percent or more)  // OWNER-998B: the 800-node cut (was 54)
    expect(underHalf2550).toBe(4);  // OWNER-998B: the 800-node cut (was 22)
    // AI-T2j SHOULD-1: the 390 one-link cards draw the block and no link words; the 100 under-half cards and the 116 longer majority cards
    // keep their per-link words (there the block speaks for the chain, not the link)
    expect(oneLinkUnworded).toBe(53);  // OWNER-998B: the 800-node cut (was 390)
    expect(longerWorded).toBe(10);  // OWNER-998B: the 800-node cut (was 116)
    expect(worded).toBeGreaterThan(underHalfCards);
    expect(wider).toBeLessThan(worded);
  });

  it('linkWords: the words for every link filed with the right, with its bar\'s range; none for a link with no right or no bar', () => {
    const chip = (text: string | null, lo: number | null, hi: number | null) => ({ id: 'r:x', type: 'CONTROLS', text, lo, hi }) as never;
    expect(linkWords(chip('more than 25 up to 50 percent; right to appoint directors', 5001, 10000))).toBe(`${CONTROL_WORDS} (between 50 and 100 percent)`);
    expect(linkWords(chip('more than 50 and under 75 percent; right to appoint directors', 5001, 10000))).toBe(`${CONTROL_WORDS} (between 50 and 100 percent)`);
    // AI-T2j (review SHOULD-2): the right filed with no share band claims no shares
    expect(linkWords(chip('right to appoint directors', 5001, 10000))).toBe(`${RIGHT_WORDS} (between 50 and 100 percent)`);
    expect(linkWords(chip('right to appoint directors; significant influence', 5001, 10000))).toBe(`${RIGHT_WORDS} (between 50 and 100 percent)`);
    expect(linkWords(chip('more than 25 percent; right to appoint directors', 5001, 10000))).toBe(`${CONTROL_WORDS} (between 50 and 100 percent)`);
    expect(linkWords(chip('75 percent or more; right to appoint directors', 7500, 10000))).toBe(`${CONTROL_WORDS} (between 75 and 100 percent)`);
    expect(linkWords(chip('more than 25 up to 50 percent', 2501, 5000))).toBeNull();
    expect(linkWords(chip('more than 50 and under 75 percent', 5001, 7499))).toBeNull();
    expect(linkWords(chip('significant influence', 0, 2500))).toBeNull();
    expect(linkWords(chip('more than 25 up to 50 percent; right to appoint directors', null, null))).toBeNull();
  });

  it('SHOULD-2: a link with the right to appoint and no share band gets its own words, in linkWords and in the one-link block (fixture)', () => {
    // the demo world has no such link (0 of its CONTROLS links); the real register on the local door has many
    expect(DEMO.edges.filter((e) => e.type === 'CONTROLS' && e.text !== null && e.text.split('; ').includes(RIGHT) && !/percent/.test(e.text))).toHaveLength(0);
    const graph = {
      nodes: [
        { id: 'c:ZZ990001', label: 'Company', text: 'Alder Test Ltd', sub: 'ZZ990001', badge: null },
        { id: 'c:ZZ990002', label: 'Company', text: 'Birch Test Ltd', sub: 'ZZ990002', badge: null },
        { id: 'p:T0001', label: 'Person', text: 'Cora T.', sub: null, badge: null },
      ],
      edges: [
        { id: 'r:T1', type: 'CONTROLS', src: 'p:T0001', dst: 'c:ZZ990001', lo: 5001, hi: 10000, text: RIGHT },
        { id: 'r:T2', type: 'CONTROLS', src: 'p:T0001', dst: 'c:ZZ990002', lo: 5001, hi: 10000, text: `more than 25 up to 50 percent; ${RIGHT}` },
      ],
    } as unknown as GraphData;
    const index = indexGraph(graph);
    const blockOf = (id: string) => {
      const [item] = ownersWalk(index, id, MAX_DEPTH).items;
      return chainCard('c0', 't', item!, 'owners', index);
    };
    const alone = blockOf('c:ZZ990001');
    expect(alone.effective!.text).toBe(`${RIGHT_WORDS} (between 50 and 100 percent)`);
    expect(alone.effective!.text).not.toMatch(/shares/);
    expect(blockOf('c:ZZ990002').effective!.text).toBe(`${CONTROL_WORDS} (between 50 and 100 percent)`);
    expect(W.board_control_right_only).toBe(`${RIGHT_WORDS} ({range})`);
    // drawn: the one-link card says it once, in the block
    const ui = { format: 'ubograph-ui/1', source: { kind: 'tool', tools: [], digests: [] }, caption: null, components: [alone], sync: { highlight: { nodes: [], edges: [] }, glow: [], focus: null } } as unknown as UiPayload;
    const html = drawn(ui, alone);
    expect(html).toContain(`<span class="gu-effective-text">${RIGHT_WORDS} (between 50 and 100 percent)</span>`);
    expect(drawnLinks(html)[0]!.words).toBeNull();
  });
});
