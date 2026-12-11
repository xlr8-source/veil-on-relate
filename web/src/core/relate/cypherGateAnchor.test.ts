// Rule L1 (D-42) of the tier 2 Cypher gate: the anchor (first node) of every pattern carries an allowed label or is a variable bound before.
// An unlabelled (n) matches every label, Meta included; an unlabelled TARGET reached through an allowed link type stays allowed, because the
// data precondition below holds on the demo pack: every CONTROLS and OFFICER_OF endpoint is a Company, Person or Entity.
// The rows are the "L1 ..." golden vectors; cypherGate.test.ts checks them as vectors, this file runs them on the real relate-wasm engine
// holding the demo pack (the same build the worker does, tabEngine.testutil demoStore).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import vectorsJson from '../../../../contracts/golden/cypher_gate_vectors.json';
import { demoStore } from '../../relate/tabEngine.testutil';
import { LABELS, TYPES, gate } from './cypherGate';
import { execOne, type DbLike } from './exec';

vi.setConfig({ testTimeout: 120_000 });

interface Row { name: string; text: string; code?: string; words?: string }
const V = vectorsJson as unknown as { accept: Row[]; refuse: Row[] };
const l1 = (rows: Row[]): [string, Row][] => rows.filter((r) => r.name.startsWith('L1 ')).map((r) => [r.name, r]);
const allowed = (l: string): boolean => (LABELS as readonly string[]).includes(l);

let db: DbLike;
const rows = (text: string): Record<string, unknown>[] => {
  const env = execOne(db, text, null, 64 * 1024 * 1024).env;
  expect(env.error, text).toBeNull();
  return env.rows;
};
beforeAll(async () => { db = (await demoStore()).db; }, 120_000);

describe('L1: the anchor of every pattern has an allowed label or is a variable bound before (gate_label)', () => {
  it('the L1 vectors are there: 9 refused, 6 accepted', () => {
    expect([l1(V.refuse).length, l1(V.accept).length]).toEqual([9, 6]);
  });
  it.each(l1(V.refuse))('refused: %s', (_n, v) => {
    const r = gate(v.text);
    expect(r).toMatchObject({ ok: false, code: 'gate_label' });
    expect((r as { message: string }).message).toContain(v.words);
  });
  it.each(l1(V.accept))('accepted, and its print runs on the demo pack: %s', (_n, v) => {
    const r = gate(v.text);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, canonical: v.text });
    expect(rows((r as { run: string }).run).length).toBeGreaterThan(0);
  });
  it('why: without the gate, the unlabelled scan really reads the Meta node on the demo pack', () => {
    expect(rows('MATCH (n) RETURN labels(n) AS l').some((r) => (r.l as string[]).includes('Meta'))).toBe(true);
  });
});

describe('data precondition on the demo pack: an unlabelled target reached through an allowed link is never Meta', () => {
  it('(a) the pack holds the allow-listed labels, Meta, and Named (a second label only on Company and Entity); only Meta lacks an allowed label', () => {
    expect(rows('MATCH (n) UNWIND labels(n) AS l RETURN DISTINCT l ORDER BY l').map((r) => r.l)).toEqual([...LABELS, 'Meta', 'Named'].sort());
    expect(rows(`MATCH (n) WHERE NOT (${LABELS.map((l) => `n:${l}`).join(' OR ')}) RETURN labels(n) AS l`)).toEqual([{ l: ['Meta'] }]);
    expect(rows('MATCH (n:Named) WHERE NOT (n:Company OR n:Entity) RETURN count(n) AS k')).toEqual([{ k: 0 }]);
  });
  it('(b) every CONTROLS and OFFICER_OF endpoint has an allowed label (a plain count)', () => {
    const labelled = (v: string): string => LABELS.map((l) => `${v}:${l}`).join(' OR ');
    for (const t of TYPES) {
      const [all] = rows(`MATCH (a)-[r:${t}]->(b) RETURN count(r) AS k`);
      const [good] = rows(`MATCH (a)-[r:${t}]->(b) WHERE (${labelled('a')}) AND (${labelled('b')}) RETURN count(r) AS k`);
      expect(all!.k as number, t).toBeGreaterThan(0);
      expect(good, t).toEqual(all);
    }
  });
  it('(c) labels(h) of every node the :87 style walks reach, through the gate, never names Meta', () => {
    const walks = [
      'MATCH (c:Company)<-[:CONTROLS*1..4]-(h) RETURN DISTINCT labels(h) AS l',
      'MATCH (c:Company)-[:CONTROLS*1..4]->(h) RETURN DISTINCT labels(h) AS l',
      'MATCH (p:Person)-[:OFFICER_OF]->(h) RETURN DISTINCT labels(h) AS l',
      'MATCH (c:Company)<-[:OFFICER_OF]-(h) RETURN DISTINCT labels(h) AS l',
    ];
    for (const w of walks) {
      const r = gate(w);
      expect(r, w).toMatchObject({ ok: true });
      const seen = rows((r as { run: string }).run).map((x) => x.l as string[]);
      expect(seen.length, w).toBeGreaterThan(0);
      expect(seen.filter((l) => l.includes('Meta') || !l.some(allowed)), w).toEqual([]);
    }
  });
});
