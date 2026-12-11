// The scripted motions are pure functions of time, so every run and every browser sees the same gesture.
import { describe, expect, it } from 'vitest';
import { RUN_MS, dragOffset, panOffset, wheelTicks } from './paths';

describe('paths', () => {
  it('a run lasts about three seconds', () => expect(RUN_MS).toBe(3000));
  it('pan starts at zero and stays inside its amplitude', () => {
    expect(panOffset(0, { w: 1000, h: 600 })).toEqual({ dx: 0, dy: 0 });
    for (let t = 0; t <= RUN_MS; t += 16) {
      const p = panOffset(t, { w: 1000, h: 600 });
      expect(Math.abs(p.dx)).toBeLessThanOrEqual(0.22 * 1000 + 1e-9);
      expect(Math.abs(p.dy)).toBeLessThanOrEqual(0.12 * 600 + 1e-9);
    }
  });
  it('pan moves: it is not the identity', () => {
    const p = panOffset(400, { w: 1000, h: 600 });
    expect(Math.hypot(p.dx, p.dy)).toBeGreaterThan(50);
  });
  it('drag starts at zero, is a circle of fixed radius through the start, and is deterministic', () => {
    const size = { w: 1440, h: 900 };
    expect(dragOffset(0, size)).toEqual({ dx: 0, dy: 0 });
    const a = dragOffset(500, size);
    expect(dragOffset(500, size)).toEqual(a);
    const R = Math.min(70, 0.12 * 900);
    for (let t = 0; t <= RUN_MS; t += 50) {
      const d = dragOffset(t, size);
      // centre of the circle is (0, R): every point is R from it
      expect(Math.hypot(d.dx, d.dy - R)).toBeCloseTo(R, 6);
    }
  });
  it('wheel ticks: zoom in for the first half, out for the second, evenly spaced', () => {
    const ticks = wheelTicks(RUN_MS, 60);
    expect(ticks[0]).toEqual({ t: 0, dir: -1 });
    expect(ticks.filter((k) => k.dir === -1).length).toBe(ticks.filter((k) => k.dir === 1).length);
    expect(ticks.every((k, i) => i === 0 || k.t - ticks[i - 1]!.t === 60)).toBe(true);
    expect(ticks.at(-1)!.t).toBeLessThan(RUN_MS);
    const firstOut = ticks.find((k) => k.dir === 1)!;
    expect(firstOut.t).toBeGreaterThanOrEqual(RUN_MS / 2 - 60);
  });
});
