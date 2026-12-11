import { describe, expect, it } from 'vitest';
import { renderCypher, templateById } from '../relate/templates';
import { QUERIES } from './index';
import { runFor } from './runs';
import { RUNS, IDS } from './testing/testWorld';
import { COMPANY_QUERIES, type DatasetQueryId, type Runs } from './types';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('runFor on a recorded company query', () => {
  it('state recorded, where build, rows and ms from the stored microseconds', () => {
    const r = runFor('owners', RUNS, IDS.alder);
    expect(r).toMatchObject({ state: 'recorded', where: 'build', rows: 3, ms: 2.1, relate: '1.0.1', at: '2026-11-24', capability: 'path_query', not_run_reason: null });
    expect(runFor('company_facts', RUNS, IDS.alder).ms).toBe(0.31);
    expect(runFor('similar_names', RUNS, IDS.alder).ms).toBe(1);
  });
  it('the query text is exactly renderCypher of the template for the four template queries', () => {
    for (const q of ['owners', 'loops', 'outside', 'group'] as const) {
      const t = templateById(q)!;
      const want = renderCypher(t, t.fields.some((f) => f.key === 'n') ? { company: IDS.alder, n: 8 } : { company: IDS.alder });
      const r = runFor(q, RUNS, IDS.alder);
      expect(r.query).toEqual({ name: q, text: want.text, params: want.params });
      expect(r.query.text).not.toMatch(/\$\$/);
    }
  });
  it('the other company queries show their file text with the company filled into the params', () => {
    const r = runFor('holders', RUNS, IDS.alder);
    expect(r.query.text).toBe(QUERIES.holders.text);
    expect(r.query.params).toEqual({ id: IDS.alder });
    expect(runFor('similar_names', RUNS, IDS.alder).query.params).toEqual({ id: IDS.alder, v: '$step1.v' });
  });
  it('shaping is what the contract says the page did with the rows', () => {
    expect(runFor('owners', RUNS, IDS.alder).shaping).toEqual(QUERIES.owners.shaping);
  });
  it('matches is checked only for the four walkers a test proves equal to the recorded rows', () => {
    const checked = COMPANY_QUERIES.filter((q) => runFor(q, RUNS, IDS.alder).matches === 'checked');
    expect(checked).toEqual(['owners', 'loops', 'outside', 'group']);
  });
});

describe('runFor on a dataset query', () => {
  it('reads dataset_runs, and takes the params of path and search from dataset_params', () => {
    const r = runFor('ubo_paths', RUNS);
    expect(r).toMatchObject({ state: 'recorded', rows: 1234, ms: 412.3, capability: 'path_query', matches: null });
    const p = runFor('path', RUNS);
    expect(p.query.params).toEqual({ a: IDS.alder, b: IDS.alderTrading });
    expect(p.query.text).not.toMatch(/\$\$/);
    expect(runFor('search', RUNS).query.params).toEqual({ q: 'Alder' });
  });
  it('caller params win over the recorded ones', () => {
    expect(runFor('search', RUNS, undefined, { q: 'Other' }).query.params).toEqual({ q: 'Other' });
  });
});

describe('runFor when there is no run', () => {
  it('no runs file: not_built, no query, no numbers, no claim', () => {
    for (const q of [...COMPANY_QUERIES, 'ubo_paths', 'path'] as const) {
      const r = runFor(q, null, IDS.alder);
      expect(r).toMatchObject({ state: 'not_built', where: null, rows: null, ms: null, relate: null, at: null, matches: null, not_run_reason: null, shaping: [] });
      expect(r.query).toEqual({ name: null, text: '', params: {} });
      expect(r.capability).toBe(QUERIES[q].capability);
    }
  });
  it('a company with no record, or a dataset query with none, is not_built too', () => {
    expect(runFor('owners', RUNS, 'c:ZZ999999').state).toBe('not_built');
    const r = clone(RUNS) as Runs;
    delete (r.dataset_runs as Record<string, unknown>)['counts' satisfies DatasetQueryId];
    expect(runFor('counts', r).state).toBe('not_built');
  });
});

describe('a query that was too slow', () => {
  it('is not_run with the reason too_slow, still shows the query, and has no rows, time or where', () => {
    const r = runFor('group', RUNS, IDS.jerseySole);
    expect(r).toMatchObject({ state: 'not_run', not_run_reason: 'too_slow', where: null, rows: null, ms: null, matches: null });
    expect(r.query.name).toBe('group');
    expect(r.query.text.length).toBeGreaterThan(20);
    expect(runFor('owners', RUNS, IDS.jerseySole).state).toBe('recorded');
  });
});

describe('never live, never in the tab, without a runner', () => {
  it('every answer is recorded on the build machine, not run, or not built', () => {
    for (const q of COMPANY_QUERIES) for (const id of [IDS.alder, IDS.jerseySole, 'c:ZZ999999']) {
      const r = runFor(q, RUNS, id);
      expect(['recorded', 'not_run', 'not_built']).toContain(r.state);
      expect(r.where === null || r.where === 'build').toBe(true);
    }
  });
  it('a company query without a company is a programming error, not an answer', () => {
    expect(() => runFor('owners', RUNS)).toThrow();
  });
});
