// Finding the node under the pointer.

export interface Points { x: ArrayLike<number>; y: ArrayLike<number>; n: number }

/** The node whose edge is closest to (px, py) and within `reach` px of it, or -1. A scan of a few hundred points is far cheaper than an index. */
export function nearest(p: Points, radius: ArrayLike<number>, px: number, py: number, reach: number): number {
  let best = -1;
  let bestGap = reach;
  for (let i = 0; i < p.n; i++) {
    const gap = Math.hypot(p.x[i]! - px, p.y[i]! - py) - radius[i]!;
    if (gap < bestGap) { bestGap = gap; best = i; }
  }
  return best;
}
