// The nodes a question adds are hidden while they settle, then fade in where they belong (S3b-fix3). No sigma and no DOM: this tests
// the bookkeeping the renderer drives. What only the browser shows (the fade on screen, the glow reaching the new nodes) is listed
// in the S3b report.
import { describe, expect, it } from 'vitest';
import type { GraphMarks } from './graphState';
import { indexGraph } from './logic';
import { seedPosition } from './viewSim';
import { REVEAL_FADE_MS, Reveal, lightTimes } from './reveal';
import { clusterOrder, defaultFocus, selectView } from './sizes';
import { makeSyntheticGraph } from './testing/synthetic';
import type { RenderModel } from './types';
import { reconcileSim, settleQuietly } from './viewSim';

describe('Reveal: hidden until shown, then a short fade', () => {
  it('hidden nodes are hidden until show(); with fade they start clear and are opaque after the fade time', () => {
    const r = new Reveal();
    r.hide(['a', 'b']);
    expect(r.isHidden('a')).toBe(true);
    expect(r.isHidden('c')).toBe(false);
    expect(r.opacity('c', 0)).toBe(1);
    expect(r.show(1000, true).sort()).toEqual(['a', 'b']);
    expect(r.isHidden('a')).toBe(false);
    expect(r.opacity('a', 1000)).toBe(0);
    expect(r.opacity('a', 1000 + REVEAL_FADE_MS / 2)).toBeCloseTo(0.5, 5);
    expect(r.opacity('a', 1000 + REVEAL_FADE_MS)).toBe(1);
    expect(REVEAL_FADE_MS).toBeGreaterThanOrEqual(150);
    expect(REVEAL_FADE_MS).toBeLessThanOrEqual(250);
  });

  it('step() names the nodes to rewrite while they fade, then once more when done, then nothing', () => {
    const r = new Reveal();
    r.hide(['a']);
    r.show(0, true);
    expect(r.fading).toBe(true);
    expect(r.step(50)).toEqual(['a']);
    expect(r.fading).toBe(true);
    expect(r.step(REVEAL_FADE_MS)).toEqual(['a']); // the last rewrite lands at full opacity
    expect(r.fading).toBe(false);
    expect(r.step(REVEAL_FADE_MS + 16)).toEqual([]);
  });

  it('reduced motion or a plain reveal: the nodes appear at full opacity at once, no fade at all', () => {
    const r = new Reveal();
    r.hide(['a']);
    r.show(0, false);
    expect(r.opacity('a', 0)).toBe(1);
    expect(r.fading).toBe(false);
  });

  it('forget() and clear() drop nodes that left the view', () => {
    const r = new Reveal();
    r.hide(['a', 'b', 'c']);
    r.forget('a');
    expect(r.isHidden('a')).toBe(false);
    r.clear();
    expect(r.hiddenCount).toBe(0);
    expect(r.show(0, true)).toEqual([]);
  });
});

describe('the light of a node that was hidden starts when it appears (lightTimes)', () => {
  const marks: GraphMarks = {
    nodes: new Map([['old', { mark: 'lit', glow: 0 }], ['new', { mark: 'lit', glow: 2 }], ['plain', { mark: 'normal', glow: null }]]),
    edges: new Map([['e1', { mark: 'lit', order: 1 }], ['e2', { mark: 'normal', order: null }]]),
    glowOrder: ['old', 'new'], focus: null, unknown: { nodes: [], edges: [] },
  } as unknown as GraphMarks;

  it('every lit node and edge gets now + order * stagger; plain ones get nothing', () => {
    const t = lightTimes(marks, 100, 50);
    expect([...t.keys()].sort()).toEqual(['e1', 'new', 'old']);
    expect(t.get('old')).toBe(100);
    expect(t.get('new')).toBe(200);
    expect(t.get('e1')).toBe(150);
  });

  it('only the ids asked for are timed, from the time they appear, not from the time the question was marked', () => {
    const marked = lightTimes(marks, 100, 50).get('new')!;
    const t = lightTimes(marks, 1500, 50, new Set(['new']));
    expect([...t.keys()]).toEqual(['new']);
    expect(t.get('new')).toBe(1600);
    expect(t.get('new')!).toBeGreaterThan(marked);
  });
});

describe('an answer\'s added nodes: hidden while they settle, shown once at rest (order of events)', () => {
  const data = makeSyntheticGraph(3000, 11);
  const ix = indexGraph(data);
  const focusA = defaultFocus(ix, data)!;
  const far = clusterOrder(ix, data, focusA).slice(1500, 1508);

  function modelOf(include: string[], quiet: boolean): RenderModel {
    const view = selectView(data, ix, 'focus', focusA, undefined, include);
    const degrees = new Map(view.ids.map((id) => [id, ix.incident.get(id)?.length ?? 0] as const));
    return { nodes: view.nodes, edges: view.edges, layout: data.layout, degrees, layoutScale: 1, step: 'focus', focus: focusA, animate: true, ...(quiet ? { quiet: true } : {}) };
  }

  it('no added node is visible before the settle ends; at rest they are revealed, away from their seed spots', () => {
    const base = modelOf([], false);
    const at = new Map<string, [number, number]>();
    const sg0 = reconcileSim(null, { model: base, index: ix, shownAt: () => null, layoutAt: (n) => seedPosition(n.id, 300) });
    sg0.sim.run();
    for (const n of sg0.sim.nodes) at.set(n.id, [n.x, n.y]);
    const before = new Map(at);

    const model = modelOf(far, true);
    const had = new Set(at.keys());
    const sg = reconcileSim(sg0, { model, index: ix, shownAt: (id) => at.get(id) ?? null, layoutAt: (n) => seedPosition(n.id, 300) });
    expect(sg.quiet).toBe(true);
    const fresh = model.nodes.map((n) => n.id).filter((id) => !had.has(id));
    expect(fresh.length).toBeGreaterThan(0);
    // the renderer adds each fresh node at its seed spot, hidden (renderer.addNode reads sim.get(id))
    const seed = new Map(fresh.map((id) => [id, [sg.sim.get(id)!.x, sg.sim.get(id)!.y] as [number, number]]));
    const reveal = new Reveal();
    if (sg.quiet) reveal.hide(fresh);

    let t = 0;
    let slices = 0;
    while (!settleQuietly(sg, 8, () => t++)) {
      slices++;
      for (const id of fresh) expect(reveal.isHidden(id), `${id} hidden while settling`).toBe(true);
      if (slices > 2000) break;
    }
    expect(slices).toBeGreaterThan(1);
    // settled: the renderer writes the positions once and reveals
    const shown = reveal.show(5000, true);
    expect(shown.sort()).toEqual([...fresh].sort());
    for (const id of fresh) expect(reveal.isHidden(id)).toBe(false);
    // they are shown at the resting place, which is not the seed spot (so a node drawn at its seed spot would have been a jump)
    const moved = fresh.map((id) => { const n = sg.sim.get(id)!; const s = seed.get(id)!; return Math.hypot(n.x - s[0], n.y - s[1]); });
    expect(Math.max(...moved)).toBeGreaterThan(5);
  });

  it('a size step (not quiet) hides nothing: the nodes spring into room as before', () => {
    const base = modelOf([], false);
    const sg0 = reconcileSim(null, { model: base, index: ix, shownAt: () => null, layoutAt: (n) => seedPosition(n.id, 300) });
    sg0.sim.run();
    const sg = reconcileSim(sg0, { model: modelOf(far, false), index: ix, shownAt: () => null, layoutAt: (n) => seedPosition(n.id, 300) });
    expect(sg.quiet).toBeFalsy();
  });
});
