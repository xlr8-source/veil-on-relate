// AI-REACH S2: the engine side of the new tools and the S1 review folds (relate/wholeGraph.ts). Test first (red before green).
// Countries GROUPED (Orbit), find_anyone, neighbours_of over both link types, top_officers (Orbit #406 a), the S1 review's
// SHOULD-2 and SHOULD-3 and its four plant gaps (T1 to T4). Oracles are independent: plain counting over the graph's own edges.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import type { GraphData } from '../backend/types';
import { parseUiPayload, type CypherBlock, type Notice, type Table } from '../contracts/ui';
import { indexGraph } from '../graph/logic';
import { chip, edge } from '../graph/testing/builders';
import { REPO } from '../core/relate/nodeEngine.testutil';
import type { RelateEngine, WholeId, WholeResult } from './engine';
import { createPageEngine } from './pageEngine';
import { COUNTRY_ALIASES, WHOLE_BOUNDS, WHOLE_IDS, countryGroups, deepestAbove, holderCounts, loopsAnywhere } from './wholeGraph';
import { entityCountry } from './walk';

const demo = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const W = uiText as unknown as {
  agent: { whole: { fact: Record<string, string>; scope: Record<string, string>; reason: Record<string, string>; link: Record<string, string>; col: Record<string, string> } };
};
const F = W.agent.whole.fact;
const graphOf = (nodes: GraphData['nodes'], edges: GraphData['edges']): GraphData => ({ nodes, edges, layout: {} });
const ent = (id: string, country: string | null) => ({ ...chip(id), sub: country === null ? null : `Entity, ${country}` });
const tables = (r: WholeResult): Table[] => r.ui.components.filter((c): c is Table => c.kind === 'table');
const tableOf = (r: WholeResult): Table => tables(r)[0]!;
const noticeOf = (r: WholeResult): Notice | undefined => r.ui.components.find((c): c is Notice => c.kind === 'notice');
const cypherOrNone = (r: WholeResult): CypherBlock | undefined => r.ui.components.find((c): c is CypherBlock => c.kind === 'cypher_block');
const whole = (e: RelateEngine, id: WholeId, args: Record<string, string | number> = {}): Promise<WholeResult> => e.whole!(id, args);
const idOf = (cell: unknown): string => (cell as { id: string }).id;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ------------------------------------------------------------------------------------------------- countries, grouped

describe('countries are grouped: a fixed alias table, every raw spelling in exactly one group', () => {
  const index = indexGraph(demo);
  const raw = [...new Set(demo.nodes.flatMap((n) => { const c = entityCountry(n); return c === null ? [] : [c]; }))];

  it('the demo: 24 spellings as registered, 20 countries; the five US spellings are one group', () => {
    const groups = countryGroups(index);
    expect(raw).toHaveLength(24);  // OWNER-998B: the 800-node cut (was 24)
    expect(groups).toHaveLength(20);  // OWNER-998B: the 800-node cut (was 20)
    const us = groups.find((g) => g.country === 'United States')!;
    expect(us.spellings).toEqual(['Delaware', 'State of Delaware', 'U.S.A.', 'USA', 'United States']);
    expect(us.entities).toBe(10);
  });

  it('bare "Georgia" is a country and stays as written; "State of Georgia" is the US state (AI-REACH S2 fix1, SHOULD-2)', () => {
    expect(COUNTRY_ALIASES.has('georgia')).toBe(false);
    expect(COUNTRY_ALIASES.get('state of georgia')).toBe('United States');
    const g = graphOf([ent('e:G1', 'Georgia'), ent('e:G2', 'Georgia'), ent('e:G3', 'State of Georgia'), ent('e:G4', 'Delaware')], []);
    const groups = countryGroups(indexGraph(g));
    expect(groups.find((x) => x.country === 'Georgia')).toEqual({ country: 'Georgia', spellings: ['Georgia'], entities: 2 });
    expect(groups.find((x) => x.country === 'United States')).toEqual({ country: 'United States', spellings: ['Delaware', 'State of Georgia'], entities: 2 });
  });

  it('every raw spelling lands in exactly one group, and the groups hold nothing else', () => {
    const groups = countryGroups(index);
    const all = groups.flatMap((g) => g.spellings);
    expect(all).toHaveLength(raw.length);
    expect(new Set(all)).toEqual(new Set(raw));
    for (const s of raw) expect(groups.filter((g) => g.spellings.includes(s)), s).toHaveLength(1);
    // the entities of the groups are all the entities that state a country
    const stating = demo.nodes.filter((n) => entityCountry(n) !== null).length;
    expect(groups.reduce((a, g) => a + g.entities, 0)).toBe(stating);
  });

  it('unmapped spellings stay as written, one group each, named as written', () => {
    const groups = countryGroups(index);
    const aliased = new Set(['Delaware', 'State of Delaware', 'U.S.A.', 'USA', 'United States']);
    for (const s of raw.filter((x) => !aliased.has(x))) {
      const g = groups.find((x) => x.spellings.includes(s))!;
      expect(g.country, s).toBe(s);
      expect(g.spellings, s).toEqual([s]);
    }
  });

  it('dataset_stats reports the grouped count, the label says it was grouped from N spellings, and the groups are a second table with their spellings', async () => {
    const r = await whole(createPageEngine(demo), 'dataset_stats');
    const [facts, groups] = tables(r) as [Table, Table];
    const row = facts.rows.find((x) => String(x.cells.fact).startsWith('Countries owners are registered in'))!;
    expect(row.cells.value).toBe(20);  // OWNER-998B: the 800-node cut (was 20)
    expect(row.cells.fact).toBe('Countries owners are registered in (grouped from 24 spellings as registered)');  // OWNER-998B: the cut keeps every spelling, as the full world
    expect(F.countries).toContain('{n}');
    expect(groups.variant).toBe('list');
    expect(groups.rows).toHaveLength(20);  // OWNER-998B: the 800-node cut (was 20)
    expect(groups.columns.map((c) => c.key)).toEqual(['rank', 'country', 'entities', 'spellings']);
    const us = groups.rows.find((x) => x.cells.country === 'United States')!;
    expect(us.cells.spellings).toBe('Delaware, State of Delaware, U.S.A., USA, United States');
    expect(us.cells.entities).toBe(10);
    const names = groups.rows.map((x) => x.cells.country as string);
    expect(new Set(names).size).toBe(20);  // OWNER-998B: the 800-node cut (was 20)
    parseUiPayload(JSON.parse(JSON.stringify(r.ui)));
  });

  it('case alone never makes a second country: "UK" and "uk" are one group, both spellings kept (T2: no lower-casing goes red)', () => {
    const g = graphOf([ent('e:1', 'UK'), ent('e:2', 'uk'), ent('e:3', 'Malta'), ent('e:4', 'MALTA'), ent('e:5', 'Malta')], []);
    const groups = countryGroups(indexGraph(g));
    expect(groups.map((x) => [x.country, x.spellings, x.entities])).toEqual([
      ['Malta', ['MALTA', 'Malta'], 3], ['UK', ['UK', 'uk'], 2],
    ]);
  });

  it('a US state is the United States, in any case, with or without "State of"', () => {
    const g = graphOf([ent('e:1', 'Texas'), ent('e:2', 'state of nevada'), ent('e:3', 'U.S.'), ent('e:4', 'Ohio'), ent('e:5', 'Germany')], []);
    const groups = countryGroups(indexGraph(g));
    expect(groups.map((x) => [x.country, x.entities])).toEqual([['United States', 4], ['Germany', 1]]);
    expect(COUNTRY_ALIASES.get('delaware')).toBe('United States');
    expect(COUNTRY_ALIASES.get('state of delaware')).toBe('United States');
    expect(COUNTRY_ALIASES.get('usa')).toBe('United States');
    expect(COUNTRY_ALIASES.get('u.s.a.')).toBe('United States');
    expect(COUNTRY_ALIASES.get('germany')).toBeUndefined();
    expect(COUNTRY_ALIASES.size).toBeLessThan(200); // a small fixed table
  });

  it('entities with no country, and people, are in no group', () => {
    const g = graphOf([ent('e:1', null), chip('p:1'), chip('c:1'), ent('e:2', 'Jersey')], []);
    expect(countryGroups(indexGraph(g)).map((x) => x.country)).toEqual(['Jersey']);
  });
});

// ------------------------------------------------------------------------------------------------------------ review folds

describe('S1 review folds: the loop reason, the board reason, the null bound, the plant gaps', () => {
  it('SHOULD-3: {k: null} is refused, not defaulted (top_owners, loops_anywhere, held_outside_uk, suggest_companies)', async () => {
    const e = createPageEngine(demo);
    for (const [id, key] of [['top_owners', 'k'], ['loops_anywhere', 'n'], ['held_outside_uk', 'n'], ['suggest_companies', 'k'], ['top_officers', 'k'], ['find_anyone', 'k'], ['neighbours_of', 'k']] as const) {
      const args = { [key]: null as unknown as number, ...(id === 'find_anyone' ? { q: 'eddy' } : id === 'neighbours_of' ? { id: 'c:ZZ030001' } : {}) };
      const r = await whole(e, id, args);
      expect(noticeOf(r), id).toMatchObject({ level: 'refused', code: 'bad_args' });
      expect(r.total, id).toBe(0);
    }
  });

  it('SHOULD-2: a self loop reads "1 layer", and a board reason ends with a full stop', async () => {
    const self = createPageEngine(graphOf([chip('c:A'), chip('c:B')], [edge('r:01', 'c:A', 'c:A'), edge('r:02', 'c:B', 'c:B')]));
    const rows = tableOf(await whole(self, 'suggest_companies', { k: 10 })).rows;
    expect(rows.map((x) => x.cells.reason)).toEqual(['On an ownership loop of 1 layer.', 'On an ownership loop of 1 layer.']);
    const B = (uiText as unknown as { bands: Record<string, string> }).bands;
    const board = { ...edge('r:08', 'p:B', 'c:C', 2501, 5000), text: `${B['25_50']}; ${B.appoints_directors}` };
    const e = createPageEngine(graphOf([chip('p:B'), { ...chip('c:C'), text: 'Board Ltd' }], [board]));
    const r = tableOf(await whole(e, 'suggest_companies', { k: 3 })).rows[0]!.cells.reason as string;
    expect(r).toBe(`${e.control!('c:C')}.`);
    expect(r.endsWith('.')).toBe(true);
    expect(r.endsWith('..')).toBe(false);
    expect(W.agent.whole.reason.loop_one).toBe('On an ownership loop of 1 layer.');
  });

  it('T1: a company held by a member of a loop counts the loop once (deepestAbove keeps its chain simple)', () => {
    const g = graphOf([chip('c:X'), chip('c:A'), chip('c:B')], [edge('r:01', 'c:A', 'c:X'), edge('r:02', 'c:A', 'c:B'), edge('r:03', 'c:B', 'c:A')]);
    expect(deepestAbove(indexGraph(g), 'c:X')).toBe(2);
    expect(deepestAbove(indexGraph(g), 'c:B')).toBe(1);
  });

  it('T3: two loops of the same length are ordered by their edge ids, whatever order the walk found them in', () => {
    // the walk starts at c:A first, but the c:B loop has the lower edge ids
    const g = graphOf([chip('c:A'), chip('c:B'), chip('c:C'), chip('c:D')], [
      edge('r:05', 'c:A', 'c:C'), edge('r:06', 'c:C', 'c:A'), edge('r:01', 'c:B', 'c:D'), edge('r:02', 'c:D', 'c:B'),
    ]);
    const loops = loopsAnywhere(indexGraph(g));
    expect(loops.items.map((i) => i.edges.join(','))).toEqual(['r:01,r:02', 'r:05,r:06']);
  });

  it('T4: a link whose source node is missing from the graph makes no holder', () => {
    const g = graphOf([chip('c:A'), chip('p:P1')], [edge('r:01', 'p:GHOST', 'c:A'), edge('r:02', 'p:P1', 'c:A')]);
    expect(holderCounts(indexGraph(g))).toEqual([{ id: 'p:P1', held: 1 }]);
  });
});

// ------------------------------------------------------------------------------------------------------------- top_officers

describe('top_officers: who is an officer of the most companies (officer links only)', () => {
  const engine = createPageEngine(demo);
  const companies = new Set(demo.nodes.filter((n) => n.label === 'Company').map((n) => n.id));
  const count = new Map<string, Set<string>>();
  for (const e of demo.edges) if (e.type === 'OFFICER_OF' && companies.has(e.dst)) count.set(e.src, (count.get(e.src) ?? new Set()).add(e.dst));
  const ranked = [...count].map(([id, s]) => [id, s.size] as const).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));

  it('the demo: Harlow Corporate Services Limited (an Entity, e:W0500) is first with 41', async () => {
    const r = await whole(engine, 'top_officers');
    const t = tableOf(r);
    expect(t.rows[0]!.node).toBe('e:W0500');
    expect(t.rows[0]!.cells.officer_of).toBe(41);
    expect((t.rows[0]!.cells.name as { text: string; label: string }).text).toBe('Harlow Corporate Services Limited');
    expect((t.rows[0]!.cells.name as { text: string; label: string }).label).toBe('Entity');
    expect(t.rows.map((x) => [x.node, x.cells.officer_of])).toEqual(ranked.slice(0, 10));
    expect(r.total).toBe(ranked.length);
    expect(r.args).toEqual({ k: 10 });
    expect(r.ranBy).toBe('page');
    expect(r.ms).toBeNull();
    parseUiPayload(JSON.parse(JSON.stringify(r.ui)));
  });

  it('the column says officer, not control; the scope says officer links only; a hover is the officer node only', async () => {
    const r = await whole(engine, 'top_officers', { k: 3 });
    const t = tableOf(r);
    expect(t.columns.map((c) => [c.key, c.type])).toEqual([['rank', 'rank'], ['name', 'node'], ['officer_of', 'int']]);
    expect(t.columns[2]!.label).toBe('Companies they are an officer of');
    expect(t.rows).toHaveLength(3);
    expect(t.truncated).toBe(true);
    expect(t.rows[0]!.on_hover).toEqual({ do: 'highlight', nodes: ['e:W0500'], edges: [] });
    expect(r.scope).toBe(W.agent.whole.scope.top_officers);
    expect(r.scope).toContain('officer links only');
    expect(cypherOrNone(r)).toBeUndefined(); // no one fixed text stands for it yet, so no card claims a query
  });

  it('bounds 1 to 100, default 10, refused outside', async () => {
    expect(tableOf(await whole(engine, 'top_officers', { k: 100 })).rows).toHaveLength(Math.min(100, ranked.length));
    expect(tableOf(await whole(engine, 'top_officers', { k: 1 })).rows).toHaveLength(1);
    for (const k of [0, 101, 1.5, '5', -1, Number.NaN]) expect(noticeOf(await whole(engine, 'top_officers', { k })), String(k)).toMatchObject({ level: 'refused', code: 'bad_args' });
    expect(noticeOf(await whole(engine, 'top_officers', { n: 3 }))).toMatchObject({ level: 'refused' });
  });

  it('hand graph: distinct companies, ties by id, control links are no officer links, a missing source is no officer', async () => {
    const g = graphOf([chip('c:A'), chip('c:B'), chip('c:C'), chip('e:O1'), chip('p:P1'), chip('p:P2')], [
      edge('o:01', 'e:O1', 'c:A'), edge('o:02', 'e:O1', 'c:B'), edge('o:03', 'e:O1', 'c:A'),
      edge('o:04', 'p:P1', 'c:A'), edge('o:05', 'p:P1', 'c:B'),
      edge('o:06', 'p:P2', 'c:C'),
      edge('r:01', 'p:P2', 'c:A'), edge('r:02', 'p:P2', 'c:B'), edge('r:03', 'p:P2', 'c:C'),
      edge('o:07', 'p:GHOST', 'c:A'),
    ]);
    const r = await whole(createPageEngine(g), 'top_officers');
    expect(tableOf(r).rows.map((x) => [x.node, x.cells.officer_of])).toEqual([['e:O1', 2], ['p:P1', 2], ['p:P2', 1]]);
    expect(r.total).toBe(3);
  });

  it('an empty graph gives the empty notice and a total of 0', async () => {
    const r = await whole(createPageEngine(graphOf([chip('c:A')], [])), 'top_officers');
    expect(r.total).toBe(0);
    expect(noticeOf(r)).toMatchObject({ level: 'info', code: 'no_rows' });
  });

  it('protected persons stay masked: a protected officer shows the placeholder only', async () => {
    const prot = demo.nodes.filter((n) => n.text === 'Protected person').map((n) => n.id);
    const r = await whole(engine, 'top_officers', { k: 100 });
    for (const row of tableOf(r).rows) if (prot.includes(row.node!)) expect((row.cells.name as { text: string; sub: string | null }).text).toBe('Protected person');
  });
});

// ------------------------------------------------------------------------------------------------------------- neighbours_of

describe('neighbours_of: both link types, the type in words on each row', () => {
  const engine = createPageEngine(demo);
  const LARK = 'c:ZZ031600';
  const L = W.agent.whole.link;

  it('Lark Shaw Retail Ltd: an owner (p:W0009) and an officer (Harlow, e:W0500), each row says which', async () => {
    const r = await whole(engine, 'neighbours_of', { id: LARK });
    const t = tableOf(r);
    const by = new Map(t.rows.map((x) => [x.node, x.cells]));
    expect(by.get('p:W0009')!.link).toBe(L.holds);
    expect(by.get('e:W0500')!.link).toBe(L.officer_of);
    expect(L.holds).toBe('holds this one');
    expect(L.officer_of).toBe('is an officer of this one');
    expect(by.get('p:W0009')!.share).toBe('75 percent or more');
    expect(by.get('e:W0500')!.share).toBe('');
    expect(r.total).toBe(t.rows.length);
    const incident = indexGraph(demo).incident.get(LARK)!;
    expect(r.total).toBe(incident.length);
    expect(r.scope).toContain('Ownership or control: 1');
    expect(r.scope).toContain('Officer: 1');
  });

  it('a significant-influence link reads "holds", never "owns" (AI-REACH S2 fix1, MUST-1): on the card, in the column and in the words of every link row', async () => {
    const sig = { ...edge('r:01', 'c:A', 'c:S'), text: 'significant influence' };
    const g = graphOf([{ ...chip('c:S'), text: 'Subject Ltd' }, { ...chip('c:A'), text: 'Alpha' }, { ...chip('c:H'), text: 'Held Ltd' }], [sig, { ...edge('r:02', 'c:S', 'c:H'), text: 'significant influence' }]);
    const r = await whole(createPageEngine(g), 'neighbours_of', { id: 'c:S' });
    const t = tableOf(r);
    expect(t.rows.map((x) => [x.node, x.cells.link, x.cells.share])).toEqual([['c:A', 'holds this one', 'significant influence'], ['c:H', 'is held by this one', 'significant influence']]);
    expect(t.columns.find((c) => c.key === 'share')!.label).toBe('What is held');
    expect(JSON.stringify(r.ui)).not.toMatch(/\bowns?\b|\bowned\b|\bOwn stake\b/i);
    for (const w of Object.values(W.agent.whole.link)) expect(w).not.toMatch(/\bown/i);
    expect(W.agent.whole.col.share).toBe('What is held');
  });

  it('Harlow: 41 officer links, one row each; k cuts the rows and not the total; the scope counts each type', async () => {
    const r = await whole(engine, 'neighbours_of', { id: 'e:W0500', k: 5 });
    expect(tableOf(r).rows).toHaveLength(5);
    expect(r.total).toBe(41);
    expect(tableOf(r).total).toBe(41);
    expect(tableOf(r).truncated).toBe(true);
    expect(r.scope).toContain('Officer: 41');
    for (const x of tableOf(r).rows) expect(x.cells.link).toBe(L.has_officer);
  });

  it('rows are ordered owners, officers, held, officer of; then name, then id; each link is one row', async () => {
    const g = graphOf([{ ...chip('c:S'), text: 'Subject Ltd' }, { ...chip('c:A'), text: 'Alpha' }, { ...chip('p:O'), text: 'Olive O.' }, { ...chip('c:H'), text: 'Held Ltd' }, { ...chip('c:Z'), text: 'Zulu' }], [
      edge('r:01', 'c:A', 'c:S', 5001, 7499), edge('o:01', 'p:O', 'c:S'), edge('r:02', 'c:S', 'c:H', 2501, 5000), edge('o:02', 'c:S', 'c:Z'), edge('r:03', 'c:Z', 'c:S', 7500, 10000),
    ]);
    const r = await whole(createPageEngine(g), 'neighbours_of', { id: 'c:S' });
    expect(tableOf(r).rows.map((x) => [x.node, x.cells.link])).toEqual([
      ['c:A', L.holds], ['c:Z', L.holds], ['p:O', L.officer_of], ['c:H', L.held_by], ['c:Z', L.has_officer],
    ]);
    expect(r.total).toBe(5);
    expect(r.scope).toContain('Ownership or control: 3');
    expect(r.scope).toContain('Officer: 2');
  });

  it('an unknown id is a not_found notice, not a throw; no neighbour is an empty notice that names both link types', async () => {
    const r = await whole(engine, 'neighbours_of', { id: 'c:NOPE' });
    expect(noticeOf(r)).toMatchObject({ level: 'refused', code: 'not_found' });
    expect(r.total).toBe(0);
    const lone = await whole(createPageEngine(graphOf([chip('c:A')], [])), 'neighbours_of', { id: 'c:A' });
    expect(noticeOf(lone)).toMatchObject({ level: 'info', code: 'no_rows' });
    expect(noticeOf(lone)!.text).toBe('No ownership or control link and no officer link in this graph touches this node.');
  });

  it('bounds: k 1 to 50, default 20; id required; any other key refused', async () => {
    expect(noticeOf(await whole(engine, 'neighbours_of', {}))).toMatchObject({ level: 'refused', code: 'bad_args' });
    expect(noticeOf(await whole(engine, 'neighbours_of', { id: LARK, n: 3 }))).toMatchObject({ level: 'refused' });
    for (const k of [0, 51, 1.5, '3']) expect(noticeOf(await whole(engine, 'neighbours_of', { id: LARK, k })), String(k)).toMatchObject({ level: 'refused' });
    expect((await whole(engine, 'neighbours_of', { id: 'e:W0500' })).args).toEqual({ id: 'e:W0500', k: 20 });
    expect(tableOf(await whole(engine, 'neighbours_of', { id: 'e:W0500' })).rows).toHaveLength(20);
    expect(tableOf(await whole(engine, 'neighbours_of', { id: 'e:W0500', k: 50 })).rows).toHaveLength(41);
  });

  it('a link whose other end is missing is left out of the rows and the counts', async () => {
    const g = graphOf([chip('c:A')], [edge('r:01', 'p:GHOST', 'c:A'), edge('o:01', 'c:A', 'e:GHOST')]);
    const r = await whole(createPageEngine(g), 'neighbours_of', { id: 'c:A' });
    expect(r.total).toBe(0);
  });

  it('protected persons stay masked on both ends', async () => {
    const prot = new Set(demo.nodes.filter((n) => n.text === 'Protected person').map((n) => n.id));
    const some = demo.edges.find((e) => prot.has(e.src))!;
    let seen = 0;
    for (const id of [some.src, some.dst]) {
      const r = await whole(engine, 'neighbours_of', { id, k: 50 });
      for (const row of tableOf(r).rows) {
        const n = row.cells.name as { id: string; text: string; sub: string | null };
        if (prot.has(n.id)) { seen++; expect(n.text).toBe('Protected person'); expect(n.sub).toBeNull(); }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------- find_anyone

describe('find_anyone: a company, person or entity by name; forgiving of case and partial names', () => {
  const engine = createPageEngine(demo);
  const rowsOf = (r: WholeResult) => tableOf(r).rows.map((x) => [x.node, (x.cells.name as { text: string }).text, x.cells.kind]);

  it('Harlow is found as an Entity by a partial name, any case', async () => {
    for (const q of ['Harlow Corporate Services Limited', 'harlow corporate', 'HARLOW', 'corporate services']) {
      const r = await whole(engine, 'find_anyone', { q });
      expect(rowsOf(r).map((x) => x[0]), q).toContain('e:W0500');
      expect(rowsOf(r).find((x) => x[0] === 'e:W0500')![2]).toBe('Entity');
    }
  });

  it('companies, people and entities all come back, never a protected person, never a sub text', async () => {
    const person = demo.nodes.find((n) => n.label === 'Person' && n.text !== 'Protected person')!;
    const r = await whole(engine, 'find_anyone', { q: person.text, k: 10 });
    expect(rowsOf(r).map((x) => x[0])).toContain(person.id);
    const co = await whole(engine, 'find_anyone', { q: 'Lark Shaw Retail' });
    expect(rowsOf(co)[0]).toEqual(['c:ZZ031600', 'Lark Shaw Retail Ltd', 'Company']);
    for (const q of ['Protected person', 'protected', 'person']) {
      const p = await whole(engine, 'find_anyone', { q, k: 10 });
      expect(JSON.stringify(p.ui), q).not.toContain('Protected person');
      for (const t of tables(p)) for (const row of t.rows) expect(demo.nodes.find((n) => n.id === row.node)!.text).not.toBe('Protected person');
    }
  });

  it('a company number finds the company; best match first (exact, prefix, word, inside), then name, then id; k cuts, total does not', async () => {
    expect(rowsOf(await whole(engine, 'find_anyone', { q: 'ZZ031600' }))[0]![0]).toBe('c:ZZ031600');
    const g = graphOf([{ ...chip('c:A'), text: 'Mid Zed Ltd' }, { ...chip('c:B'), text: 'Zed Ltd' }, { ...chip('e:C'), text: 'Zed Holdings' }, { ...chip('p:D'), text: 'Zed Z.' }], []);
    const r = await whole(createPageEngine(g), 'find_anyone', { q: 'zed', k: 2 });
    expect(rowsOf(r).map((x) => x[0])).toEqual(['e:C', 'c:B']);
    expect(r.total).toBe(4);
    expect(tableOf(r).truncated).toBe(true);
    expect(r.scope).toBe(W.agent.whole.scope.find_anyone);
  });

  it('no match is an empty notice and a total of 0; the bounds are refused, not clamped; q is required', async () => {
    const none = await whole(engine, 'find_anyone', { q: 'zzzqqq' });
    expect(none.total).toBe(0);
    expect(noticeOf(none)).toMatchObject({ level: 'info', code: 'no_rows' });
    for (const k of [0, 301, 1.5, '3']) expect(noticeOf(await whole(engine, 'find_anyone', { q: 'a', k })), String(k)).toMatchObject({ level: 'refused' });
    expect(noticeOf(await whole(engine, 'find_anyone', {}))).toMatchObject({ level: 'refused', code: 'bad_args' });
    expect(noticeOf(await whole(engine, 'find_anyone', { q: '   ' }))).toMatchObject({ level: 'refused', code: 'bad_args' });
    expect(noticeOf(await whole(engine, 'find_anyone', { q: 'x'.repeat(121) }))).toMatchObject({ level: 'refused', code: 'bad_args' });
    expect(noticeOf(await whole(engine, 'find_anyone', { q: 5 as unknown as string }))).toMatchObject({ level: 'refused', code: 'bad_args' });
    expect((await whole(engine, 'find_anyone', { q: 'harlow' })).args).toEqual({ q: 'harlow', k: 5 });
  });
});

describe('the tool ids and bounds the engine knows', () => {
  it('ten whole ids, bounds for the eight that take a number (company_view takes only an id)', () => {
    expect([...WHOLE_IDS]).toEqual(['dataset_stats', 'top_owners', 'loops_anywhere', 'held_outside_uk', 'suggest_companies', 'top_officers', 'find_anyone', 'neighbours_of', 'owner_view', 'company_view']);
    expect(WHOLE_BOUNDS).toEqual({
      top_owners: { key: 'k', min: 1, max: 100, default: 10 }, loops_anywhere: { key: 'n', min: 1, max: 20, default: 5 },
      held_outside_uk: { key: 'n', min: 1, max: 50, default: 10 }, suggest_companies: { key: 'k', min: 1, max: 10, default: 5 },
      top_officers: { key: 'k', min: 1, max: 100, default: 10 }, find_anyone: { key: 'k', min: 1, max: 300, default: 5 },
      neighbours_of: { key: 'k', min: 1, max: 50, default: 20 }, owner_view: { key: 'k', min: 1, max: 50, default: 12 },
    });
  });
});
