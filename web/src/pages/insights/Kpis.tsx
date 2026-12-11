// The headline row (stills round 4): six equal cells on one surface, each a number with its base rate. A cell is drawn from the model's Kpi; one the model does not hold says why in a
// state word. The "of N companies" is the Kpi's own `of`, and the detail line is a ui_text template filled from the Kpi's `detail` (and, for the address cell, the crowded bucket the
// address tile names), a line whose slot the model does not fill is left out.
import type { JSX } from 'preact';
import { QUEUE_READS } from '../../insights/flags';
import type { InsightsModel, Kpi } from '../../insights/model';
import type { InsightQuery } from '../../insights/queries';
import { StateBody, W, fill, num, pct, type ReadMap } from './charts';
import { Icon, type IconName } from './icons';

export const KPI_ORDER: readonly Kpi['id'][] = ['flagged', 'loops', 'offshore', 'no_controller', 'address', 'phoenix'];
type KpiRead = InsightQuery | 'counts_nodes' | 'counts_rels';
/** The reads each cell waits for: the base counts, and its own (the flagged count is the union of every cohort). */
export const KPI_READS: Record<Kpi['id'], readonly KpiRead[]> = {
  flagged: ['counts_nodes', 'counts_rels', ...QUEUE_READS],
  loops: ['counts_nodes', 'counts_rels', 'insight_loops'],
  offshore: ['counts_nodes', 'counts_rels', 'insight_offshore'],
  no_controller: ['counts_nodes', 'counts_rels', 'insight_gaps'],
  address: ['counts_nodes', 'counts_rels', 'insight_address'],
  phoenix: ['counts_nodes', 'counts_rels', 'insight_groups'],
};
const ICON: Record<Kpi['id'], IconName> = { flagged: 'flag', loops: 'loops', offshore: 'offshore', no_controller: 'nocontrol', address: 'address', phoenix: 'phoenix' };

function detailOf(k: Kpi, model: InsightsModel): string | null {
  const d = k.detail;
  const t = W.kpi[k.id].detail;
  switch (k.id) {
    case 'flagged': return fill(t, { flags: d.flags });
    case 'loops': return fill(t, { companies: d.companies });
    case 'offshore': return fill(t, { controllers: d.controllers });
    case 'no_controller': return fill(t, { unidentified: d.unidentified });
    case 'address': return fill(t, { bucket: model.tiles.address?.bars.find((b) => b.flagged)?.key });
    case 'phoenix': return fill(t, { companies: d.companies, mixed: k.value, groups: d.groups });
  }
}

export function Kpis({ model, reads, onRetry }: { model: InsightsModel; reads: ReadMap; onRetry?: (id: string) => void }): JSX.Element {
  return (
    <div class="ins-card ins-kpis" role="group" aria-label={W.kpi.label}>
      {KPI_ORDER.map((id) => {
        const k = model.kpis[id];
        return (
          <div key={id} class="ins-kpi" data-kpi={id}>
            <div class="ins-kpi-name"><span class="ins-ico-wrap" aria-hidden="true"><Icon name={ICON[id]} size={16} /></span><span>{W.kpi[id].name}</span></div>
            {k ? (
              <>
                <div class="ins-kpi-num">{num(k.value)}</div>
                {k.of > 0 ? <div class="ins-kpi-base">{fill(W.kpi.of_all, { percent: pct(k.part, k.of), total: num(k.of) })}</div> : null}
                <div class="ins-kpi-sub">{detailOf(k, model)}</div>
              </>
            ) : <StateBody reads={KPI_READS[id].map((r) => reads[r])} onRetry={onRetry} />}
          </div>
        );
      })}
    </div>
  );
}
