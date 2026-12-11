// Where the graph stands in its field. The field is the hero element: it fills the room from the nav bottom (the top of the hero section)
// to the hero bottom, so there is no empty band above or below the graph. The picture is drawn at the box's own ratio and scaled to cover
// the field, centred (the same rule as the still's `xMidYMid slice`): when the field is taller than the box ratio the picture is scaled up
// to its height and a little of the far left and right is cropped, which is the faint end of the graph. One exception (HERO-FINAL): the wide
// chain stands right of centre, so in a narrow, tall field (a half-screen window such as 960 by 1080 or 901 by 800) the centred picture would
// cut Holding C's tag and the capsule at the right edge; there the picture moves left just enough to keep the chain's words EDGE_ROOM px
// inside, never so far that the box stops covering the field. The page moves the still by the same amount (start.ts, --hh-shift).
import type { Graph, Variant } from './graph';
import { BOXES, CAPSULE, CHAIN_AT, CHAIN_TAG_AT, HINT_GAP, TAG_H, tagWidth } from './layout';
import { HUB_R } from './paint';
import { CHAIN_NAMES, CHAIN_ROLES } from './strings';

/** Box units to field px: `scale`, and where the box's top left corner stands in the field. */
export interface Field { scale: number; offX: number; offY: number }

/** The hint's height under Company A's tag, and half the height of the owner's tag as the page draws it (22 px: one 13 px line at 1.25 and 3 px of padding each side). */
const HINT_H = 28;
const OWNER_TAG_HALF = 11;

/** Px kept between the chain's rightmost word and the right edge of a narrow field. */
export const EDGE_ROOM = 12;

/** How far right of the wide box's left edge the chain's words reach at a scale, in px: the four tags (px right of their nodes) and the capsule. */
export function chainRight(scale: number): number {
  const box = BOXES.wide;
  let right = CHAIN_AT.wide[4]![0] * box.w * scale + CAPSULE.w / 2;
  CHAIN_TAG_AT.wide.forEach(([dx], k) => {
    right = Math.max(right, CHAIN_AT.wide[k]![0] * box.w * scale + dx! + tagWidth(Math.max(CHAIN_NAMES[k]!.length, CHAIN_ROLES[k]!.length)));
  });
  return right;
}

export function fieldFor(variant: Variant, w: number, h: number): Field {
  const box = BOXES[variant];
  const scale = Math.max(w / box.w, h / box.h);
  let offX = (w - box.w * scale) / 2;
  if (variant === 'wide') offX = Math.max(w - box.w * scale, Math.min(offX, w - EDGE_ROOM - chainRight(scale)));
  return { scale, offX, offY: (h - box.h * scale) / 2 };
}

/** How far the picture stands left of centred, in px (0 but in a narrow, tall wide field): the still is moved by it too. */
export function fieldShift(variant: Variant, w: number, h: number): number {
  const box = BOXES[variant];
  const scale = Math.max(w / box.w, h / box.h);
  return fieldFor(variant, w, h).offX - (w - box.w * scale) / 2;
}

/**
 * How far the first ink is under the field's top edge, and the last ink above its bottom edge, in px, for a field w by h. Ink is the nodes
 * and the words of the chain (the tags and the hint). The nodes follow the picture's scale; the tags are px offsets from their nodes.
 */
export function inkBands(g: Graph, w: number, h: number): { first: number; last: number } {
  const f = fieldFor(g.variant, w, h);
  const py = (i: number): number => g.y[i]! * f.scale + f.offY;
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < g.n; i++) {
    const r = g.kind[i] === 'owner' ? 0 : HUB_R;
    top = Math.min(top, py(i) - r);
    bottom = Math.max(bottom, py(i) + r);
  }
  g.chain.slice(0, -1).forEach((id, k) => {
    const y = py(id) + CHAIN_TAG_AT[g.variant][k]![1]!;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + TAG_H);
  });
  const a = g.chain[0]!;
  if (g.variant === 'wide') bottom = Math.max(bottom, py(a) + CHAIN_TAG_AT.wide[0]![1]! + TAG_H + HINT_GAP + HINT_H);
  const o = py(g.chain[g.chain.length - 1]!);
  top = Math.min(top, o - OWNER_TAG_HALF);
  bottom = Math.max(bottom, o + OWNER_TAG_HALF);
  return { first: top, last: h - bottom };
}
