// TRACE-DEPTH-WORDING (U1 gap 2): Trace calls an owner "ultimate" only when the chain truly ends. When the Layers limit stopped the chain
// and its top has owners of its own beyond the limit, the section says "Owner found within N layers" with the real N. Empty ownership, loop
// and outside-the-UK answers name their search bound. The rule is the shown Cypher's own: a path ends at the bound or where no owner is left.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../../backend/types';
import { FakeElement, installDom } from '../../genui/testdom';
import { indexGraph } from '../../graph/logic';
import { chip, edge } from '../../graph/testing/builders';
import { createPageEngine } from '../pageEngine';
import { createTabEngine } from '../tabEngine';
import { demoGraph, demoMetaSha, realTab } from '../tabEngine.testutil';
import { runReport, type ReportSection } from './run';
import { rowText } from './shape';

const { Report } = await import('./Report');

// Zed holds Yarrow, which holds Xenon, which holds Tern (three layers); Quill holds Tern directly. Quill also holds Tarn alone.
// Tern Ltd's two chains: the long one has owners above its top at one and two layers, the short one ends at Quill at any bound.
const WORLD: GraphData = {
  nodes: [chip('c:T1', 'Tern Ltd'), chip('c:X', 'Xenon Ltd'), chip('c:Y', 'Yarrow Ltd'), chip('p:Z', 'Zed K.'), chip('p:Q', 'Quill R.'),
    chip('c:T2', 'Tarn Ltd'), chip('c:T3', 'Tholl Ltd')],
  edges: [edge('r:1', 'p:Z', 'c:Y', 5001, 7499), edge('r:2', 'c:Y', 'c:X', 5001, 7499), edge('r:3', 'c:X', 'c:T1', 5001, 7499),
    edge('r:4', 'p:Q', 'c:T1', 5001, 7499), edge('r:5', 'p:Q', 'c:T2', 5001, 7499)],
  layout: {},
};
const index = indexGraph(WORLD);
const owners = async (id: string, depth: number) => {
  const sections = await runReport(createPageEngine(WORLD), index, { id, kind: 'company' }, { depth });
  return sections.find(section => section.id === 'C4')!;
};
const rowsOf = (idx: typeof index, section: ReportSection) => section.rows.map(row => rowText(idx, row, 'C4'));
const everyWord = (idx: typeof index, section: ReportSection) => [section.title, section.answer, ...rowsOf(idx, section)].join('\n');

describe('owners section: the Layers limit cut the chain', () => {
  it('Layers 1: the owner found within the limit is not called ultimate, and the line that has owners beyond it says so', async () => {
    const c4 = await owners('c:T1', 1);
    expect(c4.title).toBe('Owner found within 1 layer');
    expect(rowsOf(index, c4).sort()).toEqual([
      'Quill R. → Tern Ltd',
      'Xenon Ltd → Tern Ltd · Xenon Ltd has owners beyond 1 layer',
    ]);
    expect(c4.rows.filter(row => row.cut === true)).toHaveLength(1);
    expect(everyWord(index, c4)).not.toMatch(/ultimate/i);
  });

  it('Layers 2 names 2 layers; Layers 3 reaches the top of the long chain, so every owner is ultimate and today\'s title returns', async () => {
    const two = await owners('c:T1', 2);
    expect(two.title).toBe('Owner found within 2 layers');
    expect(rowsOf(index, two).filter(text => text.includes('has owners beyond 2 layers'))).toEqual(['Yarrow Ltd → Xenon Ltd → Tern Ltd · Yarrow Ltd has owners beyond 2 layers']);
    const three = await owners('c:T1', 3);
    expect(three.title).toBe('Ultimate owner chains');
    expect(three.rows.some(row => row.cut)).toBe(false);
    expect(rowsOf(index, three)).toContain('Zed K. → Yarrow Ltd → Xenon Ltd → Tern Ltd');
    expect(everyWord(index, three)).not.toMatch(/beyond|within/);
  });

  it('the cut line lights the same nodes and links as before: the wording is the only change', async () => {
    const c4 = await owners('c:T1', 1);
    expect(c4.lit.nodes.sort()).toEqual(['c:T1', 'c:X', 'p:Q']);
    expect(c4.lit.edges.sort()).toEqual(['r:3', 'r:4']);
  });
});

describe('owners section: the deepest limit can cut a chain too', () => {
  it('a ten-company chain at Layers 8 is stopped with one owner left above: it says so; at nine layers the last one is ultimate', async () => {
    const long: GraphData = {
      nodes: Array.from({ length: 10 }, (_, k) => chip(`c:N${k}`, `Nine ${k}`)),
      edges: Array.from({ length: 9 }, (_, k) => edge(`r:${k}`, `c:N${k + 1}`, `c:N${k}`, 5001, 7499)),
      layout: {},
    };
    const idx = indexGraph(long);
    const at = async (depth: number) => (await runReport(createPageEngine(long), idx, { id: 'c:N0', kind: 'company' }, { depth })).find(section => section.id === 'C4')!;
    const eight = await at(8);
    expect(eight.title).toBe('Owner found within 8 layers');
    expect(rowsOf(idx, eight)[0]).toMatch(/^Nine 8 → .* → Nine 0 · Nine 8 has owners beyond 8 layers$/);
    expect(eight.rows).toHaveLength(1);
    expect((await at(7)).title).toBe('Owner found within 7 layers');
    const nine: GraphData = { ...long, nodes: long.nodes.slice(0, 9), edges: long.edges.slice(0, 8) };
    const nineSection = (await runReport(createPageEngine(nine), indexGraph(nine), { id: 'c:N0', kind: 'company' }, { depth: 8 })).find(section => section.id === 'C4')!;
    expect(nineSection.title).toBe('Ultimate owner chains'); // eight layers, nobody above Nine 8
  });
});

describe('owners section: the chain truly ends', () => {
  it('a path that ends at the limit with nobody above keeps today\'s wording at Layers 1, and so does an unbounded read', async () => {
    const c4 = await owners('c:T2', 1);
    expect(c4.title).toBe('Ultimate owner chains');
    expect(rowsOf(index, c4)).toEqual(['Quill R. → Tarn Ltd']);
    expect(c4.rows[0]).not.toHaveProperty('cut');
    expect((await owners('c:T2', 8)).title).toBe('Ultimate owner chains');
  });
});

describe('empty answers name their search bound', () => {
  it('no owner: the title does not claim ultimate and the line names the Layers chosen', async () => {
    const one = await owners('c:T3', 1);
    expect(one.status).toBe('empty');
    expect(one.title).toBe('Owner chains');
    expect(one.answer).toBe('No owner found within 1 layer.');
    expect((await owners('c:T3', 8)).answer).toBe('No owner found within 8 layers.');
  });

  it('no loop and nobody outside the UK: both say they looked within 8 layers, not that none exists', async () => {
    const sections = await runReport(createPageEngine(WORLD), index, { id: 'c:T3', kind: 'company' }, { depth: 8 });
    expect(sections.find(section => section.id === 'C6')!.answer).toBe('No ownership loop found within 8 layers.');
    expect(sections.find(section => section.id === 'C7')!.answer).toBe('No owner outside the UK found within 8 layers.');
  });
});

describe('the worked company, c:ZZ030010 (Brindle Property Ltd), on the real Relate store', () => {
  it('Layers 1: Brindle Group Plc is an owner found within 1 layer, its own owner lies beyond; Layers 8: both paths end and are ultimate', async () => {
    const graph = demoGraph();
    const idx = indexGraph(graph);
    const { rt } = await realTab({ mode: 'ro_built' });
    const engine = createTabEngine(rt, graph, { sha: demoMetaSha(), page: createPageEngine(graph) });
    const run = async (depth: number) => (await runReport(engine, idx, { id: 'c:ZZ030010', kind: 'company' }, { depth })).find(section => section.id === 'C4')!;

    const one = await run(1);
    expect(one.runs[0]!.origin).toBe('relate_tab'); // Relate answered, not the page's own walk
    expect(one.title).toBe('Owner found within 1 layer');
    expect(rowsOf(idx, one).sort()).toEqual([
      'Brindle Group Plc → Brindle Property Ltd · Brindle Group Plc has owners beyond 1 layer',
      'Kesvik C. → Brindle Property Ltd',
    ]);
    expect(everyWord(idx, one)).not.toMatch(/ultimate/i);

    const eight = await run(8);
    expect(eight.runs[0]!.origin).toBe('relate_tab');
    expect(eight.title).toBe('Ultimate owner chains');
    expect(eight.rows.some(row => row.cut)).toBe(false);
    expect(rowsOf(idx, eight).sort()).toEqual([
      'Kesvik C. → Brindle Property Ltd',
      'Ostrel B. → Brindle Group Plc → Brindle Property Ltd',
    ]);
  }, 30000);
});

describe('the report draws the section title, and its jump menu says the same', () => {
  let undo: (() => void) | null = null;
  let root: FakeElement | null = null;
  beforeEach(() => { vi.useFakeTimers(); undo = installDom(); });
  afterEach(async () => {
    if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
    root = null;
    vi.useRealTimers();
    undo?.();
  });

  it('opening on Layers 8 reads Ultimate owner chains; choosing Layers 1 turns the heading and the menu entry into the bounded wording', async () => {
    const { render } = await import('preact');
    const graph = demoGraph();
    const idx = indexGraph(graph);
    root = new FakeElement('div', null);
    await act(async () => {
      render(h(Report, { index: idx, engine: createPageEngine(graph), subjectId: 'c:ZZ030010', onPick: () => {} }), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(50);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); }); // the sections settle after the first flush
    const c4 = () => (root as FakeElement).byAttr('data-report-section', 'C4')[0]!;
    expect(c4().byTag('h3')[0]!.text).toBe('Ultimate owner chains');
    await act(async () => { c4().byTag('select')[0]!.fire('change', { currentTarget: { value: '1' } }); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(c4().byTag('h3')[0]!.text).toBe('Owner found within 1 layer');
    expect(c4().text).toContain('Brindle Group Plc has owners beyond 1 layer');
    expect(c4().text).not.toMatch(/ultimate/i);
    const jump = (root as FakeElement).byAttr('data-report-menu', 'sections')[0]!;
    await act(async () => { jump.click(); });
    const entries = (root as FakeElement).byAttr('data-report-menu-list', 'sections')[0]!.byTag('button').map(button => button.text);
    expect(entries).toContain('Owner found within 1 layer');
    expect(entries).not.toContain('Ultimate owner chains');
  });
});
