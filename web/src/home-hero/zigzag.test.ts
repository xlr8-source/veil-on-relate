// HERO-FINAL (owner ruling 19 Nov): the owner's zig-zag, kept, with every chain node's own nodes close round it.
// The design numbers are written here as literals on purpose: a test that imported the constants it guards would move with them.
// Geometry is in box units (wide 1366 by 620, phone 360 by 450). The chain words are px offsets from their nodes, so they are checked at the
// real stage scales too: a word is w px wide at every scale, which is w / s box units.
import { describe, expect, it } from 'vitest';
import { BOXES, CHAIN_AT, buildGraph } from './graph';
import type { Graph, Variant } from './graph';
import { CAPSULE, CHAIN_TAG_AT, HINT_GAP, OWNER_GAP, TAG_H, tagWidth } from './layout';
import { CHAIN_NAMES, CHAIN_ROLES, OWNER_TAG } from './strings';

const G: Record<Variant, Graph> = { wide: buildGraph('wide'), tall: buildGraph('tall') };
const VARIANTS = ['wide', 'tall'] as const;

// ----- geometry -----
const toSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
const side = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
const segGap = (a: number[], b: number[]): number => {
  const [ax, ay, bx, by] = a as [number, number, number, number];
  const [cx, cy, dx, dy] = b as [number, number, number, number];
  if (side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0) return 0;
  return Math.min(toSegment(ax, ay, cx, cy, dx, dy), toSegment(bx, by, cx, cy, dx, dy), toSegment(cx, cy, ax, ay, bx, by), toSegment(dx, dy, ax, ay, bx, by));
};
interface Rect { what: string; x0: number; y0: number; x1: number; y1: number }
const toRect = (x: number, y: number, r: Rect): number => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1));
/** Distance from a segment to a rectangle (0 when it touches or crosses it). */
const segToRect = (s: number[], r: Rect): number => {
  const [ax, ay, bx, by] = s as [number, number, number, number];
  if ((ax >= r.x0 && ax <= r.x1 && ay >= r.y0 && ay <= r.y1) || (bx >= r.x0 && bx <= r.x1 && by >= r.y0 && by <= r.y1)) return 0;
  const sides = [[r.x0, r.y0, r.x1, r.y0], [r.x1, r.y0, r.x1, r.y1], [r.x1, r.y1, r.x0, r.y1], [r.x0, r.y1, r.x0, r.y0]];
  return Math.min(...sides.map((e) => segGap(s, e)));
};
const turn = (a: number, b: number): number => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };

const node = (g: Graph, i: number): [number, number] => [g.x[i]!, g.y[i]!];
const links = (g: Graph): number[][] => [0, 1, 2, 3].map((k) => [...node(g, g.chain[k]!), ...node(g, g.chain[k + 1]!)]);
/** Every node that hangs off chain company k: its non-chain neighbours. */
const hanging = (g: Graph, k: number): number[] => g.adj[g.chain[k]!]!.filter((o) => !g.chain.includes(o));
const chainLeaves = (g: Graph): Set<number> => new Set([0, 1, 2, 3].flatMap((k) => hanging(g, k)));

/** The chain's words at a stage scale s, in box units: the four tags, the owner's tag, the capsule and (wide only) the hint. */
const words = (g: Graph, s: number): Rect[] => {
  const out: Rect[] = [];
  CHAIN_TAG_AT[g.variant].forEach(([dx, dy], k) => {
    const [x, y] = node(g, g.chain[k]!);
    const w = tagWidth(Math.max(CHAIN_NAMES[k]!.length, CHAIN_ROLES[k]!.length));
    out.push({ what: `tag ${k}`, x0: x + dx! / s, y0: y + dy! / s, x1: x + (dx! + w) / s, y1: y + (dy! + TAG_H) / s });
  });
  const [ox, oy] = node(g, g.chain[4]!);
  const ow = tagWidth(OWNER_TAG.length + 3);
  out.push({ what: 'owner tag', x0: ox - (CAPSULE.w / 2 + OWNER_GAP + ow) / s, y0: oy - 13 / s, x1: ox - (CAPSULE.w / 2 + OWNER_GAP) / s, y1: oy + 13 / s });
  out.push({ what: 'capsule', x0: ox - CAPSULE.w / 2 / s, y0: oy - CAPSULE.h / 2 / s, x1: ox + CAPSULE.w / 2 / s, y1: oy + CAPSULE.h / 2 / s });
  if (g.variant === 'wide') {
    const [ax, ay] = node(g, g.chain[0]!);
    const [hx, hy] = CHAIN_TAG_AT.wide[0]!;
    out.push({ what: 'hint', x0: ax + hx! / s, y0: ay + (hy! + TAG_H + HINT_GAP) / s, x1: ax + (hx! + tagWidth(11)) / s, y1: ay + (hy! + TAG_H + HINT_GAP + 22) / s });
  }
  return out;
};
const pad = (r: Rect, p: number): Rect => ({ ...r, x0: r.x0 - p, y0: r.y0 - p, x1: r.x1 + p, y1: r.y1 + p });
/** The real stage scales: wide at 1366x620 (the box), 1280x720 (1.039), 1366x768 (1.148), 1440x900 (1.329), 1920x1080 (1.405); the phone box at 360, 375, 390 and 414 px wide. */
const SCALES: Record<Variant, number[]> = { wide: [1, 1.039, 1.148, 1.329, 1.405], tall: [1, 1.042, 1.083, 1.15] };

describe('the owner\'s zig-zag, kept exactly', () => {
  it('desktop: the five chain nodes stand where the owner\'s still has them (fractions of the box)', () => {
    expect(CHAIN_AT.wide).toEqual([[0.549, 0.883], [0.601, 0.725], [0.716, 0.637], [0.703, 0.411], [0.753, 0.266]]);
  });
  it('phone: the same zig-zag in the narrow box, each node at or above its old height (the first-screen rule, heroPhone.browser.test.ts)', () => {
    expect(CHAIN_AT.tall).toEqual([[0.18, 0.815], [0.36, 0.66], [0.8, 0.49], [0.74, 0.235], [0.8, 0.05]]);
    const before = [0.815, 0.68, 0.49, 0.235, 0.05];
    CHAIN_AT.tall.forEach(([, fy], k) => expect(fy).toBeLessThanOrEqual(before[k]!));
  });
  for (const v of VARIANTS) {
    it(`${v}: Company A bottom left, Holding B up right of it, Holding C to the right, Holding D up and left of C, Person A at the top`, () => {
      const g = G[v];
      const [a, b, c, d, p] = g.chain.map((i) => node(g, i)) as [[number, number], [number, number], [number, number], [number, number], [number, number]];
      // each node higher than the one before it
      for (const [lo, hi] of [[a, b], [b, c], [c, d], [d, p]] as const) expect(hi[1]).toBeLessThan(lo[1]);
      expect(a[0]).toBeLessThan(Math.min(b[0], c[0], d[0], p[0]));
      expect(b[0]).toBeGreaterThan(a[0]);
      expect(c[0]).toBeGreaterThan(b[0]);
      expect(c[0]).toBeGreaterThan(d[0]);
      expect(p[0]).toBeGreaterThan(d[0]);
      // the turns that make the zig-zag: right at B (the climb bends right), left at C (back up to the left), right at D (on to Person A)
      const cross = (o: number[], m: number[], q: number[]): number => (m[0]! - o[0]!) * (q[1]! - m[1]!) - (m[1]! - o[1]!) * (q[0]! - m[0]!);
      expect(Math.sign(cross(b, c, d))).toBe(-Math.sign(cross(c, d, p)));
      expect(Math.sign(cross(a, b, c))).toBe(Math.sign(cross(c, d, p)));
    });
  }
});

describe('nodes close: every node hanging off a chain node sits on a short radius round it', () => {
  for (const v of VARIANTS) {
    const g = G[v];
    it(`${v}: each chain company has 5 to 8 nodes of its own, every one a leaf of it, 14 to 32 box units away`, () => {
      let longest = 0;
      for (let k = 0; k < 4; k++) {
        const hub = g.chain[k]!;
        const mine = hanging(g, k);
        expect(mine.length, CHAIN_NAMES[k]).toBeGreaterThanOrEqual(5);
        expect(mine.length, CHAIN_NAMES[k]).toBeLessThanOrEqual(8);
        for (const o of mine) {
          expect(g.kind[o], `${CHAIN_NAMES[k]} -> ${o}`).toBe('leaf');
          expect(g.hub[o]).toBe(hub);
          const d = Math.hypot(g.x[o]! - g.x[hub]!, g.y[o]! - g.y[hub]!);
          expect(d, `${CHAIN_NAMES[k]} -> ${o}`).toBeGreaterThanOrEqual(14);
          expect(d, `${CHAIN_NAMES[k]} -> ${o}`).toBeLessThanOrEqual(32);
          longest = Math.max(longest, d);
        }
      }
      expect(longest).toBeLessThanOrEqual(32);
    });
    it(`${v}: a chain company's own nodes keep 40 degrees or more off both of its links, so none of them reads as part of the chain`, () => {
      for (let k = 0; k < 4; k++) {
        const [hx, hy] = node(g, g.chain[k]!);
        const dirs = [k > 0 ? g.chain[k - 1]! : -1, g.chain[k + 1]!].filter((i) => i >= 0).map((i) => Math.atan2(g.y[i]! - hy, g.x[i]! - hx));
        for (const o of hanging(g, k)) {
          const a = Math.atan2(g.y[o]! - hy, g.x[o]! - hx);
          for (const t of dirs) expect(turn(a, t), `${CHAIN_NAMES[k]} leaf ${o}`).toBeGreaterThanOrEqual((40 * Math.PI) / 180);
        }
      }
    });
    it(`${v}: the owner has no nodes of its own (its one edge is the chain link from Holding D)`, () => {
      expect(g.adj[g.chain[4]!]).toEqual([g.chain[3]]);
    });
  }
});

describe('nothing crosses the chain, and the field does not crowd it', () => {
  for (const v of VARIANTS) {
    const g = G[v];
    const L = links(g);
    const mine = chainLeaves(g);
    it(`${v}: no edge that is not a chain link crosses a chain link or comes within 10 box units of one (an edge that ends on a chain node is measured against the links it does not share)`, () => {
      let worst = Infinity;
      for (const e of g.edges) {
        if (e.chain) continue;
        const s = [...node(g, e.a), ...node(g, e.b)];
        L.forEach((l, k) => {
          const shares = [g.chain[k]!, g.chain[k + 1]!].some((c) => c === e.a || c === e.b);
          if (shares) return;
          const d = segGap(s, l);
          worst = Math.min(worst, d);
          expect(d, `${v} edge ${e.a}-${e.b} and link ${k}`).toBeGreaterThanOrEqual(10);
        });
      }
      expect(worst).toBeGreaterThanOrEqual(10);
    });
    it(`${v}: no node of the field stands within 26 box units of a chain link; a chain company's own nodes keep 14 off the links that are not theirs`, () => {
      for (let i = 0; i < g.n; i++) {
        if (g.chain.includes(i)) continue;
        L.forEach((l, k) => {
          const d = toSegment(g.x[i]!, g.y[i]!, l[0]!, l[1]!, l[2]!, l[3]!);
          if (!mine.has(i)) expect(d, `${v} node ${i} and link ${k}`).toBeGreaterThanOrEqual(26);
          else if (g.hub[i] !== g.chain[k] && g.hub[i] !== g.chain[k + 1]) expect(d, `${v} chain leaf ${i} and link ${k}`).toBeGreaterThanOrEqual(14);
        });
      }
    });
  }
});

describe('no edge and no node under a chain word, at every real stage scale', () => {
  for (const v of VARIANTS) {
    const g = G[v];
    for (const s of SCALES[v]) {
      const W = words(g, s);
      it(`${v} at scale ${s}: no edge that is not a chain link touches a word (3 px of air)`, () => {
        for (const e of g.edges) {
          if (e.chain) continue;
          const seg = [...node(g, e.a), ...node(g, e.b)];
          for (const r of W) expect(segToRect(seg, pad(r, 3 / s)), `${v} ${s}: edge ${e.a}-${e.b} under ${r.what}`).toBeGreaterThan(0);
        }
      });
      it(`${v} at scale ${s}: no node of the field (dot and 3 px) under a word`, () => {
        for (let i = 0; i < g.n; i++) {
          if (g.chain.includes(i)) continue;
          for (const r of W) expect(toRect(g.x[i]!, g.y[i]!, r), `${v} ${s}: node ${i} under ${r.what}`).toBeGreaterThan(7.5 / s);
        }
      });
      it(`${v} at scale ${s}: no chain link runs under a word (4 px of air), and no two words overlap (6 px of air)`, () => {
        links(g).forEach((l, k) => {
          for (const r of W) {
            if (r.what === 'capsule' && k === 3) continue; // the last link ends in the capsule
            expect(segToRect(l, r) * s, `${v} ${s}: link ${k} and ${r.what}`).toBeGreaterThanOrEqual(4);
          }
        });
        for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) {
          const a = W[i]!;
          const b = W[j]!;
          const air = Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1) * s;
          expect(air, `${v} ${s}: ${a.what} and ${b.what}`).toBeGreaterThanOrEqual(6);
        }
      });
    }
    it(`${v}: every word stays inside the box at scale 1`, () => {
      for (const r of words(g, 1)) {
        expect(r.x0, r.what).toBeGreaterThanOrEqual(0);
        expect(r.x1, r.what).toBeLessThanOrEqual(BOXES[v].w);
        expect(r.y0, r.what).toBeGreaterThanOrEqual(0);
        expect(r.y1, r.what).toBeLessThanOrEqual(BOXES[v].h);
      }
    });
  }
});
