// B0-7 (AI-BRAIN-B0.md): behind the gate a write must never run. If one ever did reach a read-only store, the engine answers with the envelope error
// `WriteOnReadOnlyAccessDatabase`. That error gets its own refusal code, so it is logged as a gate escape and is never shown as an ordinary engine error.
import { describe, expect, it } from 'vitest';
import { execOne, runCapped, type DbLike } from './exec';

const ENGINE_WORDS = 'semantic error: WriteOnReadOnlyAccessDatabase: No write operations are allowed on this database. The database is in read-only mode on this Neo4j instance.';
const envelope = (error: string | null, rows: unknown[] = []): string => JSON.stringify({ columns: rows.length ? ['id'] : [], rows, error, elapsed_ms: 0.4, plan: null, stats: null, notifications: [] });
const fake = (raw: string): DbLike => ({ execute: () => raw });

describe('a write that reaches a read-only handle (B0-7)', () => {
  it('is refused write_on_read_only, not engine_error', () => {
    expect(() => execOne(fake(envelope(ENGINE_WORDS)), 'MATCH (n:Company) SET n.x = 1', null, 1 << 20)).toThrowError(
      expect.objectContaining({ code: 'refused', refusal: 'write_on_read_only' }),
    );
    expect(() => runCapped(fake(envelope(ENGINE_WORDS)), 'CREATE (:Z)', {}, { maxBytes: 1 << 20, maxRows: 200 })).toThrowError(
      expect.objectContaining({ code: 'refused', refusal: 'write_on_read_only' }),
    );
  });
  it('any other engine error stays engine_error, and a read still returns its rows', () => {
    expect(() => execOne(fake(envelope('semantic error: Variable `x` not defined')), 'MATCH (n:Company) RETURN x', null, 1 << 20)).toThrowError(
      expect.objectContaining({ code: 'engine_error', refusal: null }),
    );
    expect(runCapped(fake(envelope(null, [{ id: 'c:A' }])), 'MATCH (n:Company) RETURN n.id AS id', null, { maxBytes: 1 << 20, maxRows: 200 }).rows).toEqual([{ id: 'c:A' }]);
  });
});
