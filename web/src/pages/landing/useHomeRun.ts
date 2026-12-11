// R1 S6: Home runs the worked example live on Relate in the tab (the same owners query `make verify` runs), and so warms Relate for Explore
// (same document: the runtime and the graph projection are shared). Relate starts only once the example is in view, through the shared
// auto-start rules (never with Save-Data or under 4 GB). The query runs once, only on the store Home's Health names (its sha), and only while
// the example is in view. Truth (R4, owner #870): 'live' only after Relate really ran it here, with its own engine ms; everything else says
// recorded (or starting, while Relate starts).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Health } from '../../backend/types';
import { useRelateAutoStart, useRelateTab } from '../../core/relate';
import { DEMO_EXAMPLE } from '../explore/demoExample';
import { runDemoExample } from '../explore/runExample';
import { useStoreCounts } from '../explore/useStoreCounts';

export type HomeRun = { kind: 'recorded' } | { kind: 'starting' }
  | { kind: 'live'; ms: number; rows: number; counts: { companies: number; links: number } | null } | { kind: 'unavailable' };

export function useHomeRun(inView: boolean, health: Health | null): HomeRun {
  useRelateAutoStart(inView ? 'landing' : 'off', 'demo');
  const state = useRelateTab('demo');
  const counts = useStoreCounts(state);
  const sha = health?.store.sha ?? null;
  const onStore = sha !== null && state.s === 'ready' && state.store.dataset === 'demo' && state.store.manifest_sha256 === sha;
  const [got, setGot] = useState<{ sha: string; run: { ms: number; rows: number } | null } | null>(null);
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!inView || !onStore || sha === null || asked.current === sha) return;
    asked.current = sha; // once per store: a later render, a re-ready or a scroll back never runs it again
    runDemoExample(DEMO_EXAMPLE, sha).then(
      (r) => setGot({ sha, run: r ? { ms: r.relate.ms, rows: r.rows } : null }),
      () => setGot({ sha, run: null }),
    );
  }, [inView, onStore, sha]);

  if (sha === null) return { kind: 'recorded' };
  if (got?.sha === sha) return got.run ? { kind: 'live', ...got.run, counts: counts ? { companies: counts.companies, links: counts.links } : null } : { kind: 'unavailable' };
  if (state.s === 'failed') return { kind: 'unavailable' };
  if (state.s === 'loading' || state.s === 'restarting') return { kind: 'starting' };
  return onStore && inView ? { kind: 'starting' } : { kind: 'recorded' };
}
