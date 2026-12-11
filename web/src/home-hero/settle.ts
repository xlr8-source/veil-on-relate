// Waiting for the page to settle: loaded, painted, idle. The live engine is fetched only then, so the first paint, the largest contentful
// paint and the ask field never wait for it.

export interface SettleEnv {
  /** Runs fn once the page has loaded (at once when it already has). Returns a cancel. */
  onLoad(fn: () => void): () => void;
  /** Runs fn after the next paint has been committed. */
  afterPaint(fn: () => void): () => void;
  /** Runs fn when the browser is idle. */
  idle(fn: () => void): () => void;
}

const IDLE_TIMEOUT_MS = 1500;
const IDLE_FALLBACK_MS = 200;

export const browserSettle: SettleEnv = {
  onLoad: (fn) => {
    if (document.readyState === 'complete') { fn(); return () => undefined; }
    const again = (): void => fn();
    window.addEventListener('load', again, { once: true });
    return () => window.removeEventListener('load', again);
  },
  // a frame has been produced, then one more turn of the event loop: the paint is on screen
  afterPaint: (fn) => {
    let turn = 0;
    const frame = requestAnimationFrame(() => { turn = window.setTimeout(fn, 0); });
    return () => { cancelAnimationFrame(frame); window.clearTimeout(turn); };
  },
  idle: (fn) => {
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(fn, { timeout: IDLE_TIMEOUT_MS });
      return () => cancelIdleCallback(id);
    }
    const id = window.setTimeout(fn, IDLE_FALLBACK_MS);
    return () => window.clearTimeout(id);
  },
};

/** Calls `fn` once, after load, a paint and an idle moment. Returns a cancel. */
export function whenSettled(fn: () => void, env: SettleEnv = browserSettle): () => void {
  let cancel: () => void = () => undefined;
  let done = false;
  cancel = env.onLoad(() => {
    cancel = env.afterPaint(() => {
      cancel = env.idle(() => {
        if (done) return;
        done = true;
        fn();
      });
    });
  });
  return () => { done = true; cancel(); };
}
