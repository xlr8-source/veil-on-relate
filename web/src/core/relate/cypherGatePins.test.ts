// Pins from the gate review (REVIEW-14B-GATE F2 to F6, F8; lane 14b-A1C). Each row names the plant it is red under. They run the real worker
// core on the real demo pack: a read-only store (OPFS faked in memory), a memory store, and a read-only store whose mode is made up (F6).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RelateDb } from '@relate/relate-wasm';
import type { Opfs, RelateModule } from './cache';
import { gate } from './cypherGate';
import { fixedTexts } from './exec';
import { REPO, loadTexts, startEngine } from './nodeEngine.testutil';
import { parseDescriptor, parseFromWorker, type FromWorker } from './protocol';
import { createCore, type WorkerDeps } from './worker';

const forced = vi.hoisted(() => ({ mode: null as string | null }));
vi.mock('./cache', async (orig) => {
  const m = await orig<typeof import('./cache')>();
  return { ...m, openOrBuild: async (...a: Parameters<typeof m.openOrBuild>) => ({ ...(await m.openOrBuild(...a)), ...(forced.mode ? { mode: forced.mode } : {}) }) };
});
vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });

const DEMO = join(REPO, 'web', 'public', 'data', 'demo');
const desc = parseDescriptor(JSON.parse(readFileSync(join(DEMO, 'tab-store.json'), 'utf-8')));
const gz = readFileSync(join(DEMO, desc.pack.path));
type Send = (kind: 'free' | 'fixed', text: string) => Promise<FromWorker>;

/** A started worker core on the demo pack; opfs false gives a memory store. Messages pass the protocol parser, except a made-up mode's ready. */
async function started(opfs: boolean): Promise<Send> {
  startEngine();
  const out: FromWorker[] = [];
  const stores = new Map<string, RelateDb>();
  const markers = new Map<string, Record<string, unknown>>();
  const handle = (db: RelateDb) => ({ execute: (t: string, p: string | null) => db.execute(t, p), free: () => undefined });
  const relate = { RelateDb: Object.assign(function () { return new RelateDb(); } as unknown as new () => never, {
    async open(uri: string, ro?: boolean | null) {
      const n = uri.replace('opfs://', '');
      if (!stores.has(n)) { if (ro) throw new Error('no such store'); stores.set(n, new RelateDb()); }
      return handle(stores.get(n)!);
    } }) } as unknown as RelateModule;
  const fs: Opfs | null = opfs ? {
    async list(dir) { return dir === 'relate' ? [...stores.keys()] : [...markers.keys()].map((n) => `${n}.json`); },
    async remove(dir, name) { if (dir === 'relate') stores.delete(name); else markers.delete(name.replace(/\.json$/, '')); },
    async readMarker(n) { return (markers.get(n) as never) ?? null; }, async writeMarker(n, m) { markers.set(n, m); }, async estimateFree() { return 1e12; }, async writeStore() { throw new Error('unexpected store write'); },
  } : null;
  const deps: WorkerDeps = {
    post: (m) => out.push(forced.mode ? (m as FromWorker) : parseFromWorker(JSON.parse(JSON.stringify(m)))), startWasm: async () => undefined, relate, opfs: fs,
    sleep: async () => undefined, fetchBytes: async () => new Uint8Array(gz), buildId: 'AbCd1234xy', origin: 'https://veil.test', texts: loadTexts(),
    hasWebAssembly: true, now: () => performance.now(),
  };
  const core = createCore(deps);
  await core.onMessage({ v: 1, id: 1, op: 'init', dataset: 'demo', base: 'https://veil.test/data/demo/', descriptor: desc, cache: opfs ? 'auto' : 'off' });
  expect(out.at(-1)).toMatchObject({ op: 'ready' });
  let id = 2;
  return async (kind, text) => { await core.onMessage({ v: 1, id: id++, op: 'query', kind, text, params: {} }); return out.at(-1)!; };
}

let ro: Send;
let mem: Send;
let odd: Send;
beforeAll(async () => {
  ro = await started(true);
  mem = await started(false);
  forced.mode = 'ro_future';
  odd = await started(true);
  forced.mode = null;
});

describe('the worker free door (REVIEW-14B-GATE F2, F3, F6, F8)', () => {
  it('pin1, red under D4c (the worker runs the received text, not the forced LIMIT): whole nodes with no LIMIT give 200 rows, cut', async () => {
    const m = await ro('free', 'MATCH (c:Company) RETURN c');
    expect(m).toMatchObject({ op: 'rows', truncated: true });
    expect((m as { rows: unknown[] }).rows).toHaveLength(200);
  });
  it('pin2, red under E1b (the memory refusal moved after the gate): a memory store refuses before the gate reads the text', async () => {
    for (const t of ['CREATE (:Z)', 'MATCH (n) RETURN n', 'MATCH (c:Company) RETURN c.id AS id;']) {
      expect(await mem('free', t), t).toMatchObject({ op: 'error', refusal: 'read_only_unavailable' });
    }
  });
  it('F6: a store mode the worker does not know runs no free text (fail closed)', async () => {
    expect(await odd('free', 'MATCH (c:Company) RETURN c.id AS id')).toMatchObject({ op: 'error', refusal: 'read_only_unavailable' });
    expect(await ro('free', 'MATCH (c:Company) RETURN c.id AS id')).toMatchObject({ op: 'rows' });
  });
  it('red under X18 (the own-print check dropped; OPUS-MERGE-INSIGHTS-V2): a gate-accepted text that is not the gate\'s own print is refused gate_canonical', async () => {
    const t = 'match (c:Company) return c.id as id';
    expect(gate(t)).toMatchObject({ ok: true, canonical: 'MATCH (c:Company) RETURN c.id AS id' });
    expect(await ro('free', t)).toMatchObject({ op: 'error', code: 'refused', refusal: 'gate_canonical' });
  });
  it('F8 (design 3.5): collect over a very large set is over the 1 MiB cap and answers too_large', async () => {
    // OWNER-998: the 800-node demo has 488 companies, about 100 KB of them in one collect, under the cap (it was every company of a 5,003-company
    // world). The premise (one collect over 1 MiB) is built in the query: every company-to-company control path of 1 to 4 links, read both ways.
    expect(await ro('free', 'MATCH (c:Company) WITH collect(c) AS cs RETURN cs')).toMatchObject({ op: 'rows' });
    expect(await ro('free', 'MATCH p = (a:Company)-[:CONTROLS*1..4]-(b:Company) WITH collect(p) AS ps RETURN ps')).toMatchObject({ op: 'error', code: 'too_large' });
  });
});

describe('the two doors stay apart (design 3.4, REVIEW-14B-GATE F4)', () => {
  it('red under X16 (a free message holding a fixed text runs as fixed): every fixed text sent as free gets what the gate says, under the free caps', async () => {
    let refused = 0;
    for (const t of fixedTexts()) {
      const g = gate(t);
      const m = await ro('free', t);
      const refusal = !g.ok ? g.code : g.canonical !== t ? 'gate_canonical' : null;
      if (refusal === null) expect(m, t).toMatchObject({ op: 'rows', rows: expect.any(Array) });
      if (refusal === null) expect((m as { rows: unknown[] }).rows.length, t).toBeLessThanOrEqual(200);
      else { refused++; expect(m, t).toMatchObject({ op: 'error', code: 'refused', refusal }); }
    }
    expect(refused).toBeGreaterThan(0);
  });
  it('red under X17 (the fixed door also runs a gate-accepted text): a canonical read sent as fixed is not_fixed, on both stores', async () => {
    const t = 'MATCH (c:Company) RETURN c.id AS id LIMIT 3';
    expect(gate(t)).toMatchObject({ ok: true, canonical: t });
    for (const send of [ro, mem]) expect(await send('fixed', t)).toMatchObject({ op: 'error', refusal: 'not_fixed' });
  });
});

describe('per-label properties (B0-1, REVIEW-14B-GATE F5)', () => {
  it('pin3, red under X11 (the property lists become one union): p.name on a Person is refused and points to display', () => {
    const r = gate('MATCH (p:Person) RETURN p.name AS n');
    expect(r).toMatchObject({ ok: false, code: 'gate_property' });
    expect((r as { message: string }).message).toContain('display');
  });
});
