// EXPLORE-1K-PHYS-3 (Orbit pre-screen): 0.3 s after the 1k click the count read "-92 of 9,600 companies and people shown, -91 links".
// Cause (measured in the browser, reports/EXPLORE-1K-PHYS-3.md): the count-up took its start time from performance.now() when the step
// landed, and the first animation frame's timestamp is the time that frame began, which comes earlier when the step lands inside the frame
// (here 4 to 19 ms earlier, in 4 of 4 runs). The eased fraction of a negative time runs the count backwards past where it started:
// 11 - 989 x 0.148 = -135 at 18.8 ms early. These tests drive the real controls through every step of a load, with frames that begin
// before the step lands, and read every number the visible count shows.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import { GraphControls } from './GraphControls';
import type { GraphCounts, GraphView } from './types';

const view = { setSize() {}, zoomBy() {}, fit() {}, mode: 'webgl' } as unknown as GraphView;
const at = (step: GraphCounts['step'], nodes: number, edges: number): GraphCounts => ({ loaded: { nodes: 9600, edges: 5842 }, shown: { nodes, edges }, step });

let undo: (() => void) | null = null;
let clock = 0;
let queue: ((t: number) => void)[] = [];
beforeEach(() => {
  undo = installDom();
  clock = 1000;
  queue = [];
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  const g = globalThis as Record<string, unknown>;
  g['requestAnimationFrame'] = (fn: (t: number) => void) => { queue.push(fn); return queue.length; };
  g['cancelAnimationFrame'] = (id: number) => { queue[id - 1] = () => {}; };
});
afterEach(() => { vi.restoreAllMocks(); undo?.(); undo = null; });

/** The two numbers the visible (aria-hidden) count shows now. */
function readout(root: FakeElement): [number, number] {
  const span = root.byAttr('aria-hidden', 'true').find((e) => e.text.includes('nodes shown'))!;
  const nums = span.byTag('strong').map((s) => Number(s.text.replace(/,/g, '')));
  return [nums[0]!, nums[1]!];
}

/** Run the frames asked for, the first beginning `early` ms before now (the step landed inside it), then one every 16.7 ms. */
async function frames(early: number, n: number, root: FakeElement, seen: [number, number][]): Promise<void> {
  let t = clock - early;
  for (let i = 0; i < n && queue.length > 0; i++) {
    const run = queue;
    queue = [];
    await act(() => { for (const fn of run) fn(t); });
    seen.push(readout(root));
    t += 16.7;
    clock = t;
  }
}

describe('the count over the graph never shows a number outside the step it counts through (EXPLORE-1K-PHYS-3)', () => {
  it('every step of a load (nothing, Focus, 1k, back to Focus, 1k again, 1k cut short by Focus), each landing up to a frame late: never below the start, never past the end, never negative', async () => {
    const root = new FakeElement('div', null);
    const steps: [GraphCounts, number][] = [
      [at('focus', 0, 0), 0], // the panel before the graph has loaded
      [at('focus', 11, 10), 4.4], // Focus on the default company
      [at('1k', 1000, 975), 18.8], // the 1k click: the step lands 18.8 ms into its frame (the -135 run)
      [at('focus', 11, 10), 16.7],
      [at('1k', 1000, 975), 9.1],
    ];
    let prev: [number, number] = [0, 0];
    for (const [c, early] of steps) {
      await act(() => { render(<GraphControls view={view} counts={c} countMs={400} />, root as unknown as Element); });
      const seen: [number, number][] = [];
      await frames(early, 40, root, seen);
      const want: [number, number] = [c.shown.nodes, c.shown.edges];
      for (const [k, v] of seen.entries()) {
        for (const i of [0, 1] as const) {
          expect(v[i], `frame ${k} of ${want.join('/')}: ${v.join('/')}`).toBeGreaterThanOrEqual(Math.min(prev[i], want[i]));
          expect(v[i], `frame ${k} of ${want.join('/')}: ${v.join('/')}`).toBeLessThanOrEqual(Math.max(prev[i], want[i]));
        }
      }
      expect(readout(root)).toEqual(want);
      prev = want;
    }
    // a step cut short: 1k lands, two frames later Focus lands, both inside their frames
    await act(() => { render(<GraphControls view={view} counts={at('1k', 1000, 975)} countMs={400} />, root as unknown as Element); });
    const seen: [number, number][] = [];
    await frames(12, 2, root, seen);
    await act(() => { render(<GraphControls view={view} counts={at('focus', 11, 10)} countMs={400} />, root as unknown as Element); });
    await frames(15, 40, root, seen);
    for (const v of seen) for (const i of [0, 1] as const) { expect(v[i]).toBeGreaterThanOrEqual(0); expect(v[i]).toBeLessThanOrEqual([1000, 975][i]!); }
    expect(readout(root)).toEqual([11, 10]);
    await act(() => { render(null, root as unknown as Element); });
  });

  it('the first frame of a count shows where it starts: Focus to 1k reads 11 and 10 on the frame the step lands in (it read -135 and -133)', async () => {
    const root = new FakeElement('div', null);
    await act(() => { render(<GraphControls view={view} counts={at('focus', 11, 10)} countMs={400} />, root as unknown as Element); });
    await act(() => { render(<GraphControls view={view} counts={at('1k', 1000, 975)} countMs={400} />, root as unknown as Element); });
    const seen: [number, number][] = [];
    await frames(18.8, 1, root, seen);
    expect(seen[0]).toEqual([11, 10]);
    await frames(0, 40, root, seen);
    expect(readout(root)).toEqual([1000, 975]);
    await act(() => { render(null, root as unknown as Element); });
  });
});
