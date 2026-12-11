import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { countAt, easeFromToken, parseMs, prefersReducedMotion, readToken } from './motion';
import { installDom } from './testdom';

describe('motion helpers', () => {
  it('reads a token time in ms or s, and refuses anything else', () => {
    expect(parseMs('280ms')).toBe(280);
    expect(parseMs(' 0.4s ')).toBe(400);
    expect(parseMs('')).toBe(null);
    expect(parseMs('fast')).toBe(null);
    expect(parseMs('12')).toBe(null);
  });

  it('counts whole numbers from the start to the end, never past either, and lands exactly on the end', () => {
    expect(countAt(0, 38, 0)).toBe(0);
    expect(countAt(0, 38, 1)).toBe(38);
    expect(countAt(0, 38, 2)).toBe(38);
    expect(countAt(0, 38, -1)).toBe(0);
    expect(countAt(10, 4, 0.5)).toBeGreaterThanOrEqual(4);
    expect(countAt(10, 4, 0.5)).toBeLessThanOrEqual(10);
    for (const t of [0.1, 0.33, 0.5, 0.9]) expect(Number.isInteger(countAt(0, 137, t))).toBe(true);
  });

  it('the curve is read from the token: a flat token is linear, an ease-out token is ahead of linear', () => {
    const linear = easeFromToken('linear');
    expect(linear(0.5)).toBeCloseTo(0.5, 5);
    const out = easeFromToken('cubic-bezier(.16, 1, .3, 1)');
    expect(out(0)).toBe(0);
    expect(out(1)).toBe(1);
    expect(out(0.3)).toBeGreaterThan(0.3);
    expect(easeFromToken('nonsense')(0.5)).toBeGreaterThan(0.5); // unknown token: a plain ease-out
  });
});

describe('reduced motion and tokens in the page', () => {
  let undo = () => {};
  afterEach(() => undo());
  beforeEach(() => { undo = () => {}; });

  it('follows matchMedia', () => {
    undo = installDom({ reduced: true });
    expect(prefersReducedMotion()).toBe(true);
    undo();
    undo = installDom({ reduced: false });
    expect(prefersReducedMotion()).toBe(false);
  });

  it('with no window at all (server render) it counts as reduced, so the final state is what shows', () => {
    expect(prefersReducedMotion()).toBe(true);
  });

  it('an unreadable token gives null, so script never invents a time', () => {
    undo = installDom();
    expect(readToken('--dur-count')).toBe(null);
  });
});
