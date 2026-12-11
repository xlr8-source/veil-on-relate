// How a node position becomes --vm-aim (ART.md section 6). All in screen pixels. Pure, so it is tested without a browser.
import type { MascotState } from '../contracts/mascot';
import type { MascotTarget } from './machine';

/** The shoulder pivot of the pointing arm, as a share of the square (left-pointing figure). */
export const PIVOT_PERMILLE = { x: 297, y: 431 } as const;
/** The rest pose points this far below level. --vm-aim is an offset from it. */
const REST_BELOW_DEG = 45;

export type Side = 'left' | 'right';
interface Box { left: number; top: number; width: number; height: number }

const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, max: number) => Math.min(max, Math.max(-max, n));

/**
 * The --vm-aim offset in degrees for a node at (x, y). 0 is the rest pose (45 below level), +max is level, -max is straight
 * down. Measured from the pivot, not the fingertip. A node above the V or on the wrong side lands on a clamp.
 * Side "right" mirrors the figure, so the pivot and the sign of the horizontal distance mirror too.
 */
export function aimOffsetDeg(box: Box, node: MascotTarget, side: Side, maxDeg: number): number {
  const px = side === 'left' ? PIVOT_PERMILLE.x : 1000 - PIVOT_PERMILLE.x;
  const sx = box.left + (box.width * px) / 1000;
  const sy = box.top + (box.height * PIVOT_PERMILLE.y) / 1000;
  const run = side === 'left' ? sx - node.x : node.x - sx;
  const below = (Math.atan2(node.y - sy, run) * 180) / Math.PI;
  // +0 so a zero never prints as -0
  return round1(clamp(REST_BELOW_DEG - below, maxDeg)) + 0;
}

/** The slice of an svg element this needs, so tests can pass a plain object. */
export interface AimElement {
  style: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown };
  getBoundingClientRect(): Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
}

/** Set (or clear) --vm-aim on the svg (the component renders data-point itself). Only highlighting with a known target and a visible box aims. */
export function applyAim(el: AimElement, state: MascotState, target: MascotTarget | null, side: Side, maxDeg: number): void {
  const box = el.getBoundingClientRect();
  const aims = state === 'highlighting' && target !== null && box.width > 0 && box.height > 0;
  if (aims) el.style.setProperty('--vm-aim', `${aimOffsetDeg(box, target, side, maxDeg)}deg`);
  else el.style.removeProperty('--vm-aim');
}
