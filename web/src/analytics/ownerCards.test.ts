// AI-T2h (Orbit (b), fix point relate/pageEngine.ts effectiveBand): every dossier owner chain card is labelled. AI-T2g found, over all
// 5,000 demo dossiers, 116 longer cards with a majority worked-out bar and a board right on the chain whose words never said why, and 390
// one-link cards whose link is filed with the board right, so its bar (the right's range, past the share band) had no words of its own.
// Each now says the register's conditions in words, "control through shares and the right to appoint most directors (<range>)", never
// "majority control" (Orbit (c)). A bar under half is never labelled, and genui/psc.ts ownerLabel, which reads `effective`, gives the
// same label as before for every card. The oracle is the graph file (each hop's filed text and range), not the card's own words.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import demoGraph from '../../public/data/demo/graph.json';
import type { GraphData } from '../backend/types';
import type { ChainCard } from '../contracts/ui';
import { ownerLabel } from '../genui/psc';
import { rangeText } from '../graph/bands.mjs';
import uiText from '../../../contracts/ui_text.json';
import { WEB } from '../testing/contracts';
import { buildDossier } from './dossier';
import type { Facts } from './types';
import { makeWorld } from './world';

const DEMO = demoGraph as unknown as GraphData;
const EDGE = new Map(DEMO.edges.map((e) => [e.id, e]));
const FACTS = JSON.parse(readFileSync(resolve(WEB, 'public/data/demo/facts.json'), 'utf8')) as Facts;
const WORLD = makeWorld({ graph: DEMO, facts: FACTS, runs: null });
const W = (uiText as unknown as { bands: Record<string, string> }).bands;
const CONTROL_WORDS = 'control through shares and the right to appoint most directors';
const RIGHT = 'right to appoint directors';
const hasRight = (id: string) => (EDGE.get(id)!.text ?? '').split('; ').includes(RIGHT);

/** Every owner chain card of every demo dossier. */
const CARDS: { company: string; card: ChainCard }[] = DEMO.nodes.filter((n) => n.label === 'Company').flatMap((n) => {
  const r = buildDossier(WORLD, n.sub!);
  if (!r.ok) return [];
  return (r.dossier.blocks.owners.ui?.components ?? []).flatMap((c) => (c.kind === 'chain_card' ? [{ company: n.id, card: c }] : []));
});

describe('AI-T2h (b): every dossier owner chain card is labelled (sweep over every card of the demo world)', () => {
  it('a majority bar beside a board right says the register\'s conditions in words; no bar under half, or with no right, does', () => {
    let longLabelled = 0;
    let oneLabelled = 0;
    let longPlainUnderHalf = 0;
    let onePlain = 0;
    for (const { company, card } of CARDS) {
      const edges = card.hops.flatMap((h) => (h.edge ? [h.edge.id] : []));
      const right = edges.some(hasRight);
      const where = `${company} ${card.key}`;
      const words = JSON.stringify(card);
      expect(words, where).not.toMatch(/majority control/i);
      if (card.layers === 1) {
        const e = EDGE.get(edges[0]!)!;
        if (right) {
          oneLabelled++;
          // the block has the link's own range, so the bar it draws is the bar the hop draws, and says why
          expect(card.effective, where).toEqual({ lo: e.lo, hi: e.hi, text: `${CONTROL_WORDS} (${rangeText(e.lo!, e.hi!, W)})` });
        } else {
          onePlain++;
          expect(card.effective, where).toBeNull();
        }
        continue;
      }
      const eff = card.effective!;
      expect(eff, where).not.toBeNull();
      const said = eff.text.includes(CONTROL_WORDS);
      if (eff.lo >= 5001 && right) {
        longLabelled++;
        expect(said, `${where}: "${eff.text}"`).toBe(true);
        expect(eff.text, where).toMatch(new RegExp(`^Each link: [^;]+; ${CONTROL_WORDS} \\(${rangeText(eff.lo, eff.hi, W)} worked out through all ${card.layers} links\\)$`));
      } else {
        expect(said, `${where}: no right on the chain, or under half: "${eff.text}"`).toBe(false);
        if (right) longPlainUnderHalf++;
      }
    }
    expect(CARDS.length).toBe(489);   // 4853 on main, plus the 3 companies of the job8 data annex: one owner chain each (2, 3, 3 links), no board right  // OWNER-998B: the 800-node cut (was 4856)
    expect(longLabelled).toBe(10);  // OWNER-998B: the 800-node cut (was 116)
    expect(oneLabelled).toBe(53);   // every one-link card whose link carries the right (the AI-T2g census)  // OWNER-998B: the 800-node cut (was 390)
    expect(onePlain).toBe(312);  // OWNER-998B: the 800-node cut (was 3964 - 390: 3,964 one-link cards, 390 of them with a board right)
    expect(longPlainUnderHalf).toBeGreaterThan(0);
  });

  it('the owner label psc.ts reads from `effective` is the label the filed link gave before, for every card', () => {
    let checked = 0;
    for (const { company, card } of CARDS) {
      if (card.layers !== 1 || card.effective === null) continue;
      checked++;
      expect(ownerLabel(card), `${company} ${card.key}`).toBe(ownerLabel({ ...card, effective: null }));
    }
    expect(checked).toBe(53);  // OWNER-998B: the 800-node cut (was 390)
  });
});
