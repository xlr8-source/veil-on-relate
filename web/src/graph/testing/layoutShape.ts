// Test helper (never imported by the app): what a settled picture looks like, as numbers (EXPLORE-1K-PHYS).
// The rings the owner saw on the 1k step are walls: nodes of unrelated trees pressed into one line where the repulsion stops and the
// centre pull holds them. A wall shows up as nodes whose nearest strangers sit close by on both sides. Nodes of one tree may sit close
// (a company and its owners); strangers are nodes more than 2 hops apart (not linked, not sharing a neighbour).

export type Positions = ReadonlyMap<string, readonly [number, number]>;

export interface LayoutShape {
  /** Share of nodes whose two nearest strangers both sit within `near` px, more than 140 degrees apart: a bead on a wall. */
  wallBeads: number;
  /** Share of nodes with a stranger within `close` px. */
  strangersClose: number;
}

export function layoutShape(ids: readonly string[], edges: readonly (readonly [string, string])[], pos: Positions, near = 60, close = 30): LayoutShape {
  const adj = new Map<string, Set<string>>(ids.map((id) => [id, new Set<string>()]));
  for (const [a, b] of edges) { adj.get(a)?.add(b); adj.get(b)?.add(a); }
  const related = (a: string, b: string): boolean => {
    const na = adj.get(a)!;
    if (na.has(b)) return true;
    for (const m of na) if (adj.get(m)?.has(b)) return true;
    return false;
  };
  // a grid of `near` px cells: the nodes within `near` of a node are in its cell or the 8 around it
  const cell = (v: number) => Math.floor(v / near);
  const grid = new Map<string, string[]>();
  for (const id of ids) {
    const [x, y] = pos.get(id)!;
    const k = `${cell(x)},${cell(y)}`;
    const l = grid.get(k);
    if (l) l.push(id); else grid.set(k, [id]);
  }
  let beads = 0;
  let closeOnes = 0;
  for (const id of ids) {
    const [x, y] = pos.get(id)!;
    const strangers: { dx: number; dy: number; d: number }[] = [];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const o of grid.get(`${cell(x) + i},${cell(y) + j}`) ?? []) {
          if (o === id || related(id, o)) continue;
          const [ox, oy] = pos.get(o)!;
          const d = Math.hypot(ox - x, oy - y);
          if (d <= near) strangers.push({ dx: ox - x, dy: oy - y, d });
        }
      }
    }
    strangers.sort((p, q) => p.d - q.d);
    if (strangers.length > 0 && strangers[0]!.d <= close) closeOnes++;
    if (strangers.length >= 2) {
      const [a, b] = strangers as [typeof strangers[0], typeof strangers[0]];
      const cos = (a.dx * b.dx + a.dy * b.dy) / Math.max(1e-9, a.d * b.d);
      if (cos < Math.cos((140 * Math.PI) / 180)) beads++;
    }
  }
  return { wallBeads: beads / ids.length, strangersClose: closeOnes / ids.length };
}

// ---- islands (EXPLORE-1K-PHYS-2) ----------------------------------------------------------------------------------------------
// Orbit's pre-screen of the fixed 1k step: still one uniform disc, the small ownership trees spread evenly through it, nothing showing
// where one group ends. An island is a connected component of the picture; the islands read as separate groups when the hull of each
// one stands clear of every other hull.

type Pt = readonly [number, number];

/** Each node's island: the smallest id of its connected component (so the key does not depend on the order of anything). */
export function islandsOf(ids: readonly string[], edges: readonly (readonly [string, string])[]): Map<string, string> {
  const up = new Map<string, string>(ids.map((id) => [id, id]));
  const root = (a: string): string => {
    let r = a;
    while (up.get(r) !== r) r = up.get(r)!;
    for (let c = a; c !== r;) { const n = up.get(c)!; up.set(c, r); c = n; }
    return r;
  };
  // the smaller root wins, so the root of every component is its smallest id
  for (const [a, b] of edges) {
    if (!up.has(a) || !up.has(b)) continue;
    const ra = root(a), rb = root(b);
    if (ra !== rb) { if (ra < rb) up.set(rb, ra); else up.set(ra, rb); }
  }
  return new Map(ids.map((id) => [id, root(id)]));
}

/** Convex hull, counter-clockwise, without repeated or collinear points (one point, or two for a segment, when that is all there is). */
export function hull(points: readonly Pt[]): Pt[] {
  const ps = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Pt[]): Pt[] => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  if (ps.length <= 1) return ps;
  const h = [...half(ps), ...half([...ps].reverse())];
  return h.length > 0 ? h : [ps[0]!];
}

const segDist = (p: Pt, a: Pt, b: Pt): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const side = (a: Pt, b: Pt, p: Pt) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
const edgesOf = (h: Pt[]): [Pt, Pt][] => (h.length === 1 ? [[h[0]!, h[0]!]] : h.length === 2 ? [[h[0]!, h[1]!]] : h.map((p, i) => [p, h[(i + 1) % h.length]!] as [Pt, Pt]));
/** Inside or on a convex counter-clockwise polygon of 3 or more points. */
const within = (p: Pt, h: Pt[]): boolean => h.length >= 3 && h.every((a, i) => side(a, h[(i + 1) % h.length]!, p) >= 0);

/** The distance between two convex hulls, 0 when they touch or overlap. */
export function hullDistance(a: Pt[], b: Pt[]): number {
  if (a.some((p) => within(p, b)) || b.some((p) => within(p, a))) return 0;
  const ea = edgesOf(a), eb = edgesOf(b);
  for (const [p, q] of ea) for (const [r, s] of eb) {
    if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) return 0;
  }
  let d = Infinity;
  for (const p of a) for (const [r, s] of eb) d = Math.min(d, segDist(p, r, s));
  for (const p of b) for (const [r, s] of ea) d = Math.min(d, segDist(p, r, s));
  return d;
}

export interface IslandGaps {
  /** Connected components in the picture. */
  islands: number;
  /** The narrowest clear gap between two islands, px: the distance between their hulls less the largest disc radius of each (0 or less: they touch). Infinity for one island. */
  minGap: number;
  /** The two islands (keys) with the narrowest gap. */
  worst: [string, string] | null;
}

/** How clear of each other the islands of a picture stand. `radius` is a node's disc radius (the hulls are drawn through the disc centres). */
export function islandGaps(ids: readonly string[], edges: readonly (readonly [string, string])[], pos: Positions, radius: (id: string) => number = () => 0): IslandGaps {
  const key = islandsOf(ids, edges);
  const members = new Map<string, string[]>();
  for (const id of ids) { const k = key.get(id)!; const l = members.get(k); if (l) l.push(id); else members.set(k, [id]); }
  const isles = [...members].map(([k, list]) => {
    const pts = list.map((id) => pos.get(id)!);
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return { k, h: hull(pts), r: Math.max(0, ...list.map(radius)), cx, cy, reach: Math.max(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy))) };
  });
  let minGap = Infinity;
  let worst: [string, string] | null = null;
  for (let i = 0; i < isles.length; i++) {
    for (let j = i + 1; j < isles.length; j++) {
      const a = isles[i]!, b = isles[j]!;
      // far apart for sure: the hulls are inside the circles round each centre
      if (Math.hypot(a.cx - b.cx, a.cy - b.cy) - a.reach - b.reach - a.r - b.r >= minGap) continue;
      const gap = hullDistance(a.h, b.h) - a.r - b.r;
      if (gap < minGap) { minGap = gap; worst = [a.k, b.k]; }
    }
  }
  return { islands: isles.length, minGap, worst };
}

// ---- rings of islands (EXPLORE-1K-PHYS-3) -------------------------------------------------------------------------------------
// Orbit's pre-screen of the islands: the small trees sat on two concentric rings round the big group, and the owner's complaint was rings.
// The measure of the earlier build (a node whose two nearest strangers sit on opposite sides of it, a bead on a wall) applied to island centres, with
// the radial histogram: a ring is many centres at one distance from a middle, each with its two nearest neighbours at that same distance on
// either side of it. The middles tried: the biggest island and the mean of the small islands' centres.

/** An island as a disc: its centre, its radius, px, and its node count. */
export interface IslandAt { x: number; y: number; r: number; size: number }

export interface CentreRings {
  /** The most small-island centres in one annulus a quarter of a median small radius wide each side, over all small islands. */
  radialPeak: number;
  /**
   * Share of small islands with a ring mate on either side: two of its near neighbours (up to 6, no farther than 1.5 times the nearest) that
   * sit within half a median small radius of its own distance from the middle, more than 140 degrees apart round it.
   */
  ringBeads: number;
}

/** How much the island centres lie on rings round the biggest island or round the middle of the small ones (the worse of the two). */
export function centreRings(isles: readonly IslandAt[]): CentreRings {
  if (isles.length < 4) return { radialPeak: 0, ringBeads: 0 };
  const big = [...isles].sort((a, b) => b.size - a.size || b.r - a.r)[0]!;
  const small = isles.filter((d) => d !== big);
  const radii = small.map((d) => d.r).sort((a, b) => a - b);
  const med = radii[Math.floor(radii.length / 2)]!;
  const mid = { x: small.reduce((t, d) => t + d.x, 0) / small.length, y: small.reduce((t, d) => t + d.y, 0) / small.length };
  // the near small neighbours of each small island (they do not depend on the middle): up to 6, no farther than 1.5 times the nearest
  const nearest = small.map((d, i) => {
    const by = small.map((e, j) => ({ j, d: Math.hypot(e.x - d.x, e.y - d.y) })).filter((o) => o.j !== i).sort((a, b) => a.d - b.d || a.j - b.j);
    return by.filter((o) => o.d <= 1.5 * by[0]!.d).slice(0, 6).map((o) => o.j);
  });
  let radialPeak = 0, ringBeads = 0;
  for (const o of [{ x: big.x, y: big.y }, mid]) {
    const dist = small.map((d) => Math.hypot(d.x - o.x, d.y - o.y));
    let peak = 0;
    for (const a of dist) peak = Math.max(peak, dist.filter((b) => Math.abs(b - a) <= med / 4).length);
    let beads = 0;
    small.forEach((d, i) => {
      const mates = nearest[i]!.filter((j) => Math.abs(dist[j]! - dist[i]!) <= med / 2);
      const apart = mates.some((j, a) => mates.slice(a + 1).some((k) => {
        const ax = small[j]!.x - d.x, ay = small[j]!.y - d.y, bx = small[k]!.x - d.x, by = small[k]!.y - d.y;
        return (ax * bx + ay * by) / Math.max(1e-9, Math.hypot(ax, ay) * Math.hypot(bx, by)) < Math.cos((140 * Math.PI) / 180);
      }));
      if (apart) beads++;
    });
    radialPeak = Math.max(radialPeak, peak / small.length);
    ringBeads = Math.max(ringBeads, beads / small.length);
  }
  return { radialPeak, ringBeads };
}

/** Each island of a picture as a disc: the mean of its nodes, the reach of its farthest node plus `radius`, and its node count. */
export function islandsAt(ids: readonly string[], edges: readonly (readonly [string, string])[], pos: Positions, radius: (id: string) => number = () => 0): IslandAt[] {
  const key = islandsOf(ids, edges);
  const members = new Map<string, string[]>();
  for (const id of ids) { const k = key.get(id)!; const l = members.get(k); if (l) l.push(id); else members.set(k, [id]); }
  return [...members].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, list]) => {
    const pts = list.map((id) => pos.get(id)!);
    const x = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const y = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return { x, y, r: Math.max(...list.map((id) => Math.hypot(pos.get(id)![0] - x, pos.get(id)![1] - y) + radius(id))), size: list.length };
  });
}

/** The box round every disc: its width over its height, and the height of the box of aspect `aspect` that holds it (what a camera fit pays). */
export function boxOf(isles: readonly { x: number; y: number; r: number }[], aspect: number): { w: number; h: number; aspect: number; fitH: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const d of isles) { x0 = Math.min(x0, d.x - d.r); x1 = Math.max(x1, d.x + d.r); y0 = Math.min(y0, d.y - d.r); y1 = Math.max(y1, d.y + d.r); }
  const w = x1 - x0, h = y1 - y0;
  return { w, h, aspect: w / h, fitH: Math.max(h, w / aspect) };
}

/** The dragged node and the nodes it controls, directly and through layers (ORBIT RULING 5: its subordinates). */
export function subordinates(id: string, edges: readonly { src: string; dst: string; type: string }[]): Set<string> {
  const down = new Map<string, string[]>();
  for (const e of edges) if (e.type === 'CONTROLS') (down.get(e.src) ?? down.set(e.src, []).get(e.src)!).push(e.dst);
  const out = new Set([id]);
  for (const q = [id]; q.length > 0;) for (const m of down.get(q.pop()!) ?? []) if (!out.has(m)) { out.add(m); q.push(m); }
  return out;
}
