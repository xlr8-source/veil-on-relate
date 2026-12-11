// Every surface that carries the decorative field, with its own seed, box and spread, so no two show the same picture. A new surface
// is a new line here: the test checks that no seed is used twice.
import type { DecoSpec } from './deco';

/** Where the fixed-size field sits in its surface: the surface clips what runs over. */
export type DecoAnchor = 'center' | 'top' | 'bottom' | 'corner';
export interface DecoSurface extends DecoSpec {
  anchor: DecoAnchor;
  /** 'tint': the surface is not the page ground (a tinted or raised panel), so the links are mixed over the surface itself (deco-nodes.css). */
  ground?: 'tint';
}

const smooth = (v: number): number => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };

/**
 * THE faint look, one source for every surface that wears it (owner #669: Home's "Your turn" box and the AI chat panel are one style).
 * No node at the full strength of the hero's right side, which reads as its foreground, and each node and edge at its own strength under
 * that (owner ruling RV39, Orbit gate). `spread` is how airy the nodes stand (the hero's density over it), `strength` the most any node or
 * edge gets, `vary` how much they differ. The layer's own weight (half) is the one `.deco-nodes` rule in deco-nodes.css, and the node size,
 * the grey and the thin line are the hero's, drawn the same on every surface.
 */
export const DECO_FAINT = { spread: 0.86, strength: 0.62, vary: 0.65 } as const;

/** A smooth seeded value noise, 0 to 1, in cells of `cell` px: what makes a fade irregular instead of ruled. */
const hash = (seed: number, ix: number, iy: number): number => {
  let v = (seed ^ Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1)) >>> 0;
  v = Math.imul(v ^ (v >>> 15), 0x2c1b3c6d) >>> 0;
  v = Math.imul(v ^ (v >>> 12), 0x297a2d39) >>> 0;
  return ((v ^ (v >>> 15)) >>> 0) / 4294967296;
};
const noise = (seed: number, cell: number) => (x: number, y: number): number => {
  const gx = x / cell;
  const gy = y / cell;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const tx = smooth(gx - ix);
  const ty = smooth(gy - iy);
  const top = hash(seed, ix, iy) + (hash(seed, ix + 1, iy) - hash(seed, ix, iy)) * tx;
  const low = hash(seed, ix, iy + 1) + (hash(seed, ix + 1, iy + 1) - hash(seed, ix, iy + 1)) * tx;
  return top + (low - top) * ty;
};

/**
 * RV44 (owner): no ruled empty zone anywhere. Where words stand, the field thins out the way the hero does under its headline: a soft
 * round fade with a wandering rim, and here and there a faint node left behind the words. `at` is the middle and the two radii of the
 * words, in px of the box `w` by `h`. `behind` is how strong the few left behind are (0 for small print: none).
 */
const softHole = (w: number, h: number, seed: number, at: { x: number; y: number; rx: number; ry: number }, behind = 0.34) => {
  const rim = noise(seed, 84);
  const patch = noise(seed + 17, 58);
  return (fx: number, fy: number): number => {
    const x = fx * w;
    const y = fy * h;
    const d = Math.hypot((x - at.x) / at.rx, (y - at.y) / at.ry) + (rim(x, y) - 0.5) * 0.6;
    return Math.max(smooth((d - 0.72) / 0.7), behind * smooth((patch(x, y) - 0.6) / 0.1));
  };
};
/**
 * A band that is full for `full` px from one edge of a box `h` high and fades out over `reach` px more, with a wandering front so the
 * fade has no straight line. `from` says which edge the band hangs from.
 */
const softBand = (w: number, h: number, seed: number, from: 'top' | 'bottom', full: number, reach: number) => {
  const front = noise(seed, 96);
  return (fx: number, fy: number): number => {
    const depth = from === 'top' ? fy * h : (1 - fy) * h;
    return 1 - smooth((depth + (front(fx * w, fy * h) - 0.5) * 120 - full) / reach);
  };
};

export const DECO_SURFACES = {
  /**
   * Landing, "Your turn", the two figures beside the words (wider than 720 px). The figures and the words are centred as one row: the
   * words and the button stand from 59 px left of the middle to at most 357 px right of it, so their middle is 149 px right of the
   * box's. The field fades softly round them (RV44): no ruled column, a few faint nodes behind.
   */
  pair: { seed: 6143, w: 1280, h: 460, anchor: 'center', ground: 'tint', ...DECO_FAINT, life: softHole(1280, 460, 6143, { x: 640 + 149, y: 230, rx: 236, ry: 104 }) },
  /** The same panel as one column (720 px and under): the figures on top, the words from 136 px to about 290 px down. */
  'pair-tall': { seed: 7411, w: 560, h: 360, anchor: 'top', ground: 'tint', ...DECO_FAINT, life: softHole(560, 360, 7411, { x: 280, y: 214, rx: 196, ry: 92 }) },
  /**
   * Explore, the chat panel (RV40, RV44): life at its two edges, fading toward the middle where answers sit. Two fields, one hung from
   * the top edge and one standing on the bottom edge. Each is full near its edge and fades over a long, wandering front (no straight
   * line), so a tall panel has a quiet middle and a short one is faint there. The bottom one is the fainter of the two.
   * Both are a little denser than the hero (RV44: more nodes).
   */
  'chat-top': { seed: 8329, w: 700, h: 330, anchor: 'top', ground: 'tint', ...DECO_FAINT, life: softBand(700, 330, 8329, 'top', 56, 210) },
  'chat-bottom': { seed: 9467, w: 700, h: 360, anchor: 'bottom', ground: 'tint', ...DECO_FAINT, strength: 0.5, vary: 0.6, life: softBand(700, 360, 9467, 'bottom', 70, 230) },
} as const satisfies Record<string, DecoSurface>;

export type DecoSurfaceId = keyof typeof DECO_SURFACES;
