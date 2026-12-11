// OWNER-1025 (owner #1025): the side panel's left edge is the handle. No icon, grip or button: over a thin zone the cursor turns col-resize and a 2 px accent line shows while the pointer is
// there, the edge has focus, or it is being dragged (panelEdge.css). The zone is a `separator` with its value, so keys work too: Left widens, Right narrows, Home goes back to the default.
// The width is the CSS variable --panel-w on the page (explore.css holds the default, the OWNER-987 red line); a drag or a key writes it on the page itself, with no re-render of Explore. The graph
// is not told anything: its stage changes size and the graph takes the new size through its own resize observer (which re-fits quietly, and leaves a camera the reader has moved alone).
// Only above the stacked layout (900 px): under it the panel sits below the graph and on a phone it is the sheet, which have no width to change. The width lasts for this tab (panelWidth.ts).
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { L } from '../shared/layoutStrings';
import { SHEET_ID } from './sheet/BottomSheet';
import { STACK_MQ, boundsFor, clampWidth, clearWidth, keyWidth, readWidth, saveWidth } from './panelWidth';
import './panelEdge.css';

interface Ref<T> { current: T | null }
const cancel = (frame: number) => { if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame); };
interface Reading { min: number; max: number; now: number }
const FALLBACK: Reading = { ...boundsFor(Infinity), now: 0 }; // the limits before the page is measured: the widest the window could ever allow

/** True while the page is in the stacked layout (900 px and under). False where there is no matchMedia (the server render, a test with no media). */
function useStacked(): boolean {
  const [stacked, setStacked] = useState(() => (typeof matchMedia === 'function' ? matchMedia(STACK_MQ).matches : false));
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(STACK_MQ);
    const on = (e: { matches: boolean }) => setStacked(e.matches);
    setStacked(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return stacked;
}

export function PanelEdge({ page, panel, open }: { page: Ref<HTMLElement>; panel: Ref<HTMLElement>; open: boolean }) {
  const stacked = useStacked();
  const shown = open && !stacked;
  const [read, setRead] = useState<Reading>(FALLBACK);
  const kept = useRef<number | null>(null); // the width the reader chose (null: the default)
  const lastShown = useRef<number | null>(null); // the width last drawn: the next key or drag starts from it, not from a measurement that may not have followed the last change yet
  const drag = useRef<{ id: number; x: number; w: number; last: number; raf: number } | null>(null);
  const edge = useRef<HTMLDivElement>(null);

  /** The limits now and the panel's own width, from the page's layout; null where there is no layout to read (nothing is drawn). */
  const measure = (): Reading | null => {
    const root = page.current;
    const box = panel.current;
    if (!root || !box || typeof getComputedStyle !== 'function') return null;
    const style = getComputedStyle(root);
    const grid = root.getBoundingClientRect().width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    const now = box.getBoundingClientRect().width;
    if (!(grid > 0) || !(now > 0)) return null;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return { ...boundsFor(grid, rem), now: Math.round(now) };
  };
  const apply = (w: number | null) => {
    const style = page.current?.style;
    if (!style) return;
    if (w === null) style.removeProperty('--panel-w'); else style.setProperty('--panel-w', `${w}px`);
  };
  /** Draws the panel at `w`, held inside the limits `b` (the limits move with the window; what the reader chose does not). Returns the width it was drawn at. */
  const show = (w: number, b: Reading): number => {
    const next = clampWidth(w, b);
    lastShown.current = next;
    apply(next);
    setRead({ min: b.min, max: b.max, now: next });
    return next;
  };
  /** The reader's choice: drawn, remembered for this window, and (when asked) kept for this tab. */
  const choose = (w: number, b: Reading, keep: boolean) => {
    const next = show(w, b);
    kept.current = next;
    if (keep) saveWidth(next);
  };
  const reset = () => {
    kept.current = null;
    lastShown.current = null;
    clearWidth();
    apply(null);
    const b = measure();
    if (b) setRead(b);
  };

  // the width kept for this tab goes on before the first paint; the limits follow the window
  useLayoutEffect(() => {
    if (!shown) return;
    const saved = readWidth();
    const b = measure();
    if (!b) return;
    if (saved !== null) { kept.current = saved; show(saved, b); } else setRead(b);
    const onResize = () => {
      const m = measure();
      if (!m) return;
      if (kept.current !== null) show(kept.current, m); else setRead(m);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [shown]);
  useEffect(() => () => { if (drag.current) cancel(drag.current.raf); page.current?.removeAttribute('data-resizing'); }, []);

  if (!shown) return null;

  const end = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    cancel(d.raf);
    page.current?.removeAttribute('data-resizing');
    const b = measure();
    const at = e.type === 'pointerup' && Number.isFinite(e.clientX) ? e.clientX : d.last; // where the pointer was let go, even if the move before it, or its frame, had not run yet
    if (b && at !== d.x) choose(d.w + d.x - at, b, true);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const b = measure();
    if (!b) return;
    e.preventDefault();
    edge.current?.focus?.({ preventScroll: true });
    edge.current?.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, w: lastShown.current ?? b.now, last: e.clientX, raf: 0 };
    page.current?.setAttribute('data-resizing', '');
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    d.last = e.clientX;
    if (d.raf) return;
    d.raf = requestAnimationFrame(() => {
      d.raf = 0;
      const b = measure();
      if (b && drag.current === d) choose(d.w + d.x - d.last, b, false); // the panel is on the right: the pointer going left makes it wider
    });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const b = measure();
    const to = b ? keyWidth(e.key, lastShown.current ?? b.now) : null;
    if (!b || to === null) return;
    e.preventDefault();
    if (to === 'reset') reset(); else choose(to, b, true);
  };

  return (
    <div
      ref={edge} class="explore-edge" data-explore="panel-edge" role="separator" aria-orientation="vertical" aria-label={L.explore.edge} aria-controls={SHEET_ID} tabindex={0}
      aria-valuemin={read.min} aria-valuemax={read.max} aria-valuenow={read.now || undefined}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onKeyDown={onKeyDown}
    />
  );
}
