// The two small seams the Explore page uses on the chat panel: clearSignal (leave the answer) and showTiming (no canned timing).
import { afterEach, describe, expect, it } from 'vitest';
import type { FakeElement } from '../genui/testdom';
import { rig, type Rig } from './testrig';

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; });

const hoverable = (r: Rig): FakeElement => r.turns().flatMap((t) => t.all((e) => (e.listeners.get('mouseenter')?.length ?? 0) > 0))[0]!;
async function answered(props: Record<string, unknown>): Promise<Rig> {
  const r = (current = await rig({ props }));
  await r.type('who owns it');
  await r.enter();
  await r.advance(600);
  return r;
}

describe('clearSignal (leave the answer)', () => {
  it('a new value clears the standing highlight, so hovering an old answer and leaving it lights nothing', async () => {
    const r = await answered({ clearSignal: 0 });
    expect(r.graph.applied().at(-1)!.highlight.nodes.length).toBeGreaterThan(0);
    await r.setProps({ clearSignal: 1 });
    expect(r.graph.applied().at(-1)).toEqual({ highlight: { nodes: [], edges: [] }, glow: [], focus: null });
    const row = hoverable(r);
    expect(row).toBeTruthy();
    row.hover();
    row.unhover();
    await r.advance(300);
    expect(r.graph.applied().at(-1)!.highlight).toEqual({ nodes: [], edges: [] });
  });

  it('the first value does nothing (nothing is applied on mount), and the same value again does nothing', async () => {
    const r = (current = await rig({ props: { clearSignal: 0 } }));
    expect(r.graph.applied().length).toBe(0);
    await r.setProps({ clearSignal: 0 });
    expect(r.graph.applied().length).toBe(0);
  });
});

describe('showTiming', () => {
  it('on by default the Cypher block says how long Relate took; false hides the line', async () => {
    expect((await answered({})).root.byAttr('data-relate').length).toBeGreaterThan(0);
    await current!.dispose();
    expect((await answered({ showTiming: false })).root.byAttr('data-relate').length).toBe(0);
  });
});
