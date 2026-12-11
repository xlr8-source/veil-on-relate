// @vitest-environment node
// The reader of a Relate .rl bundle (17c .rl): the files inside, the JSON-codec guard, refusals of files that are not a bundle, and the OPFS
// catalog the worker writes. Real fixtures: small.rl, wrong-schema.rl, parquet-codec.rl (tests/fixtures/byod) and the shipped demo database.
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RL_MAGIC, RlError, encodeOpfsCatalog, readBundle, readJsonBundle } from './rlBundle';

const FIX = resolve(__dirname, '..', '..', '..', 'tests', 'fixtures', 'byod');
const DEMO = resolve(__dirname, '..', '..', 'public', 'data', 'demo', 'relate-demo.rl');
const load = (p: string): Uint8Array => new Uint8Array(readFileSync(p));
const text = (u: Uint8Array | undefined): string => new TextDecoder().decode(u);
const graphOf = (files: Map<string, Uint8Array>) => JSON.parse(text(files.get('graph.json'))) as { nodes: { labels: string[] }[]; relationships: unknown[] };
const countLabel = (g: { nodes: { labels: string[] }[] }, l: string): number => g.nodes.filter((n) => n.labels.includes(l)).length;
const fail = (f: () => unknown): RlError => {
  try { f(); } catch (e) { expect(e).toBeInstanceOf(RlError); return e as RlError; }
  throw new Error('the bundle was accepted');
};

describe('readBundle', () => {
  it('holds the magic MDBCLB01', () => expect(RL_MAGIC).toBe('MDBCLB01'));
  it('unpacks small.rl: graph, manifest, schema mirror and the WAL header', () => {
    const files = readBundle(load(`${FIX}/small.rl`));
    expect([...files.keys()].sort()).toEqual(['.cypherlite/schema/schema.cypher', 'graph.json', 'manifest.json', 'wal/00000001.log']);
    const g = graphOf(files);
    expect([countLabel(g, 'Company'), g.nodes.length, g.relationships.length]).toEqual([34, 46, 41]);
  });
  it('unpacks the wrong-schema file as a valid bundle with one node', () => {
    const g = graphOf(readBundle(load(`${FIX}/wrong-schema.rl`)));
    expect([countLabel(g, 'Company'), g.nodes.length, g.relationships.length]).toEqual([0, 1, 0]);
  });
  it('refuses bytes that are not a bundle, with the code not_bundle', () => {
    expect(fail(() => readBundle(new TextEncoder().encode('these are only my notes\n'))).code).toBe('not_bundle');
    expect(fail(() => readBundle(new Uint8Array(0))).code).toBe('not_bundle');
    expect(fail(() => readBundle(new Uint8Array(8192))).code).toBe('not_bundle');
  });
  it('refuses a bundle with both superblocks damaged (the checksum), as not_bundle', () => {
    const b = load(`${FIX}/small.rl`);
    b[20]! ^= 0xff;
    b[4096 + 20]! ^= 0xff;
    expect(fail(() => readBundle(b)).code).toBe('not_bundle');
  });
  it('refuses a file cut short, with the code corrupt', () => {
    const b = load(`${FIX}/small.rl`);
    expect(fail(() => readBundle(b.subarray(0, 12288))).code).toBe('corrupt');
  });
  it('refuses a catalog that points outside the file, with the code corrupt', () => {
    const b = load(`${FIX}/small.rl`);
    const dv = new DataView(b.buffer);
    dv.setUint32(24, 0x00ffffff, true);                        // catalog root page, far past the end
    dv.setUint32(48, crc32(b.subarray(0, 48)), true);
    dv.setUint32(4096 + 24, 0x00ffffff, true);
    dv.setUint32(4096 + 48, crc32(b.subarray(4096, 4096 + 48)), true);
    expect(fail(() => readBundle(b)).code).toBe('corrupt');
  });
});

describe('readJsonBundle: the guard', () => {
  it('passes small.rl and returns the same files', () => {
    const { files, manifest } = readJsonBundle(load(`${FIX}/small.rl`));
    expect(files.has('graph.json')).toBe(true);
    expect(manifest.codec).toBe('json');
  });
  it('refuses the Parquet-codec file with the code codec and names the codec', () => {
    const e = fail(() => readJsonBundle(load(`${FIX}/parquet-codec.rl`)));
    expect([e.code, e.codec]).toEqual(['codec', 'parquet']);
  });
  it('the demo database we ship passes the guard (a Parquet download would fail this test)', () => {
    const { files, manifest } = readJsonBundle(load(DEMO));
    expect(manifest.codec).toBe('json');
    const g = graphOf(files);
    expect([countLabel(g, 'Company'), g.nodes.length, g.relationships.length]).toEqual([488, 801, 726]);  // OWNER-998B: the 800-node cut (was 490 companies, 733 links)
  });
});

describe('readJsonBundle: hidden text-direction marks (the worker reads the file again)', () => {
  it('refuses a mark in graph.json, raw or escaped, with the code hidden_marks and no echo', () => {
    for (const mark of ['\u202e', '\\u2067']) {
      const b = load(`${FIX}/small.rl`);
      b.set(new TextEncoder().encode(mark), Buffer.from(b).indexOf('"name":"') + 8);
      const e = fail(() => readJsonBundle(b));
      expect(e.code).toBe('hidden_marks');
      expect(e.message).not.toMatch(/[\u202a-\u202e\u2066-\u2069]|u202/i);
    }
  });
});

describe('encodeOpfsCatalog', () => {
  it('writes MDBOPF01, version 1, the entries sorted by path, and a CRC32 of everything before it', () => {
    const out = encodeOpfsCatalog([['wal/00000001.log', 3], ['graph.json', 0], ['manifest.json', 1]]);
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    expect(text(out.subarray(0, 8))).toBe('MDBOPF01');
    expect([dv.getUint32(8, true), dv.getUint32(12, true)]).toEqual([1, 3]);
    let o = 16;
    const seen: [number, string][] = [];
    for (let i = 0; i < 3; i++) {
      const slot = dv.getUint32(o, true); const n = dv.getUint32(o + 4, true);
      seen.push([slot, text(out.subarray(o + 8, o + 8 + n))]);
      o += 8 + n;
    }
    expect(seen).toEqual([[0, 'graph.json'], [1, 'manifest.json'], [3, 'wal/00000001.log']]);
    expect(dv.getUint32(o, true)).toBe(crc32(out.subarray(0, o)));
    expect(o + 4).toBe(out.length);
  });
});

// A crafted bundle: pages 0 and 1 are the superblocks, page 2 the catalog, the rest is filler. Every inode may point where it likes.
function craft(pages: number, inodes: { name: string; len: number; extents: [number, number][] }[]): Uint8Array {
  const out = new Uint8Array(pages * 4096);
  const dv = new DataView(out.buffer);
  const enc = new TextEncoder();
  let o = 2 * 4096;
  const u32 = (v: number): void => { dv.setUint32(o, v, true); o += 4; };
  u32(inodes.length);
  inodes.forEach((ino, k) => {
    const nm = enc.encode(ino.name);
    u32(nm.length); out.set(nm, o); o += nm.length;
    u32(k + 1); dv.setBigUint64(o, BigInt(ino.len), true); o += 8;
    u32(ino.extents.length);
    for (const [pg, cnt] of ino.extents) { u32(pg); u32(cnt); }
  });
  u32(0); u32(inodes.length + 1); u32(pages);
  const clen = o - 2 * 4096;
  for (const sp of [0, 1]) {
    const b = sp * 4096;
    out.set(enc.encode(RL_MAGIC), b);
    dv.setUint32(b + 8, 1, true); dv.setUint32(b + 12, 4096, true); dv.setBigUint64(b + 16, 1n, true);
    dv.setUint32(b + 24, 2, true); dv.setUint32(b + 28, clen, true); dv.setUint32(b + 32, pages, true);
    dv.setUint32(b + 36, 0xffff, true);
    dv.setUint32(b + 48, crc32(out.subarray(b, b + 48)), true);
  }
  return out;
}

/** Run `f` and count the bytes asked of `new Uint8Array(n)` meanwhile (the reader allocates its file copies that way). */
function peakAlloc(f: () => void): number {
  const Real = globalThis.Uint8Array;
  let total = 0;
  globalThis.Uint8Array = new Proxy(Real, { construct(t, args) { if (typeof args[0] === 'number') total += args[0]; return Reflect.construct(t, args); } });
  try { f(); } catch { /* the refusal is asserted by the caller */ } finally { globalThis.Uint8Array = Real; }
  return total;
}

describe('a crafted bundle cannot make the reader allocate more than the file holds', () => {
  const FILE_PAGES = 512;                                    // a 2 MB file
  const overlap = (count: number) => craft(FILE_PAGES, Array.from({ length: count }, (_, k) => ({ name: `secret-name-${k}`, len: 1_900_000, extents: [[3, 480] as [number, number]] })));
  it('refuses inodes that share one extent, in plain words that echo nothing from the file', () => {
    const e = fail(() => readBundle(overlap(40)));
    expect(e.code).toBe('corrupt');
    expect(e.message).toBe('The .rl file is damaged: a file is longer than the file itself.');
    expect(e.message).not.toMatch(/secret|name/);
  });
  it('allocates less than the file size before it refuses (40 copies would be about 76 MB)', () => {
    const b = overlap(40);
    const peak = peakAlloc(() => readBundle(b));
    expect(peak).toBeLessThan(b.length);
  });
  it('refuses 64 files or more in the catalog before it allocates any', () => {
    const b = craft(8, Array.from({ length: 64 }, (_, k) => ({ name: `f${k}`, len: 0, extents: [] as [number, number][] })));
    expect(fail(() => readBundle(b)).message).toBe('The .rl file is damaged: too many files in it.');
  });
  it('still reads disjoint files that fill the file', () => {
    const b = craft(8, [{ name: 'a', len: 4096 * 2, extents: [[3, 2]] }, { name: 'b', len: 4096 * 3, extents: [[5, 3]] }]);
    expect([...readBundle(b).keys()]).toEqual(['a', 'b']);
  });
});
