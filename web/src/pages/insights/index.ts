// Insights (route #/insights): the door of the page (INSIGHTS-V2-BUILD-DESIGN sec 3). The page never picks or names a database: it asks the door, with the same rows Explore uses
// (pages/explore/modeHead.ts tabHead). Site build: Relate in this tab on the read-only store (insights/run.ts tabRead refuses any other). This file is the one Insights file that starts
// Relate (useRelateAutoStart after the first paint, with the Explore rules: never with Save-Data or under 4 GB), and the Start button of a declined or failed start; the bundle gate
// (scripts/check-bundle.mjs, D-42) allows a start here and in no other Insights file, and still keeps the runtime out of the landing. Local app: the database the app was started on.
// Everything a person sees is in Insights.tsx; this file only says which read answers.
import { h, type ComponentChildren } from 'preact';
import { useCallback, useMemo } from 'preact/hooks';
import { useBackend } from '../../app/context';
import { useByod } from '../../byod/loaded';
import { TARGET } from '../../app/target';
import { RELATE_TAB_WIRED, autoStartsHere, tabRuntime, useRelateAutoStart, useRelateTab, type TabRuntime } from '../../core/relate';
import { localRead, tabRead } from '../../insights/run';
import { sameStore } from '../../relate/engine';
import { localFixedRead } from '../../relate/wholeTab';
import { tabHead } from '../explore/modeHead';
import { useHealthState } from '../shared/demo';
import { InsightsView } from './Insights';
import { insightsDoor } from './useInsights';

export interface InsightsProps { footer?: ComponentChildren }

/** The Start / Retry button: Relate starts from off or failed; a store that is no longer the page's copy is closed first, so the start is a new one. */
async function startRelate(): Promise<void> {
  const rt = tabRuntime('demo');
  if (rt.state().s === 'ready') await rt.close();
  rt.start();
}

/**
 * While a visitor's file is open (17c, uploaded on Explore or on this page) the file's runtime answers tabRuntime('demo') on every page, but this page's Health is the demo's: it
 * would sit on a stale store, and its Start button would close and restart the file's runtime. So the page does not use the demo's door then: it reads the file's own runtime
 * (the store is read-only by construction, tabRead refuses any other), never starts or closes it, and never falls back to the demo's recorded rows (#956).
 */
export function Insights({ footer }: InsightsProps): ComponentChildren {
  const { loaded } = useByod();
  return loaded ? h(LoadedInsights, { footer, runtime: loaded.runtime, key: loaded.descriptor.pack.raw_sha256 }) : h(DemoInsights, { footer });
}

function LoadedInsights({ footer, runtime }: InsightsProps & { runtime: TabRuntime }): ComponentChildren {
  const read = useMemo(() => tabRead(runtime), [runtime]);
  return h(InsightsView, { footer, door: { kind: 'live', read }, label: 'file' });
}

function DemoInsights({ footer }: InsightsProps): ComponentChildren {
  const backend = useBackend();
  const { health, settled } = useHealthState(backend);
  const isLocal = health?.door === 'local';
  const route = TARGET === 'site' ? 'insights' : 'local';   // the local app runs Relate itself: shouldAutoStart refuses 'local', so no tab start there
  useRelateAutoStart(route, 'demo');
  const state = useRelateTab('demo');
  const allowed = autoStartsHere(route);
  const tab = tabHead({
    wired: RELATE_TAB_WIRED && TARGET === 'site', door: health?.door, pending: !settled, allowed, state, waited: false,
    sameStore: !!health && state.s === 'ready' && sameStore(health, state.store, 'demo'),
  });
  // Save-Data or memory alone kept the auto-start away (the same check as Explore's declined phase): the visitor may start it
  const declined = !allowed && autoStartsHere(route, { saveData: false, deviceMemory: null });
  const local = useMemo(() => (isLocal ? localRead(localFixedRead(backend)) : null), [isLocal, backend]);
  const live = useMemo(() => tabRead(tabRuntime('demo')), []);
  const onStart = useCallback(() => { void startRelate(); }, []);
  // The local door reads whatever database the app was started on, which this page cannot tell from the shipped demo: it gets the neutral line.
  return h(InsightsView, { footer, door: insightsDoor({ local, tab, state, live: () => live, declined, known: settled }), label: isLocal ? 'loaded' : 'demo', onStart: isLocal ? undefined : onStart });
}
