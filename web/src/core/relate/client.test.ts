// client.ts with a fake worker and fake timers (S2-wiring-design sec 2.3 and sec 8 W3 row; RELATE-DESIGN sec 1.2): one query in flight, two lanes,
// the queue cap, the watchdog from post time, terminate + respawn + requeue, generations, 3 restarts a minute, abort, close, param checks,
// the fixed-text check before posting, and every reply through parseFromWorker. Each GUARD case plants the fault and shows the door refusing it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from '../../contracts/common';
import { createClient, connect, type Client, type ClientDeps } from './client';
import type { DatasetId } from '../../data/datasets';
import { HELPER_TEXTS } from './exec';
import { DESCRIPTOR, FakeHub } from './fakeWorker.testutil';
import { LIMITS } from './protocol';
import { RelateTabError, type TabState } from './runner';

const T1 = HELPER_TEXTS.counts_nodes;
const T2 = HELPER_TEXTS.counts_rels;
const T3 = HELPER_TEXTS.all_nodes;

let hub: FakeHub;
let states: TabState[];
const deps = (): Partial<ClientDeps> => ({ spawn: hub.spawn, now: () => Date.now() });
const make = (): Client => createClient({ dataset: 'demo', base: 'http://127.0.0.1:4990/data/demo/tab-store.json', descriptor: DESCRIPTOR, cache: 'auto' }, (s) => states.push(s), deps());
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
/** A promise that is already observed (so a rejection never counts as unhandled), with its outcome readable. */
function track<T>(p: Promise<T>): { p: Promise<T>; out: () => { ok: true; v: T } | { ok: false; e: RelateTabError } | null } {
  let out: { ok: true; v: T } | { ok: false; e: RelateTabError } | null = null;
  p.then((v) => { out = { ok: true, v }; }, (e: RelateTabError) => { out = { ok: false, e }; });
  return { p, out: () => out };
}
const code = (t: ReturnType<typeof track>): string | undefined => { const o = t.out(); return o && !o.ok ? o.e.code : undefined; };

beforeEach(() => {
  vi.useFakeTimers();
  hub = new FakeHub();
  states = [];
});
afterEach(() => { vi.useRealTimers(); });

describe('start', () => {
  it('spawns one worker and posts one init with the descriptor and cache auto; progress and ready move the state', async () => {
    const c = make();
    expect(hub.workers.length).toBe(1);
    expect(hub.last.posted).toEqual([{ v: 1, id: hub.last.init.id, op: 'init', dataset: 'demo', base: 'http://127.0.0.1:4990/data/demo/tab-store.json', descriptor: DESCRIPTOR, cache: 'auto' }]);
    expect(c.state()).toEqual({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
    hub.last.progress('nodes', 3, 10);
    expect(c.state()).toEqual({ s: 'loading', phase: 'nodes', done: 3, total: 10 });
    hub.last.ready('ro_built');
    expect(c.state()).toMatchObject({ s: 'ready', store: { dataset: 'demo', mode: 'ro_built' }, ms: { total: 70 } });
    expect(states.map((s) => s.s)).toEqual(['loading', 'loading', 'ready']);
  });
  it('an init error fails the state with that code, rejects what waits, terminates the worker, and later queries get the same code', async () => {
    const c = make();
    const q = track(c.query(T1, {}));
    hub.last.initError('bad_pack');
    await settle();
    expect(c.state()).toEqual({ s: 'failed', code: 'bad_pack' });
    expect(code(q)).toBe('bad_pack');
    expect(hub.last.terminated).toBe(true);
    const later = track(c.query(T1, {}));
    await settle();
    expect(code(later)).toBe('bad_pack');
    expect(hub.workers.length).toBe(1);
  });
});

describe('one in flight, two lanes, the cap', () => {
  it('nothing is posted before ready; then one query at a time, in order', async () => {
    const c = make();
    const a = track(c.query(T1, {}));
    const b = track(c.query(T2, {}));
    expect(hub.last.queries()).toEqual([]);
    hub.last.ready();
    expect(hub.last.queries().map((q) => q.text)).toEqual([T1]);
    hub.last.rows([{ l: ['Company'], k: 5 }], 2.25);
    await settle();
    expect(a.out()).toMatchObject({ ok: true, v: { rows: [{ l: ['Company'], k: 5 }], engineMs: 2.25 } });
    expect(hub.last.queries().map((q) => q.text)).toEqual([T1, T2]);
    hub.last.rows([]);
    await settle();
    expect(b.out()?.ok).toBe(true);
  });
  it('a query posts kind fixed, the text and the params as plain JSON', () => {
    const c = make();
    hub.last.ready();
    void c.query(HELPER_TEXTS.nbr_hop, { ids: ['c:ZZ000101'] });
    expect(hub.last.lastQuery()).toEqual({ v: 1, id: hub.last.lastQuery().id, op: 'query', kind: 'fixed', text: HELPER_TEXTS.nbr_hop, params: { ids: ['c:ZZ000101'] } });
  });
  it('user lane before background lane, FIFO inside a lane', async () => {
    const c = make();
    hub.last.ready();
    void c.query(T1, {}, { lane: 'background' });
    void c.query(T2, {}, { lane: 'background' });
    void c.query(T3, {}, { lane: 'user' });
    void c.query(HELPER_TEXTS.all_links, {}, { lane: 'user' });
    const order = [hub.last.lastQuery().text];
    for (let i = 0; i < 3; i++) { hub.last.rows([]); await settle(); order.push(hub.last.lastQuery().text); }
    expect(order).toEqual([T1, T3, HELPER_TEXTS.all_links, T2]);
  });
  it(`queue cap: ${LIMITS.queueMax} may wait, the next is refused busy and never posted`, async () => {
    const c = make();
    hub.last.ready();
    void c.query(T1, {});                                     // in flight, not queued
    const waiting = Array.from({ length: LIMITS.queueMax }, () => track(c.query(T2, {})));
    const over = track(c.query(T3, {}));
    await settle();
    expect(code(over)).toBe('busy');
    expect(waiting.every((w) => w.out() === null)).toBe(true);
    expect(hub.last.queries().some((q) => q.text === T3)).toBe(false);
  });
  it(`queue cap counts both lanes: ${LIMITS.queueMax} background waiting, then a user query is refused busy and never posted`, async () => {
    const c = make();
    hub.last.ready();
    void c.query(T1, {});                                     // in flight, not queued
    const waiting = Array.from({ length: LIMITS.queueMax }, () => track(c.query(T2, {}, { lane: 'background' })));
    const user = track(c.query(T3, {}, { lane: 'user' }));
    await settle();
    expect(code(user)).toBe('busy');
    expect(waiting.every((w) => w.out() === null)).toBe(true);
    expect(hub.last.queries().some((q) => q.text === T3)).toBe(false);
  });
});

describe('watchdog, restart, requeue, generations', () => {
  it('the watchdog starts at post time (not queue time); on expiry: terminate, reject timeout, restart, init again, requeue the rest', async () => {
    const c = make();
    const a = track(c.query(T1, {}));
    const b = track(c.query(T2, {}));
    vi.advanceTimersByTime(30_000);                           // waiting for ready does not count
    hub.last.ready();
    const first = hub.last;
    vi.advanceTimersByTime(LIMITS.fixedTimeoutMs - 1);
    await settle();
    expect(a.out()).toBeNull();
    vi.advanceTimersByTime(1);
    await settle();
    expect(code(a)).toBe('timeout');
    expect(first.terminated).toBe(true);
    expect(c.state()).toEqual({ s: 'restarting', reason: 'timeout' });
    expect(hub.workers.length).toBe(2);
    expect(hub.last.init).toMatchObject({ op: 'init', dataset: 'demo', cache: 'auto' });
    expect(hub.last.queries()).toEqual([]);
    hub.last.ready();
    expect(hub.last.queries().map((q) => q.text)).toEqual([T2]);  // b requeued onto the new worker, its own clock starts now
    vi.advanceTimersByTime(LIMITS.fixedTimeoutMs - 1);
    hub.last.rows([]);
    await settle();
    expect(b.out()?.ok).toBe(true);
  });
  it('a trap reply rejects that query trap, restarts (reason trap) and requeues the rest', async () => {
    const c = make();
    hub.last.ready();
    const a = track(c.query(T1, {}));
    const b = track(c.query(T2, {}));
    hub.last.error('trap');
    await settle();
    expect(code(a)).toBe('trap');
    expect(c.state()).toEqual({ s: 'restarting', reason: 'trap' });
    hub.last.ready();
    expect(hub.last.lastQuery().text).toBe(T2);
    expect(b.out()).toBeNull();
  });
  it('an error event and a messageerror event are a crash: reject the one in flight, restart, requeue', async () => {
    for (const how of ['crash', 'messageError'] as const) {
      hub = new FakeHub();
      const c = make();
      hub.last.ready();
      const a = track(c.query(T1, {}));
      const b = track(c.query(T2, {}));
      hub.last[how]();
      await settle();
      expect(code(a), how).toBe('trap');
      expect(c.state(), how).toEqual({ s: 'restarting', reason: 'crash' });
      expect(hub.workers[0]!.terminated).toBe(true);
      hub.last.ready();
      expect(hub.last.lastQuery().text).toBe(T2);
      expect(b.out()).toBeNull();
    }
  });
  it('GUARD: a reply that fails parseFromWorker counts as a crash (planted: an extra key, an unknown op, a bad version, not an object)', async () => {
    const bad: unknown[] = [
      (id: number) => ({ v: 1, id, op: 'rows', columns: [], rows: [], truncated: false, ms: { engine: 1, wall: 1 }, extra: 1 }),
      (id: number) => ({ v: 1, id, op: 'teleport' }),
      (id: number) => ({ v: 2, id, op: 'closed' }),
      () => 'rows',
    ];
    for (const f of bad as ((id: number) => unknown)[]) {
      hub = new FakeHub();
      const c = make();
      hub.last.ready();
      const a = track(c.query(T1, {}));
      hub.last.send(f(hub.last.lastQuery().id));
      await settle();
      expect(code(a)).toBe('trap');
      expect(c.state()).toEqual({ s: 'restarting', reason: 'crash' });
      expect(hub.workers.length).toBe(2);
    }
  });
  it('a valid reply for an id that is not in flight is a crash too (the worker is not following the protocol)', async () => {
    const c = make();
    hub.last.ready();
    const a = track(c.query(T1, {}));
    hub.last.rows([], 1, hub.last.lastQuery().id + 100);
    await settle();
    expect(code(a)).toBe('trap');
    expect(c.state()).toEqual({ s: 'restarting', reason: 'crash' });
  });
  it('GUARD: a reply from a dead generation is dropped (planted: the old worker answers after the restart, with the very id now in flight)', async () => {
    const c = make();
    hub.last.ready();
    const a = track(c.query(T1, {}));
    const b = track(c.query(T2, {}));
    const old = hub.last;
    vi.advanceTimersByTime(LIMITS.fixedTimeoutMs);
    await settle();
    expect(code(a)).toBe('timeout');
    hub.last.ready();
    const now = hub.last.lastQuery();
    old.rows([{ planted: 'stale' }], 1, now.id);               // same id, wrong generation
    old.rows([{ planted: 'stale' }], 1, old.lastQuery().id);
    old.crash();
    old.messageError();
    await settle();
    expect(b.out()).toBeNull();
    expect(c.state().s).toBe('ready');
    expect(hub.workers.length).toBe(2);
    hub.last.rows([{ k: 1 }]);
    await settle();
    expect(b.out()).toMatchObject({ ok: true, v: { rows: [{ k: 1 }] } });
  });
  it('GUARD: after an init error, a late message from the dead worker starts nothing (planted: kill() leaves the generation open)', async () => {
    const c = make();
    const dead = hub.last;
    dead.initError('bad_pack');
    await settle();
    expect(c.state()).toEqual({ s: 'failed', code: 'bad_pack' });
    dead.progress('wasm', 0, 1);
    dead.send({ v: 1, id: 999, op: 'closed' });
    dead.crash();
    await settle();
    expect(hub.workers.length).toBe(1);
    expect(c.state()).toEqual({ s: 'failed', code: 'bad_pack' });
  });
  it('GUARD: after unstable, a late message from the dead worker starts nothing, even once the 60 s window has passed', async () => {
    const c = make();
    hub.last.ready();
    for (let i = 0; i <= LIMITS.restartsPerMinute; i++) { hub.last.crash(); await settle(); if (c.state().s === 'restarting') hub.last.ready(); }
    expect(c.state()).toEqual({ s: 'failed', code: 'unstable' });
    const n = hub.workers.length;
    vi.advanceTimersByTime(61_000);
    hub.last.send({ v: 1, id: 999, op: 'closed' });
    await settle();
    expect(hub.workers.length).toBe(n);
    expect(c.state()).toEqual({ s: 'failed', code: 'unstable' });
  });
  it(`more than ${LIMITS.restartsPerMinute} restarts in 60 s: failed unstable, the one in flight rejected trap, the queued ones unstable, no more workers`, async () => {
    const c = make();
    hub.last.ready();
    for (let i = 0; i < LIMITS.restartsPerMinute; i++) {
      hub.last.crash();
      await settle();
      expect(c.state()).toEqual({ s: 'restarting', reason: 'crash' });
      vi.advanceTimersByTime(1000);
      hub.last.ready();
    }
    expect(hub.workers.length).toBe(1 + LIMITS.restartsPerMinute);
    const running = track(c.query(T1, {}));
    const queued = track(c.query(T2, {}));
    hub.last.crash();
    await settle();
    expect(c.state()).toEqual({ s: 'failed', code: 'unstable' });
    expect(code(running)).toBe('trap');
    expect(code(queued)).toBe('unstable');
    expect(hub.workers.length).toBe(1 + LIMITS.restartsPerMinute);
    expect(hub.last.terminated).toBe(true);
    const after = track(c.query(T1, {}));
    await settle();
    expect(code(after)).toBe('unstable');
  });
  it('restarts more than 60 s apart never add up to unstable', async () => {
    const c = make();
    hub.last.ready();
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(61_000);
      hub.last.crash();
      await settle();
      hub.last.ready();
    }
    expect(c.state().s).toBe('ready');
    expect(hub.workers.length).toBe(7);
  });
});

describe('GUARD: what the client refuses before anything is posted', () => {
  it('params that are not plain JSON are bad_params: NaN, Infinity, undefined, a function, a bigint, a symbol, a Date, a cycle', async () => {
    const c = make();
    hub.last.ready();
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    const bad: unknown[] = [{ x: NaN }, { x: Infinity }, { x: undefined }, { x: () => 1 }, { x: 1n }, { x: Symbol('s') }, { x: new Date(0) }, cyc, { ids: [1, [NaN]] }, null, [], 'x'];
    for (const p of bad) {
      const r = track(c.query(T1, p as JsonObject));
      await settle();
      expect(code(r), String(p)).toBe('bad_params');
    }
    expect(hub.last.queries()).toEqual([]);
  });
  it('a queued job posts the params as they were checked: the client copies them at enqueue (planted: the caller grows its array while the job waits)', async () => {
    const c = make();
    hub.last.ready();
    void c.query(T1, {});                                     // in flight, so the next one waits
    const p = { ids: ['c:A'] } as { ids: unknown[] };
    void c.query(HELPER_TEXTS.nbr_hop, p as JsonObject).catch(() => {});
    p.ids.push(Number.NaN, 'c:B');
    hub.last.rows([]);
    await settle();
    expect(hub.last.lastQuery()).toMatchObject({ text: HELPER_TEXTS.nbr_hop, params: { ids: ['c:A'] } });
  });
  it('a text that is not one of the fixed texts is refused not_fixed (planted: a write, a padded helper, an unrendered template token)', async () => {
    const c = make();
    hub.last.ready();
    for (const t of ['MATCH (n) DETACH DELETE n', `${T1} `, 'MATCH p = (o)-[:CONTROLS*1..$$max_depth$$]->(c) RETURN p']) {
      const r = track(c.query(t, {}));
      await settle();
      expect(r.out()).toMatchObject({ ok: false, e: { code: 'refused', refusal: 'not_fixed' } });
    }
    expect(hub.last.queries()).toEqual([]);
  });
});

describe('abort and close', () => {
  it('an aborted queued query is removed and never posted; an already-aborted signal is refused at once', async () => {
    const c = make();
    hub.last.ready();
    void c.query(T1, {});
    const ac = new AbortController();
    const bg = track(c.query(T2, {}, { lane: 'background', signal: ac.signal }));
    ac.abort();
    await settle();
    expect(code(bg)).toBe('closed');
    const pre = new AbortController();
    pre.abort();
    const at = track(c.query(T3, {}, { signal: pre.signal }));
    await settle();
    expect(code(at)).toBe('closed');
    hub.last.rows([]);
    await settle();
    expect(hub.last.queries().map((q) => q.text)).toEqual([T1]);
  });
  it('an aborted query in flight is rejected now; its late reply is dropped and the next query waits for it', async () => {
    const c = make();
    hub.last.ready();
    const ac = new AbortController();
    const a = track(c.query(T1, {}, { signal: ac.signal }));
    const b = track(c.query(T2, {}));
    ac.abort();
    await settle();
    expect(code(a)).toBe('closed');
    expect(hub.last.queries().map((q) => q.text)).toEqual([T1]);  // still one in flight
    hub.last.rows([{ late: true }]);
    await settle();
    expect(hub.last.queries().map((q) => q.text)).toEqual([T1, T2]);
    hub.last.rows([]);
    await settle();
    expect(b.out()?.ok).toBe(true);
  });
  it('close rejects everything closed, posts close, terminates on the closed reply, and drops later messages', async () => {
    const c = make();
    hub.last.ready();
    const a = track(c.query(T1, {}));
    const b = track(c.query(T2, {}));
    const done = track(c.close());
    await settle();
    expect(code(a)).toBe('closed');
    expect(code(b)).toBe('closed');
    expect(hub.last.posted.at(-1)).toMatchObject({ op: 'close' });
    expect(c.state()).toEqual({ s: 'off' });
    expect(done.out()).toBeNull();
    hub.last.closed();
    await settle();
    expect(done.out()?.ok).toBe(true);
    expect(hub.last.terminated).toBe(true);
    hub.last.rows([], 1, 999);                                  // a message after close: no crash, no restart
    await settle();
    expect(hub.workers.length).toBe(1);
    const later = track(c.query(T1, {}));
    await settle();
    expect(code(later)).toBe('closed');
  });
  it('close during the start (late close): close is posted, a worker that never answers is terminated after 1 s, no restart', async () => {
    const c = make();
    const done = track(c.close());
    expect(hub.last.posted.map((p) => p.op)).toEqual(['init', 'close']);
    vi.advanceTimersByTime(999);
    await settle();
    expect(done.out()).toBeNull();
    vi.advanceTimersByTime(1);
    await settle();
    expect(done.out()?.ok).toBe(true);
    expect(hub.last.terminated).toBe(true);
    hub.last.ready();                                           // a late ready from the closed worker is dropped
    expect(c.state()).toEqual({ s: 'off' });
    expect(hub.workers.length).toBe(1);
  });
});

describe('wall time and engine time', () => {
  it('engineMs is the engine number; wallMs is post to reply on the page (diagnostics only)', async () => {
    const c = make();
    hub.last.ready();
    const a = track(c.query(T1, {}));
    vi.advanceTimersByTime(250);
    hub.last.rows([], 3.5);
    await settle();
    expect(a.out()).toMatchObject({ ok: true, v: { engineMs: 3.5, wallMs: 250 } });
  });
});

describe('connect: fetch the descriptor, check it, then start', () => {
  const ok = (body: unknown) => async (url: string) => { seen.push(url); return body; };
  let seen: string[] = [];
  beforeEach(() => { seen = []; });
  it('fetches data/<ds>/tab-store.json from the data base, parses it and posts init with that url as base', async () => {
    const c = await connect('demo', (s) => states.push(s), { ...deps(), fetchJson: ok(DESCRIPTOR), dataBase: 'http://127.0.0.1:4990/data/' });
    expect(seen).toEqual(['http://127.0.0.1:4990/data/demo/tab-store.json']);
    expect(hub.last.init).toMatchObject({ dataset: 'demo', base: 'http://127.0.0.1:4990/data/demo/tab-store.json', descriptor: DESCRIPTOR, cache: 'auto' });
    expect(c.state().s).toBe('loading');
  });
  it('a failed fetch is fetch_failed, a descriptor that does not parse or names another dataset is bad_pack; no worker is spawned', async () => {
    const fail = async () => { throw new TypeError('Failed to fetch'); };
    await expect(connect('demo', () => {}, { ...deps(), fetchJson: fail, dataBase: 'http://x.invalid/data/' })).rejects.toMatchObject({ code: 'fetch_failed' });
    await expect(connect('demo', () => {}, { ...deps(), fetchJson: ok({ ...DESCRIPTOR, extra: 1 }), dataBase: 'http://x.invalid/data/' })).rejects.toMatchObject({ code: 'bad_pack' });
    await expect(connect('other' as DatasetId, () => {}, { ...deps(), fetchJson: ok(DESCRIPTOR), dataBase: 'http://x.invalid/data/' })).rejects.toMatchObject({ code: 'bad_pack' });
    expect(hub.workers.length).toBe(0);
  });
});
