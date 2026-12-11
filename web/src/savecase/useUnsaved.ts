// OWNER-1025 (owner #1025): Explore's unsaved-work guard (unsaved.ts holds the rules). While the page holds work no case holds, the browser's leave dialog is armed and the work is kept in
// sessionStorage; after a reload that found such a record, `bar` is it, and Restore, Save as case and Discard answer it. It checks again whenever a page part publishes or a case is saved,
// opened or cleared (bridge), and once more at the moment of leaving, so it never relies on a flag set earlier.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ExploreMode } from '../pages/explore/modes';
import { caseBridge, type LiveSubject } from './bridge';
import { readCaseParam } from './schema';
import { storeNow } from './SaveCase';
import { armLeave, holds, keepUnsaved, readUnsaved, restoreUnsaved, unsavedNow, writeUnsaved, type Unsaved } from './unsaved';

export interface UnsavedGuard {
  /** True while the browser's leave dialog is armed (there is unsaved work on the page). */
  armed: boolean;
  /** The record a reload found, for the store on screen; null when there is none or it was answered. */
  bar: Unsaved | null;
  restore(): void;
  saveAs(): void;
  discard(): void;
}

const hashNow = (): string => (typeof window === 'undefined' ? '' : window.location?.hash ?? '');

export function useUnsaved({ mode, source, openPanel }: { mode: ExploreMode | null; source: string; openPanel(m: ExploreMode): void }): UnsavedGuard {
  const here = storeNow(source);
  const [pending, setPending] = useState<Unsaved | null>(() => { const u = readUnsaved(); return u && u.d === here ? u : null; }); // a record for another store (an upload does not survive a reload) is not on offer, so it blocks nothing
  const [armed, setArmed] = useState(false);
  const live = useRef({ mode, source, pending });
  live.current = { mode, source, pending };
  const arm = useRef({ armed: false, kept: false });
  // Preact runs a passive effect's cleanup after the next paint, so for a moment after the page is left in the app the leave handler would still be on the window: this flag goes at once
  const onPage = useRef(true);
  useLayoutEffect(() => { onPage.current = true; return () => { onPage.current = false; }; }, []);

  // The report publishes its company only while Trace is the open tab, so a company the reader opened and then left by switching to Ask is remembered here with its store, until Trace is open with no company
  const carried = useRef<{ d: string; s: LiveSubject } | null>(null);

  /** The unsaved work now: what the open mode and the store on screen say, against Saved cases and the case in the address. */
  const check = (): Unsaved | null => {
    const d = storeNow(live.current.source);
    const shown = caseBridge.liveSubject();
    if (shown) carried.current = { d, s: shown };
    else if (live.current.mode === 'relate') carried.current = null;
    return unsavedNow(live.current.mode, d, readCaseParam(hashNow()), carried.current?.d === d ? carried.current.s : null); // a company of another store is not work on this one
  };

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const evaluate = () => {
      timer = undefined;
      if (!alive || !onPage.current) return; // after the page is left its parts withdraw what they published (their cleanups run before this hook's own): that is not the work being saved
      const work = check();
      if (arm.current.armed !== (work !== null)) { arm.current.armed = work !== null; setArmed(work !== null); }
      // A record a reload offered stays until it is answered: new work neither replaces it nor removes it.
      if (!live.current.pending) {
        if (work && holds(work)) { writeUnsaved(work); arm.current.kept = true; }
        else if (!work && arm.current.kept) { writeUnsaved(null); arm.current.kept = false; }
      }
    };
    const soon = () => { if (alive && timer === undefined) timer = setTimeout(evaluate, 0); };
    const stops = [caseBridge.onLive(soon), caseBridge.subscribe(soon)];
    return () => { alive = false; if (timer !== undefined) clearTimeout(timer); for (const stop of stops) stop(); };
  }, []);

  useEffect(() => {
    if (!armed || typeof window === 'undefined') return;
    return armLeave(window, () => onPage.current && check() !== null, () => {
      const work = onPage.current ? check() : null;
      if (work && holds(work) && !live.current.pending) writeUnsaved(work);
    });
  }, [armed]);

  const bar = pending && pending.d === here ? pending : null;
  return {
    armed,
    bar,
    restore() {
      if (!bar) return;
      openPanel(bar.mode);
      restoreUnsaved(bar);
      setPending(null); // the record stays in the tab until the restored work is kept again, so a reload in between loses nothing
    },
    saveAs() {
      if (!bar) return;
      keepUnsaved(bar);
      writeUnsaved(null);
      setPending(null);
    },
    discard() {
      writeUnsaved(null);
      setPending(null);
    },
  };
}
