// AI-BRAIN B3a: owner_view, company_view and the suggest_companies intent on the page engine (demo graph). Oracles are plain counts over graph.json.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { Table } from '../contracts/ui';
import { REPO } from '../core/relate/nodeEngine.testutil';
import type { WholeResult } from './engine';
import { createPageEngine } from './pageEngine';
import { INTENTS, WHOLE_BOUNDS } from './wholeGraph';

const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(graph);
const ask = (id: 'owner_view' | 'company_view' | 'suggest_companies', args: Record<string, string | number>) => engine.whole!(id, args);
const table = (r: WholeResult): Table => r.ui.components.find((c): c is Table => c.kind === 'table')!;
const notice = (r: WholeResult) => r.ui.components.find((c) => c.kind === 'notice') as { level: string; code: string } | undefined;
const linkOf = (r: WholeResult) => table(r).rows.map((row) => row.cells.link);

describe('owner_view', () => {
  it('Zorvex Q. with k 12: 12 holdings shown, the real total 120, and the cut said on the table', async () => {
    const r = await ask('owner_view', { id: 'p:W0009', k: 12 });
    expect(r.total).toBe(120);
    expect(r.args).toEqual({ id: 'p:W0009', k: 12 });
    const t = table(r);
    expect(t.rows.filter((row) => row.cells.link === 'is held by this one')).toHaveLength(12);
    expect(t.truncated).toBe(true);
  });
  it('k defaults to 12 and every row says what it says: held, officer of, held by, shares companies, holds one of its companies (CONTROL-1087)', async () => {
    const r = await ask('owner_view', { id: 'e:W0500' });
    expect(r.args).toEqual({ id: 'e:W0500', k: 12 });
    const kinds = new Set(linkOf(r));
    expect([...kinds].sort()).toEqual(['has this one as an officer', 'holds a company this one holds or serves', 'holds or is an officer of the same companies']);
    expect(JSON.stringify(r.ui)).not.toMatch(/knows|friend|associate/i);
  });
  it('shared companies are ranked by how many companies they share, most first, and carry that count', async () => {
    const t = table(await ask('owner_view', { id: 'e:W0500', k: 50 }));
    const counts = t.rows.filter((row) => typeof row.cells.shared === 'number').map((row) => row.cells.shared as number);
    expect(counts.length).toBeGreaterThan(0);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });
  it('an id the graph does not hold is not_found; a bad k or an extra key is refused', async () => {
    expect(notice(await ask('owner_view', { id: 'e:NOPE1' }))).toMatchObject({ level: 'refused', code: 'not_found' });
    for (const args of <Record<string, string | number>[]>[{ id: 'e:W0500', k: 0 }, { id: 'e:W0500', k: 51 }, { id: 'e:W0500', n: 3 }, { id: '' }, { id: 'e:W0500', k: null as unknown as number }]) {
      expect(notice(await ask('owner_view', args)), JSON.stringify(args)).toMatchObject({ level: 'refused', code: 'bad_args' });
    }
    expect(WHOLE_BOUNDS.owner_view).toEqual({ key: 'k', min: 1, max: 50, default: 12 });
  });
  it('a node with no link at all gets the one empty notice and total 0', async () => {
    const touched = new Set(graph.edges.flatMap((e) => [e.src, e.dst]));
    const lone = graph.nodes.find((n) => !touched.has(n.id));
    if (!lone) return; // the demo has none: the fixture rows of wholeReach.test.ts cover the empty case
    const r = await ask('owner_view', { id: lone.id });
    expect([r.total, notice(r)?.code]).toEqual([0, 'no_rows']);
  });
});

describe('company_view', () => {
  it('Alder Bridge: one holder, three sister companies each through that holder, and an empty officers part that says so', async () => {
    const r = await ask('company_view', { id: 'c:ZZ030047' });
    const rows = table(r).rows;
    expect(rows.filter((row) => row.cells.link === 'holds this one').map((row) => (row.cells.name as { id: string }).id)).toEqual(['e:W0006']);
    const sisters = rows.filter((row) => row.cells.link === 'is held by a holder of this one');
    expect(sisters).toHaveLength(3);
    for (const s of sisters) expect((s.cells.via as { id: string }).id).toBe('e:W0006');
    const none = rows.filter((row) => row.cells.name === 'None in this data.');
    expect(none.map((row) => row.cells.link)).toEqual(['is an officer of this one']);
    expect(r.total).toBe(1 + 3);
  });
  it('takes only an id: a number or a missing id is refused', async () => {
    expect(notice(await ask('company_view', { id: 'c:ZZ030047', k: 3 }))).toMatchObject({ code: 'bad_args' });
    expect(notice(await ask('company_view', {}))).toMatchObject({ code: 'bad_args' });
    expect(notice(await ask('company_view', { id: 'c:NOPE1' }))).toMatchObject({ code: 'not_found' });
  });
});

describe('suggest_companies intent', () => {
  const ids = async (intent?: string) => table(await ask('suggest_companies', { k: 10, ...(intent ? { intent } : {}) })).rows.map((r) => r.node);
  it('the intent picks which list leads: at least four different first companies across the six, and no intent is the default `any` mix by accident', async () => {
    const lead = await Promise.all(INTENTS.map(async (i) => (await ids(i))[0]));
    expect(new Set(lead).size).toBeGreaterThanOrEqual(4);
    expect(await ids()).toEqual(await ids('any'));
  });
  it('the same intent gives the same ids every run, and a value outside the six is refused', async () => {
    for (const i of INTENTS) expect(await ids(i)).toEqual(await ids(i));
    expect(notice(await ask('suggest_companies', { k: 5, intent: 'everything' }))).toMatchObject({ code: 'bad_args' });
    expect(notice(await ask('suggest_companies', { k: 5, intent: 3 as unknown as string }))).toMatchObject({ code: 'bad_args' });
  });
  it('uk takes its abroad company fourth, `any` takes it third: the abroad list moves to the back of the first round', async () => {
    const abroadAt = async (intent: string) => (table(await ask('suggest_companies', { k: 10, intent })).rows.map((r) => String(r.cells.reason))).findIndex((x) => x.startsWith('Has an owner registered in'));
    expect([await abroadAt('any'), await abroadAt('uk')]).toEqual([2, 3]);
  });
});
