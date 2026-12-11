// OWNER-1036 B: the company profile of a broad question. The page runs the existing fixed queries for the one company the question is about and draws
// ONE card with short sections, in the page's own words and only what the loaded data holds. Run on the real demo graph through the real tools.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { parseRecord } from '../insights/run';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine, uiPayload } from '../relate/pageEngine';
import type { Table, TableRow } from '../contracts/ui';
import { companyOf, profileView, runProfile } from './profile';
import { groupRows } from './viewParts';
import type { Rows } from './rows';
import { runTool, type ToolRun } from './tools';
import type { BoundBlock, BoundView } from './viewParts';

const demo = join(REPO, 'web/public/data/demo');
const graph = JSON.parse(readFileSync(join(demo, 'graph.json'), 'utf8')) as GraphData;
const record = parseRecord(JSON.parse(readFileSync(join(demo, 'insights-run.json'), 'utf8')))!;
const id = (name: string): string => graph.nodes.find((n) => n.text === name)!.id;
const LARK = id('Lark Labs Ltd');
const IVY = id('Ivy Media Ltd');       // sits in one ownership loop
const PINE = id('Pine Health Ltd');    // an owner outside the UK (Cayman Islands)
const ANCHOR_SIDE = 'c:ZZ030007';      // directly linked to Anchor Ltd, which carries two Insights flags

const page = createPageEngine(graph);
/** An engine that answers the Insights reads from the recorded run, for one subject, as defaultViewColumns.test.ts does. */
const withReads = (subject: string): RelateEngine => ({
  ...page, ranBy: 'relate_tab',
  async query(ref, params) {
    if (ref.source !== 'helper') return null;
    const recorded = record.queries[ref.id as keyof typeof record.queries];
    const rows = recorded?.rows ?? graph.edges.filter((e) => (ref.id === 'nbr_typed_out' ? e.src === subject : e.dst === subject))
      .map((e) => ({ r: e.id, t: e.type, a: subject, b: e.src === subject ? e.dst : e.src }));
    return { rows, columns: [], truncated: false, ms: 1, wall_ms: 1, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_cached', text: '', params };
  },
});

/** What a broad question's turn leaves: the one company named, read once the way the model reads it, then the profile set. */
async function profile(engine: RelateEngine, company: string, focus?: 'overview' | 'flags'): Promise<{ tools: ToolRun[]; view: BoundView }> {
  const tools = [await runTool(engine, 'owners_of', { id: company, max_depth: 3 })];
  await runProfile(engine, tools, company);
  const view = profileView(tools, engine, focus);
  if (!view) throw new Error('no profile view');
  return { tools, view };
}
const titles = (v: BoundView): string[] => v.blocks.flatMap((b) => (b.k === 'section' ? [b.title] : []));
const rowsOf = (v: BoundView, title: string): { name: string; text: string }[] => {
  const at = v.blocks.findIndex((b) => b.k === 'section' && b.title === title);
  const next = v.blocks[at + 1] as BoundBlock | undefined;
  if (next?.k === 'ranked') return next.rows;
  return [];
};

describe('runProfile: the fixed queries of the profile set, run for one company', () => {
  it('runs owners up the chain (8 layers), the company view, jurisdictions, loops and flags, each on the company asked about', async () => {
    const { tools } = await profile(page, LARK);
    expect(tools.map((t) => t.name)).toEqual(['owners_of', 'owners_of', 'company_view', 'outside_uk', 'cycles_of', 'insight_flags']);
    expect(tools.slice(1, 5).map((t) => t.ok)).toEqual([true, true, true, true]);
    const subjects = tools.slice(1, 5).map((t) => { const a = t.result!.args as { id?: string; company?: string }; return a.id ?? a.company; });
    expect(subjects).toEqual([LARK, LARK, LARK, LARK]);
    expect((tools[1]!.result!.args as { n?: number }).n).toBe(8);
  });
  it('asks for nothing but the fixed tools: no written Cypher', async () => {
    const { tools } = await profile(page, LARK);
    expect(tools.some((t) => t.name === 'read_cypher')).toBe(false);
  });
});

describe('profileView: one card, short sections, only what the data holds', () => {
  it('Lark Labs Ltd: the control chain, then owners, holders and holdings, and what the register says about control', async () => {
    const { view } = await profile(page, LARK);
    expect(view.lead).toBe('Nadia Y. controls Lark Labs Ltd through Heath Engineering Ltd: 2 links, each 75 percent or more.');
    expect(titles(view)).toEqual(['Control chain', 'Owners up the chain', 'Direct holders', 'Direct holdings']);
    const owners = rowsOf(view, 'Owners up the chain');
    expect(owners.map((r) => r.name)).toEqual(['Nadia Y.']);
    expect(owners[0]!.text).toContain('Nadia Y. → Heath Engineering Ltd → Lark Labs Ltd');
    expect(owners[0]!.text).toContain('beneficial owner (by the register\'s test)');
    expect(rowsOf(view, 'Direct holders').map((r) => r.name)).toEqual(['Heath Engineering Ltd']);
    expect(rowsOf(view, 'Direct holdings').map((r) => r.name)).toEqual(['Ember Software Ltd', 'Harrow Wood Labs Ltd', 'Pebble Vale Foods Ltd']);
    expect(view.more).toContain('Heath Engineering Ltd holds control of Lark Labs Ltd');
  });
  it('is in the design\'s order: tiles, the chain, the owners, one section per link group, then the next questions', async () => {
    const { view } = await profile(page, LARK);
    expect(view.blocks.map((b) => b.k)).toEqual(['stat', 'stat', 'stat', 'section', 'chain', 'section', 'ranked', 'section', 'ranked', 'section', 'ranked', 'next']);
    const chain = view.blocks.find((b) => b.k === 'chain') as { chain: { hops: { node: { text: string } }[] } };
    expect(chain.chain.hops.map((h) => h.node.text)).toEqual(['Nadia Y.', 'Heath Engineering Ltd', 'Lark Labs Ltd']);
    expect((view.blocks.at(-1) as { items: string[] }).items).toEqual(['What does Nadia Y. hold?']);
  });
  it('the tiles are counts of 1 or more, in the design\'s order, with one shared scope line; a count of 0 draws no tile', async () => {
    const { view } = await profile(page, LARK);
    const tiles = view.blocks.flatMap((b) => (b.k === 'stat' ? [b] : []));
    expect(tiles.map((t) => [t.text, t.label])).toEqual([['1', 'owners up the chain'], ['1', 'direct holders'], ['3', 'direct holdings']]);
    expect(new Set(tiles.map((t) => t.scope))).toEqual(new Set(['Counted in this data, within 8 layers.']));
  });
  it('the filed facts are one block after the tiles, and status and incorporation are said there, not again in `more`', async () => {
    const { tools } = await profile(page, LARK);
    const company = tools.filter((t) => t.name === 'company_view').at(-1)!;
    company.result!.companyProfile = { status: 'active', incorporated: '2000-01-10', accounts: 'micro-entity', sic: ['62012'], activity: ['software'], address_shared: '1', stakes: {} };
    const view = profileView(tools, page)!;
    expect(view.blocks.map((b) => b.k).slice(0, 5)).toEqual(['stat', 'stat', 'stat', 'facts', 'section']);
    expect((view.blocks[3] as { rows: { label: string; cells: string[] }[] }).rows.map((r) => [r.label, r.cells[0]])).toEqual([
      ['Filed status', 'active'], ['Incorporated', '2000-01-10'], ['Accounts', 'micro-entity'], ['Activity', 'software'], ['Companies at this address', '1'],
    ]);
    expect(view.more).not.toMatch(/active|2000-01-10|status|ncorporated/);
  });
  it('says what it checked and found nothing for, in the engine\'s own words, and draws no section for it', async () => {
    const { view } = await profile(page, LARK);
    // each sentence ends where it ends: the engine's control sentence has no full stop of its own
    expect(view.more).toBe('Heath Engineering Ltd holds control of Lark Labs Ltd through 75% or more of shares, plus the right to appoint most directors. '
      + 'No owner outside the UK found within 8 layers. No ownership loop found within 8 layers.');
    expect(titles(view)).not.toContain('Owners outside the UK');
    expect(titles(view)).not.toContain('Ownership loops');
  });
  it('is one view: a lead, a footer rule, and every node it names lit on the graph', async () => {
    const { view } = await profile(page, LARK);
    expect(view.blocks.filter((b) => b.k === 'section').length).toBeGreaterThan(0);
    expect(view.lit.nodes).toEqual(expect.arrayContaining([LARK, 'p:W0156', id('Heath Engineering Ltd'), id('Ember Software Ltd')]));
  });
  it('Pine Health Ltd: an owner outside the UK is a section with its country', async () => {
    const { view } = await profile(page, PINE);
    const out = rowsOf(view, 'Owners outside the UK');
    expect(out.map((r) => r.name)).toEqual(['Halloran Capital Limited']);
    expect(out[0]!.text).toContain('Cayman Islands');
  });
  it('Ivy Media Ltd: a loop is a section, and the owners have no single controller', async () => {
    const { view } = await profile(page, IVY);
    const loop = view.blocks.find((b) => b.k === 'table');
    expect(titles(view)).toContain('Ownership loops');
    expect(JSON.stringify(loop)).toContain('Ivy Media Ltd → Kestrel Brook Storage Ltd → Ivy Media Ltd');
    expect(view.more).toContain('No single person or company holds control in this data.');
  });
  it('flags: a flags block, one group per flag, only for linked companies that carry one, under a "Red flags" section', async () => {
    const { view } = await profile(withReads(ANCHOR_SIDE), ANCHOR_SIDE);
    const at = view.blocks.findIndex((b) => b.k === 'section' && b.title === 'Red flags');
    expect(at).toBeGreaterThan(0);
    const flags = view.blocks[at + 1] as { k: string; items: { flag: string; title: string; rows: { name: string; text: string }[] }[] };
    expect(flags.k).toBe('flags');
    expect(flags.items.map((i) => i.title)).toEqual(['Ownership loop', 'Long chain', 'Nominee or busy officer']);
    expect(flags.items[0]!.rows.map((r) => r.name)).toEqual(['Quill Ltd', 'Anchor Ltd']);
    expect(flags.items[0]!.rows.map((r) => r.text)).toEqual(['Control link from the subject', 'Control link to the subject']);
    expect(view.blocks.at(-1)!.k).toBe('next');
  });
  it('flags: a linked company with no flag is in no group', async () => {
    const HALDEN = 'c:ZZ030011'; // Halden Land Ltd carries one flag; three of its linked companies carry none
    const { view } = await profile(withReads(HALDEN), HALDEN);
    const at = view.blocks.findIndex((b) => b.k === 'section' && b.title === 'Red flags');
    const flags = view.blocks[at + 1] as { items: { flag: string; rows: { name: string }[]; note: string | null }[] };
    expect(flags.items.map((i) => [i.flag, i.rows.map((r) => r.name), i.note])).toEqual([['chain', ['Halden Land Ltd'], null]]);
  });
  it('an upload-sized graph with no officer links: draws only the sections its data holds', async () => {
    const small: GraphData = {
      nodes: [
        { id: 'c:U1', label: 'Company', text: 'Upload One Ltd', sub: 'U1', badge: null }, { id: 'c:U2', label: 'Company', text: 'Upload Two Ltd', sub: 'U2', badge: null },
        { id: 'p:U3', label: 'Person', text: 'Una P.', sub: 'U3', badge: null },
      ],
      edges: [
        { id: 'r:U1', type: 'CONTROLS', src: 'c:U2', dst: 'c:U1', lo: 5001, hi: 7499, text: 'more than 50 and under 75 percent' },
        { id: 'r:U2', type: 'CONTROLS', src: 'p:U3', dst: 'c:U2', lo: 5001, hi: 7499, text: 'more than 50 and under 75 percent' },
      ],
    } as unknown as GraphData;
    const { view } = await profile(createPageEngine(small), 'c:U1');
    expect(view.lead).toBe('Una P. controls Upload One Ltd through Upload Two Ltd: 2 links, each more than 50 percent.');
    expect(rowsOf(view, 'Owners up the chain').map((r) => r.name)).toEqual(['Una P.']);
    expect(rowsOf(view, 'Direct holders').map((r) => r.name)).toEqual(['Upload Two Ltd']);
    expect(titles(view)).toEqual(['Control chain', 'Owners up the chain', 'Direct holders']);
  });
  it('a company whose owners are all one link away draws no chain section', async () => {
    const { view } = await profile(page, id('Brindle Group Plc'));
    expect(titles(view)).not.toContain('Control chain');
    expect(view.blocks.some((b) => b.k === 'chain')).toBe(false);
    expect(titles(view)).toContain('Owners up the chain');
  });
  it('is null when no query of the set read anything', () => {
    expect(profileView([{ name: 'owners_of', ok: false, result: null, error: { code: 'failed', message: 'x' } }], page)).toBeNull();
  });
});

describe('profileView with focus flags: the red-flags card (type 05)', () => {
  it('opens with the flags, then loops, outside, the chain and the owners, then next; no tiles, no facts, no holder groups', async () => {
    const { view } = await profile(withReads(ANCHOR_SIDE), ANCHOR_SIDE, 'flags');
    const kinds = view.blocks.map((b) => b.k);
    expect(kinds.slice(0, 2)).toEqual(['section', 'flags']);
    expect(kinds).not.toContain('stat');
    expect(kinds).not.toContain('facts');
    for (const t of ['Direct holders', 'Direct holdings', 'Officers', 'Sister companies']) expect(titles(view)).not.toContain(t);
    expect(titles(view)[0]).toBe('Red flags');
    expect(kinds.at(-1)).toBe('next');
  });
  it('the fixed lead counts the linked companies that carry a flag, and names the subject', async () => {
    expect((await profile(withReads(ANCHOR_SIDE), ANCHOR_SIDE, 'flags')).view.lead).toBe('2 companies linked to Inkwell Ltd carry Insights flags.');
    expect((await profile(withReads('c:ZZ030011'), 'c:ZZ030011', 'flags')).view.lead).toBe('One company linked to Halden Partners Holdings Ltd carries Insights flags.');
  });
  it('says plainly when no linked company carries a flag, and draws no flag section', async () => {
    const tools = [await runTool(page, 'owners_of', { id: LARK, max_depth: 8 }), flagsRun(0, false)];
    const view = profileView(tools, page, 'flags')!;
    expect(view.lead).toBe('No Insights flags on companies linked to Lark Labs Ltd.');
    expect(view.blocks.some((b) => b.k === 'flags')).toBe(false);
    expect(titles(view)).not.toContain('Red flags');
  });
  it('on an engine with no Insights reads the flags section is absent and the lead is the overview lead', async () => {
    const { view } = await profile(page, LARK, 'flags');
    expect(view.lead).toBe('Nadia Y. controls Lark Labs Ltd through Heath Engineering Ltd: 2 links, each 75 percent or more.');
    expect(titles(view)).not.toContain('Red flags');
  });
  it('the overview focus is the default, and the card for it keeps the overview lead even where flags are read', async () => {
    const { view } = await profile(withReads(ANCHOR_SIDE), ANCHOR_SIDE);
    expect(view.lead).not.toMatch(/Insights flags/);
    expect(view.blocks.map((b) => b.k)).toContain('stat');
  });
});

/** An insight_flags run as the tool builds it: 40 linked companies of which `shown` are listed (all flagged when `flagged`), cut at that many. */
function flagsRun(shown: number, cut: boolean, flagged = true): ToolRun {
  const rows: TableRow[] = Array.from({ length: shown }, (_, i) => ({
    key: `f${i}`, node: `c:H${i}`, cells: { name: { id: `c:H${i}`, label: 'Company', text: `Hub Link ${i} Ltd`, sub: null, badge: null }, flags: flagged ? 2 : 0, findings: flagged ? 'Ownership loop · Nominee or busy officer' : '', link: 'Control link to the subject' },
    on_click: null, on_hover: null,
  }));
  const table: Table = {
    kind: 'table', key: 'c0', title: 'Insights flags', variant: 'ranked', refs: { nodes: [], edges: [] }, truncated: cut,
    columns: [{ key: 'name', label: 'Company', type: 'node', sortable: false }, { key: 'flags', label: 'Flags', type: 'int', sortable: false }, { key: 'findings', label: 'Insights flags', type: 'text', sortable: false }, { key: 'link', label: 'Direct link', type: 'text', sortable: false }],
    rows, sort: { key: 'flags', order: 'desc' }, total: cut ? 40 : shown,
  };
  const sync = { highlight: { nodes: [], edges: [] }, focus: null, glow: [] };
  return {
    name: 'insight_flags', ok: true, error: null, total: cut ? 40 : shown, scope: 'Directly linked companies, ranked by their Insights flag count.',
    result: { template: 'insight_flags', args: { id: LARK, k: 10 }, ranBy: 'relate_tab', ms: 1, total: cut ? 40 : shown, scope: '', ui: uiPayload('insight_flags', null, [table], sync) },
  } as unknown as ToolRun;
}

describe('profileView: the flags never state a figure the page did not count (OWNER-1036 BC review RISK-4)', () => {
  // 40 linked companies, the 10 shown all carry a flag: more flagged ones may sit beyond the cut
  it('a cut list whose every row is flagged: the groups say no "of N", and the focus-flags lead states no count', async () => {
    const owners = await runTool(page, 'owners_of', { id: LARK, max_depth: 8 });
    const view = profileView([owners, flagsRun(10, true)], page)!;
    const at = view.blocks.findIndex((b) => b.k === 'section' && b.title === 'Red flags');
    const flags = view.blocks[at + 1] as { items: { rows: unknown[]; note: string | null }[] };
    expect(flags.items.length).toBeGreaterThan(0);
    for (const item of flags.items) { expect(item.rows).toHaveLength(5); expect(item.note).toBeNull(); }
    const focus = profileView([owners, flagsRun(10, true)], page, 'flags')!;
    expect(focus.lead).toBe('Nadia Y. controls Lark Labs Ltd through Heath Engineering Ltd: 2 links, each 75 percent or more.');
    expect(JSON.stringify(focus)).not.toMatch(/\b40\b/);
  });
  it('a list that is not cut counts exactly: "of 7" and the lead say 7', async () => {
    const owners = await runTool(page, 'owners_of', { id: LARK, max_depth: 8 });
    const view = profileView([owners, flagsRun(7, false)], page, 'flags')!;
    expect(view.lead).toBe('7 companies linked to Lark Labs Ltd carry Insights flags.');
    const flags = view.blocks.find((b) => b.k === 'flags') as { items: { note: string | null }[] };
    expect(flags.items[0]!.note).toBe('Showing the top 5 of 7');
  });
});

describe('groupRows: a group named like an object key is still a title', () => {
  it('words a group by its own text, whatever the text is', () => {
    const rows: Rows = {
      id: 'r1', tool: 'read_cypher', columns: [{ key: 'name', type: 'node' }, { key: 'group', type: 'text' }], total: 1, scope: '', links_read: '', ranBy: 'relate_tab', ms: 1, cut: false,
      rows: [{ name: { id: 'c:A', label: 'Company', name: 'A Ltd' }, group: 'constructor' }],
    };
    expect(groupRows(rows, 'group', 'name', (c) => c.name)!.map((g) => g.title)).toEqual(['Constructor']);
  });
});

describe('companyOf: the one company a broad question is about', () => {
  const find = (q: string) => runTool(page, 'find_anyone', { q, k: 5 });
  it('is the subject of a company tool the model ran', async () => {
    expect(companyOf([await runTool(page, 'owners_of', { id: LARK, max_depth: 8 })])).toBe(LARK);
    expect(companyOf([await runTool(page, 'company_view', { id: LARK })])).toBe(LARK);
  });
  it('is the one company a name search found, whatever Ltd or Limited the visitor typed', async () => {
    expect(companyOf([await find('Lark Labs Limited')])).toBe(LARK);
  });
  it('is null for a name that matches several, none, a person, or two different companies', async () => {
    expect(companyOf([await find('Lark')])).toBeNull();
    expect(companyOf([await find('zzz qqq nothing')])).toBeNull();
    expect(companyOf([await runTool(page, 'owner_view', { id: 'p:W0156', k: 5 })])).toBeNull();
    expect(companyOf([await runTool(page, 'owners_of', { id: LARK, max_depth: 8 }), await runTool(page, 'owners_of', { id: IVY, max_depth: 8 })])).toBeNull();
    expect(companyOf([])).toBeNull();
  });
  it('is null when the name search was cut to fewer hits than it matched (k 1 of several): the one shown is not the one the visitor picked', async () => {
    expect(companyOf([await runTool(page, 'find_anyone', { q: 'Park', k: 1 })])).toBeNull();
  });
  it('is null when a path between two companies was read: its other end is a second company', async () => {
    const link = await runTool(page, 'path_between', { a: LARK, b: IVY });
    expect(link.ok).toBe(true);
    expect(companyOf([await runTool(page, 'company_view', { id: LARK }), link])).toBeNull();
  });
  it('is null when a person was read next to the company', async () => {
    expect(companyOf([await runTool(page, 'owners_of', { id: LARK, max_depth: 8 }), await runTool(page, 'owner_view', { id: 'p:W0156', k: 5 })])).toBeNull();
  });
});
