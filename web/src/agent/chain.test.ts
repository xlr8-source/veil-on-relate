// AI-T2 (order O-2): the model gets the whole chain the graph draws. For every demo-world company, owners_of returns each chain the
// page lights with every company, entity and person on it, in order from the owner down to the company, and the filed band of each
// link; and every company an answer draws is named in a tool result the model got. The oracle is the graph file and the walker, not the
// page engine's table, so a render that drops a name fails here.
import { describe, expect, it } from 'vitest';
import demoGraph from '../../public/data/demo/graph.json';
import type { GraphData } from '../backend/types';
import { indexGraph } from '../graph/logic';
import { createPageEngine } from '../relate/pageEngine';
import { MAX_DEPTH, ownersWalk } from '../relate/walk';
import { agentStep } from './answer';
import { CHAT } from './contract';
import { renderForModel, type LinkT } from './render';
import { runTool, type ToolRun } from './tools';

const DEMO = demoGraph as unknown as GraphData;
const NODE = new Map(DEMO.nodes.map((n) => [n.id, n]));
const EDGE = new Map(DEMO.edges.map((e) => [e.id, e]));
const INDEX = indexGraph(DEMO);
const COMPANIES = DEMO.nodes.filter((n) => n.label === 'Company').map((n) => n.id);

type Triple = [string, string | null, string | null];
interface Item { nodes: Triple[]; links: LinkT[]; layers: number; row?: Record<string, unknown> }
interface Doc { ok: boolean; trimmed: boolean; truncated: boolean; items: Item[] }

const docOf = (text: string): Doc => JSON.parse(text.slice(text.indexOf('\n') + 1, text.lastIndexOf('\n'))) as Doc;
const named = (doc: Doc): Map<string, string | null> => new Map(doc.items.flatMap((i) => i.nodes.map((n) => [n[0], n[2]] as const)));

/** Every demo company whose owners walk draws at least one chain, with its rendered owners_of result. Built once. */
const OWNED = (async () => {
  const engine = createPageEngine(DEMO);
  const out: { id: string; run: ToolRun; text: string }[] = [];
  for (const id of COMPANIES) {
    if (ownersWalk(INDEX, id, MAX_DEPTH).items.length === 0) continue;
    const run = await runTool(engine, 'owners_of', { id });
    out.push({ id, run, text: renderForModel(run) });
  }
  return out;
})();

describe('owners_of gives the model every chain the graph draws, whole and in order (O-2)', () => {
  it('each chain: every node from the owner down to the company, by its page name, and every link with its filed band', async () => {
    const owned = await OWNED;
    expect(owned.length).toBeGreaterThan(430);  // OWNER-998B: the 800-node cut (was 1000)
    let chains = 0;
    let middles = 0;
    for (const { id, text } of owned) {
      const doc = docOf(text);
      const walk = ownersWalk(INDEX, id, MAX_DEPTH);
      expect(doc.ok, id).toBe(true);
      expect(doc.trimmed, `${id} fits whole`).toBe(false);
      expect(doc.items.length, id).toBe(walk.items.length);
      walk.items.forEach((c, k) => {
        const item = doc.items[k]!;
        expect(item.nodes, `${id} chain ${k}`).toEqual(c.nodes.map((n): Triple => [n, NODE.get(n)!.label, NODE.get(n)!.text]));
        // AI-T2d: each link with its holder; AI-T2f: one record per link, holder and held by id (the full record is checked in direction.test.ts)
        expect(item.links.map((l) => [l.id, l.band, l.holder_id, l.held_id]), `${id} chain ${k}`).toEqual(c.edges.map((e) => [e, EDGE.get(e)!.text, EDGE.get(e)!.src, EDGE.get(e)!.dst]));
        expect(item.layers).toBe(c.layers);
        expect(item.nodes[0]![0]).toBe(c.top);
        expect(item.nodes.at(-1)![0]).toBe(id);
        item.links.forEach(({ id: e, band }, i) => {
          expect(typeof band === 'string' && band.length > 0, `${e} has a band`).toBe(true);
          expect([EDGE.get(e)!.src, EDGE.get(e)!.dst], `${e} joins node ${i} to node ${i + 1}`).toEqual([item.nodes[i]![0], item.nodes[i + 1]![0]]);
        });
        chains++;
        middles += Math.max(0, item.nodes.length - 2);
      });
    }
    expect(chains).toBeGreaterThan(440);  // OWNER-998B: the 800-node cut (was 1000)
    expect(middles).toBeGreaterThan(100);
  });

  it('a person is named only as the page names them (first name and last initial, or Protected person), never with their sub text', async () => {
    const owned = await OWNED;
    let persons = 0;
    for (const { text } of owned) {
      for (const item of docOf(text).items) {
        for (const [nid, label, name] of item.nodes) {
          if (label !== 'Person') continue;
          persons++;
          expect(name).toBe(NODE.get(nid)!.text);
          expect(name).toMatch(/^(\S+ \S\.|Protected person)$/u);
        }
      }
      expect(text).not.toContain('lives in');
    }
    expect(persons).toBeGreaterThan(340);  // OWNER-998B: the 800-node cut (was 500)
  });

  it('Eddy Park Health Ltd (the Landing hint, run 1 Q1): Amara H. down through all six companies, each named', async () => {
    const eddy = DEMO.nodes.find((n) => n.text === 'Eddy Park Health Ltd')!;
    const run = await runTool(createPageEngine(DEMO), 'owners_of', { id: eddy.id });
    const doc = docOf(renderForModel(run));
    expect(doc.items.length).toBe(1);
    const names = doc.items[0]!.nodes.map((n) => n[2]);
    expect(names[0]).toBe('Amara H.');
    expect(names.at(-1)).toBe('Eddy Park Health Ltd');
    expect(names.length).toBe(8);
    expect(names.every((n) => typeof n === 'string' && n !== '')).toBe(true);
    expect(doc.items[0]!.links.every((l) => typeof l.band === 'string')).toBe(true);
  });
});

describe('every company an answer draws is named in a tool result the model got (O-2)', () => {
  /** The companies the answer step lights for these tool runs, and whether each one is named in the text the model read. */
  function unnamedDrawn(runs: ToolRun[]): string[] {
    const results = runs.flatMap((r) => (r.ok && r.result && !Array.isArray(r.result) ? [r.result] : []));
    const step = agentStep({ kind: 'answered', text: 'x', results, tools: runs, spent_micro: 0, turns: 2 }, { ranBy: 'page' });
    const seen = new Map<string, string | null>();
    for (const r of runs) for (const [k, v] of named(docOf(renderForModel(r)))) if (v !== null) seen.set(k, v);
    return step.ui.sync.highlight.nodes.filter((n) => NODE.get(n)?.label === 'Company' && seen.get(n) !== NODE.get(n)!.text);
  }

  it('owners_of, for every demo company with an owner: no drawn company goes unnamed', async () => {
    const owned = await OWNED;
    const bad = owned.filter(({ run }) => unnamedDrawn([run]).length > 0).map((o) => o.id);
    expect(bad).toEqual([]);
  });

  it('outside_uk, for every demo company with an owner: no drawn company goes unnamed', async () => {
    const engine = createPageEngine(DEMO);
    const bad: string[] = [];
    let drawn = 0;
    for (const { id } of await OWNED) {
      const run = await runTool(engine, 'outside_uk', { id });
      if (run.ok && run.result && !Array.isArray(run.result)) drawn += run.result.ui.sync.highlight.nodes.length;
      if (unnamedDrawn([run]).length > 0) bad.push(id);
    }
    expect(drawn).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  });

  it('find_anyone then owners_of (the usual answer): the drawn chain of Raven Partners Ltd (run 1 Q8) is named whole', async () => {
    const engine = createPageEngine(DEMO);
    const find = await runTool(engine, 'find_anyone', { q: 'Raven Partners Ltd' });
    const found = (find.result as { ui: { components: { kind: string; rows?: { node: string | null }[] }[] } }).ui.components.find((c) => c.kind === 'table')!;
    const id = found.rows![0]!.node!;
    const owners = await runTool(engine, 'owners_of', { id });
    expect(unnamedDrawn([find, owners])).toEqual([]);
    const drawn = (owners.result as { ui: { sync: { highlight: { nodes: string[] } } } }).ui.sync.highlight.nodes;
    expect(drawn.filter((n) => NODE.get(n)!.label === 'Company').length).toBeGreaterThanOrEqual(7);
  });
});

describe('the contract tells the model what it now gets (O-2)', () => {
  it('owners_of says it returns the whole chain in order with a band per link, and the prompt asks to name each company of a chain', () => {
    const owners = CHAT.tools.find((t) => t.name === 'owners_of')!;
    expect(owners.description).toMatch(/every company, entity and person from the owner down to the company, in order, with the band of each link/);
    expect(CHAT.prompt).toMatch(/links has one record per link/);
    expect(CHAT.prompt).toMatch(/name each company in the chain, in order/);
  });
});
