// A rule test, not a pin: every owners chain card in the recorded fixtures must say what the product's own rule says for the
// demo graph. The range is recomputed with traceChains on fixtures/graph.json and the fixture has to equal it (numbers and text).
// Prose in the recorded replies that quotes a "between N and M percent" range must quote a range a chain card in the same file shows.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import graph from '../fixtures/graph.json';
import demo from '../../public/data/demo/graph.json';
import type { GraphData } from '../backend/types';
import { rangeText } from './bands.mjs';
import { indexGraph, traceChains } from './logic';

const words = { range: 'between {lo} and {hi} percent' };
const fixtureIndex = indexGraph(graph as unknown as GraphData);
const demoIndex = indexGraph(demo as unknown as GraphData);
const dir = join(__dirname, '..', 'fixtures');
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'graph.json');

type Card = { kind: string; variant?: string; hops: { node: { id: string }; edge: { id: string; lo: number; hi: number } | null }[]; effective: { lo: number; hi: number; text: string } | null };

function walk(v: unknown, out: Card[], texts: string[]): void {
  if (Array.isArray(v)) return v.forEach((x) => walk(x, out, texts));
  if (v === null || typeof v !== 'object') {
    if (typeof v === 'string') texts.push(v);
    return;
  }
  const o = v as Record<string, unknown>;
  if (o.kind === 'chain_card') out.push(o as unknown as Card);
  Object.values(o).forEach((x) => walk(x, out, texts));
}

const found = files.map((f) => {
  const cards: Card[] = [];
  const texts: string[] = [];
  const recording = JSON.parse(readFileSync(join(dir, f), 'utf-8'));
  walk(recording, cards, texts);
  // a replay file names its store under replay.store; demo-recorded.json (OWNER-1034-B2: the chain cards of the judge build's views) names it at the top
  const ix = (recording.replay?.store ?? recording.store)?.snapshot_name === 'demo' ? demoIndex : fixtureIndex;
  return { f, cards: cards.filter((c) => c.variant === 'owners'), texts, ix };
});

describe('recorded owners chain cards follow the product rule on the demo graph', () => {
  it('finds the recorded chain cards (the test is not empty)', () => {
    expect(found.flatMap((x) => x.cards).length).toBeGreaterThanOrEqual(3);
  });

  for (const { f, cards, ix } of found) {
    cards.forEach((card, i) => {
      it(`${f} card ${i}: effective range equals traceChains on the demo graph`, () => {
        const top = card.hops[0]!.node.id;
        const company = card.hops[card.hops.length - 1]!.node.id;
        const chain = traceChains(ix, company).find((c) => c.top === top);
        expect(chain, `no chain from ${top} to ${company} in graph.json`).toBeDefined();
        expect(card.hops.map((h) => h.node.id)).toEqual(chain!.nodes);
        expect(card.hops.flatMap((h) => (h.edge ? [h.edge.id] : []))).toEqual(chain!.edges);
        // the chain card of a bound view draws no range (effective null): it makes no range claim to check; the nodes and links above are still the product's own
        if (card.effective) {
          expect([card.effective.lo, card.effective.hi]).toEqual(chain!.eff);
          expect(card.effective.text.match(/between \d+ and \d+ percent/)?.[0]).toBe(rangeText(chain!.eff[0], chain!.eff[1], words));
        }
      });
    });
  }

  it('prose that quotes a range quotes one that a chain card of the same file shows', () => {
    for (const { f, cards, texts, ix } of found) {
      // a card with no effective range (the chain card of a bound view) still shows the band of each of its links, and the page's own prose names those bands
      const shown = new Set([
        ...cards.map((c) => c.effective?.text.match(/between \d+ and \d+ percent/)?.[0]),
        ...cards.flatMap((c) => c.hops.flatMap((h) => (h.edge ? [rangeText(h.edge.lo, h.edge.hi, words)] : []))),
        // ... and the range the product's own rule gives for that chain (the card of a bound view draws none, its prose may quote it)
        ...cards.flatMap((c) => {
          const chain = traceChains(ix, c.hops[c.hops.length - 1]!.node.id).find((x) => x.top === c.hops[0]!.node.id);
          return chain ? [rangeText(chain.eff[0], chain.eff[1], words)] : [];
        }),
      ]);
      for (const t of texts) {
        for (const m of t.matchAll(/between \d+ and \d+ percent/g)) {
          expect(shown.has(m[0]), `${f}: "${m[0]}" is not the range of any chain card in the file`).toBe(true);
        }
      }
    }
  });
});
