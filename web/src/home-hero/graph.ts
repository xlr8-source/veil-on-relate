// The hero network as data: star clusters (a hub with a few leaves), some clusters tied by a longer edge, and one traced chain of
// five nodes. Everything is invented and deterministic. The engine draws these coordinates; the still draws the same ones.
import { BOXES, CAPSULE, CHAIN_AT, CHAIN_TAG_AT, CLEAR_ZONE, HINT_GAP, OWNER_GAP, OWNER_ROOM_CHARS, TAG_H, tagWidth } from './layout';
import type { Variant } from './layout';
import { CROSS_REACH, HUB_SPACING, LEAF_FAR, LEAF_NEAR, ODDS, WIDE_TRIES, leafCount } from './look';
import { makeRng } from './rng';
import { CHAIN_NAMES, CHAIN_ROLES, OWNER, companyName, holdingName } from './strings';

export { BOXES, CHAIN_AT, CLEAR_ZONE } from './layout';
export type { Variant } from './layout';

export type Kind = 'hub' | 'leaf' | 'owner';
export interface Edge { a: number; b: number; dashed: boolean; chain: boolean }

export interface Graph {
  variant: Variant;
  n: number;
  /** Home positions in box units. */
  x: Float32Array;
  y: Float32Array;
  kind: Kind[];
  /** The hub a leaf belongs to (a hub or the owner is its own). */
  hub: Int32Array;
  name: string[];
  edges: Edge[];
  adj: number[][];
  /** Company A, Holding B, Holding C, Holding D, the owner. */
  chain: number[];
}

interface Rect { x0: number; y0: number; x1: number; y1: number }
/** `margin` keeps nodes off the left and right edge, `top` and `bottom` off the top and bottom edge (a little more than the margin: with the 40 px fades the first and last visible rows then sit about 20 px inside the box, as the tight reference had them). */
interface Recipe { seed: number; spacing: number; tries: number; margin: number; top: number; bottom: number; zone: boolean }
const RECIPE: Record<Variant, Recipe> = {
  wide: { seed: 4217, spacing: HUB_SPACING, tries: WIDE_TRIES, margin: 3, top: 14, bottom: 14, zone: true },
  tall: { seed: 978, spacing: 52, tries: 1500, margin: 14, top: 14, bottom: 14, zone: false },
};
// The phone seed is 978 since the phone chain was lifted (HERO-LOCKUP MUST-1): with 977 the lifted chain left the bottom 27 px of the box empty (RV20).

// ----- the chain's own ground (HERO-FINAL, "nodes close") -----
// Each chain company keeps a small cluster of its own on a short radius round it, every leaf well off both of its links, so none reads as part
// of the chain. Nothing else crowds the chain: no other node within CORRIDOR of a link, no edge within EDGE_CLEAR of a link it does not end
// on, and no edge or node under a chain word at any stage scale the page uses.
/** A chain company's leaves stand this far from it, in box units (zigzag.test.ts: 14 to 32). */
export const CHAIN_LEAF = { near: 16, far: 30 } as const;
/** A chain company has 5 to 8 leaves of its own. */
export const CHAIN_LEAVES = { min: 5, spread: 4 } as const;
/** Radians between a chain company's leaf and either of its links (about 46 degrees; zigzag.test.ts asks 40). */
export const LEAF_TURN = 0.8;
/** Two leaves of one chain company keep this far apart, so the small cluster reads as dots, not a smudge. */
const LEAF_APART = 10;
/** No node that is not the chain's own stands within this many box units of a chain link (zigzag.test.ts asks 26); a chain company's leaf keeps OWN_CLEAR off the links that are not its own (asks 14). */
export const CORRIDOR = 28;
const OWN_CLEAR = 16;
const OWN_WORD_PAD = 9;
/** No edge comes within this of a chain link it does not end on (zigzag.test.ts asks 10). */
export const EDGE_CLEAR = 12;
/** How far edges keep off the chain words, in box units. */
const PLATE_PAD = 4;
/** The largest stage scale of each box the page uses (1920 by 1080 for the wide box, a 414 px phone): the words are px, so in box units they
 * are smallest there and largest at scale 1; the rooms below cover every scale between. */
const MAX_SCALE: Record<Variant, number> = { wide: 1.41, tall: 1.15 };

/** The rectangles the chain's words take (the four tags, the hint, the owner's tag) at every stage scale from 1 up, padded by `pad`: no
 * generated node lands in them (14), no edge runs under them (PLATE_PAD). */
function reservedRects(variant: Variant, at: [number, number][], pad = 14): Rect[] {
  const out: Rect[] = [];
  const sMax = MAX_SCALE[variant];
  // a word w px wide at offset d px from its node spans d / s to (d + w) / s box units: the room for every s in [1, sMax] is the box round the two ends
  const pick = (a: [number, number], dx: number, dy: number, w: number, h: number): Rect => ({
    x0: a[0] + Math.min(dx, dx / sMax) - pad, y0: a[1] + Math.min(dy, dy / sMax) - pad,
    x1: a[0] + Math.max(dx + w, (dx + w) / sMax) + pad, y1: a[1] + Math.max(dy + h, (dy + h) / sMax) + pad,
  });
  CHAIN_TAG_AT[variant].forEach(([dx, dy], k) => {
    const chars = Math.max(CHAIN_NAMES[k]!.length, CHAIN_ROLES[k]!.length);
    out.push(pick(at[k]!, dx!, dy!, tagWidth(chars), TAG_H));
  });
  const [ha, hb] = [CHAIN_TAG_AT[variant][0]!, at[0]!];
  out.push(pick(hb, ha[0]!, ha[1]! + TAG_H + HINT_GAP, tagWidth(DRAG_HINT_CHARS), 28));
  const o = at[OWNER_AT]!;
  const ow = tagWidth(OWNER_ROOM_CHARS);
  out.push(pick(o, -(CAPSULE.w / 2) - OWNER_GAP - ow, -15, ow, 30));
  return out;
}
const DRAG_HINT_CHARS = 11;
/** How many companies the chain has (Company A to Holding D), and so the owner's place in it. */
const COMPANIES = CHAIN_NAMES.length;
const OWNER_AT = COMPANIES;

/** Distance from a point to a segment. */
function toSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
const side = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
/** Distance between two segments: 0 when they cross. */
function segmentGap(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  if (side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0) return 0;
  return Math.min(toSegment(ax, ay, cx, cy, dx, dy), toSegment(bx, by, cx, cy, dx, dy), toSegment(cx, cy, ax, ay, bx, by), toSegment(dx, dy, ax, ay, bx, by));
}
/** Whether the straight edge from a to b touches the rectangle (Liang-Barsky). */
function cuts(z: Rect, ax: number, ay: number, bx: number, by: number): boolean {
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
}
/** The smaller angle between two directions, in radians. */
const turnBetween = (a: number, b: number): number => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };

export function buildGraph(variant: Variant): Graph {
  const box = BOXES[variant];
  const rc = RECIPE[variant];
  const R = makeRng(rc.seed);
  const xs: number[] = [];
  const ys: number[] = [];
  const kind: Kind[] = [];
  const hubOf: number[] = [];
  const name: string[] = [];
  const edges: Edge[] = [];
  const at = CHAIN_AT[variant].map(([fx, fy]) => [fx * box.w, fy * box.h] as [number, number]);
  const taken = reservedRects(variant, at);
  /** A chain company's own leaves may come a little nearer the words (still 9 box units off, more than a dot and 3 px at every scale). */
  const ownTaken = reservedRects(variant, at, OWN_WORD_PAD);
  const plates = reservedRects(variant, at, PLATE_PAD);
  /** The four chain links, bottom up: link l runs from chain node l to chain node l + 1. */
  const links = [0, 1, 2, 3].map((l) => [at[l]![0], at[l]![1], at[l + 1]![0], at[l + 1]![1]] as const);
  /** Whether link l ends at chain node k (k = -1: a node off the chain, which no link ends at). */
  const meets = (k: number, l: number): boolean => k >= 0 && (l === k || l === k - 1);
  const zone: Rect = CLEAR_ZONE;
  /** Whether a node may not stand at x, y: in the clear zone, in a word's room, or too near a chain link (`k`: the chain company the node hangs off, -1 for any other). */
  const blocked = (x: number, y: number, k = -1): boolean => {
    if (rc.zone && x > zone.x0 && x < zone.x1 && y > zone.y0 && y < zone.y1) return true;
    if ((k >= 0 ? ownTaken : taken).some((t) => x > t.x0 && x < t.x1 && y > t.y0 && y < t.y1)) return true;
    return links.some((s, l) => !meets(k, l) && toSegment(x, y, s[0], s[1], s[2], s[3]) < (k >= 0 ? OWN_CLEAR : CORRIDOR));
  };
  /** Whether a straight edge may run from a to b: not through the clear zone (a hairline through the words is as bad as a node there), not under a chain word, and not near a chain link it does not end on. */
  const edgeOk = (ax: number, ay: number, bx: number, by: number, k = -1): boolean => {
    if (rc.zone && cuts(zone, ax, ay, bx, by)) return false;
    if (plates.some((p) => cuts(p, ax, ay, bx, by))) return false;
    return links.every((s, l) => meets(k, l) || segmentGap(ax, ay, bx, by, s[0], s[1], s[2], s[3]) >= EDGE_CLEAR);
  };
  const inside = (x: number, y: number): boolean => x > rc.margin && x < box.w - rc.margin && y > rc.top && y < box.h - rc.bottom;
  const add = (k: Kind, x: number, y: number, hub: number, label: (id: number) => string): number => {
    const id = xs.length;
    xs.push(x); ys.push(y); kind.push(k);
    hubOf.push(hub < 0 ? id : hub);
    name.push(label(id));
    return id;
  };
  /** The directions (radians) in which the links leave chain node k. */
  const linkDirs = (k: number): number[] => {
    const out: number[] = [];
    if (k > 0) out.push(Math.atan2(at[k - 1]![1] - at[k]![1], at[k - 1]![0] - at[k]![0]));
    if (k < COMPANIES) out.push(Math.atan2(at[k + 1]![1] - at[k]![1], at[k + 1]![0] - at[k]![0]));
    return out;
  };
  /** Leaves round a hub; `k` is the hub's place on the chain (-1 off the chain): a chain company's leaves stand on its short radius, off its links. */
  const addLeaves = (hub: number, count: number, k = -1): void => {
    let made = 0;
    const own = k >= 0;
    const dirs = own ? linkDirs(k) : [];
    const [near, far] = own ? [CHAIN_LEAF.near, CHAIN_LEAF.far] : [LEAF_NEAR, LEAF_FAR];
    const mine: number[] = [];
    for (let guard = 0; made < count && guard < count * (own ? 40 : 6); guard++) {
      const a = R() * Math.PI * 2;
      const d = near + R() * (far - near);
      const x = xs[hub]! + Math.cos(a) * d;
      const y = ys[hub]! + Math.sin(a) * d;
      if (own && (dirs.some((t) => turnBetween(a, t) < LEAF_TURN) || mine.some((o) => Math.hypot(xs[o]! - x, ys[o]! - y) < LEAF_APART))) continue;
      if (!inside(x, y) || blocked(x, y, k) || !edgeOk(xs[hub]!, ys[hub]!, x, y, k)) continue;
      const leaf = add('leaf', x, y, hub, companyName);
      mine.push(leaf);
      edges.push({ a: hub, b: leaf, dashed: R() < ODDS.leafDashed, chain: false });
      made++;
    }
  };

  // the four chain companies are hubs like any other, each with a small cluster close round it
  const chain: number[] = [];
  for (let k = 0; k < COMPANIES; k++) {
    const id = add('hub', at[k]![0], at[k]![1], -1, () => CHAIN_NAMES[k]!);
    chain.push(id);
    addLeaves(id, CHAIN_LEAVES.min + Math.floor(R() * CHAIN_LEAVES.spread), k);
  }
  const owner = add('owner', at[OWNER_AT]![0], at[OWNER_AT]![1], chain[COMPANIES - 1]!, () => OWNER);
  chain.push(owner);

  // the other hubs: dart throwing keeps them apart and even
  const hubs: number[] = [...chain.slice(0, COMPANIES)];
  for (let t = 0; t < rc.tries; t++) {
    const x = (0.02 + R() * 0.96) * box.w;
    const y = (0.005 + R() * 0.99) * box.h;
    if (!inside(x, y) || blocked(x, y)) continue;
    if (hubs.some((h) => Math.hypot(xs[h]! - x, ys[h]! - y) < rc.spacing + (chain.includes(h) ? 20 : 0))) continue;
    if (at.some(([ax, ay]) => Math.hypot(ax - x, ay - y) < 55)) continue;
    const before = xs.length;
    const h = add('hub', x, y, -1, holdingName);
    addLeaves(h, leafCount(R));
    if (xs.length === before + 1) {
      // no leaf found a place: a lone dot above or beside the graph is not a cluster, so it is taken back
      for (const a of [xs, ys, kind, hubOf, name]) a.length = before;
      continue;
    }
    hubs.push(h);
  }

  // some clusters are tied to a near one by a longer, thin edge
  const linked = new Set<string>();
  for (const h of hubs) {
    if (chain.includes(h) || R() > ODDS.cross) continue;
    let best = -1;
    let bestD = CROSS_REACH;
    for (const o of hubs) {
      if (o === h || chain.includes(o) || linked.has(`${o}-${h}`)) continue;
      const d = Math.hypot(xs[o]! - xs[h]!, ys[o]! - ys[h]!);
      if (d < bestD) { bestD = d; best = o; }
    }
    if (best < 0 || !edgeOk(xs[h]!, ys[h]!, xs[best]!, ys[best]!)) continue;
    linked.add(`${h}-${best}`);
    edges.push({ a: h, b: best, dashed: R() < ODDS.crossDashed, chain: false });
  }

  for (let k = 0; k < COMPANIES; k++) edges.push({ a: chain[k]!, b: chain[k + 1]!, dashed: false, chain: true });

  const n = xs.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const e of edges) { adj[e.a]!.push(e.b); adj[e.b]!.push(e.a); }
  return { variant, n, x: Float32Array.from(xs), y: Float32Array.from(ys), kind, hub: Int32Array.from(hubOf), name, edges, adj, chain };
}
