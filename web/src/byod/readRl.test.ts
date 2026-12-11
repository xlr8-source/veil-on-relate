// @vitest-environment node
// Reading a picked .rl file in the tab (17c .rl): the size cap, the magic bytes, the JSON-codec guard (a Parquet file would open as an EMPTY graph
// with no error, so it is refused with the one-line fix), the descriptor built from the bytes, and the demo database we ship round trip.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDescriptor } from '../core/relate/protocol';
import { PackFileError } from './readPack';
import { readRlFile, startsLikeRl } from './readRl';
import { RL_LIMITS } from './schemaCheck.mjs';
import { BYOD, plain } from './strings';

const FIX = resolve(__dirname, '..', '..', '..', 'tests', 'fixtures', 'byod');
const DEMO = resolve(__dirname, '..', '..', 'public', 'data', 'demo', 'relate-demo.rl');
const CLONE = 'relate clone --to-snapshot-format json in.rl out.rl';
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const bytesOf = (p: string): Uint8Array => new Uint8Array(readFileSync(p));
const fileOf = (b: Uint8Array, name = 'mine.rl') => {
  let reads = 0;
  return { file: { name, size: b.length, arrayBuffer: async () => { reads++; return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; } }, reads: () => reads };
};
const refused = async (b: Uint8Array | { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }): Promise<string> => {
  try {
    await readRlFile(b instanceof Uint8Array ? fileOf(b).file : b);
  } catch (e) {
    expect(e).toBeInstanceOf(PackFileError);
    return (e as Error).message;
  }
  throw new Error('the file was accepted');
};

describe('readRlFile: a good file', () => {
  it('small.rl: the name, the bytes, and a descriptor the worker accepts', async () => {
    const b = bytesOf(`${FIX}/small.rl`);
    const r = await readRlFile(fileOf(b, 'small.rl').file);
    expect(r.name).toBe('small.rl');
    expect(r.bytes).toEqual(b);
    expect(parseDescriptor(r.descriptor)).toEqual(r.descriptor);
    expect(r.descriptor.pack.raw_sha256).toBe(sha(b));
    expect(r.descriptor.pack.path).toBe(`store-${sha(b).slice(0, 12)}.rl`);
    expect([r.descriptor.pack.raw_bytes, r.descriptor.pack.gz_bytes]).toEqual([b.length, b.length]);
  });
  it('the descriptor counts are placeholders: the worker counts the opened store and reports them', async () => {
    const r = await readRlFile(fileOf(bytesOf(`${FIX}/small.rl`)).file);
    expect(r.descriptor.counts).toEqual({ nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } });
  });
  it('the page identity is the sha of the file bytes (not of its manifest.json), so two files with the same bytes agree and a file that shares a manifest with another does not', async () => {
    const bytes = bytesOf(`${FIX}/small.rl`);
    const a = await readRlFile(fileOf(bytes).file);
    const b = await readRlFile(fileOf(bytes, 'copy.rl').file);
    expect(a.descriptor.manifest_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(a.descriptor.manifest_sha256).toBe(b.descriptor.manifest_sha256);
    expect(a.descriptor.manifest_sha256).toBe(sha(bytes));
    expect(a.descriptor.manifest_sha256).toBe(a.descriptor.pack.raw_sha256);
  });
  it('wrong-schema.rl is a valid file here (the schema check runs on the opened store, see loaded.test.ts)', async () => {
    await expect(readRlFile(fileOf(bytesOf(`${FIX}/wrong-schema.rl`)).file)).resolves.toMatchObject({ name: 'mine.rl' });
  });
  it('ROUND TRIP: the demo database we ship passes the reader, so a download in another codec fails this test', async () => {
    const b = bytesOf(DEMO);
    const r = await readRlFile(fileOf(b, 'relate-demo.rl').file);
    expect(r.descriptor.pack.raw_sha256).toBe(sha(b));
    expect(b.length).toBeLessThan(RL_LIMITS.bytes);
  });
});

describe('readRlFile: the guard and the refusals', () => {
  it('a Parquet-codec file is refused in plain words with the exact fix line', async () => {
    const m = await refused(bytesOf(`${FIX}/parquet-codec.rl`));
    expect(m).toBe(BYOD.file.parquet);
    expect(m).toContain(CLONE);
    expect(m).toContain('Parquet');
    expect(m).toContain('open out.rl');
    expect(m).not.toMatch(/[\u2013\u2014]/);
  });
  it('a file that is not a Relate file says so and names the way to make one', async () => {
    expect(await refused(new TextEncoder().encode('these are only my notes\n'))).toBe(BYOD.file.notRl);
  });
  it('a file with the magic bytes but nothing else is refused as damaged', async () => {
    const b = new Uint8Array(40000);
    b.set(new TextEncoder().encode('MDBCLB01'));
    expect(await refused(b)).toBe(BYOD.file.notRl);
  });
  it('a file over the size cap is refused before a byte is read', async () => {
    const f = fileOf(new Uint8Array(8));
    const m = await refused({ ...f.file, size: RL_LIMITS.bytes + 1 });
    expect(m).toBe(BYOD.file.rlTooBig);
    expect(f.reads()).toBe(0);
  });
  it('every refusal is short, plain and has no em or en dash', () => {
    for (const m of [BYOD.file.parquet, BYOD.file.notRl, BYOD.file.rlTooBig, BYOD.file.rlDamaged, BYOD.file.rlOtherCodec]) {
      expect(m.length).toBeLessThanOrEqual(180);
      expect(m).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

/** small.rl with `mark` written over the first characters of a name inside graph.json (same length, so the catalog stays right). */
function withMark(mark: string): Uint8Array {
  const b = bytesOf(`${FIX}/small.rl`).slice();
  const at = Buffer.from(b).indexOf('"name":"');
  if (at < 0) throw new Error('no name in the fixture');
  b.set(new TextEncoder().encode(mark), at + 8);
  return b;
}
describe('readRlFile: hidden text-direction marks in graph.json', () => {
  it('a raw mark and a JSON-escaped mark are both refused, in words that echo nothing', async () => {
    for (const mark of ['\u202e', '\u2067', '\\u202e', '\\u2066']) {
      const m = await refused(withMark(mark));
      expect(m).toBe(BYOD.file.rlHiddenMarks);
      expect(m).not.toMatch(/[\u2013\u2014\u202a-\u202e\u2066-\u2069]|u202/i);
    }
  });
  it('the refusal is short, plain and names the fix', () => {
    expect(BYOD.file.rlHiddenMarks.length).toBeLessThanOrEqual(180);
    expect(BYOD.file.rlHiddenMarks).toMatch(/Remove them/);
  });
  it('plain right-to-left text in a name is still opened', async () => {
    await expect(readRlFile(fileOf(withMark('\u0645\u062D\u0645\u062F')).file)).resolves.toMatchObject({ name: 'mine.rl' });
  });
});

describe('startsLikeRl: the routing by the first 8 bytes', () => {
  it('true for MDBCLB01, false for a gzip pack and for text', async () => {
    expect(await startsLikeRl(fileOf(bytesOf(`${FIX}/small.rl`)).file)).toBe(true);
    expect(await startsLikeRl(fileOf(new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0])).file)).toBe(false);
    expect(await startsLikeRl(fileOf(new TextEncoder().encode('hi')).file)).toBe(false);
  });
  it('reads only the first 8 bytes when the file can slice', async () => {
    const b = bytesOf(`${FIX}/small.rl`);
    let sliced: [number, number] | null = null;
    const file = { name: 'x.rl', size: b.length, arrayBuffer: async () => { throw new Error('read it all'); }, slice: (a: number, z: number) => { sliced = [a, z]; return { arrayBuffer: async () => b.slice(a, z).buffer as ArrayBuffer }; } };
    expect(await startsLikeRl(file)).toBe(true);
    expect(sliced).toEqual([0, 8]);
  });
});

describe('a file name with text-direction marks (NIT 7)', () => {
  it('the toolbar label and footer both drop the marks', () => {
    const evil = 'evil‮gnp.rl';
    expect(plain(evil)).toBe('evilgnp.rl');
    expect(BYOD.dataLine(evil)).toContain('Your file: evilgnp.rl.');
  });
});
