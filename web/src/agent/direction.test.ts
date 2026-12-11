// AI-T2d (review M1, Orbit): every link reaches the model with the node that holds it. group_of and path_between walk control links
// either way, so their node order is no ownership claim: the Q6 answer of the AI-T2 run said "Amber Marsh Packaging Ltd is held through
// Yew Park Ventures Ltd" when the filed link runs Amber Marsh -> Yew Park. The oracle here is the graph file, never the page engine's own chips.
// AI-T2f (Orbit ruling [1]): an id beside a band was still read backwards live (AI-T2d Q6: "Lark Retail Ltd holds Yew Park Ventures
// Ltd"; AI-T2e Q1: Amara H. joined to Thistle Labs Ltd, five companies skipped). Every link is now one explicit record {id, holder_id,
// holder_name, held_id, held_name, band} with the one fixed sentence says = "<holder_name> holds <band> of <held_name>": the model copies it.
import { describe, expect, it } from 'vitest';
import demoGraph from '../../public/data/demo/graph.json';
import type { GraphData } from '../backend/types';
import { indexGraph } from '../graph/logic';
import { createPageEngine } from '../relate/pageEngine';
import { MAX_DEPTH, groupWalk, ownersWalk } from '../relate/walk';
import { CHAT } from './contract';
import { renderForModel, type LinkT } from './render';
import { runTool } from './tools';

const DEMO = demoGraph as unknown as GraphData;
const EDGE = new Map(DEMO.edges.map((e) => [e.id, e]));
const NAME = new Map(DEMO.nodes.map((n) => [n.id, n.text]));
const INDEX = indexGraph(DEMO);
const COMPANIES = DEMO.nodes.filter((n) => n.label === 'Company').map((n) => n.id);
const byName = (t: string) => DEMO.nodes.find((n) => n.text === t)!.id;

interface Item { nodes: [string, string | null, string | null][]; links: LinkT[]; layers: number; row?: Record<string, unknown> }
const docOf = (text: string) => JSON.parse(text.slice(text.indexOf('\n') + 1, text.lastIndexOf('\n'))) as { ok: boolean; trimmed: boolean; items: Item[] };

/** The record the graph file says this link is: who holds it, what it holds, by id and by name, and the one fixed sentence. */
function recordOf(id: string): LinkT {
  const g = EDGE.get(id)!;
  const [holder, held] = [NAME.get(g.src)!, NAME.get(g.dst)!];
  return { id, holder_id: g.src, holder_name: holder, held_id: g.dst, held_name: held, band: g.text, says: `${holder} holds ${g.text} of ${held}` };
}

/**
 * Each link of an item: exactly the graph file's record (no other field, no edges list), and it joins nodes[i] and nodes[i + 1] (either way).
 * Every link is there (AI-T2g, review MUST-2): a chain of n nodes has n - 1 links, so a dropped link fails here, not only a wrong one.
 */
function checkItem(where: string, item: Item): { against: number; mixed: boolean } {
  let against = 0;
  expect(Object.keys(item).sort(), where).toEqual(item.row ? ['layers', 'links', 'nodes', 'row'] : ['layers', 'links', 'nodes']);
  expect(item.links.length, `${where}: one link per pair of nodes`).toBe(item.nodes.length - 1);
  item.links.forEach((link, i) => {
    const g = EDGE.get(link.id)!;
    expect(link, `${where} link ${i}`).toEqual(recordOf(link.id));
    expect([g.src, g.dst].sort(), `${where} ${link.id} joins node ${i} and node ${i + 1}`).toEqual([item.nodes[i]![0], item.nodes[i + 1]![0]].sort());
    if (g.src === item.nodes[i + 1]![0]) against++;
  });
  return { against, mixed: against > 0 && against < item.links.length };
}

/** Every demo company's group_of rows, rendered for the model, built once. */
const GROUPS = (async () => {
  const engine = createPageEngine(DEMO);
  const out: { id: string; items: Item[] }[] = [];
  for (const id of COMPANIES) {
    const doc = docOf(renderForModel(await runTool(engine, 'group_of', { id })));
    expect(doc.ok, id).toBe(true);
    expect(doc.trimmed, `${id} fits whole`).toBe(false);
    expect(doc.items.length, id).toBe(groupWalk(INDEX, id, 200).items.length);
    if (doc.items.length > 0) out.push({ id, items: doc.items });
  }
  return out;
})();

describe('each link reaches the model with its holder (AI-T2d, review M1)', () => {
  it('group_of, every row of every demo company: each edge holder is the filed src, whatever the node order', async () => {
    const groups = await GROUPS;
    let rows = 0;
    let against = 0;
    let mixed = 0;
    for (const { id, items } of groups) {
      for (const item of items) {
        const r = checkItem(`${id} -> ${String(item.row?.company)}`, item);
        rows++;
        if (r.against > 0) against++;
        if (r.mixed) mixed++;
      }
    }
    // the review counted 4,234 rows, 1,422 mixed and 1,406 wholly against the node order
    expect(rows).toBeGreaterThan(550);  // OWNER-998B: the 800-node cut (was 4000)
    expect(against).toBeGreaterThan(340);  // OWNER-998B: the 800-node cut (was 2000)
    expect(mixed).toBeGreaterThan(130);  // OWNER-998B: the 800-node cut (was 1000)
  });

  it('path_between, from each demo company to every company of its group: each edge holder is the filed src', async () => {
    const engine = createPageEngine(DEMO);
    let paths = 0;
    let against = 0;
    for (const { id, items } of await GROUPS) {
      for (const g of items) {
        const to = g.nodes.at(-1)![0];
        const doc = docOf(renderForModel(await runTool(engine, 'path_between', { a: id, b: to })));
        expect(doc.items.length, `${id} to ${to}`).toBe(1);
        const item = doc.items[0]!;
        expect(item.nodes[0]![0]).toBe(id);
        expect(item.nodes.at(-1)![0]).toBe(to);
        if (checkItem(`${id} to ${to}`, item).against > 0) against++;
        paths++;
      }
    }
    expect(paths).toBeGreaterThan(550);  // OWNER-998B: the 800-node cut (was 4000)
    expect(against).toBeGreaterThan(340);  // OWNER-998B: the 800-node cut (was 2000)
  });

  it('owners_of keeps its ordered chain: link i is held by node i and holds node i + 1, from the owner down to the company', async () => {
    const engine = createPageEngine(DEMO);
    let chains = 0;
    for (const id of COMPANIES.slice(0, 1500)) {
      if (ownersWalk(INDEX, id, MAX_DEPTH).items.length === 0) continue;
      for (const item of docOf(renderForModel(await runTool(engine, 'owners_of', { id }))).items) {
        expect(checkItem(id, item).against, id).toBe(0);
        item.links.forEach((l, i) => expect([l.holder_id, l.held_id]).toEqual([item.nodes[i]![0], item.nodes[i + 1]![0]]));
        chains++;
      }
    }
    expect(chains).toBeGreaterThan(300);
  });

  it('cycles_of and outside_uk carry the same records', async () => {
    const engine = createPageEngine(DEMO);
    let loops = 0;
    let outside = 0;
    for (const id of COMPANIES) {
      for (const item of docOf(renderForModel(await runTool(engine, 'cycles_of', { id }))).items) {
        expect(item.links.length, `${id} loop: one link per node, the repeated last node dropped`).toBe(item.nodes.length);  // MUST-2
        for (const l of item.links) expect(l, `${id} ${l.id}`).toEqual(recordOf(l.id));
        loops++;
      }
      if (outside > 200) continue;
      for (const item of docOf(renderForModel(await runTool(engine, 'outside_uk', { id }))).items) {
        expect(checkItem(id, item).against).toBe(0);
        outside++;
      }
    }
    expect(loops).toBeGreaterThan(0);
    expect(outside).toBeGreaterThan(0);
  });

  it('Alder Bridge Freight Ltd (run Q6): Amber Marsh Packaging Ltd holds Yew Park Ventures Ltd, and the model is told so', async () => {
    const [alder, amber, yew] = ['Alder Bridge Freight Ltd', 'Amber Marsh Packaging Ltd', 'Yew Park Ventures Ltd'].map(byName);
    const items = (await GROUPS).find((g) => g.id === alder)!.items;
    const link = items.flatMap((i) => i.links).find((l) => [l.holder_id, l.held_id].sort().join() === [amber, yew].sort().join());
    expect(link, 'the Amber Marsh / Yew Park link is in the group result').toBeDefined();
    expect([link!.holder_id, link!.held_id]).toEqual([amber, yew]);
    expect(link!.says).toBe('Amber Marsh Packaging Ltd holds 75 percent or more of Yew Park Ventures Ltd');
  });
});

// AI-T2f regressions: the two live inversions, each pinned on the wire the model gets.
describe('the links the model read backwards live are one record each, in the fixed sentence (AI-T2f, Orbit [1])', () => {
  it('Lark Retail / Yew Park (AI-T2d Q6): group_of and path_between both say "Yew Park Ventures Ltd holds ... of Lark Retail Ltd"', async () => {
    const [alder, yew, lark] = ['Alder Bridge Freight Ltd', 'Yew Park Ventures Ltd', 'Lark Retail Ltd'].map(byName);
    const want = 'Yew Park Ventures Ltd holds more than 50 and under 75 percent of Lark Retail Ltd';
    const group = (await GROUPS).find((g) => g.id === alder)!.items;
    const larkRow = group.find((i) => i.row?.company === 'Lark Retail Ltd')!;
    expect(larkRow.links.map((l) => l.says)).toEqual(['Yew Park Ventures Ltd holds 75 percent or more of Alder Bridge Freight Ltd', want]);
    expect(larkRow.links[1]).toEqual({
      id: 'r:00771', holder_id: yew, holder_name: 'Yew Park Ventures Ltd', held_id: lark, held_name: 'Lark Retail Ltd', band: 'more than 50 and under 75 percent', says: want,
    });
    const path = docOf(renderForModel(await runTool(createPageEngine(DEMO), 'path_between', { a: alder, b: lark }))).items[0]!;
    expect(path.links.map((l) => l.says)).toContain(want);
    // nowhere in either result does a sentence say Lark Retail holds anything
    for (const l of [...group.flatMap((i) => i.links), ...path.links]) expect(l.holder_name, l.says ?? l.id).not.toBe('Lark Retail Ltd');
    expect(JSON.stringify(group)).not.toMatch(/Lark Retail Ltd holds/);
  });

  it('Amara H. / Eddy Park Health Ltd (AI-T2e Q1): seven records, one per link, Amara H. holds Maple Green Packaging Ltd and nothing else', async () => {
    const eddy = byName('Eddy Park Health Ltd');
    const doc = docOf(renderForModel(await runTool(createPageEngine(DEMO), 'owners_of', { id: eddy })));
    expect(doc.items.length).toBe(1);
    const item = doc.items[0]!;
    checkItem('Eddy Park', item);
    expect(item.links.map((l) => l.says)).toEqual([
      'Amara H. holds more than 25 up to 50 percent of Maple Green Packaging Ltd',
      'Maple Green Packaging Ltd holds 75 percent or more; right to appoint directors of Oak Property Ltd',
      'Oak Property Ltd holds more than 50 and under 75 percent of Maple Wick Security Ltd',
      'Maple Wick Security Ltd holds more than 50 and under 75 percent of Larch Packaging Limited',
      'Larch Packaging Limited holds 75 percent or more of Indigo Storage Ltd',
      'Indigo Storage Ltd holds more than 25 up to 50 percent of Thistle Labs Ltd',
      'Thistle Labs Ltd holds more than 25 up to 50 percent; right to appoint directors of Eddy Park Health Ltd',
    ]);
    // the live slip: no record joins Amara H. to Thistle Labs Ltd, and Thistle Labs Ltd is held by Indigo Storage Ltd only
    expect(item.links.filter((l) => l.holder_name === 'Amara H.').map((l) => l.held_name)).toEqual(['Maple Green Packaging Ltd']);
    expect(item.links.filter((l) => l.held_name === 'Thistle Labs Ltd').map((l) => l.holder_name)).toEqual(['Indigo Storage Ltd']);
  });
});

describe('the prompt never lets the model read "holds" from the node order (AI-T2d, AI-T2f)', () => {
  it('names the record and its fixed sentence, asks the model to copy it, says links can run either way, keeps the owner-down order for owners_of', () => {
    expect(CHAT.prompt).toMatch(/links has one record per link/);
    expect(CHAT.prompt).toContain('holder_id and holder_name hold the link, held_id and held_name are held through it, band is what it holds');
    expect(CHAT.prompt).toContain('"<holder_name> holds <band> of <held_name>"');
    expect(CHAT.prompt).toMatch(/copy a says sentence/);
    expect(CHAT.prompt).toMatch(/never work it out from the order of the nodes or the links/);
    expect(CHAT.prompt).toMatch(/never say X holds Y unless a single record says so/);
    expect(CHAT.prompt).toMatch(/path_between, cycles_of and group_of a link can run either way/);
    expect(CHAT.prompt).toMatch(/In owners_of and outside_uk the chain runs from the owner down to the company/);
    expect(CHAT.prompt).not.toMatch(/\[id, band, holder\]|edges\[i\]|nodes are a chain in order/);
  });

  it('a connected owner is never called controlling, even when the question says "controls" (AI-T2c open question 1)', () => {
    expect(CHAT.prompt).toMatch(/When test says connected, never say the owner controls, ultimately controls or is in control of the company/);
    expect(CHAT.prompt).toMatch(/even if the question asks who controls it/);
  });
});
