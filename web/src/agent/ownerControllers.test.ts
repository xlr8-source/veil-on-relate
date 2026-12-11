// CONTROL-1087 (owner, verbatim: "Make the card also show who controls the companies."): the card the page draws for a person or an entity that holds or serves companies
// (the owner_view result: Westmere Company Secretaries Limited, Pelvorn Nominees Limited) also lists who controls each company it lists, and lights those controllers and links.
// The oracle is graph.json (the page graph of the store) and, for the filed bands, the store's own rows read by the real Relate engine in node (r.bands, checked against
// `relate query` on web/public/data/demo/relate-demo.rl when this test was written):
//   MATCH (x {id: $id})-[:OFFICER_OF|CONTROLS]->(c:Company) OPTIONAL MATCH (o)-[r:CONTROLS]->(c) RETURN c.id, o.id, r.id, r.bands ORDER BY c.name, r.id
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { BoundBlock } from '../contracts/card';
import type { GraphData } from '../backend/types';
import { createPageEngine } from '../relate/pageEngine';
import type { RelateEngine } from '../relate/engine';
import { createTabEngine } from '../relate/tabEngine';
import { demoGraph, demoMetaSha, realTab } from '../relate/tabEngine.testutil';
import { controllerBand } from './cardBlocks';
import type { TurnReply } from './contract';
import { runQuestion } from './loop';
import { scriptedClient, turn } from './testkit';

const graph: GraphData = JSON.parse(readFileSync(new URL('../../public/data/demo/graph.json', import.meta.url), 'utf8'));
const TITLE = 'Who holds these companies';
/** The group the `owner` block used to get from the controller rows (the link text of a controller row, in a group title's capitals). */
const JUNK_GROUP = 'Holds a company this one holds or serves';
const WESTMERE = { id: 'e:W0499', name: 'Westmere Company Secretaries Limited' };
const PELVORN = { id: 'e:W0603', name: 'Pelvorn Nominees Limited' };

type Ranked = Extract<BoundBlock, { k: 'ranked' }>;
const replay = (calls: [string, Record<string, unknown>][][]): TurnReply[] => calls.map((batch, i) => ({
  ok: true,
  turn: turn(batch.map(([name, input], j) => ({ type: 'tool_use', id: `t${i}_${j}`, name, input })), 'tool_use', i + 1, `s${i}`),
}));

/** The live flow of the recorded showcase question: find the name, read owner_view, ask the page for the saved card. */
async function liveCard(engine: RelateEngine, who: { id: string; name: string }, question: string, spec = '{"v":1,"saved":"r2"}') {
  const client = scriptedClient(replay([
    [['find_anyone', { q: who.name }]],
    [['owner_view', { id: who.id }]],
    [['present', { spec }]],
  ]));
  const out = await runQuestion(question, { engine, client });
  if (out.kind !== 'answered' || !out.view) throw new Error(`no card: ${JSON.stringify(out)}`);
  return out.view;
}

/** The card's controllers block (the ranked rows that follow the section), and the ranked list of the companies above it. */
function parts(blocks: BoundBlock[]): { listed: Ranked; controllers: Ranked } {
  const at = blocks.findIndex((b) => b.k === 'section' && b.title === TITLE);
  expect(at, `a section titled "${TITLE}" among ${blocks.map((b) => b.k).join(', ')}`).toBeGreaterThan(0);
  const [listed, controllers] = [blocks[0], blocks[at + 1]];
  expect(listed!.k).toBe('ranked');
  expect(controllers!.k).toBe('ranked');
  return { listed: listed as Ranked, controllers: controllers as Ranked };
}

/** Who controls each company of the list, from the page graph's control edges (not the subject's own links), in the list's order. */
function expectedControllers(companies: string[], subject: string): { controller: string; company: string; edge: string }[] {
  const rank = (e: GraphData['edges'][number]) => -(e.lo ?? 0);
  return companies.flatMap((company) => graph.edges
    .filter((e) => e.type === 'CONTROLS' && e.dst === company && e.src !== subject)
    .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))
    .map((e) => ({ controller: e.src, company, edge: e.id })));
}

const QUESTION = (name: string) => `Which companies use ${name}, and who controls them?`;

describe('the card of a holder or officer also lists who controls the companies it lists (page graph)', () => {
  const page = createPageEngine(graph);

  it.each([[WESTMERE], [PELVORN]])('$name: the controllers of each listed company, each lit with its link, after the unchanged list of companies', async (who) => {
    const view = await liveCard(page, who, QUESTION(who.name));
    const { listed, controllers } = parts(view.blocks);
    const companies = listed.rows.filter((r) => r.kind === 'Company').map((r) => r.id);
    expect(companies.length).toBeGreaterThan(0);
    const want = expectedControllers(companies, who.id);
    expect(want.length).toBeGreaterThan(0);
    expect(controllers.rows.map((r) => ({ controller: r.id, company: r.lit!.nodes[1], edge: r.lit!.edges[0] }))).toEqual(want);
    for (const row of controllers.rows) {
      expect(row.lit!.nodes, row.id).toEqual([row.id, row.lit!.nodes[1]]);
      expect(row.lit!.edges, row.id).toHaveLength(1);
      expect(graph.nodes.some((n) => n.id === row.id), `${row.id} is on the served graph`).toBe(true);
      const company = graph.nodes.find((n) => n.id === row.lit!.nodes[1])!;
      expect(row.text, row.id).toContain(company.text);
      expect(row.name, row.id).toBe(graph.nodes.find((n) => n.id === row.id)!.text);
    }
    // every controller, every company and every control link of the section is lit on the graph
    for (const w of want) {
      expect(view.lit.nodes, w.controller).toContain(w.controller);
      expect(view.lit.nodes, w.company).toContain(w.company);
      expect(view.lit.edges, w.edge).toContain(w.edge);
    }
    expect(view.lit.nodes).toContain(who.id);
  });

  it.each([[WESTMERE], [PELVORN]])('$name: no section title and no row text says "control" (the rows are holders, whatever the band: D-107)', async (who) => {
    const view = await liveCard(page, who, QUESTION(who.name));
    const words = view.blocks.flatMap((b) => (b.k === 'section' ? [b.title] : b.k === 'ranked' ? b.rows.map((r) => r.text) : []));
    expect(words.length).toBeGreaterThan(0);
    for (const w of words) expect(w).not.toMatch(/control/i);
  });

  it.each([[WESTMERE], [PELVORN]])('$name: a model-written owner block over the same owner_view gets no group made of the controller rows', async (who) => {
    const spec = JSON.stringify({ v: 1, lead: { t: `${who.name} holds {0} companies.`, s: ['r2.total'] }, blocks: [{ k: 'owner', r: 'r2' }] });
    const view = await liveCard(page, who, QUESTION(who.name), spec);
    const groups = view.blocks.flatMap((b) => (b.k === 'groups' ? b.groups : []));
    expect(groups.length, 'the owner block still draws its groups').toBeGreaterThan(0);
    expect(groups.map((g) => g.title)).not.toContain(JUNK_GROUP);
  });

  it('Westmere: 10 of its 40 companies are listed as before (top 10, noted), and the first of them is controlled by Novak Capital Limited', async () => {
    const view = await liveCard(page, WESTMERE, QUESTION(WESTMERE.name));
    const { listed, controllers } = parts(view.blocks);
    expect(view.lead).toBe('Westmere Company Secretaries Limited holds or serves 40 companies.');
    expect(listed.rows).toHaveLength(10);
    expect(listed.note).toBe('Showing the top 10 of 40');
    expect(listed.rows[0]).toMatchObject({ id: 'c:ZZ032128', name: 'Alder Thorpe Property Ltd', text: 'has this one as an officer' });
    expect(controllers.rows[0]).toMatchObject({ id: 'e:W0481', name: 'Novak Capital Limited', kind: 'Entity', lit: { nodes: ['e:W0481', 'c:ZZ032128'], edges: ['r:01988'] } });
    expect(controllers.rows).toHaveLength(10);
  });

  it('Pelvorn: Ostrevan Participations S.a r.l. controls Ostrevan Holdings Ltd, which controls the other two (a company is a controller too)', async () => {
    const view = await liveCard(page, PELVORN, QUESTION(PELVORN.name));
    const { controllers } = parts(view.blocks);
    expect(controllers.rows.map((r) => [r.id, r.lit!.nodes[1], r.lit!.edges[0]])).toEqual([
      ['e:W0602', 'c:ZZ035001', 'r:04862'], ['c:ZZ035001', 'c:ZZ035002', 'r:04863'], ['c:ZZ035001', 'c:ZZ035003', 'r:04864'],
    ]);
  });

  it('the page walkers know no filed bands, so a controller row names the company and claims no share or vote', async () => {
    const view = await liveCard(page, WESTMERE, QUESTION(WESTMERE.name));
    for (const row of parts(view.blocks).controllers.rows) expect(row.text, row.id).not.toMatch(/ of (votes|shares)|percent/);
  });
});

describe('the controllers read from Relate in the tab carry the filed bands, worded as the Loops card words them', () => {
  let tab: RelateEngine;
  beforeAll(async () => {
    const real = await realTab();
    tab = createTabEngine(real.rt, demoGraph(), { sha: demoMetaSha(), page: createPageEngine(demoGraph()) });
  }, 120_000);

  const textOf = (rows: Ranked['rows'], id: string) => rows.find((r) => r.id === id)!.text;

  it('Westmere: a link filed with votes alone says "of votes"; shares and votes together say the band alone; a right or an influence is worded as filed', async () => {
    const view = await liveCard(tab, WESTMERE, QUESTION(WESTMERE.name));
    const { controllers } = parts(view.blocks);
    expect(controllers.rows).toHaveLength(10);
    // Novak Capital Limited -> Alder Thorpe Property Ltd: votes_50_75 only
    expect(textOf(controllers.rows, 'e:W0481')).toBe('holds Alder Thorpe Property Ltd · more than 50 and under 75 percent of votes');
    // Rosa C. -> Amber Mere Freight Ltd: shares_25_50 and votes_25_50
    expect(textOf(controllers.rows, 'p:W2764')).toBe('holds Amber Mere Freight Ltd · more than 25 up to 50 percent');
    // Omar H. -> Bramble Hollow Marine Limited: shares_75_100, votes_75_100 and appoints_directors
    expect(textOf(controllers.rows, 'p:W1808')).toBe('holds Bramble Hollow Marine Limited · 75 percent or more; right to appoint directors');
    // Farid I. -> Briar Education Ltd: significant_influence alone
    expect(textOf(controllers.rows, 'p:W2259')).toBe('holds Briar Education Ltd · significant influence');
    // the same links are the same rows the page walkers list
    const pageView = await liveCard(createPageEngine(graph), WESTMERE, QUESTION(WESTMERE.name));
    expect(controllers.rows.map((r) => [r.id, r.name, r.kind, r.lit])).toEqual(parts(pageView.blocks).controllers.rows.map((r) => [r.id, r.name, r.kind, r.lit]));
  });

  it('Pelvorn: every link is filed with shares and votes at 75 percent or more, so the band stands alone', async () => {
    const view = await liveCard(tab, PELVORN, QUESTION(PELVORN.name));
    expect(parts(view.blocks).controllers.rows.map((r) => r.text)).toEqual([
      'holds Ostrevan Holdings Ltd · 75 percent or more', 'holds Ostrevan Logistics Ltd · 75 percent or more', 'holds Ostrevan Property Ltd · 75 percent or more',
    ]);
  });
});

describe('controllerBand: the filed bands of one link in the words of the Loops card', () => {
  it.each([
    [['shares_75_100', 'votes_75_100'], '75 percent or more'],
    [['votes_25_50'], 'more than 25 up to 50 percent of votes'],
    [['shares_50_75'], 'more than 50 and under 75 percent of shares'],
    [['shares_more_than_25'], 'more than 25 percent of shares'],
    [['appoints_directors', 'shares_25_50', 'votes_25_50'], 'more than 25 up to 50 percent; right to appoint directors'],
    [['appoints_directors', 'votes_75_100'], '75 percent or more of votes; right to appoint directors'],
    [['significant_influence'], 'significant influence'],
    [['shares_25_50', 'votes_50_75'], 'more than 25 up to 50 percent of shares; more than 50 and under 75 percent of votes'],
    [[], null],
    [['no_such_band'], null],
  ])('%j reads %j', (bands, words) => {
    expect(controllerBand(bands)).toBe(words);
  });
});
