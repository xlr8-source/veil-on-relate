// BUG-EXPLORE-1127 item 1 (owner #692): "All the nodes are dark when it first lands." With no selection and no answer nothing may be dimmed:
// dimming is relative to an answer path, a focus or a selection. The first view keeps the ring and the lit chain (a mark, drawn still) but the
// rest of the picture stays at full strength, at Focus and on the whole set alike.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { EMPTY_SYNC, type GraphMarks } from './graphState';
import { indexGraph } from './logic';
import { defaultFocus, firstViewSync } from './sizes';
import type { Renderer } from './types';
import { createGraphView } from './view';

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
const dimmed = (m: GraphMarks) => [...m.nodes].filter(([, v]) => v.mark === 'dim').length + [...m.edges].filter(([, v]) => v.mark === 'dim').length;

async function open(initialSize: 'focus' | '1k') {
  const calls: GraphMarks[] = [];
  const fake: Renderer = { show() {}, mark(m) { calls.push(m); }, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {} };
  const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => true, initialSize });
  view.mount({} as HTMLElement);
  await new Promise((res) => setTimeout(res, 0));
  view.setData(demo);
  return { view, last: () => calls.at(-1)! };
}

describe('landing: nothing is dimmed before a selection, a focus or an answer', () => {
  it.each(['1k', 'focus'] as const)('the first picture at %s has no dimmed node or link, and still has the ring and the chain', async (step) => {
    const { view, last } = await open(step);
    const m = last();
    expect(dimmed(m)).toBe(0);
    expect(m.asked).toBe(defaultFocus(indexGraph(demo), demo));
    expect([...m.nodes.values()].filter((v) => v.mark === 'lit').length).toBe(firstViewSync(indexGraph(demo), demo)!.highlight.nodes.length);
    view.destroy();
  });

  it('an empty sync before any answer (a mode switch, a refresh) still dims nothing; an answer dims the rest; leaving it dims nothing', async () => {
    const { view, last } = await open('1k');
    view.apply(EMPTY_SYNC);
    expect(dimmed(last())).toBe(0);
    const other = firstViewSync(indexGraph(demo), demo)!.highlight.nodes.find((id) => id !== defaultFocus(indexGraph(demo), demo))!;
    view.apply({ highlight: { nodes: [other], edges: [] }, glow: [], focus: null });
    expect(dimmed(last())).toBeGreaterThan(0);
    view.apply(EMPTY_SYNC);
    expect(dimmed(last())).toBe(0);
    view.destroy();
  });
});
