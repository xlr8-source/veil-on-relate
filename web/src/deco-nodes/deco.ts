// The decorative field: the hero's faint background network (grey nodes, thin links, a few dashed) for other surfaces. It is built with
// the hero's own numbers (home-hero/look.ts) and its seeded generator, in px of the surface, and comes out as one small SVG string that
// is painted once. It holds no chain, no colour and no motion: the colours are the hero's tokens in deco-nodes.css.
import { CROSS_REACH, DASH, HUB_R, HUB_SPACING, LEAF_FAR, LEAF_NEAR, LEAF_R, ODDS, TRIES_PER_PX, circle, leafCount, r1 } from '../home-hero/look';
import { makeRng } from '../home-hero/rng';

/** Strength comes in this many steps: one group of paths per step, so a field stays a handful of paths however many nodes it has. */
export const DECO_LEVELS = 8;

export interface DecoSpec {
  /** One seed per surface: another seed is another layout. */
  seed: number;
  /** The box in px. Nodes are drawn 1 to 1, as in the hero at its design width. */
  w: number;
  h: number;
  /** Distance between hubs as a multiple of the hero's: 1 is the hero's density, more is airier. */
  spread?: number;
  /** How strong the field is at a point (box fractions in, 0 to 1 out): 0 keeps the place empty. Default: full everywhere. */
  life?: (fx: number, fy: number) => number;
  /** The most any node or edge gets, 0 to 1: under 1 the whole field is the faint grey of the hero's thinned-out side. Default 1. */
  strength?: number;
  /** How much each node and each edge differs in strength: 0 is the hero (all equal), 1 runs from nearly nothing to full. */
  vary?: number;
  /** How far past the box hubs may stand, in px. Default: a full cluster's reach. A thin strip takes less, so few hidden nodes are built. */
  bleed?: number;
}

export interface DecoEdge { a: number; b: number; dashed: boolean; alpha: number }
export interface DecoField {
  w: number; h: number; n: number;
  x: Float32Array; y: Float32Array;
  /** The hero's hub radius or its leaf radius. */
  r: Float64Array;
  /** Strength of each node in steps, 1 to DECO_LEVELS. */
  alpha: Uint8Array;
  edges: DecoEdge[];
}

export function buildDeco(spec: DecoSpec): DecoField {
  const { seed, w, h } = spec;
  const spread = spec.spread ?? 1;
  const vary = Math.max(0, Math.min(1, spec.vary ?? 0));
  const top = Math.max(0, Math.min(1, spec.strength ?? 1));
  const R = makeRng(seed);
  // strengths have their own generator, so variation never moves a node
  const V = makeRng((seed ^ 0x5bd1e995) >>> 0);
  const spacing = HUB_SPACING * spread;
  // the field runs a cluster's reach past every side, so the box reads as a cut from a larger network, not a framed drawing
  const bleed = spec.bleed ?? LEAF_FAR;
  const fw = w + 2 * bleed;
  const fh = h + 2 * bleed;
  const tries = Math.max(60, Math.ceil((fw * fh * TRIES_PER_PX) / (spread * spread)));
  const base = (x: number, y: number): number => {
    const v = spec.life ? spec.life(x / w, y / h) : 1;
    return Math.round(Math.max(0, Math.min(1, v)) * top * DECO_LEVELS);
  };
  const varied = (level: number, by = vary): number => (by === 0 ? level : Math.max(1, Math.round(level * (1 - by * V()))));

  const xs: number[] = [];
  const ys: number[] = [];
  const rs: number[] = [];
  const al: number[] = [];
  /** Each node's strength before its own variation: what the place gives. */
  const bl: number[] = [];
  const edges: DecoEdge[] = [];
  const add = (x: number, y: number, r: number, level: number): number => {
    xs.push(x); ys.push(y); rs.push(r); bl.push(level); al.push(varied(level));
    return xs.length - 1;
  };
  const tie = (a: number, b: number, dashed: boolean): void => {
    // an edge takes what its weaker place gives and varies half as much as a node, so the links still read as a network where the nodes are faint
    edges.push({ a, b, dashed, alpha: varied(Math.min(bl[a]!, bl[b]!), vary / 2) });
  };

  const hubs: number[] = [];
  for (let t = 0; t < tries; t++) {
    const x = -bleed + R() * fw;
    const y = -bleed + R() * fh;
    const level = base(x, y);
    if (level === 0) continue;
    if (hubs.some((o) => Math.hypot(xs[o]! - x, ys[o]! - y) < spacing)) continue;
    const before = xs.length;
    const edgesBefore = edges.length;
    const hub = add(x, y, HUB_R, level);
    const want = leafCount(R);
    let made = 0;
    for (let guard = 0; made < want && guard < want * 6; guard++) {
      const a = R() * Math.PI * 2;
      const d = LEAF_NEAR + R() * (LEAF_FAR - LEAF_NEAR);
      const lx = x + Math.cos(a) * d;
      const ly = y + Math.sin(a) * d;
      const ll = base(lx, ly);
      if (ll === 0) continue;
      const leaf = add(lx, ly, LEAF_R, ll);
      tie(hub, leaf, R() < ODDS.leafDashed);
      made++;
    }
    if (made === 0) {
      // a lone dot is not a cluster: it is taken back, as in the hero
      for (const arr of [xs, ys, rs, al, bl]) arr.length = before;
      edges.length = edgesBefore;
      continue;
    }
    hubs.push(hub);
  }

  // some clusters are tied to a near one by a longer edge
  const linked = new Set<string>();
  for (const hb of hubs) {
    if (R() > ODDS.cross) continue;
    let best = -1;
    let bestD = CROSS_REACH * Math.max(1, spread);
    for (const o of hubs) {
      if (o === hb || linked.has(`${o}-${hb}`)) continue;
      const d = Math.hypot(xs[o]! - xs[hb]!, ys[o]! - ys[hb]!);
      if (d < bestD) { bestD = d; best = o; }
    }
    if (best < 0) continue;
    linked.add(`${hb}-${best}`);
    tie(hb, best, R() < ODDS.crossDashed);
  }

  return { w, h, n: xs.length, x: Float32Array.from(xs), y: Float32Array.from(ys), r: Float64Array.from(rs), alpha: Uint8Array.from(al), edges };
}

/** The field as an SVG string: per strength step one group with up to three paths (edges, dashed edges, nodes). */
export function decoSvg(f: DecoField): string {
  const solid: string[] = Array.from({ length: DECO_LEVELS + 1 }, () => '');
  const dashed: string[] = Array.from({ length: DECO_LEVELS + 1 }, () => '');
  const nodes: string[] = Array.from({ length: DECO_LEVELS + 1 }, () => '');
  for (const e of f.edges) {
    const seg = `M${r1(f.x[e.a]!)} ${r1(f.y[e.a]!)}L${r1(f.x[e.b]!)} ${r1(f.y[e.b]!)}`;
    if (e.dashed) dashed[e.alpha] += seg; else solid[e.alpha] += seg;
  }
  for (let i = 0; i < f.n; i++) nodes[f.alpha[i]!] += circle(f.x[i]!, f.y[i]!, f.r[i]!);
  let out = `<svg class="dn-svg" width="${f.w}" height="${f.h}" viewBox="0 0 ${f.w} ${f.h}" aria-hidden="true" focusable="false">`;
  for (let l = 1; l <= DECO_LEVELS; l++) {
    if (!solid[l] && !dashed[l] && !nodes[l]) continue;
    out += `<g opacity="${l / DECO_LEVELS}">`;
    if (solid[l]) out += `<path class="dn-edge" d="${solid[l]}"/>`;
    if (dashed[l]) out += `<path class="dn-edge" stroke-dasharray="${DASH.join(' ')}" d="${dashed[l]}"/>`;
    if (nodes[l]) out += `<path class="dn-node" d="${nodes[l]}"/>`;
    out += '</g>';
  }
  return `${out}</svg>`;
}
