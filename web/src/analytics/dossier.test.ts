import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { ChainCard, Component, MiniGraph, Table } from '../contracts/ui';
import { parseUiPayload } from '../contracts/ui';
import { ownerLabel } from '../genui/psc';
import { chip, edge } from '../graph/testing/builders';
import { renderCypher, templateById } from '../relate/templates';
import { WEB } from '../testing/contracts';
import { OWNER_CARDS, buildDossier, ownerLabelOf } from './dossier';
import * as api from './index';
import { assertPublic, findLeaks } from './privacy';
import { A } from './text';
import { DATASET, FACTS, IDS, storyWorld } from './testing/testWorld';
import { makeWorld } from './world';
import type { CompanyFacts, Dossier, DossierBlockId, DossierResult, Facts } from './types';

const world = storyWorld();
const ok = (r: DossierResult): Dossier => {
  if (!r.ok) throw new Error(`not ok: ${r.code}`);
  return r.dossier;
};
const dossier = (id: string, w = world) => ok(buildDossier(w, id.slice(2)));
const comps = (d: Dossier, b: DossierBlockId): Component[] => d.blocks[b].ui?.components ?? [];
const BLOCKS: DossierBlockId[] = ['facts', 'holders', 'pscs', 'owners', 'loops', 'outside', 'group', 'similar', 'signals'];

describe('the two refusals', () => {
  it('bad_number: not 2 to 10 letters and digits', () => {
    for (const bad of ['', 'A', 'ZZ 1', 'c:ZZ100001', 'ZZ-1', 'ABCDEFGHIJK', '../etc']) expect(buildDossier(world, bad), JSON.stringify(bad)).toEqual({ ok: false, code: 'bad_number' });
  });
  it('not_in_dataset: a good number the dataset does not hold, and a number that names a person or an entity id', () => {
    expect(buildDossier(world, 'ZZ100099')).toEqual({ ok: false, code: 'not_in_dataset' });
    expect(buildDossier(world, 'W1')).toEqual({ ok: false, code: 'not_in_dataset' });
  });
  it('not_in_dataset too when the graph has the company and the facts do not (the page shows nothing it cannot back)', () => {
    const facts: Facts = { ...FACTS, companies: { ...FACTS.companies } };
    delete facts.companies[IDS.alder];
    expect(buildDossier(storyWorld(null, facts), 'ZZ100001')).toEqual({ ok: false, code: 'not_in_dataset' });
  });
  it('the number is case-insensitive', () => {
    expect(ok(buildDossier(world, 'zz100001')).company.id).toBe(IDS.alder);
  });
});

describe('the shape of a dossier', () => {
  const d = dossier(IDS.alder);
  it('has the company, its facts, its dataset and the nine blocks', () => {
    expect(d.company).toMatchObject({ id: IDS.alder, text: 'Alder Holdings Ltd' });
    expect(d.facts).toBe(FACTS.companies[IDS.alder]);
    expect(d.dataset).toBe(DATASET);
    expect(Object.keys(d.blocks).sort()).toEqual([...BLOCKS].sort());
    for (const b of BLOCKS) expect(d.blocks[b].id).toBe(b);
  });
  it('every payload is a valid ubograph-ui/1 payload', () => {
    for (const id of Object.values(IDS).filter((v) => v.startsWith('c:') && v !== IDS.ghost)) {
      for (const b of BLOCKS) {
        const ui = dossier(id).blocks[b].ui;
        if (ui) expect(() => parseUiPayload(JSON.parse(JSON.stringify(ui)))).not.toThrow();
      }
    }
  });
  it('each block carries the run of its own query, and the people card shows the holders run too', () => {
    const q = (b: DossierBlockId) => d.blocks[b].run.query.name;
    expect([q('facts'), q('holders'), q('pscs'), q('owners'), q('loops'), q('outside'), q('group'), q('similar'), q('signals')]).toEqual(
      ['company_facts', 'holders', 'holders', 'owners', 'loops', 'outside', 'group', 'similar_names', 'company_facts']);
    expect(d.blocks.owners.run.matches).toBe('checked');
    expect(d.blocks.holders.run.matches).toBeNull();
  });
  it('the shown Cypher is the template Cypher for this company, byte for byte', () => {
    const t = templateById('owners')!;
    expect(d.blocks.owners.run.query.text).toBe(renderCypher(t, { company: IDS.alder, n: 8 }).text);
    expect(d.blocks.owners.run.query.params).toEqual({ id: IDS.alder });
  });
  it('without a runs file every block still builds and every run reads not built', () => {
    const none = dossier(IDS.alder, storyWorld(null));
    for (const b of BLOCKS) expect(none.blocks[b].run.state).toBe('not_built');
    expect(none.pscs).toEqual(d.pscs);
  });
});

describe('direct holders and the people with significant control', () => {
  const d = dossier(IDS.alder);
  it('lists the CONTROLS links into the company in edge order, never an officer link', () => {
    expect(d.holders.map((h) => h.holder.id)).toEqual([IDS.jane, IDS.secret]);
    expect(d.holders.map((h) => h.kind)).toEqual(['person', 'person']);
    expect(d.holders[0]!.band).toEqual({ lo: 7500, hi: 10000, text: '75 percent or more' });
    expect(JSON.stringify(d)).not.toContain('o:001');
    expect(dossier(IDS.alderTrading).holders.map((h) => [h.holder.id, h.kind])).toEqual([[IDS.alder, 'company'], [IDS.omar, 'person']]);
    expect(dossier(IDS.jersey).holders.map((h) => h.kind)).toEqual(['entity', 'entity']);
  });
  it('a person reads from the chip, the label is the one rule, and also lists the other companies of the same reach group', () => {
    const jane = d.pscs.find((p) => p.person.id === IDS.jane)!;
    expect(jane).toMatchObject({ label: 'ubo', also: [IDS.nine] });
    expect(jane.band).toEqual({ lo: 7500, hi: 10000, text: '75 percent or more' });
    expect(jane.edge.dst).toBe(IDS.alder);
  });
  it('S3: also includes the person\'s own other companies, since the person is in the reach group, and never the company on the page', () => {
    const extra = 'c:ZZ100090';
    const g: GraphData = {
      nodes: [...world.graph.nodes, chip(extra, 'Own Other Ltd')],
      edges: [...world.graph.edges, edge('r:901', IDS.jane, extra, 2501, 5000)],
      layout: {},
    };
    const facts: Facts = { ...FACTS, companies: { ...FACTS.companies, [extra]: FACTS.companies[IDS.alder]! } };
    const w = makeWorld({ graph: g, facts, runs: null });
    const jane = dossier(IDS.alder, w).pscs.find((p) => p.person.id === IDS.jane)!;
    expect(jane.also).toEqual([IDS.nine, extra]); // one company of her own, one of the other member of her group
    expect(dossier(extra, w).pscs[0]!.also).toEqual([IDS.alder, IDS.nine]); // seen from her other company, the first one shows up
  });
  it('S3: a not ranked or protected person gets no also list even when they control other companies', () => {
    const extra = 'c:ZZ100091';
    const g: GraphData = {
      nodes: [...world.graph.nodes, chip(extra, 'Other Ltd')],
      edges: [...world.graph.edges, edge('r:902', IDS.sam, extra, 7500, 10000), edge('r:903', IDS.secret, extra, 7500, 10000)],
      layout: {},
    };
    const facts: Facts = { ...FACTS, persons: { ...FACTS.persons, [IDS.sam]: { not_ranked: 1, reach: 7 }, [IDS.secret]: { protected: 1, reach: 7 } }, reach: { '7': [IDS.jane, IDS.jane2, IDS.sam, IDS.secret] } };
    const w = makeWorld({ graph: g, facts, runs: null });
    expect(dossier(IDS.unranked, w).pscs[0]).toMatchObject({ label: 'not_ranked', also: [] });
    expect(dossier(IDS.alder, w).pscs.find((p) => p.person.id === IDS.secret)).toMatchObject({ label: 'protected', also: [] });
    // and their companies never leak into someone else's list either
    expect(dossier(IDS.alder, w).pscs.find((p) => p.person.id === IDS.jane)!.also).toEqual([IDS.nine]);
  });
  it('a protected person: no name, no nationality, no also list, anywhere in the dossier', () => {
    const p = d.pscs.find((x) => x.person.id === IDS.secret)!;
    expect(p).toMatchObject({ label: 'protected', also: [] });
    expect(p.person).toMatchObject({ text: A.company.pscs.labels.protected, sub: null });
    expect(JSON.stringify(d)).not.toMatch(/Real Secret Name|Spanish|lives in Spain/);
    expect(JSON.stringify(dossier(IDS.alderTrading))).not.toMatch(/Real Secret Name|Spanish/);
  });
  it('a person who is not ranked gets a neutral label and no also list, though the reach group is in the data', () => {
    const p = dossier(IDS.unranked).pscs[0]!;
    expect(p).toMatchObject({ label: 'not_ranked', also: [] });
  });
  it('a person holding a company only through significant influence is a beneficial owner by the rule (one link, a text band)', () => {
    expect(dossier(IDS.influence).pscs[0]).toMatchObject({ label: 'ubo' });
  });
  it('a minority person in one link is "connected" below the line', () => {
    const lowEdge = { ...edge('r:900', IDS.omar, IDS.lonely, 0, 2500), text: 'another kind of control' };
    const g: GraphData = { nodes: [...world.graph.nodes], edges: [...world.graph.edges, lowEdge], layout: {} };
    const w = makeWorld({ graph: g, facts: FACTS, runs: null });
    expect(dossier(IDS.lonely, w).pscs[0]).toMatchObject({ label: 'connected' });
    expect(dossier(IDS.lonely, w).blocks.pscs.status).toBe('ok');
  });
  it('a company with no holder has empty holders and people blocks and no ui', () => {
    const l = dossier(IDS.lonely);
    for (const b of ['holders', 'pscs'] as const) expect(l.blocks[b]).toMatchObject({ status: 'empty', ui: null });
    expect(l.holders).toEqual([]);
    expect(l.pscs).toEqual([]);
  });
  it('the holders block draws one band bar for each holder, with a range and never an exact figure', () => {
    const c = comps(d, 'holders')[0]!;
    expect(c.kind).toBe('band_chart');
    if (c.kind !== 'band_chart') return;
    expect(c.mode).toBe('band');
    expect(c.bars.map((b) => b.edge_ids)).toEqual(d.holders.map((h) => [h.edge.id]));
    expect(c.bars.every((b) => b.value === null)).toBe(true);
    expect(c.bars[1]!.node).toBeNull(); // the protected person has no node chip on the chart
    expect(c.bars[1]!.label).toBe(A.company.pscs.labels.protected);
  });
});

describe('who controls it (the full chains)', () => {
  const d = dossier(IDS.alderTrading);
  const cards = comps(d, 'owners') as ChainCard[];
  it('is one owners chain card for each top owner, the strongest first', () => {
    expect(cards.every((c) => c.kind === 'chain_card' && c.variant === 'owners')).toBe(true);
    expect(cards.map((c) => c.hops[0]!.node.id)).toEqual([IDS.jane, IDS.omar, IDS.secret]);
    expect(cards.map((c) => c.title)).toEqual(['Chain 1', 'Chain 2', 'Chain 3']);
    expect(d.blocks.owners.status).toBe('ok');
  });
  it('the label is the rule on the whole chain: a long chain is judged by its range, not its first link', () => {
    expect(cards.map((c) => ownerLabel(c))).toEqual(['ubo', 'ubo', 'connected']); // the bare rule, as Explore calls it
    expect(cards.map((c) => ownerLabelOf(world, c))).toEqual(['ubo', 'ubo', null]); // the dossier: a protected person is never labelled
    const brook = comps(dossier(IDS.brook), 'owners')[0] as ChainCard;
    expect(brook.layers).toBe(3);
    expect(brook.effective).not.toBeNull();
    expect(ownerLabelOf(world, brook)).toBe('connected'); // 25 percent of 25 percent of 25 percent: the first link alone would say ubo
  });
  it('M1: a person who is not ranked gets no owner label on the chain card, though the same chain is above 25 percent', () => {
    const card = comps(dossier(IDS.unranked), 'owners')[0] as ChainCard;
    expect(card.hops[0]!.node.id).toBe(IDS.sam);
    expect(ownerLabel(card)).toBe('ubo'); // the bare rule would say so
    expect(ownerLabelOf(world, card)).toBeNull();
    expect(dossier(IDS.unranked).pscs[0]!.label).toBe('not_ranked'); // and the people card agrees with the chain card
  });
  it('M1: the dossier label of a ranked person is the bare rule, and the people card agrees with the chain card for every company', () => {
    for (const id of Object.values(IDS).filter((v) => v.startsWith('c:') && v !== IDS.ghost)) {
      const d = dossier(id);
      for (const c of comps(d, 'owners') as ChainCard[]) {
        const row = c.layers === 1 ? d.pscs.find((p) => p.person.id === c.hops[0]!.node.id) : undefined;
        if (!row) continue;
        expect(ownerLabelOf(world, c), `${id} ${row.person.id}`).toBe(row.label === 'ubo' || row.label === 'connected' ? row.label : null);
      }
    }
  });
  it('a protected person at the top of a chain is not named', () => {
    expect(cards[2]!.hops[0]!.node).toMatchObject({ text: A.company.pscs.labels.protected, sub: null });
  });
  it('an empty answer is status empty with no ui', () => {
    expect(dossier(IDS.lonely).blocks.owners).toMatchObject({ status: 'empty', ui: null });
  });
  it('more chains than a payload can hold: the strongest are shown and the block says truncated', () => {
    const people = Array.from({ length: 11 }, (_, i) => `p:T${String(i).padStart(2, '0')}`);
    const g: GraphData = {
      nodes: [chip('c:ZZ1', 'Many Ltd'), ...people.map((p) => chip(p))],
      edges: people.map((p, i) => ({ ...edge(`r:${100 + i}`, p, 'c:ZZ1', 5001 + i, 7499), text: 'more than 50 and under 75 percent' })),
      layout: {},
    };
    const facts: Facts = { ...FACTS, companies: { 'c:ZZ1': FACTS.companies[IDS.alder]! } , persons: {}, reach: {} };
    const big = dossier('c:ZZ1', makeWorld({ graph: g, facts, runs: null }));
    expect(comps(big, 'owners')).toHaveLength(OWNER_CARDS);
    expect(big.blocks.owners.status).toBe('truncated');
    expect(OWNER_CARDS).toBeLessThanOrEqual(8); // parseUiPayload holds at most 8 components
    expect((comps(big, 'owners')[0] as ChainCard).hops[0]!.node.id).toBe('p:T10'); // the strongest first
  });
});

describe('loops, owners outside the UK, group, similar names', () => {
  it('loops: one mini graph in the loop layout with the companies and links of every loop through it', () => {
    const l = dossier(IDS.loopA).blocks.loops;
    const g = l.ui!.components[0] as MiniGraph;
    expect(l.status).toBe('ok');
    expect(g).toMatchObject({ kind: 'mini_graph', layout: 'loop', focus: IDS.loopA });
    expect(g.nodes.map((n) => n.id).sort()).toEqual([IDS.loopA, IDS.loopB, IDS.loopC]);
    expect(g.edges).toHaveLength(3);
    expect(dossier(IDS.alder).blocks.loops).toMatchObject({ status: 'empty', ui: null });
  });
  it('outside: a table of who, where it is registered and how many layers', () => {
    const o = dossier(IDS.jerseySole).blocks.outside;
    const t = o.ui!.components[0] as Table;
    expect(t.columns.map((c) => c.key)).toEqual(['rank', 'who', 'country', 'layers']);
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0]!.cells).toMatchObject({ country: 'Jersey', layers: 1 });
    expect(dossier(IDS.alder).blocks.outside.status).toBe('empty');
  });
  it('group: the other companies, nearest first, and the size from the facts', () => {
    const g = dossier(IDS.g0);
    const t = g.blocks.group.ui!.components[0] as Table;
    expect(t.rows.map((r) => r.node)).toEqual([IDS.g1, IDS.g2, IDS.g3]);
    expect(g.facts.group).toEqual(['G1', 4]);
    expect(dossier(IDS.lonely).blocks.group.status).toBe('empty');
    expect(dossier(IDS.g3).facts.cut_below).toBe(3);
  });
  it('similar names: rows with the node and the per-mille score, company rows first as filed, the empty case says empty', () => {
    const d = dossier(IDS.alder);
    expect(d.similar.map((s) => [s.node.id, s.score])).toEqual([[IDS.alderTrading, 912], ['e:E1', 903]]);
    expect(d.blocks.similar).toMatchObject({ status: 'ok', ui: null });
    expect(dossier(IDS.alderTrading).blocks.similar.status).toBe('empty');
  });
  it('similar names: a node that is not in the graph is dropped, never shown as a bare id', () => {
    const facts: Facts = { ...FACTS, companies: { ...FACTS.companies, [IDS.alder]: { ...FACTS.companies[IDS.alder]!, similar: [['c:ZZ999999', 950], [IDS.alderTrading, 912]] } } };
    expect(dossier(IDS.alder, storyWorld(null, facts)).similar.map((s) => s.node.id)).toEqual([IDS.alderTrading]);
  });
});

describe('signals', () => {
  it('the block lists the signals and is empty when there are none', () => {
    const d = dossier(IDS.jerseySole);
    expect(d.signals.map((s) => s.code)).toEqual(['single_controller_75', 'control_outside_uk', 'address_shared_20plus', 'status_not_active']);
    expect(d.blocks.signals.status).toBe('ok');
    expect(dossier(IDS.alderTrading).blocks.signals.status).toBe('empty');
  });
});

describe('privacy over every view model (sec 8 items 1, 3, 5, 8)', () => {
  const companies = Object.keys(FACTS.companies);
  it('no reach id, register path, birth word, exact percent or officer in any dossier', () => {
    for (const id of companies) {
      const d = dossier(id);
      expect(findLeaks(d), id).toEqual([]);
      expect(() => assertPublic(d, id)).not.toThrow();
    }
  });
  it('no raw reach number or group key of a person in a dossier', () => {
    for (const id of companies) expect(JSON.stringify(dossier(id))).not.toMatch(/"(reach|not_ranked|protected)":/);
  });
  it('no person anchor: no href, no link, no route in the view model', () => {
    for (const id of companies) expect(JSON.stringify(dossier(id))).not.toMatch(/href|#\/person|#\/explore/);
  });
  it('the people of a dossier read only as name, nationality, residence: no title, no middle name', () => {
    for (const id of companies) for (const p of dossier(id).pscs) expect(Object.keys(p.person).sort()).toEqual(['badge', 'id', 'label', 'sub', 'text']);
  });
});

describe('the speed of one dossier', () => {
  it('the slowest company of the 9,600-node demo graph builds in under 100 ms (actual printed)', () => {
    const g = JSON.parse(readFileSync(join(WEB, 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
    const base: CompanyFacts = FACTS.companies[IDS.alder]!;
    const companies = Object.fromEntries(g.nodes.filter((n) => n.label === 'Company').map((n) => [n.id, base]));
    const facts: Facts = { ...FACTS, companies, persons: {}, entities: {}, reach: {} };
    const w = makeWorld({ graph: g, facts, runs: null });
    let worst = { ms: 0, id: '' };
    for (const id of Object.keys(companies)) {
      const t0 = performance.now();
      const r = buildDossier(w, id.slice(2));
      const ms = performance.now() - t0;
      expect(r.ok).toBe(true);
      if (ms > worst.ms) worst = { ms, id };
    }
    console.log(`worst demo dossier: ${worst.id} ${worst.ms.toFixed(1)} ms over ${Object.keys(companies).length} companies`);
    expect(worst.ms).toBeLessThan(100);
  });
});

describe('the analytics index exports the whole API of the design, built (no stub throws "not built")', () => {
  it('every function is there and the dossier builds through it', () => {
    for (const name of ['loadWorld', 'useWorld', 'companyIdOf', 'buildDossier', 'signalsOf', 'runFor', 'personText', 'measurePage'] as const) expect(typeof api[name], name).toBe('function');
    expect(api.companyIdOf('zz100001')).toBe(IDS.alder);
    expect(api.buildDossier(world, 'ZZ100001').ok).toBe(true);
    expect(api.signalsOf(world, IDS.lonely).map((s) => s.code)).toContain('no_psc_registered');
    expect(api.runFor('owners', null, IDS.alder).state).toBe('not_built');
    expect(api.personText({ label: 'Person', text: 'Jane D.', sub: null })).toBe('Jane D.');
  });
});
