import { RelateDb } from '@relate/relate-wasm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import descriptorFixture from '../../../../contracts/examples/tab_store/descriptor.json';
import golden from '../../../../contracts/golden/cypher_gate_vectors.json';
import refusals from '../../../../contracts/golden/cypher_read_only_vectors.json';
import { gate } from './cypherGate';
import { runCapped } from './exec';
import { startEngine } from './nodeEngine.testutil';
import { cacheKey, LIMITS, parseDescriptor, type FromWorker } from './protocol';
import { createCore, LOAD_TEXTS } from './worker';

const MATCH = "MATCH (c:Company {id: 'c:ReadOnlyFixture'})";
const READ = 'MATCH (c:Company) RETURN count(c) AS k';
const WRITE = `${MATCH} SET c.name = 'fixture' RETURN c.id AS id`;
const longWrite = (length: number): string => WRITE + ' '.repeat(length - WRITE.length);

interface Vector { name: string; text: string; code: string; wireTooLong?: boolean }

const vectors: Vector[] = [
  ...refusals,
  {
    name: 'write following a 33-level predicate',
    text: `${MATCH} WHERE ${'('.repeat(33)}c.id IS NOT NULL${')'.repeat(33)} SET c.name = 'fixture' RETURN c.id AS id`,
    code: 'gate_depth',
  },
  {
    name: 'write following 96 nested function arguments',
    text: `${MATCH} WHERE ${'toLower('.repeat(96)}c.name${')'.repeat(96)} = 'fixture' REMOVE c.name RETURN c.id AS id`,
    code: 'gate_depth',
  },
  {
    name: 'write following 96 nested NOT operators',
    text: `${MATCH} WHERE ${'NOT '.repeat(96)}c.name IS NULL DELETE c`,
    code: 'gate_depth',
  },
  { name: 'write at the 2,000-character gate limit', text: longWrite(2000), code: 'gate_parse' },
  { name: 'write one character over the gate limit', text: longWrite(2001), code: 'gate_too_long' },
  { name: 'write at the 4,000-character worker limit', text: longWrite(4000), code: 'gate_too_long' },
  { name: 'write one character over the worker limit', text: longWrite(4001), code: 'gate_too_long', wireTooLong: true },
];

const counts = {
  nodes: { Company: 0, Entity: 0, Person: 0 },
  rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 },
};
const desc = parseDescriptor({ ...descriptorFixture, counts });
const buildId = 'ReadOnlyTest';
const key = cacheKey(desc.dataset, desc.pack.raw_sha256, buildId, 'a');
const origin = 'https://veil.test';
const execute = vi.fn<(text: string, params: string | null) => string>();
const out: FromWorker[] = [];
let nextId = 1;

const core = createCore({
  post: (msg) => out.push(msg),
  startWasm: async () => { startEngine(); },
  relate: {
    // Node has no browser OPFS. Only the storage adapter is substituted.
    RelateDb: Object.assign(RelateDb.bind(null, true), {
      async open(uri: string, readOnly?: boolean | null) {
        expect(uri).toBe(`opfs://${key}`);
        expect(readOnly).toBe(true);
        const db = new RelateDb(true);
        execute.mockImplementation((text, params) => db.execute(text, params));
        return { execute, free: () => db.free() };
      },
    }),
  },
  opfs: {
    list: async () => [key],
    remove: async () => { throw new Error('unexpected cache removal'); },
    readMarker: async (name) => name === key ? { raw_sha256: desc.pack.raw_sha256, counts, built_ms: 0 } : null,
    writeMarker: async () => { throw new Error('unexpected cache write'); },
    estimateFree: async () => null,
    writeStore: async () => { throw new Error('unexpected store write'); },
  },
  sleep: async () => { throw new Error('unexpected retry'); },
  fetchBytes: async () => { throw new Error('unexpected fetch'); },
  buildId,
  origin,
  texts: LOAD_TEXTS,
  hasWebAssembly: true,
  now: () => performance.now(),
});

async function free(text: string): Promise<FromWorker | undefined> {
  const id = nextId++;
  await core.onMessage({ v: 1, id, op: 'query', kind: 'free', text, params: {} });
  const result = out.at(-1);
  expect(result?.id).toBe(id);
  return result;
}

describe('the read-only Cypher refusal vectors', () => {
  beforeAll(async () => {
    await core.onMessage({ v: 1, id: 0, op: 'init', dataset: desc.dataset, base: `${origin}/`, descriptor: desc, cache: 'auto' });
    expect(out.at(-1)).toMatchObject({ op: 'ready', store: { mode: 'ro_cached' } });
    execute.mockClear();
    expect(await free(READ)).toMatchObject({ op: 'rows', rows: [{ k: 0 }] });
    expect(execute).toHaveBeenCalledExactlyOnceWith(`${READ} LIMIT 201`, '{}');
  });

  afterAll(async () => {
    await core.onMessage({ v: 1, id: nextId++, op: 'close' });
  });

  it('contains at least 60 distinct texts absent from the existing gate vectors', () => {
    const existing = new Set([...golden.accept, ...golden.refuse, ...golden.params].map(({ text }) => text));
    expect(vectors.length).toBeGreaterThanOrEqual(60);
    expect(new Set(vectors.map(({ name }) => name)).size).toBe(vectors.length);
    expect(new Set(vectors.map(({ text }) => text)).size).toBe(vectors.length);
    expect(vectors.filter(({ text }) => existing.has(text))).toEqual([]);
  });

  it.each(vectors)('$name', async ({ text, code, wireTooLong }) => {
    execute.mockClear();
    const parsed = gate(text);
    const result = await free(text);
    expect(parsed).toMatchObject({ ok: false, code });
    expect(result).toMatchObject(
      wireTooLong ? { op: 'error', code: 'bad_params', refusal: null } : { op: 'error', code: 'refused', refusal: code },
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('also refuses visitor text on the fixed-query path before executing it', async () => {
    execute.mockClear();
    const id = nextId++;
    await core.onMessage({ v: 1, id, op: 'query', kind: 'fixed', text: WRITE, params: {} });
    expect(out.at(-1)).toMatchObject({ id, op: 'error', code: 'refused', refusal: 'not_fixed' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('still runs an ordinary read after the refusals', async () => {
    expect(await free(READ)).toMatchObject({ op: 'rows', rows: [{ k: 0 }] });
  });
});

describe('Relate WASM read-only enforcement', () => {
  it.each([
    "CREATE (:Company {id: 'c:ReadOnlyCreated'})",
    "MERGE (:Company {id: 'c:ReadOnlyMerged'})",
  ])('rejects %s and maps the engine error to a refusal', (text) => {
    startEngine();
    const db = new RelateDb(true);
    try {
      expect(JSON.parse(db.execute(text, null))).toMatchObject({
        error: expect.stringContaining('WriteOnReadOnlyAccessDatabase'),
      });
      const caps = { maxBytes: LIMITS.freeMaxBytes, maxRows: LIMITS.freeMaxRows };
      expect(() => runCapped(db, text, null, caps)).toThrowError(
        expect.objectContaining({ code: 'refused', refusal: 'write_on_read_only' }),
      );
      expect(runCapped(db, READ, null, caps).rows).toEqual([{ k: 0 }]);
    } finally {
      db.free();
    }
  });
});
