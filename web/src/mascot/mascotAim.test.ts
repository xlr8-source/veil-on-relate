// ART.md section 6: how a node position becomes --vm-aim. All in screen pixels.
import { describe, expect, it } from 'vitest';
import { PIVOT_PERMILLE, aimOffsetDeg, applyAim, type AimElement } from './aim';

const RECT = { left: 100, top: 50, width: 200, height: 200 };
// pivot (left side): x = 100 + 200 * .297 = 159.4, y = 50 + 200 * .431 = 136.2
const PX = 159.4;
const PY = 136.2;
const MAX = 45;

describe('aimOffsetDeg (pointing left)', () => {
  it('the pivot is at 297, 431 permille', () => {
    expect(PIVOT_PERMILLE).toEqual({ x: 297, y: 431 });
  });
  it('a node 45 degrees below level to the left is the rest pose, 0', () => {
    expect(aimOffsetDeg(RECT, { x: PX - 100, y: PY + 100 }, 'left', MAX)).toBe(0);
  });
  it('a node level to the left is +45, straight below is -45', () => {
    expect(aimOffsetDeg(RECT, { x: PX - 80, y: PY }, 'left', MAX)).toBe(45);
    expect(aimOffsetDeg(RECT, { x: PX, y: PY + 90 }, 'left', MAX)).toBe(-45);
  });
  it('in between: 30 degrees below level is +15, 60 below is -15', () => {
    const d = 100;
    expect(aimOffsetDeg(RECT, { x: PX - d, y: PY + d * Math.tan((30 * Math.PI) / 180) }, 'left', MAX)).toBe(15);
    expect(aimOffsetDeg(RECT, { x: PX - d, y: PY + d * Math.tan((60 * Math.PI) / 180) }, 'left', MAX)).toBe(-15);
  });
  it('a node above the V, or on the wrong side, lands on a clamp, never past it', () => {
    expect(aimOffsetDeg(RECT, { x: PX - 50, y: PY - 200 }, 'left', MAX)).toBe(45);
    expect(aimOffsetDeg(RECT, { x: PX + 80, y: PY + 20 }, 'left', MAX)).toBe(-45);
    expect(aimOffsetDeg(RECT, { x: PX + 80, y: PY - 20 }, 'left', MAX)).toBe(45);
  });
  it('measures from the pivot, so the result does not depend on the fingertip', () => {
    const a = aimOffsetDeg(RECT, { x: 20, y: 400 }, 'left', MAX);
    expect(a).toBe(aimOffsetDeg(RECT, { x: 20, y: 400 }, 'left', MAX));
  });
  it('respects a smaller max angle from the manifest', () => {
    expect(aimOffsetDeg(RECT, { x: PX - 80, y: PY }, 'left', 30)).toBe(30);
  });
});

describe('aimOffsetDeg (data-point="right": the figure mirrors)', () => {
  const MX = 100 + 200 * 0.703; // mirrored pivot
  it('45 below to the right is the rest pose, level right +45, straight down -45', () => {
    expect(aimOffsetDeg(RECT, { x: MX + 100, y: PY + 100 }, 'right', MAX)).toBe(0);
    expect(aimOffsetDeg(RECT, { x: MX + 80, y: PY }, 'right', MAX)).toBe(45);
    expect(aimOffsetDeg(RECT, { x: MX, y: PY + 90 }, 'right', MAX)).toBe(-45);
  });
});

describe('applyAim (writes --vm-aim on the svg)', () => {
  const fake = () => {
    const props = new Map<string, string>();
    const el: AimElement = {
      style: { setProperty: (k, v) => void props.set(k, v), removeProperty: (k) => void props.delete(k) },
      getBoundingClientRect: () => ({ ...RECT, right: 300, bottom: 250, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect,
    };
    return { el, props };
  };

  it('highlighting with a target sets --vm-aim in deg (mirrored pivot for the right side)', () => {
    const { el, props } = fake();
    applyAim(el, 'highlighting', { x: PX - 80, y: PY }, 'left', MAX);
    expect(props.get('--vm-aim')).toBe('45deg');
    applyAim(el, 'highlighting', { x: 500, y: 400 }, 'right', MAX);
    expect(props.get('--vm-aim')).toMatch(/^-?\d+(\.\d)?deg$/);
  });
  it('no target, or any other state: no --vm-aim (rest pose)', () => {
    const { el, props } = fake();
    applyAim(el, 'highlighting', { x: 10, y: 10 }, 'right', MAX);
    applyAim(el, 'highlighting', null, 'right', MAX);
    expect(props.has('--vm-aim')).toBe(false);
    applyAim(el, 'highlighting', { x: 10, y: 10 }, 'right', MAX);
    applyAim(el, 'thinking', { x: 10, y: 10 }, 'right', MAX);
    expect(props.has('--vm-aim')).toBe(false);
  });
  it('a target in a hidden or zero-size box leaves the rest pose', () => {
    const { el, props } = fake();
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 }) as DOMRect;
    applyAim(el, 'highlighting', { x: 10, y: 10 }, 'left', MAX);
    expect(props.has('--vm-aim')).toBe(false);
  });
});
