// The Insights contracts shared by the query, page and graph code.
// Page and graph tests use the sentinel model for recognisable figures.
// The fake read supplies rows with the fixed queries' real columns.
import { describe, expect, expectTypeOf, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { HELPER_PARAMS } from '../core/relate/fixed';
import { HELPER_TEXTS, INSIGHT_TEXTS, type HelperId } from '../core/relate/exec';
import { emptyCompanyGraph, shapeCompanyGraph } from './companyGraph';
import { FLAG_ORDER, WEAK_FLAGS, buildModel, emptyModel, type FlagId, type Read } from './model';
import { PEOPLE_PARAMS, PEOPLE_TEXTS } from './people/texts';
import { BASE_QUERIES, COMPANY_GRAPH_QUERIES, INSIGHT_QUERIES } from './queries';
import { SENTINEL_MODEL, SENTINEL_ROWS, fakeInsightRead } from './testing/fakeModel';

describe('queries.ts', () => {
  it('names every insight_ text exactly once', () => {
    const named = [...INSIGHT_QUERIES, ...COMPANY_GRAPH_QUERIES];
    expect(new Set(named).size).toBe(named.length);
    expect(named.sort()).toEqual(Object.keys(HELPER_TEXTS).filter((k) => k.startsWith('insight_')).sort());
    expect(INSIGHT_TEXTS.size).toBe(named.length + Object.keys(PEOPLE_TEXTS).length);
  });
  it('the parameter-free reads take no parameter, the company reads exactly one', () => {
    for (const id of INSIGHT_QUERIES) expect(Object.keys(HELPER_PARAMS[id]), id).toEqual([]);
    for (const id of COMPANY_GRAPH_QUERIES) expect(Object.keys(HELPER_PARAMS[id]), id).toEqual(['company']);
  });
  it('the heavy reads run last: the run order puts the groups, chains and companies reads at the end', () => {
    expect(INSIGHT_QUERIES.slice(-3)).toEqual(['insight_companies', 'insight_chains', 'insight_groups']);
    expect(INSIGHT_QUERIES[0]).toBe('insight_status');
  });
});

describe('people/texts.ts', () => {
  it('the People texts and their params register themselves: spread last into HELPER_TEXTS and HELPER_PARAMS, one param entry per text (empty until the People lane lands)', () => {
    const ids = Object.keys(PEOPLE_TEXTS);
    expect(Object.keys(PEOPLE_PARAMS).sort()).toEqual([...ids].sort());
    expect(Object.keys(HELPER_TEXTS).slice(Object.keys(HELPER_TEXTS).length - ids.length)).toEqual(ids);
    expect(Object.keys(HELPER_PARAMS).slice(Object.keys(HELPER_PARAMS).length - ids.length)).toEqual(ids);
    for (const id of ids) {
      expect(HELPER_TEXTS[id as HelperId], id).toBe((PEOPLE_TEXTS as Record<string, string>)[id]);
      expect(HELPER_PARAMS[id as HelperId], id).toBe((PEOPLE_PARAMS as Record<string, object>)[id]);
    }
  });
});

describe('model.ts', () => {
  it('the nine flags in the order of the stills, officer the one weak flag', () => {
    expect([...FLAG_ORDER]).toEqual(['loop', 'chain', 'offshore', 'address', 'phoenix', 'holding', 'psc', 'match', 'officer']);
    expect(new Set(FLAG_ORDER).size).toBe(FLAG_ORDER.length);
    expect([...WEAK_FLAGS]).toEqual(['officer']);
  });
  it('a read can end in four ways besides its states: failed, too_large, read_only and engine_error (a row that is not the shape the shaper reads, design 7.1)', () => {
    expectTypeOf<Read<unknown>['error']>().toEqualTypeOf<'failed' | 'too_large' | 'read_only' | 'engine_error' | null>();
  });
  it('the model remains empty until reads arrive and retains the supplied base', () => {
    expect(buildModel({}, null)).toEqual(emptyModel());
    expect(buildModel({}, { companies: 3, links: 4 })).toEqual({ ...emptyModel(), base: { companies: 3, links: 4 } });
    expect(emptyModel()).toEqual({ base: null, kpis: {}, tiles: {}, queue: null, strip: {}, map: null });
  });
  it('the offshore map row shape: one row per jurisdiction and an unknown-country row of its own, in the sentinel model', () => {
    const map = SENTINEL_MODEL.map!;
    expect(map.query).toBe('insight_jurisdictions');
    expect(map.rows.map((r) => r.kind).sort()).toEqual(['cd_ot', 'foreign']);
    expect(map.unknown).toMatchObject({ kind: 'unknown', place: '' });
    expect(map.rows.every((r) => r.place !== '')).toBe(true);
  });
});

describe('testing/fakeModel.ts', () => {
  const numbers = (x: unknown, out: number[] = []): number[] => {
    if (typeof x === 'number') out.push(x);
    else if (Array.isArray(x)) x.forEach((v) => numbers(v, out));
    else if (x && typeof x === 'object') Object.values(x).forEach((v) => numbers(v, out));
    return out;
  };
  it('the sentinel model is a full model: every kpi, every tile, the queue, every strip piece, the map', () => {
    const m = SENTINEL_MODEL;
    expect(Object.keys(m.kpis).sort()).toEqual(['address', 'flagged', 'loops', 'no_controller', 'offshore', 'phoenix']);
    expect(Object.keys(m.tiles).sort()).toEqual(['address', 'chains', 'holdings', 'loops', 'offshore', 'phoenix']);
    expect(Object.keys(m.strip).sort()).toEqual(['bandFacts', 'bands', 'sectors', 'status', 'years']);
    expect(m.base).not.toBeNull();
    expect(m.queue).not.toBeNull();
    expect(m.map).not.toBeNull();
    expect(Object.keys(m.queue!.byFlag).sort()).toEqual([...FLAG_ORDER].sort() as FlagId[]);
  });
  it('every figure in the sentinel model is a made-up 77xx number or a rule count (a page test finds no real demo number in it)', () => {
    const ruleCounts = new Set([0, 1, 2, 3, 4, 9]);
    for (const n of numbers(SENTINEL_MODEL)) expect(ruleCounts.has(n) || (n >= 7700 && n < 7900), String(n)).toBe(true);
  });
  it('the map totals have a range of their own (785x): no other figure of the model or of the sentinel rows can be mistaken for one', () => {
    const t = SENTINEL_MODEL.map!.totals;
    const own = [t.controllers, t.companies, t.cdOtControllers, t.cdOtCompanies];
    for (const n of own) expect(n >= 7850 && n < 7860, String(n)).toBe(true);
    const others = [...numbers({ ...SENTINEL_MODEL, map: { ...SENTINEL_MODEL.map, totals: null } }), ...numbers(SENTINEL_ROWS)];
    for (const n of own) expect(others, String(n)).not.toContain(n);
  });
  it('the fake read answers every insight read with its sentinel rows and logs the question; any other ref is refused', async () => {
    const f = fakeInsightRead({ ms: 4 });
    const names = [...BASE_QUERIES, ...INSIGHT_QUERIES, ...COMPANY_GRAPH_QUERIES];
    for (const id of names) expect((await f.read({ source: 'helper', id }, {})).rows, id).toEqual(SENTINEL_ROWS[id]);
    expect(f.asked).toHaveLength(names.length);
    await expect(f.read({ source: 'helper', id: 'top_holders' }, {})).rejects.toThrow();
    expect((await fakeInsightRead({ rows: { insight_status: [] } }).read({ source: 'helper', id: 'insight_status' }, {})).rows).toEqual([]);
  });
});

describe('companyGraph.ts', () => {
  it('keeps the focus for an empty graph', () => {
    expect(shapeCompanyGraph([], [], 'c:S1')).toEqual({ data: { nodes: [], edges: [], layout: {} }, focus: 'c:S1', more: false });
    expect(emptyCompanyGraph('c:S2').focus).toBe('c:S2');
  });
});

describe('contracts/ui_text.json insights block', () => {
  const block = uiText.insights as Record<string, unknown>;
  const leaves = (x: unknown, path: string[] = [], out: [string, string][] = []): [string, string][] => {
    if (typeof x === 'string') out.push([path.join('.'), x]);
    else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) leaves(v, [...path, k], out);
    return out;
  };
  it('holds the skeleton of the stills: a chip name for every flag, a name for every tile, a jump label for every section, and the state words', () => {
    for (const f of FLAG_ORDER) expect((block.flags as Record<string, string>)[f], f).toEqual(expect.any(String));
    expect(Object.keys(block.tiles as object).filter((k) => !['title', 'lead', 'of_all', 'top', 'unit', 'flags_one', 'flags_many', 'show'].includes(k)).sort()).toEqual(['address', 'chains', 'holdings', 'loops', 'offshore', 'phoenix']);
    expect((block.tiles as { holdings: { name: string } }).holdings.name).toBe('Dormant or micro holdings');
    expect(Object.keys(block.jump as object).sort()).toEqual(['address', 'chains', 'dataset', 'holdings', 'label', 'loops', 'offshore', 'people', 'phoenix', 'queue']);
    expect(Object.keys(block.states as object).sort()).toEqual(['empty', 'failed', 'no_relate', 'not_run', 'read_only', 'recorded', 'recorded_tag', 'recorded_wait', 'retry', 'stale', 'start', 'too_large', 'unavailable', 'waiting']);
  });
  it('holds words only: no digit anywhere (every figure is a {placeholder} the model fills)', () => {
    for (const [path, text] of leaves(block)) expect(text, path).not.toMatch(/[0-9]/);
  });
});
