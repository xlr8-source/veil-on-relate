// Test-only (never imported by the app): a fake of the Relate worker for client.ts and runtime.ts tests. It records what the page posts, and the
// test answers for it (ready, progress, rows, error, closed), or makes it fail the way a real worker can: an `error` event, a `messageerror`
// event, or a reply that is not a valid message. Every fake records whether it was terminated, so a test can see a restart.
import descriptorJson from '../../../../contracts/examples/tab_store/descriptor.json';
import type { JsonObject } from '../../contracts/common';
import type { WorkerLike } from './client';
import { parseDescriptor, type FromWorker, type ReadyMsg, type StoreInfo, type TabStoreDescriptor, type ToWorker } from './protocol';

export const DESCRIPTOR: TabStoreDescriptor = parseDescriptor(descriptorJson);

export class FakeWorker implements WorkerLike {
  readonly posted: ToWorker[] = [];
  terminated = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessageerror: ((e: unknown) => void) | null = null;
  constructor(readonly n: number) {}
  postMessage(m: unknown): void {
    if (this.terminated) throw new Error('posted to a terminated worker');
    // structured clone: the page must post plain data
    this.posted.push(structuredClone(m) as ToWorker);
  }
  terminate(): void { this.terminated = true; }
  /** Deliver raw data as if the worker posted it (even after terminate: a late reply from a dead worker). */
  send(data: unknown): void { this.onmessage?.({ data }); }
  get init(): Extract<ToWorker, { op: 'init' }> {
    const m = this.posted.find((p) => p.op === 'init');
    if (!m || m.op !== 'init') throw new Error(`worker ${this.n} got no init`);
    return m;
  }
  queries(): Extract<ToWorker, { op: 'query' }>[] { return this.posted.filter((p): p is Extract<ToWorker, { op: 'query' }> => p.op === 'query'); }
  lastQuery(): Extract<ToWorker, { op: 'query' }> {
    const q = this.queries().at(-1);
    if (!q) throw new Error(`worker ${this.n} got no query`);
    return q;
  }
  ready(mode: StoreInfo['mode'] = 'ro_built'): void {
    const store: StoreInfo = { dataset: this.init.dataset, mode, key: mode === 'rw_memory' ? null : 'demo_8c2061629f49_abc_a', relate: '1.0.1', counts: DESCRIPTOR.counts, manifest_sha256: DESCRIPTOR.manifest_sha256 };
    const msg: ReadyMsg = { v: 1, id: this.init.id, op: 'ready', store, ms: { wasm: 10, fetch: 20, build: 30, open: 5, total: 70 } };
    this.send(msg);
  }
  progress(phase: Extract<FromWorker, { op: 'progress' }>['phase'], done: number, total: number): void {
    this.send({ v: 1, id: this.init.id, op: 'progress', phase, done, total });
  }
  rows(rows: JsonObject[], engine = 1.5, id = this.lastQuery().id): void {
    this.send({ v: 1, id, op: 'rows', columns: rows[0] ? Object.keys(rows[0]) : [], rows, truncated: false, ms: { engine, wall: 2 } });
  }
  error(code: Extract<FromWorker, { op: 'error' }>['code'], refusal: string | null = null, id = this.lastQuery().id): void {
    this.send({ v: 1, id, op: 'error', code, refusal, message: `fake ${code}` });
  }
  initError(code: Extract<FromWorker, { op: 'error' }>['code']): void {
    this.send({ v: 1, id: this.init.id, op: 'error', code, refusal: null, message: `fake ${code}` });
  }
  closed(): void {
    const c = this.posted.find((p) => p.op === 'close');
    if (!c) throw new Error(`worker ${this.n} got no close`);
    this.send({ v: 1, id: c.id, op: 'closed' });
  }
  crash(): void { this.onerror?.({ message: 'boom' }); }
  messageError(): void { this.onmessageerror?.({}); }
}

/** Spawns fakes and keeps them all, newest last. */
export class FakeHub {
  readonly workers: FakeWorker[] = [];
  spawn = (): FakeWorker => {
    const w = new FakeWorker(this.workers.length);
    this.workers.push(w);
    return w;
  };
  get last(): FakeWorker {
    const w = this.workers.at(-1);
    if (!w) throw new Error('no worker spawned');
    return w;
  }
}
