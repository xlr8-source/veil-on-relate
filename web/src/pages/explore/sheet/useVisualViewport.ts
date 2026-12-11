// The visible part of the screen while a soft keyboard is up. `vvh` is the visual viewport's height; `kb` is how much the keyboard (and the
// browser's own pan) took from the bottom of the layout viewport. The sheet sits `kb` px up and is never taller than `vvh`, so its input
// stays on the keyboard's top edge. The meta viewport is not changed to resize the layout (no interactive-widget).
import { useEffect, useState } from 'preact/hooks';

export interface ViewportInfo { vvh: number; kb: number }

interface VvLike {
  height: number;
  offsetTop: number;
  addEventListener(t: 'resize' | 'scroll', f: () => void): void;
  removeEventListener(t: 'resize' | 'scroll', f: () => void): void;
}
export interface WinLike { innerHeight: number; visualViewport?: VvLike | null }

export function readViewport(win: WinLike): ViewportInfo {
  const vv = win.visualViewport;
  if (!vv) return { vvh: win.innerHeight, kb: 0 };
  return { vvh: Math.round(vv.height), kb: Math.max(0, Math.round(win.innerHeight - (vv.height + vv.offsetTop))) };
}

/** Calls `onChange` when the visible height or the keyboard height changes; returns the function that removes the listeners. */
export function watchViewport(win: WinLike, onChange: (v: ViewportInfo) => void): () => void {
  const vv = win.visualViewport;
  if (!vv) return () => {};
  let last = readViewport(win);
  const on = () => {
    const next = readViewport(win);
    if (next.vvh === last.vvh && next.kb === last.kb) return;
    last = next;
    onChange(next);
  };
  vv.addEventListener('resize', on);
  vv.addEventListener('scroll', on);
  return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); };
}

const now = (): ViewportInfo => (typeof window === 'undefined' || typeof window.innerHeight !== 'number' ? { vvh: 0, kb: 0 } : readViewport(window as unknown as WinLike));

/** The live viewport numbers while `active` (listeners exist only then). */
export function useVisualViewport(active: boolean): ViewportInfo {
  const [v, setV] = useState<ViewportInfo>(now);
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    setV(now());
    const stop = watchViewport(window as unknown as WinLike, setV);
    const onResize = () => setV(now());
    window.addEventListener?.('resize', onResize);
    return () => { stop(); window.removeEventListener?.('resize', onResize); };
  }, [active]);
  return v;
}
