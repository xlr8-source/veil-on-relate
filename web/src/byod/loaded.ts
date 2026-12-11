// The controller of "Upload your .rl file" (17c): one shared piece of state (is a file open, is one being opened, the last plain error), the open and the
// back-to-the-demo actions, and the Backend wrapper pages use while a file is open. No page coupling: Explore mounts it today, Insights later.
// How the demo stays safe (RULING-17C): the demo's runtime keeps running while the file is read and built; only when the new runtime is READY does the
// page swap (tabRuntime('demo') then answers with the loaded one) and the old runtime close. Any error before that changes nothing the visitor sees.
// The blob URL the worker reads the file through is revoked when it is no longer needed: at once when the open failed, was cancelled or never started;
// for an open file only when it is replaced or Back to the demo runs. A worker that times out or crashes is respawned with the original descriptor and
// re-reads that URL, so it must live as long as the file is open.
// Back to the demo keeps the file (OWNER-985): its runtime is closed and its URL revoked as before, and only its read bytes (a Blob) stay in the tab, named in `kept`. Back to the
// file opens those bytes again through the same pipeline as a picked file, so the file's graph, counts and runtime are rebuilt, never carried over. Pages see only `loaded`
// (the active source) and `kept` (a name for the button), so no demo and file data can mix (D-93). At most one of the two is set.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Backend, GraphData, Health } from '../backend/types';
import { loadedRuntime, setLoadedRuntime, tabRuntime, type TabRuntime, type TabState } from '../core/relate';
import type { StoreCounts, StoreInfo, TabStoreDescriptor } from '../core/relate/protocol';
import { readTabProjection } from '../graph/tabData';
import { PackFileError, readPackFile, type PickedFile } from './readPack';
import { readRlFile, startsLikeRl } from './readRl';
import { checkCounts } from './schemaCheck.mjs';
import { BYOD } from './strings';

/**
 * `counts` are the opened store's own (for a .rl the descriptor holds zeros): the worker counts after the open. `graph` is read from that store before the file is
 * published, so the file's graph, counts and identity arrive together and a store whose graph cannot be read is never published.
 */
export interface Loaded { name: string; descriptor: TabStoreDescriptor; runtime: TabRuntime; counts: StoreCounts; graph: GraphData }
export interface ByodState { loaded: Loaded | null; /** The name of the file kept while the demo is shown (Back to the file opens it again), or null. */ kept: string | null; busy: boolean; error: string | null }
export interface ByodDeps {
  createUrl(blob: Blob): string;
  revokeUrl(url: string): void;
  base(): string;
  runtime(descriptor: TabStoreDescriptor, base: string): TabRuntime;
  /** The demo's own runtime (the one tabRuntime('demo') gives while no file is open). */
  demo(): TabRuntime;
  /** The graph of the opened store (Explore's two fixed reads). Rejects when the store cannot be drawn. */
  project(runtime: TabRuntime, store: StoreInfo): Promise<Pick<GraphData, 'nodes' | 'edges'>>;
}
const REAL: ByodDeps = {
  createUrl: (b) => URL.createObjectURL(b),
  revokeUrl: (u) => URL.revokeObjectURL(u),
  base: () => globalThis.location.href,
  runtime: (d, b) => loadedRuntime(d, b),
  demo: () => tabRuntime('demo'),
  project: (rt, store) => readTabProjection(rt, store),
};

/** A file read and ready to open: all that Back to the file needs to open it again with no picker. */
interface Source { name: string; descriptor: TabStoreDescriptor; blob: Blob }

const INITIAL: ByodState = { loaded: null, kept: null, busy: false, error: null };
let state: ByodState = INITIAL;
let demoRuntime: TabRuntime | null = null;                            // captured before the first swap: tabRuntime('demo') is the loaded one afterwards
let attempt: { rt: TabRuntime | null; cancelled: boolean } | null = null;       // the open in progress, if any
let current: Source | null = null;                                    // the open file's source, kept for Back to the demo
let keptSource: Source | null = null;                                  // the file kept while the demo is shown: the same Source, only until another file opens or the tab goes
let held: { url: string; revoke(url: string): void } | null = null;  // the blob URL of the open file, kept for a worker respawn; released on Replace and Back to the demo
const release = (h: typeof held): void => { h?.revoke(h.url); };
const listeners = new Set<() => void>();
const set = (s: Partial<ByodState>): void => { state = { ...state, ...s }; for (const f of [...listeners]) f(); };

export const byodState = (): ByodState => state;
export function subscribeByod(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** For tests: forget everything (the state, the captured demo runtime, a pending open). */
export function resetByod(): void { release(held); held = null; state = INITIAL; demoRuntime = null; attempt = null; current = null; keptSource = null; setLoadedRuntime(null); for (const f of [...listeners]) f(); }
export function useByod(): ByodState {
  const [s, setS] = useState(state);
  useEffect(() => { setS(state); return subscribeByod(() => setS(state)); }, []);
  return s;
}

/** Start `rt` and wait until it is ready; a failed or closed runtime rejects. */
function ready(rt: TabRuntime): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const un = rt.subscribe((s: TabState) => {
      if (s.s === 'ready') { un(); resolve(); } else if (s.s === 'failed' || s.s === 'off') { un(); reject(new Error(s.s)); }
    });
    rt.start();
  });
}

/** Read the file the visitor picked. One door for both kinds: a Relate file starts with MDBCLB01; anything else is read as a pack (and refused in words if it is not one). */
async function readSource(file: PickedFile): Promise<Source> {
  const picked = (await startsLikeRl(file)) ? await readRlFile(file) : await readPackFile(file);
  return { name: picked.name, descriptor: picked.descriptor, blob: new Blob([picked.bytes as unknown as ArrayBuffer], { type: picked.descriptor.pack.path.endsWith('.rl') ? 'application/octet-stream' : 'application/gzip' }) };
}

/** Open the file the visitor picked. Never throws: the result is in the state (loaded, or a plain error with the old data still shown). */
export const openFile = (file: PickedFile, deps: ByodDeps = REAL): Promise<void> => open(() => readSource(file), deps);

/** Open the file that Back to the demo kept, with no file picked. Same pipeline and same outcomes as openFile; does nothing when no file is kept or an open is in progress. */
export async function backToFile(deps: ByodDeps = REAL): Promise<void> {
  const source = keptSource;
  if (source) await open(async () => source, deps);
}

async function open(read: () => Promise<Source>, deps: ByodDeps): Promise<void> {
  if (state.busy) return;
  const mine: { rt: TabRuntime | null; cancelled: boolean } = { rt: null, cancelled: false };
  attempt = mine;
  set({ busy: true, error: null });
  let url: string | null = null;
  try {
    const source = await read();
    if (mine.cancelled) return;
    if (state.loaded?.descriptor.pack.raw_sha256 === source.descriptor.pack.raw_sha256) return;      // the same bytes again: nothing to do
    demoRuntime ??= deps.demo();
    url = deps.createUrl(source.blob);
    const descriptor = { ...source.descriptor, pack: { ...source.descriptor.pack, path: `${url}#${source.descriptor.pack.path}` } };
    const rt = deps.runtime(descriptor, deps.base());
    mine.rt = rt;
    await ready(rt);
    if (mine.cancelled) { void rt.close(); return; }
    const st = rt.state();
    if (st.s !== 'ready') throw new Error('not ready');
    // The schema check on the counts the opened store reported (a .rl file of another schema opens fine and then has nothing to draw).
    const problems = checkCounts(st.store.counts);
    if (problems.length) throw new PackFileError(problems.join(' '));
    // The graph is read before anything is published: a store that opens and counts right can still fail to give its graph (a read over the response ceiling), and Explore must
    // never keep the previous graph on screen under this file's name. Only nodes and edges are kept, never an extra field such as reads.
    let graph: GraphData;
    try {
      const { nodes, edges } = await deps.project(rt, st.store);
      graph = { nodes, edges, layout: {} };
    } catch {
      throw new PackFileError(BYOD.graphFailed);
    }
    if (mine.cancelled) { void rt.close(); return; }
    const previous = state.loaded?.runtime ?? demoRuntime;
    const replaced = held;
    held = { url, revoke: deps.revokeUrl };   // the open file keeps its URL: the finally below must not revoke it
    url = null;
    current = source;
    keptSource = null;   // a file opened (or opened again) is the one file the tab holds
    setLoadedRuntime(rt);
    set({ loaded: { name: source.name, descriptor, runtime: rt, counts: st.store.counts, graph }, kept: null });
    void previous.close().finally(() => release(replaced));   // the replaced file's URL goes once its runtime is closed
  } catch (e) {
    if (!mine.cancelled) set({ error: e instanceof PackFileError ? e.message : BYOD.startFailed });
    if (mine.rt && !mine.cancelled) void mine.rt.close();
  } finally {
    if (url) deps.revokeUrl(url);
    if (attempt === mine) attempt = null;
    set({ busy: false });
  }
}

/** Leave the file: a file still being opened is cancelled; an open one is closed (its store freed first, its URL revoked) and kept by name for Back to the file, and the demo's own runtime starts again. */
export async function backToDemo(deps: ByodDeps = REAL): Promise<void> {
  if (attempt) { attempt.cancelled = true; await attempt.rt?.close(); }
  const cur = state.loaded;
  if (!cur) return;
  setLoadedRuntime(null);
  keptSource = current;
  current = null;
  set({ loaded: null, kept: keptSource?.name ?? null, error: null });
  const mine = held;   // this file's URL: taken now, so a file opened while the close below is slow owns its own URL and this close never revokes it
  held = null;
  await cur.runtime.close();
  release(mine);
  if (!state.loaded) (demoRuntime ?? deps.demo()).start();   // another file took over during the close: the demo stays closed under it
}

const flat = (c: StoreCounts): Record<string, number> => ({ ...c.nodes, ...c.rels });

/** The backend a page reads while a file is open: the store line and the graph are the file's. Ask runs on the file when the door takes the visitor's key (over), else the chat has only the recorded demo examples. */
export function loadedBackend(base: Backend, l: Loaded): Backend {
  const store = { sha: l.descriptor.manifest_sha256, counts: flat(l.counts) };
  // OWNER-1039: a door that takes the visitor's own key serves the file itself, over the file's store and graph: Ask runs live on the file (no safety reason for the old
  // recorded-examples freeze was found; 17c's freeze scope). The chips fit any file. A door without the key (the hosted door) keeps the recorded examples below.
  const door = base.over?.({ store, graph: l.graph });
  if (door) return Object.create(door, { tryAsking: { value: async () => ({ format: 'ubograph-try-asking/1', items: BYOD.chips.map((c) => ({ ...c, route: 'agent' as const, show_chip: true })) }) } }) as Backend;
  const health = (h: Health): Health => ({ ...h, agent: 'replay_only', store });
  const own: PropertyDescriptorMap = {
    health: { value: async () => health(await base.health()) },
    // The graph read when the file was opened (openFile): a store that cannot give its graph was never published. It does not wait for the runtime: a worker that is restarting
    // between publication and the page's read must not leave the previous graph on screen under this file's name.
    graph: { value: async (): Promise<GraphData> => l.graph },
  };
  if (base.subscribe) own.subscribe = { value: (fn: (h: Health) => void) => base.subscribe!((h) => fn(health(h))) };
  return Object.create(base, own) as Backend;
}

/** `useBackend()` while no file is open; the file's wrapper once one is. */
export function useDataBackend(base: Backend): Backend {
  const { loaded } = useByod();
  return useMemo(() => (loaded ? loadedBackend(base, loaded) : base), [base, loaded]);
}
