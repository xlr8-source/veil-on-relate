// The phone sheet's behaviour in one hook: the snap state, the history entry (back closes), `inert` on everything behind it and the Tab
// wrap (focus stays in the sheet), focus to the title on open and back to the opener on close, Escape, and the two gestures (the head by
// pointer events, the body by touch events for a pull down from the top of the thread). The arithmetic is sheetMath.ts, one gesture is
// sheetDrag.ts, the history rules are sheetHistory.ts, the keyboard numbers are useVisualViewport.ts; this file only touches the DOM.
// Nothing here runs unless `phone` is true: on a wide screen the panel is the old side column and no listener, history entry or attribute exists.
import type { RefObject } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createDrag, type Drag } from './sheetDrag';
import { createSheetHistory, type HistoryWin, type SheetHistory } from './sheetHistory';
import { heightOf, positionFor, snapHeights, wrapTarget, type Heights, type Snap } from './sheetMath';
import { useVisualViewport, type ViewportInfo } from './useVisualViewport';

export type CloseHow = 'x' | 'esc' | 'scrim' | 'swipe' | 'back';

/** The gap kept above a full sheet, in px, before the top inset: the graph's top strip stays visible and tappable. */
export const TOP_GAP = 48;
const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface UseSheetOptions {
  phone: boolean;
  /** The snap at the first render (a question handed over from the Landing opens at half). */
  initial?: Snap;
  halfShare?: number;
  openerRef: RefObject<HTMLElement | null>;
  titleRef: RefObject<HTMLElement | null>;
  rootRef: RefObject<HTMLElement | null>;
  /** What sits behind the sheet: made `inert` while it is open. */
  inertTargets(): HTMLElement[];
  /** The element whose pull down drags the sheet from its top: the closest ancestor of the touch that matches. */
  scrollSelector?: string;
  /** Called when the snap changes (after the state is set): the page moves the camera's cover. */
  onSnap?(snap: Snap): void;
  /** Called when the history entry is gone (see sheetHistory.ts): the page writes any address change it held back while the sheet was open. */
  onSettled?(): void;
  /** True while the page has no mode yet (a handed-over question is being routed, FX0-T3): the history entry waits until it is false, so
   *  the route's address write is not held back behind it (review SHOULD-2: the address kept ?mode=relate while With AI showed). */
  deferEntry?: boolean;
}

export interface Sheet {
  snap: Snap;
  vp: ViewportInfo;
  heights: Heights;
  dragging: boolean;
  open(at?: Exclude<Snap, 'closed'>): void;
  close(how?: CloseHow): void;
  /** True while the sheet's history entry is in place (the address must not be written then). */
  holdsEntry(): boolean;
  /** Snap to half or full; 'closed' is a close. */
  setSnap(s: Snap): void;
  toggleTall(): void;
  /** Tab wrap and Escape for the sheet's own elements. */
  onKeyDown(e: KeyboardEvent): void;
  /** Escape from inside the chat panel, after the field and the popovers had their say. */
  onEscape(e: KeyboardEvent): void;
  headHandlers: {
    onPointerDown(e: PointerEvent): void;
    onPointerMove(e: PointerEvent): void;
    onPointerUp(e: PointerEvent): void;
    onPointerCancel(e: PointerEvent): void;
    onClickCapture(e: Event): void;
  };
}

/** The safe-area top inset in px (0 without viewport-fit=cover): read through a probe, because env() cannot be read from JS. */
export function readSafeTop(): number {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body || typeof getComputedStyle !== 'function') return 0;
  try {
    const probe = document.createElement('div');
    probe.setAttribute('style', 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top, 0px)');
    document.body.appendChild(probe);
    const v = parseFloat(getComputedStyle(probe).paddingTop);
    probe.remove();
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

function tabbables(root: HTMLElement): HTMLElement[] {
  if (typeof root.querySelectorAll !== 'function') return [];
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter((el) => typeof el.getClientRects !== 'function' || el.getClientRects().length > 0);
}

export function useSheet(o: UseSheetOptions): Sheet {
  const { phone } = o;
  const [snap, setSnapState] = useState<Snap>(phone ? o.initial ?? 'closed' : 'closed');
  const [dragging, setDragging] = useState(false);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const opts = useRef(o);
  opts.current = o;
  const isOpen = phone && snap !== 'closed';

  const vp = useVisualViewport(phone);
  const [safeTop, setSafeTop] = useState(0);
  useEffect(() => { if (phone) setSafeTop(readSafeTop()); }, [phone, isOpen]);
  const heights = useMemo(() => snapHeights(vp.vvh, TOP_GAP + safeTop, o.halfShare), [vp.vvh, safeTop, o.halfShare]);
  const heightsRef = useRef(heights);
  heightsRef.current = heights;

  // ---- history ----
  const hist = useRef<SheetHistory | null>(null);
  const focusOpener = useRef(false);
  const set = useCallback((next: Snap) => {
    const changed = next !== snapRef.current;
    setSnapState(next);
    if (changed) opts.current.onSnap?.(next); // a release that springs back to where it was moves nothing, so the camera is not refitted
  }, []);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function' || !window.history) return;
    const h = createSheetHistory(window as unknown as HistoryWin, () => { focusOpener.current = true; set('closed'); }, () => opts.current.onSettled?.());
    hist.current = h;
    h.cleanStale();
    if (opts.current.phone && snapRef.current !== 'closed' && !opts.current.deferEntry) h.open();
    return () => { h.dispose(); hist.current = null; };
  }, []);
  // the entry held back while the page had no mode: added once the mode is known, after the page has written its address
  useEffect(() => {
    if (o.deferEntry || !opts.current.phone || snapRef.current === 'closed') return;
    hist.current?.open();
  }, [o.deferEntry]);
  // leaving the phone layout while open: the sheet is not a thing any more
  useEffect(() => {
    if (phone) return;
    hist.current?.forget();
    if (snapRef.current !== 'closed') setSnapState('closed');
  }, [phone]);

  const open = useCallback((at: Exclude<Snap, 'closed'> = 'half') => {
    if (!opts.current.phone) return;
    if (!opts.current.deferEntry) hist.current?.open();
    set(at);
  }, [set]);
  const close = useCallback((how: CloseHow = 'x') => {
    if (snapRef.current === 'closed') return;
    focusOpener.current = true;
    if (how !== 'back') hist.current?.release();
    set('closed');
  }, [set]);
  const setSnap = useCallback((s: Snap) => {
    if (s === 'closed') close('swipe');
    else if (snapRef.current === 'closed') open(s);
    else set(s);
  }, [close, open, set]);
  const toggleTall = useCallback(() => setSnap(snapRef.current === 'full' ? 'half' : 'full'), [setSnap]);

  // ---- inert behind, focus in and out ----
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) {
      for (const el of opts.current.inertTargets()) el.setAttribute('inert', '');
      if (!wasOpen.current) opts.current.titleRef.current?.focus?.();
    } else if (wasOpen.current && focusOpener.current) {
      focusOpener.current = false;
      opts.current.openerRef.current?.focus?.();
    }
    wasOpen.current = isOpen;
    if (!isOpen) return;
    return () => { for (const el of opts.current.inertTargets()) el.removeAttribute('inert'); };
  }, [isOpen]);
  // the opener is inside a region that was inert a moment ago: focus it after the attribute is gone (the cleanup above ran first)

  // ---- keys ----
  const onEscape = useCallback((e: KeyboardEvent) => {
    if (!opts.current.phone || snapRef.current === 'closed' || e.defaultPrevented) return;
    e.preventDefault();
    close('esc');
  }, [close]);
  const onKeyDown = useCallback((e: KeyboardEvent) => {
    if (!opts.current.phone || snapRef.current === 'closed') return;
    if (e.key === 'Escape') { onEscape(e); e.stopPropagation(); return; } // used up here: the page must not also clear the graph's answer
    if (e.key !== 'Tab') return;
    const root = opts.current.rootRef.current;
    if (!root) return;
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const to = wrapTarget(tabbables(root), active, e.shiftKey);
    if (to) { e.preventDefault(); to.focus?.(); }
  }, [onEscape]);

  // an Escape pressed while focus is on the page body (a tap on the sheet's plain surface leaves it there) reaches the document: close then too
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    const onDoc = (e: KeyboardEvent) => { if (e.key === 'Escape') onEscape(e); };
    document.addEventListener('keydown', onDoc);
    return () => document.removeEventListener('keydown', onDoc);
  }, [isOpen, onEscape]);

  // ---- gestures ----
  const raf = useRef(0);
  const pending = useRef<number | null>(null);
  const place = useCallback((p: number) => {
    const el = opts.current.rootRef.current;
    if (!el) return;
    const { height, translate } = positionFor(p, heightsRef.current.half);
    el.style.height = `${height}px`;
    el.style.transform = `translateY(${translate}px)`;
  }, []);
  const frame = useCallback((p: number) => {
    pending.current = p;
    if (raf.current) return;
    const run = () => { raf.current = 0; if (pending.current !== null) place(pending.current); pending.current = null; };
    raf.current = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : (run(), 0);
  }, [place]);
  const endDrag = useCallback((next: Snap, p: number) => {
    const el = opts.current.rootRef.current;
    if (raf.current && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf.current);
    raf.current = 0;
    pending.current = null;
    setDragging(false);
    if (el) {
      // hold the release height, then move to the target with the transition on; the inline style is dropped once the snap has rendered
      place(p);
      el.removeAttribute('data-dragging');
      const target = positionFor(heightOf(next, heightsRef.current), heightsRef.current.half);
      void (el as HTMLElement).offsetHeight; // commit the release height as the transition's start
      el.style.height = `${target.height}px`;
      el.style.transform = `translateY(${target.translate}px)`;
    }
    if (next === 'closed') close('swipe');
    else set(next);
  }, [close, place, set]);
  // the inline style written at the end of a drag is dropped after the snap has rendered (CSS now says the same thing)
  useLayoutEffect(() => {
    const el = opts.current.rootRef.current;
    if (!el || dragging) return;
    el.style.removeProperty('height');
    el.style.removeProperty('transform');
  }, [snap, dragging, heights]);

  const newDrag = useCallback((startDir: 'any' | 'down'): Drag => createDrag({
    from: snapRef.current,
    heights: () => heightsRef.current,
    startDir,
    onMove: (p) => frame(p),
    onEnd: endDrag,
  }), [endDrag, frame]);

  const headDrag = useRef<{ drag: Drag; id: number } | null>(null);
  const justDragged = useRef(false);
  const headHandlers = useMemo(() => ({
    onPointerDown(e: PointerEvent) {
      if (!opts.current.phone || snapRef.current === 'closed' || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const d = newDrag('any');
      d.down(e.clientX, e.clientY, e.timeStamp);
      headDrag.current = { drag: d, id: e.pointerId };
    },
    onPointerMove(e: PointerEvent) {
      const h = headDrag.current;
      if (!h || h.id !== e.pointerId) return;
      const was = h.drag.dragging;
      if (h.drag.move(e.clientX, e.clientY, e.timeStamp) === 'drag' && !was) {
        // capture only once it is a drag, so a tap on a tab or the X is still that button's click
        (e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
        opts.current.rootRef.current?.setAttribute('data-dragging', '');
        setDragging(true);
      }
    },
    onPointerUp(e: PointerEvent) {
      const h = headDrag.current;
      if (!h || h.id !== e.pointerId) return;
      headDrag.current = null;
      if (h.drag.up(e.timeStamp) === 'release') {
        justDragged.current = true;
        setTimeout(() => { justDragged.current = false; }, 60);
      }
    },
    onPointerCancel(e: PointerEvent) {
      const h = headDrag.current;
      if (!h || h.id !== e.pointerId) return;
      headDrag.current = null;
      h.drag.cancel(e.timeStamp);
    },
    onClickCapture(e: Event) {
      if (!justDragged.current) return;
      justDragged.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  }), [newDrag]);

  // the body: a pull down from the top of the thread. touchmove must be non-passive to be allowed to stop the scroll.
  useEffect(() => {
    const root = opts.current.rootRef.current;
    if (!isOpen || !root || typeof root.addEventListener !== 'function') return;
    let g: { drag: Drag; scroller: HTMLElement } | null = null;
    const sel = opts.current.scrollSelector ?? '.chat-thread';
    const scrollerOf = (t: Node | null): HTMLElement | null => {
      for (let x: Node | null = t; x && x !== root; x = x.parentNode) {
        if ((x as HTMLElement).matches?.(sel)) return x as HTMLElement;
      }
      return null;
    };
    const point = (e: TouchEvent) => e.touches[0] ?? e.changedTouches[0];
    const onStart = (e: TouchEvent) => {
      g = null;
      if (e.touches.length !== 1) return;
      const scroller = scrollerOf(e.target as Node | null);
      if (!scroller || scroller.scrollTop > 0) return;
      const t = point(e)!;
      const drag = newDrag('down');
      drag.down(t.clientX, t.clientY, e.timeStamp);
      g = { drag, scroller };
    };
    const onMove = (e: TouchEvent) => {
      if (!g) return;
      if (!g.drag.dragging && g.scroller.scrollTop > 0) { g = null; return; }
      const t = point(e)!;
      const was = g.drag.dragging;
      const status = g.drag.move(t.clientX, t.clientY, e.timeStamp);
      if (status === 'rejected') { g = null; return; }
      if (status === 'drag') {
        if (e.cancelable) e.preventDefault();
        if (!was) { root.setAttribute('data-dragging', ''); setDragging(true); }
      }
    };
    const onEnd = (e: TouchEvent) => {
      const cur = g;
      g = null;
      if (!cur) return;
      if (e.type === 'touchcancel') cur.drag.cancel(e.timeStamp);
      else cur.drag.up(e.timeStamp);
    };
    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd);
    root.addEventListener('touchcancel', onEnd);
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', onEnd);
    };
  }, [isOpen, newDrag]);

  const holdsEntry = useCallback(() => hist.current?.isOpen() ?? false, []);
  return { snap, vp, heights, dragging, open, close, holdsEntry, setSnap, toggleTall, onKeyDown, onEscape, headHandlers };
}
