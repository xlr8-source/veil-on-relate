// 16d + R1 S2: what the open store holds, read from the Relate store in this tab: the count chips (per label) and the store line (companies,
// control links, Relate's engine ms). One counts_nodes and one counts_rels helper run per ready store (its dataset and manifest name it), on the
// background lane like the page's other reads nobody asked for. While Relate is not ready, or either read errs or comes back cut short
// (truncated), there is nothing (null): the page keeps its snapshot words, no zero, no message. It never starts Relate.
import { useEffect, useState } from 'preact/hooks';
import { tabRuntime, type TabState } from '../../core/relate';
import { COUNTS_HELPER, chipsFromRows, type CountChip } from './labelCounts';

export interface StoreCounts {
  chips: CountChip[];
  companies: number;
  /** CONTROLS links. */
  links: number;
  /** Relate's engine ms for both reads, summed. */
  ms: number;
}

const controls = (rows: readonly { t?: unknown; k?: unknown }[]): number =>
  rows.reduce((sum, r) => sum + (r.t === 'CONTROLS' && typeof r.k === 'number' && Number.isInteger(r.k) && r.k >= 0 ? r.k : 0), 0);

export function useStoreCounts(state: TabState): StoreCounts | null {
  const [got, setGot] = useState<{ key: string; counts: StoreCounts | null } | null>(null);
  const key = state.s === 'ready' ? `${state.store.dataset}:${state.store.manifest_sha256}` : null;
  useEffect(() => {
    if (key === null) { setGot(null); return undefined; }
    let live = true;
    const rt = tabRuntime('demo');
    Promise.all([
      rt.fixed({ source: 'helper', id: COUNTS_HELPER }, {}, { lane: 'background' }),
      rt.fixed({ source: 'helper', id: 'counts_rels' }, {}, { lane: 'background' }),
    ]).then(
      ([nodes, rels]) => {
        if (!live) return;
        if (nodes.truncated || rels.truncated) { setGot({ key, counts: null }); return; }
        const chips = chipsFromRows(nodes.rows);
        setGot({ key, counts: { chips, companies: chips.find((c) => c.label === 'Company')?.count ?? 0, links: controls(rels.rows), ms: nodes.ms + rels.ms } });
      },
      () => { if (live) setGot({ key, counts: null }); },
    );
    return () => { live = false; };
  }, [key]);
  return got?.key === key ? got.counts : null; // only the figures of the store that is ready now: never the last store's for a frame
}
