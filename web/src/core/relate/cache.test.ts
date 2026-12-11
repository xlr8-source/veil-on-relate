// cache.ts with a fake OPFS and a fake engine module: marker hit, no marker, corrupt store, lock retry, slot b, memory, quota, GC and the build id.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../../contracts/common';
import { HELPER_TEXTS } from './exec';
import { gc, buildIdOf, keepKeys, openBundle, openMemory, openOrBuild, type Opfs, type RelateModule } from './cache';
import { LIMITS, cacheKey, parseDescriptor, type StoreCounts } from './protocol';
import { RelateTabError } from './runner';
import descriptorJson from '../../../../contracts/examples/tab_store/descriptor.json';

const desc = parseDescriptor(descriptorJson);
const BUILD = 'AbCd1234xy';
const KEY_A = cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a');
const KEY_B = cacheKey('demo', desc.pack.raw_sha256, BUILD, 'b');
const ZERO: StoreCounts = { nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } };

interface World {
  stores: Map<string, 'built' | 'corrupt'>;        // OPFS directories under root/relate
  markers: Map<string, JsonObject>;                // OPFS files under veil-cache
  lockedFor: Map<string, number>;                  // name -> how many opens still fail with "storage locked"
  free: number | null;                             // estimateFree
  log: string[];
  badCounts: number;                               // how many count reads still answer wrong
  failOpen: Map<string, string>;                   // name -> error text for a non-lock open failure
  sleeps: number[];
  failWrite?: boolean;                             // writeStore throws
}
const newWorld = (): World => ({ stores: new Map(), markers: new Map(), lockedFor: new Map(), free: 1e9, log: [], badCounts: 0, failOpen: new Map(), sleeps: [] });

class FakeDb {
  loaded = false;
  freed = false;
  constructor(readonly w: World, readonly name: string | null, readonly ro: boolean, loaded: boolean) { this.loaded = loaded; }
  execute(text: string): string {
    const reply = (rows: unknown[]) => JSON.stringify({ columns: [], rows, error: null, elapsed_ms: 0.5, stats: {} });
    if (text === HELPER_TEXTS.counts_nodes || text === HELPER_TEXTS.counts_rels) {
      this.w.log.push(`counts ${this.name ?? 'memory'}`);
      let c = this.loaded ? desc.counts : ZERO;
      if (this.w.badCounts > 0) { this.w.badCounts--; c = { ...c, nodes: { ...c.nodes, Company: c.nodes.Company + 1 } }; }
      return text === HELPER_TEXTS.counts_nodes
        ? reply([{ l: ['Company', 'Named'], k: c.nodes.Company }, { l: ['Entity', 'Named'], k: c.nodes.Entity }, { l: ['Person'], k: c.nodes.Person }])
        : reply(Object.entries(c.rels).map(([t, k]) => ({ t, k })));
    }
    throw new Error(`unexpected statement in the fake: ${text.slice(0, 30)}`);
  }
  free(): void {
    this.freed = true;
    this.w.log.push(`free ${this.name ?? 'memory'}`);
    if (this.name && !this.ro && this.loaded) this.w.stores.set(this.name, 'built');
  }
}
const fakeModule = (w: World): RelateModule => ({
  RelateDb: Object.assign(
    function (this: unknown) { w.log.push('new memory'); return new FakeDb(w, null, false, false); } as unknown as new () => FakeDb,
    {
      async open(uri: string, readOnly?: boolean | null): Promise<FakeDb> {
        const name = uri.replace('opfs://', '');
        w.log.push(`open ${name} ${readOnly ? 'ro' : 'rw'}`);
        const left = w.lockedFor.get(name) ?? 0;
        if (left > 0) { w.lockedFor.set(name, left - 1); throw new Error(`storage locked: ${uri}`); }
        if (w.failOpen.has(name)) throw new Error(w.failOpen.get(name));
        if (readOnly) {
          const s = w.stores.get(name);
          if (!s) throw new Error('no such store');
          if (s === 'corrupt') throw new Error('catalog is corrupt');
          return new FakeDb(w, name, true, true);
        }
        if (!w.stores.has(name)) w.stores.set(name, 'corrupt'); // a half-made directory until a build finishes and frees
        return new FakeDb(w, name, false, false);
      },
    },
  ) as unknown as RelateModule['RelateDb'],
});
const fakeOpfs = (w: World): Opfs => ({
  async list(dir) { return dir === 'relate' ? [...w.stores.keys()] : [...w.markers.keys()].map((n) => `${n}.json`); },
  async remove(dir, name) {
    w.log.push(`remove ${dir}/${name}`);
    if (dir === 'relate') w.stores.delete(name); else w.markers.delete(name.replace(/\.json$/, ''));
  },
  async readMarker(name) { return w.markers.get(name) ?? null; },
  async writeMarker(name, m) { w.log.push(`marker ${name}`); w.markers.set(name, m); },
  async estimateFree() { return w.free; },
  async writeStore(name, files) {
    w.log.push(`write ${name} ${[...files.keys()].sort().join(',')}`);
    if (w.failWrite) throw new Error('quota');
    w.stores.set(name, 'built');
  },
});
const goodMarker = (): JsonObject => ({ counts: JSON.parse(JSON.stringify(desc.counts)), raw_sha256: desc.pack.raw_sha256, built_ms: 1234 });
const deps = (w: World, opfs: Opfs | null = fakeOpfs(w)) => ({ relate: fakeModule(w), opfs, sleep: async (ms: number) => { w.sleeps.push(ms); } });
const builder = (w: World, fn?: () => void) => {
  let calls = 0;
  return { get calls() { return calls; }, build: async (db: unknown) => { calls++; w.log.push('build'); fn?.(); (db as FakeDb).loaded = true; } };
};

describe('openOrBuild: marker hit', () => {
  it('opens read-only from the marker, checks the counts, does not build and does not write', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'built');
    w.markers.set(KEY_A, goodMarker());
    const b = builder(w);
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect([r.mode, r.key]).toEqual(['ro_cached', KEY_A]);
    expect(b.calls).toBe(0);
    expect(w.log).toEqual([`open ${KEY_A} ro`, `counts ${KEY_A}`, `counts ${KEY_A}`]);
    expect(await (async () => { r.db.free(); return true; })()).toBe(true);
  });
  it('a cache hit needs no quota', async () => {
    const w = newWorld();
    w.free = 5;
    w.stores.set(KEY_A, 'built');
    w.markers.set(KEY_A, goodMarker());
    expect((await openOrBuild(deps(w), desc, BUILD, builder(w).build)).mode).toBe('ro_cached');
  });
});

describe('openOrBuild: no marker', () => {
  it('builds writable, checks the counts, frees, writes the marker, then reopens read-only (in that order)', async () => {
    const w = newWorld();
    const b = builder(w);
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect([r.mode, r.key]).toEqual(['ro_built', KEY_A]);
    expect(b.calls).toBe(1);
    expect(w.log.filter((l) => !l.startsWith('remove')).map((l) => l.replace(KEY_A, 'A'))).toEqual([
      'open A rw', 'build', 'counts A', 'counts A', 'free A', 'marker A', 'open A ro', 'counts A', 'counts A',
    ]);
    expect(w.markers.get(KEY_A)).toMatchObject({ raw_sha256: desc.pack.raw_sha256, counts: desc.counts });
    expect(typeof w.markers.get(KEY_A)!.built_ms).toBe('number');
    expect(r.db).toBeTruthy();
  });
  it('the second start is a marker hit', async () => {
    const w = newWorld();
    const b = builder(w);
    (await openOrBuild(deps(w), desc, BUILD, b.build)).db.free();
    const again = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect(again.mode).toBe('ro_cached');
    expect(b.calls).toBe(1);
  });
  it('a directory with no marker (the tab closed in the middle of a build) is deleted before the next build starts', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'built');
    const b = builder(w);
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect(r.mode).toBe('ro_built');
    expect(w.log.indexOf(`remove relate/${KEY_A}`)).toBeGreaterThan(-1);
    expect(w.log.indexOf(`remove relate/${KEY_A}`)).toBeLessThan(w.log.indexOf(`open ${KEY_A} rw`));
  });
  it('a marker for other data (another pack sha, or other counts) is no marker', async () => {
    for (const bad of [{ ...goodMarker(), raw_sha256: 'f'.repeat(64) }, { ...goodMarker(), counts: ZERO }, { nope: 1 }] as JsonObject[]) {
      const w = newWorld();
      w.stores.set(KEY_A, 'built');
      w.markers.set(KEY_A, bad);
      const b = builder(w);
      expect((await openOrBuild(deps(w), desc, BUILD, b.build)).mode).toBe('ro_built');
      expect(b.calls).toBe(1);
    }
  });
  it('a build that throws bad_pack is not retried, leaves no directory and no marker, and the error goes up', async () => {
    const w = newWorld();
    const b = builder(w, () => { throw new RelateTabError('bad_pack', null, 'bad line'); });
    await expect(openOrBuild(deps(w), desc, BUILD, b.build)).rejects.toMatchObject({ code: 'bad_pack' });
    expect(b.calls).toBe(1);
    expect(w.stores.size).toBe(0);
    expect(w.markers.size).toBe(0);
  });
  it('out_of_memory goes up at once too', async () => {
    const w = newWorld();
    const b = builder(w, () => { throw new RelateTabError('out_of_memory', null, 'oom'); });
    await expect(openOrBuild(deps(w), desc, BUILD, b.build)).rejects.toMatchObject({ code: 'out_of_memory' });
    expect(b.calls).toBe(1);
    expect(w.stores.size + w.markers.size).toBe(0);
  });
  it('counts that differ after the build: directory deleted, no marker, one rebuild, which then succeeds', async () => {
    const w = newWorld();
    w.badCounts = 1;
    const b = builder(w);
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect(r.mode).toBe('ro_built');
    expect(b.calls).toBe(2);
    expect(w.log).toContain(`remove relate/${KEY_A}`);
  });
  it('a build that fails twice falls back to memory; the memory store is built and counted', async () => {
    const w = newWorld();
    let n = 0;
    const b = builder(w, () => { if (++n <= 2) throw new RelateTabError('engine_error', null, 'x'); });
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect([r.mode, r.key]).toEqual(['rw_memory', null]);
    expect(b.calls).toBe(3);
    expect(w.stores.size + w.markers.size).toBe(0);
  });
  it('memory that cannot be built either is build_failed', async () => {
    const w = newWorld();
    w.badCounts = 99;
    await expect(openOrBuild(deps(w), desc, BUILD, builder(w).build)).rejects.toMatchObject({ code: 'build_failed' });
  });
});

describe('openOrBuild: a corrupt cache', () => {
  it('a marker with a store that will not open: delete both, rebuild once, and say ro_built', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'corrupt');
    w.markers.set(KEY_A, goodMarker());
    const b = builder(w);
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect(r.mode).toBe('ro_built');
    expect(b.calls).toBe(1);
    const removeAt = w.log.findIndex((l) => l === `remove relate/${KEY_A}`);
    expect(removeAt).toBeGreaterThan(-1);
    expect(w.log.indexOf('build')).toBeGreaterThan(removeAt);
    expect(w.log).toContain(`remove veil-cache/${KEY_A}.json`);
  });
  it('a marker whose store has other counts is corrupt, deleted and rebuilt', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'built');
    w.markers.set(KEY_A, goodMarker());
    w.badCounts = 1;
    const b = builder(w);
    expect((await openOrBuild(deps(w), desc, BUILD, b.build)).mode).toBe('ro_built');
    expect(b.calls).toBe(1);
  });
  it('corrupt, then the rebuild fails too: memory', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'corrupt');
    w.markers.set(KEY_A, goodMarker());
    let n = 0;
    const b = builder(w, () => { if (++n === 1) throw new RelateTabError('engine_error', null, 'x'); });
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect(r.mode).toBe('rw_memory');
    expect(b.calls).toBe(2);
  });
});

describe('openOrBuild: locks, slot b, memory', () => {
  it('with reuse disabled, probes and releases a marked store before replacing it', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'built');
    w.markers.set(KEY_A, goodMarker());
    const b = builder(w);
    const r = await openOrBuild({ ...deps(w), reuse: false }, desc, BUILD, b.build);
    expect([r.mode, r.key]).toEqual(['ro_built', KEY_A]);
    expect(b.calls).toBe(1);
    expect(w.log.slice(0, 3)).toEqual([`open ${KEY_A} ro`, `free ${KEY_A}`, `remove relate/${KEY_A}`]);
  });

  it('with reuse disabled, leaves both locked slots intact when falling back to memory', async () => {
    const w = newWorld();
    for (const key of [KEY_A, KEY_B]) {
      w.stores.set(key, 'built');
      w.markers.set(key, goodMarker());
      w.lockedFor.set(key, Infinity);
    }
    const r = await openOrBuild({ ...deps(w), reuse: false }, desc, BUILD, builder(w).build);
    expect(r.mode).toBe('rw_memory');
    expect(w.log.slice(0, 2)).toEqual([`open ${KEY_A} ro`, `open ${KEY_B} ro`]);
    expect(w.log.filter((line) => line.startsWith('remove'))).toEqual([]);
  });

  it('with reuse disabled, leaves a store intact if another tab locks it before the read-only reopen', async () => {
    const w = newWorld();
    const opfs = fakeOpfs(w);
    const r = await openOrBuild({
      ...deps(w, {
        ...opfs,
        async writeMarker(key, marker) {
          await opfs.writeMarker(key, marker);
          if (key === KEY_A) w.lockedFor.set(key, Infinity);
        },
      }),
      reuse: false,
    }, desc, BUILD, builder(w).build);
    expect([r.mode, r.key]).toEqual(['ro_built', KEY_B]);
    expect(w.stores.get(KEY_A)).toBe('built');
    expect(w.markers.has(KEY_A)).toBe(true);
  });

  it('on "storage locked" it retries the same name every 100 ms and opens when the lock lets go', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'built');
    w.markers.set(KEY_A, goodMarker());
    w.lockedFor.set(KEY_A, 5);
    const r = await openOrBuild(deps(w), desc, BUILD, builder(w).build);
    expect([r.mode, r.key]).toEqual(['ro_cached', KEY_A]);
    expect(w.sleeps).toEqual([100, 100, 100, 100, 100]);
    expect(w.log.filter((l) => l === `open ${KEY_A} ro`).length).toBe(6);
  });
  it('the limits are 40 retries of 100 ms', () => {
    expect([LIMITS.lockRetryMax, LIMITS.lockRetryMs]).toEqual([40, 100]);
  });
  it('slot a locked for good: 40 retries of 100 ms, then slot b, which is built and reopened read-only', async () => {
    const w = newWorld();
    w.lockedFor.set(KEY_A, 1e9);
    const b = builder(w);
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect([r.mode, r.key]).toEqual(['ro_built', KEY_B]);
    expect(w.sleeps.length).toBe(40);
    expect(new Set(w.sleeps)).toEqual(new Set([100]));
    expect(w.log.filter((l) => l === `open ${KEY_A} rw`).length).toBe(41);
    expect(w.markers.has(KEY_B)).toBe(true);
    expect(w.markers.has(KEY_A)).toBe(false);
  });
  it('slot a locked, slot b has a marker: a cache hit on b', async () => {
    const w = newWorld();
    w.lockedFor.set(KEY_A, 1e9);
    w.stores.set(KEY_B, 'built');
    w.markers.set(KEY_B, goodMarker());
    const b = builder(w);
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect([r.mode, r.key]).toEqual(['ro_cached', KEY_B]);
    expect(b.calls).toBe(0);
  });
  it('both slots locked for good: memory, after 80 sleeps', async () => {
    const w = newWorld();
    w.lockedFor.set(KEY_A, 1e9);
    w.lockedFor.set(KEY_B, 1e9);
    const b = builder(w);
    const r = await openOrBuild(deps(w), desc, BUILD, b.build);
    expect([r.mode, r.key]).toEqual(['rw_memory', null]);
    expect(w.sleeps.length).toBe(80);
    expect(b.calls).toBe(1);
  });
  it('the reopen after a build also waits for a lock to let go', async () => {
    const w = newWorld();
    const b = builder(w, () => { w.lockedFor.set(KEY_A, 0); });
    const real = fakeModule(w);
    const orig = real.RelateDb.open;
    let reopened = 0;
    (real.RelateDb as unknown as { open: typeof orig }).open = async (uri, ro) => {
      if (ro && reopened++ < 3) throw new Error(`storage locked: ${uri}`);
      return orig(uri, ro);
    };
    const r = await openOrBuild({ relate: real, opfs: fakeOpfs(w), sleep: async (ms) => { w.sleeps.push(ms); } }, desc, BUILD, b.build);
    expect(r.mode).toBe('ro_built');
    expect(w.sleeps).toEqual([100, 100, 100]);
  });
});

describe('openOrBuild: no OPFS, low quota', () => {
  it('opfs null: memory, nothing else touched', async () => {
    const w = newWorld();
    const b = builder(w);
    const r = await openOrBuild(deps(w, null), desc, BUILD, b.build);
    expect([r.mode, r.key]).toEqual(['rw_memory', null]);
    expect(w.log.filter((l) => l.startsWith('open'))).toEqual([]);
    expect(b.calls).toBe(1);
  });
  it('free space under ten times the raw pack: memory, and OPFS is not opened', async () => {
    const w = newWorld();
    w.free = desc.pack.raw_bytes * 10 - 1;
    const r = await openOrBuild(deps(w), desc, BUILD, builder(w).build);
    expect(r.mode).toBe('rw_memory');
    expect(w.log.filter((l) => l.startsWith('open'))).toEqual([]);
  });
  it('exactly ten times is enough; an unknown estimate does not block', async () => {
    for (const free of [desc.pack.raw_bytes * 10, null]) {
      const w = newWorld();
      w.free = free;
      expect((await openOrBuild(deps(w), desc, BUILD, builder(w).build)).mode).toBe('ro_built');
    }
  });
  it('openMemory builds and counts in a plain memory store', async () => {
    const w = newWorld();
    const b = builder(w);
    const r = await openMemory(fakeModule(w), desc, b.build);
    expect([r.mode, r.key]).toEqual(['rw_memory', null]);
    expect(b.calls).toBe(1);
  });
});

describe('gc and keepKeys', () => {
  it('deletes every veil-* store and marker that is not a kept key, and nothing else', async () => {
    const w = newWorld();
    for (const n of [KEY_A, KEY_B, 'veil-demo-0000000000000000-OLDBUILD-a', 'veil-uk-1111111111111111-OLDBUILD-b', 'unrelated']) w.stores.set(n, 'built');
    for (const n of [KEY_A, 'veil-demo-0000000000000000-OLDBUILD-a', 'veil-orphan-marker']) w.markers.set(n, {});
    const removed = await gc(fakeOpfs(w), [KEY_A, KEY_B]);
    expect([...w.stores.keys()].sort()).toEqual([KEY_A, KEY_B, 'unrelated'].sort());
    expect([...w.markers.keys()]).toEqual([KEY_A]);
    expect(removed).toBe(4);
  });
  it('ignores errors: one entry that will not go does not stop the others, and nothing throws', async () => {
    const w = newWorld();
    for (const n of ['veil-a-1', 'veil-b-2', 'veil-c-3']) w.stores.set(n, 'built');
    const opfs = fakeOpfs(w);
    const flaky: Opfs = { ...opfs, remove: async (d, n) => { if (n === 'veil-b-2') throw new Error('locked by another tab'); return opfs.remove(d, n); } };
    expect(await gc(flaky, [])).toBe(2);
    expect([...w.stores.keys()]).toEqual(['veil-b-2']);
    const broken: Opfs = { ...opfs, list: async () => { throw new Error('no OPFS'); } };
    expect(await gc(broken, [])).toBe(0);
  });
  it('keeps both slots and a legacy cache entry made by this build, but drops stale entries', () => {
    const legacy = 'veil-legacy-2222222222222222-AbCd1234xy-a';
    const stale = 'veil-legacy-2222222222222222-OLDBUILD00-a';
    const stale2 = 'veil-demo-3333333333333333-AbCd1234xy-a';
    const keep = keepKeys(desc, BUILD, [KEY_A, legacy, stale, stale2, 'unrelated']);
    expect(keep.sort()).toEqual([KEY_A, KEY_B, legacy].sort());
  });
  it('keepKeys finds the build tag by its known prefix and suffix, even when a legacy cache id contains - or _', () => {
    for (const build of ['Ab-d1234', 'AbCd1234', 'Ab_d1234', '-AbCd123', 'Ab--d12-']) {
      const mine = cacheKey('demo', desc.pack.raw_sha256, build, 'a');
      const other = `veil-legacy-2222222222222222-${build}-b`;
      const stale = 'veil-legacy-2222222222222222-OLD-BUILD0-b';
      const keep = keepKeys(desc, build, [mine, other, stale]);
      expect(keep, build).toContain(other);
      expect(keep, build).not.toContain(stale);
      expect(keep, build).toContain(mine);
    }
  });
});

describe('buildIdOf: the hash of the worker file name', () => {
  it('reads a Vite hashed worker name', () => {
    expect(buildIdOf('/assets/worker-DxK3_9fA.js')).toBe('DxK3_9fA');
    expect(buildIdOf('/veil/assets/worker-Dx-3_9fA.js')).toBe('Dx-3_9fA');
    expect(buildIdOf('/a/b/relate-worker-AAAAAAAA.js')).toBe('AAAAAAAA');
  });
  it('is dev for the dev server and for anything without a hash', () => {
    for (const p of ['/src/core/relate/worker.ts', '/assets/worker.js', '', '/assets/worker-abc.js', '/']) expect(buildIdOf(p), p).toBe('dev');
  });
  it('a built id always makes a valid store name', () => {
    expect(cacheKey('demo', desc.pack.raw_sha256, buildIdOf('/assets/worker-DxK3_9fA.js'), 'a')).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });
  it('a visitor upload has its own namespace: the same sha, build and slot give another, still valid, name that the demo own collection does not keep', () => {
    const up = cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a', true);
    expect(up).not.toBe(KEY_A);
    expect(up).toMatch(/^veil-up-demo-[0-9a-f]{16}-.+-a$/);
    expect(up).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(keepKeys(desc, BUILD, [KEY_A, up])).not.toContain(up);
  });
});

describe('prepare: the pack is fetched and checked before anything is written', () => {
  it('is not called on a cache hit', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'built');
    w.markers.set(KEY_A, goodMarker());
    let n = 0;
    await openOrBuild({ ...deps(w), prepare: async () => { n++; } }, desc, BUILD, builder(w).build);
    expect(n).toBe(0);
  });
  it('is called once, before the first store is touched, even over two build attempts', async () => {
    const w = newWorld();
    let n = 0;
    let first = '';
    let k = 0;
    const b = builder(w, () => { if (++k === 1) throw new RelateTabError('engine_error', null, 'x'); });
    const d = { ...deps(w), prepare: async () => { n++; first = w.log.join('|'); } };
    expect((await openOrBuild(d, desc, BUILD, b.build)).mode).toBe('ro_built');
    expect(n).toBe(1);
    expect(first).toBe('');
  });
  it('a prepare that throws bad_pack leaves OPFS and the engine untouched', async () => {
    const w = newWorld();
    const d = { ...deps(w), prepare: async () => { throw new RelateTabError('bad_pack', null, 'no'); } };
    await expect(openOrBuild(d, desc, BUILD, builder(w).build)).rejects.toMatchObject({ code: 'bad_pack' });
    expect(w.log).toEqual([]);
    expect(w.stores.size + w.markers.size).toBe(0);
  });
  it('is called for the memory path too (no OPFS, and low quota)', async () => {
    for (const mk of [() => ({ ...deps(newWorld(), null) }), () => { const w = newWorld(); w.free = 1; return deps(w); }]) {
      let n = 0;
      await openOrBuild({ ...mk(), prepare: async () => { n++; } }, desc, BUILD, async (db) => { (db as { loaded: boolean }).loaded = true; });
      expect(n).toBe(1);
    }
  });
});

describe('openBundle: a .rl file written into the store, then opened read-only (17c .rl)', () => {
  const files = new Map<string, Uint8Array>([['graph.json', new Uint8Array(3)], ['manifest.json', new Uint8Array(2)]]);
  const WROTE = `write ${KEY_A} graph.json,manifest.json`;
  it('no marker: drops any half-made store, writes the files, opens read-only, counts the STORE and writes the marker (ro_built)', async () => {
    const w = newWorld();
    const r = await openBundle(deps(w), desc, BUILD, files);
    expect([r.mode, r.key, r.counts]).toEqual(['ro_built', KEY_A, desc.counts]);
    expect(w.log).toEqual([`remove relate/${KEY_A}`, `remove veil-cache/${KEY_A}.json`, WROTE, `open ${KEY_A} ro`, `counts ${KEY_A}`, `counts ${KEY_A}`, `marker ${KEY_A}`]);
    expect(w.markers.get(KEY_A)).toMatchObject({ raw_sha256: desc.pack.raw_sha256, counts: desc.counts });
  });
  it('a marker for the same bytes: opens read-only and writes nothing (ro_cached)', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'built');
    w.markers.set(KEY_A, goodMarker());
    const r = await openBundle(deps(w), desc, BUILD, files);
    expect([r.mode, r.key, r.counts]).toEqual(['ro_cached', KEY_A, desc.counts]);
    expect(w.log).toEqual([`open ${KEY_A} ro`, `counts ${KEY_A}`, `counts ${KEY_A}`]);
  });
  it('a marker whose store will not open is dropped and written again', async () => {
    const w = newWorld();
    w.stores.set(KEY_A, 'corrupt');
    w.markers.set(KEY_A, goodMarker());
    const r = await openBundle(deps(w), desc, BUILD, files);
    expect(r.mode).toBe('ro_built');
    expect(w.log).toContain(WROTE);
  });
  it('no OPFS: unsupported, in plain words (a memory store cannot read a bundle)', async () => {
    const w = newWorld();
    await expect(openBundle(deps(w, null), desc, BUILD, files)).rejects.toMatchObject({ code: 'unsupported', message: expect.stringMatching(/private storage/) });
  });
  it('a write that fails is build_failed and leaves nothing behind', async () => {
    const w = newWorld();
    w.failWrite = true;
    await expect(openBundle(deps(w), desc, BUILD, files)).rejects.toMatchObject({ code: 'build_failed' });
    expect(w.stores.size + w.markers.size).toBe(0);
  });
  it('a store that will not open after the write is build_failed and is removed', async () => {
    const w = newWorld();
    w.failOpen.set(KEY_A, 'engine said no');
    await expect(openBundle(deps(w), desc, BUILD, files)).rejects.toMatchObject({ code: 'build_failed' });
    expect(w.stores.size + w.markers.size).toBe(0);
  });
  it('a store another tab holds is busy', async () => {
    const w = newWorld();
    w.lockedFor.set(KEY_A, 1000);
    await expect(openBundle(deps(w), desc, BUILD, files)).rejects.toMatchObject({ code: 'busy' });
    expect(w.log.filter((l) => l.startsWith('open')).length).toBe(LIMITS.lockRetryMax + 1);
  });
});
