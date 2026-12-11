// The hero's network as data: deterministic, the right size and shape, a chain of five nodes, a clear zone behind the ask field.
import { describe, expect, it } from 'vitest';
import { BOXES, CHAIN_AT, CLEAR_ZONE, buildGraph } from './graph';
import { CAPSULE, CHAIN_TAG_AT, HINT_GAP, OWNER_GAP, TAG_H, tagWidth } from './layout';
import { CHAIN_NAMES, CHAIN_ROLES, OWNER_TAG } from './strings';

const wide = buildGraph('wide');
const tall = buildGraph('tall');

describe('the wide network (laptop and desktop)', () => {
  it('has about 700 nodes and about 600 straight edges (HERO-FINAL keeps a clear corridor round the chain, so a few less than before)', () => {
    expect(wide.n).toBeGreaterThanOrEqual(650);
    expect(wide.n).toBeLessThanOrEqual(780);
    expect(wide.edges.length).toBeGreaterThanOrEqual(570);
    expect(wide.edges.length).toBeLessThanOrEqual(700);
  });
  it('is the same on every build (deterministic)', () => {
    const again = buildGraph('wide');
    expect(Array.from(again.x)).toEqual(Array.from(wide.x));
    expect(Array.from(again.y)).toEqual(Array.from(wide.y));
    expect(again.edges).toEqual(wide.edges);
  });
  it('keeps every node inside the box', () => {
    for (let i = 0; i < wide.n; i++) {
      expect(wide.x[i]!).toBeGreaterThan(0);
      expect(wide.x[i]!).toBeLessThan(BOXES.wide.w);
      expect(wide.y[i]!).toBeGreaterThan(0);
      expect(wide.y[i]!).toBeLessThan(BOXES.wide.h);
    }
  });
  it('is made of star clusters: a hub with 3 to 10 leaves, a few clusters tied by a longer edge, a few dashed edges', () => {
    const leavesOf = new Map<number, number>();
    for (let i = 0; i < wide.n; i++) if (wide.kind[i] === 'leaf') leavesOf.set(wide.hub[i]!, (leavesOf.get(wide.hub[i]!) ?? 0) + 1);
    expect(leavesOf.size).toBeGreaterThan(80);
    const counts = [...leavesOf.values()];
    expect(Math.max(...counts)).toBeLessThanOrEqual(12);
    expect(counts.filter((c) => c >= 3).length / counts.length).toBeGreaterThan(0.7);
    const hubHub = wide.edges.filter((e) => wide.kind[e.a] !== 'leaf' && wide.kind[e.b] !== 'leaf' && !e.chain);
    expect(hubHub.length).toBeGreaterThan(10);
    const dashed = wide.edges.filter((e) => e.dashed).length;
    expect(dashed).toBeGreaterThan(5);
    expect(dashed / wide.edges.length).toBeLessThan(0.15);
  });
  it('never gives an edge a length of zero or more than the cross-link reach', () => {
    for (const e of wide.edges) {
      const d = Math.hypot(wide.x[e.a]! - wide.x[e.b]!, wide.y[e.a]! - wide.y[e.b]!);
      expect(d).toBeGreaterThan(8);
      expect(d).toBeLessThan(420);
    }
  });
  it('holds no node in the clear zone behind the ask field, except none (graph near zero within 24 px of the field)', () => {
    const z = CLEAR_ZONE;
    for (let i = 0; i < wide.n; i++) {
      const inside = wide.x[i]! > z.x0 && wide.x[i]! < z.x1 && wide.y[i]! > z.y0 && wide.y[i]! < z.y1;
      expect(inside, `node ${i} at ${wide.x[i]},${wide.y[i]}`).toBe(false);
    }
  });
});

describe('the traced chain', () => {
  it('is five nodes, bottom up: Company A, Holding B, Holding C, Holding D, the owner, joined by four chain edges (HERO-CHAIN c1)', () => {
    for (const g of [wide, tall]) {
      expect(g.chain.length).toBe(5);
      expect(g.chain.map((id) => g.name[id])).toEqual(['Company A Ltd', 'Holding B Ltd', 'Holding C Ltd', 'Holding D Ltd', 'Person A']);
      const chainEdges = g.edges.filter((e) => e.chain);
      expect(chainEdges.map((e) => [e.a, e.b])).toEqual([0, 1, 2, 3].map((k) => [g.chain[k], g.chain[k + 1]]));
    }
  });
  it('sits where the design puts it, as fractions of the box (the owner\'s zig-zag, zigzag.test.ts), each node higher than the one below', () => {
    for (const g of [wide, tall]) {
      const box = BOXES[g.variant];
      for (let k = 0; k < 5; k++) {
        const id = g.chain[k]!;
        expect(g.x[id]! / box.w).toBeCloseTo(CHAIN_AT[g.variant][k]![0], 2);
        expect(g.y[id]! / box.h).toBeCloseTo(CHAIN_AT[g.variant][k]![1], 2);
      }
      for (let k = 0; k < 4; k++) expect(g.y[g.chain[k]!]!, `${g.variant} ${k}`).toBeGreaterThan(g.y[g.chain[k + 1]!]!);
    }
  });
  it('Holding C is the middle node, out on the right where the zig-zag turns back', () => {
    expect(wide.name[wide.chain[2]!]).toBe('Holding C Ltd');
    expect(Math.max(...wide.chain.slice(0, 4).map((i) => wide.x[i]!))).toBe(wide.x[wide.chain[2]!]);
  });
  it('the owner is a leaf of Holding D only: one edge, never a connector', () => {
    for (const g of [wide, tall]) {
      const owner = g.chain[4]!;
      expect(g.kind[owner]).toBe('owner');
      const mine = g.edges.filter((e) => e.a === owner || e.b === owner);
      expect(mine.length).toBe(1);
      expect([mine[0]!.a, mine[0]!.b]).toContain(g.chain[3]);
    }
  });
  it('the four companies are hubs, each with a small cluster of 5 to 8 leaves close round it (HERO-FINAL, zigzag.test.ts)', () => {
    for (const g of [wide, tall]) for (let k = 0; k < 4; k++) {
      const id = g.chain[k]!;
      expect(g.kind[id]).toBe('hub');
      const leaves = g.edges.filter((e) => !e.chain && (e.a === id || e.b === id)).length;
      expect(leaves, g.name[id]).toBeGreaterThanOrEqual(5);
      expect(leaves, g.name[id]).toBeLessThanOrEqual(8);
    }
  });
});

describe('the chain words never collide (HERO-CHAIN c1), on desktop and on the phone', () => {
  interface R { what: string; x0: number; y0: number; x1: number; y1: number }
  const hit = (a: R, b: R, gap: number) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;
  for (const g of [wide, tall]) {
    const box = BOXES[g.variant];
    const at = (k: number): [number, number] => [g.x[g.chain[k]!]!, g.y[g.chain[k]!]!];
    const rects: R[] = [];
    CHAIN_TAG_AT[g.variant].forEach(([dx, dy], k) => {
      const [x, y] = at(k);
      const w = tagWidth(Math.max(CHAIN_NAMES[k]!.length, CHAIN_ROLES[k]!.length));
      rects.push({ what: `tag ${k}`, x0: x + dx!, y0: y + dy!, x1: x + dx! + w, y1: y + dy! + TAG_H });
    });
    const [ox, oy] = at(4);
    const ow = tagWidth(OWNER_TAG.length + 3);
    rects.push({ what: 'owner tag', x0: ox - CAPSULE.w / 2 - OWNER_GAP - ow, y0: oy - 13, x1: ox - CAPSULE.w / 2 - OWNER_GAP, y1: oy + 13 });
    rects.push({ what: 'capsule', x0: ox - CAPSULE.w / 2, y0: oy - CAPSULE.h / 2, x1: ox + CAPSULE.w / 2, y1: oy + CAPSULE.h / 2 });
    const [ax, ay] = at(0);
    const [hx, hy] = CHAIN_TAG_AT[g.variant][0]!;
    // the hint shows on the wide box only (home-hero.css hides it on the phone)
    if (g.variant === 'wide') rects.push({ what: 'hint', x0: ax + hx!, y0: ay + hy! + TAG_H + HINT_GAP, x1: ax + hx! + tagWidth(11), y1: ay + hy! + TAG_H + HINT_GAP + 22 });
    it(`${g.variant}: no two of the four tags, the owner tag, the capsule and the hint overlap, with 6 px of air`, () => {
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        expect(hit(rects[i]!, rects[j]!, 6), `${g.variant}: ${rects[i]!.what} and ${rects[j]!.what}`).toBe(false);
      }
    });
    it(`${g.variant}: no tag covers a chain node (the ring and 6 px round it)`, () => {
      for (let k = 0; k < 5; k++) {
        const [x, y] = at(k);
        const node: R = { what: `node ${k}`, x0: x - 7, y0: y - 7, x1: x + 7, y1: y + 7 };
        for (const r of rects) if (r.what !== 'capsule' || k !== 4) expect(hit(node, r, 6), `${g.variant}: ${r.what} on node ${k}`).toBe(false);
      }
    });
    it(`${g.variant}: every tag stays inside the box`, () => {
      for (const r of rects) {
        expect(r.x0, r.what).toBeGreaterThanOrEqual(0);
        expect(r.x1, r.what).toBeLessThanOrEqual(box.w);
        expect(r.y0, r.what).toBeGreaterThanOrEqual(0);
        expect(r.y1, r.what).toBeLessThanOrEqual(box.h);
      }
    });
  }
});

describe('the invented names', () => {
  it('every other node has a generic invented name with its own number: Holding <n> Ltd for a hub, Company <n> Ltd for a leaf', () => {
    for (let i = 0; i < wide.n; i++) {
      if (wide.chain.includes(i)) continue;
      if (wide.kind[i] === 'hub') expect(wide.name[i]).toMatch(/^Holding \d+ Ltd$/);
      if (wide.kind[i] === 'leaf') expect(wide.name[i]).toMatch(/^Company \d+ Ltd$/);
    }
    expect(new Set(wide.name).size).toBe(wide.n);
  });
});

describe('adjacency', () => {
  it('lists each edge at both ends', () => {
    for (const e of wide.edges) {
      expect(wide.adj[e.a]).toContain(e.b);
      expect(wide.adj[e.b]).toContain(e.a);
    }
  });
});

describe('the phone network', () => {
  it('is a smaller, taller field with the chain arranged tall: owner top right, Company A bottom left', () => {
    expect(BOXES.tall).toEqual({ w: 360, h: 450 });
    expect(tall.n).toBeGreaterThan(90);
    expect(tall.n).toBeLessThan(220);
    const [a, , , , owner] = tall.chain as [number, number, number, number, number];
    expect(tall.x[owner]! / BOXES.tall.w).toBeGreaterThan(0.7);
    expect(tall.y[owner]! / BOXES.tall.h).toBeLessThan(0.2);
    expect(tall.x[a]! / BOXES.tall.w).toBeLessThan(0.3);
    expect(tall.y[a]! / BOXES.tall.h).toBeGreaterThan(0.8);
  });
});

describe('the clear zone covers the sub line and the field, and the first rows are tight but not crowded', () => {
  // measured on the page at 1440 and 1366: the sub line runs from box y 351 to 394 and ends at x 650, the field is y 418 to 473
  it('reaches up over the sub line and out past its end, so no node and no edge runs through the words', () => {
    expect(CLEAR_ZONE.y0).toBeLessThanOrEqual(340);
    expect(CLEAR_ZONE.y1).toBeGreaterThanOrEqual(480);
    expect(CLEAR_ZONE.x1).toBeGreaterThanOrEqual(690);
    expect(CLEAR_ZONE.x0).toBeLessThanOrEqual(100);
  });
  it('no edge of the wide network crosses it either (a hairline through the sub line is the same as a node there)', () => {
    const z = CLEAR_ZONE;
    const crosses = (ax: number, ay: number, bx: number, by: number): boolean => {
      // Liang-Barsky: does the segment touch the rectangle?
      let t0 = 0;
      let t1 = 1;
      const dx = bx - ax;
      const dy = by - ay;
      for (const [p, q] of [[-dx, ax - z.x0], [dx, z.x1 - ax], [-dy, ay - z.y0], [dy, z.y1 - ay]] as const) {
        if (p === 0) { if (q < 0) return false; continue; }
        const r = q / p;
        if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
      }
      return true;
    };
    const bad = wide.edges.filter((e) => crosses(wide.x[e.a]!, wide.y[e.a]!, wide.x[e.b]!, wide.y[e.b]!));
    expect(bad.length).toBe(0);
  });
  it('the wide network keeps 12 or more box units off the top and the bottom of its box (the graph then starts about 70 px down and ends about 660 at 1366 by 657, as the tight reference has it)', () => {
    expect(Math.min(...Array.from(wide.y))).toBeGreaterThanOrEqual(12);
    expect(Math.max(...Array.from(wide.y))).toBeLessThanOrEqual(BOXES.wide.h - 12);
  });
  it('has no lone node in either box: every node has an edge, so nothing floats above the graph on the phone', () => {
    for (const g of [wide, tall]) for (let i = 0; i < g.n; i++) expect(g.adj[i]!.length, `${g.variant} node ${i} at ${Math.round(g.x[i]!)},${Math.round(g.y[i]!)}`).toBeGreaterThan(0);
  });
  it('the top row of the phone box is part of the graph: the highest node that is not the owner has a neighbour within 60 units', () => {
    const ids = Array.from({ length: tall.n }, (_, i) => i).filter((i) => i !== tall.chain[4]);
    const top = ids.reduce((a, b) => (tall.y[b]! < tall.y[a]! ? b : a));
    const near = tall.adj[top]!.some((o) => Math.hypot(tall.x[o]! - tall.x[top]!, tall.y[o]! - tall.y[top]!) < 60);
    expect(near).toBe(true);
  });
});

describe('the chain tags sit one distance right of their nodes', () => {
  it('has the same horizontal offset for all four tags of the wide box and the first two of the phone box', () => {
    expect(new Set(CHAIN_TAG_AT.wide.map((o) => o[0])).size).toBe(1);
    expect(CHAIN_TAG_AT.tall[0]![0]).toBe(CHAIN_TAG_AT.wide[0]![0]);
    expect(CHAIN_TAG_AT.tall[1]![0]).toBe(CHAIN_TAG_AT.wide[0]![0]);
  });
});
