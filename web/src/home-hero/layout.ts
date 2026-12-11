// Fixed numbers of the picture: the two boxes, where the chain stands in each, the room the tags take, and the clear zone behind the ask field.
// Positions are in box units (the wide box is 1366 by 620, the phone box 360 by 450); the page scales the box to its width.

export type Variant = 'wide' | 'tall';
export const BOXES: Record<Variant, { w: number; h: number }> = { wide: { w: 1366, h: 620 }, tall: { w: 360, h: 450 } };

/** The widest viewport that shows the phone box: one query for the markup, the stylesheet and the engine. */
export const PHONE_MAX = 700;
export const PHONE_QUERY = `(max-width: ${PHONE_MAX}px)`;
export const variantFor = (viewportWidth: number): Variant => (viewportWidth <= PHONE_MAX ? 'tall' : 'wide');

/** The five chain nodes as fractions of the box, bottom up: Company A, Holding B, Holding C, Holding D, the owner.
 * HERO-FINAL (owner ruling 19 Nov): the owner's zig-zag, kept exactly as his still has it (owner-pick-1119-1452.png, measured on the page
 * at 1474 by 1018 and turned back into box units): Company A bottom left, Holding B up and right of it, Holding C out to the right, Holding D up
 * and back left of C, the owner at the top. The phone box has the same zig-zag in its narrow room; every phone node stands at or above its
 * place before (the first-screen rule of HERO-LOCKUP MUST-1, heroPhone.browser.test.ts), the owner still at the top of the box. */
export const CHAIN_AT: Record<Variant, readonly (readonly [number, number])[]> = {
  wide: [[0.549, 0.883], [0.601, 0.725], [0.716, 0.637], [0.703, 0.411], [0.753, 0.266]],
  tall: [[0.18, 0.815], [0.36, 0.66], [0.8, 0.49], [0.74, 0.235], [0.8, 0.05]],
};

/** The block behind the sub line and the ask field (measured on the page: the sub line starts at box y 351 and ends at x 650, the field ends at y 473), in wide box units, kept free of nodes and edges so the words and the raised field read on a clean surface. */
export const CLEAR_ZONE = { x0: 78, x1: 700, y0: 336, y1: 508 } as const;

// ----- the tags (monospace 13 px: every glyph is 7.8 px wide) -----
export const MONO_W = 7.8;
export const TAG_PAD_X = 7;
export const TAG_H = 38;
export const tagWidth = (chars: number): number => Math.ceil(chars * MONO_W + 2 * TAG_PAD_X);
/** The top left corner of each chain tag from its node, in px: every tag on the right of its node is 16 px from it. On the wide box Company A
 * carries its tag a little high (so the hint under it stays inside a 620 px field) and clear of the steep link up to Holding B; Holding B and
 * Holding C carry theirs just under the edge that leaves them (B's runs up to the right, C's comes in from B), Holding D level with its node.
 * On the phone Holding C and Holding D have theirs on the left, 16 px off (Holding C above the edge that comes in from Holding B, Holding D
 * above its node so its own small cluster has room under it), so no edge runs under a tag and no two tags touch (zigzag.test.ts). */
export const CHAIN_TAG_AT: Record<Variant, readonly (readonly [number, number])[]> = {
  wide: [[16, -8], [16, 8], [16, 8], [16, -4]],
  tall: [[16, -4], [16, 8], [-140, -52], [-140, -44]],
};
/** The owner's tag: its right edge this far left of the capsule's left edge, centred on the capsule. */
export const OWNER_GAP = 10;
export const CAPSULE = { w: 48, h: 14 } as const;
/** The room kept free of nodes left of the capsule, in glyphs. It is the room the tag took when it was drawn with more words (RV42 shortened it): kept, so the approved field does not move by one node. */
export const OWNER_ROOM_CHARS = 26;
/** The hint hangs this far under Company A's tag. */
export const HINT_GAP = 12;
