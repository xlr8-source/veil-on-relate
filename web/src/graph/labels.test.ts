// Label placement on the screen (owner ruling A, ask #369, item 1): past the zoom threshold EVERY node in view is named. Collision handling may
// shorten a long name with an ellipsis, never drop it. A label tries the right of its node first, then the left, above and below; its full name
// clear of everything, then its full name across a thin link, then cuts (longest first) the same two ways, and as a last resort the shortest
// cut on the side where it overlaps least. A forced label (hovered, lit, asked) keeps its full name.
import { describe, expect, it } from 'vitest';
import { ELLIPSIS, LABEL_GAP, LABEL_HEIGHT, LABEL_SIDES, labelBox, medianNearest, placeEvery, segmentHitsBox, shortForms, type Box, type EveryItem, type Segment } from './labels';

const seg = (x1: number, y1: number, x2: number, y2: number): Segment => ({ x1, y1, x2, y2 });
const hit = (a: Box, b: Box) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > 0;
/** A node's label at (x, y) with a disc of r px, its forms `widths` px wide (full name first). */
const node = (id: string, x: number, y: number, widths: number[] = [60], priority = 1, r = 5, forced = false): EveryItem => ({ id, x, y, r, widths, priority, forced });

describe('the box of a label on each side of its node', () => {
  it('starts past the disc and the gap, and is as wide as the text', () => {
    const c = { x: 100, y: 100, r: 5, w: 60 };
    expect(labelBox(c, 'right')).toEqual([100 + 5 + LABEL_GAP, 100 + 5 + LABEL_GAP + 60, 100 - LABEL_HEIGHT / 2, 100 + LABEL_HEIGHT / 2]);
    expect(labelBox(c, 'left')).toEqual([100 - 5 - LABEL_GAP - 60, 100 - 5 - LABEL_GAP, 100 - LABEL_HEIGHT / 2, 100 + LABEL_HEIGHT / 2]);
    expect(labelBox(c, 'above')).toEqual([70, 130, 100 - 5 - LABEL_GAP - LABEL_HEIGHT, 100 - 5 - LABEL_GAP]);
    expect(labelBox(c, 'below')).toEqual([70, 130, 100 + 5 + LABEL_GAP, 100 + 5 + LABEL_GAP + LABEL_HEIGHT]);
  });

  it('a segment that crosses a box hits it; one that passes by or stops short does not', () => {
    const b: Box = [0, 100, 0, 20];
    expect(segmentHitsBox(seg(-10, 10, 110, 10), b)).toBe(true);
    expect(segmentHitsBox(seg(50, -50, 50, 50), b)).toBe(true);
    expect(segmentHitsBox(seg(10, 5, 20, 6), b)).toBe(true); // wholly inside
    expect(segmentHitsBox(seg(-10, 30, 110, 30), b)).toBe(false);
    expect(segmentHitsBox(seg(-50, 0, 0, -50), b)).toBe(false);
    expect(segmentHitsBox(seg(-10, -40, 120, 60), b)).toBe(true); // a diagonal through it
    expect(segmentHitsBox(seg(120, -10, 200, 40), b)).toBe(false);
  });
});

describe('shortForms: a name and its shorter cuts, each ending in an ellipsis', () => {
  it('the full name first, then ever shorter cuts of at least 3 letters, each strictly shorter, with no space before the ellipsis', () => {
    const f = shortForms('Harlow Corporate Services Limited');
    expect(f[0]).toBe('Harlow Corporate Services Limited');
    expect(f.length).toBeGreaterThan(3);
    for (let i = 1; i < f.length; i++) {
      expect(f[i]!.endsWith(ELLIPSIS), f[i]).toBe(true);
      expect(f[i]!.length).toBeLessThan(f[i - 1]!.length);
      expect(f[i]!).not.toMatch(/\s…$/);
      expect('Harlow Corporate Services Limited'.startsWith(f[i]!.slice(0, -1))).toBe(true);
    }
    expect(f[f.length - 1]!.length - 1).toBeGreaterThanOrEqual(3);
    expect(f[f.length - 1]!.length - 1).toBeLessThanOrEqual(4);
  });
  it('a short name has no cut (a cut of a 4-letter name would hide as much as it shows)', () => {
    expect(shortForms('Ivy')).toEqual(['Ivy']);
    expect(shortForms('Anchor Ltd').length).toBeGreaterThan(1);
  });
});

describe('placeEvery: every offered label is placed, none dropped', () => {
  it('a label whose right side lies on a link goes to the first free side', () => {
    expect(placeEvery([node('a', 100, 100)], { edges: [seg(100, 100, 300, 100)], discs: [] }).get('a')).toMatchObject({ side: 'left', form: 0, tier: 1 });
    expect(placeEvery([node('a', 100, 100)], { edges: [seg(100, 100, 300, 100), seg(100, 100, -100, 100)], discs: [] }).get('a')).toMatchObject({ side: 'above', tier: 1 });
  });

  it('with every side on a link it is still named, in full, crossing a link on its first side (not dropped)', () => {
    const star = [seg(100, 100, 300, 100), seg(100, 100, -100, 100), seg(100, 100, 100, -100), seg(100, 100, 100, 300)];
    expect(placeEvery([node('a', 100, 100)], { edges: star, discs: [] }).get('a')).toMatchObject({ side: 'right', form: 0, tier: 2 });
  });

  it('a label with no room for its full name on any side takes the longest cut that fits, clear of the others', () => {
    // b sits 70 px to the right of a, hemmed in above and below by two higher-ranked labels: only a cut fits between a's disc and b's
    const items = [node('b', 170, 100, [60], 9), node('top', 100, 79, [200], 8), node('bot', 100, 121, [200], 8), node('a', 100, 100, [120, 80, 40, 20], 1)];
    const discs = items.map((i) => ({ x: i.x, y: i.y, r: i.r, id: i.id }));
    const p = placeEvery(items, { edges: [], discs, bounds: [95, 1000, 0, 1000] });
    expect(p.size).toBe(4);
    const a = p.get('a')!;
    expect(a.tier).toBe(1);
    expect(a.side).toBe('right');
    expect(a.form).toBe(2); // 40 px fits between a's disc (105 + 4) and b's disc (165): 120 and 80 do not
    expect(a.box).toEqual(labelBox({ x: 100, y: 100, r: 5, w: 40 }, 'right'));
  });

  it('a label with no clear box anywhere is still kept, on its shortest cut (never dropped)', () => {
    // three higher-ranked labels, 500 px wide, lie across every side of a: level with it, above it and below it
    const blockers = [node('R', 0, 100, [500], 9, 1), node('U', 0, 84, [500], 9, 1), node('D', 0, 116, [500], 9, 1)];
    const p = placeEvery([...blockers, node('a', 100, 100, [100, 50, 20], 1)], { edges: [], discs: [] });
    expect(p.get('a')).toMatchObject({ form: 2, tier: 3 });
    expect(p.size).toBe(4);
    for (const id of ['R', 'U', 'D']) expect(p.get(id)).toMatchObject({ side: 'right', tier: 1 });
  });

  it('a forced label (hovered, lit, asked) keeps its full name, on its first free side, or on its first side when none is free', () => {
    const star = [seg(100, 100, 300, 100), seg(100, 100, -100, 100), seg(100, 100, 100, -100), seg(100, 100, 100, 300)];
    expect(placeEvery([node('a', 100, 100, [60, 30], 5, 5, true)], { edges: [seg(100, 100, 300, 100)], discs: [] }).get('a')).toMatchObject({ side: 'left', form: 0 });
    expect(placeEvery([node('a', 100, 100, [60, 30], 5, 5, true)], { edges: star, discs: [] }).get('a')).toMatchObject({ side: 'right', form: 0 });
  });

  it('a label never covers another node\'s disc while it has a clear box, its own node aside', () => {
    const p = placeEvery([node('a', 100, 100)], { edges: [], discs: [{ x: 100, y: 100, r: 5, id: 'a' }, { x: 140, y: 100, r: 4 }], pad: 8 });
    expect(p.get('a')!.side).toBe('left'); // with 8 px of air the box would reach its own disc: that one never counts
  });

  it('the higher rank keeps its box; the lower one moves', () => {
    const p = placeEvery([node('low', 120, 104, [100], 1), node('high', 100, 100, [100], 9)], { edges: [], discs: [] });
    expect(p.get('high')!.side).toBe('right');
    expect(p.get('low')!.side).not.toBe('right');
  });

  it('a box stays inside the bounds when one can: a node on the right edge labels to its left', () => {
    expect(placeEvery([node('a', 990, 300, [80])], { edges: [], discs: [], bounds: [0, 1000, 0, 600] }).get('a')!.side).toBe('left');
  });

  it('property: 600 random labels among 900 random links in a 1,000 by 600 px picture: all 600 placed; every clear one meets no other label, link or disc', () => {
    let s = 4242;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000);
    const items = Array.from({ length: 600 }, (_, i) => { const w = 30 + rnd() * 90; return node(`n${i}`, rnd() * 1000, rnd() * 600, [w, w * 0.6, w * 0.3], rnd() * 10, 2 + rnd() * 4); });
    const edges = Array.from({ length: 900 }, () => { const a = items[Math.floor(rnd() * 600)]!, b = items[Math.floor(rnd() * 600)]!; return seg(a.x, a.y, a.x + (b.x - a.x) * 0.08, a.y + (b.y - a.y) * 0.08); });
    const discs = items.map((i) => ({ x: i.x, y: i.y, r: i.r, id: i.id }));
    const t0 = performance.now();
    const placed = placeEvery(items, { edges, discs, pad: 2 });
    expect(performance.now() - t0).toBeLessThan(300);
    expect(placed.size).toBe(600);
    const tiers = [1, 2, 3].map((t) => [...placed.values()].filter((p) => p.tier === t).length);
    console.log(`600 random labels: ${tiers[0]} clear of everything, ${tiers[1]} on a link only, ${tiers[2]} as a last resort; full names ${[...placed.values()].filter((p) => p.form === 0).length}`);
    const all = items.map((i) => ({ i, p: placed.get(i.id)! }));
    for (const { i, p } of all) {
      expect(p.box).toEqual(labelBox({ x: i.x, y: i.y, r: i.r, w: i.widths[p.form]! }, p.side));
      if (p.tier === 3) continue;
      // a clear label meets no other label placed before it or after it on a clear box, and no other disc
      for (const o of all) if (o.i !== i && o.p.tier !== 3) expect(hit(p.box, o.p.box), `${i.id} and ${o.i.id}`).toBe(false);
      for (const d of items) if (d !== i) expect(hit(p.box, [d.x - d.r, d.x + d.r, d.y - d.r, d.y + d.r]), `${i.id} on ${d.id}`).toBe(false);
      if (p.tier === 1) for (const e of edges) expect(segmentHitsBox(e, p.box), i.id).toBe(false);
    }
  });
});

describe('medianNearest: the median gap from a point to its nearest neighbour (what the zoom threshold is worked out from)', () => {
  it('a square grid 10 px apart has a median nearest gap of 10; a pair 3 px apart among far points counts once each', () => {
    const grid = Array.from({ length: 100 }, (_, i) => ({ x: (i % 10) * 10, y: Math.floor(i / 10) * 10 }));
    expect(medianNearest(grid)).toBeCloseTo(10, 6);
    expect(medianNearest([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 500, y: 0 }])).toBeCloseTo(3, 6); // nearest gaps 3, 3, 497
    expect(medianNearest([{ x: 0, y: 0 }])).toBe(0);
    expect(medianNearest([])).toBe(0);
  });
  it('matches a brute-force count on 2,000 random points, fast', () => {
    let s = 99;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000);
    const pts = Array.from({ length: 2000 }, () => ({ x: rnd() * 1000 * (rnd() < 0.3 ? 0.05 : 1), y: rnd() * 600 }));
    const brute = pts.map((p, i) => Math.min(...pts.map((q, j) => (i === j ? Infinity : Math.hypot(p.x - q.x, p.y - q.y))))).sort((a, b) => a - b);
    const t0 = performance.now();
    const m = medianNearest(pts);
    expect(performance.now() - t0).toBeLessThan(100);
    expect(m).toBeCloseTo((brute[999]! + brute[1000]!) / 2, 6);
  });
});
