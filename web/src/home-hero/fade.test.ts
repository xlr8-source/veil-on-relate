// The soft edges of the field: a long gentle ramp on the left (the graph reaches toward the left edge), light fades elsewhere, and no hard edge.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EDGE_PX, LEFT_RAMP, VERT_PX, bakeFade, fadePlan, leftStrength, maskStops } from './fade';
import type { Stop } from './fade';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'home-hero.css'), 'utf-8');

describe('the left ramp (RV3, reshaped by HERO-LOCKUP direction A: a valley)', () => {
  // HERO-LOCKUP A: faint brand nodes come back on the far left (the gutter left of the copy column, x 0 to 144 at 1440), the ground stays
  // quiet under the lockup and the words (x 144 to about 650), then the graph rises to full strength by x 900 as before.
  const at = (px: number) => leftStrength(px / 1440);
  it('the far left shows a faint graph again: about half strength at the edge, never full', () => {
    expect(at(0)).toBeGreaterThan(0.4);
    expect(at(0)).toBeLessThanOrEqual(0.55);
    expect(at(40)).toBeGreaterThan(0.35);
    expect(at(40)).toBeLessThan(0.55);
    expect(LEFT_RAMP[0]![1]).toBeLessThanOrEqual(0.55);
  });
  it('quiet under the lockup and the words: at most 0.2 from x 144 to 470, under 0.4 to x 650, the floor near 0.1', () => {
    for (let px = 144; px <= 470; px += 2) expect(at(px), `x ${px}`).toBeLessThanOrEqual(0.2);
    for (let px = 470; px <= 650; px += 2) expect(at(px), `x ${px}`).toBeLessThan(0.4);
    let floor = 1;
    for (let px = 0; px <= 900; px++) floor = Math.min(floor, at(px));
    expect(floor).toBeGreaterThan(0.07);
    expect(floor).toBeLessThan(0.13);
  });
  it('rises to full strength on the right as before: about 0.6 at x 740, full by x 900', () => {
    expect(at(740)).toBeGreaterThan(0.54);
    expect(at(740)).toBeLessThan(0.66);
    expect(at(850)).toBeLessThan(0.99);
    expect(at(900)).toBeGreaterThanOrEqual(0.99);
  });
  it('one valley, no ripple: falls to its floor, then only rises, and never jumps (no step over 6 points of strength per 1 percent of width)', () => {
    let last = leftStrength(0);
    let rising = false;
    for (let i = 1; i <= 100; i++) {
      const v = leftStrength(i / 100);
      expect(Math.abs(v - last), `${i} percent`).toBeLessThan(0.06);
      if (v > last + 1e-9) rising = true;
      if (rising) expect(v, `${i} percent: no dip after the floor`).toBeGreaterThanOrEqual(last - 1e-9);
      last = v;
    }
  });
});

/** The strength a stop list gives at a share of the length (linear between stops, as a canvas gradient does). */
function at(stops: readonly Stop[], share: number): number {
  for (let i = 1; i < stops.length; i++) {
    const [o0, a0] = stops[i - 1]!;
    const [o1, a1] = stops[i]!;
    if (share <= o1) return o1 === o0 ? a1 : a0 + ((a1 - a0) * (share - o0)) / (o1 - o0);
  }
  return stops[stops.length - 1]![1];
}

describe('the fades are drawn into the canvas, once, as one baked mask (no CSS mask on the animating canvas)', () => {
  it('the top and the bottom fade are 20 px (RV20: first and last ink within 24 px of the field), the right one 40 px', () => {
    expect(VERT_PX).toBe(20);
    expect(EDGE_PX).toBe(40);
    const plan = fadePlan(1366, 620, true);
    expect(at(plan.down, 0)).toBe(0);
    expect(at(plan.down, 10 / 620)).toBeCloseTo(0.5, 2);
    expect(at(plan.down, 20 / 620)).toBe(1);
    expect(at(plan.down, 1 - 20 / 620)).toBe(1);
    expect(at(plan.down, 1)).toBe(0);
  });
  it('the wide box has one horizontal pass that carries the left ramp and the right fade together', () => {
    const plan = fadePlan(1366, 620, true);
    expect(plan.across).not.toBeNull();
    const a = plan.across!;
    for (const x of [40, 250, 470, 740, 900]) expect(at(a, x / 1366), `x ${x}`).toBeCloseTo(leftStrength(x / 1366), 1);
    expect(at(a, 1 - 40 / 1366)).toBeCloseTo(1, 2);
    expect(at(a, 1 - 20 / 1366)).toBeCloseTo(0.5, 1);
    expect(at(a, 1)).toBe(0);
  });
  it('the phone box has no horizontal pass: it fades at the top and bottom only', () => {
    expect(fadePlan(360, 450, false).across).toBeNull();
  });
  it('stops are in order and every strength is between 0 and 1', () => {
    for (const plan of [fadePlan(1366, 620, true), fadePlan(360, 450, false)]) {
      for (const list of [plan.across, plan.down]) {
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          expect(list[i]![0]).toBeGreaterThanOrEqual(0);
          expect(list[i]![0]).toBeLessThanOrEqual(1);
          expect(list[i]![1]).toBeGreaterThanOrEqual(0);
          expect(list[i]![1]).toBeLessThanOrEqual(1);
          if (i > 0) expect(list[i]![0]).toBeGreaterThanOrEqual(list[i - 1]![0]);
        }
      }
    }
  });
  it('the bake fills the box black, then multiplies it by each pass with destination-in: two passes wide, one on the phone, no pixel read back', () => {
    for (const [wide, passes] of [[true, 2], [false, 1]] as const) {
      const log: string[] = [];
      const stops: [number, string][][] = [];
      const ctx = new Proxy({}, {
        get: (_t, key: string) => {
          if (key === 'createLinearGradient') return () => { const list: [number, string][] = []; stops.push(list); return { addColorStop: (o: number, c: string) => { list.push([o, c]); } }; };
          return (...args: unknown[]) => { log.push(`${key}${key === 'fillRect' ? args.join(',') : ''}`); };
        },
        set: (_t, key: string, v) => { log.push(`set:${key}=${typeof v === 'string' ? v : 'gradient'}`); return true; },
      }) as unknown as CanvasRenderingContext2D;
      bakeFade(ctx, wide ? 1366 : 360, wide ? 620 : 450, wide);
      expect(log.filter((l) => l.startsWith('fillRect')).length).toBe(passes + 1);
      expect(log.indexOf('set:globalCompositeOperation=destination-in')).toBeGreaterThan(log.indexOf(`fillRect0,0,${wide ? '1366,620' : '360,450'}`));
      expect(stops.length).toBe(passes);
      expect(log.some((l) => /getImageData|toDataURL/.test(l))).toBe(false);
    }
  });
});

describe('only the static layers carry a CSS mask', () => {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  it('the canvases have none: no rule names them with a mask, and dom.ts no longer gives the background canvas the masked class', () => {
    expect(bare).not.toMatch(/\.hh-(canvas|bg|stage)[^{]*\{[^}]*mask/);
    expect(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'dom.ts'), 'utf-8')).not.toMatch(/hh-masked/);
  });
  it('the grid keeps its own static mask, two gradients intersected: the ramp from 44 percent with the right fade, and the 20 px fades top and bottom (no hard edge)', () => {
    const grid = bare.slice(bare.indexOf('.hh-grid {'), bare.indexOf('}', bare.indexOf('.hh-grid {')));
    const masks = grid.match(/(?<!-webkit-)mask-image:[^;]*;/g) ?? [];
    expect(masks.length).toBe(1);
    expect(masks[0]).toMatch(/linear-gradient\(90deg, transparent 44%, rgb\(0 0 0 \/ 1\) 66%/);
    expect(masks[0]).toMatch(new RegExp(`180deg, transparent 0, rgb\\(0 0 0 / 1\\) ${VERT_PX}px, rgb\\(0 0 0 / 1\\) calc\\(100% - ${VERT_PX}px\\)`));
    expect(grid).toMatch(/mask-composite:\s*intersect/);
  });
});

describe('the still carries the same ramp as a static CSS mask (the canvas does not: it bakes it)', () => {
  it('writes the mask stops that maskStops() computes, so the page and the tests cannot drift apart', () => {
    for (const stop of maskStops()) expect(css, stop).toContain(stop);
  });
  it('masks the still on all four sides: the left ramp, a right fade, a top and a bottom fade of the same few tens of px', () => {
    expect(EDGE_PX).toBeGreaterThanOrEqual(24);
    expect(EDGE_PX).toBeLessThanOrEqual(48);
    expect(css).toMatch(new RegExp(`90deg, rgb\\(0 0 0 / 1\\) calc\\(100% - ${EDGE_PX}px\\)`));
    expect(VERT_PX).toBeGreaterThanOrEqual(20);
    expect(VERT_PX).toBeLessThanOrEqual(EDGE_PX);
    expect(css).toMatch(new RegExp(`180deg, transparent 0, rgb\\(0 0 0 / 1\\) ${VERT_PX}px, rgb\\(0 0 0 / 1\\) calc\\(100% - ${VERT_PX}px\\)`));
    expect(css).toMatch(/mask-composite:\s*intersect/);
    expect(css).toMatch(/-webkit-mask-composite:\s*source-in/);
  });
  it('the phone box has no left ramp: it fades at the top and bottom only', () => {
    const phone = css.slice(css.indexOf('@media (max-width: 700px)'));
    expect(phone).toMatch(/mask-image:[^;]*180deg/);
  });
});
