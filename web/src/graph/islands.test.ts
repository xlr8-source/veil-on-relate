// EXPLORE-1K-PHYS-2: the islands of a big view are its connected components, packed apart with a clear gap.
// EXPLORE-1K-PHYS-3 (Orbit pre-screen): the small trees sat on two concentric rings round the big group, and the owner's complaint was
// rings. The islands are now a loose scatter that fills a box of the panel's shape, with no ring round anything.
// Stable and deterministic: the same islands get the same centres whatever order they come in.
import { describe, expect, it } from 'vitest';
import { ISLAND_GAP, islandKeys, packIslands, type IslandDisc, type PlacedIsland } from './islands';
import { boxOf, centreRings, type IslandAt } from './testing/layoutShape';

/** A seeded shuffle, so a test can give the same islands in another order. */
function shuffled<T>(list: readonly T[], seed: number): T[] {
  const out = [...list];
  let s = seed >>> 0;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** One big island and 60 small trees, about the radii of the demo world's 1k step. */
const demoLike = (): IslandDisc[] => [
  { key: 'c:big', r: 900, size: 446 },
  ...Array.from({ length: 60 }, (_, i) => ({ key: `c:t${String(i).padStart(2, '0')}`, r: 110 + (i % 7) * 6, size: 8 + (i % 7) })),
];

describe('islandKeys: each node is named by the smallest id of its connected component', () => {
  it('components, whatever the order of the links; a node with no link is an island of its own', () => {
    const ids = ['c:5', 'c:2', 'p:9', 'c:7', 'c:1'];
    const links: [string, string][] = [['c:5', 'p:9'], ['p:9', 'c:2'], ['c:7', 'c:9-not-in-view']];
    const keys = islandKeys(ids, links);
    expect(keys.get('c:5')).toBe('c:2');
    expect(keys.get('p:9')).toBe('c:2');
    expect(keys.get('c:7')).toBe('c:7'); // its only link leaves the view
    expect(keys.get('c:1')).toBe('c:1');
    const again = islandKeys(shuffled(ids, 3), shuffled(links, 7).map(([a, b]) => [b, a] as [string, string]));
    for (const id of ids) expect(again.get(id)).toBe(keys.get(id));
  });
});

/** The packed islands as discs, for the measures. */
const discsAt = (discs: readonly IslandDisc[], at: Map<string, [number, number]>, placed: readonly PlacedIsland[] = []): IslandAt[] => [
  ...discs.map((d) => ({ x: at.get(d.key)![0], y: at.get(d.key)![1], r: d.r, size: d.size })),
  ...placed.map((p) => ({ x: p.x, y: p.y, r: p.r, size: p.size })),
];
/** No two discs closer than their radii and the gap. */
function expectGaps(isles: readonly IslandAt[], gap = ISLAND_GAP): void {
  let worst = Infinity;
  for (let i = 0; i < isles.length; i++) for (let j = i + 1; j < isles.length; j++) {
    const a = isles[i]!, b = isles[j]!;
    worst = Math.min(worst, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r - gap);
  }
  expect(worst).toBeGreaterThanOrEqual(-1e-6);
}

describe('the ring measure on island centres (a test helper, checked so the packing tests can trust it)', () => {
  it('two rings of small islands round a big one score high; a seeded scatter of the same islands in a box scores low', () => {
    const rings: IslandAt[] = [{ x: 0, y: 0, r: 900, size: 446 }];
    for (const [n, d] of [[20, 1130], [26, 1480]] as const) for (let k = 0; k < n; k++) rings.push({ x: Math.cos((k / n) * 2 * Math.PI) * d, y: Math.sin((k / n) * 2 * Math.PI) * d, r: 120, size: 9 });
    const ring = centreRings(rings);
    expect(ring.radialPeak).toBeGreaterThan(0.5);
    expect(ring.ringBeads).toBeGreaterThan(0.9);
    let s = 7;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
    const scatter: IslandAt[] = [{ x: -800, y: 0, r: 900, size: 446 }, ...Array.from({ length: 46 }, () => ({ x: (rnd() - 0.5) * 6000, y: (rnd() - 0.5) * 3600, r: 120, size: 9 }))];
    const loose = centreRings(scatter);
    expect(loose.radialPeak).toBeLessThan(0.15);
    expect(loose.ringBeads).toBeLessThan(0.1);
  });
});

describe('packIslands: a loose scatter of islands with clear gaps, filling a box of the panel\'s shape', () => {
  it('no two islands come closer than the gap', () => {
    for (const aspect of [1.6, 1.136, 0.5]) {
      const discs = demoLike();
      expectGaps(discsAt(discs, packIslands(discs, ISLAND_GAP, [], aspect)));
    }
  });

  it('no rings: the small islands do not lie on rings round the big one or round their own middle (earlier layout: radial peak 0.28, ring beads 0.37)', () => {
    for (const aspect of [1.6, 1.136, 0.5]) {
      const discs = demoLike();
      const rings = centreRings(discsAt(discs, packIslands(discs, ISLAND_GAP, [], aspect)));
      expect(rings.radialPeak, `aspect ${aspect}`).toBeLessThan(0.15);
      expect(rings.ringBeads, `aspect ${aspect}`).toBeLessThan(0.15);
    }
  });

  it('fills the panel\'s shape: the box round every island is within 25% of the asked width over height (wide on a desktop, tall on a phone, not a disc)', () => {
    for (const aspect of [1.6, 1.136, 0.5, 2.2]) {
      const discs = demoLike();
      const box = boxOf(discsAt(discs, packIslands(discs, ISLAND_GAP, [], aspect)), aspect);
      expect(Math.abs(box.aspect / aspect - 1), `aspect ${aspect}: box ${box.w.toFixed(0)} x ${box.h.toFixed(0)}`).toBeLessThanOrEqual(0.25);
    }
  });

  it('a wide or a tall panel fits the islands closer than the rings did: under 3,100 px high in a 1.6 panel, under 5,600 px in a 0.5 one (earlier layout: one square box, 3,565 and 7,136 px)', () => {
    for (const [aspect, most] of [[1.6, 3100], [0.5, 5600]] as const) {
      const discs = demoLike();
      expect(boxOf(discsAt(discs, packIslands(discs, ISLAND_GAP, [], aspect)), aspect).fitH, `aspect ${aspect}`).toBeLessThan(most);
    }
  });

  it('is deterministic and stable: the same islands in any order get exactly the same centres', () => {
    const base = packIslands(demoLike(), ISLAND_GAP, [], 1.6);
    for (const seed of [1, 2, 3]) {
      const other = packIslands(shuffled(demoLike(), seed), ISLAND_GAP, [], 1.6);
      for (const [k, p] of base) expect(other.get(k)).toEqual(p);
    }
  });

  it('islands already placed keep their place; new ones are packed near them, clear of them', () => {
    const placed = [{ key: 'c:a', r: 300, size: 100, x: 500, y: -200 }, { key: 'c:b', r: 120, size: 9, x: 500 + 300 + 120 + ISLAND_GAP, y: -200 }];
    const fresh: IslandDisc[] = [{ key: 'c:n1', r: 100, size: 8 }, { key: 'c:n2', r: 90, size: 7 }];
    const at = packIslands(fresh, ISLAND_GAP, placed, 1.6);
    expect(at.has('c:a')).toBe(false); // only the new ones are returned
    const all = discsAt(fresh, at, placed);
    expectGaps(all);
    // near the placed ones: inside a box of the panel's shape round them, not off somewhere else
    for (const d of fresh) expect(Math.hypot(at.get(d.key)![0] - 500, at.get(d.key)![1] + 200)).toBeLessThan(1500);
  });

  it('stays cheap with many islands: 1,000 small ones pack in under 5 s (about 1.3 s here; the 61 islands of the demo 1k step take under 10 ms)', () => {
    const many: IslandDisc[] = Array.from({ length: 1000 }, (_, i) => ({ key: `c:${String(i).padStart(4, '0')}`, r: 40 + (i % 5) * 5, size: 2 }));
    const t0 = performance.now();
    const at = packIslands(many, ISLAND_GAP, [], 1.6);
    expect(at.size).toBe(1000);
    expect(performance.now() - t0).toBeLessThan(5000);
    expectGaps(discsAt(many, at));
  });
});
