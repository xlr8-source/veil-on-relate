// Test-only: a runtime that is only a state machine, and fake dependencies for the controller (loaded.ts).
import { gzipSync } from 'node:zlib';
import type { TabRuntime, TabState } from '../core/relate';
import { projectSnapshot } from '../core/relate/nodeEngine.testutil';
import type { StoreCounts, StoreInfo } from '../core/relate/protocol';
import type { ByodDeps } from './loaded';

export const tiny = projectSnapshot('tiny');
const UUID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
export const gz = (text: string): Uint8Array => new Uint8Array(gzipSync(Buffer.from(text, 'utf-8')));
export const withName = (name: string): string => tiny.raw.replace(/"snapshot_name":"[^"]*"/, `"snapshot_name":"${name}"`);
export const fileOf = (bytes: Uint8Array, name = 'mine.jsonl.gz') => ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer });

export type FakeRuntime = TabRuntime & { descriptorPath?: string };
/** start() goes to loading, then `finish` decides: ready, failed, or nothing (hang). */
export function fakeRuntime(finish: 'ready' | 'failed' | 'hang', log: string[], tag: string, counts: StoreCounts = tiny.counts, manifestSha = tiny.manifestSha256): FakeRuntime {
  let st: TabState = { s: 'off' };
  const subs = new Set<(s: TabState) => void>();
  const set = (s: TabState) => { st = s; for (const f of [...subs]) f(s); };
  const store: StoreInfo = { dataset: 'demo', mode: 'ro_built', key: `k-${tag}`, relate: '1.0.1', counts, manifest_sha256: manifestSha };   // the worker copies desc.manifest_sha256 into StoreInfo (worker.ts)
  return {
    dataset: 'demo', state: () => st, subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
    start: () => {
      log.push(`${tag}.start`);
      set({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
      queueMicrotask(() => {
        if (finish === 'ready') set({ s: 'ready', store, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } });
        else if (finish === 'failed') set({ s: 'failed', code: 'bad_pack' });
      });
    },
    close: async () => { log.push(`${tag}.close`); set({ s: 'off' }); },
    fixed: async () => { throw new Error('not used'); }, free: async () => { throw new Error('not used'); }, runner: () => null,
  } as FakeRuntime;
}

/** `projection` decides what the graph read of a file gives ('fail' rejects, as a query over the response ceiling does); `projected` counts the reads. */
export interface World { log: string[]; urls: string[]; revoked: string[]; made: FakeRuntime[]; demo: TabRuntime; next: 'ready' | 'failed' | 'hang'; counts: StoreCounts; projection: 'ok' | 'fail'; projected: number; deps: ByodDeps }
export function world(): World {
  const w = { log: [] as string[], urls: [] as string[], revoked: [] as string[], made: [] as FakeRuntime[], next: 'ready' as 'ready' | 'failed' | 'hang', counts: tiny.counts, projection: 'ok' as 'ok' | 'fail', projected: 0 } as World;
  w.demo = fakeRuntime('ready', w.log, 'demo');
  w.deps = {
    createUrl: () => { const u = `blob:http://127.0.0.1:4955/${UUID.slice(0, -1)}${w.urls.length}`; w.urls.push(u); return u; },
    revokeUrl: (u) => { w.revoked.push(u); },
    base: () => 'http://127.0.0.1:4955/',
    runtime: (d) => { const r = fakeRuntime(w.next, w.log, `v${w.made.length}`, w.counts, d.manifest_sha256); r.descriptorPath = d.pack.path; w.made.push(r); return r; },
    demo: () => w.demo,
    // `reads` stands for any extra field a projection may carry (R1 adds the Relate reads): the file's GraphData must hold only nodes, edges and layout.
    project: async () => {
      w.projected++;
      if (w.projection === 'fail') throw new Error('The graph query was truncated.');
      return { nodes: [], edges: [], reads: [{ name: 'graph_nodes' }] } as never;   // an empty but valid graph: pages draw it; a test that needs a node sets deps.project itself
    },
  };
  return w;
}
