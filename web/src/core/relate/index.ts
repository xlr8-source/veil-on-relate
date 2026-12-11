// The public face of the tab runtime (design note S2-wiring-design sec 2.1 and 6.1; RELATE-DESIGN sec 1.3). Page code imports from here only.
// R1 W3 fills the bodies: tabRuntime, fixedText, shouldAutoStart and the hooks. W5a fills useLiveRun and LIVE_OK. R2 W5b flipped RELATE_TAB_WIRED,
// with its proofs (index.test.ts "the flip"): "Relate ran it in your tab" now comes from the tab engine (relate/tabEngine.ts), and only from a run
// on a ready runtime holding the page's own snapshot (relate/engine.ts engineFor). Nothing here opens a door itself (index.test.ts scans it): the runtime
// reaches the worker only through the one lazy import in runtime.ts, and only when a page part calls start().
import type { DatasetId } from '../../data/datasets';
import type { QueryId, RelateRun } from '../../analytics/types';

import { autoStartEnv, shouldAutoStart, type AutoStartEnv } from './runtime';

export { tabRuntime, shouldAutoStart, loadedRuntime, setLoadedRuntime } from './runtime';
export { fixedText } from './fixed';
export { useRelateTab, useRelateRunner, useRelateAutoStart } from './hooks';
export { RelateTabError } from './runner';
export type { FixedRef, RelateRunner, RunResult, TabRuntime, TabState } from './runner';

/** W0 stub: returns the run unchanged, so the pages can merge before the live path exists. W5a implements it. */
export function useLiveRun(run: RelateRun, _ds: DatasetId): RelateRun {
  return run;
}
/** W0: empty. W5a fills it with the query names that may run live. */
export const LIVE_OK: ReadonlySet<QueryId> = new Set<QueryId>();
/** R2 W5b: true, with its proofs (index.test.ts "the flip"). The Without AI questions run on Relate in the tab when it is ready (engineFor). */
export const RELATE_TAB_WIRED: boolean = true;

/**
 * Explore's auto-start will start Relate on this route in this browser: shouldAutoStart allows it (no Save-Data, 4 GB or more or not said)
 * and the browser has a module Worker and WebAssembly (without them start() fails `unsupported` at once). The header's starting row needs
 * this before the start happens (pages/explore/modeHead.ts tabHead), so it is never shown where Relate cannot start.
 */
export function autoStartsHere(route: string, env: AutoStartEnv = autoStartEnv(), g: { Worker?: unknown; WebAssembly?: unknown } = globalThis): boolean {
  return shouldAutoStart(route, env) && typeof g.Worker === 'function' && typeof g.WebAssembly === 'object' && g.WebAssembly !== null;
}
