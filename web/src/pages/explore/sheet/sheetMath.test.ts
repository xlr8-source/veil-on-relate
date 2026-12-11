// P1b: the sheet's arithmetic, as a table. No DOM: heights, snap rules, drag slop, rubber band, velocity, camera cover, tab wrap.
import { describe, expect, it } from 'vitest';
import { coverFor, isDrag, nextSnap, positionFor, rubber, snapHeights, velocity, wrapTarget, SLOP, FLING } from './sheetMath';

describe('snapHeights(vvh, topGap)', () => {
  it.each([
    // [viewport height, top gap, half, full]
    [844, 48, 422, 796],
    [780, 48, 390, 732],
    [844, 48 + 47, 422, 749], // a notch: the safe-area top is added to the gap
    [500, 48, 320, 452], // keyboard open: full is capped to the visible height, half keeps the 20rem floor
    [360, 48, 312, 312], // a tiny viewport: half can never be taller than full
  ])('vvh %i, gap %i gives half %i and full %i', (vvh, gap, half, full) => {
    expect(snapHeights(vvh, gap)).toEqual({ half, full });
  });
  it('never returns a negative height', () => {
    expect(snapHeights(30, 48)).toEqual({ half: 0, full: 0 });
  });
});

describe('isDrag(dx, dy): 8 px slop', () => {
  it('is a tap up to 8 px, a drag after', () => {
    expect(SLOP).toBe(8);
    expect(isDrag(0, 0)).toBe(false);
    expect(isDrag(0, 8)).toBe(false);
    expect(isDrag(0, -8)).toBe(false);
    expect(isDrag(0, 9)).toBe(true);
    expect(isDrag(0, -9)).toBe(true);
  });
  it('a sideways move is not a sheet drag', () => {
    expect(isDrag(20, 9)).toBe(false);
    expect(isDrag(9, 20)).toBe(true);
  });
});

describe('rubber(over): past full the sheet follows at 0.3', () => {
  it('table', () => {
    expect(rubber(0)).toBe(0);
    expect(rubber(100)).toBeCloseTo(30);
    expect(rubber(-40)).toBe(0);
  });
});

describe('velocity(samples): the last 100 ms, px per ms, down is positive', () => {
  it('reads only the last 100 ms', () => {
    const s = [{ t: 0, y: 0 }, { t: 400, y: 100 }, { t: 450, y: 110 }, { t: 500, y: 120 }];
    expect(velocity(s)).toBeCloseTo(0.2); // 100 ms back from t 500 is t 400 (kept): (120 - 100) / 100
  });
  it('a fast flick down is positive, up is negative', () => {
    expect(velocity([{ t: 0, y: 0 }, { t: 50, y: 60 }, { t: 100, y: 120 }])).toBeCloseTo(1.2);
    expect(velocity([{ t: 0, y: 200 }, { t: 100, y: 100 }])).toBeCloseTo(-1);
  });
  it('is 0 with fewer than two samples or no time between them', () => {
    expect(velocity([])).toBe(0);
    expect(velocity([{ t: 5, y: 5 }])).toBe(0);
    expect(velocity([{ t: 5, y: 5 }, { t: 5, y: 50 }])).toBe(0);
  });
});

describe('nextSnap(from, pos, vy, heights)', () => {
  const h = { half: 422, full: 796 }; // 844 tall
  it('a fling down goes one snap lower: full > half > closed', () => {
    expect(FLING).toBe(0.5);
    expect(nextSnap('full', 700, 0.8, h)).toBe('half');
    expect(nextSnap('half', 380, 0.8, h)).toBe('closed');
    expect(nextSnap('closed', 0, 0.8, h)).toBe('closed');
  });
  it('a fling up goes one snap higher', () => {
    expect(nextSnap('half', 500, -0.8, h)).toBe('full');
    expect(nextSnap('full', 790, -0.8, h)).toBe('full');
    expect(nextSnap('closed', 40, -0.8, h)).toBe('half');
  });
  it('a speed of exactly 0.5 is a slow release (nearest wins)', () => {
    expect(nextSnap('half', 430, 0.5, h)).toBe('half');
    expect(nextSnap('half', 430, -0.5, h)).toBe('half');
  });
  it('a slow release goes to the nearest snap by position', () => {
    expect(nextSnap('half', 500, 0, h)).toBe('half'); // closer to half (422) than full (796)
    expect(nextSnap('half', 640, 0, h)).toBe('full'); // past the middle (609)
    expect(nextSnap('full', 700, 0.1, h)).toBe('full');
    expect(nextSnap('full', 560, 0.1, h)).toBe('half');
  });
  it('released more than 25% of half below half: closed', () => {
    expect(nextSnap('half', 317, 0, h)).toBe('half'); // 422 * 0.75 = 316.5: 317 is still within 25%
    expect(nextSnap('half', 316, 0, h)).toBe('closed');
    expect(nextSnap('half', 100, 0.1, h)).toBe('closed');
    expect(nextSnap('full', 200, 0, h)).toBe('closed');
  });
  it('at 780 tall the same rules hold', () => {
    const g = { half: 390, full: 732 };
    expect(nextSnap('half', 390, 0, g)).toBe('half');
    expect(nextSnap('half', 280, 0, g)).toBe('closed');
    expect(nextSnap('half', 600, 0, g)).toBe('full');
  });
});

describe('positionFor(p, half): height grows past half, the sheet slides below it', () => {
  it('table', () => {
    expect(positionFor(600, 422)).toEqual({ height: 600, translate: 0 });
    expect(positionFor(422, 422)).toEqual({ height: 422, translate: 0 });
    expect(positionFor(300, 422)).toEqual({ height: 422, translate: 122 });
    expect(positionFor(0, 422)).toEqual({ height: 422, translate: 422 });
    expect(positionFor(-20, 422)).toEqual({ height: 422, translate: 422 });
  });
});

describe('coverFor(stageBottom, innerHeight, sheetHeight): how much of the stage the sheet hides', () => {
  it('table', () => {
    expect(coverFor(700, 844, 422)).toBe(278); // sheet top is at y 422; the stage ends at 700
    expect(coverFor(700, 844, 100)).toBe(0); // sheet top at 744, below the stage
    expect(coverFor(700, 844, 0)).toBe(0); // closed
    expect(coverFor(700, 844, 796)).toBe(652); // full: the stage top at 0 gives a cover of the lot (clamped by the caller's stage height)
  });
});

describe('wrapTarget(list, active, shift): Tab stays inside the sheet', () => {
  const list = ['a', 'b', 'c'];
  it('Tab on the last goes to the first; Shift+Tab on the first goes to the last', () => {
    expect(wrapTarget(list, 'c', false)).toBe('a');
    expect(wrapTarget(list, 'a', true)).toBe('c');
  });
  it('inside the list the browser moves focus itself (null)', () => {
    expect(wrapTarget(list, 'a', false)).toBeNull();
    expect(wrapTarget(list, 'b', true)).toBeNull();
  });
  it('focus on the title or anywhere not in the list: Tab goes to the first, Shift+Tab to the last', () => {
    expect(wrapTarget(list, 'title', false)).toBeNull(); // the browser's next element after the title is the first tabbable: its own move
    expect(wrapTarget(list, 'title', true)).toBe('c');
  });
  it('an empty list gives null', () => {
    expect(wrapTarget([], 'x', false)).toBeNull();
  });
});
