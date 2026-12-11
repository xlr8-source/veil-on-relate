import type { ReplayIndexItem } from '../../backend/types';
import { tabRuntime, type TabRuntime } from '../../core/relate';
import { DEMO_EXAMPLE, DEMO_OWNERS, demoExamplePayload } from './demoExample';
import { readTabProjection } from '../../graph/tabData';
import { ranByLine } from '../../relate/strings';
import { waitForTab } from '../../relate/tabWait';

/** A click can start Relate on a browser that declined auto-start. Only an unavailable store uses the capture. */
export async function runDemoExample(example: ReplayIndexItem, sha: string, tab: TabRuntime = tabRuntime('demo')) {
  if (example.id !== DEMO_EXAMPLE.id) return undefined;
  if (tab.state().s === 'off') tab.start();
  if (tab.state().s === 'off') return null;
  const state = await waitForTab(tab);
  if (state?.s !== 'ready' || state.store.manifest_sha256 !== sha || state.store.dataset !== tab.dataset) return null;

  const [result, graph] = await Promise.all([
    tab.fixed({ source: 'template', ...DEMO_OWNERS }, {}),
    readTabProjection(tab, state.store),
  ]);
  if (result.truncated) throw new Error('The worked example query was truncated.');
  return { ui: demoExamplePayload(graph, result.rows), relate: { ms: result.ms, label: ranByLine('relate_tab', result.ms) ?? undefined }, rows: result.rows.length };
}
