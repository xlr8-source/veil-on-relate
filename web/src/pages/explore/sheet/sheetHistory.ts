// The phone sheet and the back button. Opening adds one history entry with the SAME address (so no hashchange, and the hash router never
// remounts the page); the system back then closes the sheet instead of leaving Explore. Closing any other way (X, Esc, scrim, swipe) walks
// that entry back once, and the popstate that causes is ignored. While the entry is open the address must not be written (a replaceState
// on it would make its URL differ from the entry below, so going back would change the hash and the router would reset the mode): the page
// holds any address write until `onSettled`, which fires when the entry is gone.

export const MARKER = 'veilSheet';

interface HistoryLike {
  state: unknown;
  pushState(state: unknown, title: string, url: string): void;
  replaceState(state: unknown, title: string, url: string): void;
  back(): void;
}
export interface HistoryWin {
  history: HistoryLike;
  location: { href: string };
  addEventListener(type: 'popstate', fn: () => void): void;
  removeEventListener(type: 'popstate', fn: () => void): void;
}

export interface SheetHistory {
  isOpen(): boolean;
  /** Add the entry (once). */
  open(): void;
  /** A close that is not the back button: take the entry off with one back(), and ignore the popstate it causes. */
  release(): void;
  /** Forget the entry without touching history (the page left the phone layout). */
  forget(): void;
  /** On mount: a marker left in history.state by an earlier visit is removed in place. */
  cleanStale(): void;
  dispose(): void;
}

const hasMarker = (state: unknown): boolean => typeof state === 'object' && state !== null && MARKER in (state as Record<string, unknown>);

/**
 * `onBack` is called when the system back (a popstate) closes an open sheet. `onSettled` is called once the entry is gone, however it went
 * (after onBack, after the popstate our own back() causes, or at forget): from then on the address may be written again.
 */
export function createSheetHistory(win: HistoryWin, onBack: () => void, onSettled: () => void = () => {}): SheetHistory {
  let open = false;
  let ignoreNext = false;
  const onPop = () => {
    if (ignoreNext) { ignoreNext = false; onSettled(); return; }
    if (!open) return;
    open = false;
    onBack();
    onSettled();
  };
  win.addEventListener('popstate', onPop);
  return {
    isOpen: () => open,
    open() {
      if (open) return;
      ignoreNext = false;
      open = true;
      win.history.pushState({ [MARKER]: 1 }, '', win.location.href);
    },
    release() {
      if (!open) return;
      open = false;
      ignoreNext = true;
      win.history.back();
    },
    forget() {
      if (!open) return;
      open = false;
      onSettled();
    },
    cleanStale() {
      if (hasMarker(win.history.state)) win.history.replaceState(null, '', win.location.href);
    },
    dispose() { win.removeEventListener('popstate', onPop); },
  };
}
