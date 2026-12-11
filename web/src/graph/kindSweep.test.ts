// OWNER-1027 (owner #1027): one node, one kind on every surface. The sweep walks EVERY node of the demo file and the second sample file (read
// from the .rl files with the Relate CLI, as the tab reads them) and asks each surface what it calls the node:
//   card   the pinned graph card's kind line (the Insights card is the same NodeCard)
//   tip    the hover tip's kind word
//   trace  the Trace header chip (the real Report, rendered)
//   search the kind on the Trace search row for the node's own name
// A mismatch is a node on which two surfaces disagree. The sweep must find none, and no search ever shows two rows that read the same.
// Before the fix: demo 206 of 764 Trace subjects (card Holding / header Company 92, card Company / header Officer 21 for entities,
// card Person / header Officer 92, card Person / header Formation agent 1), second sample 334 of 987; and 11 and 9 searches with a repeated row.
import { renderToString } from 'preact-render-to-string';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';
import type { World } from '../analytics/types';
import { makeWorld } from '../analytics/world';
import { parseFacts } from '../analytics/parse';
import demoFacts from '../../public/data/demo/facts.json';
import { fold } from '../relate/search';
import { Report } from '../relate/report/Report';
import { searchRows } from '../relate/report/subject';
import { findableNodes, matchAnyone } from '../relate/wholeGraph';
import { demoGraph } from '../relate/tabEngine.testutil';
import { sameGraph } from './tabData';
import { NodeCard } from './NodeCard';
import { kindNames } from './kindName';
import { nodeKinds } from './kinds';
import { indexGraph } from './logic';
import { DEMO_FILE, SECOND_FILE, readRlGraph } from './rlGraph.testutil';

const foldName = (s: string) => fold(s).replace(/\blimited\b/g, 'ltd'); // the Trace search folds as the field does
const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
const NO_ANCHOR = () => null;

interface Sweep { nodes: number; traceSubjects: number; mismatches: string[]; searched: number; notInTopRows: number; repeatedRows: string[] }

function sweep(file: string, world?: World): Sweep {
  const data = readRlGraph(file);
  const index = world?.index ?? indexGraph(data);
  const kinds = nodeKinds(data);
  const names = kindNames(data);
  const candidates = findableNodes(index).map((f) => ({ ...f, name: foldName(f.name) }));
  const mismatches: string[] = [];
  let traceSubjects = 0;
  for (const n of data.nodes) {
    const name = names.get(n.id)!;
    const pinned = renderToString(h(NodeCard, { node: n, kind: kinds.get(n.id)!, name, variant: 'pinned', anchorOf: NO_ANCHOR }));
    const card = decode(/<p class="node-card-kind">([^<]*)<\/p>/.exec(pinned)![1]!);
    const tip = decode(renderToString(h(NodeCard, { node: n, kind: kinds.get(n.id)!, name, variant: 'hover', anchorOf: NO_ANCHOR }))).replace(/<[^>]*>/g, '');
    if (tip !== `${n.text}, ${card.split(/,| ·/)[0]!.toLowerCase()}`) mismatches.push(`${n.id}: tip "${tip}" / card "${card}"`);
    const html = renderToString(h(Report, { index, world, engine: null, subjectId: n.id, onPick: () => {} }));
    const chip = /<span class="report-label">([\s\S]*?)<\/span>(?=<\/div>)/.exec(html)?.[1] ?? '';
    const trace = decode(chip.replace(/<span[\s\S]*$/, '').replace(/<[^>]*>/g, '')).trim();
    if (trace === '') continue; // a protected person is not a Trace subject: no header kind, not in the search
    traceSubjects++;
    if (card !== trace) mismatches.push(`${n.id}: card "${card}" / trace "${trace}"`);
  }
  // the search: type each distinct name, read the rows as the field builds them
  let searched = 0, notInTopRows = 0;
  const repeatedRows: string[] = [];
  const seenKind = new Map<string, string>();
  for (const text of new Set(candidates.map((c) => c.node.text))) {
    const hits = matchAnyone(candidates, foldName(text)).slice(0, 8);
    const rows = searchRows(hits, names);
    const shown = rows.map((r) => `${r.text} ${r.kind}${r.detail ? ` · ${r.detail}` : ''}`);
    if (new Set(shown).size !== shown.length) repeatedRows.push(`${text}: ${shown.join(' | ')}`);
    for (const r of rows) if (!seenKind.has(r.id)) { seenKind.set(r.id, r.kind); searched++; }
  }
  for (const c of candidates) {
    const row = seenKind.get(c.node.id);
    if (row === undefined) { notInTopRows++; continue; }
    if (row !== names.get(c.node.id)!.text) mismatches.push(`${c.node.id}: search "${row}" / card "${names.get(c.node.id)!.text}"`);
  }
  return { nodes: data.nodes.length, traceSubjects, mismatches, searched, notInTopRows, repeatedRows };
}

describe('the kind sweep: every node of both sample files says one kind on every surface', () => {
  it('the demo file: 800 nodes, 0 mismatches, no repeated search row', () => {
    const graph = demoGraph();
    expect(sameGraph(readRlGraph(DEMO_FILE), graph)).toBe(true); // the file read here is the picture the page loads
    const world = makeWorld({ graph, facts: parseFacts(demoFacts), runs: null });
    const s = sweep(DEMO_FILE, world);
    console.log('kind sweep demo', JSON.stringify({ nodes: s.nodes, traceSubjects: s.traceSubjects, mismatches: s.mismatches.length, searchRowsChecked: s.searched, notInTopRows: s.notInTopRows, repeatedRows: s.repeatedRows.length }));
    expect(s.nodes).toBe(800);
    expect(s.mismatches).toEqual([]);
    expect(s.repeatedRows).toEqual([]);
    expect(s.searched).toBeGreaterThan(700);
  }, 120_000);

  it('the second sample file: 1,000 nodes, 0 mismatches, no repeated search row', () => {
    const s = sweep(SECOND_FILE);
    console.log('kind sweep second', JSON.stringify({ nodes: s.nodes, traceSubjects: s.traceSubjects, mismatches: s.mismatches.length, searchRowsChecked: s.searched, notInTopRows: s.notInTopRows, repeatedRows: s.repeatedRows.length }));
    expect(s.nodes).toBe(1000);
    expect(s.mismatches).toEqual([]);
    expect(s.repeatedRows).toEqual([]);
    expect(s.searched).toBeGreaterThan(900);
  }, 120_000);
});
