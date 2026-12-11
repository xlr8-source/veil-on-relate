// loader.ts: the pack reader, the schema checker, the sha and gzip helpers, the store build and the counts, on the real engine in node.
import Ajv2020 from 'ajv/dist/2020';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tabSchema from '../../../../contracts/tab_store.schema.json';
import type { JsonObject } from '../../contracts/common';
import { execOne, type Envelope } from './exec';
import {
  SUPPORTED_KEYWORDS, buildStore, check, countLines, countsOf, gunzipIfNeeded, packLines, readPack, sameCounts, schemaStatements, sha256Hex, sha256Plain,
} from './loader';
import { REPO, loadTexts, memoryDb, projectSnapshot, sortedJson } from './nodeEngine.testutil';
import { NODE_LABELS, REL_TYPES, type PackLine } from './protocol';
import { RelateTabError } from './runner';

const EX = join(REPO, 'contracts', 'examples', 'tab_store');
const tinyRaw = readFileSync(join(EX, 'pack-tiny.jsonl'), 'utf-8');
const descriptor = JSON.parse(readFileSync(join(EX, 'descriptor.json'), 'utf-8')) as { pack: { raw_sha256: string; raw_bytes: number; gz_bytes: number; path: string }; counts: ReturnType<typeof countLines> };
const thrown = (f: () => unknown): RelateTabError => {
  try { f(); } catch (e) { return e as RelateTabError; }
  throw new Error('did not throw');
};
const badPack = (raw: string): RelateTabError => thrown(() => [...packLines(raw)]);

describe('packLines', () => {
  it('accepts contracts/examples/tab_store/pack-tiny.jsonl: 87 lines, loader order, a final Meta line', () => {
    const lines = [...packLines(tinyRaw)];
    expect(lines.length).toBe(87);
    expect(lines.at(-1)![0]).toBe('Meta');
    expect(lines[0]![0]).toBe('Company');
    expect(countLines(lines)).toEqual(descriptor.counts);
  });
  it('the test projection of snapshots/tiny is byte for byte that example file', () => {
    const p = projectSnapshot('tiny');
    expect(p.raw).toBe(tinyRaw);
    expect(p.rawSha256).toBe(descriptor.pack.raw_sha256);
    expect(p.raw.length).toBe(descriptor.pack.raw_bytes);
  });
  const badFiles = readdirSync(EX).filter((f) => f.startsWith('bad-pack-'));
  it('there are six bad pack examples', () => expect(badFiles.length).toBe(6));
  for (const f of badFiles) {
    it(`${f} gives bad_pack`, () => {
      const ex = JSON.parse(readFileSync(join(EX, f), 'utf-8')) as { data: unknown };
      const e = badPack(`${JSON.stringify(ex.data)}\n`);
      expect(e).toBeInstanceOf(RelateTabError);
      expect(e.code).toBe('bad_pack');
      expect(e.message.length).toBeLessThanOrEqual(300);
    });
  }
  it('is lazy: a bad line far down is reported only when reached, and the lines before it come out first', () => {
    const g = packLines(`${tinyRaw.split('\n').slice(0, 2).join('\n')}\n["Nope",{}]\n`);
    expect(g.next().value![0]).toBe('Company');
    expect(g.next().value![0]).toBe('Company');
    expect(() => g.next()).toThrow(/label/);
  });
  const lines = tinyRaw.split('\n').filter(Boolean);
  const company = lines[0]!;
  const meta = lines.at(-1)!;
  it.each([
    ['empty text', ''],
    ['no final line feed', tinyRaw.slice(0, -1)],
    ['an empty line', `${company}\n\n${lines.slice(1).join('\n')}\n`],
    ['not JSON', `${company}\n{oops\n${meta}\n`],
    ['not a pair', `["Company"]\n${meta}\n`],
    ['a three part line', `["Company",{},1]\n${meta}\n`],
    ['a label that is not a string', `[1,{}]\n${meta}\n`],
    ['a row that is not an object', `["Company",[]]\n${meta}\n`],
    ['no Meta line', `${lines.slice(0, -1).join('\n')}\n`],
    ['two Meta lines', `${tinyRaw}${meta}\n`],
    ['Meta not last', `${meta}\n${lines.slice(0, -1).join('\n')}\n`],
    ['nodes after relationships', `${lines.slice(-8, -1).join('\n')}\n${company}\n${meta}\n`],
    ['a wrong type', `${company.replace('"exempt":false', '"exempt":"no"')}\n${meta}\n`],
    ['a missing required key', `${company.replace('"exempt":false,', '')}\n${meta}\n`],
    ['a bad id prefix', `${company.replace('"c:ZZ000101"', '"x:ZZ000101"')}\n${meta}\n`],
    ['a float where a count is whole', `${lines.find((l) => l.startsWith('["CONTROLS"'))!.replace('"strength":', '"strength":1.5,"x":')}\n${meta}\n`],
  ])('bad_pack: %s', (_n, raw) => {
    expect(badPack(raw).code).toBe('bad_pack');
  });
  it('the error names the line', () => {
    expect(badPack(`${company}\n["Nope",{}]\n`).message).toMatch(/line 2/);
  });
});

describe('the checker covers the schema', () => {
  it('every keyword in every Row definition is one the checker knows', () => {
    const seen = new Set<string>();
    const walk = (x: unknown, inProps = false): void => {
      if (Array.isArray(x)) x.forEach((v) => walk(v));
      else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (!inProps) seen.add(k); walk(v, k === 'properties' && !inProps); }
    };
    for (const k of Object.keys(tabSchema.$defs).filter((d) => d.endsWith('Row'))) walk((tabSchema.$defs as Record<string, unknown>)[k]);
    for (const k of seen) expect(SUPPORTED_KEYWORDS.has(k), k).toBe(true);
  });
  it('an unknown keyword or type fails closed', () => {
    expect(check({ type: 'string', format: 'email' }, 'a', 'x')).toMatch(/does not know/);
    expect(check({ type: 'date' }, 'a', 'x')).toMatch(/does not know/);
  });
  it('agrees with ajv on every projected tiny line and on one thousand mutated lines', () => {
    const ajv = new Ajv2020({ strict: false, allErrors: false });
    ajv.addSchema(tabSchema as object);
    const validate = ajv.getSchema(`${(tabSchema as { $id: string }).$id}#/$defs/PackLine`)!;
    const tiny = [...packLines(tinyRaw)];
    for (const l of tiny) expect(validate(l)).toBe(true);
    let n = 0;
    let rejected = 0;
    const mutate = (l: PackLine, i: number): unknown => {
      const row: JsonObject = { ...l[1] };
      const keys = Object.keys(row);
      const k = keys[i % keys.length]!;
      switch (i % 5) {
        case 0: delete row[k]; break;
        case 1: row[`${k}_x`] = 1; break;
        case 2: row[k] = 1.5; break;
        case 3: row[k] = 'k:aaaaaaaaaaaaaaaaaaaaaaaaaa'; break;
        default: row[k] = null;
      }
      return [l[0], row];
    };
    for (let i = 0; n < 1000; i++, n++) {
      const m = mutate(tiny[i % tiny.length]!, i);
      const ok = validate(m) as boolean;
      const label = (m as [string, JsonObject])[0];
      const problem = check((tabSchema.$defs as unknown as Record<string, Record<string, unknown>>)[`${label}Row`]!, (m as [string, JsonObject])[1], 'row');
      expect(problem === null, `${JSON.stringify(m).slice(0, 80)}`).toBe(ok);
      if (!ok) rejected++;
    }
    expect(rejected).toBeGreaterThan(500);
  });
});

describe('sha256 and gzip', () => {
  const sizes = [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 4097];
  it('the plain JS sha-256 equals node crypto at every padding edge', () => {
    for (const n of sizes) {
      const data = Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7) & 255);
      expect(sha256Plain(data), `${n} bytes`).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });
  it('sha256Hex uses crypto.subtle when there is one, and the plain code when there is not (not a secure context)', async () => {
    const data = new TextEncoder().encode('veil');
    const want = createHash('sha256').update(data).digest('hex');
    expect(await sha256Hex(data)).toBe(want);
    vi.stubGlobal('crypto', {});
    expect(await sha256Hex(data)).toBe(want);
    vi.unstubAllGlobals();
  });
  afterEach(() => vi.unstubAllGlobals());
  it('gunzipIfNeeded inflates gzip, leaves raw bytes, and refuses broken gzip', async () => {
    const raw = new TextEncoder().encode(tinyRaw);
    expect(await gunzipIfNeeded(new Uint8Array(gzipSync(raw)))).toEqual(raw);
    expect(await gunzipIfNeeded(raw)).toEqual(raw);
    const broken = new Uint8Array(gzipSync(raw));
    broken.fill(7, 20, 60);
    await expect(gunzipIfNeeded(broken)).rejects.toMatchObject({ code: 'bad_pack' });
  });
  it('readPack checks size and sha over the RAW bytes, with gzip or without', async () => {
    const raw = new TextEncoder().encode(tinyRaw);
    expect(await readPack(new Uint8Array(gzipSync(raw)), descriptor)).toBe(tinyRaw);
    expect(await readPack(raw, descriptor)).toBe(tinyRaw);
    const flipped = raw.slice();
    flipped[100] = flipped[100]! ^ 1;
    await expect(readPack(flipped, descriptor)).rejects.toMatchObject({ code: 'bad_pack', message: expect.stringMatching(/checksum/) });
    await expect(readPack(raw.slice(0, -5), descriptor)).rejects.toMatchObject({ code: 'bad_pack', message: expect.stringMatching(/size/) });
  });
  it('gunzipIfNeeded stops reading as soon as the inflated size passes the cap, and says bad_pack', async () => {
    const big = new Uint8Array(8 * 1024 * 1024).fill(97);
    const gz = new Uint8Array(gzipSync(big));
    expect(gz.length).toBeLessThan(100_000);
    await expect(gunzipIfNeeded(gz, 1000)).rejects.toMatchObject({ code: 'bad_pack', message: expect.stringMatching(/larger/) });
    expect((await gunzipIfNeeded(gz, big.length)).length).toBe(big.length);
    const d = { pack: { ...descriptor.pack, raw_bytes: 1000 } };
    await expect(readPack(gz, d)).rejects.toMatchObject({ code: 'bad_pack', message: expect.stringMatching(/larger/) });
  });
  it('readPack refuses bytes that are not UTF-8', async () => {
    const raw = Uint8Array.from([0xff, 0xfe, 0x0a]);
    const d = { pack: { ...descriptor.pack, raw_bytes: 3, raw_sha256: createHash('sha256').update(raw).digest('hex') } };
    await expect(readPack(raw, d)).rejects.toMatchObject({ code: 'bad_pack', message: expect.stringMatching(/UTF-8/) });
  });
});

describe('schemaStatements', () => {
  it('reads the two phases of cypher/schema.cypher in file order', () => {
    const t = loadTexts().schema;
    expect(schemaStatements(t, 'before_load').map((s) => s.split(' FOR')[0])).toEqual([
      'CREATE INDEX company_id', 'CREATE INDEX entity_id', 'CREATE INDEX person_id', 'CREATE INDEX company_number',
    ]);
    expect(schemaStatements(t, 'after_load').length).toBe(2);
    expect(schemaStatements(t, 'nothing')).toEqual([]);
  });
});

describe('buildStore on the tiny pack', () => {
  const texts = loadTexts();
  const lines = [...packLines(tinyRaw)];
  const exec = (db: ReturnType<typeof memoryDb>) => (t: string, p: JsonObject | null): Envelope => execOne(db, t, p, 1 << 28).env;

  it('builds a store with the manifest counts, the Meta row and the right labels', () => {
    const db = memoryDb();
    const phases: string[] = [];
    const r = buildStore(exec(db), lines, texts, (p, d, t) => { if (!phases.includes(p)) phases.push(p); expect(d).toBeLessThanOrEqual(t); });
    expect(phases).toEqual(['index', 'nodes', 'rels']);
    expect(Object.keys(r.ms).sort()).toEqual(['index', 'meta', 'nodes', 'rels', 'total']);
    const counts = countsOf(exec(db));
    expect(counts).toEqual(descriptor.counts);
    expect(sameCounts(counts, descriptor.counts)).toBe(true);
    const e = exec(db);
    expect(e('MATCH (m:Meta) RETURN m.snapshot_name AS n, m.relate_version AS v, m.manifest_sha256 AS s', null).rows).toEqual([
      { n: 'tiny', v: '1.0.1', s: '823dbc0c88d29bcf9ce63e2aea504392fc07d157cfb76efc65f3840865213cb1' },
    ]);
    expect(e('MATCH (n:Named) RETURN count(n) AS k', null).rows).toEqual([{ k: 39 }]);
    expect(e('MATCH (c:Company) WHERE c.tri IS NOT NULL RETURN count(c) AS k', null).rows).toEqual([{ k: 34 }]);
    db.free();
  });
  it('the indexes exist: id lookups and full text answer', () => {
    const db = memoryDb();
    buildStore(exec(db), lines, texts, () => {});
    const e = exec(db);
    expect(e('MATCH (c:Company {id: $id}) RETURN c.name AS n', { id: 'c:ZZ000102' }).rows).toEqual([{ n: 'Alder Holdings Ltd' }]);
    expect(e('MATCH (n:Named) SEARCH n IN (FULLTEXT INDEX named_name FOR $q LIMIT 10) SCORE AS s RETURN n.id AS id ORDER BY s DESC, id', { q: 'alder' }).rows.length).toBeGreaterThan(0);
    expect(e('MATCH (n:Named) SEARCH n IN (VECTOR INDEX named_tri FOR $v LIMIT 3) SCORE AS s RETURN n.id AS id', { v: (e('MATCH (c:Company {id: $id}) RETURN c.tri AS v', { id: 'c:ZZ000102' }).rows[0] as { v: { values: number[] } }).v.values }).rows.length).toBe(3);
    db.free();
  });
  it('a bad line in a lazy source throws bad_pack before any statement runs: nothing is half built', () => {
    const calls: string[] = [];
    function* broken(): Generator<PackLine> {
      yield* lines.slice(0, 10);
      throw new RelateTabError('bad_pack', null, 'Pack line 11 is bad.');
    }
    const e = thrown(() => buildStore((t) => { calls.push(t); return { columns: [], rows: [], error: null, elapsed_ms: 0, plan: null, stats: null, notifications: [] }; }, broken(), texts, () => {}));
    expect(e.code).toBe('bad_pack');
    expect(calls).toEqual([]);
  });
  it('a pack with no Meta line is bad_pack and runs nothing', () => {
    let called = 0;
    const e = thrown(() => buildStore(() => { called++; throw new Error('x'); }, lines.slice(0, -1), texts, () => {}));
    expect(e.code).toBe('bad_pack');
    expect(called).toBe(0);
  });
  it('an engine error stops the build as build_failed; a trap or out_of_memory passes through unchanged', () => {
    let n = 0;
    const failing = (code: 'engine_error' | 'trap'): ((t: string) => Envelope) => () => {
      if (++n === 7) throw new RelateTabError(code, null, 'x');
      return { columns: [], rows: [], error: null, elapsed_ms: 0, plan: null, stats: null, notifications: [] };
    };
    expect(thrown(() => buildStore(failing('engine_error'), lines, texts, () => {})).code).toBe('build_failed');
    n = 0;
    expect(thrown(() => buildStore(failing('trap'), lines, texts, () => {})).code).toBe('trap');
    n = 0;
    expect(thrown(() => buildStore(() => { throw new Error('plain'); }, lines, texts, () => {})).code).toBe('build_failed');
  });
  it('a relationship whose source has no known label prefix is bad_pack', () => {
    const odd: PackLine[] = lines.map((l) => (l[0] === 'CONTROLS' ? ([l[0], { ...l[1], src: 'z:1' }] as PackLine) : l));
    expect(thrown(() => buildStore(() => ({ columns: [], rows: [], error: null, elapsed_ms: 0, plan: null, stats: null, notifications: [] }), odd, texts, () => {})).code).toBe('bad_pack');
  });
  it('batches of 1000: a pack bigger than one batch loads every row', () => {
    const db = memoryDb();
    const many: PackLine[] = Array.from({ length: 2500 }, (_, i) => ['Person', { id: `p:B${i}`, display: `Person ${i}`, kind: 'individual' }] as PackLine);
    const calls: number[] = [];
    buildStore((t, p) => { if (t.includes('(:Person')) calls.push((p!.rows as unknown[]).length); return exec(db)(t, p); }, [...many, ['Meta', lines.at(-1)![1]]], texts, () => {});
    expect(calls).toEqual([1000, 1000, 500]);
    expect(exec(db)('MATCH (p:Person) RETURN count(p) AS k', null).rows).toEqual([{ k: 2500 }]);
    db.free();
  });
  it('countsOf counts 0 for a type with no rows and ignores Meta', () => {
    const db = memoryDb();
    const e = exec(db);
    for (const s of schemaStatements(texts.schema, 'before_load')) e(s, null);
    expect(countsOf(e)).toEqual({ nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } });
    db.free();
  });
  it('the pack file is deterministic text: sortedJson of the projection equals the file', () => {
    expect(lines.map((l) => `${sortedJson(l)}\n`).join('')).toBe(tinyRaw);
    expect(NODE_LABELS.length + REL_TYPES.length).toBe(6);
  });
});
