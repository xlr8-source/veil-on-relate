// @vitest-environment node
// Reading a picked pack file in the tab (17c): the caps, the gzip check, the shared schema check, the descriptor built from the bytes.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { TAB_DROP } from '../core/relate/pack.mjs';
import { parseDescriptor } from '../core/relate/protocol';
import { projectSnapshot } from '../core/relate/nodeEngine.testutil';
import demoHealth from '../fixtures/health_demo.json';
import { PackFileError, readPackFile } from './readPack';
import { PACK_LIMITS, SCHEMA_WORDS } from './schemaCheck.mjs';
import { BYOD } from './strings';

const tiny = projectSnapshot('tiny');
const sha = (b: string | Uint8Array): string => createHash('sha256').update(b).digest('hex');
const fileOf = (bytes: Uint8Array | string, name = 'mine.jsonl.gz') => {
  const b = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let read = 0;
  return { file: { name, size: b.length, arrayBuffer: async () => { read++; return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; } }, reads: () => read };
};
const packOf = (text: string): Uint8Array => new Uint8Array(gzipSync(Buffer.from(text, 'utf-8'), { level: 9 }));
const linesOf = (edit: (l: [string, Record<string, unknown>][]) => [string, Record<string, unknown>][]): string =>
  edit(tiny.lines.map(([l, r]) => [l, { ...r }] as [string, Record<string, unknown>])).map((l) => `${JSON.stringify(l)}\n`).join('');
const refused = async (bytes: Uint8Array | string): Promise<string> => {
  try {
    await readPackFile(fileOf(bytes).file);
  } catch (e) {
    expect(e).toBeInstanceOf(PackFileError);
    return (e as Error).message;
  }
  throw new Error('the file was accepted');
};

describe('a good pack', () => {
  it('gives a descriptor the worker accepts, with the figures of the file and a key from its bytes', async () => {
    const gz = packOf(tiny.raw);
    const { descriptor, bytes, name } = await readPackFile(fileOf(gz, 'small.jsonl.gz').file);
    expect(name).toBe('small.jsonl.gz');
    expect(bytes).toEqual(gz);
    expect(parseDescriptor(descriptor)).toEqual(descriptor);
    expect(descriptor.counts).toEqual(tiny.counts);
    expect(descriptor.pack).toEqual({ path: `store-${sha(tiny.raw).slice(0, 12)}.jsonl.gz`, raw_sha256: sha(tiny.raw), raw_bytes: Buffer.byteLength(tiny.raw), gz_bytes: gz.length });
    expect(descriptor).toMatchObject({ dataset: 'demo', manifest_sha256: sha(tiny.raw), format: 'ubograph-tab-store/1' });   // the page identity is the file's own bytes (R3-FIX-1203)
  });
  it('the page identity is the sha of the file bytes, never the manifest sha the file claims in its Meta line (a copy of the demo with one row changed is not the demo)', async () => {
    const demoSha = demoHealth.store.sha;
    const edited = linesOf((l) => l.map(([label, r]) => { if (label === 'Meta') r.manifest_sha256 = demoSha; if (label === 'Company' && r.name) r.name = `${String(r.name)} (edited)`; return [label, r]; }));
    const { descriptor } = await readPackFile(fileOf(packOf(edited)).file);
    expect(descriptor.manifest_sha256).toBe(sha(edited));
    expect(descriptor.manifest_sha256).not.toBe(demoSha);
    expect(descriptor.manifest_sha256).toBe(descriptor.pack.raw_sha256);
  });
  it('the key comes from the bytes, never from the file name: the same bytes give the same key, whatever the name', async () => {
    const gz = packOf(tiny.raw);
    const a = await readPackFile(fileOf(gz, 'one.jsonl.gz').file);
    const b = await readPackFile(fileOf(gz, `store-${'0'.repeat(12)}.jsonl.gz`).file);
    expect(b.descriptor.pack.path).toBe(a.descriptor.pack.path);
    expect(b.descriptor.pack.path).not.toContain('000000000000');
  });
  it('another file gives another key', async () => {
    const other = tiny.raw.replace(/"snapshot_name":"[^"]*"/, '"snapshot_name":"other"');
    const a = await readPackFile(fileOf(packOf(tiny.raw)).file);
    const b = await readPackFile(fileOf(packOf(other)).file);
    expect(b.descriptor.pack.path).not.toBe(a.descriptor.pack.path);
  });
  it('the dropped list is the demo one (the pack builder own table)', async () => {
    const { descriptor } = await readPackFile(fileOf(packOf(tiny.raw)).file);
    expect(descriptor.dropped).toEqual(Object.fromEntries(Object.entries(TAB_DROP).map(([k, v]) => [k, [...v]])));
  });
  it('page markup in a value is only data: it is read, never run', async () => {
    const text = tiny.raw.replace(/"snapshot_name":"[^"]*"/, '"snapshot_name":"<img src=x onerror=alert(1)>"');
    const { descriptor } = await readPackFile(fileOf(packOf(text)).file);
    expect(descriptor.counts).toEqual(tiny.counts);
  });
});

describe('a file that is refused (plain words, no stack)', () => {
  it('over the size cap: refused by its size before any byte is read', async () => {
    const f = fileOf(new Uint8Array(10));
    const big = { ...f.file, size: PACK_LIMITS.gzBytes + 1 };
    await expect(readPackFile(big)).rejects.toThrow(BYOD.file.tooBig);
    expect(f.reads()).toBe(0);
  });
  it('over the size cap in its real bytes although it said less', async () => {
    const f = fileOf(new Uint8Array(PACK_LIMITS.gzBytes + 1));
    await expect(readPackFile({ ...f.file, size: 10 })).rejects.toThrow(BYOD.file.tooBig);
  });
  it('a decompression bomb: a few KB that unpack to over the raw cap', async () => {
    const bomb = new Uint8Array(gzipSync(Buffer.alloc(PACK_LIMITS.rawBytes + 1024 * 1024, 0x20), { level: 9 }));
    expect(bomb.length).toBeLessThan(PACK_LIMITS.gzBytes);
    expect(await refused(bomb)).toBe(BYOD.file.bomb);
  });
  it('not gzip: plain text lines, a picture, nothing at all, a wrong method byte', async () => {
    for (const bytes of [tiny.raw, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), new Uint8Array(0), new Uint8Array([0x1f, 0x8b, 0x07, 0, 0, 0, 0, 0, 0, 3])]) {
      expect(await refused(bytes)).toBe(BYOD.file.notPack);
    }
  });
  it('gzip with a broken body', async () => {
    const gz = packOf(tiny.raw);
    expect(await refused(gz.slice(0, Math.floor(gz.length / 2)))).toBe(BYOD.file.notText);
  });
  it('not UTF-8 text', async () => {
    expect(await refused(new Uint8Array(gzipSync(Buffer.from([0xff, 0xfe, 0xfd, 0x0a]))))).toBe(BYOD.file.notText);
  });
  it('text that is not pack lines names the line', async () => {
    expect(await refused(packOf('hello\n'))).toBe(BYOD.file.notLines(1));
    expect(await refused(packOf('["Company", {}]\n{"a": 1}\n'))).toBe(BYOD.file.notLines(2));
    expect(await refused(packOf(''))).toBe(BYOD.file.notLines(1));
    expect(await refused(packOf(tiny.raw.trimEnd()))).toBe(BYOD.file.notLines(tiny.lines.length));
  });
  it('a pack with another schema gets the shared sentences, the same as make pack prints', async () => {
    const noName = linesOf((l) => l.map(([label, r]) => { if (label === 'Company') delete r.name; return [label, r]; }));
    expect(await refused(packOf(noName))).toBe(SCHEMA_WORDS.noProperty('Company', 'nodes', 'name'));
    const things = '["Thing", {"id": "t:1"}]\n';
    const msg = await refused(packOf(things));
    expect(msg).toContain(SCHEMA_WORDS.noNodes('Company'));
    expect(msg).toContain(SCHEMA_WORDS.noLinks('CONTROLS'));
    expect(msg).not.toMatch(/Error|\bat \w+ \(|stack/);
  });
  it('the right keys but a row the contract does not allow (a stray key) is refused plainly', async () => {
    const stray = linesOf((l) => l.map(([label, r]) => { if (label === 'Person') r.tri = [1]; return [label, r]; }));
    const msg = await refused(packOf(stray));
    expect(msg.startsWith('That is not a valid pack file.')).toBe(true);
    expect(msg.length).toBeLessThan(300);
  });
  it('a Meta line without a valid date or checksum', async () => {
    for (const [key, value] of [['built_at', 'yesterday'], ['manifest_sha256', 'abc']] as const) {
      const edited = linesOf((l) => l.map(([label, r]) => { if (label === 'Meta') r[key] = value; return [label, r]; }));
      expect((await refused(packOf(edited))).startsWith('That is not a valid pack file.')).toBe(true);
    }
  });
});
