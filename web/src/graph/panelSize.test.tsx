// D-61 (owner #652): GraphPanel takes the size step it opens on. It hands that step to the view it creates, and the size control reads it
// before any data comes (a control that said Focus for a moment, then 1k, would flash). A caller that passes no step keeps Focus (the bench).
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import type { GraphEvents } from './types';

const made = vi.hoisted(() => ({ opts: null as null | (GraphEvents & { initialSize?: string }) }));
vi.mock('./view', () => ({
  createGraphView: (opts: GraphEvents) => {
    made.opts = opts;
    return {
      mode: 'webgl', ready: Promise.resolve(), mount() {}, setData() {}, apply() {}, zoomTo() {}, screenPos: () => null, destroy() {},
      setSize() {}, getSize: () => 'focus', zoomBy() {}, fit() {}, setCover() {}, setSource() {},
      counts: () => ({ loaded: { nodes: 0, edges: 0 }, shown: { nodes: 0, edges: 0 }, step: 'focus' }),
    };
  },
}));
const { GraphPanel } = await import('./GraphPanel');

describe('GraphPanel: the step it opens on', () => {
  let undo: (() => void) | null = null;
  let root: FakeElement;
  beforeEach(() => { undo = installDom({ reduced: true }); root = document.createElement('div') as unknown as FakeElement; made.opts = null; });
  afterEach(() => { render(null, root as unknown as HTMLElement); undo?.(); undo = null; });
  const draw = (props: { initialSize?: '1k' | 'focus' } = {}) => act(() => { render(<GraphPanel data={null} {...props} />, root as unknown as HTMLElement); });
  const checked = () => root.byAttr('role', 'radio').filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.textContent.trim());

  it('initialSize 1k: the view is created on 1k and the size control reads 1k as the chosen step before any data arrives', () => {
    draw({ initialSize: '1k' });
    expect(made.opts?.initialSize).toBe('1k');
    expect(checked()).toEqual(['1k']);
  });

  it('no initialSize (the bench, every caller but Explore): the view is created on Focus and the control reads Focus, as before', () => {
    draw();
    expect(made.opts?.initialSize).toBe('focus');
    expect(checked()).toEqual(['Focus']);
  });
});
