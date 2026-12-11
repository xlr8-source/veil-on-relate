// The tab runtime (RELATE-DESIGN sec 1.2, runner.ts TabRuntime). One runtime per dataset, module-level, so every page part shares it; one started
// at a time (starting one closes the others). start() is idempotent and reaches the worker ONLY through the dynamic import below, so the client
// chunk, the worker chunk and the wasm never load with a page by themselves. fixed() resolves its text with fixed.ts (never from a caller), posts one
// statement per message through the client, and returns RunResult.ms as the engine's own elapsed_ms (summed over the statements of the run);
// wall_ms is for diagnostics only and is never shown. free() is tier 2 (AI-BRAIN sec 3): the client gates the statement and posts its print as one `free` message.
// This file is in the page's static graph: it imports no parser, no wasm and no worker code.
import type { JsonObject } from '../../contracts/common';
import type { DatasetId } from '../../data/datasets';
import type { QueryId } from '../../analytics/types';
import type { Client, ConnectDeps } from './client';
import { planFixed, resultOf, stepParams } from './fixed';
import type { Lane, StoreInfo, TabStoreDescriptor } from './protocol';
import { RelateTabError, type FixedRef, type RelateRunner, type RunResult, type TabRuntime, type TabState } from './runner';

export interface ClientModule {
  connect(ds: DatasetId, onState: (s: TabState) => void, deps?: ConnectDeps): Promise<Client>;
  /** 17c: the client on a descriptor the page built (client.ts connectWith). */
  connectWith?(descriptor: TabStoreDescriptor, base: string, onState: (s: TabState) => void): Client;
}
export interface RuntimeDeps {
  /** Load the client chunk. Default: the one lazy import of the page. */
  load(): Promise<ClientModule>;
  /** A module Worker and WebAssembly exist here. Default: both globals are there. Without them: `unsupported`, nothing loaded or fetched. */
  supported?(): boolean;
}
const hasWorkerAndWasm = (): boolean => typeof Worker === 'function' && typeof WebAssembly === 'object';
const loadClient = (): Promise<ClientModule> => import('./client');

interface Registry { get(ds: DatasetId): TabRuntime; started(ds: DatasetId): void }

export function createTabRuntime(dataset: DatasetId, deps: RuntimeDeps, registry?: Pick<Registry, 'started'>): TabRuntime {
  let st: TabState = { s: 'off' };
  let client: Promise<Client> | null = null;
  let token = 0;
  let lastStore: StoreInfo | null = null;
  let runnerFor: { store: StoreInfo; r: RelateRunner } | null = null;
  const listeners = new Set<(s: TabState) => void>();
  const setState = (s: TabState): void => {
    st = s;
    if (s.s === 'ready') lastStore = s.store;
    for (const fn of [...listeners]) fn(s);
  };

  function start(): void {
    if (st.s !== 'off' && st.s !== 'failed') return;
    const mine = ++token;
    if (!(deps.supported ?? hasWorkerAndWasm)()) { client = null; setState({ s: 'failed', code: 'unsupported' }); return; }
    registry?.started(dataset);
    setState({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
    const p = deps.load().then(
      (m) => m.connect(dataset, (s) => { if (mine === token) setState(s); }),
      () => { throw new RelateTabError('wasm_unavailable', null, 'The Relate code could not be loaded in this tab.'); },
    );
    client = p;
    p.then(
      (c) => { if (mine !== token) void c.close(); },
      (e: unknown) => { if (mine === token) { client = null; setState({ s: 'failed', code: e instanceof RelateTabError ? e.code : 'wasm_unavailable' }); } },
    );
  }

  async function fixed(ref: FixedRef, params: JsonObject, opts: { lane?: Lane; signal?: AbortSignal } = {}): Promise<RunResult> {
    const plan = planFixed(ref, params);
    if (st.s === 'failed') throw new RelateTabError(st.code, null, 'Relate is not running in this tab.');
    if (st.s === 'off' || !client) throw new RelateTabError('closed', null, 'Relate is not started in this tab.');
    const c = await client;
    const results: { columns: string[]; rows: JsonObject[] }[] = [];
    const sent: JsonObject = {};
    let ms = 0;
    let wall = 0;
    let truncated = false;
    for (const step of plan.steps) {
      const p = stepParams(step, results);
      const r = await c.query(step.text, p, opts);
      results.push({ columns: r.columns, rows: r.rows });
      Object.assign(sent, p);
      ms += r.engineMs;
      wall += r.wallMs;
      truncated ||= r.truncated;
    }
    const store = st.s === 'ready' ? st.store : lastStore;
    if (!store) throw new RelateTabError('closed', null, 'Relate is not running in this tab.');
    const out = resultOf(plan, results);
    return { columns: out.columns, rows: out.rows, truncated, ms, wall_ms: wall, where: 'tab', relate: store.relate, dataset, mode: store.mode, text: plan.text, params: sent };
  }

  async function free(statement: string, opts: { signal?: AbortSignal } = {}): Promise<RunResult> {
    if (st.s === 'failed') throw new RelateTabError(st.code, null, 'Relate is not running in this tab.');
    if (st.s === 'off' || !client) throw new RelateTabError('closed', null, 'Relate is not started in this tab.');
    const c = await client;
    if (!c.free) throw new RelateTabError('closed', null, 'This Relate client has no free lane.');
    const r = await c.free(statement, opts);
    const store = st.s === 'ready' ? st.store : lastStore;
    if (!store) throw new RelateTabError('closed', null, 'Relate is not running in this tab.');
    return { columns: r.columns, rows: r.rows, truncated: r.truncated, ms: r.engineMs, wall_ms: r.wallMs, where: 'tab', relate: store.relate, dataset, mode: store.mode, text: r.text, params: {} };
  }

  function runner(): RelateRunner | null {
    if (st.s !== 'ready') return null;
    if (runnerFor?.store !== st.store) {
      const store = st.store;
      runnerFor = {
        store,
        r: {
          where: 'tab',
          relate: store.relate,
          run: async (q: { name: QueryId; params: JsonObject }) => {
            const r = await fixed({ source: 'analytics', id: q.name }, q.params);
            return { rows: r.rows, ms: r.ms, text: r.text };
          },
        },
      };
    }
    return runnerFor.r;
  }

  async function close(): Promise<void> {
    token++;
    const c = client;
    client = null;
    if (st.s !== 'off') setState({ s: 'off' });
    if (!c) return;
    try {
      await (await c).close();
    } catch { /* the start had failed: nothing to close */ }
  }

  return {
    dataset,
    state: () => st,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    start,
    fixed,
    free,
    runner,
    close,
  };
}

/** One runtime per dataset; starting one closes the others (a dataset switch closes the old worker, its pending queries rejected `closed`). */
export function createRegistry(deps: RuntimeDeps): Registry {
  const all = new Map<DatasetId, TabRuntime>();
  const reg: Registry = {
    get(ds) {
      let rt = all.get(ds);
      if (!rt) { rt = createTabRuntime(ds, deps, reg); all.set(ds, rt); }
      return rt;
    },
    started(ds) { for (const [k, rt] of all) if (k !== ds) void rt.close(); },
  };
  return reg;
}

let shared: Registry | null = null;
let loaded: TabRuntime | null = null;
/** The page's runtime for a dataset (module-level: Explore, the graph and the hosted door share it). While a visitor's file is open (17c) it is the one on that file. */
export function tabRuntime(ds: DatasetId): TabRuntime {
  if (loaded?.dataset === ds) return loaded;
  shared ??= createRegistry({ load: loadClient });
  return shared.get(ds);
}

/** 17c: a runtime on a descriptor the page built from a file the visitor picked. It is not in the registry: starting it closes nothing, the caller does. */
export function loadedRuntime(descriptor: TabStoreDescriptor, base: string, load: () => Promise<ClientModule> = loadClient): TabRuntime {
  return createTabRuntime(descriptor.dataset, {
    load: async () => {
      const m = await load();
      if (!m.connectWith) throw new RelateTabError('wasm_unavailable', null, 'The Relate code could not be loaded in this tab.');
      const connectWith = m.connectWith;
      return { connect: async (_ds, onState) => connectWith(descriptor, base, onState) };
    },
  });
}
/** Make `rt` the runtime tabRuntime() gives for its dataset, or null: the demo's own again. */
export function setLoadedRuntime(rt: TabRuntime | null): void { loaded = rt; }

// ---- when to start without a click ----
export interface AutoStartEnv { saveData: boolean; deviceMemory: number | null }
/** Only Explore, Insights (the same rules), the company dossier (unused yet) and Home once its worked example is in view (R1 S6: the page passes
 *  'landing' only then) start the runtime by themselves, and never with Save-Data on or under 4 GB of device memory.
 *  A browser that does not say its memory (Safari, Firefox) counts as allowed. */
export function shouldAutoStart(route: string, env: AutoStartEnv): boolean {
  if (route !== 'explore' && route !== 'insights' && route !== 'company' && route !== 'landing') return false;
  if (env.saveData) return false;
  return env.deviceMemory === null || env.deviceMemory >= 4;
}
/** What this browser says about Save-Data and its memory. Missing means not set (saveData false, deviceMemory null). */
export function autoStartEnv(nav: unknown = globalThis.navigator): AutoStartEnv {
  const n = (nav ?? {}) as { connection?: { saveData?: unknown }; deviceMemory?: unknown };
  return { saveData: n.connection?.saveData === true, deviceMemory: typeof n.deviceMemory === 'number' && Number.isFinite(n.deviceMemory) ? n.deviceMemory : null };
}
export interface Scheduler {
  requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
}
export const START_FALLBACK_MS = 300;
/** Run `fn` when the page is idle after its first paint (requestIdleCallback), but within 300 ms at the latest: a page that draws every frame (the page graph now draws at once) is never idle. Where there is no requestIdleCallback, after 300 ms. Returns a cancel. */
export function afterFirstPaint(fn: () => void, s: Scheduler = globalThis as unknown as Scheduler): () => void {
  if (typeof s.requestIdleCallback === 'function') {
    const id = s.requestIdleCallback(fn, { timeout: START_FALLBACK_MS });
    return () => s.cancelIdleCallback?.(id);
  }
  const h = s.setTimeout(fn, START_FALLBACK_MS);
  return () => s.clearTimeout(h);
}
