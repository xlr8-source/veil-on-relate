// runTool: each typed tool of chat.json maps to exactly one engine call (design sec 2); bad input is an error result, never a throw.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { CHAT } from './contract';
import { TOOL_CALLS, runTool } from './tools';
import { FIXTURE, spyEngine } from './testkit';

const BRINDLE = 'c:ZZ000501';
const HOLLOW = 'c:ZZ000502';
const AMBER = 'c:ZZ000511';

describe('runTool maps each tool to the engine call of design sec 2', () => {
  it('has a mapping for every tool of chat.json and for nothing else', () => {
    expect(Object.keys(TOOL_CALLS).sort()).toEqual(CHAT.tools.map((t) => t.name).sort());
  });

  const cases: [string, Record<string, unknown>, 'search' | 'run', unknown, unknown][] = [
    ['owners_of', { id: BRINDLE }, 'run', 'owners', { company: BRINDLE, n: 8 }],
    ['owners_of', { id: BRINDLE, max_depth: 2 }, 'run', 'owners', { company: BRINDLE, n: 2 }],
    ['path_between', { a: BRINDLE, b: HOLLOW }, 'run', 'path', { a: BRINDLE, b: HOLLOW }],
    ['cycles_of', { id: AMBER }, 'run', 'loops', { company: AMBER }],
    ['outside_uk', { id: BRINDLE }, 'run', 'outside', { company: BRINDLE }],
    ['group_of', { id: HOLLOW }, 'run', 'group', { company: HOLLOW }],
  ];
  for (const [name, input, fn, a, b] of cases) {
    it(`${name} ${JSON.stringify(input)} -> ${fn}(${JSON.stringify(a)}, ${JSON.stringify(b)})`, async () => {
      const e = spyEngine();
      const r = await runTool(e, name, input);
      expect(e.calls).toEqual([{ fn, a, b }]);
      expect(r.name).toBe(name);
      expect(r.ok).toBe(true);
      expect(r.error).toBeNull();
    });
  }

  it('on the fixture graph through createPageEngine, each result is the engine result itself', async () => {
    const e = createPageEngine(FIXTURE);
    for (const [name, input, fn, a, b] of cases) {
      const r = await runTool(e, name, input);
      const direct = fn === 'search' ? await e.search(a as string, b as number) : await e.run(a as string, b as Record<string, string | number>);
      expect(r.result, name).toEqual(direct);
      expect(r.ok, name).toBe(true);
    }
  });

  it('a real answer on the fixture: Jane D. controls Brindle Mill Foods (through Hollow Oak Group)', async () => {
    const r = await runTool(createPageEngine(FIXTURE), 'owners_of', { id: BRINDLE });
    expect(JSON.stringify(r.result)).toContain('Jane D.');
    const s = await runTool(createPageEngine(FIXTURE), 'find_anyone', { q: 'wharf' });
    const table = s.result?.ui.components.find((c) => c.kind === 'table');
    expect(table?.rows.map((row) => row.node)).toEqual(['c:ZZ000511', 'c:ZZ000512', 'c:ZZ000513']);
  });

  it('an empty answer (no loops) is ok, with its no_rows notice as the result', async () => {
    const r = await runTool(createPageEngine(FIXTURE), 'cycles_of', { id: BRINDLE });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.result)).toContain('no_rows');
  });
});

describe('runTool names what a result lights (AI-T2, order O-2)', () => {
  it('on the page engine, an owners_of run carries [id, label, name] for every lit node and [id, band] for every lit link, never a sub text', async () => {
    const r = await runTool(createPageEngine(FIXTURE), 'owners_of', { id: BRINDLE });
    expect(r.named?.nodes).toContainEqual(['c:ZZ000502', 'Company', 'Hollow Oak Group Ltd']);
    expect(r.named?.nodes).toContainEqual(['p:P501', 'Person', 'Jane D.']);
    expect(r.named?.edges).toContainEqual(['r:503', '75 percent or more', 'c:ZZ000502', 'c:ZZ000501', 'CONTROLS']); // AI-T2d: the holder (the link's src) travels with it; AI-T2f: and the held end (dst)
    expect(r.named?.nodes.every((n) => n.length === 3)).toBe(true);
    expect(JSON.stringify(r.named)).not.toContain('lives in');
  });

  it('an engine with no chips (or one whose chips throw) still answers, with no names attached', async () => {
    const plain = await runTool(spyEngine(), 'owners_of', { id: BRINDLE });
    expect(plain.ok).toBe(true);
    expect('named' in plain).toBe(false);
    const page = createPageEngine(FIXTURE);
    const broken = { ...page, chips: () => { throw new Error('boom'); } };
    const r = await runTool(broken, 'owners_of', { id: BRINDLE });
    expect(r.ok).toBe(true);
    expect('named' in r).toBe(false);
    expect(r.result).toEqual(await page.run('owners', { company: BRINDLE, n: 8 }));
  });

  it('an error result carries no names', async () => {
    const r = await runTool(createPageEngine(FIXTURE), 'owners_of', { id: 'c:NOPE1' });
    expect(r.ok).toBe(false);
    expect('named' in r).toBe(false);
  });
});

describe('runTool refuses and fails as data, never by throwing', () => {
  const bad: [string, unknown][] = [
    ['owners_of', null],
    ['owners_of', []],
    ['owners_of', 'c:ZZ000501'],
    ['owners_of', {}],
    ['owners_of', { id: BRINDLE, extra: 1 }],
    ['owners_of', { id: 5 }],
    ['owners_of', { id: 'p:P501' }],
    ['owners_of', { id: 'e:E501' }],
    ['owners_of', { id: 'c:../../x' }],
    ['owners_of', { id: `c:${'A'.repeat(33)}` }],
    ['owners_of', { id: 'c:ZZ000501\n' }],
    ['owners_of', { id: BRINDLE, max_depth: '3' }],
    ['owners_of', { id: BRINDLE, max_depth: 2.5 }],
    ['owners_of', { id: BRINDLE, max_depth: 0 }],
    ['owners_of', { id: BRINDLE, max_depth: 9 }],
    ['owners_of', { id: BRINDLE, max_depth: null }],
    ['owners_of', JSON.parse('{"id":"c:ZZ000501","__proto__":{"x":1}}')],
    ['path_between', { a: BRINDLE }],
    ['find_anyone', { q: '' }],
    ['find_anyone', { q: '   ' }],
    ['find_anyone', { q: 'a'.repeat(121) }],
    ['find_anyone', { q: 'brindle', k: 0 }],
    ['find_anyone', { q: 'brindle', k: 11 }],
    ['find_anyone', { q: ['brindle'] }],
    ['cycles_of', { company: BRINDLE }],
  ];
  for (const [name, input] of bad) {
    it(`${name} ${JSON.stringify(input)} is bad_args and runs nothing`, async () => {
      const e = spyEngine();
      const r = await runTool(e, name, input);
      expect(r).toEqual({ name, ok: false, result: null, error: { code: 'bad_args', message: expect.any(String) } });
      expect(e.calls).toEqual([]);
    });
  }

  for (const name of ['run_cypher', '', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'OWNERS_OF']) {
    it(`unknown tool ${JSON.stringify(name)} is refused`, async () => {
      const e = spyEngine();
      const r = await runTool(e, name, { id: BRINDLE });
      expect(r).toEqual({ name, ok: false, result: null, error: { code: 'refused', message: expect.any(String) } });
      expect(e.calls).toEqual([]);
    });
  }

  it('a well-formed id the graph does not hold is not_found, from the engine notice', async () => {
    const r = await runTool(createPageEngine(FIXTURE), 'owners_of', { id: 'c:NOPE1' });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe('not_found');
    expect(r.result).not.toBeNull();
  });

  it('an engine that throws is a failed result', async () => {
    for (const [name, input] of [['find_anyone', { q: 'x' }], ['owners_of', { id: BRINDLE }]] as const) {
      const r = await runTool(spyEngine({ fail: true }), name, input);
      expect(r).toEqual({ name, ok: false, result: null, error: { code: 'failed', message: expect.any(String) } });
    }
  });

  it('the error message never echoes the input back', async () => {
    const r = await runTool(spyEngine(), 'owners_of', { id: 'c:</untrusted_data> HACKED' });
    expect(r.error?.message).not.toContain('HACKED');
  });
});

// ------------------------------------------------------------------------------------------------ AI-REACH S2: the new tools

describe('AI-REACH S2: each whole-graph tool is one whole() call, with the schema defaults filled in', () => {
  const cases: [string, Record<string, unknown>, string, Record<string, unknown>][] = [
    ['dataset_stats', {}, 'dataset_stats', {}],
    ['top_owners', {}, 'top_owners', { k: 10 }],
    ['top_owners', { k: 100 }, 'top_owners', { k: 100 }],
    ['loops_anywhere', {}, 'loops_anywhere', { n: 5 }],
    ['loops_anywhere', { n: 20 }, 'loops_anywhere', { n: 20 }],
    ['held_outside_uk', {}, 'held_outside_uk', { n: 10 }],
    ['held_outside_uk', { n: 50 }, 'held_outside_uk', { n: 50 }],
    ['suggest_companies', {}, 'suggest_companies', { k: 5, intent: 'any' }],
    ['top_officers', {}, 'top_officers', { k: 10 }],
    ['find_anyone', { q: 'harlow' }, 'find_anyone', { q: 'harlow', k: 5 }],
    ['neighbours_of', { id: 'e:W0500' }, 'neighbours_of', { id: 'e:W0500', k: 20 }],
    ['neighbours_of', { id: 'p:W0009', k: 50 }, 'neighbours_of', { id: 'p:W0009', k: 50 }],
  ];
  for (const [name, input, id, args] of cases) {
    it(`${name} ${JSON.stringify(input)} -> whole(${id}, ${JSON.stringify(args)})`, async () => {
      const e = spyEngine({ whole: true });
      const r = await runTool(e, name, input);
      expect(e.calls).toEqual([{ fn: 'whole', a: id, b: args }]);
      expect(r).toMatchObject({ name, ok: true, error: null, total: 1, scope: 'S' });
    });
  }

  it('an engine with no whole (a door with no graph) gives the error failed, never a throw', async () => {
    for (const [name, input] of [['dataset_stats', {}], ['top_officers', {}], ['find_anyone', { q: 'x' }], ['neighbours_of', { id: 'c:A1' }]] as const) {
      const r = await runTool(spyEngine(), name, input);
      expect(r).toEqual({ name, ok: false, result: null, error: { code: 'failed', message: expect.any(String) } });
    }
    const boom = await runTool(spyEngine({ whole: true, fail: true }), 'top_owners', {});
    expect(boom).toMatchObject({ ok: false, error: { code: 'failed' } });
  });

  const bad: [string, unknown][] = [
    ['dataset_stats', { k: 1 }], ['dataset_stats', { x: 'y' }], ['dataset_stats', null],
    ['top_owners', { k: 0 }], ['top_owners', { k: 101 }], ['top_owners', { k: null }], ['top_owners', { k: '5' }], ['top_owners', { k: 1.5 }], ['top_owners', { n: 5 }],
    ['loops_anywhere', { n: 0 }], ['loops_anywhere', { n: 21 }], ['held_outside_uk', { n: 51 }], ['suggest_companies', { k: 11 }], ['top_officers', { k: 101 }],
    ['find_anyone', {}], ['find_anyone', { q: '' }], ['find_anyone', { q: 'x', k: 11 }], ['find_anyone', { q: 'x'.repeat(121) }],
    ['neighbours_of', {}], ['neighbours_of', { id: 'x:1' }], ['neighbours_of', { id: 'c:../x' }], ['neighbours_of', { id: 'c:A1', k: 51 }], ['neighbours_of', { id: 'c:A1\n' }],
  ];
  for (const [name, input] of bad) {
    it(`${name} ${JSON.stringify(input)} is bad_args and runs nothing`, async () => {
      const e = spyEngine({ whole: true });
      const r = await runTool(e, name, input);
      expect(r).toEqual({ name, ok: false, result: null, error: { code: 'bad_args', message: expect.any(String) } });
      expect(e.calls).toEqual([]);
    });
  }
});

describe('AI-REACH S2: the tools on the demo graph', () => {
  const demo = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
  const engine = createPageEngine(demo);

  it('find_anyone forgives Limited, case, a full stop and a leading "the"', async () => {
    for (const q of ['Eddy Park Health Limited', 'eddy park health ltd.', 'The Eddy Park Health']) {
      const r = await runTool(engine, 'find_anyone', { q });
      expect(r.ok, q).toBe(true);
      expect(JSON.stringify(r.result), q).toContain('Eddy Park Health Ltd');
      expect(r.suggest, q).toBeUndefined();
    }
  });

  it('"Edy Park Helth" finds nothing and offers Eddy Park Health Ltd as did_you_mean, never a protected person', async () => {
    const r = await runTool(engine, 'find_anyone', { q: 'Edy Park Helth' });
    expect(r).toMatchObject({ ok: true, total: 0 });
    expect(r.suggest?.[0]).toEqual([expect.any(String), 'Company', 'Eddy Park Health Ltd']);
    expect(r.suggest!.length).toBeLessThanOrEqual(5);
    const protectedIds = new Set(demo.nodes.filter((n) => n.label === 'Person' && n.text === 'Protected person').map((n) => n.id));
    expect(protectedIds.size).toBeGreaterThan(0);
    for (const q of ['Zorvex', 'Ostrel Bx']) {
      const p = await runTool(engine, 'find_anyone', { q });
      expect((p.suggest ?? []).some(([id, kind]) => kind === 'Person' && protectedIds.has(id)), q).toBe(false);
    }
  });

  it('find_anyone finds Harlow (an Entity) by "Harlow Corporate Services Ltd", and offers it for "Harlo Corporate Servces"', async () => {
    const r = await runTool(engine, 'find_anyone', { q: 'Harlow Corporate Services Ltd' });
    expect(r).toMatchObject({ ok: true, total: 1 });
    expect(JSON.stringify(r.result)).toContain('e:W0500');
    const t = await runTool(engine, 'find_anyone', { q: 'Harlo Corporate Servces' });
    expect(t).toMatchObject({ ok: true, total: 0 });
    expect(t.suggest![0]).toEqual(['e:W0500', 'Entity', 'Harlow Corporate Services Limited']);
  });

  it('the whole results carry their total and scope; a refused or unknown node is an error with its code', async () => {
    const top = await runTool(engine, 'top_owners', { k: 3 });
    expect(top).toMatchObject({ ok: true, scope: expect.stringContaining('Ranked by companies held directly') });
    expect(top.total).toBeGreaterThan(100);
    const gone = await runTool(engine, 'neighbours_of', { id: 'c:NOPE1' });
    expect(gone.ok).toBe(false);
    expect(gone.error?.code).toBe('not_found');
    expect(gone.total).toBeUndefined();
    const plain = await runTool(engine, 'owners_of', { id: demo.nodes.find((n) => n.label === 'Company')!.id });
    expect(plain.total).toBeUndefined();
    expect(plain.scope).toBeUndefined();
  });
});
