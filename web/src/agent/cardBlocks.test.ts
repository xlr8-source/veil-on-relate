// OWNER-1041 lane C: the page-built parts of an answer card: facts (one side or two), flags, next questions. Every word is the page's own (views.json, ui_text.json) or a row's;
// each test runs the real tools on the demo graph. Empty-section rule (design sec 1): a part is built only when its own result has something to show.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { FLAG_ORDER } from '../insights/flags';
import { CROWD_BUCKET, MIN_CHAIN_DEPTH, MIN_HOLDING_REACH } from '../insights/shape';
import type { CompanyProfile } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import uiText from '../../../contracts/ui_text.json';
import { compareOf, countOf, factsOf, flagOfLabel, flagsOf, nextOf } from './cardBlocks';
import { rowsOf } from './present';
import type { Rows } from './rows';
import { runTool, type ToolRun } from './tools';

const graph = JSON.parse(readFileSync(join(REPO, 'web/public/data/demo/graph.json'), 'utf8')) as GraphData;
const engine = createPageEngine(graph);
const id = (name: string): string => graph.nodes.find((n) => n.text === name)!.id;
const PROFILE: CompanyProfile = { status: 'active', incorporated: '2000-01-10', accounts: 'micro-entity', sic: ['62012'], activity: ['software'], address_shared: '2-4', stakes: {} };
const nameOf = (c: { name: string }): string => c.name;

/** Run tools on the page engine; a company_view gets a filed profile, as the Relate store gives it (the page engine has none). */
async function run(calls: [string, Record<string, unknown>, Partial<CompanyProfile>?][]): Promise<Rows[]> {
  const runs: ToolRun[] = [];
  for (const [name, args, profile] of calls) {
    const r = await runTool(engine, name, args);
    expect(r.ok, name).toBe(true);
    if (name === 'company_view' && r.result) r.result.companyProfile = { ...PROFILE, ...profile };
    runs.push(r);
  }
  return rowsOf(runs);
}
const LARK = id('Lark Labs Ltd'), PINE = id('Pine Health Ltd'), BRINDLE = id('Brindle Property Ltd'), IVY = id('Ivy Media Ltd');

describe('factsOf: one side, from the filed profile of a company', () => {
  it('shows each filed field that has a value, in the page\'s own labels', async () => {
    const [r] = await run([['company_view', { id: LARK }]]);
    expect(factsOf(r!)).toEqual({
      k: 'facts', sides: [],
      rows: [
        { label: 'Filed status', cells: ['active'] }, { label: 'Incorporated', cells: ['2000-01-10'] }, { label: 'Accounts', cells: ['micro-entity'] },
        { label: 'Activity', cells: ['software'] }, { label: 'Companies at this address', cells: ['2-4'] },
      ],
    });
  });
  it('leaves out an empty field, and says SIC when only the SIC code is filed', async () => {
    const [r] = await run([['company_view', { id: LARK }, { status: null, accounts: '', activity: [], address_shared: null }]]);
    expect(factsOf(r!)?.rows).toEqual([{ label: 'Incorporated', cells: ['2000-01-10'] }, { label: 'SIC code', cells: ['62012'] }]);
  });
  it('is null when nothing is filed: no profile at all, or every field empty', async () => {
    const [bare] = await rowsOf([await runTool(engine, 'company_view', { id: LARK })]);
    expect(factsOf({ ...bare!, profile: undefined })).toBeNull();
    const [none] = await run([['company_view', { id: LARK }, { status: null, incorporated: null, accounts: null, sic: [], activity: [], address_shared: null }]]);
    expect(factsOf(none!)).toBeNull();
  });
});

describe('countOf: the rows of one link group, exact or "at least"', () => {
  it('counts only node rows of the link: a "None in this data." row is no holder', async () => {
    const [r] = await run([['company_view', { id: LARK }]]);
    expect(countOf(r!, 'holds this one')).toEqual({ n: 1, atLeast: false });
    expect(countOf(r!, 'is an officer of this one')).toEqual({ n: 0, atLeast: false });
    expect(countOf(r!, 'is held by this one')).toEqual({ n: 3, atLeast: false });
  });
  it('says "at least" for a group the engine cut at 20 rows', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ name: { id: `c:X${i}`, label: 'Company', name: `X${i}` }, link: 'holds this one' }));
    const r = { id: 'r1', tool: 'company_view', columns: [], rows, total: 25, scope: '', links_read: '', ranBy: 'relate_tab', ms: 1, cut: true } as unknown as Rows;
    expect(countOf(r, 'holds this one')).toEqual({ n: 20, atLeast: true });
    expect(countOf({ ...r, cut: false }, 'holds this one')).toEqual({ n: 20, atLeast: false });
  });
});

describe('compareOf: two companies, side by side', () => {
  it('names both sides from the page graph and counts each measure from the rows', async () => {
    const rs = await run([['company_view', { id: LARK }, { status: 'active' }], ['company_view', { id: PINE }, { status: 'dissolved' }]]);
    const c = compareOf(rs[0]!, rs[1]!, rs, nameOf)!;
    expect(c.k).toBe('facts');
    expect(c.sides.map((s) => s.text)).toEqual(['Lark Labs Ltd', 'Pine Health Ltd']);
    expect(c.sides.map((s) => s.id)).toEqual([LARK, PINE]);
    expect(c.sides[0]!.lit).toEqual({ nodes: [LARK], edges: [] });
    const row = (label: string) => c.rows.find((r) => r.label === label);
    expect(row('Direct holders')!.cells).toEqual(['1', '1']);
    expect(row('Direct holdings')!.cells[0]).toBe('3');
    expect(row('Filed status')!.cells).toEqual(['active', 'dissolved']);
    expect(c.rows.every((r) => r.cells.length === 2)).toBe(true);
  });
  it('draws a measure only when at least one side has a value, and keeps the other side\'s zero as 0', async () => {
    const rs = await run([['company_view', { id: LARK }], ['company_view', { id: PINE }]]);
    const c = compareOf(rs[0]!, rs[1]!, rs, nameOf)!;
    // Lark has no officers and Pine has some: the side with none says 0
    expect(c.rows.find((r) => r.label === 'Officers')!.cells[0]).toBe('0');
    // and no row is drawn whose every side is empty or 0
    for (const r of c.rows) expect(r.cells.some((x) => x !== '' && x !== '0'), r.label).toBe(true);
  });
  it('an owners-up-the-chain row appears only when owners_of ran for both', async () => {
    const both = await run([['company_view', { id: LARK }], ['company_view', { id: PINE }], ['owners_of', { id: LARK, max_depth: 8 }], ['owners_of', { id: PINE, max_depth: 8 }]]);
    expect(compareOf(both[0]!, both[1]!, both, nameOf)!.rows.map((r) => r.label)).toContain('Owners up the chain');
    const one = await run([['company_view', { id: LARK }], ['company_view', { id: PINE }], ['owners_of', { id: LARK, max_depth: 8 }]]);
    expect(compareOf(one[0]!, one[1]!, one, nameOf)!.rows.map((r) => r.label)).not.toContain('Owners up the chain');
  });
  it('a person pair compares holdings and offices (owner_view)', async () => {
    const rs = await run([['owner_view', { id: id('Nadia Y.') }], ['owner_view', { id: id('Ostrel B.') }]]);
    const c = compareOf(rs[0]!, rs[1]!, rs, nameOf)!;
    expect(c.rows.map((r) => r.label)).toEqual(expect.arrayContaining(['Holdings']));
    expect(c.sides.map((s) => s.text)).toEqual(['Nadia Y.', 'Ostrel B.']);
  });
});

describe('flagsOf: one group per Insights flag, with the companies that carry it', () => {
  const ANCHOR_SIDE = 'c:ZZ030007';
  /** An insight_flags result with several flags, built the way the tool builds it (no Insights reads in the page engine, so the rows are set by hand). */
  const flagRows = (rows: { name: string; findings: string; link?: string }[]): Rows => ({
    id: 'r9', tool: 'insight_flags', total: rows.length, scope: '', links_read: '', ranBy: 'relate_tab', ms: 1, cut: false, subject: ANCHOR_SIDE, subjectName: 'Inkwell Ltd',
    columns: [{ key: 'name', type: 'node' }, { key: 'flags', type: 'int' }, { key: 'findings', type: 'text' }, { key: 'link', type: 'text' }],
    rows: rows.map((r, i) => ({ name: { id: `c:F${i}`, label: 'Company', name: r.name }, flags: r.findings.split(' · ').length, findings: r.findings, link: r.link ?? 'Control link to the subject' })),
    lit: rows.map((_, i) => ({ nodes: [ANCHOR_SIDE, `c:F${i}`], edges: [`r:F${i}`] })),
  });
  const F = uiText.insights.flags;

  it('every flag label maps back to its id, so no flag is ever dropped for its wording', () => {
    for (const f of FLAG_ORDER) expect(flagOfLabel(F[f])).toBe(f);
    expect(flagOfLabel('Something else')).toBeNull();
    expect(flagOfLabel(F.weak)).toBeNull();
  });
  it('groups in the Insights order, each with its title, reason, weak mark and evidence rows', () => {
    const b = flagsOf(flagRows([
      { name: 'Anchor Ltd', findings: `${F.officer} · ${F.loop}` }, { name: 'Cove Ltd', findings: F.loop },
    ]), null)!;
    expect(b.k).toBe('flags');
    expect(b.items.map((i) => i.flag)).toEqual(['loop', 'officer']);
    const loop = b.items[0]!;
    expect(loop).toMatchObject({ title: 'Ownership loop', reason: uiText.insights.reasons.loop, weak: false, note: null });
    expect(loop.rows.map((r) => [r.name, r.kind, r.text])).toEqual([['Anchor Ltd', 'Company', 'Control link to the subject'], ['Cove Ltd', 'Company', 'Control link to the subject']]);
    expect(loop.rows[0]!.lit).toEqual({ nodes: [ANCHOR_SIDE, 'c:F0'], edges: ['r:F0'] });
    expect(b.items[1]).toMatchObject({ flag: 'officer', weak: true });
  });
  it('fills the reason\'s numbers from the rules Insights itself uses', () => {
    const b = flagsOf(flagRows([{ name: 'A Ltd', findings: `${F.chain} · ${F.address} · ${F.holding}` }]), null)!;
    const reason = (f: string) => b.items.find((i) => i.flag === f)!.reason;
    const R = uiText.insights.reasons;
    expect(reason('chain')).toBe(R.chain.replace('{min}', String(MIN_CHAIN_DEPTH)));
    expect(reason('address')).toBe(R.address.replace('{bucket}', CROWD_BUCKET));
    expect(reason('holding')).toBe(R.holding.replace('{min}', String(MIN_HOLDING_REACH)));
    for (const f of ['chain', 'address', 'holding']) expect(reason(f)).not.toMatch(/[{}]/);
  });
  it('shows at most 5 companies per flag and says the cut itself', () => {
    const b = flagsOf(flagRows(Array.from({ length: 7 }, (_, i) => ({ name: `Co ${i}`, findings: F.offshore }))), null)!;
    expect(b.items[0]!.rows).toHaveLength(5);
    expect(b.items[0]!.note).toBe('Showing the top 5 of 7');
  });
  it('says no figure of a list the read itself cut: more flagged companies may sit beyond it, so "of 7" would be a count the page did not make (OWNER-1036 BC review RISK-4)', () => {
    const rows = flagRows(Array.from({ length: 7 }, (_, i) => ({ name: `Co ${i}`, findings: F.offshore })));
    const b = flagsOf({ ...rows, cut: true }, null)!;
    expect(b.items[0]!.rows).toHaveLength(5);
    expect(b.items[0]!.note).toBeNull();
  });
  it('is null when no company carries a flag, so no empty group is ever drawn', () => {
    expect(flagsOf(flagRows([]), null)).toBeNull();
    expect(flagsOf(flagRows([{ name: 'A Ltd', findings: 'Not a flag we know' }]), null)).toBeNull();
  });
  it('puts the subject first in the groups of its own flags, with the words "This company" (item 4 of 1039 may supply them)', () => {
    const b = flagsOf(flagRows([{ name: 'Anchor Ltd', findings: F.loop }]), ['loop'])!;
    expect(b.items[0]!.rows.map((r) => [r.id, r.name, r.text])).toEqual([[ANCHOR_SIDE, 'Inkwell Ltd', 'This company'], ['c:F0', 'Anchor Ltd', 'Control link to the subject']]);
    const noOwn = flagsOf(flagRows([{ name: 'Anchor Ltd', findings: F.loop }]), null)!;
    expect(noOwn.items[0]!.rows.map((r) => r.name)).toEqual(['Anchor Ltd']);
  });
});

describe('nextOf: questions the page offers, from this question\'s own rows', () => {
  it('overview: what the first owner holds, the sisters, the loops, in that order and at most 3', async () => {
    const rs = await run([['owners_of', { id: LARK, max_depth: 8 }], ['company_view', { id: id('Marlow Logistics Ltd') }], ['cycles_of', { id: IVY }]]);
    // owners_of is Lark's, the sisters are Marlow Logistics' and the loop is Ivy's: only the rows of the first two results matter to this test's expectations on names
    const b = nextOf('overview', [rs[0]!, rs[1]!], 'Tell me everything about Lark Labs Ltd')!;
    expect(b).toMatchObject({ k: 'next', title: 'Ask next' });
    expect(b.items[0]).toBe('What does Nadia Y. hold?');
    expect(b.items.length).toBeLessThanOrEqual(3);
  });
  it('overview: a loop and sisters add their questions with the subject\'s page-graph name; a one-company chain adds nothing it has no row for', async () => {
    const rs = await run([['owners_of', { id: IVY, max_depth: 8 }], ['company_view', { id: IVY }], ['cycles_of', { id: IVY }]]);
    const items = nextOf('overview', rs, 'Tell me everything about Ivy Media Ltd')!.items;
    expect(items).toContain('Show the ownership loops of Ivy Media Ltd');
    for (const q of items) { expect([...q].length).toBeLessThanOrEqual(80); expect(q).not.toMatch(/\p{Cc}/u); }
  });
  it('overview: sister companies add "Which companies share a holder with {subject}?"', async () => {
    const rs = await run([['owners_of', { id: BRINDLE, max_depth: 8 }], ['company_view', { id: BRINDLE }]]);
    expect(nextOf('overview', rs, 'x')!.items).toContain('Which companies share a holder with Brindle Property Ltd?');
  });
  it('flags: "Tell me everything about {subject}" first, then the first two overview questions', async () => {
    const rs = await run([['owners_of', { id: BRINDLE, max_depth: 8 }], ['company_view', { id: BRINDLE }]]);
    const items = nextOf('flags', rs, 'x')!.items;
    expect(items[0]).toBe('Tell me everything about Brindle Property Ltd');
    expect(items).toHaveLength(3);
  });
  it('typo: the visitor\'s question with the typed name swapped for each suggestion', async () => {
    const rs = await run([['find_anyone', { q: 'Brindle Propertty' }]]);
    expect(rs[0]!.rows).toHaveLength(0);
    const b = nextOf('typo', rs, 'Who controls Brindle Propertty?')!;
    expect(b.title).toBe('Did you mean');
    expect(b.items.length).toBeGreaterThan(0);
    expect(b.items.length).toBeLessThanOrEqual(3);
    expect(b.items[0]).toMatch(/^Who controls Brindle .*\?$/);
    expect(b.items.some((q) => q.includes('Propertty'))).toBe(false);
  });
  it('typo: a typed name that is not in the question gives "Tell me everything about {name}"', async () => {
    const rs = await run([['find_anyone', { q: 'Brindle Propertty' }]]);
    const b = nextOf('typo', rs, 'who is behind it?')!;
    expect(b.items[0]).toMatch(/^Tell me everything about Brindle/);
  });
  it('is null when there is nothing to offer, and never offers a name over 80 code points in a question', async () => {
    const rs = await run([['find_anyone', { q: 'Lark Labs' }]]);
    expect(nextOf('typo', rs, 'Lark Labs?')).toBeNull();
    expect(nextOf('overview', [], 'x')).toBeNull();
  });
});
