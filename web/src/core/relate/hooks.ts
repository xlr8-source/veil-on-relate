// Preact hooks over the shared tab runtime (RELATE-DESIGN sec 1.2). useRelateTab follows a dataset's runtime state; useRelateRunner is non-null
// only while it is ready; useRelateAutoStart starts it after the first paint, only where shouldAutoStart allows (Explore, Home in view; never with Save-Data
// or under 4 GB). None of them starts anything at import, and none of them closes the shared runtime when a page unmounts.
import { useEffect, useState } from 'preact/hooks';
import type { DatasetId } from '../../data/datasets';
import type { RelateRunner, TabRuntime, TabState } from './runner';
import { afterFirstPaint, autoStartEnv, shouldAutoStart, tabRuntime, type AutoStartEnv, type Scheduler } from './runtime';

export interface HookDeps { get(ds: DatasetId): TabRuntime; env(): AutoStartEnv; scheduler?: Scheduler }

export function makeHooks(deps: HookDeps) {
  function useRelateTab(ds: DatasetId): TabState {
    const rt = deps.get(ds);
    const [s, set] = useState<TabState>(() => rt.state());
    useEffect(() => {
      set(rt.state());
      return rt.subscribe(set);
    }, [rt]);
    return s;
  }
  function useRelateRunner(ds: DatasetId): RelateRunner | null {
    const s = useRelateTab(ds);
    return s.s === 'ready' ? deps.get(ds).runner() : null;
  }
  function useRelateAutoStart(route: string, ds: DatasetId): void {
    useEffect(() => {
      if (!shouldAutoStart(route, deps.env())) return undefined;
      return afterFirstPaint(() => deps.get(ds).start(), deps.scheduler);
    }, [route, ds]);
  }
  return { useRelateTab, useRelateRunner, useRelateAutoStart };
}

export const { useRelateTab, useRelateRunner, useRelateAutoStart } = makeHooks({ get: tabRuntime, env: () => autoStartEnv() });
