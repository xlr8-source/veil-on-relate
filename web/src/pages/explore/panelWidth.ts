// OWNER-1025 (owner #1025): the side panel (Ask and Trace) starts at its fixed width (explore.css, the OWNER-987 red line) and the reader may drag its left edge to change it.
// These are the rules of that change without a page: the limits, the keys, and the width kept for this tab (sessionStorage only, so a new tab opens at the default).
// Smallest 21rem (336 px): the width the panel's contents were checked at (OWNER-987). Largest 48rem (768 px), and never so wide that the graph has under 32rem (512 px)
// beside it: never narrower than the layout already gives the graph at 901 px with the default panel (517 px).
export const STACK_MQ = '(max-width: 900px)';
export const WIDTH_KEY = 'veil:explore:panel-w:v1';
export const STEP = 16;
const MIN_REM = 21;
const MAX_REM = 48;
const GRAPH_REM = 32;
const GAP = 16; // explore.css column-gap: var(--space-4)

export interface Bounds { min: number; max: number }

/** The limits for a page whose grid (the page's inside width, its 16 px side padding taken off) is `gridW` px, with `rem` px to the rem. */
export function boundsFor(gridW: number, rem = 16): Bounds {
  const min = MIN_REM * rem;
  return { min, max: Math.max(min, Math.min(MAX_REM * rem, gridW - GRAPH_REM * rem - GAP)) };
}

export function clampWidth(w: number, b: Bounds): number {
  return Number.isFinite(w) ? Math.round(Math.min(b.max, Math.max(b.min, w))) : b.min;
}

/** What a key does to a panel `current` px wide: its new width, 'reset' (Home: back to the default), or null (not ours). The panel is on the right, so Left moves its edge left: wider. */
export function keyWidth(key: string, current: number): number | 'reset' | null {
  if (key === 'ArrowLeft') return current + STEP;
  if (key === 'ArrowRight') return current - STEP;
  if (key === 'Home') return 'reset';
  return null;
}

const area = (): Storage | null => {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
};

/** The width kept for this tab, or null (none, not a plausible width, or storage blocked). */
export function readWidth(): number | null {
  try {
    const raw = area()?.getItem(WIDTH_KEY) ?? null;
    return raw !== null && /^\d{3,4}$/.test(raw) ? Number(raw) : null; // the limits are applied by clampWidth, on every use
  } catch { return null; }
}
export function saveWidth(px: number): void {
  try { area()?.setItem(WIDTH_KEY, String(Math.round(px))); } catch { /* the width lasts for this visit only */ }
}
export function clearWidth(): void {
  try { area()?.removeItem(WIDTH_KEY); } catch { /* nothing to forget */ }
}
