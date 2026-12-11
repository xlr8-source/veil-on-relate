// The tab runtime's dedicated module worker (design note S2-wiring-design sec 2). It owns the one RelateDb of a dataset: it starts the wasm, gets the
// store (cache.ts: open read-only from OPFS, or build from the tab pack and reopen read-only, or memory), and answers queries one at a time.
// Rules this file keeps:
//  - the only engine call is execute(), through exec.ts (no script runner, no reset);
//  - a `fixed` message runs only a text this worker already holds (exec.ts fixedTexts, built from bundled contracts); any other text is refused,
//    whatever the message says, because the wire accepts any string there and a memory store has no read-only wall; the Insights and People texts
//    (exec.ts INSIGHT_TEXTS) are refused on a memory store for the same reason (read_only_unavailable);
//  - a `free` message runs only on a read-only store and only when its text is the tier 2 gate's own print (cypherGate.ts), with the
//    final LIMIT forced and the free caps; the page gates first, this worker gates again and never trusts the page;
//  - the page owns time: this worker has no timer for a running query, the page terminates it (watchdog, W3).
// `createCore` holds all the logic behind plain dependencies so it runs in node tests; the few lines at the bottom wire it to the real worker scope.
import init, { RelateDb } from '@relate/relate-wasm';
import schemaText from '../../../../cypher/schema.cypher?raw';
import companyText from '../../../../cypher/load/Company.cypher?raw';
import entityText from '../../../../cypher/load/Entity.cypher?raw';
import personText from '../../../../cypher/load/Person.cypher?raw';
import controlsText from '../../../../cypher/load/CONTROLS.cypher?raw';
import maybeText from '../../../../cypher/load/MAYBE_SAME.cypher?raw';
import officerText from '../../../../cypher/load/OFFICER_OF.cypher?raw';
import metaText from '../../../../cypher/load/Meta.cypher?raw';
import { ContractError } from '../../contracts/common';
import { readJsonBundle } from '../../byod/rlBundle';
import { browserOpfs, buildIdOf, gc, keepKeys, openBundle, openMemory, openOrBuild, type Opened, type Opfs, type RelateModule } from './cache';
import { INSIGHT_TEXTS, execOne, fixedTexts, runCapped, type DbLike } from './exec';
import { gate } from './cypherGate';
import { buildStore, countLines, packLines, readPack, sameCounts, sha256Hex, type LoadTexts } from './loader';
import {
  LIMITS, RELATE_VERSION, isUpload, parseToWorker, type ErrorCode, type FromWorker, type InitMsg, type PackLine, type Phase, type QueryMsg, type StoreCounts, type StoreInfo,
} from './protocol';
import { RelateTabError } from './runner';

export const LOAD_TEXTS: LoadTexts = {
  schema: schemaText,
  load: { Company: companyText, Entity: entityText, Person: personText, CONTROLS: controlsText, MAYBE_SAME: maybeText, OFFICER_OF: officerText, Meta: metaText },
};

export interface WorkerDeps {
  post(msg: FromWorker): void;
  /** Start the wasm module (the real worker calls the package's init() with no URL, so the bundler's own hashed copy is used). */
  startWasm(): Promise<void>;
  relate: RelateModule;
  opfs: Opfs | null;
  sleep(ms: number): Promise<void>;
  /** The bytes at an absolute URL. Throws on a network error or a non-OK status. */
  fetchBytes(url: string): Promise<Uint8Array>;
  buildId: string;
  /** The worker's own origin (`self.location.origin`): the pack is only ever fetched from here. */
  origin: string;
  texts: LoadTexts;
  hasWebAssembly: boolean;
  now(): number;
}

const clip = (s: string): string => (s.length > 300 ? `${s.slice(0, 297)}...` : s);
const round1 = (x: number): number => Math.round(x * 10) / 10;

/** Turn anything thrown into a RelateTabError; keep one that already is. */
function asTabError(e: unknown, fallback: ErrorCode): RelateTabError {
  if (e instanceof RelateTabError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof RangeError || /out of memory|could not allocate/i.test(msg)) return new RelateTabError('out_of_memory', null, clip(msg));
  return new RelateTabError(fallback, null, clip(msg));
}

/** What a failed wasm start means for the visitor: a blocked compile, a failed download, or a module that will not start. */
export function wasmStartError(e: unknown): RelateTabError {
  const msg = e instanceof Error ? e.message : String(e);
  if (/content security policy|unsafe-eval|wasm-unsafe-eval/i.test(msg)) return new RelateTabError('csp_blocked', null, 'The page blocks WebAssembly, so Relate cannot start in this tab.');
  if (/failed to fetch|networkerror|load failed|failed to fetch wasm/i.test(msg) || e instanceof TypeError) return new RelateTabError('fetch_failed', null, 'The Relate engine file could not be downloaded.');
  return new RelateTabError('wasm_unavailable', null, clip(`The Relate engine did not start: ${msg}`));
}

interface Live { opened: Opened; info: StoreInfo }

export function createCore(deps: WorkerDeps): { onMessage(data: unknown): Promise<void> } {
  let live: Live | null = null;
  let state: 'new' | 'starting' | 'ready' | 'failed' | 'closed' = 'new';
  let dead = false;                       // the engine trapped: it must be replaced, so every later query says so

  const post = (m: FromWorker): void => deps.post(m);
  /** A `close` can arrive while start() waits; every wait in start() is followed by this check, and a closed start posts nothing more. */
  const isClosed = (): boolean => (state as string) === 'closed';
  const fail = (id: number, e: RelateTabError): void => post({ v: 1, id, op: 'error', code: e.code, refusal: e.refusal, message: clip(e.message) });

  async function start(msg: InitMsg): Promise<void> {
    const T0 = deps.now();
    const progress = (phase: Phase, done: number, total: number): void => post({ v: 1, id: msg.id, op: 'progress', phase, done, total });
    if (!deps.hasWebAssembly) throw new RelateTabError('unsupported', null, 'This browser cannot run WebAssembly.');
    progress('wasm', 0, 1);
    const w0 = deps.now();
    try {
      await deps.startWasm();
    } catch (e) {
      if (isClosed()) return;
      throw wasmStartError(e);
    }
    if (isClosed()) return;
    const wasmMs = deps.now() - w0;
    progress('wasm', 1, 1);

    const desc = msg.descriptor;
    let packUrl: string;
    try {
      const u = new URL(desc.pack.path, msg.base);
      packUrl = u.href;
      if (u.origin !== deps.origin) throw new RelateTabError('fetch_failed', null, 'The data file must come from the same site as this page.');
    } catch (e) {
      if (e instanceof RelateTabError) throw e;
      throw new RelateTabError('fetch_failed', null, 'The data address is not a valid URL.');
    }
    // The pack is fetched, checked (size, sha-256 of the raw bytes, every line against the schema, counts against the descriptor) and held here;
    // it is read once, only when a store has to be built, and before any store is created.
    let lines: PackLine[] | null = null;
    let fetchMs: number | null = null;
    let buildMs: number | null = null;
    const ensurePack = async (): Promise<PackLine[]> => {
      if (lines) return lines;
      const f0 = deps.now();
      progress('fetch', 0, desc.pack.gz_bytes);
      let bytes: Uint8Array;
      try {
        bytes = await deps.fetchBytes(packUrl);
      } catch (e) {
        throw asTabError(e, 'fetch_failed');
      }
      if (isClosed()) throw new RelateTabError('closed', null, 'This worker was closed.');
      progress('fetch', desc.pack.gz_bytes, desc.pack.gz_bytes);
      fetchMs = deps.now() - f0;
      progress('verify', 0, 1);
      const raw = await readPack(bytes, desc);
      const read = [...packLines(raw)];
      if (!sameCounts(countLines(read), desc.counts)) throw new RelateTabError('bad_pack', null, 'The lines of the data file do not match its description.');
      progress('verify', 1, 1);
      lines = read;
      return read;
    };
    const build = async (db: unknown): Promise<void> => {
      const read = await ensurePack();
      const b0 = deps.now();
      buildStore((text, params) => execOne(db as DbLike, text, params, LIMITS.fixedMaxBytes).env, read, deps.texts, progress);
      buildMs = deps.now() - b0;
    };

    // a dev worker (no hash in its file name) also builds into OPFS, so the store is read-only and the Insights reads run; it never reuses one (reuse false)
    // 17c .rl: a visitor's Relate file. It is fetched, checked (size, sha-256, the bundle and its JSON codec guard) and written into the store folder;
    // the counts come from the opened store. It needs OPFS whatever `cache` says (the memory engine cannot read a bundle) and never collects.
    const isRl = desc.pack.path.endsWith('.rl');
    let counts: StoreCounts = desc.counts;
    const cacheOn = msg.cache === 'auto' && deps.opfs !== null;
    if (cacheOn) {
      const opfs = deps.opfs!;
      // 17c: a visitor's pack (a blob URL) never collects: it must not evict the demo's cached store. The demo's own next start collects it.
      if (!isUpload(desc)) {
        try {
          const names = await opfs.list('relate');
          await gc(opfs, keepKeys(desc, deps.buildId, names));
        } catch { /* a failed collection only means more disk used until the next start */ }
      }
      if (isClosed()) return;
    }
    const phase = (p: Phase): void => progress(p, 0, 1);
    let opened: Opened;
    try {
      if (isRl) {
        const f0 = deps.now();
        progress('fetch', 0, desc.pack.gz_bytes);
        let bytes: Uint8Array;
        try { bytes = await deps.fetchBytes(packUrl); } catch (e) { throw asTabError(e, 'fetch_failed'); }
        if (isClosed()) return;
        progress('fetch', desc.pack.gz_bytes, desc.pack.gz_bytes);
        fetchMs = deps.now() - f0;
        progress('verify', 0, 1);
        if (bytes.length !== desc.pack.raw_bytes || (await sha256Hex(bytes)) !== desc.pack.raw_sha256) throw new RelateTabError('bad_pack', null, 'The file does not match its description.');
        let files: Map<string, Uint8Array>;
        try { files = readJsonBundle(bytes).files; } catch (e) { throw new RelateTabError('bad_pack', null, clip(e instanceof Error ? e.message : 'The .rl file cannot be read.')); }
        progress('verify', 1, 1);
        if (isClosed()) return;
        const b0 = deps.now();
        const o = await openBundle({ relate: deps.relate, opfs: deps.opfs, sleep: deps.sleep, onPhase: phase }, desc, deps.buildId, files);
        buildMs = o.mode === 'ro_built' ? deps.now() - b0 : null;
        counts = o.counts;
        opened = o;
      } else opened = cacheOn
        ? await openOrBuild({ relate: deps.relate, opfs: deps.opfs, sleep: deps.sleep, onPhase: phase, reuse: deps.buildId !== 'dev', prepare: async () => { await ensurePack(); } }, desc, deps.buildId, build)
        : await openMemory(deps.relate, desc, build, async () => { await ensurePack(); });
    } catch (e) {
      if (isClosed()) return;
      throw asTabError(e, 'build_failed');
    }
    if (isClosed()) {
      // closed while the store was being made: give the store back now, or its OPFS lock would stay held until the worker is torn down
      try { opened.db.free(); } catch { /* already gone */ }
      return;
    }
    const info: StoreInfo = { dataset: desc.dataset, mode: opened.mode, key: opened.key, relate: RELATE_VERSION, counts, manifest_sha256: desc.manifest_sha256 };
    live = { opened, info };
    state = 'ready';
    post({
      v: 1, id: msg.id, op: 'ready', store: info,
      ms: { wasm: round1(wasmMs), fetch: fetchMs === null ? null : round1(fetchMs), build: buildMs === null ? null : round1(buildMs), open: round1(opened.openMs), total: round1(deps.now() - T0) },
    });
  }

  /**
   * Tier 2 (AI-BRAIN-DESIGN sec 3.1): a read-only store only (a memory store has no wall, so it refuses before the gate); then the gate, on the
   * text as received; then the text must be the gate's own print, so what runs is what was parsed. What runs is the print with the final
   * LIMIT forced to 201, and the free caps keep 200 rows (`truncated` when the 201st came back) and 1 MiB. A refusal never touches the store.
   */
  function freeQuery(msg: QueryMsg, l: Live): void {
    if (l.info.mode !== 'ro_cached' && l.info.mode !== 'ro_built') throw new RelateTabError('refused', 'read_only_unavailable', 'Free Cypher needs a read-only store, and this tab holds Relate in memory.');
    const g = gate(msg.text, msg.params);
    if (!g.ok) throw new RelateTabError('refused', g.code, g.message);
    if (g.canonical !== msg.text) throw new RelateTabError('refused', 'gate_canonical', 'This worker runs only the gate\'s own print of a query, and this text is not it.');
    const t0 = deps.now();
    const r = runCapped(l.opened.db, g.run, msg.params, { maxBytes: LIMITS.freeMaxBytes, maxRows: LIMITS.freeMaxRows });
    post({ v: 1, id: msg.id, op: 'rows', columns: r.columns, rows: r.rows, truncated: r.truncated, ms: { engine: r.elapsedMs, wall: deps.now() - t0 } });
  }

  function fixedQuery(msg: QueryMsg, l: Live): void {
    if (!fixedTexts().has(msg.text)) throw new RelateTabError('refused', 'not_fixed', 'That text is not one of the fixed queries.');
    // READ-ONLY GATE (D-42 hard limit 8): the Insights and People reads run only where the engine itself refuses a write, never on the writable memory store (fail closed: any mode but the two read-only ones is refused).
    if (l.info.mode !== 'ro_cached' && l.info.mode !== 'ro_built' && INSIGHT_TEXTS.has(msg.text)) throw new RelateTabError('refused', 'read_only_unavailable', 'The Insights queries need a read-only store, and this tab holds Relate in memory.');
    const t0 = deps.now();
    const r = runCapped(l.opened.db, msg.text, msg.params, { maxBytes: LIMITS.fixedMaxBytes, maxRows: null });
    post({ v: 1, id: msg.id, op: 'rows', columns: r.columns, rows: r.rows, truncated: r.truncated, ms: { engine: r.elapsedMs, wall: deps.now() - t0 } });
  }

  async function onMessage(data: unknown): Promise<void> {
    let msg;
    try {
      msg = parseToWorker(data);
    } catch (e) {
      const id = typeof (data as { id?: unknown } | null)?.id === 'number' ? (data as { id: number }).id : 0;
      fail(id, new RelateTabError('bad_params', null, e instanceof ContractError ? e.message : 'The message is not valid.'));
      return;
    }
    if (msg.op === 'init') {
      if (state !== 'new') { fail(msg.id, new RelateTabError('busy', null, 'This worker was already started.')); return; }
      state = 'starting';
      try {
        await start(msg);
      } catch (e) {
        if (isClosed()) return;
        state = 'failed';
        fail(msg.id, asTabError(e, 'build_failed'));
      }
      return;
    }
    if (msg.op === 'close') {
      try { live?.opened.db.free(); } catch { /* already gone */ }
      live = null;
      state = 'closed';
      post({ v: 1, id: msg.id, op: 'closed' });
      return;
    }
    // query
    if (state === 'starting') { fail(msg.id, new RelateTabError('busy', null, 'Relate is still starting in this tab.')); return; }
    if (state !== 'ready' || !live) { fail(msg.id, new RelateTabError('closed', null, 'There is no open store in this worker.')); return; }
    if (dead) { fail(msg.id, new RelateTabError('trap', null, 'Relate stopped in an unexpected way and must be restarted.')); return; }
    try {
      if (msg.kind === 'free') freeQuery(msg, live);
      else fixedQuery(msg, live);
    } catch (e) {
      const err = asTabError(e, 'engine_error');
      if (err.code === 'trap') dead = true;
      fail(msg.id, err);
    }
  }
  return { onMessage };
}

// ---- the real worker scope ----
if ('WorkerGlobalScope' in globalThis) {
  const scope = globalThis as unknown as { postMessage(m: unknown): void; onmessage: ((e: { data: unknown }) => void) | null; location: { pathname: string; origin: string } };
  const core = createCore({
    post: (m) => scope.postMessage(m),
    startWasm: async () => { await init(); },
    relate: { RelateDb } as unknown as RelateModule,
    opfs: browserOpfs(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    fetchBytes: async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new RelateTabError('fetch_failed', null, `The data file could not be downloaded (${res.status}).`);
      return new Uint8Array(await res.arrayBuffer());
    },
    buildId: buildIdOf(scope.location.pathname),
    origin: scope.location.origin,
    texts: LOAD_TEXTS,
    hasWebAssembly: typeof WebAssembly === 'object',
    now: () => performance.now(),
  });
  scope.onmessage = (e) => { void core.onMessage(e.data); };
}
