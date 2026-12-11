// OWNER-990 (owner #990, #991): Explore shows as much of the loaded .rl file as holds, and the size control says so truthfully.
//   - the count: the page opens its picture on min(nodes in the file, cap) nodes. Two real files, the demo (graph.json, 800 nodes) and
//     samples/second-demo.rl (1,000, OWNER-998: both are cut subsets of their worlds and fit under the cap, so every node is drawn), plus files at the cap: the whole set when the file fits, the first `cap` nodes when it does not.
//     The only nodes past the cap are the ones the first view's lit chain names (graph/sizes.ts firstView: it adds its own nodes and nothing
//     around them), counted here by name, not allowed as slack.
//   - the label: the whole-set button says 'Full' when the loaded file fits under the cap and the cap's number ('1k') when it does not.
//     The same file size picks both, so a file of exactly `cap` nodes says Full and one more says the number.
// The cap itself was measured, not guessed: .factory/reports/OWNER-990.md (every step 1k to full on both files).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToString } from 'preact-render-to-string';
import { afterEach, describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { readJsonBundle } from '../byod/rlBundle';
import { WEB, readJson } from '../testing/contracts';
import { GraphControls } from './GraphControls';
import { indexGraph } from './logic';
import { STEP_TARGET, clusterOrder, defaultFocus, firstViewSync } from './sizes';
import { edge } from './testing/builders';
import { makeSyntheticGraph } from './testing/synthetic';
import type { GraphView, Renderer } from './types';
import { createGraphView } from './view';

const CAP = STEP_TARGET['1k'];
const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;

/** samples/second-demo.rl as the page projects it: Company, Entity and Person nodes, CONTROLS and OFFICER_OF links (MAYBE_SAME is not drawn). */
function secondDemo(): GraphData {
  const bytes = new Uint8Array(readFileSync(resolve(WEB, '..', 'samples', 'second-demo.rl')));
  const g = JSON.parse(new TextDecoder().decode(readJsonBundle(bytes).files.get('graph.json')!)) as {
    nodes: { id: number; labels: string[]; properties: Record<string, string> }[];
    relationships: { type: string; start_node: number; end_node: number; properties: Record<string, string> }[];
  };
  const pid = new Map<number, string>();
  const nodes: GraphData['nodes'] = [];
  for (const n of g.nodes) {
    const label = (['Company', 'Entity', 'Person'] as const).find((l) => n.labels.includes(l));
    if (!label) continue; // the Meta node
    pid.set(n.id, n.properties['id']!);
    nodes.push({ id: n.properties['id']!, label, text: n.properties['name'] ?? n.properties['display'] ?? n.properties['id']!, sub: null, badge: null });
  }
  const edges: GraphData['edges'] = [];
  for (const r of g.relationships) {
    if (r.type !== 'CONTROLS' && r.type !== 'OFFICER_OF') continue;
    const e = edge(r.properties['id']!, pid.get(r.start_node)!, pid.get(r.end_node)!);
    edges.push({ ...e, type: r.type });
  }
  return { nodes, edges, layout: {} };
}

interface Fake extends Renderer { shows: { nodes: { id: string }[] }[] }
function fakeRenderer(): Fake {
  const f: Fake = { shows: [], show(m) { f.shows.push(m); }, mark() {}, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {} };
  return f;
}
/** A view opened the way Explore opens it (the whole-set step), over a fake renderer. */
async function explore(data: GraphData): Promise<{ view: GraphView; shown: string[] }> {
  const fake = fakeRenderer();
  const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => true, initialSize: '1k' });
  view.mount({} as HTMLElement);
  await new Promise((r) => setTimeout(r, 0));
  view.setData(data);
  return { view, shown: fake.shows[fake.shows.length - 1]!.nodes.map((n) => n.id) };
}

/** What the whole-set button says in the size control for this view's counts. */
function wholeSetButton(view: GraphView): string {
  const html = renderToString(<GraphControls view={{ setSize() {}, zoomBy() {}, fit() {} } as unknown as GraphView} counts={view.counts()} reduced />);
  const buttons = [...html.matchAll(/<button[^>]*role="radio"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]!);
  expect(buttons).toHaveLength(2); // Focus and the whole-set step
  expect(buttons[0]).toBe('Focus');
  return buttons[1]!;
}
const expectedLabel = (loaded: number) => (loaded <= CAP ? 'Full' : `${CAP / 1000}k`);

describe('the whole-set step shows min(nodes in the file, cap), and its label says Full or the cap', () => {
  let open: GraphView | null = null;
  afterEach(() => { open?.destroy(); open = null; });

  const files: [string, () => GraphData, number][] = [
    ['the demo, 800 nodes', () => demo, 800],
    ['samples/second-demo.rl, 1,000 nodes', secondDemo, 1000],
  ];
  for (const [name, load, nodes] of files) {
    it(`${name}: the picture holds the first min(${nodes}, cap) nodes of the fixed order, plus the first view's own chain nodes, and the button says ${expectedLabel(nodes)}`, async () => {
      const data = load();
      expect(data.nodes.length).toBe(nodes);
      const { view, shown } = await explore(data);
      open = view;
      const ix = indexGraph(data);
      const slice = clusterOrder(ix, data, defaultFocus(ix, data)).slice(0, Math.min(nodes, CAP));
      const chain = firstViewSync(ix, data)?.highlight.nodes ?? [];
      const outside = new Set(chain.filter((id) => !slice.includes(id)));
      expect(slice).toHaveLength(Math.min(nodes, CAP));
      expect(new Set(shown)).toEqual(new Set([...slice, ...outside]));
      expect(view.counts()).toMatchObject({ step: '1k', loaded: { nodes }, shown: { nodes: Math.min(nodes, CAP) + outside.size } });
      expect(wholeSetButton(view)).toBe(expectedLabel(nodes));
    });
  }

  it('a file that fits under the cap is shown whole and says Full: 45 nodes, and exactly the cap', async () => {
    for (const n of [45, CAP]) {
      const data = makeSyntheticGraph(n, 3);
      expect(data.nodes.length).toBe(n);
      const { view, shown } = await explore(data);
      expect(shown).toHaveLength(n);
      expect(view.counts().shown.nodes).toBe(view.counts().loaded.nodes);
      expect(wholeSetButton(view)).toBe('Full');
      view.destroy();
    }
  });

  it('a file one node over the cap is cut at the cap and says the cap, not Full', async () => {
    const data = makeSyntheticGraph(CAP + 1, 3);
    expect(data.nodes.length).toBe(CAP + 1);
    const { view } = await explore(data);
    open = view;
    expect(view.counts().shown.nodes).toBeLessThan(view.counts().loaded.nodes);
    expect(wholeSetButton(view)).toBe(`${CAP / 1000}k`);
  });
});
