// 17c: a second runtime on a descriptor the page built itself (a visitor's pack): connectWith in client.ts, loadedRuntime and the shared override in runtime.ts.
// The demo's own runtime, its dataset id and its descriptor fetch stay as they were.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectWith } from './client';
import { DESCRIPTOR, FakeHub } from './fakeWorker.testutil';
import { parseDescriptor, type TabStoreDescriptor } from './protocol';
import { RelateTabError } from './runner';
import { loadedRuntime, setLoadedRuntime, tabRuntime, type ClientModule } from './runtime';

const UUID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const visitor: TabStoreDescriptor = parseDescriptor({ ...DESCRIPTOR, pack: { ...DESCRIPTOR.pack, path: `blob:http://127.0.0.1:4955/${UUID}#${DESCRIPTOR.pack.path}` } });
const BASE = 'http://127.0.0.1:4955/';
let hub: FakeHub;
const settle = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const load = async (): Promise<ClientModule> => ({
  connect: async () => { throw new Error('the demo connect is not used'); },
  connectWith: (d, b, onState) => connectWith(d, b, onState, { spawn: hub.spawn }),
});

// the runtime starts only where a module Worker and WebAssembly exist (runtime.ts supported): node has WebAssembly, so a Worker stand-in is all it lacks
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('Worker', class {}); hub = new FakeHub(); });
afterEach(() => { setLoadedRuntime(null); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('connectWith', () => {
  it('starts a client on the given descriptor with the store cache on, and fetches no description', () => {
    const states: string[] = [];
    connectWith(visitor, BASE, (s) => states.push(s.s), { spawn: hub.spawn });
    expect(hub.workers).toHaveLength(1);
    expect(hub.last.init).toMatchObject({ dataset: 'demo', base: BASE, cache: 'auto', descriptor: visitor });
    expect(states[0]).toBe('loading');
  });
  it('refuses a descriptor that is not valid: bad_pack, and no worker is started', () => {
    const broken = { ...visitor, pack: { ...visitor.pack, path: 'https://evil.test/x.jsonl.gz' } } as TabStoreDescriptor;
    try {
      connectWith(broken, BASE, () => undefined, { spawn: hub.spawn });
      throw new Error('accepted');
    } catch (e) {
      expect(e).toBeInstanceOf(RelateTabError);
      expect((e as RelateTabError).code).toBe('bad_pack');
    }
    expect(hub.workers).toHaveLength(0);
  });
});

describe('loadedRuntime', () => {
  it('is off until start; start loads the chunk and posts the visitor descriptor; ready gives a ready state', async () => {
    const rt = loadedRuntime(visitor, BASE, load);
    expect(rt.state()).toEqual({ s: 'off' });
    expect(rt.dataset).toBe('demo');
    rt.start();
    await settle();
    expect(hub.last.init.descriptor.pack.path).toBe(visitor.pack.path);
    hub.last.ready();
    expect(rt.state().s).toBe('ready');
  });
  it('a failed worker start is a failed state, not a throw', async () => {
    const rt = loadedRuntime(visitor, BASE, load);
    rt.start();
    await settle();
    hub.last.initError('bad_pack');
    expect(rt.state()).toEqual({ s: 'failed', code: 'bad_pack' });
  });
  it('close sends close to the worker and leaves the runtime off', async () => {
    const rt = loadedRuntime(visitor, BASE, load);
    rt.start();
    await settle();
    hub.last.ready();
    const done = rt.close();
    await settle();
    hub.last.closed();
    await done;
    expect(rt.state()).toEqual({ s: 'off' });
  });
});

describe('the shared override', () => {
  it('tabRuntime(demo) is the demo runtime until a loaded one is set, then the loaded one, then the demo again; the demo runtime is the same object', () => {
    const demo = tabRuntime('demo');
    const rt = loadedRuntime(visitor, BASE, async () => ({ connect: async () => { throw new Error('unused'); }, connectWith: () => { throw new Error('not started here'); } }));
    setLoadedRuntime(rt);
    expect(tabRuntime('demo')).toBe(rt);
    setLoadedRuntime(null);
    expect(tabRuntime('demo')).toBe(demo);
  });
  it('starting the loaded runtime does not touch the demo runtime state', async () => {
    const demo = tabRuntime('demo');
    const before = demo.state();
    const rt = loadedRuntime(visitor, BASE, load);
    rt.start();
    await settle();
    expect(demo.state()).toBe(before);
  });
});
