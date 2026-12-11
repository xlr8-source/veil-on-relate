// The run layer (run.ts): states, times, the recorded fallback, the loaded-store door and the read-only gate, with planted sentinel reads.
import { createHash } from 'node:crypto';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { JsonObject } from '../contracts/common';
import { HELPER_TEXTS, type HelperId } from '../core/relate/exec';
import { RelateTabError, type FixedRef, type RunResult, type TabRuntime, type TabState } from '../core/relate/runner';
import demo from '../fixtures/health_demo.json';
import { realTab } from '../relate/tabEngine.testutil';
import { BASE_QUERIES, COMPANY_GRAPH_QUERIES, INSIGHT_QUERIES, type InsightQuery } from './queries';
import { SENTINEL_ROWS, fakeInsightRead } from './testing/fakeModel';
import {
  RECORD_FORMAT, RECORD_IDS, blankRead, liveStore, loadRecorded, parseRecord, insightRead, localRead, recordedRead, resolveInsightsRead, type RecordId, runAll, runLine, runQuery, tabRead, type InsightsRecord,
} from './run';

const ALL = INSIGHT_QUERIES.length;

describe('runQuery', () => {
  it('asks the read its own helper text with no params and returns the rows, the row count and only this read time', async () => {
    const f = fakeInsightRead({ ms: 7.25 });
    const runs = [];
    for (const id of INSIGHT_QUERIES) runs.push(await runQuery(id, f.read));
    expect(f.asked.map((a) => a.ref)).toEqual(INSIGHT_QUERIES.map((id) => ({ source: 'helper', id })));
    expect(f.asked.every((a) => Object.keys(a.params).length === 0)).toBe(true);
    for (const r of runs) {
      expect(r.status).toBe('ok');
      expect(r.ranBy).toBe('relate_tab');
      expect(r.ms).toBe(7.25);
      expect(r.rows).toBe(SENTINEL_ROWS[r.query as InsightQuery].length);
      expect(r.data).toEqual(SENTINEL_ROWS[r.query as InsightQuery]);
      expect(r.error).toBeNull();
      expect(r.text).toBe(HELPER_TEXTS[r.query as InsightQuery]);
    }
  });
  it('the company reads pass their company param through, and only that', async () => {
    const f = fakeInsightRead();
    for (const id of COMPANY_GRAPH_QUERIES) {
      const r = await runQuery(id, f.read, { company: 'c:S1' });
      expect([r.status, r.rows, r.query]).toEqual(['ok', SENTINEL_ROWS[id].length, id]);
    }
    expect(f.asked).toEqual(COMPANY_GRAPH_QUERIES.map((id) => ({ ref: { source: 'helper', id }, params: { company: 'c:S1' } })));
  });
  it('takes any helper id, not only the Insights reads: the People section runs its own texts through the same layer', async () => {
    expectTypeOf(runQuery).parameter(0).toEqualTypeOf<HelperId>();
    expectTypeOf(blankRead).parameter(0).toEqualTypeOf<HelperId>();
    const r = await runQuery('counts_nodes', insightRead('relate_tab', async () => ({ rows: [{ l: ['Company'], k: 2 }], truncated: false, ms: 2.5 })));
    expect([r.status, r.rows, r.ms, r.query, r.text]).toEqual(['ok', 1, 2.5, 'counts_nodes', HELPER_TEXTS.counts_nodes]);
    expect(blankRead('counts_nodes', 'waiting')).toMatchObject({ status: 'waiting', query: 'counts_nodes', text: HELPER_TEXTS.counts_nodes });
  });
  it('a later run shows its own time, never an older one', async () => {
    const a = await runQuery('insight_status', fakeInsightRead({ ms: 900 }).read);
    const b = await runQuery('insight_status', fakeInsightRead({ ms: 0.2 }).read);
    expect([a.ms, b.ms]).toEqual([900, 0.2]);
    expect(runLine(b)).toBe('Relate ran this in your browser tab in <1 ms');
    expect(runLine(a)).toBe('Relate ran this in your browser tab in 900 ms');
  });
  it('the local door says the local words; the recorded fallback and a failed read have no line', async () => {
    const local = await runQuery('insight_years', fakeInsightRead({ ms: 12.4, by: 'relate_local' }).read);
    expect(runLine(local)).toBe('Relate ran this on your machine in 12 ms');
    const rec = await runQuery('insight_years', fakeInsightRead({ ms: null, by: 'recorded' }).read);
    expect([rec.ranBy, rec.ms, runLine(rec)]).toEqual(['recorded', null, null]);
    expect(rec.rows).toBe(SENTINEL_ROWS.insight_years.length);
    const failed = await runQuery('insight_years', insightRead('relate_tab', async () => { throw new RelateTabError('engine_error', null, 'x'); }));
    expect([failed.status, failed.error, failed.ms, failed.rows, failed.data, runLine(failed)]).toEqual(['error', 'engine_error', null, null, null, null]);
  });
  it('no rows is an empty read with its time and an empty list; a cut answer is not drawn', async () => {
    const empty = await runQuery('insight_loops', fakeInsightRead({ ms: 3.5, rows: { insight_loops: [] } }).read);
    expect([empty.status, empty.ms, empty.rows, empty.data]).toEqual(['empty', 3.5, 0, []]);
    const cut = await runQuery('insight_companies', insightRead('relate_tab', async () => ({ rows: SENTINEL_ROWS.insight_companies, truncated: true, ms: 5 })));
    expect([cut.status, cut.error, cut.data, cut.ms, cut.rows]).toEqual(['error', 'too_large', null, null, null]);
  });
  // INSIGHTS-UPLOAD-1204: a group is the companies the links join, however long the chain; only an answer that is not whole is withheld
  it('a groups answer whose link points at a company the answer does not hold is not whole: never drawn', async () => {
    const row = { id: 'c:A', name: 'A Ltd', status: 'active', peers: ['c:B'], root: true, below: 1 };
    const cut = await runQuery('insight_groups', insightRead('relate_tab', async () => ({ rows: [row], truncated: false, ms: 5 })));
    expect([cut.status, cut.error, cut.data, cut.ms, cut.rows]).toEqual(['error', 'too_large', null, null, null]);
  });
  it('a groups answer whose links all point at held companies is drawn, however long the chain', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `c:L${String(i).padStart(2, '0')}`);
    const rows = ids.map((id, i) => ({ id, name: `${id} Ltd`, status: 'active', peers: [ids[i - 1], ids[i + 1]].filter((x): x is string => !!x), root: i === 0, below: ids.length - 1 - i }));
    const whole = await runQuery('insight_groups', insightRead('relate_tab', async () => ({ rows, truncated: false, ms: 5 })));
    expect([whole.status, whole.error, whole.rows]).toEqual(['ok', null, 12]);
  });
  it('error codes: too_large and read-only refusals keep their own code', async () => {
    const e1 = await runQuery('insight_status', insightRead('relate_tab', async () => { throw new RelateTabError('too_large', 'too_large', 'x'); }));
    const e2 = await runQuery('insight_status', insightRead('relate_tab', async () => { throw new RelateTabError('refused', 'read_only_unavailable', 'x'); }));
    const e3 = await runQuery('insight_status', insightRead('relate_tab', async () => { throw new Error('boom'); }));
    expect([e1.error, e2.error, e3.error]).toEqual(['too_large', 'read_only', 'failed']);
  });
  it('blankRead carries the Cypher before Relate is ready, for every read', () => {
    for (const id of [...INSIGHT_QUERIES, ...COMPANY_GRAPH_QUERIES]) expect(blankRead(id, 'waiting')).toMatchObject({ status: 'waiting', data: null, ms: null, rows: null, text: HELPER_TEXTS[id], query: id });
  });
});

describe('runAll', () => {
  it('runs every parameter-free read one at a time in INSIGHT_QUERIES order and reports each as soon as it is done', async () => {
    let open = 0;
    let most = 0;
    const order: string[] = [];
    const read = insightRead('relate_tab', async (ref) => {
      open++; most = Math.max(most, open);
      await new Promise((r) => setTimeout(r, 1));
      open--;
      return { rows: SENTINEL_ROWS[(ref as { id: InsightQuery }).id], truncated: false, ms: 1 };
    });
    await runAll(read, (r) => order.push(r.query));
    expect(order).toEqual([...INSIGHT_QUERIES]);
    expect(most).toBe(1);
  });
});

// ---- the recorded fallback ----
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const planted = (rows: Partial<Record<RecordId, JsonObject[]>> = {}): InsightsRecord => ({
  format: RECORD_FORMAT, relate: 'x.y.z', rl_sha256: 'a'.repeat(64), recorded_on: '2000-01-01', where: 'cli',
  queries: Object.fromEntries(RECORD_IDS.map((id) => [id, { sha256: sha(HELPER_TEXTS[id]), rows: rows[id] ?? [] }])) as InsightsRecord['queries'],
});
describe('the recorded fallback', () => {
  it('RECORD_IDS is every parameter-free read and none of the company reads', () => {
    expect([...RECORD_IDS]).toEqual([...BASE_QUERIES, ...INSIGHT_QUERIES]);
    for (const id of COMPANY_GRAPH_QUERIES) expect((RECORD_IDS as readonly string[]).includes(id)).toBe(false);
  });
  it('recordedRead returns the record rows: ms null, ranBy recorded', async () => {
    const rec = planted(SENTINEL_ROWS);
    for (const id of RECORD_IDS) {
      const r = await runQuery(id, recordedRead(rec));
      expect([r.status, r.ranBy, r.ms, r.rows, r.data]).toEqual(['ok', 'recorded', null, SENTINEL_ROWS[id].length, SENTINEL_ROWS[id]]);
    }
  });
  it('a run has one read: the recorded run shows the planted record with no time, and a live run beside it shows none of it; recordedRead refuses any other ref', async () => {
    const rec = planted({ insight_status: [{ status: 'planted', companies: 424242 }] });
    const recorded = await runQuery('insight_status', recordedRead(rec));
    expect(JSON.stringify(recorded)).toContain('424242');
    expect([recorded.ranBy, recorded.ms]).toEqual(['recorded', null]);
    const live = await runQuery('insight_status', fakeInsightRead({ ms: 2 }).read);
    expect(JSON.stringify(live)).not.toContain('424242');
    for (const bad of [{ source: 'helper', id: 'top_holders' }, { source: 'helper', id: 'insight_company_up' }, { source: 'helper', id: 'insight_company_down' }, { source: 'analytics', id: 'owners' }] as FixedRef[]) {
      await expect(recordedRead(planted())(bad, {})).rejects.toMatchObject({ refusal: 'not_fixed' });
    }
  });
  it('the origin comes from the read, never from the caller: a recorded read cannot be shown as live; a local read says local', async () => {
    expect([tabRead({ state: () => ({ s: 'off' }) } as unknown as TabRuntime).by, recordedRead(planted()).by]).toEqual(['relate_tab', 'recorded']);
    const empty = await runQuery('insight_status', recordedRead(planted()));
    expect([empty.status, empty.ranBy, empty.ms, runLine(empty)]).toEqual(['empty', 'recorded', null, null]);
    const local = await runQuery('insight_status', localRead(async () => ({ rows: SENTINEL_ROWS.insight_status, truncated: false, ms: 12.4 })));
    expect([local.ranBy, runLine(local)]).toEqual(['relate_local', 'Relate ran this on your machine in 12 ms']);
  });
  it('parseRecord accepts the current format only; loadRecorded gives null on a missing file, a bad body, a network error or another format', async () => {
    const ok = planted(SENTINEL_ROWS);
    expect(parseRecord(JSON.parse(JSON.stringify(ok)))).toEqual(ok);
    expect(parseRecord({ ...ok, format: 'ubograph-insights-run/1' })).toBeNull();
    expect(parseRecord({ ...ok, queries: { ...ok.queries, insight_loops: { sha256: 'x', rows: 'no' } } })).toBeNull();
    const { insight_groups: _gone, ...fewer } = ok.queries;
    expect(parseRecord({ ...ok, queries: fewer })).toBeNull();
    expect(parseRecord(null)).toBeNull();
    const asked: string[] = [];
    const f = (body: unknown, status = 200): typeof fetch => (async (u: RequestInfo | URL) => { asked.push(String(u)); return new Response(JSON.stringify(body), { status }); }) as typeof fetch;
    expect(await loadRecorded(f(ok))).toEqual(ok);
    expect(asked).toEqual(['/data/demo/insights-run.json']);
    expect(await loadRecorded(f(ok, 404))).toBeNull();
    expect(await loadRecorded(f({ ...ok, format: 'other' }))).toBeNull();
    expect(await loadRecorded((async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)).toBeNull();
    expect(await loadRecorded((async () => new Response('not json', { status: 200 })) as unknown as typeof fetch)).toBeNull();
  });
});

describe('resolveInsightsRead', () => {
  const record = planted({
    counts_nodes: [{ l: ['Company'], k: 424242 }],
    insight_status: [{ status: 'planted', companies: 424242 }],
  });
  const demoDoor = { fallback: true, manifestSha: demo.store.sha };
  const fakeFetch = (urls: string[]): typeof fetch => (async (url: RequestInfo | URL) => {
    urls.push(String(url));
    return new Response(JSON.stringify(record));
  }) as typeof fetch;

  it('a live run cannot see a planted recording, even for the demo', async () => {
    const urls: string[] = [];
    const live = fakeInsightRead().read;
    const read = await resolveInsightsRead({ ...demoDoor, live }, fakeFetch(urls));
    expect(read).toBe(live);
    expect(await runQuery('insight_status', read!)).toMatchObject({ ranBy: 'relate_tab', data: SENTINEL_ROWS.insight_status });
    expect(urls).toEqual([]);
  });

  it('gives the demo fallback its own rows and no time when eligible', async () => {
    const urls: string[] = [];
    const resolve = await resolveInsightsRead({ ...demoDoor, live: null }, fakeFetch(urls));
    expect(await runQuery('counts_nodes', resolve!)).toMatchObject({
      ranBy: 'recorded', ms: null, data: [{ l: ['Company'], k: 424242 }],
    });
    expect(urls).toEqual(['/data/demo/insights-run.json']);
    expect(await resolveInsightsRead({ ...demoDoor, live: null, fallback: false }, fakeFetch(urls))).toBeNull();
  });

  it('refuses demo rows when the active snapshot is unknown or a different store', async () => {
    const urls: string[] = [];
    for (const manifestSha of [null, '5'.repeat(64)]) {
      const read = await resolveInsightsRead({ fallback: true, manifestSha, live: null }, fakeFetch(urls));
      expect(read).toBeNull();
    }
    expect(urls).toEqual([]);
  });
});

// ---- the loaded store door and the read-only gate ----
describe('tabRead on the real engine', () => {
  it('liveStore: only the two read-only modes', () => {
    expect([liveStore({ mode: 'ro_cached' }), liveStore({ mode: 'ro_built' }), liveStore({ mode: 'rw_memory' }), liveStore(null)]).toEqual([true, true, false, false]);
  });
  it('on a read-only store (ro_built) it runs every read on the user lane and returns the engine time', async () => {
    const { rt, posted } = await realTab({ mode: 'ro_built' });
    const runs: Awaited<ReturnType<typeof runQuery>>[] = [];
    await runAll(tabRead(rt), (r) => runs.push(r));
    expect(runs.map((r) => r.status)).toEqual(Array(ALL).fill('ok'));
    expect(posted.map((p) => p.text)).toEqual(INSIGHT_QUERIES.map((id) => HELPER_TEXTS[id]));
    for (const r of runs) expect(r.ms, r.query).toEqual(expect.any(Number));
  }, 120_000);
  it('on rw_memory it refuses before anything is sent: every read is a read_only error, no rows, no time, no statement posted', async () => {
    const { rt, posted } = await realTab({ mode: 'rw_memory' });
    const runs: Awaited<ReturnType<typeof runQuery>>[] = [];
    await runAll(tabRead(rt), (r) => runs.push(r));
    expect(runs.map((r) => [r.status, r.error, r.data, r.ms, r.rows])).toEqual(Array(ALL).fill(['error', 'read_only', null, null, null]));
    expect(posted).toEqual([]);
  }, 120_000);
});

// ---- tabRead in every tab state, on a spy runtime (the transport of realTab drops the options, so the lane is checked here) ----
const STATES: [string, TabState][] = [
  ['not started', { s: 'off' }],
  ['loading', { s: 'loading', phase: 'nodes', done: 1, total: 2 }],
  ['restarting', { s: 'restarting', reason: 'crash' }],
  ['failed', { s: 'failed', code: 'engine_error' }],
  ['ready', { s: 'ready', store: { dataset: 'demo', mode: 'rw_memory', key: null, relate: 'x', counts: { nodes: 0, edges: 0 }, manifest_sha256: 'x' } as never, ms: { wasm: 0, fetch: 0, build: 0, open: 0, total: 0 } }],
];
/** A runtime in a given state that answers every fixed read with rows from a store in `mode`, and records how it was asked. */
function spyRuntime(state: TabState, mode: RunResult['mode']): { rt: TabRuntime; sent: { ref: FixedRef; lane: string | undefined }[] } {
  const sent: { ref: FixedRef; lane: string | undefined }[] = [];
  const rt = {
    state: () => state,
    fixed: async (ref: FixedRef, params: JsonObject, opts?: { lane?: string }): Promise<RunResult> => {
      sent.push({ ref, lane: opts?.lane });
      return { columns: [], rows: SENTINEL_ROWS.insight_status, truncated: false, ms: 1, wall_ms: 1, where: 'tab', relate: 'x', dataset: 'demo', mode, text: '', params };
    },
  } as unknown as TabRuntime;
  return { rt, sent };
}
describe('tabRead on a spy runtime: every tab state, and the lane', () => {
  for (const [name, state] of STATES) {
    it(`${name}: the run ends error read_only with no rows and no time`, async () => {
      const { rt } = spyRuntime(state, 'rw_memory');
      const run = await runQuery('insight_status', tabRead(rt));
      expect([run.status, run.error, run.data, run.ms, run.rows]).toEqual(['error', 'read_only', null, null, null]);
    });
  }
  it('a read-only answering store is a live ok run, on the user lane', async () => {
    for (const mode of ['ro_cached', 'ro_built'] as const) {
      const { rt, sent } = spyRuntime({ s: 'loading', phase: 'nodes', done: 1, total: 2 }, mode);
      const run = await runQuery('insight_status', tabRead(rt));
      expect([run.status, run.ms]).toEqual(['ok', 1]);
      expect(sent.map((s) => s.lane)).toEqual(['user']);
    }
  });
  it('a made-up mode is refused too (fail closed)', async () => {
    const { rt } = spyRuntime({ s: 'restarting', reason: 'trap' }, 'ro_future' as never);
    expect((await runQuery('insight_status', tabRead(rt))).error).toBe('read_only');
  });
});
