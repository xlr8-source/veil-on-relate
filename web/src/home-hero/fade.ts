// The soft edges of the field: a valley on the left (HERO-LOCKUP A: faint brand nodes at the far left, quiet ground under the lockup and the words, then a rise to full strength),
// and short fades on the right, top and bottom, so that no side of the drawing area ever shows as a line. The ramp is written once here
// as control points. The still (static SVG) takes it as a CSS mask, sampled into the stylesheet's stops by maskStops(). The live canvas does
// not: a CSS mask over a canvas that changes every frame is composited again every frame, which froze the first frames on a software GPU.
// So the canvas gets the same fades baked once into a bitmap (bakeFade), and each background frame multiplies by it (paint.ts).

/** Control points of the left ramp: [share of the width, strength of the graph there]. Half strength at the edge, a floor of 0.1 under the words (x about 290 at 1440), full from 62.5 percent. */
export const LEFT_RAMP: readonly (readonly [number, number])[] = [
  [0, 0.5], [0.04, 0.42], [0.1, 0.16], [0.2, 0.1], [0.4, 0.24], [0.514, 0.6], [0.625, 1],
];
/** Fade length in px on the right. */
export const EDGE_PX = 40;
/** Fade length in px at the top and bottom: 20 (RV20), so the first and last ink sit within 24 px of the field's edges and no node runs at full strength up to the edge. */
export const VERT_PX = 20;

/** A monotone cubic through the control points, so the ramp is smooth and never overshoots between two of them (it dips only where the points do: the valley). */
export function leftStrength(share: number): number {
  const p = LEFT_RAMP;
  if (share <= p[0]![0]) return p[0]![1];
  if (share >= p[p.length - 1]![0]) return p[p.length - 1]![1];
  let i = 0;
  while (share > p[i + 1]![0]) i++;
  const [x0, y0] = p[i]!;
  const [x1, y1] = p[i + 1]!;
  const h = x1 - x0;
  const slope = (j: number): number => (p[j + 1]![1] - p[j]![1]) / (p[j + 1]![0] - p[j]![0]);
  const tangent = (j: number): number => {
    if (j === 0) return slope(0);
    if (j === p.length - 1) return slope(j - 1);
    const a = slope(j - 1);
    const b = slope(j);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const t = (share - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * tangent(i) + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * tangent(i + 1);
}

const trim = (n: number): string => n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
/** The horizontal ramp as written in home-hero.css: strength sampled at every 6 percent from the first to the last control point. */
export function maskStops(): string[] {
  const out: string[] = [];
  const last = LEFT_RAMP[LEFT_RAMP.length - 1]![0];
  for (let pct = 0; pct <= Math.round(last * 100) + 6; pct += 6) {
    const share = Math.min(pct / 100, last);
    out.push(`rgb(0 0 0 / ${trim(leftStrength(share))}) ${pct}%`);
  }
  return out;
}

export type Stop = readonly [number, number];
/** The passes of the baked mask, as stops of a canvas gradient: offset 0 to 1 along the pass, strength 0 to 1. */
export interface FadePlan {
  /** The horizontal pass (left ramp and right fade together). The phone box has none. */
  across: Stop[] | null;
  /** The vertical pass (top and bottom fades). */
  down: Stop[];
}

/** The two passes for a box w by h. `left` is true for the wide box (ramp and right fade) and false for the phone box (vertical only). */
export function fadePlan(w: number, h: number, left: boolean): FadePlan {
  const down: Stop[] = [[0, 0], [VERT_PX / h, 1], [1 - VERT_PX / h, 1], [1, 0]];
  if (!left) return { across: null, down };
  const across: Stop[] = [];
  const last = LEFT_RAMP[LEFT_RAMP.length - 1]![0];
  for (let pct = 0; pct < last * 100; pct += 2) across.push([pct / 100, leftStrength(pct / 100)]);
  across.push([last, 1], [1 - EDGE_PX / w, 1], [1, 0]);
  return { across, down };
}

/**
 * Draw the mask into a canvas context whose coordinates are the box's own (0 to w, 0 to h): black everywhere, then multiplied by each pass
 * with destination-in. The result is an alpha bitmap; the engine multiplies each background frame by it, also with destination-in.
 */
export function bakeFade(ctx: CanvasRenderingContext2D, w: number, h: number, left: boolean): void {
  const plan = fadePlan(w, h, left);
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  const pass = (g: CanvasGradient, stops: Stop[]): void => {
    for (const [o, a] of stops) g.addColorStop(Math.min(1, Math.max(0, o)), `rgba(0,0,0,${Math.round(a * 1000) / 1000})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  if (plan.across) pass(ctx.createLinearGradient(0, 0, w, 0), plan.across);
  pass(ctx.createLinearGradient(0, 0, 0, h), plan.down);
  ctx.globalCompositeOperation = 'source-over';
}
