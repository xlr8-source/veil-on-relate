// Waiting for the observed Explore tab runtime. Kept out of backend/hosted.ts so that page code can wait on the tab without importing the
// hosted door (which holds the door turn URL, in the hosted chunk only).
import type { TabRuntime, TabState } from '../core/relate';

export const TAB_SETTLE_MS = 10_000;

export const starting = (s: TabState): boolean => s.s === 'off' || s.s === 'loading' || s.s === 'restarting';

/** Wait for the observed runtime to become ready or failed, without starting it; null means startup stopped making progress for the wait window. */
export function waitForTab(tab: TabRuntime, ms = TAB_SETTLE_MS): Promise<TabState | null> {
  const now = tab.state();
  if (!starting(now)) return Promise.resolve(now);
  return new Promise((resolve) => {
    let done = false;
    let off = () => {};
    let timer: ReturnType<typeof setTimeout>;
    const finish = (state: TabState | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      off();
      resolve(state);
    };
    timer = setTimeout(() => finish(null), ms);
    let previous = now;
    const observe = (state: TabState) => {
      if (!starting(state)) { finish(state); return; }
      if (state.s === 'loading' && (previous.s !== 'loading' || state.phase !== previous.phase || state.done > previous.done)) {
        clearTimeout(timer);
        timer = setTimeout(() => finish(null), ms);
      }
      previous = state;
    };
    off = tab.subscribe(observe);
    if (done) off(); // A runtime may notify synchronously on subscribe.
    else observe(tab.state());
  });
}
