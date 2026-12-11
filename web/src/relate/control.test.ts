// AI-T2h (Orbit (a)): the engine works out one fixed control sentence per company, and the model copies it,
// as it copies a link's `says`. Live, Haiku read Eddy Park Health Ltd as having "no single controller" four times (AI-T2g), though Thistle
// Labs Ltd holds 25 to 50 percent plus the right to appoint directors: a majority link by the register's test (Companies Act 2006 Sch 1A
// para 18(3)(b)). So the engine says it: "<holder> holds control of <company> through <basis in words>", or, only when no link into the
// company is a majority link, "No single person or company holds control in this data.".
// The oracle is the page's own reading: the dossier's direct holders (the dossier's Holders block, each with its filed band) read by
// the register's majority rule written out here, the words written out here, and the Without AI owners table where the holder is a row.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import demoGraph from '../../public/data/demo/graph.json';
import type { GraphData } from '../backend/types';
import type { Table } from '../contracts/ui';
import { buildDossier } from '../analytics/dossier';
import { makeWorld } from '../analytics/world';
import type { Facts } from '../analytics/types';
import { CHAT } from '../agent/contract';
import { renderForModel } from '../agent/render';
import { runTool } from '../agent/tools';
import { chip, edge } from '../graph/testing/builders';
import { indexGraph } from '../graph/logic';
import { WEB } from '../testing/contracts';
import { controlSentence, createPageEngine } from './pageEngine';
import { MAX_DEPTH } from './walk';

const DEMO = demoGraph as unknown as GraphData;
const FACTS = JSON.parse(readFileSync(resolve(WEB, 'public/data/demo/facts.json'), 'utf8')) as Facts;
const WORLD = makeWorld({ graph: DEMO, facts: FACTS, runs: null });
const INDEX = indexGraph(DEMO);
const COMPANIES = DEMO.nodes.filter((n) => n.label === 'Company');
const NONE = 'No single person or company holds control in this data.';
const RIGHT = 'right to appoint directors';

/** The register's majority link, written out: more than 50 percent by the share band, or the right to appoint directors (18(3)(b)). */
const majority = (text: string | null): boolean => {
  const parts = (text ?? '').split('; ');
  return parts.includes(RIGHT) || parts[0] === 'more than 50 and under 75 percent' || parts[0] === '75 percent or more';
};
/** The basis of a majority link in words, written out (Orbit (c): the exact band and the right, never "majority control"). */
const BASIS: Record<string, string> = {
  'more than 25 up to 50 percent; right to appoint directors': '25-50% of shares, plus the right to appoint most directors',
  'more than 50 and under 75 percent; right to appoint directors': '50-75% of shares, plus the right to appoint most directors',
  '75 percent or more; right to appoint directors': '75% or more of shares, plus the right to appoint most directors',
  'more than 25 percent; right to appoint directors': 'more than 25% of shares, plus the right to appoint most directors',
  'more than 50 and under 75 percent': 'more than 50 and under 75 percent of shares',
  '75 percent or more': '75 percent or more of shares',
  'right to appoint directors': 'the right to appoint most directors',
};

/** The page's own reading of one company: its dossier's direct holders, read by the majority rule and the words above. */
function pageReading(number: string): { sentence: string; holders: { name: string; text: string | null }[] } {
  const r = buildDossier(WORLD, number);
  if (!r.ok) throw new Error(`${number}: ${r.code}`);
  const company = r.dossier.company.text;
  const held = r.dossier.holders.filter((h) => majority(h.edge.text));
  const sentence = held.length === 0 ? NONE
    : held.map((h) => `${h.holder.text} holds control of ${company} through ${BASIS[h.edge.text ?? '']}`).join('; ');
  return { sentence, holders: held.map((h) => ({ name: h.holder.text, text: h.edge.text })) };
}

describe('AI-T2h (a1): one fixed control sentence per company, worked out by the engine', () => {
  it('Eddy Park Health Ltd: Thistle Labs Ltd holds control of it through 25-50% of shares, plus the right to appoint most directors', () => {
    const eddy = COMPANIES.find((n) => n.text === 'Eddy Park Health Ltd')!;
    expect(controlSentence(INDEX, eddy.id)).toBe('Thistle Labs Ltd holds control of Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors');
  });

  it('Quill Ltd, whose one link in is 25 to 50 percent with no right: no single person or company holds control', () => {
    const quill = COMPANIES.find((n) => n.text === 'Quill Ltd')!;
    expect(DEMO.edges.filter((e) => e.dst === quill.id && e.type === 'CONTROLS').map((e) => e.text)).toEqual(['more than 25 up to 50 percent']);
    expect(controlSentence(INDEX, quill.id)).toBe(NONE);
  });

  it('every company in the demo world: the sentence equals the page\'s own reading of its holders, and no basis ever says "majority control"', () => {
    let held = 0;
    let none = 0;
    const kinds = new Set<string>();
    for (const c of COMPANIES) {
      const page = pageReading(c.sub!);
      const got = controlSentence(INDEX, c.id);
      expect(got, c.id).toBe(page.sentence);
      expect(got, c.id).not.toMatch(/majority control/i);
      if (got === NONE) none++;
      else { held++; for (const h of page.holders) kinds.add(h.text ?? ''); }
    }
    expect(held + none).toBe(488);  // OWNER-998B: the 800-node cut (was 490)
    expect(held).toBe(331);        // every demo company with a majority link in has exactly one (census, AI-T2h)  // OWNER-998B: the 800-node cut (was 3356)
    expect(none).toBe(157);  // OWNER-998B: the 800-node cut (was 1647)
    expect([...kinds].sort()).toEqual([
      '75 percent or more', '75 percent or more; right to appoint directors', 'more than 25 up to 50 percent; right to appoint directors',
      'more than 50 and under 75 percent', 'more than 50 and under 75 percent; right to appoint directors',
    ]);
  });

  it('where the holder is a one-link row of the Without AI owners table, the sentence says the row\'s own stake words', async () => {
    const engine = createPageEngine(DEMO);
    let rows = 0;
    for (const c of COMPANIES) {
      const page = await engine.run('owners', { company: c.id, n: MAX_DEPTH });
      const table = page.ui.components.find((x) => x.kind === 'table') as Table | undefined;
      const sentence = controlSentence(INDEX, c.id)!;
      for (const row of table?.rows ?? []) {
        if (row.cells.layers !== 1) continue;
        const who = (row.cells.who as { text: string }).text;
        if (!sentence.startsWith(`${who} holds control of `)) continue;
        rows++;
        expect(sentence, c.id).toContain(` through ${row.cells.stake as string}`);
      }
    }
    expect(rows).toBe(251); // of the 3,353 companies held, 2,745 have their holder as a one-link row  // OWNER-998B: the 800-node cut (was 2745)
  });

  it('a right filed alone, and two majority links into one company (no demo company has either): each holder is said, in words', () => {
    const nodes = [chip('p:A', 'Ann B.'), chip('c:H', 'Holdco Ltd'), chip('c:T', 'Target Ltd'), chip('c:S', 'Solo Ltd')];
    const e = (id: string, src: string, dst: string, lo: number, hi: number, text: string) => ({ ...edge(id, src, dst, lo, hi), text });
    const index = indexGraph({
      nodes: nodes.map((n) => ({ ...n, label: n.id.startsWith('p:') ? 'Person' : 'Company' })) as GraphData['nodes'],
      edges: [
        e('r:1', 'p:A', 'c:T', 5001, 10000, RIGHT), e('r:2', 'c:H', 'c:T', 5001, 7499, 'more than 50 and under 75 percent'),
        e('r:3', 'p:A', 'c:S', 5001, 10000, 'more than 25 percent; right to appoint directors'),
      ],
    });
    expect(controlSentence(INDEX, 'c:none-such')).toBeNull();
    expect(controlSentence(index, 'p:A')).toBeNull();
    expect(controlSentence(index, 'c:T')).toBe('Ann B. holds control of Target Ltd through the right to appoint most directors; Holdco Ltd holds control of Target Ltd through more than 50 and under 75 percent of shares');
    expect(controlSentence(index, 'c:S')).toBe('Ann B. holds control of Solo Ltd through more than 25% of shares, plus the right to appoint most directors');
    expect(controlSentence(index, 'c:H')).toBe(NONE);
  });

  it('owners_of carries it to the model as one fixed field, "control", whatever the rows; no other tool does', async () => {
    const engine = createPageEngine(DEMO);
    const doc = (t: string) => JSON.parse(t.slice(t.indexOf('\n') + 1, t.lastIndexOf('\n'))) as Record<string, unknown>;
    const eddy = COMPANIES.find((n) => n.text === 'Eddy Park Health Ltd')!;
    const quill = COMPANIES.find((n) => n.text === 'Quill Ltd')!;
    for (const [c, depth] of [[eddy, 8], [eddy, 1], [quill, 8]] as const) {
      const got = doc(renderForModel(await runTool(engine, 'owners_of', { id: c.id, max_depth: depth })));
      expect(got.control, `${c.text} depth ${depth}`).toBe(controlSentence(INDEX, c.id));
    }
    for (const [name, args] of [
      ['group_of', { id: eddy.id }],
      ['outside_uk', { id: eddy.id }],
      ['cycles_of', { id: eddy.id }],
      ['find_anyone', { q: 'Eddy Park' }],
    ] as const) {
      const got = doc(renderForModel(await runTool(engine, name, args)));
      expect(got.ok, name).toBe(true);
      expect(got, name).not.toHaveProperty('control');
    }
    // a refused call carries no sentence
    const refused = doc(renderForModel(await runTool(engine, 'owners_of', { id: 'c:NOPE1', max_depth: 8 })));
    expect(refused.ok).toBe(false);
    expect(refused).not.toHaveProperty('control');
  });
});

describe('AI-T2h (a1): the model is told to copy the control sentence, as it copies says', () => {
  it('the prompt: start with control word for word when asked who controls or owns; never say who holds control, or that no one does, in other words', () => {
    expect(CHAT.prompt).toContain('An owners_of result also has control, one fixed sentence worked out from the register\'s test on the links into the company.');
    expect(CHAT.prompt).toContain('When asked who controls or owns the company, your first sentence is control, copied exactly, with no word changed; never write "controlled by".');
    expect(CHAT.prompt).toContain('Never say who holds control, or that no one does, in words of your own.');
  });
  it('the owners_of tool says it returns the sentence', () => {
    const owners = CHAT.tools.find((t) => t.name === 'owners_of')!;
    expect(owners.description).toMatch(/, and control: who holds control of the company, in one fixed sentence\.$/);
  });
});
