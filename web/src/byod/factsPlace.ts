// Where the "?" box sits (OWNER-987, owner #987): right under the "?", on the corner of the button that keeps the whole box on screen. The box starts on the button's start edge
// and runs to the right; where that would pass the edge of what clips it, it ends on the button's end edge and runs to the left. If neither fits (a phone), it is nudged back inside by
// the least that does it. The pointer is its own element on the middle of the button (dataFacts.css), so the nudge never moves it off the "?".
export interface Edges { left: number; right: number }
export interface FactsPlace {
  /** 'start': the box's left edge is on the button's left edge. 'end': its right edge is on the button's right edge. */
  align: 'start' | 'end';
  /** Pixels the box is moved to the right (negative: to the left) after it was anchored. 0 almost always. */
  shift: number;
}
/** The gap kept between the box and the edge of what clips it. */
export const FACTS_MARGIN = 8;

export function factsPlace(button: Edges, width: number, clip: Edges, margin = FACTS_MARGIN): FactsPlace {
  const align = button.left + width <= clip.right - margin ? 'start' : 'end';
  const left = align === 'start' ? button.left : button.right - width;
  let shift = Math.min(0, clip.right - margin - (left + width)); // too far right: back in by the least
  if (left + shift < clip.left + margin) shift = clip.left + margin - left; // then never past the left margin: the start of the facts stays readable
  return { align, shift };
}

/** The room the box has: the window, cut down by every ancestor of `from` that clips sideways (the graph stage, a phone sheet). */
export function clipOf(from: Element): Edges {
  let left = 0;
  let right = typeof window === 'undefined' ? Infinity : window.innerWidth || Infinity;
  if (typeof getComputedStyle !== 'function') return { left, right };
  for (let e = from.parentElement; e; e = e.parentElement) {
    if (getComputedStyle(e).overflowX === 'visible') continue;
    const r = e.getBoundingClientRect();
    if (r.width === 0) continue;
    left = Math.max(left, r.left);
    right = Math.min(right, r.left + r.width);
  }
  return { left, right };
}
