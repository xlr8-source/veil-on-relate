// AI-BRAIN-PREP (D-31 + #414 + #415, design sec 1 tool table, sec 8 pack rows O4/O5/A1/F1/W1/S2/S3): the three tier-1 tools the demo pack needs and
// today's engine lacks: owner_view, company_view, recall_previous, and suggest_companies `intent`. Oracles are computed here from graph.json by plain
// counting, never typed. The tests do not fix the page layout (that is B5b): they pin which nodes the result must carry, the total, and the words.
// NOT FOR MERGE UNTIL IMPLEMENTED: red today (there is no tool by those names; suggest_companies takes no intent).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { Table } from '../contracts/ui';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { CHAT } from './contract';
import { createSession } from './session';
import { renderForModel } from './render';
import { runTool, type ToolRun } from './tools';

const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(graph);
const HARLOW = 'e:W0500';   // Harlow Corporate Services Limited: 41 officer links, no control links
const ZORVEX = 'p:W0009';   // Zorvex Q.: 120 control links
const ALDER = 'c:ZZ030047';  // Alder Bridge Construction Ltd: held by Cascade Foods Inc. only, no officers
const CASCADE = 'e:W0006';
const BANNED = /\b(knows?|friends?|associates?|acquaint\w*)\b|relationship with|close to/i; // #415: "never say knows; say what the row says"

const ids = (x: unknown): Set<string> => new Set(JSON.stringify(x).match(/\b[cpe]:[A-Za-z0-9]+\b/g) ?? []);
const mentioned = (r: ToolRun): Set<string> => ids(r.result && !Array.isArray(r.result) ? r.result.ui : r.result);
const out = (id: string, type: 'CONTROLS' | 'OFFICER_OF') => graph.edges.filter((e) => e.type === type && e.src === id);
const into = (id: string) => graph.edges.filter((e) => e.dst === id);
const tableNodes = (r: ToolRun): (string | null)[] => {
  const t = (r.result && !Array.isArray(r.result) ? r.result.ui.components : []).find((c): c is Table => c.kind === 'table');
  return t ? t.rows.map((row) => row.node) : [];
};

describe('the tool list (design sec 1; owner answers to Q1-Q16 kept the design defaults)', () => {
  const names = CHAT.tools.map((t) => t.name);
  it('adds owner_view(id, k 1..50 default 12), company_view(id) and recall_previous() as flat schemas', () => {
    const o = CHAT.tools.find((t) => t.name === 'owner_view');
    expect(o, 'chat.json must declare owner_view').toBeDefined();
    expect(o!.input_schema.required).toEqual(['id']);
    expect(o!.input_schema.properties.k).toMatchObject({ type: 'integer', minimum: 1, maximum: 50, default: 12 });
    expect(CHAT.tools.find((t) => t.name === 'company_view')?.input_schema.required).toEqual(['id']);
    const r = CHAT.tools.find((t) => t.name === 'recall_previous');
    expect(r, 'chat.json must declare recall_previous').toBeDefined();
    expect(r!.input_schema.required).toEqual([]);
    expect(Object.keys(r!.input_schema.properties)).toEqual([]);
  });
  it('drops find_company from the model\'s list: find_anyone is the one name lookup (live FAIL 1)', () => {
    expect(names).toContain('find_anyone');
    expect(names).not.toContain('find_company');
  });
});

describe('owner_view: what an owner owns and who they share companies with (#415 items 1-4, pack W1 and F1)', () => {
  it('Harlow Corporate Services: total is its 41 officer links, and the first k are shown', async () => {
    const r = await runTool(engine, 'owner_view', { id: HARLOW, k: 12 });
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    expect(r.total).toBe(out(HARLOW, 'OFFICER_OF').length + out(HARLOW, 'CONTROLS').length);
    expect(r.total).toBe(41);
    const companies = [...mentioned(r)].filter((i) => out(HARLOW, 'OFFICER_OF').some((e) => e.dst === i));
    expect(companies.length).toBeGreaterThanOrEqual(12);
  });

  it('Zorvex Q.: total 120, and the shown holdings are the strongest by stake (ties free: nothing hidden is stronger than anything shown)', async () => {
    const r = await runTool(engine, 'owner_view', { id: ZORVEX, k: 12 });
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    expect(r.total).toBe(120);
    const seen = mentioned(r);
    const holds = out(ZORVEX, 'CONTROLS').map((e) => ({ dst: e.dst, lo: (e as { lo?: number }).lo ?? 0 }));
    const shown = holds.filter((h) => seen.has(h.dst));
    const hidden = holds.filter((h) => !seen.has(h.dst));
    expect(shown.length).toBeGreaterThanOrEqual(12);
    expect(hidden.length).toBeGreaterThan(0);
    expect(Math.min(...shown.map((h) => h.lo))).toBeGreaterThanOrEqual(Math.max(...hidden.map((h) => h.lo)));
  });

  it('"who they share companies with" (depth <= 2): at least one co-officer or co-holder of Harlow\'s companies is on the answer', async () => {
    const r = await runTool(engine, 'owner_view', { id: HARLOW, k: 12 });
    expect(r.ok).toBe(true);
    const own = new Set([HARLOW, ...out(HARLOW, 'OFFICER_OF').map((e) => e.dst)]);
    const sharers = new Set(out(HARLOW, 'OFFICER_OF').flatMap((e) => into(e.dst).map((l) => l.src)).filter((i) => !own.has(i)));
    expect(sharers.size).toBeGreaterThan(0);
    expect([...mentioned(r)].some((i) => sharers.has(i))).toBe(true);
  });

  it('never says "knows"; it says what the row says (#415 hard rule), in the result and in what the model reads', async () => {
    const r = await runTool(engine, 'owner_view', { id: HARLOW, k: 12 });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.result)).not.toMatch(BANNED);
    expect(renderForModel(r)).not.toMatch(BANNED);
    expect(r.scope ?? '').not.toBe('');
  });

  it('an id that is not a node is not_found, and a bad k is bad_args (as every tool)', async () => {
    expect((await runTool(engine, 'owner_view', { id: 'e:NOPE1' })).error?.code).toBe('not_found');
    expect((await runTool(engine, 'owner_view', { id: HARLOW, k: 51 })).error?.code).toBe('bad_args');
  });
});

describe('company_view: everything about one company in one call (pack A1, live Alder Bridge)', () => {
  it('Alder Bridge Construction Ltd: its holder and all 3 sister companies the holder also holds are on the answer', async () => {
    const r = await runTool(engine, 'company_view', { id: ALDER });
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    const sisters = out(CASCADE, 'CONTROLS').map((e) => e.dst).filter((d) => d !== ALDER);
    expect(sisters).toHaveLength(3);
    const seen = mentioned(r);
    expect(seen.has(CASCADE)).toBe(true);
    for (const s of sisters) expect(seen.has(s), `sister ${s}`).toBe(true);
  });
  it('an empty group says so: Alder Bridge has no officers, and the answer says "None in this data."', async () => {
    const r = await runTool(engine, 'company_view', { id: ALDER });
    expect(into(ALDER).some((e) => e.type === 'OFFICER_OF')).toBe(false);
    expect(JSON.stringify(r.result)).toContain('None in this data.');
  });
  it('exposes the upstream paths, all five officer links and the downstream holding for Anchor', async () => {
    const ownership = await runTool(engine, 'owners_of', { id: 'c:ZZ030006', max_depth: 8 });
    const company = await runTool(engine, 'company_view', { id: 'c:ZZ030006' });
    const paths = JSON.parse(renderForModel(ownership).split('\n')[1]!).items;
    const related = JSON.parse(renderForModel(company).split('\n')[1]!).items;
    expect(paths.map((item: { nodes: string[][] }) => item.nodes.map(([id]) => id))).toEqual(expect.arrayContaining([
      ['p:W0001', 'c:ZZ030006'], ['c:ZZ030007', 'c:ZZ030005', 'c:ZZ030006'],
    ]));
    expect(related.flatMap((item: { links: { id: string }[] }) => item.links).map(({ id }: { id: string }) => id))
      .toEqual(expect.arrayContaining(['o:00069', 'o:00148', 'o:00238', 'o:00318', 'o:00319', 'r:00007']));
  });

  it('gives the model the actual ownership direction for both holdings and sister companies', async () => {
    const result = await runTool(engine, 'company_view', { id: 'c:ZZ030346' });
    const model = JSON.parse(renderForModel(result).split('\n')[1]!);
    const expectLink = (id: string, holder_id: string, held_id: string) =>
      expect(model.items.flatMap((item: { links: unknown[] }) => item.links))
        .toContainEqual(expect.objectContaining({ id, holder_id, held_id }));
    expectLink('r:00352', 'c:ZZ030345', 'c:ZZ030346');
    expectLink('r:00353', 'c:ZZ030346', 'c:ZZ030347');
    expectLink('r:00354', 'c:ZZ030345', 'c:ZZ030348');
    expectLink('r:00355', 'c:ZZ030346', 'c:ZZ030349');
  });

  it('identifies the matches whose appointments are linked to the company in the previous answer', async () => {
    const session = createSession();
    // OWNER-998B: the 800-node demo holds one Dev A. and one Omar R. (the full world had three of each, and a lookup is only ambiguous, so
    // only names the linked match, when two people read alike). The premise is built here: a namesake of each, an officer of another company.
    const namesake = (id: string, from: string, company: string) => {
      const node = graph.nodes.find((n) => n.id === from)!;
      return { node: { ...node, id }, edge: { id: `o:${id}`, type: 'OFFICER_OF' as const, src: id, dst: company, lo: null, hi: null, text: null, role: 'director', role_class: 'director', appointed_on: '2010-01-01' } };
    };
    const twins = [namesake('p:SYN1', 'p:W3198', 'c:ZZ030007'), namesake('p:SYN2', 'p:W3199', 'c:ZZ030007')];
    const crowded = createPageEngine({ ...graph, nodes: [...graph.nodes, ...twins.map((t) => t.node)], edges: [...graph.edges, ...twins.map((t) => t.edge)] });
    const profile = await runTool(crowded, 'company_view', { id: 'c:ZZ030006' });
    session.remember('lay out the whole Anchor Ltd chain', [profile.result!]);
    for (const [q, id, role, appointed] of [
      ['Dev A.', 'p:W3198', 'director', '2007-08-18'],
      ['Omar R.', 'p:W3199', 'secretary', '2011-11-15'],
    ]) {
      const lookup = await runTool(crowded, 'find_anyone', { q }, undefined, session);
      const model = JSON.parse(renderForModel(lookup).split('\n')[1]!);
      expect(model.context_officers).toEqual([{ id, company: 'c:ZZ030006', role, appointed }]);
    }
    const recall = await runTool(engine, 'recall_previous', {}, undefined, session);
    expect(JSON.parse(renderForModel(recall).split('\n')[1]!).subjects).toEqual(['c:ZZ030006']);
  });

  it('group_of no longer lets a model say "no other companies": its links_read now says it saw companies linked through other companies only', async () => {
    const r = await runTool(engine, 'group_of', { id: ALDER });
    expect(r.ok).toBe(true);
    expect(renderForModel(r)).toContain('through other companies only');
  });
});

describe('suggest_companies takes an intent (design sec 1; the 3 suggest lines stopped returning one identical list)', () => {
  const lead = async (intent: string) => tableNodes(await runTool(engine, 'suggest_companies', { k: 5, intent }));
  it('accepts any, loops, abroad, deep, board, uk and refuses anything else', async () => {
    for (const intent of ['any', 'loops', 'abroad', 'deep', 'board', 'uk']) {
      const r = await runTool(engine, 'suggest_companies', { k: 5, intent });
      expect(r.ok, `${intent}: ${JSON.stringify(r.error)}`).toBe(true);
    }
    expect((await runTool(engine, 'suggest_companies', { k: 5, intent: 'everything' })).error?.code).toBe('bad_args');
  });
  it('the intent picks which list leads: loops and abroad do not start with the same company', async () => {
    const [a, b] = [await lead('loops'), await lead('abroad')];
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    expect(a[0]).not.toBe(b[0]);
  });
  it('the same intent gives the same ids every run', async () => {
    expect(await lead('board')).toEqual(await lead('board'));
    expect((await lead('board')).length).toBeGreaterThan(0);
  });
});
