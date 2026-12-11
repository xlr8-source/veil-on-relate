// OWNER-1041 lane C, design sec 2.1 and 2.4: the binder draws the `facts` and `compare` spec blocks from the filed facts and the link groups of this question's
// results (the model writes no word of them), and a `chain` block over an owners_of with no chain drops itself. Run on the real demo graph through the real tools;
// the page engine has no filed profile (it comes from the Relate store), so each company_view is given one, as bind.g3.test.ts does.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import type { CompanyProfile } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { GALLERY_SPECS } from './gallerySpecs.testutil';
import { bindPresent } from './present';
import { runTool, type ToolRun } from './tools';
import type { BoundBlock, BoundView } from './viewParts';

const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(graph);
const id = (name: string): string => graph.nodes.find((n) => n.text === name)!.id;
const [LARK, PINE, BRINDLE, NADIA, BRINDLE_GROUP] = [id('Lark Labs Ltd'), id('Pine Health Ltd'), id('Brindle Property Ltd'), id('Nadia Y.'), id('Brindle Group Plc')];

type Call = [string, Record<string, unknown>];
const FA = (q: string): Call => ['find_anyone', { q }];
const CV = (i: string): Call => ['company_view', { id: i }];
const OV = (i: string): Call => ['owner_view', { id: i }];
const OW = (i: string): Call => ['owners_of', { id: i, max_depth: 8 }];

const PROFILE: CompanyProfile = { status: 'active', incorporated: '2000-01-10', accounts: 'micro-entity', sic: ['62012'], activity: ['software'], address_shared: '1', stakes: {} };

async function bind(question: string, calls: Call[], spec: string, profile: Record<number, Partial<CompanyProfile> | null> = {}) {
  const runs: ToolRun[] = [];
  for (const [i, [name, args]] of calls.entries()) {
    const run = await runTool(engine, name, args);
    expect(run.ok, `${name} ran`).toBe(true);
    const p = profile[i];
    if (name === 'company_view' && run.result && p !== null) run.result.companyProfile = { ...PROFILE, ...p };
    runs.push(run);
  }
  return bindPresent(spec, runs, engine, question);
}
const view = (b: Awaited<ReturnType<typeof bind>>): BoundView => {
  if (!b.ok) throw new Error(`refused: ${b.reason}`);
  return b.view;
};
const spec = (lead: string, slots: string[], blocks: object[]): string => JSON.stringify({ v: 1, lead: { t: lead, s: slots }, blocks });
const block = <K extends BoundBlock['k']>(v: BoundView, k: K): Extract<BoundBlock, { k: K }> | undefined => v.blocks.find((b): b is Extract<BoundBlock, { k: K }> => b.k === k);

describe('facts block (type 01, lookup)', () => {
  const ask = 'When was Lark Labs Ltd incorporated?';
  const lead = spec('Lark Labs Ltd was incorporated on {0}.', ['r2.profile.incorporated'], [{ k: 'facts', r: 'r2' }]);
  it('draws the filed facts of the company, one side, in the page\'s own labels', async () => {
    const v = view(await bind(ask, [FA('Lark Labs Ltd'), CV(LARK)], lead));
    expect(v.lead).toBe('Lark Labs Ltd was incorporated on 2000-01-10.');
    expect(block(v, 'facts')).toEqual({
      k: 'facts', sides: [], rows: [
        { label: 'Filed status', cells: ['active'] }, { label: 'Incorporated', cells: ['2000-01-10'] }, { label: 'Accounts', cells: ['micro-entity'] },
        { label: 'Activity', cells: ['software'] }, { label: 'Companies at this address', cells: ['1'] },
      ],
    });
  });
  it('skips a field the register does not hold', async () => {
    const v = view(await bind(ask, [FA('Lark Labs Ltd'), CV(LARK)], lead, { 1: { accounts: null, address_shared: null } }));
    expect(block(v, 'facts')!.rows.map((r) => r.label)).toEqual(['Filed status', 'Incorporated', 'Activity']);
  });
  it('drops the block, without a refusal, when no field is filed at all', async () => {
    const empty = { status: null, incorporated: null, accounts: null, sic: [], activity: [], address_shared: null };
    const b = await bind(ask, [FA('Lark Labs Ltd'), CV(LARK)], spec('Lark Labs Ltd is in this data.', [], [{ k: 'facts', r: 'r2' }]), { 1: empty });
    expect(view(b).blocks.some((x) => x.k === 'facts')).toBe(false);
  });
  it('is refused for a result with no filed facts, in the page\'s words', async () => {
    const b = await bind(ask, [FA('Lark Labs Ltd'), OW(LARK)], spec('Lark Labs Ltd is in this data.', [], [{ k: 'facts', r: 'r2' }]));
    expect(b).toEqual({ ok: false, reason: 'r2 has no filed facts.' });
  });
});

describe('compare block (type 03)', () => {
  const ask = 'Compare Lark Labs Ltd and Pine Health Ltd';
  const calls: Call[] = [FA('Lark Labs Ltd'), FA('Pine Health Ltd'), CV(LARK), CV(PINE)];
  const lead = (a = 'r3', b = 'r4') => spec('Here is how Lark Labs Ltd and Pine Health Ltd compare.', [], [{ k: 'compare', a, b }]);
  it('draws the two companies as two sides, named by the page graph, in a, b order, one row per measure', async () => {
    const v = view(await bind(ask, calls, lead(), { 2: { status: 'active' }, 3: { status: 'dissolved' } }));
    const facts = block(v, 'facts')!;
    expect(facts.sides.map((s) => [s.id, s.text])).toEqual([[LARK, 'Lark Labs Ltd'], [PINE, 'Pine Health Ltd']]);
    expect(facts.rows.every((r) => r.cells.length === 2)).toBe(true);
    expect(facts.rows.find((r) => r.label === 'Direct holders')!.cells).toEqual(['1', '1']);
    expect(facts.rows.find((r) => r.label === 'Filed status')!.cells).toEqual(['active', 'dissolved']);
    // owners up the chain is said only when owners_of ran for both
    expect(facts.rows.some((r) => r.label === 'Owners up the chain')).toBe(false);
  });
  it('swaps the sides when the model swaps a and b', async () => {
    const v = view(await bind(ask, calls, lead('r4', 'r3')));
    expect(block(v, 'facts')!.sides.map((s) => s.text)).toEqual(['Pine Health Ltd', 'Lark Labs Ltd']);
  });
  it('adds owners up the chain when owners_of ran for both companies', async () => {
    const v = view(await bind(ask, [...calls, OW(LARK), OW(PINE)], lead()));
    expect(block(v, 'facts')!.rows.find((r) => r.label === 'Owners up the chain')!.cells.every((c) => typeof c === 'string' && /^\d+$/.test(c))).toBe(true);
  });
  it('lights both companies', async () => {
    expect(view(await bind(ask, calls, lead())).lit.nodes).toEqual(expect.arrayContaining([LARK, PINE]));
  });
  it.each([
    ['the same result twice', lead('r3', 'r3'), /differ|same/i],
    ['a result that is not there', lead('r3', 'r9'), /no result r9/],
  ])('refuses %s', async (_n, s, why) => {
    const b = await bind(ask, calls, s);
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.reason).toMatch(why);
  });
  it('refuses two results of different tools', async () => {
    const b = await bind(ask, [...calls, OW(PINE)], lead('r3', 'r5'));
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.reason).toMatch(/same tool/);
  });
  it('refuses a tool that has nothing to compare', async () => {
    const b = await bind(ask, [FA('Lark Labs Ltd'), FA('Pine Health Ltd')], lead('r1', 'r2'));
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.reason).toMatch(/company_view, owner_view or owners_of/);
  });
  it('refuses two results about the same company', async () => {
    const b = await bind(ask, [...calls, CV(LARK)], lead('r3', 'r5'));
    expect(b).toEqual({ ok: false, reason: 'a and b are about the same company.' });
  });
  it('compares two owners (owner_view): holdings and offices', async () => {
    const v = view(await bind('Compare Nadia Y. and Ostrel B.', [FA('Nadia Y.'), FA('Ostrel B.'), OV(NADIA), OV(id('Ostrel B.'))], spec('Here is how Nadia Y. and Ostrel B. compare.', [], [{ k: 'compare', a: 'r3', b: 'r4' }])));
    const facts = block(v, 'facts')!;
    expect(facts.sides.map((s) => s.text)).toEqual(['Nadia Y.', 'Ostrel B.']);
    expect(facts.rows.map((r) => r.label)).toEqual(expect.arrayContaining(['Holdings']));
  });
});

describe('chain block over owners_of (type 02)', () => {
  it('drops itself, with no refusal, when no owner path has two links (Brindle Group Plc has one direct owner)', async () => {
    const b = await bind('Who controls Brindle Group Plc?', [FA('Brindle Group Plc'), OW(BRINDLE_GROUP)], spec('Brindle Group Plc is controlled by {0}.', ['r2.1.who'], [{ k: 'chain', r: 'r2' }]));
    expect(view(b).blocks).toEqual([]);
  });
  it('still refuses a chain block over a result that is no owner list and has no chain', async () => {
    const b = await bind('Who holds the most?', [['top_owners', { k: 3 }]], spec('{0} holds the most.', ['r1.1.name'], [{ k: 'chain', r: 'r1' }]));
    expect(b).toEqual({ ok: false, reason: 'r1 is not a chain.' });
  });
});

describe('no model or vendor name in a card (owner #1046)', () => {
  it('refuses a lead that names Claude, which is no house word any more', async () => {
    const b = await bind('When was Lark Labs Ltd incorporated?', [FA('Lark Labs Ltd'), CV(LARK)], spec('Claude found that Lark Labs Ltd was incorporated on {0}.', ['r2.profile.incorporated'], [{ k: 'facts', r: 'r2' }]));
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.reason).toMatch(/names Claude/);
  });
});

describe('the 12 gallery specs that name demo companies bind to the demo data', () => {
  const calls: Record<number, { question: string; calls: Call[]; profile?: Record<number, Partial<CompanyProfile>> }> = {
    0: { question: 'When was Lark Labs Ltd incorporated?', calls: [FA('Lark Labs Ltd'), CV(LARK)] },
    2: { question: 'Who controls Brindle Property Ltd?', calls: [FA('Brindle Property Ltd'), OW(BRINDLE)] },
    4: { question: 'Qui contrôle Brindle Property Ltd ?', calls: [FA('Brindle Property Ltd'), OW(BRINDLE)] },
    6: { question: 'Compare Lark Labs Ltd and Pine Health Ltd', calls: [FA('Lark Labs Ltd'), FA('Pine Health Ltd'), CV(LARK), CV(PINE)] },
    8: { question: 'Which owners hold the most companies?', calls: [['top_owners', { k: 10 }]] },
    10: { question: 'What does Ostrel B. hold?', calls: [FA('Ostrel B.'), OV(id('Ostrel B.'))] },
  };
  it.each(Object.keys(calls).map(Number))('spec %i binds', async (i) => {
    const c = calls[i]!;
    const b = await bind(c.question, c.calls, GALLERY_SPECS[i]!, c.profile);
    expect(b.ok, b.ok ? '' : b.reason).toBe(true);
  });
});
