// The "?" button next to Save case and the small box it opens (OWNER-963, owner #963): the facts of the data that is loaded, for any file (the demo or one the visitor
// uploaded): its name, how many companies, people, entities and control links it holds, how long Relate took to count them, and where it was read. They used to sit in a strip
// over the graph; now they wait behind one quiet button. Same pattern as the graph's Key: a real button with a name, the box takes the focus when it opens, Escape closes it and
// the focus goes back to the button, a press outside closes it. The box hangs from the "?" itself (OWNER-987, owner #987): its start corner (or its end corner, where the start one would
// pass the edge of what clips it) is on the button's edge, right under it, and a small pointer joined to the box's top edge aims at the middle of the button (factsPlace.ts, hang.ts, hang.css: shared since OWNER-1001 with Save case and Saved cases).
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { msText } from '../graph/runLine';
import { fmtN } from '../pages/shared/strings';
import type { DataFacts } from './dataFacts';
import { useHang } from './hang';
import { BYOD, cutName, plain } from './strings';
import './dataFacts.css';

const W = BYOD.facts;
const POPOVER_ID = 'data-facts-popover';
/** A circled question mark, drawn like the Save case icons (20 box, 1.6 stroke). */
const ICON = <><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.6" /><path d="M8.1 8.2a2 2 0 1 1 2.9 1.8c-.7.4-1 .8-1 1.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /><circle cx="10" cy="14.2" r="0.95" fill="currentColor" /></>;

const figure = (n: number | null): string => (n === null ? W.unknown : fmtN(n));

export interface DataFactsButtonProps {
  facts: DataFacts;
  /** True while another box of the Save case group (the saved list, the name field) is open: this one steps aside. */
  yieldTo?: boolean;
  /** Called as this box opens, so the group can close the others. */
  onOpen?: () => void;
}

export function DataFactsButton({ facts, yieldTo = false, onOpen }: DataFactsButtonProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const close = (focus: boolean): void => {
    setOpen(false);
    if (focus) button.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!open) return undefined;
    popover.current?.focus({ preventScroll: true });
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
    const away = (e: Event): void => {
      for (let n = e.target as Node | null; n; n = n.parentNode) if (n === (root.current as unknown as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  useEffect(() => { if (yieldTo) setOpen(false); }, [yieldTo]);
  // Which corner of the "?" the box hangs from, read from the layout as the box opens (hang.ts, shared with Save case and Saved cases)
  useHang(open, button, popover);

  const name = plain(facts.name);
  return (
    <span
      class="data-facts hang" ref={root}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }}
    >
      <button
        type="button" class="explore-save-btn data-facts-btn" data-control="data-facts" ref={button} aria-label={W.open} title={W.open}
        aria-expanded={open ? 'true' : 'false'} aria-controls={POPOVER_ID}
        onClick={() => { if (open) { close(false); return; } onOpen?.(); setOpen(true); }}
      >
        <svg class="explore-save-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">{ICON}</svg>
      </button>
      <div id={POPOVER_ID} class="data-facts-popover hang-box" data-facts="popover" role="group" aria-label={W.open} tabIndex={-1} ref={popover} hidden={!open}>
        <p class="data-facts-name" data-facts="name" title={name}>{cutName(facts.name)}</p>
        {facts.fictional ? <p class="data-facts-tag" data-facts="fictional">{W.fictional}</p> : null}
        <dl class="data-facts-list">
          <div class="data-facts-row"><dt>{W.companies}</dt><dd data-facts="companies">{figure(facts.companies)}</dd></div>
          <div class="data-facts-row"><dt>{W.people}</dt><dd data-facts="people">{figure(facts.people)}</dd></div>
          <div class="data-facts-row"><dt>{W.entities}</dt><dd data-facts="entities">{figure(facts.entities)}</dd></div>
          <div class="data-facts-row"><dt>{W.links}</dt><dd data-facts="links">{figure(facts.links)}</dd></div>
          <div class="data-facts-row">
            <dt>{facts.ms === null ? W.countTime : W.countedIn}</dt>
            <dd data-facts="read" {...(facts.ms === null ? {} : { 'data-relate-run': 'counts', 'data-relate-ms': String(Math.round(facts.ms)) })}>
              {facts.ms === null ? W.unknown : `${msText(facts.ms)} ms`}
            </dd>
          </div>
        </dl>
        <p class="data-facts-privacy" data-facts="privacy">{W.privacy}</p>
      </div>
      {/* the speech-bubble pointer: its own element, outside the box (the box scrolls and clips), drawn over the box's top edge so the two are joined */}
      <span class="hang-tip" data-hang="tip" data-facts="tip" aria-hidden="true" hidden={!open} />
    </span>
  );
}
