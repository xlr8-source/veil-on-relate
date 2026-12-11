// OWNER-1041 lane C, design sec 2.4: an owners_of result carries the chain card of the first owner whose path has two links or more, built by the page from the graph's
// own chips in the order the row lights them (variant owners, no worked-out band), so a "who controls" card can draw it. Real tools, demo graph.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { toRows } from './rows';
import { runTool } from './tools';

const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(graph);
const id = (name: string): string => graph.nodes.find((n) => n.text === name)!.id;
const owners = async (company: string, depth = 8) => toRows(await runTool(engine, 'owners_of', { id: company, max_depth: depth }), 'r1');

describe('owners_of carries a chain', () => {
  it('Brindle Property Ltd: the card of its two-link path, owner first, every hop named by the page graph', async () => {
    const r = await owners(id('Brindle Property Ltd'));
    const row = r.rows.findIndex((x) => String(x.path).split(' → ').length >= 3);
    expect(row).toBeGreaterThanOrEqual(0);
    const chain = r.chain!;
    expect(chain).toMatchObject({ kind: 'chain_card', variant: 'owners', effective: null, reason: null, truncated: false });
    expect(chain.hops.map((h) => h.node.text)).toEqual(String(r.rows[row]!.path).split(' → '));
    expect(chain.hops.map((h) => h.node.id)).toEqual(r.lit![row]!.nodes);
    expect(chain.hops.at(-1)!.edge).toBeNull();
    expect(chain.hops.slice(0, -1).every((h) => h.edge !== null)).toBe(true);
    expect(chain.hops.flatMap((h) => (h.edge ? [h.edge.id] : []))).toEqual(r.lit![row]!.edges);
    expect(chain.layers).toBe(chain.hops.length - 1);
    expect(chain.refs).toEqual({ nodes: r.lit![row]!.nodes, edges: r.lit![row]!.edges });
  });
  it('is the FIRST row whose path has two links or more, not a later or longer one', async () => {
    const r = await owners(id('Brindle Property Ltd'));
    const first = r.rows.findIndex((x) => String(x.path).split(' → ').length >= 3);
    expect(r.chain!.hops.map((h) => h.node.id)).toEqual(r.lit![first]!.nodes);
  });
  it('a company whose owners are all one link away has no chain (Brindle Group Plc: one direct owner)', async () => {
    const r = await owners(id('Brindle Group Plc'));
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.chain).toBeUndefined();
  });
  it('depth 1 sees only one-link paths: no chain, though the company has a longer one', async () => {
    expect((await owners(id('Brindle Property Ltd'), 1)).chain).toBeUndefined();
  });
  it('no other tool gets a chain from this (a top_owners list is no path)', async () => {
    expect(toRows(await runTool(engine, 'top_owners', { k: 3 }), 'r1').chain).toBeUndefined();
  });
});
