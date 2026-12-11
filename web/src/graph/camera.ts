// Where the camera puts the picture. Pure, so it can be tested with plain numbers: the room the fit leaves round the nodes, and the
// ratio that makes the nodes fill what is left. Sigma's world is px at ratio 1, so a ratio is "world px per screen px".

export interface Rect { left: number; top: number; right: number; bottom: number }
export interface Pads { top: number; right: number; bottom: number; left: number }

/** Air kept between the nodes and the floating controls. */
export const CONTROLS_AIR = 16;
/** Air kept beside the widest label, so the text never touches the edge of the stage. */
export const LABEL_AIR = 8;
/** Space between a disc and the start of its label (the label hangs to the right of the disc). */
export const LABEL_GAP = 6;
/** On a phone, how much of the stage's width the widest label may claim on the right of the picture (the rest is the picture). */
export const TOOLS_LABEL_SHARE = 0.4;
/** The top edge has nothing floating over it. */
export const TOP_PAD = 70;
/** A label wider than this does not widen the pads any further (a long name must not squeeze the picture to nothing). */
export const LABEL_PAD_CAP = 220;

/**
 * Room to leave round the nodes. The bottom is the part of the stage the floating controls cover plus a little air (zero overlap when the
 * controls sit below the stage, as they do on a phone), or the `cover` (px of the stage's bottom a sheet the page lays over it hides) when that
 * is larger, and the sides are half the widest label plus a little air.
 *
 * `tools` is the width (px, from the stage's right edge) of a column of tools floating over the stage's right side (a phone). Then the pads
 * are not symmetric: a label hangs to the right of its disc, so the right pad is the column, a little air, the gap and the label (kept to a
 * share of the stage's width), and the left pad is air alone. 0 (the default) is the symmetric fit.
 */
export function fitPads(stage: Rect, controls: Rect | null, widestLabel: number, cover = 0, tools = 0): Pads {
  // a box with no size is an element with no box (display: contents, as the controls are on a phone): it covers nothing
  const there = controls !== null && (controls.right > controls.left || controls.bottom > controls.top);
  const overlap = Math.max(there ? Math.max(0, stage.bottom - controls!.top) : 0, Math.max(0, cover));
  if (tools > 0) {
    const hang = Math.min(LABEL_PAD_CAP, Math.max(0, widestLabel), Math.max(0, stage.right - stage.left) * TOOLS_LABEL_SHARE);
    return { top: TOP_PAD, right: Math.round(tools + LABEL_AIR + LABEL_GAP + hang), bottom: Math.round(overlap + CONTROLS_AIR), left: LABEL_AIR };
  }
  const side = Math.round(Math.min(LABEL_PAD_CAP, Math.max(0, widestLabel)) / 2 + LABEL_AIR);
  return { top: TOP_PAD, right: side, bottom: Math.round(overlap + CONTROLS_AIR), left: side };
}

/** The camera ratio that fits `extent` (world px) in `room` (screen px), never closer than `minRatio`. */
export const fitRatio = (extent: { w: number; h: number }, width: number, height: number, pads: Pads, margin: number, minRatio = 0.3): number =>
  Math.max(extent.w / Math.max(1, width - pads.left - pads.right - 2 * margin), extent.h / Math.max(1, height - pads.top - pads.bottom - 2 * margin), minRatio);

/** Pixels the picture's centre sits right of and below the middle of the stage once it fills the padded box. */
export const fitOffset = (pads: Pads): { dx: number; dy: number } => ({ dx: (pads.left - pads.right) / 2, dy: (pads.top - pads.bottom) / 2 });

/** A node as the phone fit sees it: where it sits in the world (x only; the height is fitted separately) and the width of its own label in px (0: none shown). */
export interface ExtentNode { x: number; label: number }

/** What a node's label asks of the picture to the right of its disc: the gap and the label, the label kept to a share of the stage and to the usual cap. */
export const hangOf = (label: number, stageWidth: number): number =>
  label > 0 ? LABEL_GAP + Math.min(LABEL_PAD_CAP, label, Math.max(0, stageWidth) * TOOLS_LABEL_SHARE) : 0;

/**
 * The smallest camera ratio at which every disc (`disc` px each side of its centre) and its own label, which hangs to the right of the disc,
 * fit inside `zone` (screen px from the stage's left edge; the right limit is the tool column). Each node counts with its own label, not with
 * the widest label of the picture. 0 when there is nothing to spread (fewer than two distinct places).
 */
export function extentRatio(nodes: ExtentNode[], stageWidth: number, zone: { left: number; right: number }, disc: number): number {
  if (nodes.length === 0) return 0;
  const xmin = Math.min(...nodes.map((n) => n.x));
  const room = zone.right - zone.left - 2 * disc;
  let r = 0;
  for (const n of nodes) r = Math.max(r, (n.x - xmin) / Math.max(1, room - hangOf(n.label, stageWidth)));
  return r;
}

/**
 * Px the middle of the node box (halfway between the leftmost and rightmost node) should sit right of the middle of the stage, at camera ratio
 * `ratio`, so that the extent (leftmost disc edge to the furthest label end) is centred in `zone`. Pass it as the camera's `shift`.
 */
export function extentDx(nodes: ExtentNode[], ratio: number, stageWidth: number, zone: { left: number; right: number }, disc: number): number {
  if (nodes.length === 0 || ratio <= 0) return 0;
  const xs = nodes.map((n) => n.x);
  const xmin = Math.min(...xs), xmax = Math.max(...xs), cx = (xmin + xmax) / 2;
  const right = Math.max(...nodes.map((n) => (n.x - cx) / ratio + disc + hangOf(n.label, stageWidth)));
  const left = (xmin - cx) / ratio - disc;
  // the extent runs from X0 + left to X0 + right; its middle goes to the middle of the zone
  return (zone.left + zone.right) / 2 - (left + right) / 2 - stageWidth / 2;
}
