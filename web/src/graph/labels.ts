// Label placement on the screen. Owner ruling A (ask #369), item 1: at rest and zoomed out no node has text; past the zoom threshold
// EVERY node in view gets its name. Collision handling may shorten a long name with an ellipsis, never drop it. Pure: screen boxes in, the
// chosen box of every label out.

export const LABEL_HEIGHT = 14;
export const LABEL_GAP = 4;

// ---- placement (EXPLORE-1K-LABELS-3) ---------------------------------------------------------------------------------------------
// Each label tries the four sides of its node (sigma draws a node's label on any of them). In rank order, each label takes the first of: its full
// name on a side clear of every label kept before it, every other node's disc and every drawn link, inside the bounds; its full name on a side
// clear of labels and discs (crossing a thin link); a cut of its name (longest first) clear of everything; a cut clear of labels and discs; and
// as a last resort its shortest cut on the side where it overlaps least. No offered label is ever dropped.

export type LabelSide = 'right' | 'left' | 'above' | 'below';
/** The sides a node's label tries, in order: the right first, the way every other label of the graph reads. */
export const LABEL_SIDES: readonly LabelSide[] = ['right', 'left', 'above', 'below'];
/** A screen box: [x0, x1, y0, y1], px. */
export type Box = [number, number, number, number];
/** A drawn link on the screen, from the centre of one node to the centre of the other, px. */
export interface Segment { x1: number; y1: number; x2: number; y2: number }
/** A drawn node's disc on the screen, px. */
export interface Disc { x: number; y: number; r: number; /** The node it belongs to: its own label never counts it. */ id?: string }
/** A label to place: its node on the screen and the widths of the text forms it may show, the full name first (shortForms). */
export interface EveryItem {
  id: string;
  /** Centre and disc radius of its node on the screen, px. */
  x: number;
  y: number;
  r: number;
  /** Widths, px, of its text forms, longest first: the full name, then the cuts. A forced label offers only its full name. */
  widths: readonly number[];
  /** Higher places first: a label with a higher priority is never moved or cut for a lower one. */
  priority: number;
  /** The hovered node, a lit one, the asked company: it shows its full name (only its first form is tried). */
  forced?: boolean;
}
/** Where a label went: its form (an index into its widths), its side, its box, and how clear it is (1 clear of everything, 2 on a link only, 3 the last resort). */
export interface EveryPick { form: number; side: LabelSide; box: Box; tier: 1 | 2 | 3 }
export interface PlaceOptions {
  edges: readonly Segment[];
  discs: readonly Disc[];
  /** Air kept round each label box, px. */
  pad?: number;
  /** When given, a box must lie inside it (the stage): a label is never cut by the edge of the panel. */
  bounds?: Box;
}

/** The box a label takes on one side of its node (the text's box, as sigma places it: past the disc and the gap). */
export function labelBox(it: { x: number; y: number; r: number; w: number }, side: LabelSide): Box {
  const start = it.r + LABEL_GAP;
  if (side === 'right') return [it.x + start, it.x + start + it.w, it.y - LABEL_HEIGHT / 2, it.y + LABEL_HEIGHT / 2];
  if (side === 'left') return [it.x - start - it.w, it.x - start, it.y - LABEL_HEIGHT / 2, it.y + LABEL_HEIGHT / 2];
  if (side === 'above') return [it.x - it.w / 2, it.x + it.w / 2, it.y - start - LABEL_HEIGHT, it.y - start];
  return [it.x - it.w / 2, it.x + it.w / 2, it.y + start, it.y + start + LABEL_HEIGHT];
}

/** The ellipsis a cut name ends in. */
export const ELLIPSIS = '\u2026';
/** The fewest letters a cut keeps. */
export const MIN_CUT = 3;

/**
 * A name and its shorter cuts, longest first: the full name, then about three quarters and half of it, then 12, 8, 5 and 3 letters, each with
 * the ellipsis (and no space before it), each strictly shorter than the one before. A name too short to cut (under MIN_CUT + 2 letters) has none.
 */
export function shortForms(text: string): string[] {
  const t = text.trim();
  const out = [t];
  const n = t.length;
  for (const k of [Math.floor(n * 0.75), Math.floor(n * 0.5), 12, 8, 5, MIN_CUT]) {
    if (k < MIN_CUT || k > n - 2) continue;
    const cut = t.slice(0, k).trimEnd();
    if (cut.length < MIN_CUT) continue;
    const s = cut + ELLIPSIS;
    if (s.length < out[out.length - 1]!.length) out.push(s);
  }
  return out;
}

/**
 * The median, over the points, of the distance from each to its nearest other point (0 for fewer than two points; an even count takes the mean of
 * the middle two). A grid of cells about one mean spacing wide, searched ring by ring until no closer point can lie further out.
 */
export function medianNearest(pts: readonly { x: number; y: number }[]): number {
  const n = pts.length;
  if (n < 2) return 0;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  const cell = Math.max(1e-6, Math.sqrt(((x1 - x0) * (y1 - y0) || 1) / n));
  const grid = new Map<number, number[]>();
  const key = (cx: number, cy: number) => cx * 73856093 + cy * 19349663;
  pts.forEach((p, i) => { const k = key(Math.floor((p.x - x0) / cell), Math.floor((p.y - y0) / cell)); const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); });
  const span = Math.max(Math.ceil((x1 - x0) / cell), Math.ceil((y1 - y0) / cell)) + 1;
  const near: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const cx = Math.floor((p.x - x0) / cell), cy = Math.floor((p.y - y0) / cell);
    let best = Infinity;
    for (let ring = 0; ring <= span; ring++) {
      // every point in a ring further out is at least (ring - 1) cells away
      if ((ring - 1) * cell > best) break;
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dy = -ring; dy <= ring; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          for (const j of grid.get(key(cx + dx, cy + dy)) ?? []) {
            if (j === i) continue;
            const d = Math.hypot(pts[j]!.x - p.x, pts[j]!.y - p.y);
            if (d < best) best = d;
          }
        }
      }
    }
    near.push(best);
  }
  near.sort((a, b) => a - b);
  return n % 2 === 1 ? near[(n - 1) / 2]! : (near[n / 2 - 1]! + near[n / 2]!) / 2;
}

/** True when the segment has a point strictly inside the box (Liang-Barsky clipping); a segment that only grazes an edge does not count. */
export function segmentHitsBox(s: Segment, b: Box): boolean {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  let t0 = 0, t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q > 0;
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  if (!clip(-dx, s.x1 - b[0]) || !clip(dx, b[1] - s.x1) || !clip(-dy, s.y1 - b[2]) || !clip(dy, b[3] - s.y1)) return false;
  return t1 > t0 || (t0 === t1 && s.x1 + dx * t0 > b[0] && s.x1 + dx * t0 < b[1] && s.y1 + dy * t0 > b[2] && s.y1 + dy * t0 < b[3]);
}

/** True when two boxes share some area (touching edges do not count). */
export const boxesOverlap = (a: Box, b: Box): boolean => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > 0;

/** A uniform grid of screen cells, each listing the things whose box reaches it. */
class Cells<T> {
  private map = new Map<number, T[]>();
  constructor(private size: number) {}
  add(b: Box, v: T): void {
    const s = this.size;
    for (let cx = Math.floor(b[0] / s), ex = Math.floor(b[1] / s); cx <= ex; cx++) {
      for (let cy = Math.floor(b[2] / s), ey = Math.floor(b[3] / s); cy <= ey; cy++) {
        const k = cx * 73856093 + cy * 19349663;
        const l = this.map.get(k);
        if (l) l.push(v); else this.map.set(k, [v]);
      }
    }
  }
  some(b: Box, test: (v: T) => boolean): boolean {
    const s = this.size;
    for (let cx = Math.floor(b[0] / s), ex = Math.floor(b[1] / s); cx <= ex; cx++) {
      for (let cy = Math.floor(b[2] / s), ey = Math.floor(b[3] / s); cy <= ey; cy++) {
        const l = this.map.get(cx * 73856093 + cy * 19349663);
        if (l) for (let i = 0; i < l.length; i++) if (test(l[i]!)) return true;
      }
    }
    return false;
  }
}

/** The grid cell of the placement pass, px: small, so a label box meets only the few links and discs really near it. */
const PLACE_CELL = 24;

/** The area two boxes share, px squared. */
const sharedArea = (a: Box, b: Box): number => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[2], b[2]));

/**
 * Place every label (see the section note): higher priority first, ties by id, so the result is the same on every run. Every item gets a pick.
 */
export function placeEvery(items: readonly EveryItem[], opts: PlaceOptions): Map<string, EveryPick> {
  const pad = opts.pad ?? 0;
  const grow = (b: Box): Box => [b[0] - pad, b[1] + pad, b[2] - pad, b[3] + pad];
  const order = [...items].sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1));
  const edges = new Cells<Segment>(PLACE_CELL);
  for (const e of opts.edges) edges.add([Math.min(e.x1, e.x2), Math.max(e.x1, e.x2), Math.min(e.y1, e.y2), Math.max(e.y1, e.y2)], e);
  const discs = new Cells<{ id: string | undefined; b: Box }>(PLACE_CELL);
  for (const d of opts.discs) { const b: Box = [d.x - d.r, d.x + d.r, d.y - d.r, d.y + d.r]; discs.add(b, { id: d.id, b }); }
  const kept = new Cells<Box>(PLACE_CELL);
  const out = new Map<string, EveryPick>();
  const bounds = opts.bounds;
  const inside = (b: Box) => !bounds || (b[0] >= bounds[0] && b[1] <= bounds[1] && b[2] >= bounds[2] && b[3] <= bounds[3]);
  for (const it of order) {
    const forms = it.forced ? Math.min(1, it.widths.length) : it.widths.length;
    if (forms === 0) continue;
    const boxOf = (f: number, side: LabelSide) => labelBox({ x: it.x, y: it.y, r: it.r, w: it.widths[f]! }, side);
    const clear = (raw: Box, links: boolean): boolean => {
      if (!inside(raw)) return false;
      const b = grow(raw);
      if (kept.some(b, (o) => boxesOverlap(b, o))) return false;
      if (discs.some(b, (o) => o.id !== it.id && boxesOverlap(b, o.b))) return false;
      return !links || !edges.some(b, (e) => segmentHitsBox(e, b));
    };
    let pick: EveryPick | null = null;
    // the full name first (clear of everything, then crossing a link), then the cuts, longest first, the same way
    const tries: [number, number, 1 | 2][] = [[0, 1, 1], [0, 1, 2], [1, forms, 1], [1, forms, 2]];
    for (const [from, to, tier] of tries) {
      for (let f = from; f < to && !pick; f++) {
        for (const side of LABEL_SIDES) {
          const b = boxOf(f, side);
          if (clear(b, tier === 1)) { pick = { form: f, side, box: b, tier }; break; }
        }
      }
      if (pick) break;
    }
    if (!pick) {
      // the last resort: the shortest form, inside the bounds when a side allows it, on the side where it overlaps least (the first side on a tie)
      const f = forms - 1;
      let best = Infinity;
      for (const side of LABEL_SIDES) {
        const b = boxOf(f, side);
        const g = grow(b);
        let cost = inside(b) ? 0 : 1e9;
        kept.some(g, (o) => { cost += sharedArea(g, o); return false; });
        discs.some(g, (o) => { if (o.id !== it.id) cost += sharedArea(g, o.b); return false; });
        if (cost < best) { best = cost; pick = { form: f, side, box: b, tier: 3 }; }
      }
    }
    out.set(it.id, pick!);
    const b = grow(pick!.box);
    kept.add(b, b);
  }
  return out;
}
