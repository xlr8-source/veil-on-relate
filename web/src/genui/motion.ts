// Script side of the alive build: reduced motion, the motion tokens, the counter. No time or curve is typed here: both
// are read from the theme's tokens (theme/motion.css). When a token cannot be read, nothing animates and the final
// value shows at once, so script never invents a duration.
import { useEffect, useState } from 'preact/hooks';

const REDUCED = '(prefers-reduced-motion: reduce)';

/** True when the visitor asked for calm, and also on the server, where the final state is what is drawn. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(REDUCED).matches;
}

/** Follows the setting live, so a switch mid-session takes effect without a reload. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const q = window.matchMedia(REDUCED);
    const on = () => setReduced(q.matches);
    on();
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return reduced;
}

export function readToken(name: string): string | null {
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
  const root = (document as { documentElement?: Element }).documentElement;
  if (!root) return null;
  const v = window.getComputedStyle(root).getPropertyValue(name).trim();
  return v === '' ? null : v;
}

/** "280ms" or "0.4s" to milliseconds; anything else is null. */
export function parseMs(v: string | null | undefined): number | null {
  const m = /^\s*(\d*\.?\d+)\s*(ms|s)\s*$/.exec(v ?? '');
  if (!m) return null;
  return Number(m[1]) * (m[2] === 's' ? 1000 : 1);
}

export function readMs(name: string): number | null {
  return parseMs(readToken(name));
}

type Curve = (t: number) => number;

/** Solve a cubic Bezier easing (x1 y1 x2 y2) with a few Newton steps and a bisection fallback. */
function bezier(x1: number, y1: number, x2: number, y2: number): Curve {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t: number) => ((ax * t + bx) * t + cx) * t;
  const Y = (t: number) => ((ay * t + by) * t + cy) * t;
  const dX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const err = X(t) - x;
      const d = dX(t);
      if (Math.abs(err) < 1e-6 || Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    if (t < 0 || t > 1 || Math.abs(X(t) - x) > 1e-4) {
      let lo = 0, hi = 1;
      t = x;
      for (let i = 0; i < 30; i++) {
        if (X(t) < x) lo = t; else hi = t;
        t = (lo + hi) / 2;
      }
    }
    return Y(t);
  };
}

/** The easing named by a token value: the theme's own curve. An unknown value gives a plain ease-out. */
export function easeFromToken(value: string | null | undefined): Curve {
  const v = (value ?? '').trim();
  if (v === 'linear') return (t) => Math.min(1, Math.max(0, t));
  const m = /^cubic-bez\w*\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)$/.exec(v);
  if (m) return bezier(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]));
  return (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
}

/** The whole number a counter shows at progress p (0 to 1). Never leaves the range between the start and the end. */
export function countAt(from: number, to: number, p: number): number {
  if (p <= 0) return from;
  if (p >= 1) return to;
  return Math.round(from + (to - from) * p);
}

/**
 * A counter that counts. Returns the number to show now. The real value is always the one in the markup (see Counter), so
 * this only moves the digits people see. Starts when `go` turns true; reduced motion or an unreadable token shows the end.
 */
export function useCountUp(to: number, from = 0, go = true): number {
  const reduced = useReducedMotion();
  const duration = reduced ? null : readMs('--dur-count');
  const ease = easeFromToken(readToken('--ease-out'));
  const animate = !reduced && duration !== null && duration > 0 && from !== to;
  const [shown, setShown] = useState(animate ? from : to);
  useEffect(() => {
    if (!animate || !go) {
      setShown(animate ? from : to);
      return;
    }
    let raf = 0;
    let start = 0;
    const step = (now: number) => {
      if (!start) start = now;
      const p = Math.min(1, (now - start) / duration!);
      setShown(countAt(from, to, ease(p)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, from, go, animate]);
  return animate ? shown : to;
}
