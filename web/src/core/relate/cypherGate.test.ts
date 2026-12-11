// The tier 2 Cypher gate (AI-BRAIN-DESIGN sec 3.1 walls 2-4, 3.2 grammar, 3.3 codes and words; B0-5 cap 8). Pure: no engine here.
// The golden vectors are the contract; the first 29 refuse rows are the 29 forms of freeCypher.aibrain.test.ts, run there on the real engine.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import vectorsJson from '../../../../contracts/golden/cypher_gate_vectors.json';
import { GATE_CODES, MAX_SCOPE, MAX_TEXT, gate, parse, print, type GateResult } from './cypherGate';

interface Accept { name: string; text: string; canonical?: string; run?: string; rel_types?: string[]; params?: Record<string, unknown> }
interface Refuse { name: string; text: string; code: string; words?: string }
interface Param { name: string; text: string; params: unknown; ok?: true; code?: string }
const V = vectorsJson as unknown as { accept: Accept[]; refuse: Refuse[]; params: Param[] };

const ok = (r: GateResult): Extract<GateResult, { ok: true }> => {
  expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
  return r as Extract<GateResult, { ok: true }>;
};

describe('accept vectors (sec 3.2): the gate prints its own canonical text and the run text with the forced LIMIT', () => {
  it.each(V.accept.map((a) => [a.name, a] as const))('%s', (_n, a) => {
    const r = ok(gate(a.text, a.params ?? {}));
    const canonical = a.canonical ?? a.text;
    expect(r.canonical).toBe(canonical);
    expect(r.run).toBe(a.run ?? r.run);
    if (a.run === undefined) expect(r.run.startsWith(canonical)).toBe(true);
    expect(r.run).toMatch(/ LIMIT (\d+)$/);
    expect(Number(/ LIMIT (\d+)$/.exec(r.run)![1])).toBeLessThanOrEqual(201);
    expect(r.relTypes).toEqual(a.rel_types ?? []);
  });

  it.each(V.accept.map((a) => [a.name, a] as const))('parse(print(a)) equals a, and the print is a fixed point: %s', (_n, a) => {
    const ast = parse(a.text);
    expect(parse(print(ast))).toEqual(ast);
    expect(print(parse(print(ast)))).toBe(print(ast));
  });
});

describe('refuse vectors (sec 3.3, 3.5): each with its own code and words that name what to change', () => {
  it.each(V.refuse.map((r) => [r.name, r] as const))('%s', (_n, v) => {
    const r = gate(v.text, {});
    expect(r).toMatchObject({ ok: false, code: v.code });
    const message = (r as { message: string }).message;
    expect(message.length).toBeGreaterThan(10);
    expect(message.length).toBeLessThanOrEqual(300);
    if (v.words) expect(message).toContain(v.words);
  });

  it('the vectors use every gate code, and the first 29 rows use the 11 codes the design names', () => {
    const named = ['gate_lex', 'gate_parse', 'gate_param', 'gate_unbounded', 'gate_cartesian', 'gate_label', 'gate_property', 'gate_function', 'gate_literal_projection', 'gate_depth', 'gate_too_long'];
    expect(new Set(V.refuse.slice(0, 29).map((r) => r.code))).toEqual(new Set(named));
    for (const c of named) expect(GATE_CODES).toContain(c);
  });

  it('the words name the first offending token', () => {
    expect((gate('MATCH (c:Company) MERGE (d:Company) CREATE (e:Company) RETURN c.id AS id') as { message: string }).message).toMatch(/^MERGE is not allowed; queries only read/);
    expect((gate('MATCH (c:Meta)-[:MAYBE_SAME]->(d) RETURN c.id AS id') as { message: string }).message).toMatch(/^Meta is not a label/);
  });

  it(`a text of exactly ${MAX_TEXT} characters is read, one more is refused`, () => {
    const base = 'MATCH (c:Company) RETURN c.id AS id';
    expect(gate(base + ' '.repeat(MAX_TEXT - base.length))).toMatchObject({ ok: true, canonical: base });
    expect(gate(base + ' '.repeat(MAX_TEXT - base.length + 1))).toMatchObject({ ok: false, code: 'gate_too_long' });
  });
});

/** F1: the first link-pattern shape outside a MATCH pattern, or null: a node-shaped group (`()`, `(c)`, `(c:Label)`, in any number of
 *  parentheses, not a function call) closed by `)`, then `-`, `--`, `<-` or `->`, then `(` or `[`. Relate runs that shape in a WHERE as
 *  an untyped link pattern. Arithmetic such as `(c.id) - (h.id)` is not node-shaped and stays. Text only, no gate code.
 *  On purpose, every paren inside a group is stripped, so a group holding a call, like `(labels(c))`, counts as node-shaped too. That is
 *  stricter than Relate, which reads it as arithmetic, and errs on the safe side. */
function shapeOutsidePattern(print: string): string | null {
  const s = print.replace(/'(?:[^'\\]|\\.)*'/g, "''");
  const open: number[] = [];
  let depth = 0;
  let inPattern = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (depth === 0 && /[A-Z]/.test(c) && !/\w/.test(s[i - 1] ?? ' ')) {
      const w = /^[A-Z]+\b/.exec(s.slice(i))?.[0];
      if (w === 'MATCH') inPattern = true;
      else if (w === 'WHERE' || w === 'WITH' || w === 'RETURN') inPattern = false;
    }
    if ('([{'.includes(c)) { depth++; open.push(i); continue; }
    if (!')]}'.includes(c)) continue;
    depth--;
    const from = open.pop()!;
    if (c !== ')' || (inPattern && depth === 0) || /\w/.test(s[from - 1] ?? ' ')) continue;
    const nodeShaped = /^\s*([A-Za-z_]\w*)?\s*(:\s*[A-Za-z_]\w*)?\s*$/.test(s.slice(from + 1, i).replace(/[()]/g, ''));
    const m = /^\s*(?:<\s*)?-\s*(?:[->]\s*)?[([]/.exec(s.slice(i + 1));
    if (nodeShaped && m) return s.slice(from, i + 1 + m[0].length);
  }
  return null;
}
const rng = (seed: number): (() => number) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);

describe('F1: an accepted print never holds a link-pattern shape in an expression (Relate would run it as an untyped link)', () => {
  it('the check finds the shape in the old print of the F1 text, and not in a MATCH pattern', () => {
    expect(shapeOutsidePattern("MATCH (c:Company)<-[r:CONTROLS]-(h) WHERE (c) - -(h) RETURN count(*)")).toContain('(c) - -(');
    expect(shapeOutsidePattern("MATCH (c:Company)<-[r:CONTROLS]-(h) WHERE (c) - [] - (h) RETURN count(*)")).not.toBeNull();
    expect(shapeOutsidePattern("MATCH (c:Company)<-[:CONTROLS]-(h) WHERE c.name = ')-(' MATCH (h)-[:CONTROLS]->(d) RETURN d.id AS id")).toBeNull();
    expect(shapeOutsidePattern('MATCH (c:Company)<-[r:CONTROLS]-(h) WHERE (r.strength) - (r.strength) = 0 AND size(c.id) - -1 > 0 RETURN c.id AS id')).toBeNull();
  });
  it.each(V.accept.map((a) => [a.name, a] as const))('accept vector: %s', (_n, a) => {
    const r = ok(gate(a.text, a.params ?? {}));
    expect(shapeOutsidePattern(r.canonical)).toBeNull();
    expect(shapeOutsidePattern(r.run)).toBeNull();
  });
  it('property: 400 seeded mutations of the accept vectors (pattern lookalikes, parens, minus signs); every accepted print is clean', () => {
    const r = rng(20261126);
    const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
    const bits = ['(', ')', '-', '--', '- -', '<-', '->', '[]', '[r]', '(c)', '(h)', '((c))', ' - (h)', ' -(c)', '(c.id)', ':Entity'];
    const looks = ['(c)--(h)', '(c) - [] - (h)', 'NOT (h)<-[]-(c)', '(a)--(b)', '(c.id) - (h.id) = 0', '-(c) = 0', '((c))--((h:Entity))'];
    let accepted = 0;
    const bad: string[] = [];
    for (let i = 0; i < 400; i++) {
      const a = pick(V.accept);
      const at = Math.floor(r() * (a.text.length + 1));
      const look = pick(looks);
      const t = r() < 0.5 ? a.text.slice(0, at) + pick(bits) + a.text.slice(at)
        : a.text.includes(' WHERE ') ? a.text.replace(' WHERE ', ` WHERE ${look} AND `) : a.text.replace(' RETURN ', ` WHERE ${look} RETURN `);
      const g = gate(t, a.params ?? {});
      if (!g.ok) continue;
      accepted++;
      for (const p of [g.canonical, g.run]) if (shapeOutsidePattern(p)) bad.push(p);
    }
    expect(accepted).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  });
});

describe('params are {} or exactly {scope: [node ids]} (sec 3.1 wall 4)', () => {
  it.each(V.params.map((p) => [p.name, p] as const))('%s', (_n, p) => {
    const r = gate(p.text, p.params);
    if (p.ok) expect(r).toMatchObject({ ok: true });
    else expect(r).toMatchObject({ ok: false, code: p.code });
  });
  it('two walls: the lexer alone refuses $x (no params check involved), and the params check alone refuses an unused key', () => {
    let code: unknown = null;
    try { parse('MATCH (c:Company) WHERE c.id = $x RETURN c.id AS id'); } catch (e) { code = (e as { code?: unknown }).code; }
    expect(code).toBe('gate_param');
    expect(gate('MATCH (c:Company) WHERE c.id = $x RETURN c.id AS id', { x: 'c:A' })).toMatchObject({ ok: false, code: 'gate_param' });
  });
  it(`scope holds at most ${MAX_SCOPE} ids`, () => {
    const t = 'MATCH (c:Company) WHERE c.id IN $scope RETURN c.id AS id';
    const ids = (n: number): string[] => Array.from({ length: n }, (_x, i) => `c:${i}`);
    expect(gate(t, { scope: ids(MAX_SCOPE) })).toMatchObject({ ok: true });
    expect(gate(t, { scope: ids(MAX_SCOPE + 1) })).toMatchObject({ ok: false, code: 'gate_param' });
  });
  it('F10: a scope list with holes is refused (every() alone skips holes)', () => {
    expect(gate('MATCH (c:Company) WHERE c.id IN $scope RETURN c.id AS id', { scope: new Array(3) })).toMatchObject({ ok: false, code: 'gate_param' });
  });
});

describe('the gate file stays pure and small (could this be simpler?)', () => {
  it('imports nothing but the protocol limits, and has its grammar in the header', () => {
    const src = readFileSync(new URL('./cypherGate.ts', import.meta.url), 'utf-8');
    const imports = [...src.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
    expect(imports).toEqual(['./protocol']);
    expect(src.slice(0, 4000)).toMatch(/query\s*=\s*match/i);
  });
});
