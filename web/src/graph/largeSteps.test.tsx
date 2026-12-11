// FX0b (Orbit 19 Nov, BIG-DEMO B2/B3): the public page offers the Focus and 1k steps only. 10k and All (an unreadable grey disc at
// about 4 frames a second on software rendering) sit behind a maintainer switch in src/graph/largeSteps.ts, off in every committed build.
// The count chip still says how much of the whole store is shown, from the data; the list reaches as much as it did before.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { GraphControls } from './GraphControls';
import { LARGE_STEPS, PUBLIC_STEPS, offeredSteps } from './largeSteps';
import { SIZE_STEPS, STEP_TARGET } from './sizes';
import type { GraphCounts, GraphView } from './types';
import { createGraphView } from './view';

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
const fmt = (n: number) => n.toLocaleString('en-GB');
const view = { setSize() {}, zoomBy() {}, fit() {} } as unknown as GraphView;
const radios = (h: string) => [...h.matchAll(/<button[^>]*role="radio"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
const fakeEl = () => ({ innerHTML: '', ownerDocument: undefined }) as unknown as HTMLElement;

describe('FX0b: the public build offers Focus and 1k only', () => {
  it('the maintainer switch is off in the committed source, written once as a plain constant (a build-time switch, nothing read from the address)', () => {
    expect(LARGE_STEPS).toBe(false);
    const src = readFileSync(join(WEB, 'src', 'graph', 'largeSteps.ts'), 'utf8');
    expect(src).toMatch(/^export const LARGE_STEPS = false;$/m);
    expect(src).not.toMatch(/location|URLSearchParams|import\.meta\.env|process\.env|localStorage/);
  });

  it('the steps offered with the switch off are exactly Focus and 1k; with it on, all four', () => {
    expect(PUBLIC_STEPS).toEqual(['focus', '1k']);
    expect(offeredSteps()).toEqual(['focus', '1k']);
    expect(offeredSteps(false)).toEqual(['focus', '1k']);
    expect(offeredSteps(true)).toEqual([...SIZE_STEPS]);
  });

  it('the size control as the page renders it (no switch passed) has exactly two choices, Focus and Full, on the 800-node demo world', () => {
    const c: GraphCounts = { loaded: { nodes: demo.nodes.length, edges: demo.edges.length }, shown: { nodes: 121, edges: 120 }, step: 'focus' };
    const h = renderToString(<GraphControls view={view} counts={c} reduced />);
    expect(radios(h)).toEqual(['Focus', 'Full']); // the 800-node demo fits under the cap (OWNER-998), so the whole-set step reads Full
    expect(h).not.toMatch(/>10k<|>All</);
    // the phone thumb is one segment wide: the control tells the CSS how many segments there are
    expect(h).toMatch(/--gc-seg-n:\s*2/);
    const css = readFileSync(join(WEB, 'src', 'graph', 'graph.css'), 'utf8');
    expect(css).toContain('width: calc((100% - 2 * var(--space-1)) / var(--gc-seg-n, 4));');
    expect(css).not.toMatch(/var\(--space-1\)\) \/ 4\)/);
  });

  it('a maintainer build (switch on) shows all four, so the large views stay reachable for measuring', () => {
    const c: GraphCounts = { loaded: { nodes: 48210, edges: 50000 }, shown: { nodes: 1000, edges: 999 }, step: '1k' };
    const h = renderToString(<GraphControls view={view} counts={c} reduced largeSteps />);
    expect(radios(h)).toEqual(['Focus', '1k', '10k', 'All']);
    expect(h).toMatch(/--gc-seg-n:\s*4/);
  });
});

describe('FX0b: the count chip stays honest, from the data', () => {
  it('at 1k on the demo world the chip reads "800 of 800", both numbers counted by the view from the loaded graph', () => {
    const v = createGraphView({ probe: () => false, initialSize: '1k' });
    v.mount(fakeEl());
    v.setData(demo);
    const c = v.counts();
    expect(c.loaded.nodes).toBe(demo.nodes.length);
    expect(c.shown.nodes).toBe(Math.min(STEP_TARGET['1k'], demo.nodes.length));
    const h = renderToString(<GraphControls view={view} counts={c} reduced />);
    const text = h.replace(/<[^>]+>/g, '');
    expect(text).toContain(`${fmt(c.shown.nodes)} of ${fmt(c.loaded.nodes)} nodes shown`);
    // the shipped demo world, for the record: the chip says 800 of 800 (OWNER-998: the whole demo file is drawn)
    expect(text).toContain('800 of 800 nodes shown');
  });

  it('the list reaches as far at 1k as it did at All: the same rows (its 500-row cap binds both), so hiding the steps takes nothing from it', () => {
    const rows = (step: '1k' | 'all') => {
      const el = fakeEl();
      const v = createGraphView({ probe: () => false, initialSize: step });
      v.mount(el);
      v.setData(demo);
      return [...el.innerHTML.matchAll(/<li data-id="([cep]:[^"]+)"/g)].map((m) => m[1]);
    };
    const at1k = rows('1k');
    expect(at1k.length).toBeGreaterThan(0);
    expect(at1k).toEqual(rows('all'));
  });
});
