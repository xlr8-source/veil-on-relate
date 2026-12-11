// fixed.ts: the text of a FixedRef comes from bundled contracts only (RELATE-DESIGN sec 1.2, S2-wiring-design sec 8 W3 row). Every template at every
// allowed int, every QUERIES id, every helper; an unknown ref throws; the tool source is not built. planFixed turns a ref and the caller's params into
// the statements the client posts, one statement per message, each one a fixed text, with the params each statement uses and nothing else.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { QUERIES } from '../../analytics/runs';
import type { QueryId } from '../../analytics/types';
import type { JsonObject } from '../../contracts/common';
import { COMPANY_GRAPH_QUERIES, INSIGHT_QUERIES } from '../../insights/queries';
import { TEMPLATES, renderCypher } from '../../relate/templates';
import { HELPER_TEXTS, fixedTexts, splitStatements, type HelperId } from './exec';
import { fixedText, planFixed, resultOf, stepParams, HELPER_PARAMS } from './fixed';
import type { FixedRef } from './runner';
import { RelateTabError } from './runner';

const C = 'c:ZZ000501';
const thrown = (f: () => unknown): RelateTabError => {
  try { f(); } catch (e) { return e as RelateTabError; }
  throw new Error('did not throw');
};
const allowed = fixedTexts();

describe('fixedText', () => {
  it('every template at every allowed int value: exactly renderCypher, and a fixed text', () => {
    let n = 0;
    for (const t of TEMPLATES.items) {
      const int = t.fields.find((f) => f.type === 'int');
      const values = int ? Array.from({ length: int.max! - int.min! + 1 }, (_, i) => int.min! + i) : [null];
      for (const v of values) {
        const given = Object.fromEntries(t.fields.map((f, i) => [f.key, f.type === 'company' ? (i === 0 ? C : 'c:ZZ000777') : v!]));
        const got = fixedText({ source: 'template', id: t.id, values: given });
        expect(got).toEqual(renderCypher(t, given));
        expect(allowed.has(got.text), `${t.id} ${v}`).toBe(true);
        n++;
      }
    }
    expect(n).toBe(8 + 4);
  });
  it('a template int left out takes its default (owners: 8 layers)', () => {
    const owners = TEMPLATES.items.find((t) => t.id === 'owners')!;
    expect(fixedText({ source: 'template', id: 'owners', values: { company: C } }).text).toBe(renderCypher(owners, { company: C, n: 8 }).text);
  });
  it('template values are checked: a bad company id, layers out of range, the same pair, a float are bad_params; an unknown template is not_fixed', () => {
    for (const values of [{ company: 'MATCH (n) DELETE n', n: 3 }, { company: C, n: 9 }, { company: C, n: 0 }, { company: C, n: 2.5 }, { company: 'p:X1', n: 3 }]) {
      expect(thrown(() => fixedText({ source: 'template', id: 'owners', values })).code, JSON.stringify(values)).toBe('bad_params');
    }
    expect(thrown(() => fixedText({ source: 'template', id: 'path', values: { a: C, b: C } })).code).toBe('bad_params');
    for (const id of ['nope', '__proto__', 'constructor', '']) expect(thrown(() => fixedText({ source: 'template', id, values: { company: C } })).refusal, id).toBe('not_fixed');
  });
  it('every QUERIES id: its own text with the $$ tokens written in from its params, every statement a fixed text', () => {
    for (const q of Object.values(QUERIES)) {
      const got = fixedText({ source: 'analytics', id: q.id });
      expect(got.name).toBe(q.id);
      expect(got.text).not.toContain('$$');
      expect(got.text).toBe(q.text.replace(/\$\$(\w+)\$\$/g, (_m, k: string) => String(q.params[k])));
      expect(got.params).toEqual(q.params);
      for (const s of splitStatements(got.text)) expect(allowed.has(s), `${q.id}: ${s.slice(0, 40)}`).toBe(true);
    }
  });
  it('owners as an analytics query renders its 8 layers the same way the template does', () => {
    const owners = TEMPLATES.items.find((t) => t.id === 'owners')!;
    expect(fixedText({ source: 'analytics', id: 'owners' }).text).toBe(renderCypher(owners, { company: C, n: 8 }).text);
  });
  it('every helper: the HELPER_TEXTS string itself (imported, never retyped), a fixed text', () => {
    for (const id of Object.keys(HELPER_TEXTS) as HelperId[]) {
      const got = fixedText({ source: 'helper', id });
      expect(got).toEqual({ name: id, text: HELPER_TEXTS[id], params: {} });
      expect(allowed.has(got.text)).toBe(true);
    }
  });
  it('the Insights v2 reads: the parameter-free ones take no parameter at all, the two company reads take exactly one company id, and each variable-length hop is capped at 8 (that no text writes is proven by the sweeps in exec.test.ts)', () => {
    const withCompany = ['insight_company_up', 'insight_company_down'] as const;
    const insights = (Object.keys(HELPER_TEXTS) as HelperId[]).filter((id) => id.startsWith('insight_'));
    expect([...insights].sort()).toEqual([...INSIGHT_QUERIES, ...COMPANY_GRAPH_QUERIES].sort());
    for (const id of insights) {
      const ref: FixedRef = { source: 'helper', id };
      const text = HELPER_TEXTS[id];
      for (const m of text.matchAll(/\*\d*\.\.(\d+)/g)) expect(Number(m[1]), id).toBeLessThanOrEqual(8);
      expect(thrown(() => planFixed(ref, { q: 'x' })).code, id).toBe('bad_params');
      expect(thrown(() => planFixed(ref, { ids: [] })).code, id).toBe('bad_params');
      if ((withCompany as readonly string[]).includes(id)) continue;
      expect(planFixed(ref, {}).steps, id).toEqual([{ text, params: {}, from: {} }]);
      expect(thrown(() => planFixed(ref, { company: 'c:ZZ030011' })).code, id).toBe('bad_params');
    }
    for (const id of withCompany) {
      const ref: FixedRef = { source: 'helper', id };
      expect(planFixed(ref, { company: 'c:ZZ030011' }).steps).toEqual([{ text: HELPER_TEXTS[id], params: { company: 'c:ZZ030011' }, from: {} }]);
      expect(thrown(() => planFixed(ref, {})).code, id).toBe('bad_params');
      for (const bad of [{ company: 'p:W0001' }, { company: 'c:' }, { company: 'c:ZZ 1' }, { company: 5 }, { company: ['c:ZZ030011'] }, { company: 'c:ZZ030011', extra: 1 }]) {
        expect(thrown(() => planFixed(ref, bad as JsonObject)).code, `${id} ${JSON.stringify(bad)}`).toBe('bad_params');
      }
      expect(HELPER_TEXTS[id], id).toContain('$company');
    }
  });
  it('the company reads end in a LIMIT (200 paths up, 41 links down: the pane draws 40 and says and more for the 41st); the bounded list reads keep their own LIMIT 2000', () => {
    expect(HELPER_TEXTS.insight_company_up).toMatch(/ORDER BY length\(p\), ids, edges LIMIT 200$/);
    expect(/LIMIT 41$/.test(HELPER_TEXTS.insight_company_down)).toBe(true);
    expect(/LIMIT 2000$/.test(HELPER_TEXTS.insight_loops)).toBe(true);
  });
  it('an unknown analytics or helper id is refused not_fixed (own keys only: no prototype names)', () => {
    for (const id of ['nope', '__proto__', 'toString', 'hasOwnProperty', 'constructor']) {
      expect(thrown(() => fixedText({ source: 'analytics', id: id as QueryId })).refusal, id).toBe('not_fixed');
      expect(thrown(() => fixedText({ source: 'helper', id: id as HelperId })).refusal, id).toBe('not_fixed');
    }
    expect(thrown(() => fixedText({ source: 'nope' } as unknown as FixedRef)).refusal).toBe('not_fixed');
  });
  it("the tool source still says not built (the agent's tools are templates)", () => {
    const e = thrown(() => fixedText({ source: 'tool', id: 'owners_of' }));
    expect(e).toBeInstanceOf(RelateTabError);
    expect(e.message).toMatch(/^not built/);
  });
  it('type level: the helper ids of FixedRef are exactly the keys of HELPER_TEXTS, and HELPER_PARAMS covers each', () => {
    type RefHelper = Extract<FixedRef, { source: 'helper' }>['id'];
    expectTypeOf<RefHelper>().toEqualTypeOf<HelperId>();
    expect(Object.keys(HELPER_PARAMS).sort()).toEqual(Object.keys(HELPER_TEXTS).sort());
  });
});

describe('planFixed: one statement per message, the params each statement uses', () => {
  const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `c:ZZ${String(i).padStart(6, '0')}`);
  it('a template: one step with the rendered params; params from the caller must be empty', () => {
    const p = planFixed({ source: 'template', id: 'owners', values: { company: C, n: 3 } }, {});
    expect(p.steps).toEqual([{ text: fixedText({ source: 'template', id: 'owners', values: { company: C, n: 3 } }).text, params: { id: C }, from: {} }]);
    expect(p.outputs).toEqual([0]);
    expect(thrown(() => planFixed({ source: 'template', id: 'owners', values: { company: C, n: 3 } }, { id: 'c:OTHER' })).code).toBe('bad_params');
  });
  it('helpers: the documented params only (ids up to 300 node ids, q 1 to 120 characters, the rest none)', () => {
    expect(planFixed({ source: 'helper', id: 'nbr_hop' }, { ids: ids(300) }).steps[0]!.params).toEqual({ ids: ids(300) });
    expect(planFixed({ source: 'helper', id: 'group_edges' }, { ids: [C] }).steps[0]!.params).toEqual({ ids: [C] });
    expect(planFixed({ source: 'helper', id: 'find_company' }, { q: 'ltd' }).steps[0]!.params).toEqual({ q: 'ltd' });
    expect(planFixed({ source: 'helper', id: 'find_company' }, { q: 'x'.repeat(120) }).steps[0]!.params).toEqual({ q: 'x'.repeat(120) });
    for (const id of ['all_links', 'all_nodes', 'counts_nodes', 'counts_rels'] as const) expect(planFixed({ source: 'helper', id }, {}).steps[0]!.params).toEqual({});
    // AI-BRAIN B1: the ten whole-graph helpers. find_anyone takes `q` (1 to 120), the two typed neighbour helpers `ids` (up to 300), the other seven nothing.
    expect(planFixed({ source: 'helper', id: 'find_anyone' }, { q: 'x'.repeat(120) }).steps[0]!.params).toEqual({ q: 'x'.repeat(120) });
    for (const id of ['nbr_typed_out', 'nbr_typed_in'] as const) expect(planFixed({ source: 'helper', id }, { ids: ids(300) }).steps[0]!.params).toEqual({ ids: ids(300) });
    for (const id of ['entity_countries', 'top_holders', 'holder_total', 'officer_counts', 'officer_total', 'board_right', 'deepest_chain'] as const) {
      expect(planFixed({ source: 'helper', id }, {}).steps[0]!.params).toEqual({});
    }
    const bad: [HelperId, JsonObject][] = [
      ['nbr_hop', { ids: ids(301) }], ['nbr_hop', {}], ['nbr_hop', { ids: 'c:ZZ000101' }], ['nbr_hop', { ids: [1] }], ['nbr_hop', { ids: [''] }], ['nbr_hop', { ids: ['x'.repeat(65)] }],
      ['nbr_hop', { ids: [C], extra: 1 }], ['group_edges', { ids: ids(301) }], ['find_company', { q: '' }], ['find_company', { q: 'x'.repeat(121) }],
      ['find_company', { q: 3 }], ['find_company', {}], ['all_links', { ids: [C] }], ['counts_nodes', { x: 1 }],
      ['find_anyone', {}], ['find_anyone', { q: '' }], ['find_anyone', { q: 'x'.repeat(121) }], ['find_anyone', { q: 3 }], ['find_anyone', { q: 'ltd', k: 5 }], ['find_anyone', { ids: [C] }],
      ['nbr_typed_out', {}], ['nbr_typed_out', { ids: ids(301) }], ['nbr_typed_out', { ids: 'c:ZZ000101' }], ['nbr_typed_out', { ids: [1] }], ['nbr_typed_out', { ids: [C], q: 'x' }],
      ['nbr_typed_in', {}], ['nbr_typed_in', { ids: [''] }], ['nbr_typed_in', { ids: ['x'.repeat(65)] }], ['nbr_typed_in', { ids: [C], extra: 1 }],
      ['top_holders', { k: 1 }], ['holder_total', { ids: [C] }], ['officer_counts', { q: 'x' }], ['officer_total', { x: 1 }], ['board_right', { ids: [C] }], ['deepest_chain', { id: C }], ['entity_countries', { q: 'x' }],
    ];
    for (const [id, params] of bad) expect(thrown(() => planFixed({ source: 'helper', id }, params)).code, `${id} ${JSON.stringify(params).slice(0, 60)}`).toBe('bad_params');
  });
  it('analytics: each statement gets the params it names, from the caller or the declared value; a missing placeholder or an unknown key is bad_params', () => {
    const facts = planFixed({ source: 'analytics', id: 'company_facts' }, { id: C });
    expect(facts.steps.map((s) => s.params)).toEqual([{ id: C }]);
    const group = planFixed({ source: 'analytics', id: 'group' }, { id: C });
    expect(group.steps[0]!.params).toEqual({ id: C, limit: 200 });
    const path = planFixed({ source: 'analytics', id: 'path' }, { a: C, b: 'c:ZZ000777' });
    expect(path.steps[0]!.params).toEqual({ a: C, b: 'c:ZZ000777' });
    expect(planFixed({ source: 'analytics', id: 'company_links' }, {}).steps[0]!.params).toEqual({});
    expect(thrown(() => planFixed({ source: 'analytics', id: 'company_facts' }, {})).code).toBe('bad_params');
    expect(thrown(() => planFixed({ source: 'analytics', id: 'company_facts' }, { id: C, text: 'MATCH (n) DELETE n' })).code).toBe('bad_params');
  });
  it('analytics: a caller can never set a $$token$$ (owners and path keep depth 8; max_depth from the caller is bad_params)', () => {
    for (const [id, p] of [['owners', { id: C }], ['path', { a: C, b: 'c:ZZ000777' }]] as const) {
      const base = planFixed({ source: 'analytics', id }, p).steps.map((s) => s.text);
      expect(base.every((t) => !t.includes('$$')), id).toBe(true);
      for (const n of [1, 3, 8, 9]) expect(thrown(() => planFixed({ source: 'analytics', id }, { ...p, max_depth: n })).code, `${id} ${n}`).toBe('bad_params');
    }
  });
  it('analytics: only the $name placeholders are the caller\'s, each checked (company ids, q 1 to 120 characters, two different path ends)', () => {
    const long = `c:${'A'.repeat(33)}`;
    expect(planFixed({ source: 'analytics', id: 'search' }, { q: 'x'.repeat(120) }).steps[0]!.params).toEqual({ q: 'x'.repeat(120) });
    expect(planFixed({ source: 'analytics', id: 'holders' }, { id: `c:${'A'.repeat(32)}` }).steps[0]!.params).toEqual({ id: `c:${'A'.repeat(32)}` });
    const bad: [QueryId, JsonObject][] = [
      ['group', { id: C, limit: 1e9 }], ['group', { id: C, limit: 200 }], ['ubo_paths', { path_cap: 'x' }], ['cycles_all', { path_cap: 200000 }],
      ['similar_names', { id: C, v: [0.5, 0.25] }], ['company_facts', { id: 'p:ZZ000501' }], ['company_facts', { id: 'c:' }], ['company_facts', { id: long }],
      ['company_facts', { id: 3 }], ['company_facts', { id: { id: C } }], ['company_facts', { id: [C] }], ['company_facts', { id: `${C}\n` }],
      ['search', { q: '' }], ['search', { q: 'x'.repeat(121) }], ['search', { q: 'x'.repeat(200_000) }], ['search', { q: 3 }], ['search', { q: ['ltd'] }],
      ['path', { a: C, b: C }], ['path', { a: C, b: 'Halden' }], ['path', { a: C }],
    ];
    for (const [id, params] of bad) expect(thrown(() => planFixed({ source: 'analytics', id }, params)).code, `${id} ${JSON.stringify(params).slice(0, 60)}`).toBe('bad_params');
  });
  it('the steps hold a copy of the params as checked: a caller that changes its own object or arrays after planFixed changes nothing', () => {
    const list = ids(300);
    const nbr = planFixed({ source: 'helper', id: 'nbr_hop' }, { ids: list });
    list.push(...ids(700));
    list[0] = 'c:CHANGED';
    expect(nbr.steps[0]!.params).toEqual({ ids: ids(300) });
    const given: { q: string } = { q: 'ltd' };
    const find = planFixed({ source: 'helper', id: 'find_company' }, given);
    given.q = 'x'.repeat(5000);
    expect(find.steps[0]!.params).toEqual({ q: 'ltd' });
    const facts: { id: string } = { id: C };
    const plan = planFixed({ source: 'analytics', id: 'company_facts' }, facts);
    facts.id = 'c:OTHER';
    expect(plan.steps[0]!.params).toEqual({ id: C });
  });
  it('params that are not plain JSON are bad_params for every source (class, NaN, a cycle, a hole, a JSON __proto__ key)', () => {
    const cyc: { ids: unknown[] } = { ids: [] };
    cyc.ids.push(cyc);
    const holes = [C, C];
    delete holes[0];
    const proto = JSON.parse(`{"__proto__": {"ids": ["${C}"]}, "q": "ltd"}`) as JsonObject;
    const cases: unknown[] = [{ ids: [new Date()] }, { q: Number.NaN }, { ids: [Number.POSITIVE_INFINITY] }, cyc, { ids: holes }, proto, { ids: new Map() }];
    for (const params of cases) {
      for (const ref of [{ source: 'helper', id: 'nbr_hop' }, { source: 'helper', id: 'find_company' }, { source: 'analytics', id: 'search' }, { source: 'template', id: 'owners', values: { company: C, n: 3 } }] as FixedRef[]) {
        expect(thrown(() => planFixed(ref, params as JsonObject)).code, `${ref.source} ${ref.id}`).toBe('bad_params');
      }
    }
  });
  it('counts: two statements, two messages, both are the result (as the recorded run: 3 + 3 rows)', () => {
    const p = planFixed({ source: 'analytics', id: 'counts' }, {});
    expect(p.steps.map((s) => s.text)).toEqual([HELPER_TEXTS.counts_nodes, HELPER_TEXTS.counts_rels]);
    expect(p.outputs).toEqual([0, 1]);
    const r = resultOf(p, [{ columns: ['l', 'k'], rows: [{ l: ['Company'], k: 5 }] }, { columns: ['t', 'k'], rows: [{ t: 'CONTROLS', k: 4 }] }]);
    expect(r).toEqual({ columns: ['l', 'k', 't'], rows: [{ l: ['Company'], k: 5 }, { t: 'CONTROLS', k: 4 }] });
  });
  it('similar_names: step 2 takes $v from step 1 as the plain list of the vector (W2 contract a), and only step 2 is the result', () => {
    const p = planFixed({ source: 'analytics', id: 'similar_names' }, { id: C });
    expect(p.steps.length).toBe(2);
    expect(p.steps[0]!.params).toEqual({ id: C });
    expect(p.steps[1]!.from).toEqual({ v: { step: 0, col: 'v' } });
    expect(p.outputs).toEqual([1]);
    const values = [0.5, 0.25];
    expect(stepParams(p.steps[1]!, [{ columns: ['v'], rows: [{ v: { dim: 2, type: 'FLOAT32', values } }] }])).toEqual({ v: values });
    expect(stepParams(p.steps[1]!, [{ columns: ['v'], rows: [{ v: values }] }])).toEqual({ v: values });
    for (const rows of [[], [{ v: null }], [{ v: 'x' }]] as JsonObject[][]) {
      expect(thrown(() => stepParams(p.steps[1]!, [{ columns: ['v'], rows }])).code).toBe('bad_params');
    }
  });
  it('every statement of every plan is a fixed text', () => {
    const fill: Record<string, JsonObject> = { company_facts: { id: C }, holders: { id: C }, owners: { id: C }, loops: { id: C }, outside: { id: C }, group: { id: C }, similar_names: { id: C }, path: { a: C, b: 'c:ZZ000777' }, search: { q: 'holdings' } };
    const placeholders: JsonObject = { $company: C, $person: 'p:W0001', $entity: 'e:W0602' };
    for (const q of Object.values(QUERIES)) {
      const params = fill[q.id] ?? Object.fromEntries(Object.entries(q.params).flatMap(([key, value]) =>
        typeof value === 'string' && placeholders[value] !== undefined ? [[key, placeholders[value]]] : []));
      for (const s of planFixed({ source: 'analytics', id: q.id }, params).steps) expect(allowed.has(s.text), q.id).toBe(true);
    }
  });
});
