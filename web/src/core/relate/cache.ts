// Worker-internal: where the tab store lives between visits. A store is a directory in the browser's private file system (OPFS), named by
// `cacheKey` (pack sha + worker build id + slot). It counts as complete only when OUR marker file exists (veil-cache/<name>.json), and the
// marker is written only after the build, the count check and the free all succeeded. Everything the file system does is behind the small
// `Opfs` interface, so the rules here (hit, miss, corrupt, lock retry, slot b, memory, quota, GC) are tested with a fake.
// Free Cypher is only allowed on a read-only store, so a build is always followed by a free and a read-only reopen.
import { LIMITS, cacheKey, isUpload, type Phase, type StoreCounts, type StoreMode, type TabStoreDescriptor } from './protocol';
import { execOne, type DbLike } from './exec';
import { countsOf, sameCounts } from './loader';
import { RelateTabError } from './runner';
import type { JsonObject } from '../../contracts/common';
import { encodeOpfsCatalog } from '../../byod/rlBundle';

export interface RelateHandle extends DbLike { free(): void }
/** The part of @relate/relate-wasm this file uses: `new RelateDb()` for memory and `RelateDb.open` for OPFS. Only execute() is ever called on a handle. */
export interface RelateModule {
  RelateDb: { new (readOnly?: boolean | null): RelateHandle; open(uri: string, readOnly?: boolean | null): Promise<RelateHandle> };
}
export interface Opfs {
  /** Names inside `relate` (the engine's own store folders) or `veil-cache` (our marker files, `<name>.json`). */
  list(dir: 'relate' | 'veil-cache'): Promise<string[]>;
  remove(dir: 'relate' | 'veil-cache', name: string): Promise<void>;
  readMarker(name: string): Promise<JsonObject | null>;
  writeMarker(name: string, m: JsonObject): Promise<void>;
  /** Free bytes of the origin's quota, or null when the browser does not say. */
  estimateFree(): Promise<number | null>;
  /** 17c .rl: make the store folder `relate/<name>` out of a bundle's inner files (virtual path to bytes), as the engine's own slots and catalog. */
  writeStore(name: string, files: ReadonlyMap<string, Uint8Array>): Promise<void>;
}
export interface CacheDeps {
  relate: RelateModule; opfs: Opfs | null; sleep(ms: number): Promise<void>; onPhase?: (p: Phase) => void;
  /** Runs once, just before the first store is created or written, and only when a build is needed (never on a cache hit). The worker fetches and checks the pack here, so a bad pack leaves nothing behind. */
  prepare?: () => Promise<void>;
  /** False (the dev server, whose source changes under one build id): a marker is not trusted, the store is built again. Default true. */
  reuse?: boolean;
}
export interface Opened { db: RelateHandle; mode: StoreMode; key: string | null; openMs: number }
export type BuildFn = (db: unknown) => void | Promise<void>;

const SLOTS = ['a', 'b'] as const;
const QUOTA_FACTOR = 10;
const MAX_BUILD_FAILURES = 2;
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const isLocked = (e: unknown): boolean => /storage locked/i.test(e instanceof Error ? e.message : String(e));
/** Codes that mean "this build did not work": try again, then memory. Every other code (bad_pack, fetch_failed, out_of_memory, ...) goes up at once. */
const RETRYABLE = new Set(['engine_error', 'build_failed']);

/** The hash part of the worker file name (`worker-<8 chars>.js`), or `dev` when there is none (the dev server): then a store is built every start and never reused. */
export function buildIdOf(pathname: string): string {
  return /-([A-Za-z0-9_-]{8})\.js$/.exec(pathname)?.[1] ?? 'dev';
}

const keyOf = (desc: TabStoreDescriptor, buildId: string, slot: 'a' | 'b'): string => cacheKey(desc.dataset, desc.pack.raw_sha256, buildId, slot, isUpload(desc));
const engineExec = (db: DbLike) => (text: string, params: JsonObject | null) => execOne(db, text, params, LIMITS.fixedMaxBytes).env;

function countsMatch(db: DbLike, want: StoreCounts): boolean {
  try {
    return sameCounts(countsOf(engineExec(db)), want);
  } catch {
    return false;
  }
}

function markerOk(m: JsonObject | null, desc: TabStoreDescriptor): boolean {
  if (!m || m.raw_sha256 !== desc.pack.raw_sha256 || typeof m.built_ms !== 'number') return false;
  const c = m.counts as { nodes?: Record<string, unknown>; rels?: Record<string, unknown> } | undefined;
  if (!c || typeof c !== 'object' || !c.nodes || !c.rels) return false;
  return Object.entries(desc.counts.nodes).every(([k, v]) => c.nodes![k] === v) && Object.entries(desc.counts.rels).every(([k, v]) => c.rels![k] === v);
}

type OpenResult = { kind: 'ok'; db: RelateHandle } | { kind: 'locked' } | { kind: 'error'; error: unknown };
/** Open `opfs://<name>`. By default, a lock held by another tab is retried every 100 ms, 40 times. */
async function openNamed(deps: CacheDeps, name: string, readOnly: boolean, lockRetries: number = LIMITS.lockRetryMax): Promise<OpenResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      return { kind: 'ok', db: await deps.relate.RelateDb.open(`opfs://${name}`, readOnly) };
    } catch (e) {
      if (!isLocked(e)) return { kind: 'error', error: e };
      if (attempt >= lockRetries) return { kind: 'locked' };
      await deps.sleep(LIMITS.lockRetryMs);
    }
  }
}

const quiet = async (f: () => Promise<unknown>): Promise<void> => { try { await f(); } catch { /* another tab may hold it; the next start tries again */ } };
async function dropStore(opfs: Opfs, key: string): Promise<void> {
  await quiet(() => opfs.remove('relate', key));
  await quiet(() => opfs.remove('veil-cache', `${key}.json`));
}
const freeQuietly = (db: RelateHandle | null): void => { try { db?.free(); } catch { /* already gone */ } };

/** A plain memory store, built by `build` and counted. No marker, no OPFS. Free Cypher is refused on it (rw_memory). */
export async function openMemory(relate: RelateModule, desc: TabStoreDescriptor, build: BuildFn, prepare?: () => Promise<void>): Promise<Opened> {
  await prepare?.();
  const t0 = now();
  const db = new relate.RelateDb();
  try {
    await build(db);
    if (!countsMatch(db, desc.counts)) throw new RelateTabError('build_failed', null, 'The store built in memory does not have the expected counts.');
  } catch (e) {
    freeQuietly(db);
    throw e;
  }
  return { db, mode: 'rw_memory', key: null, openMs: now() - t0 };
}

/**
 * Open the store of `desc`, building it when there is none. Per slot (a, then b): a valid marker means open it read-only and check the counts
 * (`ro_cached`); no marker means delete any half-made directory, open it writable, run `build`, check the counts, free, write the marker and reopen
 * read-only (`ro_built`). A lock that does not let go moves on to the next slot, and both slots locked mean memory. Two failed builds (a corrupt
 * cache counts as one) mean memory. bad_pack, a failed fetch or out of memory are not retried: they go up.
 */
export async function openOrBuild(deps: CacheDeps, desc: TabStoreDescriptor, buildId: string, build: BuildFn): Promise<Opened> {
  const { opfs } = deps;
  if (!opfs) return openMemory(deps.relate, desc, build, deps.prepare);
  let failures = 0;
  let quotaOk: boolean | null = null;
  let prepared = false;
  for (const slot of SLOTS) {
    const key = keyOf(desc, buildId, slot);
    const marker = deps.reuse === false ? null : await opfs.readMarker(key).catch(() => null);
    if (markerOk(marker, desc)) {
      deps.onPhase?.('open');
      const t0 = now();
      const o = await openNamed(deps, key, true);
      if (o.kind === 'locked') continue;
      if (o.kind === 'ok') {
        deps.onPhase?.('check');
        if (countsMatch(o.db, desc.counts)) return { db: o.db, mode: 'ro_cached', key, openMs: now() - t0 };
        freeQuietly(o.db);
      }
      failures++;
      await dropStore(opfs, key);
    } else if (marker) await dropStore(opfs, key);
    let lockedOut = false;
    while (failures < MAX_BUILD_FAILURES && !lockedOut) {
      if (quotaOk === null) {
        const free = await opfs.estimateFree().catch(() => null);
        quotaOk = free === null || free >= QUOTA_FACTOR * desc.pack.raw_bytes;
      }
      if (!quotaOk) return openMemory(deps.relate, desc, build, prepared ? undefined : deps.prepare);
      if (!prepared) { prepared = true; await deps.prepare?.(); }
      if (deps.reuse === false) {
        // A lock must be checked before recursively removing a dev store.
        const probe = await openNamed(deps, key, true, 0);
        if (probe.kind === 'locked') break;
        if (probe.kind === 'ok') freeQuietly(probe.db);
      }
      await dropStore(opfs, key);
      const w = await openNamed(deps, key, false);
      if (w.kind === 'locked') { lockedOut = true; break; }
      if (w.kind === 'error') { failures++; continue; }
      const t0 = now();
      try {
        await build(w.db);
        deps.onPhase?.('check');
        if (!countsMatch(w.db, desc.counts)) throw new RelateTabError('build_failed', null, 'The store does not have the expected counts after the build.');
        w.db.free();
      } catch (e) {
        freeQuietly(w.db);
        await dropStore(opfs, key);
        if (e instanceof RelateTabError && !RETRYABLE.has(e.code)) throw e;
        failures++;
        continue;
      }
      try {
        await opfs.writeMarker(key, { counts: JSON.parse(JSON.stringify(desc.counts)) as JsonObject, raw_sha256: desc.pack.raw_sha256, built_ms: Math.round(now() - t0) });
      } catch {
        failures++;
        await dropStore(opfs, key);
        continue;
      }
      deps.onPhase?.('open');
      const t1 = now();
      const r = await openNamed(deps, key, true);
      if (deps.reuse === false && r.kind === 'locked') break;
      if (r.kind === 'ok') {
        deps.onPhase?.('check');
        if (countsMatch(r.db, desc.counts)) return { db: r.db, mode: 'ro_built', key, openMs: now() - t1 };
        freeQuietly(r.db);
      }
      failures++;
      await dropStore(opfs, key);
    }
    if (failures >= MAX_BUILD_FAILURES) break;
  }
  return openMemory(deps.relate, desc, build, prepared ? undefined : deps.prepare);
}

/**
 * A `.rl` file (17c .rl, the guarded JSON bundle's inner files): written into the store folder, opened read-only, and its counts READ FROM THE STORE
 * (a file's WAL can hold rows its snapshot does not, so the page cannot know them). A marker for the same bytes is a hit. Only slot a is used, and
 * there is no memory fallback: the memory engine cannot read a bundle, so a context without OPFS refuses in words.
 */
export async function openBundle(deps: CacheDeps, desc: TabStoreDescriptor, buildId: string, files: ReadonlyMap<string, Uint8Array>): Promise<Opened & { counts: StoreCounts }> {
  const { opfs } = deps;
  if (!opfs) throw new RelateTabError('unsupported', null, 'This browser cannot keep a Relate file in its private storage, so the file was not opened.');
  const key = keyOf(desc, buildId, 'a');
  const t0 = now();
  const open = async (mode: StoreMode): Promise<(Opened & { counts: StoreCounts }) | null> => {
    deps.onPhase?.('open');
    const o = await openNamed(deps, key, true);
    if (o.kind === 'locked') throw new RelateTabError('busy', null, 'Another tab holds this file open. Close it there and try again.');
    if (o.kind === 'error') return null;
    deps.onPhase?.('check');
    try {
      return { db: o.db, mode, key, openMs: now() - t0, counts: countsOf(engineExec(o.db)) };
    } catch {
      freeQuietly(o.db);
      return null;
    }
  };
  const marker = await opfs.readMarker(key).catch(() => null);
  if (marker?.raw_sha256 === desc.pack.raw_sha256 && typeof marker.built_ms === 'number') {
    const hit = await open('ro_cached');
    if (hit) return hit;
  }
  await dropStore(opfs, key);
  try {
    await opfs.writeStore(key, files);
  } catch {
    await dropStore(opfs, key);
    throw new RelateTabError('build_failed', null, 'Relate could not save the file in this browser. There may not be enough space.');
  }
  const made = await open('ro_built');
  if (!made) {
    await dropStore(opfs, key);
    throw new RelateTabError('build_failed', null, 'Relate could not open that file.');
  }
  await opfs.writeMarker(key, { counts: JSON.parse(JSON.stringify(made.counts)) as JsonObject, raw_sha256: desc.pack.raw_sha256, built_ms: Math.round(now() - t0) }).catch(() => undefined);
  return made;
}

/**
 * Names to keep when collecting garbage: both slots of this dataset's current key, and the stores of the OTHER dataset that this same build made
 * (this worker cannot know the other dataset's current pack sha, so it does not delete what its own build wrote).
 */
export function keepKeys(desc: TabStoreDescriptor, buildId: string, existing: readonly string[]): string[] {
  const keep = SLOTS.map((s) => cacheKey(desc.dataset, desc.pack.raw_sha256, buildId, s));
  // The build tag sits between the known `veil-<dataset>-<16 hex>-` prefix and the `-<slot>` suffix; it may itself hold '-' (a Vite hash can).
  const tag = keep[0]!.slice(`veil-${desc.dataset}-${desc.pack.raw_sha256.slice(0, 16)}-`.length, -2);
  for (const name of existing) {
    const m = /^veil-([a-z]+)-[0-9a-f]{16}-(.+)-([ab])$/.exec(name);
    if (m && m[1] !== desc.dataset && m[2] === tag) keep.push(name);
  }
  return keep;
}

/** Delete every `veil-*` store folder and marker whose name is not in `keep`. Errors are ignored. Returns how many entries went. */
export async function gc(opfs: Opfs, keep: readonly string[]): Promise<number> {
  const keepSet = new Set(keep);
  let removed = 0;
  for (const dir of ['relate', 'veil-cache'] as const) {
    let names: string[];
    try {
      names = await opfs.list(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const base = dir === 'veil-cache' ? name.replace(/\.json$/, '') : name;
      if (!base.startsWith('veil-') || keepSet.has(base)) continue;
      try {
        await opfs.remove(dir, name);
        removed++;
      } catch { /* held by another tab */ }
    }
  }
  return removed;
}

// ---- the browser's own OPFS behind the interface (worker only; covered by the browser check, not by node tests) ----
interface DirHandle {
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{ getFile(): Promise<{ text(): Promise<string> }>; createSyncAccessHandle?(): Promise<{ truncate(n: number): void; write(b: Uint8Array, o?: { at: number }): number; flush(): void; close(): void }>; createWritable?(): Promise<{ write(s: string): Promise<void>; close(): Promise<void> }> }>;
  removeEntry(name: string, o?: { recursive?: boolean }): Promise<void>;
  keys(): AsyncIterable<string>;
}
const notFound = (e: unknown): boolean => e instanceof Error && e.name === 'NotFoundError';

/** The real OPFS, or null when this context has none (not a secure context, or no `getDirectory`): then the tab store is memory. */
export function browserOpfs(): Opfs | null {
  const g = globalThis as unknown as { isSecureContext?: boolean; navigator?: { storage?: { getDirectory?: () => Promise<DirHandle>; estimate?: () => Promise<{ quota?: number; usage?: number }> } } };
  const storage = g.navigator?.storage;
  if (!g.isSecureContext || typeof storage?.getDirectory !== 'function') return null;
  const sub = async (name: string, create = false): Promise<DirHandle> => (await storage.getDirectory!()).getDirectoryHandle(name, { create });
  return {
    async list(dir) {
      try {
        const out: string[] = [];
        for await (const k of (await sub(dir)).keys()) out.push(k);
        return out;
      } catch (e) {
        if (notFound(e)) return [];
        throw e;
      }
    },
    async remove(dir, name) {
      try {
        await (await sub(dir)).removeEntry(name, { recursive: true });
      } catch (e) {
        if (!notFound(e)) throw e;
      }
    },
    async readMarker(name) {
      try {
        const f = await (await (await sub('veil-cache')).getFileHandle(`${name}.json`)).getFile();
        const x: unknown = JSON.parse(await f.text());
        return typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as JsonObject) : null;
      } catch {
        return null;
      }
    },
    async writeMarker(name, m) {
      const fh = await (await sub('veil-cache', true)).getFileHandle(`${name}.json`, { create: true });
      const bytes = new TextEncoder().encode(JSON.stringify(m));
      if (fh.createSyncAccessHandle) {
        const h = await fh.createSyncAccessHandle();
        h.truncate(0);
        h.write(bytes, { at: 0 });
        h.flush();
        h.close();
      } else {
        const w = await fh.createWritable!();
        await w.write(new TextDecoder().decode(bytes));
        await w.close();
      }
    },
    async estimateFree() {
      const e = await storage.estimate?.();
      return e && typeof e.quota === 'number' && typeof e.usage === 'number' ? e.quota - e.usage : null;
    },
    async writeStore(name, files) {
      // The engine opens `catalog` and `slot-00` to `slot-63` itself and makes the ones that are missing; each file is written through a sync handle and closed before the open.
      const dir = await (await sub('relate', true)).getDirectoryHandle(name, { create: true });
      const put = async (file: string, bytes: Uint8Array): Promise<void> => {
        const h = await (await dir.getFileHandle(file, { create: true })).createSyncAccessHandle!();
        try { h.truncate(0); if (h.write(bytes, { at: 0 }) !== bytes.length) throw new Error('short write'); h.flush(); } finally { h.close(); }
      };
      const paths = [...files.keys()];
      for (const [i, path] of paths.entries()) await put(`slot-${String(i).padStart(2, '0')}`, files.get(path)!);
      await put('catalog', encodeOpfsCatalog(paths.map((p, i) => [p, i] as const)));
    },
  };
}
