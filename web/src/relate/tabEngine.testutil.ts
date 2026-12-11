// Test-only: the REAL tab runtime (core/relate/runtime.ts createTabRuntime, so planFixed's param checks and the fixed-text wall run as in the
// page) over the REAL relate-wasm engine in node, holding the demo pack (web/public/data/demo/tab-store.json), as the worker would build it.
// Only the transport is replaced: the client's query() runs the statement on the in-node store, refusing any text the worker would refuse.
// Nothing in the app imports this file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GraphData } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import { fixedTexts, execOne, runCapped, type DbLike } from '../core/relate/exec';
import { buildStore, packLines, readPack } from '../core/relate/loader';
import { REPO, loadTexts, memoryDb } from '../core/relate/nodeEngine.testutil';
import { LIMITS, parseDescriptor, type StoreInfo } from '../core/relate/protocol';
import { createTabRuntime } from '../core/relate/runtime';
import { RelateTabError, type TabRuntime, type TabState } from '../core/relate/runner';

const DEMO = join(REPO, 'web', 'public', 'data', 'demo');
export const demoGraph = (): GraphData => JSON.parse(readFileSync(join(DEMO, 'graph.json'), 'utf-8')) as GraphData;
export const demoMetaSha = (): string => (JSON.parse(readFileSync(join(DEMO, 'meta.json'), 'utf-8')) as { snapshot: { manifest_sha256: string } }).snapshot.manifest_sha256;

let built: Promise<{ db: DbLike; store: StoreInfo; buildMs: number }> | null = null;
/** The demo store on the real engine, built once per test file (about 2 s). */
export function demoStore(): Promise<{ db: DbLike; store: StoreInfo; buildMs: number }> {
  built ??= (async () => {
    const desc = parseDescriptor(JSON.parse(readFileSync(join(DEMO, 'tab-store.json'), 'utf-8')));
    const lines = [...packLines(await readPack(new Uint8Array(readFileSync(join(DEMO, desc.pack.path))), desc))];
    const db = memoryDb();
    const t0 = performance.now();
    buildStore((t, p) => execOne(db, t, p, LIMITS.fixedMaxBytes).env, lines, loadTexts(), () => {});
    const store: StoreInfo = { dataset: 'demo', mode: 'rw_memory', key: null, relate: desc.relate, counts: desc.counts, manifest_sha256: desc.manifest_sha256 };
    return { db, store, buildMs: performance.now() - t0 };
  })();
  return built;
}

export interface RealTab {
  rt: TabRuntime;
  /** Every statement the runtime posted, in order. */
  posted: { text: string; params: JsonObject }[];
}

/** A started, ready runtime on the demo store. `store` overrides what the ready state says (a stale sha, another dataset). */
export async function realTab(over: Partial<StoreInfo> = {}, database?: DbLike): Promise<RealTab> {
  const { db, store } = await demoStore();
  const posted: RealTab['posted'] = [];
  const said: StoreInfo = { ...store, ...over };
  const rt = createTabRuntime('demo', {
    supported: () => true,
    load: async () => ({
      async connect(_ds, onState: (s: TabState) => void) {
        onState({ s: 'ready', store: said, ms: { wasm: 0, fetch: 0, build: 0, open: 0, total: 0 } });
        return {
          state: () => ({ s: 'ready', store: said, ms: { wasm: 0, fetch: 0, build: 0, open: 0, total: 0 } }) as TabState,
          async query(text: string, params: JsonObject) {
            if (!fixedTexts().has(text)) throw new RelateTabError('refused', 'not_fixed', 'That text is not one of the fixed queries.');
            posted.push({ text, params });
            const t0 = performance.now();
            const r = runCapped(database ?? db, text, params, { maxBytes: LIMITS.fixedMaxBytes, maxRows: null });
            return { columns: r.columns, rows: r.rows, truncated: r.truncated, engineMs: r.elapsedMs, wallMs: performance.now() - t0 };
          },
          async close() {},
        };
      },
    }),
  });
  rt.start();
  for (let i = 0; i < 50 && rt.state().s !== 'ready'; i++) await new Promise((r) => setTimeout(r, 0));
  if (rt.state().s !== 'ready') throw new Error(`the test runtime did not get ready: ${JSON.stringify(rt.state())}`);
  return { rt, posted };
}
