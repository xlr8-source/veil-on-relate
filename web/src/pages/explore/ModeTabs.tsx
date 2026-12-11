// The switch between the two ways to explore: a segmented pair of tabs (APG tabs pattern, automatic activation, because both panels are
// cheap and already mounted). Left and Right move focus and activate (they wrap), Home and End jump, Tab leaves the list. A click always
// asks for its tab, the open one too: the page uses that to open a collapsed panel.
import { useRef } from 'preact/hooks';
import { L } from '../shared/layoutStrings';
import type { ExploreMode } from './modes';

const ORDER: ExploreMode[] = ['ai', 'relate'];

export interface ModeTabsProps {
  /** The open mode; null while a question handed over is still being routed (FX0-T3): no tab is selected, the first keeps tabindex 0. */
  mode: ExploreMode | null;
  onChange(mode: ExploreMode): void;
  /** The ids that tie each tab to its panel. */
  ids: Record<ExploreMode, { tab: string; panel: string }>;
}

export function ModeTabs({ mode, onChange, ids }: ModeTabsProps) {
  const refs = useRef<Partial<Record<ExploreMode, HTMLButtonElement | null>>>({});
  const go = (m: ExploreMode) => {
    refs.current[m]?.focus();
    onChange(m);
  };
  const onKey = (from: ExploreMode, e: KeyboardEvent) => {
    const at = ORDER.indexOf(from);
    let next: ExploreMode | null = null;
    if (e.key === 'ArrowRight') next = ORDER[(at + 1) % ORDER.length]!;
    else if (e.key === 'ArrowLeft') next = ORDER[(at + ORDER.length - 1) % ORDER.length]!;
    else if (e.key === 'Home') next = ORDER[0]!;
    else if (e.key === 'End') next = ORDER[ORDER.length - 1]!;
    if (!next) return;
    e.preventDefault();
    go(next);
  };
  return (
    <div class="explore-tabs" role="tablist" aria-label={L.explore.tabsLabel} data-explore="tabs">
      {ORDER.map((m) => (
        <button
          key={m} type="button" role="tab" class="explore-tab" id={ids[m].tab} aria-selected={mode === m ? 'true' : 'false'}
          aria-controls={ids[m].panel} tabindex={(mode ?? ORDER[0]) === m ? 0 : -1} data-mode={m}
          ref={(el) => { refs.current[m] = el; }}
          onClick={() => onChange(m)} onKeyDown={(e) => onKey(m, e)}
        >
          {L.explore.tabs[m]}
        </button>
      ))}
    </div>
  );
}
