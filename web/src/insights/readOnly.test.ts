// READ-ONLY (D-42 hard limit 8, INSIGHTS-design sec 2.3 and 8.3 item 20; ported from insights-a for Insights v2): the Insights reads run on a read-only handle, where the ENGINE refuses a
// write (WriteOnReadOnlyAccessDatabase), not a word list. How each claim is proven here:
//  - a write statement is sent THROUGH THE RUN LAYER (tabRead / localFixedRead, then runQuery). The run layer only ever sends a text from HELPER_TEXTS,
//    so the test puts the write in the place of one insight text for the length of the test (restored in `finally`), and the test transports have NO
//    word list in front of the engine: the only wall that can refuse the statement is the handle.
//  - the same statement is run on a writable handle of the same kind and works, so the refusal is the handle.
//  - node cannot open an OPFS store (no OPFS here), so the two real handles are: a wasm `new RelateDb(true)` (read-only, loads once and refuses writes) beside
//    `new RelateDb()`, and the shipped demo .rl through the Relate CLI, opened --read-only (the way the local door's tests and `insights-record` open it) beside a
//    writable COPY of it in a scratch folder. The browser proof on the OPFS store (mode ro_cached) belongs to web/e2e/insights.spec.mjs (the UI builder).
//  - a store in mode rw_memory never gets the reads: tabRead refuses before anything is sent (tab ready) or drops the answer of a writable store (any other state; run.test.ts probes every state), and the page shows the `read_only` state word only, never recorded rows.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { RelateDb } from '@relate/relate-wasm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import type { Backend } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import { HELPER_TEXTS, INSIGHT_TEXTS, runCapped, type DbLike } from '../core/relate/exec';
import { REPO, loadTexts, memoryDb, projectSnapshot, startEngine } from '../core/relate/nodeEngine.testutil';
import { LIMITS, parseDescriptor, parseFromWorker, type FromWorker, type StoreInfo } from '../core/relate/protocol';
import type { RelateModule } from '../core/relate/cache';
import { createCore } from '../core/relate/worker';
import descriptorJson from '../../../contracts/examples/tab_store/descriptor.json';
import { createTabRuntime } from '../core/relate/runtime';
import { type TabRuntime, type TabState } from '../core/relate/runner';
import { localFixedRead } from '../relate/wholeTab';
import { realTab } from '../relate/tabEngine.testutil';
import { PEOPLE_TEXTS } from './people/texts';
import { COMPANY_GRAPH_QUERIES, INSIGHT_QUERIES } from './queries';
import { localRead, runAll, runQuery, tabRead } from './run';

// The worker opens a memory store as rw_memory only; this lets one test hand the worker another mode (a made-up one) without touching its code.
const forced = vi.hoisted(() => ({ mode: null as string | null }));
vi.mock('../core/relate/cache', async (orig) => {
  const real = await orig<typeof import('../core/relate/cache')>();
  return { ...real, openMemory: async (...a: Parameters<typeof real.openMemory>) => { const o = await real.openMemory(...a); return forced.mode ? { ...o, mode: forced.mode as never } : o; } };
});
afterEach(() => { forced.mode = null; });
// A People text is planted next to the real ones (the People registry is empty at S0 and grows with its lane), so the pins below are proven with a People key present.
vi.mock('./people/texts', async (orig) => {
  const real = await orig<typeof import('./people/texts')>();
  return { ...real, PEOPLE_TEXTS: { ...real.PEOPLE_TEXTS, people_planted: 'MATCH (p:Person) RETURN count(p) AS people' }, PEOPLE_PARAMS: { ...real.PEOPLE_PARAMS, people_planted: {} } };
});

const RL = join(REPO, 'web', 'public', 'data', 'demo', 'relate-demo.rl');
const WRITE = "CREATE (n:Planted {id: 'planted'}) RETURN n.id AS id";
const COUNT = 'MATCH (n:Planted) RETURN count(n) AS k';
const env = { ...process.env, RELATE_TELEMETRY: 'off' };
const cli = process.env.RELATE_CLI || 'relate';
const store = (mode: StoreInfo['mode']): StoreInfo => ({ dataset: 'demo', mode, key: null, relate: '0.0.0', counts: { nodes: {}, rels: {} } as StoreInfo['counts'], manifest_sha256: 'x'.repeat(64) });

/** A ready runtime whose transport runs ANY text straight on `db`: no word list, so only the engine can refuse. */
async function runtimeOn(db: DbLike, mode: StoreInfo['mode'], posted: string[] = []): Promise<TabRuntime> {
  const said = store(mode);
  const ready: TabState = { s: 'ready', store: said, ms: { wasm: 0, fetch: 0, build: 0, open: 0, total: 0 } };
  const rt = createTabRuntime('demo', {
    supported: () => true,
    load: async () => ({
      async connect(_ds, onState: (s: TabState) => void) {
        onState(ready);
        return {
          state: () => ready,
          async query(text: string, params: JsonObject) {
            posted.push(text);
            const r = runCapped(db, text, params, { maxBytes: LIMITS.fixedMaxBytes, maxRows: null });
            return { columns: r.columns, rows: r.rows, truncated: r.truncated, engineMs: r.elapsedMs, wallMs: 0 };
          },
          async close() {},
        };
      },
    }),
  });
  rt.start();
  for (let i = 0; i < 50 && rt.state().s !== 'ready'; i++) await new Promise((r) => setTimeout(r, 0));
  return rt;
}

const original = HELPER_TEXTS.insight_status;
const plantWrite = (): void => { (HELPER_TEXTS as Record<string, string>).insight_status = WRITE; };
afterEach(() => { (HELPER_TEXTS as Record<string, string>).insight_status = original; });
const STATUS = { source: 'helper', id: 'insight_status' } as const;

describe('a write through the run layer: refused by the engine on a read-only handle, run on a writable one', () => {
  it('wasm half (proves only that a read-only handle refuses; the writable handle is a different store): tabRead sends the planted write, the read-only handle refuses it with the engine error, a writable handle runs it and holds the node', async () => {
    startEngine();
    plantWrite();
    const ro = await runtimeOn(new RelateDb(true), 'ro_built');
    await expect(tabRead(ro)(STATUS, {})).rejects.toMatchObject({ code: 'refused', refusal: 'write_on_read_only', message: expect.stringContaining('tried to write') });   // the engine's WriteOnReadOnlyAccessDatabase, typed by exec.ts (main B0-7); still the engine's wall
    const run = await runQuery('insight_status', tabRead(ro));
    expect([run.status, run.error, run.data, run.ms]).toEqual(['error', 'failed', null, null]);

    const db = memoryDb();
    const rw = await runtimeOn(db, 'ro_built');
    const done = await tabRead(rw)(STATUS, {});
    expect(done.rows).toEqual([{ id: 'planted' }]);
    expect(runCapped(db, COUNT, {}, { maxBytes: LIMITS.fixedMaxBytes, maxRows: null }).rows).toEqual([{ k: 1 }]);   // the write really happened here
  });

  // The CLI half is the one that proves "the same store": the shipped .rl opened --read-only against a writable COPY of that same file.
  // Without a CLI it is skipped with a visible message, but under VEIL_PARITY_GATE=1 it runs and the first test fails.
  const gate = process.env.VEIL_PARITY_GATE === '1';
  const cliFound = spawnSync(cli, ['--version'], { env }).status === 0;
  if (!cliFound && !gate) console.warn('readOnly.test.ts: the CLI half (same .rl, read-only against a writable copy) is SKIPPED: no Relate CLI on PATH (set RELATE_CLI, or VEIL_PARITY_GATE=1 to make this an error)');
  describe.runIf(cliFound || gate)('CLI half (the same store): the shipped demo .rl through the Relate CLI, read-only against a writable copy of it', () => {
    it('the Relate CLI is installed (required under VEIL_PARITY_GATE=1)', () => { expect(cliFound, `no ${cli} on PATH`).toBe(true); });
    const dirs: string[] = [];
    afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
    const refusals: string[] = [];
    /** The local door's `read_cypher` backend over the CLI on `file`, with or without --read-only. The Insights run layer is `localFixedRead`. */
    function backendOver(file: string, readOnly: boolean): Backend {
      const base = createFixtureBackend();
      return {
        ...base,
        async tool(name, args) {
          const r = spawnSync(cli, ['--database', file, ...(readOnly ? ['--read-only'] : []), '--mode', 'envelope', '--max-rows', '0', '-c', String(args.statement)], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env });
          const response = await base.tool(name, args);
          if (r.status !== 0) { refusals.push(r.stderr + r.stdout); return { ...response, envelope: { ...response.envelope, ok: false, data: { rows: [] }, elapsed_ms: 0, truncated: false } }; }
          const out = JSON.parse(r.stdout) as { rows: JsonObject[]; timings: { elapsed_ms: number }; truncated: boolean };
          return { ...response, envelope: { ...response.envelope, ok: true, error: null, data: { rows: out.rows }, elapsed_ms: out.timings.elapsed_ms, truncated: out.truncated } };
        },
      };
    }

    it('read-only: the planted write is refused by the engine and the file is untouched; the same statement on a writable copy runs', async () => {
      const before = readFileSync(RL);
      const dir = mkdtempSync(join(tmpdir(), 'insights-ro-'));
      dirs.push(dir);
      const copy = join(dir, 'copy.rl');
      copyFileSync(RL, copy);
      plantWrite();
      refusals.length = 0;
      await expect(localFixedRead(backendOver(RL, true))(STATUS, {})).rejects.toThrow();
      expect(refusals.join('\n')).toContain('WriteOnReadOnlyAccessDatabase');
      expect(readFileSync(RL).equals(before)).toBe(true);
      expect((await runQuery('insight_status', localRead(localFixedRead(backendOver(RL, true))))).status).toBe('error');

      refusals.length = 0;
      const done = await localFixedRead(backendOver(copy, false))(STATUS, {});
      expect(done.rows).toEqual([{ id: 'planted' }]);
      expect(refusals).toEqual([]);
    }, 120_000);

    it('every parameter-free read on the read-only file equals the rows of a writable copy of it', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'insights-rw-'));
      dirs.push(dir);
      const copy = join(dir, 'copy.rl');
      copyFileSync(RL, copy);
      for (const id of INSIGHT_QUERIES) {
        const ref = { source: 'helper', id } as const;
        const a = await localFixedRead(backendOver(RL, true))(ref, {});
        const b = await localFixedRead(backendOver(copy, false))(ref, {});
        expect(a.rows.length, id).toBeGreaterThan(0);
        expect(a.rows, id).toEqual(b.rows);
      }
    }, 120_000);
  });
});

describe('rw_memory ends every read in the read_only state', () => {
  it('the reads are not run on a writable memory store: every read ends read_only, nothing sent, and a planted write never reaches the engine', async () => {
    plantWrite();
    const db = memoryDb();
    const posted: string[] = [];
    const rt = await runtimeOn(db, 'rw_memory', posted);
    const runs: Awaited<ReturnType<typeof runQuery>>[] = [];
    await runAll(tabRead(rt), (r) => runs.push(r));
    expect(runs.map((r) => [r.status, r.error, r.data, r.ms, r.rows])).toEqual(Array(INSIGHT_QUERIES.length).fill(['error', 'read_only', null, null, null]));
    expect(posted).toEqual([]);
    expect(runCapped(db, COUNT, {}, { maxBytes: LIMITS.fixedMaxBytes, maxRows: null }).rows).toEqual([{ k: 0 }]);   // nothing was written
  });
  it('the same store in a read-only mode runs the real reads (ro_cached and ro_built both)', async () => {
    for (const mode of ['ro_cached', 'ro_built'] as const) {
      const { rt, posted } = await realTab({ mode });
      const runs: Awaited<ReturnType<typeof runQuery>>[] = [];
      await runAll(tabRead(rt), (r) => runs.push(r));
      expect(runs.map((r) => r.status), mode).toEqual(Array(INSIGHT_QUERIES.length).fill('ok'));
      expect(posted.length, mode).toBe(INSIGHT_QUERIES.length);
    }
  }, 120_000);
});

describe('the worker is the second wall: it refuses the Insights texts on a writable memory store', () => {
  const tiny = projectSnapshot('tiny');
  const raw = createHash('sha256').update(tiny.raw).digest('hex');
  const desc = parseDescriptor({ ...descriptorJson, pack: { path: `store-${raw.slice(0, 12)}.jsonl.gz`, raw_sha256: raw, raw_bytes: Buffer.byteLength(tiny.raw), gz_bytes: 100 }, counts: tiny.counts });
  async function memoryWorker(mode = 'rw_memory'): Promise<(text: string) => Promise<FromWorker>> {
    startEngine();
    forced.mode = mode;
    const out: FromWorker[] = [];
    const core = createCore({
      post: (m) => out.push(m.op === 'ready' && mode === 'ro_future' ? (JSON.parse(JSON.stringify(m)) as FromWorker) : parseFromWorker(JSON.parse(JSON.stringify(m)))),   // the wire format knows no made-up mode
      startWasm: async () => undefined,
      relate: { RelateDb } as unknown as RelateModule, opfs: null, sleep: async () => undefined,
      fetchBytes: async () => new Uint8Array(gzipSync(Buffer.from(tiny.raw))),
      buildId: 'AbCd1234xy', origin: 'https://veil.test', texts: loadTexts(), hasWebAssembly: true, now: () => performance.now(),
    });
    await core.onMessage({ v: 1, id: 1, op: 'init', dataset: 'demo', base: 'https://veil.test/data/demo/', descriptor: desc, cache: 'auto' });
    expect(out.at(-1)).toMatchObject({ op: 'ready', store: { mode } });
    return async (text) => { await core.onMessage({ v: 1, id: 2, op: 'query', kind: 'fixed', text, params: {} }); return out.at(-1)!; };
  }
  it('every insight text is refused read_only_unavailable on rw_memory, while another fixed text still runs there (Explore is not touched)', async () => {
    const ask = await memoryWorker();
    expect(INSIGHT_TEXTS.size).toBe(INSIGHT_QUERIES.length + COMPANY_GRAPH_QUERIES.length + Object.keys(PEOPLE_TEXTS).length);
    for (const text of INSIGHT_TEXTS) expect(await ask(text), text.slice(0, 40)).toMatchObject({ op: 'error', code: 'refused', refusal: 'read_only_unavailable' });
    expect(await ask(HELPER_TEXTS.counts_nodes)).toMatchObject({ op: 'rows' });
  }, 60_000);
  it('a People text is refused on rw_memory too (D-42 hard limit 8), and runs on the two read-only modes: the worker gate follows the People registry, not the insight_ prefix', async () => {
    const text = (PEOPLE_TEXTS as Record<string, string>).people_planted!;
    expect(INSIGHT_TEXTS.has(text)).toBe(true);
    expect(await (await memoryWorker())(text)).toMatchObject({ op: 'error', code: 'refused', refusal: 'read_only_unavailable' });
    for (const mode of ['ro_cached', 'ro_built']) expect(await (await memoryWorker(mode))(text), mode).toMatchObject({ op: 'rows' });
  }, 60_000);
  it('it fails closed: a mode that is not ro_cached or ro_built (a made-up one) is refused, and the two read-only modes run the text', async () => {
    const [text] = [...INSIGHT_TEXTS];
    expect(await (await memoryWorker('ro_future'))(text!)).toMatchObject({ op: 'error', code: 'refused', refusal: 'read_only_unavailable' });
    for (const mode of ['ro_cached', 'ro_built']) expect(await (await memoryWorker(mode))(text!), mode).toMatchObject({ op: 'rows' });
  }, 60_000);
});
