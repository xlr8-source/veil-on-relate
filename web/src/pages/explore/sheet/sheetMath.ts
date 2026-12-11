// The bottom sheet's arithmetic, with no DOM: heights, the snap rule for a release, the drag slop, the rubber band, the release speed,
// how much of the graph the sheet hides, and where Tab goes at the edge of the sheet. Every rule here has a table in sheetMath.test.ts.
// A "position" is the sheet's VISIBLE height in px (0 closed, half, full); a gesture moves it, a release picks a snap.

export type Snap = 'closed' | 'half' | 'full';

/** Half is never lower than 20rem (320 px), so the chat is usable on a short phone. */
export const MIN_HALF = 320;
/** A touch that moves 8 px or less is a tap. */
export const SLOP = 8;
/** A release faster than this (px per ms) is a fling: one snap in its direction. */
export const FLING = 0.5;
/** Past full the sheet follows the finger at this share. */
export const RUBBER = 0.3;
/** The release speed is read from the last 100 ms of the gesture. */
export const VELOCITY_WINDOW = 100;
/** Released more than this share of half below half: the sheet closes. */
export const CLOSE_SHARE = 0.25;

export interface Heights { half: number; full: number }

/** Half and full from the VISIBLE viewport height (so a soft keyboard lowers both) and the gap kept above full (48 px plus the top inset). */
export function snapHeights(vvh: number, topGap: number, halfShare = 0.5): Heights {
  const full = Math.max(0, Math.round(vvh - topGap));
  const half = Math.min(full, Math.max(MIN_HALF, Math.round(vvh * halfShare)));
  return { half, full };
}

/** A sheet drag starts when the finger has moved more than the slop and mostly up or down. Anything less is a tap. */
export function isDrag(dx: number, dy: number): boolean {
  return Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx);
}

/** How far the sheet follows when the finger is `over` px past full. */
export function rubber(over: number): number {
  return Math.max(0, over) * RUBBER;
}

/** The visible height a finger asks for, with the rubber band past full. */
export function clampPosition(p: number, full: number): number {
  if (p > full) return full + rubber(p - full);
  return Math.max(0, p);
}

export interface Sample { t: number; y: number }

/** Release speed in px per ms, down positive, from the samples of the last 100 ms (0 with fewer than two, or no time between them). */
export function velocity(samples: readonly Sample[]): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  const from = samples.find((s) => s.t >= last.t - VELOCITY_WINDOW) ?? last;
  const dt = last.t - from.t;
  return dt > 0 ? (last.y - from.y) / dt : 0;
}

/**
 * Where a release lands. `from` is the snap the gesture began at, `pos` the visible height at release, `vy` the release speed (down positive).
 * A fling moves one snap; a slow release goes to the nearest snap, but below 75% of half it closes.
 */
export function nextSnap(from: Snap, pos: number, vy: number, h: Heights): Snap {
  if (vy > FLING) return from === 'full' ? 'half' : 'closed';
  if (vy < -FLING) return from === 'closed' ? 'half' : 'full';
  if (pos < h.half * (1 - CLOSE_SHARE)) return 'closed';
  return pos < (h.half + h.full) / 2 ? 'half' : 'full';
}

/** The visible height of a snap. */
export const heightOf = (snap: Snap, h: Heights): number => (snap === 'full' ? h.full : snap === 'half' ? h.half : 0);

/** The box that shows `p` px of sheet: it grows taller past half, and below half it keeps half's height and slides down. */
export function positionFor(p: number, half: number): { height: number; translate: number } {
  return { height: Math.max(p, half), translate: Math.min(half, Math.max(0, half - p)) };
}

/** How many px at the bottom of the stage the sheet hides: the stage's bottom edge minus the sheet's top edge (never negative). */
export function coverFor(stageBottom: number, innerHeight: number, sheetHeight: number): number {
  if (sheetHeight <= 0) return 0;
  return Math.max(0, Math.round(stageBottom - (innerHeight - sheetHeight)));
}

/**
 * Tab at the edge of the sheet. `list` is the tabbable things inside, `active` the one with focus. Returns the one to focus instead of
 * letting the browser leave the sheet, or null when the browser's own move stays inside.
 */
export function wrapTarget<T>(list: readonly T[], active: T | null, shift: boolean): T | null {
  if (list.length === 0) return null;
  const first = list[0]!;
  const last = list[list.length - 1]!;
  const at = active === null ? -1 : list.indexOf(active);
  if (at === -1) return shift ? last : null;
  if (shift && active === first) return last;
  if (!shift && active === last) return first;
  return null;
}
