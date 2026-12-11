// AI-T2b (Orbit, add to AI-T2): a chain of more than one link must never read as a small bare stake. The owner preview answer said
// Amara H. had a "stake in the chain between 0 and 14 percent" (7 layers), which a judge reads as "barely owns it". The figure came from
// the owners row's stake cell (relate/pageEngine.ts band(): the chain's effective range worked out through every link). Now the stake of a
// longer chain says what every link holds, from the filed bands ("more than 25 percent at every link"), and the worked-through figure is
// dropped there. Where a card still shows it (the dossier chain card's effective block), it is labelled as worked out through all the links
// and the control statement comes first. The oracle for each claim is the filed band of each link in the graph file.
import { describe, expect, it } from 'vitest';
import demoGraph from '../../public/data/demo/graph.json';
import uiText from '../../../contracts/ui_text.json';
import type { GraphData } from '../backend/types';
import type { ChainCard, Table } from '../contracts/ui';
import { indexGraph } from '../graph/logic';
import { chainCard, createPageEngine } from '../relate/pageEngine';
import { MAX_DEPTH, ownersWalk } from '../relate/walk';
import { CHAT } from './contract';
import { renderForModel, type LinkT } from './render';
import { runTool } from './tools';

const DEMO = demoGraph as unknown as GraphData;
const EDGE = new Map(DEMO.edges.map((e) => [e.id, e]));
const INDEX = indexGraph(DEMO);
const COMPANIES = DEMO.nodes.filter((n) => n.label === 'Company').map((n) => n.id);
const W = (uiText as unknown as { bands: Record<string, string> }).bands;
const BARE = /between \d+ and \d+ percent/;

interface Item { nodes: [string, string | null, string | null][]; links: LinkT[]; layers: number; row?: Record<string, unknown> }
const docOf = (text: string) => JSON.parse(text.slice(text.indexOf('\n') + 1, text.lastIndexOf('\n'))) as { items: Item[] };

/** The share floor a filed link text states (basis points), or null for a link filed with a right only. */
function shareFloor(text: string): number | null {
  const first = text.split('; ')[0];
  if (first === W['75_100']) return 7500;
  if (first === W['50_75']) return 5001;
  if (first === W['25_50'] || first === W.more_than_25) return 2501;
  return null;
}

/** True when one alternative of an "at every link" claim holds for one filed link. */
function holds(alt: string, link: string): boolean {
  const floor = shareFloor(link);
  if (alt === 'more than 25 percent') return floor !== null && floor >= 2501;
  if (alt === 'more than 50 percent') return floor !== null && floor >= 5001;
  if (alt === W['75_100']) return floor !== null && floor >= 7500;
  return link.split('; ').includes(alt);
}

/** True when the claim is "Each link: X" (X maybe "A, or B"; AI-T2d S1 wording) and every filed link of the chain makes one of its alternatives true. */
function claimIsTrue(claim: string, links: string[]): boolean {
  const m = /^Each link: (.+)$/.exec(claim);
  if (!m) return false;
  const alts = m[1]!.split(', or ');
  return links.length > 1 && links.every((l) => alts.some((a) => holds(a, l)));
}

/** Every demo company with an owner, with its rendered owners_of result and its page owners table. Built once. */
const OWNED = (async () => {
  const engine = createPageEngine(DEMO);
  const out: { id: string; text: string; table: Table }[] = [];
  for (const id of COMPANIES) {
    if (ownersWalk(INDEX, id, MAX_DEPTH).items.length === 0) continue;
    const run = await runTool(engine, 'owners_of', { id });
    const page = await engine.run('owners', { company: id, n: 8 });
    out.push({ id, text: renderForModel(run), table: page.ui.components.find((c) => c.kind === 'table') as Table });
  }
  return out;
})();

describe('(1) what the model gets says what every link holds (AI-T2b; the control line was replaced by the register\'s test in AI-T2c)', () => {
  it('Eddy Park Health Ltd (the owner preview): Amara H.\'s 7-link chain reads "Each link: more than 25 percent", no worked-through figure', async () => {
    const eddy = DEMO.nodes.find((n) => n.text === 'Eddy Park Health Ltd')!;
    const doc = docOf(renderForModel(await runTool(createPageEngine(DEMO), 'owners_of', { id: eddy.id })));
    expect(doc.items.length).toBe(1);
    const item = doc.items[0]!;
    expect(item.nodes[0]![2]).toBe('Amara H.');
    expect(item.layers).toBe(7);
    expect(item.row).toEqual({ who: 'Amara H.', stake: 'Each link: more than 25 percent', test: `connected: ${(uiText as unknown as { register_test: { reasons: Record<string, string> } }).register_test.reasons.under_half}` });
    expect(JSON.stringify(doc)).not.toMatch(BARE);
    expect(claimIsTrue(item.row!.stake as string, item.links.map((l) => l.band!))).toBe(true);
  });

  it('the prompt tells the model what the stake of a longer chain means and not to multiply bands; it no longer says "controls each link" (AI-T2c)', () => {
    expect(CHAT.prompt).toMatch(/Each link: more than 25 percent/);
    expect(CHAT.prompt).not.toMatch(/controls each link/);
    expect(CHAT.prompt).toMatch(/Never multiply the bands/);
  });
});

describe('(2) no answer path or card shows a bare worked-through stake (AI-T2b)', () => {
  it('owners_of for every demo company: a chain of more than one link carries a true "Each link: ..." stake; one link keeps its filed band', async () => {
    const owned = await OWNED;
    expect(owned.length).toBeGreaterThan(430);  // OWNER-998B: the 800-node cut (was 1000)
    let longer = 0;
    let single = 0;
    for (const { id, text } of owned) {
      expect(text, id).not.toMatch(BARE);
      for (const item of docOf(text).items) {
        const stake = item.row!.stake as string;
        const links = item.links.map((l) => l.band!);
        if (item.layers > 1) {
          longer++;
          expect(claimIsTrue(stake, links), `${id}: "${stake}" over ${JSON.stringify(links)}`).toBe(true);
        } else {
          single++;
          // AI-T2f (Orbit [3]) and AI-T2g (Orbit (5)): a share band filed with the board right reads the band in words; every
          // other one link its filed band
          const words: Record<string, string> = {
            [`${W['25_50']}; ${W.appoints_directors}`]: '25-50% of shares, plus the right to appoint most directors',
            [`${W['50_75']}; ${W.appoints_directors}`]: '50-75% of shares, plus the right to appoint most directors',
            [`${W['75_100']}; ${W.appoints_directors}`]: '75% or more of shares, plus the right to appoint most directors',
          };
          expect(stake, id).toBe(words[links[0]!] ?? links[0]);
        }
      }
    }
    expect(longer).toBeGreaterThan(110);  // OWNER-998B: the 800-node cut (was 500)
    expect(single).toBeGreaterThan(320);  // OWNER-998B: the 800-node cut (was 1000)
  });

  // AI-T2d (Orbit S1): the stake is words only, with no bar beside it; the one bar is the worked-out range in its own labelled column,
  // checked against its own words in relate/ownersTable.test.tsx. Before, the stake drew the weakest link's bar under share words.
  it('the page owners table (Without AI) says the same stake as the model gets, in words only: no bar beside it, no worked-through figure', async () => {
    for (const { id, table, text } of await OWNED) {
      const items = docOf(text).items;
      table.rows.forEach((row, k) => {
        const cell = row.cells.stake;
        expect(typeof cell, id).toBe('string');
        expect(cell, id).toBe(items[k]!.row!.stake);
        expect(cell as string, id).not.toMatch(BARE);
        if ((row.cells.layers as number) > 1) {
          const links = (row.on_hover as { edges: string[] }).edges.map((e) => EDGE.get(e)!.text!);
          expect(claimIsTrue(cell as string, links), id).toBe(true);
        }
      });
    }
  });

  it('a chain card (the dossier owners block) that shows the worked-through range labels it, after the control statement', async () => {
    let shown = 0;
    for (const { id } of (await OWNED).slice(0, 2000)) {
      for (const it of ownersWalk(INDEX, id, MAX_DEPTH).items) {
        const card: ChainCard = chainCard('c0', 't', it, 'owners', INDEX);
        // AI-T2h (Orbit (b)): a one link filed with the board right has a worded block of its own range (analytics/ownerCards.test.ts)
        if (it.layers === 1) { if (!(EDGE.get(it.edges[0]!)!.text ?? '').includes(W.appoints_directors!)) expect(card.effective).toBeNull(); continue; }
        shown++;
        const text = card.effective!.text;
        // AI-T2h: a majority worked out on a chain with a board right says the register's conditions around the range
        const m = /^(Each link: .+); (between \d+ and \d+ percent) worked out through all (\d+) links$/.exec(text)
          ?? /^(Each link: .+); control through shares and the right to appoint most directors \((between \d+ and \d+ percent) worked out through all (\d+) links\)$/.exec(text);
        expect(m, `${id}: ${text}`).not.toBeNull();
        expect(claimIsTrue(m![1]!, card.hops.flatMap((h) => (h.edge ? [h.edge.text!] : [])))).toBe(true);
        expect(Number(m![3])).toBe(it.layers);
        // the bar still reads the worked-through range; the card's owner label is the register's test of its filed links (AI-T2c)
        expect([card.effective!.lo, card.effective!.hi]).toEqual(it.eff);
      }
    }
    expect(shown).toBeGreaterThan(110);  // OWNER-998B: the 800-node cut (was 300)
  });
});
