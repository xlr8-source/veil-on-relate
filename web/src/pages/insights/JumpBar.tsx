// The jump bar (owner D-52, the approved stills of round 4): one sticky bar under the header with a chip for each section of the page. A click scrolls to the section and moves keyboard focus
// to its heading; the current section follows the reading line while the page scrolls (jumpSpy.ts): each section in turn, the tiles of a row one after the other. Buttons, not links: the app's
// address is the hash route, so `#loops` would leave the page.
// On a phone the bar is one row of chips that scrolls sideways and keeps the current chip in view.
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from './icons';
import { activeSection, type Box } from './jumpSpy';
import { W } from './charts';

/** The heading to focus and the ui_text key that names it. A range keeps the chip current while its section is being read below the heading. */
export interface JumpSection { id: string; key: IconName; group?: boolean; rangeId?: string }

/** How long a clicked section keeps the mark while the page is still scrolling to it (ms): a trip the reader stops on the way gives the mark back to the reading line. */
const TRAVEL = 2000;
/** How far (px) the page may be from the way to a clicked section and still be on its way. */
const SLACK = 8;
const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The heading of a section if it is on the page. */
const targetOf = (id: string): HTMLElement | null => (typeof document.getElementById === 'function' ? document.getElementById(id) : null);
/**
 * The reading line, in screen pixels from the top: where a click lands a heading (the page's scroll padding plus the heading's scroll margin), so a section the bar jumps to is the one the page reads
 * from there. Never above the first 24 px under the stuck bar (the line of the stills), which is also the line where the page has no such padding.
 */
function readingLine(bar: HTMLElement, heading: HTMLElement): number {
  const floor = bar.getBoundingClientRect().bottom + 24;
  if (typeof getComputedStyle !== 'function') return floor;
  const lands = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + parseFloat(getComputedStyle(heading).scrollMarginTop);
  return Number.isFinite(lands) ? Math.max(floor, lands) : floor;
}
/** Where a section ends: the element its `rangeId` names, else the tile or section that holds the heading, else the heading itself. */
const extentOf = (heading: HTMLElement, rangeId?: string): Element => (rangeId ? targetOf(rangeId) : null) ?? (typeof heading.closest === 'function' ? heading.closest('[data-tile], section') : null) ?? heading;

export function JumpBar({ sections }: { sections: readonly JumpSection[] }): JSX.Element {
  const [active, setActive] = useState(0);
  const nav = useRef<HTMLElement>(null);
  const items = useRef<HTMLDivElement>(null);
  /** The section that was clicked: `arrived` once the page has led to it (it stays lit while it is read, and until the page has left it). `from` and `to` are the scroll positions of the way there. */
  const pick = useRef<{ i: number; at: number; arrived: boolean; from: number; to: number } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let frame = 0;
    let wake: ReturnType<typeof setTimeout> | undefined;   // one recheck when a held pick's travel time ends, so a page left still gives the mark back too
    const spy = (): void => {
      frame = 0;
      if (typeof document === 'undefined') return;   // a frame that lands after the page is gone
      const bar = nav.current;
      if (!bar || typeof bar.getBoundingClientRect !== 'function') return;
      const boxes: Box[] = [];
      let first: HTMLElement | null = null;
      for (const s of sections) {
        const el = targetOf(s.id);
        if (!el || typeof el.getBoundingClientRect !== 'function') return;
        first ??= el;
        boxes.push({ top: el.getBoundingClientRect().top, bottom: extentOf(el, s.rangeId).getBoundingClientRect().bottom });
      }
      if (!boxes.length || !first) return;
      const root = document.documentElement;
      const atEnd = window.innerHeight + window.scrollY >= root.scrollHeight - 2;
      const line = readingLine(bar, first);
      let next = activeSection(boxes, line, -1, atEnd);
      const p = pick.current;
      if (p) {
        // a clicked section is lit on its way (while the page is between where the click started and where it lands), while it is read, and until the page has left it;
        // the page end counts as arriving only where the click lands there (a click from the page end up the page starts at the end)
        const y = window.scrollY || 0;
        if (activeSection(boxes, line, p.i, !p.arrived && atEnd && Math.abs(y - p.to) <= SLACK) === p.i) { p.arrived = true; next = p.i; }
        else if (!p.arrived && Date.now() - p.at < TRAVEL && y >= Math.min(p.from, p.to) - SLACK && y <= Math.max(p.from, p.to) + SLACK) {
          next = p.i;
          // a newer pick ends later, so a pending recheck fires first and schedules the next one
          wake ??= setTimeout(() => { wake = undefined; ask(); }, p.at + TRAVEL - Date.now());
        }
        else pick.current = null;
      }
      setActive(next);
    };
    const ask = (): void => { if (!frame) frame = requestAnimationFrame(spy); };
    window.addEventListener('scroll', ask, { passive: true });
    window.addEventListener('resize', ask);
    ask();
    return () => {
      window.removeEventListener('scroll', ask);
      window.removeEventListener('resize', ask);
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      clearTimeout(wake);
    };
  }, [sections]);

  // on a phone the row scrolls: the current chip is brought to the middle of it
  useEffect(() => {
    const row = items.current;
    const chip = row?.childNodes[active] as HTMLElement | undefined;
    if (row && chip && row.scrollWidth > row.clientWidth) row.scrollLeft = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
  }, [active]);

  const go = (i: number): void => {
    const el = targetOf(sections[i]!.id);
    const bar = nav.current;
    const from = window.scrollY || 0;
    const room = document.documentElement.scrollHeight - window.innerHeight;
    // where the click lands this heading, from where the page is now (the page cannot go below its end)
    const measured = !!el && !!bar && typeof el.getBoundingClientRect === 'function' && typeof bar.getBoundingClientRect === 'function';
    const to = measured ? Math.max(0, Math.min(Number.isFinite(room) ? room : Infinity, from + el.getBoundingClientRect().top - readingLine(bar, el))) : from;
    pick.current = { i, at: Date.now(), arrived: false, from, to };
    setActive(i);
    if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
    el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  };

  return (
    <nav class="ins-card ins-jump" ref={nav} aria-label={W.jump.label}>
      <div class="ins-jump-items" ref={items}>
        {sections.map((s, i) => (
          <button
            key={s.id} type="button" class={s.group && i > 0 ? 'g' : undefined} data-jump={s.id}
            aria-current={i === active ? 'location' : undefined} onClick={() => go(i)}
          >
            <Icon name={s.key} />
            <span>{(W.jump as Record<string, string>)[s.key]}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
