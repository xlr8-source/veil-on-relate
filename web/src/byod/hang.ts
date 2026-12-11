// Where a box that hangs from a button sits (OWNER-987, owner #987, for the "?" box; lifted out of DataFacts.tsx by OWNER-1001, owner #1001, so the Save case name box and the Saved cases
// menu use the same code). Which corner of the button the box hangs from is read from the layout as the box opens, and again if the window changes while it is open (factsPlace.ts does the
// arithmetic). Without layout (a test's fake DOM, a box not drawn yet) it stays on the start corner, as hang.css draws it. The look is hang.css.
import type { RefObject } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import { clipOf, factsPlace } from './factsPlace';
import './hang.css';

export function useHang(open: boolean, button: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = (): void => {
      const b = button.current;
      const p = box.current;
      if (!b || !p || typeof b.getBoundingClientRect !== 'function') return;
      const at = b.getBoundingClientRect();
      const width = p.getBoundingClientRect().width;
      if (at.width === 0 || width === 0) return;
      const { align, shift } = factsPlace({ left: at.left, right: at.left + at.width }, width, clipOf(b));
      p.setAttribute('data-align', align);
      p.style.setProperty('--hang-shift', `${shift}px`);
    };
    place();
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
}
