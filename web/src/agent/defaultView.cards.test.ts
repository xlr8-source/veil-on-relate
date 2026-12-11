// OWNER-1041 lane C, design sec 1 and 2.4: the page's default view of an owners_of result draws the control chain above the owners when some path has two links or more
// (type 02), and the view of a name search that found nothing offers the visitor's own question with the near name swapped in (type 10, "next"). Real tools, demo graph.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { defaultView } from './defaultView';
import { fallbackView, rowsOf } from './present';
import { toRows } from './rows';
import { runTool } from './tools';

const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(graph);
const id = (name: string): string => graph.nodes.find((n) => n.text === name)!.id;
const kinds = (v: { blocks: { k: string }[] } | null): string[] => v!.blocks.map((b) => b.k);
const owners = async (name: string) => defaultView([toRows(await runTool(engine, 'owners_of', { id: id(name), max_depth: 8 }), 'r1')]);

describe('owners_of: the control chain above the owners', () => {
  it('Brindle Property Ltd (a two-link path): Control chain, the chain card, Owners up the chain, the ranked list', async () => {
    const v = await owners('Brindle Property Ltd');
    expect(kinds(v)).toEqual(['section', 'chain', 'section', 'ranked']);
    expect(v!.blocks.filter((b) => b.k === 'section').map((b) => (b as { title: string }).title)).toEqual(['Control chain', 'Owners up the chain']);
  });
  it('lights the chain\'s nodes and links on the graph', async () => {
    const v = (await owners('Brindle Property Ltd'))!;
    const chain = v.blocks.find((b) => b.k === 'chain') as { chain: { hops: { node: { id: string } }[] } };
    expect(v.lit.nodes).toEqual(expect.arrayContaining(chain.chain.hops.map((h) => h.node.id)));
  });
  it('Brindle Group Plc (one direct owner): the ranked list alone, as before', async () => {
    expect(kinds(await owners('Brindle Group Plc'))).toEqual(['ranked']);
  });
  it('a chain over a result that is no owner list (path_between) stays the chain card alone', async () => {
    const v = defaultView([toRows(await runTool(engine, 'path_between', { a: id('Heath Engineering Ltd'), b: id('Lark Labs Ltd') }), 'r1')]);
    expect(kinds(v)).toEqual(['chain']);
  });
});

describe('a name that finds nothing: the visitor\'s question with the near name swapped in', () => {
  // "Brindle Propertie" finds no match and the page graph names five near ones; a one-letter slip ("Brindel Property") is forgiven by the search and is no typo here
  const missing = async () => rowsOf([await runTool(engine, 'find_anyone', { q: 'Brindle Propertie' })]);
  it('the lead says so and names the near name; the next block holds the question with the typed name swapped for each suggestion, at most three', async () => {
    const v = defaultView(await missing(), (c) => c.name, 'Who controls Brindle Propertie?')!;
    expect(v.lead).toMatch(/Did you mean Brindle Property Ltd/);   // the engine's own notice, then its near names (unchanged)
    const next = v.blocks.find((b) => b.k === 'next') as { title: string; items: string[] };
    expect(next.title).toBe('Did you mean');
    expect(next.items).toEqual(['Who controls Brindle Property Ltd?', 'Who controls Brindle Group Plc?', 'Who controls Sarnoff Properties Limited?']);
  });
  it('when the typed name is not in the question, it offers "Tell me everything about {name}"', async () => {
    const v = defaultView(await missing(), (c) => c.name, 'And the owners?')!;
    expect((v.blocks.find((b) => b.k === 'next') as { items: string[] }).items).toContain('Tell me everything about Brindle Property Ltd');
  });
  it('a search with no near name draws no next block', async () => {
    const v = defaultView(rowsOf([await runTool(engine, 'find_anyone', { q: 'Brndle Proprty' })]), (c) => c.name, 'Who controls Brndle Proprty?')!;
    expect(v.blocks.some((b) => b.k === 'next')).toBe(false);
  });
  it('with no question given, the view is the lead alone (as before)', async () => {
    expect(defaultView(await missing())!.blocks).toEqual([]);
  });
  it('a search that found something draws no next block', async () => {
    const rows = rowsOf([await runTool(engine, 'find_anyone', { q: 'Brindle Property Ltd' })]);
    expect(defaultView(rows, (c) => c.name, 'Who controls Brindle Property Ltd?')!.blocks.some((b) => b.k === 'next')).toBe(false);
  });
  it('fallbackView hands the question on', async () => {
    const tools = [await runTool(engine, 'find_anyone', { q: 'Brindle Propertie' })];
    expect(fallbackView(tools, engine, 'Who controls Brindle Propertie?')!.blocks.some((b) => b.k === 'next')).toBe(true);
  });
});
