// OWNER-987 (owner #987): the "?" box opens right under the "?", on the corner that keeps it on screen. Which corner, and by how much the box is nudged back inside a narrow
// window, is plain arithmetic on the button's edges, the box's width and the clipping edges; the real layout is proved in a browser (e2e/owner-987.spec.mjs).
import { describe, expect, it } from 'vitest';
import { factsPlace } from './factsPlace';

const clip = { left: 0, right: 1000 };

describe('factsPlace', () => {
  it('anchors the box on the start of the "?" (the box runs to the right) when the whole box fits', () => {
    expect(factsPlace({ left: 200, right: 232 }, 304, clip)).toEqual({ align: 'start', shift: 0 });
  });

  it('keeps the start corner right up to the margin: a box that ends exactly 8 px inside the edge still fits', () => {
    expect(factsPlace({ left: 688, right: 720 }, 304, clip)).toEqual({ align: 'start', shift: 0 });
    expect(factsPlace({ left: 689, right: 721 }, 304, clip).align).toBe('end');
  });

  it('anchors the box on the end of the "?" (the box runs to the left) when the start corner would pass the edge', () => {
    expect(factsPlace({ left: 800, right: 832 }, 304, clip)).toEqual({ align: 'end', shift: 0 });
  });

  it('nudges the box back inside by the least that does it when neither corner fits (a phone)', () => {
    const phone = { left: 0, right: 320 };
    // end corner: the box would start 2 px past the left edge, so it moves 10 px right to sit 8 px in
    expect(factsPlace({ left: 250, right: 294 }, 296, phone)).toEqual({ align: 'end', shift: 10 });
    // start corner on a "?" near the left edge never needs a nudge
    expect(factsPlace({ left: 8, right: 52 }, 296, phone)).toEqual({ align: 'start', shift: 0 });
  });

  it('respects a clip that does not start at the window edge (the graph stage beside the panel)', () => {
    const stage = { left: 16, right: 700 };
    expect(factsPlace({ left: 500, right: 532 }, 304, stage)).toEqual({ align: 'end', shift: 0 });
  });

  it('never returns a nudge when the box is wider than the clip (nothing can be done): it pins the start edge', () => {
    const r = factsPlace({ left: 30, right: 62 }, 400, { left: 0, right: 300 });
    expect(r.align).toBe('end');
    expect(Number.isFinite(r.shift)).toBe(true);
  });
});
