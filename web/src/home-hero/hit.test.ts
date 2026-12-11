// Finding the node under the pointer.
import { describe, expect, it } from 'vitest';
import { nearest } from './hit';

const pts = { x: Float32Array.from([10, 40, 42, 200]), y: Float32Array.from([10, 10, 14, 90]), n: 4 };
const r = [4.5, 2.4, 2.4, 4.5];

describe('nearest', () => {
  it('returns the node whose edge is closest to the point, within reach', () => {
    expect(nearest(pts, r, 12, 12, 6)).toBe(0);
    expect(nearest(pts, r, 199, 92, 6)).toBe(3);
  });
  it('returns -1 when nothing is within reach', () => {
    expect(nearest(pts, r, 100, 50, 6)).toBe(-1);
  });
  it('of two close nodes picks the one under the pointer', () => {
    expect(nearest(pts, r, 40, 11, 6)).toBe(1);
    expect(nearest(pts, r, 42, 13, 6)).toBe(2);
  });
  it('a wider reach (touch) finds a node a thumb away', () => {
    expect(nearest(pts, r, 25, 10, 6)).toBe(-1);
    expect(nearest(pts, r, 25, 10, 18)).toBe(0);
  });
});
