// RV20: the field follows the real nav bottom and the real hero bottom. First ink within 24 px under the top edge, last ink within 24 px
// above the bottom edge, at 1366x657, 1440x900 and 390x844. The numbers below are what the page measures (header 56 px; the hero
// section is the taller of the first-screen height and the box at the page width; on a phone the field starts 4 px under the ask field, where the chain is above the copy's end).
import { describe, expect, it } from 'vitest';
import { chainRight, fieldFor, fieldShift, inkBands } from './field';
import { buildGraph } from './graph';
import { BOXES } from './layout';

// `gap` is the space between the thing above the field and the field: nothing under the header, and 4 px (--space-1) under the ask field on a phone.
const phone = (w: number, above: number) => ({ variant: 'tall', w, navBottom: above, heroBottom: above + (w * 450) / 360, gap: 4 }) as const;
const SIZES = [
  { name: '1366x657', variant: 'wide', w: 1366, navBottom: 56, heroBottom: 676, gap: 0 },
  { name: '1440x900', variant: 'wide', w: 1440, navBottom: 56, heroBottom: 880, gap: 0 },
  { name: '1280x720', variant: 'wide', w: 1280, navBottom: 56, heroBottom: 700, gap: 0 },
  { name: '1920x1080', variant: 'wide', w: 1920, navBottom: 56, heroBottom: 927, gap: 0 },
  { name: '390x844', ...phone(390, 389) },
  { name: '414x896', ...phone(414, 389) },
  { name: '360x740', ...phone(360, 389) },
] as const;

describe('the field fills the room between the nav bottom and the hero bottom', () => {
  for (const s of SIZES) {
    it(`${s.name}: first ink at most 24 px under the nav, last ink at most 24 px above the hero bottom`, () => {
      const g = buildGraph(s.variant);
      const h = s.heroBottom - s.navBottom;
      const { first, last } = inkBands(g, s.w, h);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(first + s.gap).toBeLessThanOrEqual(24);
      expect(last).toBeGreaterThanOrEqual(0);
      expect(last).toBeLessThanOrEqual(24);
    });
  }

  it('the graph is scaled to cover the field, centred, so no band is left over and nothing is stretched', () => {
    for (const s of SIZES) {
      const h = s.heroBottom - s.navBottom;
      const f = fieldFor(s.variant, s.w, h);
      const box = BOXES[s.variant];
      expect(f.scale * box.w).toBeGreaterThanOrEqual(s.w - 0.5);
      expect(f.scale * box.h).toBeGreaterThanOrEqual(h - 0.5);
      expect(f.offX).toBeCloseTo((s.w - box.w * f.scale) / 2, 6);
      expect(f.offY).toBeCloseTo((h - box.h * f.scale) / 2, 6);
    }
  });

  it('a field of the box ratio is the plain width scale (the page at 1366 is unchanged)', () => {
    const f = fieldFor('wide', 1366, 620);
    expect(f.scale).toBe(1);
    expect(f.offX).toBe(0);
    expect(f.offY).toBe(0);
  });
});

describe('HERO-FINAL: a narrow, tall field keeps the zig-zag chain\'s words inside its right edge', () => {
  // stage sizes measured on the page: 960x1080 gives a 960 by 832 field, 901x800 a 901 by 724 one; 1024x768 (1024 by 712) and the desktops need no move
  const right = (w: number, h: number): number => { const f = fieldFor('wide', w, h); return f.offX + chainRight(f.scale); };
  for (const [w, h] of [[960, 832], [901, 724], [1024, 712], [1440, 824], [1366, 620], [1920, 871]] as const) {
    it(`${w} by ${h}: the rightmost chain word ends 12 px or more inside the field, and the picture still covers the field`, () => {
      const f = fieldFor('wide', w, h);
      expect(right(w, h)).toBeLessThanOrEqual(w - 12 + 1e-6);
      expect(f.offX).toBeLessThanOrEqual(0);
      expect(f.offX + BOXES.wide.w * f.scale).toBeGreaterThanOrEqual(w - 1e-6);
    });
  }
  it('moves the picture only where it has to: centred at every size of the RV20 list, moved left at 960 by 832 and 901 by 724', () => {
    expect(fieldShift('wide', 1440, 824)).toBe(0);
    expect(fieldShift('wide', 1366, 620)).toBe(0);
    expect(fieldShift('wide', 1024, 712)).toBe(0);
    expect(fieldShift('wide', 960, 832)).toBeLessThan(0);
    expect(fieldShift('wide', 901, 724)).toBeLessThan(0);
    expect(fieldShift('tall', 390, 487.5)).toBe(0);
  });
});
