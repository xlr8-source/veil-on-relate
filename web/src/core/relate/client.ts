// The page side of the Relate worker (S2-wiring-design sec 2.3, RELATE-DESIGN sec 1.2). This file holds the ONE `new Worker` of the page, and it is
// only ever reached through the dynamic import in runtime.ts start(), so the worker chunk and the wasm never load with a page by themselves.
// Rules this file keeps (each one has a test in client.test.ts):
//  - one query in flight; two lanes, user before background; at most LIMITS.queueMax waiting, then `busy`;
//  - a text is posted only if it is one of the worker's fixed texts (exec.ts fixedTexts), else `refused` `not_fixed`; params only as plain JSON,
//    else `bad_params`; both checks run before anything is posted;
//  - tier 2: free(text) runs the gate on the page too and posts ONE `free` message holding the gate's own print (never the caller's string);
//    a read-only store only (a memory store refuses read_only_unavailable and posts nothing); its watchdog is LIMITS.freeTimeoutMs (5 s);
//  - the watchdog starts when a query is posted (LIMITS.fixedTimeoutMs, or freeTimeoutMs for a free one); on expiry, a trap reply, an `error` or `messageerror` event, or a reply
//    that fails parseFromWorker: terminate, respawn, init again, requeue what waits. More than LIMITS.restartsPerMinute restarts in 60 s = `unstable`;
//  - every worker has a generation; anything a dead generation sends is dropped.
import type { JsonObject } from '../../contracts/common';
import type { DatasetId } from '../../data/datasets';
import { gate } from './cypherGate';
import { fixedTexts } from './exec';
import { LIMITS, parseDescriptor, parseFromWorker, type ErrorCode, type FromWorker, type Lane, type TabStoreDescriptor } from './protocol';
import { RelateTabError, type TabState } from './runner';

export interface WorkerLike {
  postMessage(m: unknown): void;
  terminate(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onmessageerror: ((e: unknown) => void) | null;
}
export interface ClientDeps {
  spawn(): WorkerLike;
  now(): number;
}
export interface ClientInit { dataset: DatasetId; base: string; descriptor: TabStoreDescriptor; cache: 'auto' | 'off' }
export interface Rows { columns: string[]; rows: JsonObject[]; truncated: boolean; engineMs: number; wallMs: number }
export interface Client {
  state(): TabState;
  /** `text` must be one of the fixed texts; the runtime resolves it from a FixedRef (fixed.ts), never from a caller. */
  query(text: string, params: JsonObject, opts?: { lane?: Lane; signal?: AbortSignal }): Promise<Rows>;
  /** Tier 2: a model-written read. Gated here and again in the worker; what is posted is the gate's print, returned as `text`. */
  free?(statement: string, opts?: { signal?: AbortSignal }): Promise<Rows & { text: string }>;
  close(): Promise<void>;
}

/** The one Worker of the page. Vite bundles worker.ts as its own chunk from this exact form. */
const spawnRelateWorker = (): WorkerLike => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
const CLOSE_WAIT_MS = 1000;
const RESTART_WINDOW_MS = 60_000;

/** Plain JSON only: finite numbers, strings, booleans, null, arrays and plain objects, no cycles. Anything else is bad_params. */
export function checkParams(x: unknown): JsonObject {
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('not a finite number'); return; }
    if (typeof v !== 'object') throw new Error('not JSON');
    if (seen.has(v)) throw new Error('a cycle');
    seen.add(v);
    if (Array.isArray(v)) v.forEach(walk);
    else {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new Error('not a plain object');
      Object.values(v).forEach(walk);
    }
    seen.delete(v);
  };
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new RelateTabError('bad_params', null, 'The parameters must be one JSON object.');
  try {
    walk(x);
  } catch {
    throw new RelateTabError('bad_params', null, 'The parameters are not plain JSON.');
  }
  return x as JsonObject;
}

interface Job {
  id: number; kind: 'fixed' | 'free'; text: string; params: JsonObject; lane: Lane; signal?: AbortSignal;
  resolve(r: Rows): void; reject(e: RelateTabError): void;
  done: boolean; postedAt: number; onAbort?: () => void;
}

export function createClient(init: ClientInit, onState: (s: TabState) => void, given: Partial<ClientDeps> = {}): Client {
  const deps: ClientDeps = { spawn: given.spawn ?? spawnRelateWorker, now: given.now ?? (() => performance.now()) };
  let st: TabState = { s: 'loading', phase: 'wasm', done: 0, total: 1 };
  let worker: WorkerLike | null = null;
  let gen = 0;
  let nextId = 1;
  let initId = 0;
  let closeId = 0;
  let inFlight: Job | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  const queues: Record<Lane, Job[]> = { user: [], background: [] };
  const restarts: number[] = [];

  const setState = (s: TabState): void => { st = s; onState(s); };
  const settle = (j: Job, f: () => void): void => {
    if (j.done) return;
    j.done = true;
    if (j.onAbort) j.signal?.removeEventListener('abort', j.onAbort);
    f();
  };
  const fail = (j: Job, code: ErrorCode, message: string, refusal: string | null = null): void => settle(j, () => j.reject(new RelateTabError(code, refusal, message)));
  const stopWatchdog = (): void => { if (watchdog !== null) clearTimeout(watchdog); watchdog = null; };
  const rejectQueued = (code: ErrorCode, message: string): void => {
    for (const lane of ['user', 'background'] as const) for (const j of queues[lane].splice(0)) fail(j, code, message);
  };
  const kill = (): void => {
    stopWatchdog();
    gen++;                                   // from here on, anything the old worker sends is dropped
    try { worker?.terminate(); } catch { /* already gone */ }
    worker = null;
  };

  function spawn(): void {
    const w = deps.spawn();
    const mine = ++gen;
    worker = w;
    w.onmessage = (e) => { if (mine === gen) onReply(e.data); };
    w.onerror = () => { if (mine === gen) restart('crash'); };
    w.onmessageerror = () => { if (mine === gen) restart('crash'); };
    initId = nextId++;
    w.postMessage({ v: 1, id: initId, op: 'init', dataset: init.dataset, base: init.base, descriptor: init.descriptor, cache: init.cache });
  }

  function restart(reason: 'timeout' | 'trap' | 'crash'): void {
    const j = inFlight;
    inFlight = null;
    kill();
    if (j) {
      if (reason === 'timeout') fail(j, 'timeout', 'This query went over the time limit and was stopped.');
      else fail(j, 'trap', 'Relate stopped in this tab while running this query.');
    }
    const t = deps.now();
    while (restarts.length && t - restarts[0]! >= RESTART_WINDOW_MS) restarts.shift();
    restarts.push(t);
    if (restarts.length > LIMITS.restartsPerMinute) {
      rejectQueued('unstable', 'Relate kept stopping in this tab, so it was switched off.');
      setState({ s: 'failed', code: 'unstable' });
      return;
    }
    setState({ s: 'restarting', reason });
    spawn();
  }

  function onReply(data: unknown): void {
    let m: FromWorker;
    try {
      m = parseFromWorker(data);
    } catch {
      restart('crash');                      // a reply that fails the contract means the worker cannot be trusted
      return;
    }
    if (m.id === initId && (st.s === 'loading' || st.s === 'restarting')) {
      if (m.op === 'progress') { setState({ s: 'loading', phase: m.phase, done: m.done, total: m.total }); return; }
      if (m.op === 'ready') { setState({ s: 'ready', store: m.store, ms: m.ms }); pump(); return; }
      if (m.op === 'error') {
        kill();
        rejectQueued(m.code, m.message);
        setState({ s: 'failed', code: m.code });
        return;
      }
    }
    const j = inFlight;
    if (j && m.id === j.id && (m.op === 'rows' || m.op === 'error')) {
      inFlight = null;
      stopWatchdog();
      if (m.op === 'rows') settle(j, () => j.resolve({ columns: m.columns, rows: m.rows, truncated: m.truncated, engineMs: m.ms.engine, wallMs: deps.now() - j.postedAt }));
      else if (m.code === 'trap') { inFlight = j; restart('trap'); return; }
      else fail(j, m.code, m.message, m.refusal);
      pump();
      return;
    }
    restart('crash');                        // a valid message nobody asked for: the worker is off the protocol
  }

  function pump(): void {
    if (inFlight || st.s !== 'ready' || !worker) return;
    const j = queues.user.shift() ?? queues.background.shift();
    if (!j) return;
    if (j.kind === 'free' && st.store.mode === 'rw_memory') {
      // no wall on a memory store (CREATE would succeed there): nothing is posted
      fail(j, 'refused', 'Free Cypher needs a read-only store, and this tab holds Relate in memory.', 'read_only_unavailable');
      pump();
      return;
    }
    inFlight = j;
    j.postedAt = deps.now();
    worker.postMessage({ v: 1, id: j.id, op: 'query', kind: j.kind, text: j.text, params: j.params });
    watchdog = setTimeout(() => { watchdog = null; if (inFlight === j) restart('timeout'); }, j.kind === 'free' ? LIMITS.freeTimeoutMs : LIMITS.fixedTimeoutMs);
  }

  /** Queue one job (the checks that both doors share). The caller has already checked the text and the params. */
  function enqueue<T extends Rows>(kind: Job['kind'], text: string, params: JsonObject, opts: { lane?: Lane; signal?: AbortSignal }, done: (r: Rows) => T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const lane: Lane = opts.lane ?? 'user';
      if (st.s === 'failed') { reject(new RelateTabError(st.code, null, 'Relate is not running in this tab.')); return; }
      if (st.s === 'off') { reject(new RelateTabError('closed', null, 'Relate was closed in this tab.')); return; }
      if (opts.signal?.aborted) { reject(new RelateTabError('closed', null, 'The query was cancelled.')); return; }
      if (queues.user.length + queues.background.length >= LIMITS.queueMax) { reject(new RelateTabError('busy', null, 'Too many queries are waiting.')); return; }
      const job: Job = { id: nextId++, kind, text, params: structuredClone(params), lane, signal: opts.signal, resolve: (r) => resolve(done(r)), reject, done: false, postedAt: 0 };
      if (opts.signal) {
        job.onAbort = () => {
          const q = queues[lane];
          const i = q.indexOf(job);
          if (i >= 0) q.splice(i, 1);
          // still in flight: the slot stays taken until its reply (or the watchdog); the reply is then dropped
          fail(job, 'closed', 'The query was cancelled.');
        };
        opts.signal.addEventListener('abort', job.onAbort, { once: true });
      }
      queues[lane].push(job);
      pump();
    });
  }

  function query(text: string, params: JsonObject, opts: { lane?: Lane; signal?: AbortSignal } = {}): Promise<Rows> {
    try {
      if (!fixedTexts().has(text)) throw new RelateTabError('refused', 'not_fixed', 'That text is not one of the fixed queries.');
      checkParams(params);
    } catch (e) {
      return Promise.reject(e);
    }
    return enqueue('fixed', text, params, opts, (r) => r);
  }

  function free(statement: string, opts: { signal?: AbortSignal } = {}): Promise<Rows & { text: string }> {
    const g = gate(statement);
    if (!g.ok) return Promise.reject(new RelateTabError('refused', g.code, g.message));
    return enqueue('free', g.canonical, {}, opts, (r) => ({ ...r, text: g.canonical }));
  }

  function close(): Promise<void> {
    if (st.s === 'off') return Promise.resolve();
    const w = worker;
    rejectQueued('closed', 'Relate was closed in this tab.');
    if (inFlight) fail(inFlight, 'closed', 'Relate was closed in this tab.');
    inFlight = null;
    stopWatchdog();
    setState({ s: 'off' });
    if (!w) return Promise.resolve();
    // The old generation may answer `closed` once; then it is terminated. Everything else it sends is dropped.
    const mine = ++gen;
    worker = null;
    return new Promise<void>((resolve) => {
      let finished = false;
      const end = (): void => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        w.onmessage = null; w.onerror = null; w.onmessageerror = null;
        try { w.terminate(); } catch { /* already gone */ }
        resolve();
      };
      const timer = setTimeout(end, CLOSE_WAIT_MS);
      closeId = nextId++;
      w.onmessage = (e) => {
        if (mine !== gen) return;
        try {
          const m = parseFromWorker(e.data);
          if (m.op === 'closed' && m.id === closeId) end();
        } catch { /* dropped */ }
      };
      w.onerror = () => end();
      w.onmessageerror = () => end();
      try { w.postMessage({ v: 1, id: closeId, op: 'close' }); } catch { end(); }
    });
  }

  setState(st);
  spawn();
  return { state: () => st, query, free, close };
}

export interface ConnectDeps extends Partial<ClientDeps> {
  /** GET a same-origin JSON file. Default: fetch() with no credentials beyond the defaults, throws on a non-OK status. */
  fetchJson?(url: string): Promise<unknown>;
  /** The folder of the datasets' files. Default: the site's data/ folder (next to assets/, where this chunk lives). */
  dataBase?: string;
}

const defaultDataBase = (): string =>
  // Built site: this chunk is assets/client-<hash>.js and the data is ../data/. Dev server: public/ is served at the root.
  import.meta.env.DEV ? new URL('/data/', globalThis.location.href).href : new URL('../data/', import.meta.url).href;

const defaultFetchJson = async (url: string): Promise<unknown> => {
  const res = await fetch(url);
  if (!res.ok) throw new RelateTabError('fetch_failed', null, `The data description could not be downloaded (${res.status}).`);
  return res.json();
};

/** 17c: start the client on a descriptor the page built itself (a visitor's pack, `pack.path` a blob URL). Same checks as a fetched one; nothing is fetched here. */
export function connectWith(descriptor: TabStoreDescriptor, base: string, onState: (s: TabState) => void, given: Partial<ClientDeps> = {}): Client {
  let checked: TabStoreDescriptor;
  try {
    checked = parseDescriptor(descriptor);
  } catch {
    throw new RelateTabError('bad_pack', null, 'The data description for Relate is not valid.');
  }
  return createClient({ dataset: checked.dataset, base, descriptor: checked, cache: 'auto' }, onState, given);
}

/** Fetch data/<ds>/tab-store.json, check it, and start the client with it. Throws RelateTabError fetch_failed or bad_pack; no worker before that. */
export async function connect(ds: DatasetId, onState: (s: TabState) => void, given: ConnectDeps = {}): Promise<Client> {
  const url = new URL(`${ds}/tab-store.json`, given.dataBase ?? defaultDataBase()).href;
  let raw: unknown;
  try {
    raw = await (given.fetchJson ?? defaultFetchJson)(url);
  } catch (e) {
    if (e instanceof RelateTabError) throw e;
    throw new RelateTabError('fetch_failed', null, 'The data description for Relate could not be fetched.');
  }
  let descriptor: TabStoreDescriptor;
  try {
    descriptor = parseDescriptor(raw);
  } catch {
    throw new RelateTabError('bad_pack', null, 'The data description for Relate is not valid.');
  }
  if (descriptor.dataset !== ds) throw new RelateTabError('bad_pack', null, 'The data description is for another dataset.');
  return createClient({ dataset: ds, base: url, descriptor, cache: 'auto' }, onState, given);
}
