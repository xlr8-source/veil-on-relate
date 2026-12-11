// The button that opens the phone sheet: a pill at the bottom right, in the thumb's reach, with the open mode's name beside an icon
// ("Chat" with AI, "Questions" without). It is Explore's, not the graph's: the graph only leaves room for it (--graph-dock-end).
import type { Ref } from 'preact';
import { L } from '../../shared/layoutStrings';
import type { ExploreMode } from '../modes';

export interface SheetOpenerProps {
  /** The open mode; null while a question handed over is still being routed (FX0-T3): the neutral words and icon, naming neither mode. */
  mode: ExploreMode | null;
  expanded: boolean;
  /** The id of the sheet it opens. */
  controls: string;
  onOpen(): void;
  btnRef?: Ref<HTMLButtonElement>;
}

export function SheetOpener({ mode, expanded, controls, onOpen, btnRef }: SheetOpenerProps) {
  return (
    <button
      type="button" class="sheet-opener" data-control="sheet-open" ref={btnRef}
      aria-label={mode ? L.sheet.openerLabel[mode] : L.sheet.openerLabelWait} aria-haspopup="dialog" aria-expanded={expanded ? 'true' : 'false'} aria-controls={controls}
      onClick={onOpen}
    >
      <svg class="sheet-opener-icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
        {mode === null
          ? <rect x="3" y="4.5" width="14" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6" />
          : mode === 'ai'
          ? <path d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v6.5A1.5 1.5 0 0 1 16 14H9l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 4 4.5Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
          : <path d="M10 2.5a5 5 0 0 0-3.2 8.85c.5.5.7 1 .7 1.65h5c0-.65.2-1.15.7-1.65A5 5 0 0 0 10 2.5Zm-2.5 13h5m-4 2h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />}
      </svg>
      <span class="sheet-opener-label">{mode ? L.sheet.opener[mode] : L.sheet.openerWait}</span>
    </button>
  );
}
