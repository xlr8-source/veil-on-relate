// The chat column as a bottom sheet on a phone, and as the same side column everywhere else. ONE <aside class="explore-chat"> in both: only
// its attributes, a scrim and a head in front of the panel are phone-only, and those two slots are keyed nulls on a wide screen, so the
// panel (the children) keeps its place in the tree and is never remounted when the window crosses the breakpoint.
import type { ComponentChildren, Ref } from 'preact';
import { L } from '../../shared/layoutStrings';
import { P } from '../../shared/strings';
import type { ExploreMode } from '../modes';
import type { Sheet } from './useSheet';

export const SHEET_ID = 'explore-chat';
const TITLE_ID = 'explore-sheet-title';

export interface BottomSheetProps {
  phone: boolean;
  sheet: Sheet;
  /** The open mode; null while a question handed over is still being routed (FX0-T3): the title names the question, not a mode. */
  mode: ExploreMode | null;
  rootRef: Ref<HTMLElement | null>;
  titleRef: Ref<HTMLHeadingElement | null>;
  /** The mode tabs and the Save case group (rendered in the head on a phone, in the bar on a wide screen: one instance at a time). */
  tabs: ComponentChildren;
  children: ComponentChildren;
}

const X_ICON = <path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />;

export function BottomSheet({ phone, sheet, mode, rootRef, titleRef, tabs, children }: BottomSheetProps) {
  const open = phone && sheet.snap !== 'closed';
  const { snap, heights, vp } = sheet;
  const head = phone ? (
    <div class="sheet-head" data-sheet="head" {...sheet.headHandlers}>
      <button type="button" class="sheet-handle" data-sheet="handle" aria-label={snap === 'full' ? L.sheet.shorter : L.sheet.taller} onClick={sheet.toggleTall}>
        <span class="sheet-grip" aria-hidden="true" />
      </button>
      <div class="sheet-bar">
        {tabs}
        <button type="button" class="sheet-close" data-sheet="close" aria-label={L.sheet.close} title={L.sheet.close} onClick={() => sheet.close('x')}>
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">{X_ICON}</svg>
        </button>
      </div>
      <h2 class="sheet-title" id={TITLE_ID} ref={titleRef} tabindex={-1}>{mode ? L.sheet.title[mode] : L.sheet.titleWait}</h2>
    </div>
  ) : null;
  const scrim = phone ? <div class="sheet-scrim" data-sheet="scrim" data-snap={snap} aria-hidden="true" onClick={() => sheet.close('scrim')} /> : null;
  const phoneAttrs = phone
    ? {
        id: SHEET_ID,
        'data-sheet': 'root',
        'data-snap': snap,
        'data-kb': vp.kb > 0 ? '' : undefined,
        // closed: nothing in it is reachable (no Tab stop, nothing read); open: a modal dialog named by its title
        inert: snap === 'closed',
        role: open ? 'dialog' : undefined,
        'aria-modal': open ? 'true' : undefined,
        'aria-labelledby': open ? TITLE_ID : undefined,
        style: { '--sheet-h': `${snap === 'full' ? heights.full : heights.half}px`, '--sheet-half': `${heights.half}px`, '--kb': `${vp.kb}px`, '--vvh': `${vp.vvh}px` },
        onKeyDown: sheet.onKeyDown,
      }
    : { 'aria-label': P.explore.chatRegion };
  return (
    <>
      {scrim}
      <aside id={SHEET_ID} class={phone ? 'explore-chat explore-sheet' : 'explore-chat'} ref={rootRef} {...(phoneAttrs as Record<string, unknown>)}>
        {head}
        {children}
      </aside>
    </>
  );
}
