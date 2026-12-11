// runtime.ts through the REAL client (client.ts) on a fake worker (RELATE-DESIGN sec 1.2, S2-wiring-design sec 8 W3 row): start is idempotent and lazy,
// fixed() resolves its text in fixed.ts and returns the engine's ms, two-statement queries run one statement per message, the runner seam, free()
// refused, failures, close, and the one shipped dataset runtime. Also the auto-start table and the after-first-paint scheduler.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUERIES } from '../../analytics/runs';
import { renderCypher, TEMPLATES } from '../../relate/templates';
import { connect } from './client';
import { HELPER_TEXTS, splitStatements } from './exec';
import { DESCRIPTOR, FakeHub } from './fakeWorker.testutil';
import { afterFirstPaint, autoStartEnv, createRegistry, createTabRuntime, shouldAutoStart, START_FALLBACK_MS, type ClientModule } from './runtime';
import { RelateTabError, type TabState } from './runner';

let hub: FakeHub;
let loads: number;
const C = 'c:ZZ000501';
const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const fakeModule = (descriptor: unknown = DESCRIPTOR): ClientModule => ({
  connect: (ds, onState) => connect(ds, onState, { spawn: hub.spawn, now: () => Date.now(), fetchJson: async () => descriptor, dataBase: 'http://127.0.0.1:4990/data/' }),
});
const deps = (m: ClientModule = fakeModule()) => ({ load: async () => { loads++; return m; }, supported: () => true });
function track<T>(p: Promise<T>) {
  let out: { ok: true; v: T } | { ok: false; e: RelateTabError } | null = null;
  p.then((v) => { out = { ok: true, v }; }, (e: RelateTabError) => { out = { ok: false, e }; });
  return { out: () => out };
}

beforeEach(() => { vi.useFakeTimers(); hub = new FakeHub(); loads = 0; });
afterEach(() => { vi.useRealTimers(); });

describe('start', () => {
  it('is off until start(); start loads the client chunk once (idempotent) and the state follows the worker', async () => {
    const rt = createTabRuntime('demo', deps());
    const seen: TabState[] = [];
    rt.subscribe((s) => seen.push(s));
    expect(rt.state()).toEqual({ s: 'off' });
    expect(rt.runner()).toBeNull();
    expect(loads).toBe(0);
    rt.start();
    rt.start();
    await settle();
    rt.start();
    expect(loads).toBe(1);
    expect(hub.workers.length).toBe(1);
    expect(rt.state().s).toBe('loading');
    hub.last.ready('ro_cached');
    expect(rt.state()).toMatchObject({ s: 'ready', store: { mode: 'ro_cached' } });
    expect(seen.map((s) => s.s)).toEqual(['loading', 'loading', 'ready']);
  });
  it('a client chunk that does not load is failed wasm_unavailable; a descriptor that does not fetch is failed fetch_failed; start again retries', async () => {
    const rt = createTabRuntime('demo', { load: async () => { loads++; throw new Error('chunk 404'); }, supported: () => true });
    rt.start();
    await settle();
    expect(rt.state()).toEqual({ s: 'failed', code: 'wasm_unavailable' });
    rt.start();
    await settle();
    expect(loads).toBe(2);
    const bad = createTabRuntime('demo', { supported: () => true, load: async () => ({ connect: (ds, on) => connect(ds, on, { spawn: hub.spawn, fetchJson: async () => { throw new TypeError('x'); }, dataBase: 'http://x.invalid/data/' }) }) });
    bad.start();
    await settle();
    expect(bad.state()).toEqual({ s: 'failed', code: 'fetch_failed' });
    expect(hub.workers.length).toBe(0);
  });
});

describe('no module worker or no WebAssembly', () => {
  it('is failed unsupported at start, and nothing is loaded or fetched (S2-wiring-design sec 10)', async () => {
    const rt = createTabRuntime('demo', { ...deps(), supported: () => false });
    rt.start();
    await settle();
    expect(rt.state()).toEqual({ s: 'failed', code: 'unsupported' });
    expect(loads).toBe(0);
    expect(hub.workers.length).toBe(0);
    await expect(rt.fixed({ source: 'helper', id: 'all_nodes' }, {})).rejects.toMatchObject({ code: 'unsupported' });
  });
  it('the default check needs both a Worker constructor and WebAssembly (node has no Worker global)', async () => {
    const rt = createTabRuntime('demo', { load: async () => { loads++; return fakeModule(); } });
    rt.start();
    await settle();
    expect(rt.state()).toEqual({ s: 'failed', code: 'unsupported' });
    expect(loads).toBe(0);
  });
});

describe('fixed()', () => {
  const ready = async () => {
    const rt = createTabRuntime('demo', deps());
    rt.start();
    await settle();
    hub.last.ready('ro_built');
    return rt;
  };
  it('before start it is refused closed and nothing loads', async () => {
    const rt = createTabRuntime('demo', deps());
    await expect(rt.fixed({ source: 'helper', id: 'all_nodes' }, {})).rejects.toMatchObject({ code: 'closed' });
    expect(loads).toBe(0);
  });
  it('a template: the rendered text is posted; RunResult.ms is the engine ms, wall_ms is separate, the store fields are the ready store', async () => {
    const rt = await ready();
    const owners = TEMPLATES.items.find((t) => t.id === 'owners')!;
    const r = track(rt.fixed({ source: 'template', id: 'owners', values: { company: C, n: 3 } }, {}));
    await settle();
    expect(hub.last.lastQuery()).toMatchObject({ kind: 'fixed', text: renderCypher(owners, { company: C, n: 3 }).text, params: { id: C } });
    vi.advanceTimersByTime(40);
    hub.last.rows([{ nodes: [C], edges: [] }], 7.25);
    await settle();
    expect(r.out()).toEqual({ ok: true, v: {
      columns: ['nodes', 'edges'], rows: [{ nodes: [C], edges: [] }], truncated: false, ms: 7.25, wall_ms: 40,
      where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_built', text: renderCypher(owners, { company: C, n: 3 }).text, params: { id: C },
    } });
  });
  it('a query asked while Relate is still loading waits, then runs', async () => {
    const rt = createTabRuntime('demo', deps());
    rt.start();
    const r = track(rt.fixed({ source: 'helper', id: 'find_company' }, { q: 'ltd' }));
    await settle();
    expect(hub.last.queries()).toEqual([]);
    hub.last.ready();
    await settle();
    expect(hub.last.lastQuery()).toMatchObject({ text: HELPER_TEXTS.find_company, params: { q: 'ltd' } });
    hub.last.rows([{ id: C }]);
    await settle();
    expect(r.out()).toMatchObject({ ok: true, v: { rows: [{ id: C }] } });
  });
  it('counts: two messages, one statement each; the rows of both, the engine ms summed', async () => {
    const rt = await ready();
    const r = track(rt.fixed({ source: 'analytics', id: 'counts' }, {}));
    await settle();
    expect(hub.last.lastQuery().text).toBe(HELPER_TEXTS.counts_nodes);
    hub.last.rows([{ l: ['Company'], k: 5 }], 1.5);
    await settle();
    expect(hub.last.lastQuery().text).toBe(HELPER_TEXTS.counts_rels);
    hub.last.rows([{ t: 'CONTROLS', k: 4 }], 2);
    await settle();
    expect(r.out()).toMatchObject({ ok: true, v: { columns: ['l', 'k', 't'], rows: [{ l: ['Company'], k: 5 }, { t: 'CONTROLS', k: 4 }], ms: 3.5, text: QUERIES.counts.text } });
  });
  it('similar_names: step 2 gets $v as the plain list from step 1; the result is step 2 only', async () => {
    const rt = await ready();
    const [s1, s2] = splitStatements(QUERIES.similar_names.text);
    const r = track(rt.fixed({ source: 'analytics', id: 'similar_names' }, { id: C }));
    await settle();
    expect(hub.last.lastQuery()).toMatchObject({ text: s1, params: { id: C } });
    hub.last.rows([{ v: { dim: 2, type: 'FLOAT32', values: [0.5, 0.25] } }], 1);
    await settle();
    expect(hub.last.lastQuery()).toMatchObject({ text: s2, params: { v: [0.5, 0.25] } });
    hub.last.rows([{ id: C, s: 1 }], 2);
    await settle();
    expect(r.out()).toMatchObject({ ok: true, v: { rows: [{ id: C, s: 1 }], ms: 3 } });
  });
  it('GUARD: a bad ref or bad params never reach the client: not_fixed and bad_params, nothing posted', async () => {
    const rt = await ready();
    await expect(rt.fixed({ source: 'helper', id: 'drop_all' as never }, {})).rejects.toMatchObject({ code: 'refused', refusal: 'not_fixed' });
    await expect(rt.fixed({ source: 'tool', id: 'owners_of' }, {})).rejects.toMatchObject({ code: 'refused', refusal: 'not_fixed', message: expect.stringMatching(/^not built/) });
    await expect(rt.fixed({ source: 'helper', id: 'nbr_hop' }, { ids: Array.from({ length: 301 }, (_, i) => `c:Z${i}`) })).rejects.toMatchObject({ code: 'bad_params' });
    await expect(rt.fixed({ source: 'helper', id: 'find_company' }, { q: NaN as never })).rejects.toMatchObject({ code: 'bad_params' });
    await expect(rt.fixed({ source: 'template', id: 'owners', values: { company: 'x', n: 3 } }, {})).rejects.toMatchObject({ code: 'bad_params' });
    expect(hub.last.queries()).toEqual([]);
  });
  it('GUARD: the helper cap holds against a caller that grows its ids array right after fixed() (planted: 300 checked ids, 1,000 posted)', async () => {
    const rt = await ready();
    const ids = Array.from({ length: 300 }, (_, i) => `c:Z${i}`);
    void rt.fixed({ source: 'helper', id: 'nbr_hop' }, { ids }).catch(() => {});
    ids.push(...Array.from({ length: 700 }, (_, i) => `c:Y${i}`));
    await settle();
    expect(hub.last.lastQuery().text).toBe(HELPER_TEXTS.nbr_hop);
    expect(hub.last.lastQuery().params).toEqual({ ids: Array.from({ length: 300 }, (_, i) => `c:Z${i}`) });
  });
  it('passes lane and signal to the client (a background query is cancelled by its signal)', async () => {
    const rt = await ready();
    void rt.fixed({ source: 'helper', id: 'all_nodes' }, {});
    const ac = new AbortController();
    const bg = track(rt.fixed({ source: 'helper', id: 'all_links' }, {}, { lane: 'background', signal: ac.signal }));
    await settle();
    ac.abort();
    await settle();
    expect(bg.out()).toMatchObject({ ok: false, e: { code: 'closed' } });
  });
  it('free() is gated: a write form is refused gate_parse and nothing is posted (tier 2 rows: freeCypherRuntime.aibrain.test.ts)', async () => {
    const rt = await ready();
    await expect(rt.free('CREATE (:Z)')).rejects.toMatchObject({ code: 'refused', refusal: 'gate_parse' });
    expect(hub.last.queries()).toEqual([]);
  });
});

describe('runner(): the seam takes a query name', () => {
  it('is null until ready, then runs a QUERIES name and returns rows, the engine ms and the text; the same object while the store is the same', async () => {
    const rt = createTabRuntime('demo', deps());
    rt.start();
    await settle();
    expect(rt.runner()).toBeNull();
    hub.last.ready();
    const r = rt.runner()!;
    expect(r).toBe(rt.runner());
    expect([r.where, r.relate]).toEqual(['tab', '1.0.1']);
    const out = track(r.run({ name: 'company_facts', params: { id: C } }));
    await settle();
    hub.last.rows([{ status: 'active' }], 4);
    await settle();
    expect(out.out()).toEqual({ ok: true, v: { rows: [{ status: 'active' }], ms: 4, text: QUERIES.company_facts.text } });
    hub.last.crash();
    await settle();
    expect(rt.runner()).toBeNull();
  });
});

describe('close', () => {
  it('close: pending rejected closed, the worker is told and terminated, state off; start again makes a new worker', async () => {
    const rt = createTabRuntime('demo', deps());
    rt.start();
    await settle();
    hub.last.ready();
    const p = track(rt.fixed({ source: 'helper', id: 'all_nodes' }, {}));
    await settle();
    const done = track(rt.close());
    await settle();
    expect(p.out()).toMatchObject({ ok: false, e: { code: 'closed' } });
    expect(rt.state()).toEqual({ s: 'off' });
    hub.last.closed();
    await settle();
    expect(done.out()?.ok).toBe(true);
    expect(hub.last.terminated).toBe(true);
    rt.start();
    await settle();
    expect(hub.workers.length).toBe(2);
  });
  it('close while the client chunk is still loading: the client that arrives is closed at once, no state change after off', async () => {
    let release!: (m: ClientModule) => void;
    const rt = createTabRuntime('demo', { supported: () => true, load: () => new Promise<ClientModule>((r) => { release = r; }) });
    rt.start();
    void rt.close();
    release(fakeModule());
    await settle();
    expect(rt.state()).toEqual({ s: 'off' });
    expect(hub.last.posted.map((m) => m.op)).toEqual(['init', 'close']);
    hub.last.ready();
    expect(rt.state()).toEqual({ s: 'off' });
  });
  it('the registry reuses the runtime for the only shipped dataset', async () => {
    const reg = createRegistry(deps());
    const demo = reg.get('demo');
    expect(reg.get('demo')).toBe(demo);
    expect(demo.dataset).toBe('demo');
  });
});

describe('shouldAutoStart and the scheduler', () => {
  it('the truth table: only explore, insights, company and landing (R1 S6: Home, once its example is in view), never with Save-Data, never under 4 GB; unknown memory is allowed', () => {
    const rows: [string, boolean, number | null, boolean][] = [
      ['explore', false, null, true], ['explore', false, 4, true], ['explore', false, 8, true], ['explore', false, 3.9, false], ['explore', false, 2, false],
      ['explore', false, 0.5, false], ['explore', true, null, false], ['explore', true, 8, false], ['company', false, null, true], ['company', true, 8, false],
      ['company', false, 2, false], ['landing', false, 8, true], ['landing', false, null, true], ['landing', true, 8, false], ['landing', false, 2, false], ['insights', false, 8, true], ['insights', false, null, true], ['insights', true, 8, false], ['insights', false, 2, false], ['relate', false, 8, false], ['', false, null, false], ['Explore', false, 8, false],
    ];
    for (const [route, saveData, deviceMemory, want] of rows) expect(shouldAutoStart(route, { saveData, deviceMemory }), `${route} ${saveData} ${deviceMemory}`).toBe(want);
  });
  it('autoStartEnv reads navigator.connection.saveData and navigator.deviceMemory; missing or odd values are not set', () => {
    expect(autoStartEnv({ connection: { saveData: true }, deviceMemory: 2 })).toEqual({ saveData: true, deviceMemory: 2 });
    expect(autoStartEnv({})).toEqual({ saveData: false, deviceMemory: null });
    expect(autoStartEnv(undefined)).toEqual({ saveData: false, deviceMemory: null });
    expect(autoStartEnv({ connection: { saveData: 'yes' }, deviceMemory: '8' })).toEqual({ saveData: false, deviceMemory: null });
    expect(autoStartEnv({ deviceMemory: NaN })).toEqual({ saveData: false, deviceMemory: null });
  });
  it('afterFirstPaint gives its idle callback a deadline: a page that draws every frame never goes idle, and Relate must still start (TRAIN1-RED-FIX)', () => {
    const asked: unknown[] = [];
    afterFirstPaint(vi.fn(), { requestIdleCallback: (_f, o) => asked.push(o), setTimeout, clearTimeout });
    expect(asked).toEqual([{ timeout: START_FALLBACK_MS }]);
  });
  it('afterFirstPaint uses requestIdleCallback where there is one, else a 300 ms timer; both can be cancelled', () => {
    const fn = vi.fn();
    const idle: (() => void)[] = [];
    const cancelled: number[] = [];
    const cancel = afterFirstPaint(fn, { requestIdleCallback: (f) => idle.push(f), cancelIdleCallback: (id) => cancelled.push(id), setTimeout, clearTimeout });
    expect(fn).not.toHaveBeenCalled();
    idle[0]!();
    expect(fn).toHaveBeenCalledTimes(1);
    cancel();
    expect(cancelled).toEqual([1]);
    const fn2 = vi.fn();
    afterFirstPaint(fn2, { setTimeout, clearTimeout });
    vi.advanceTimersByTime(START_FALLBACK_MS - 1);
    expect(fn2).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn2).toHaveBeenCalledTimes(1);
    const fn3 = vi.fn();
    afterFirstPaint(fn3, { setTimeout, clearTimeout })();
    vi.advanceTimersByTime(START_FALLBACK_MS);
    expect(fn3).not.toHaveBeenCalled();
  });
});
