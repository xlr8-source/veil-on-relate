// The selected-company pane (stills round 4): the company's name (with a button that copies it, OWNER-1019), id and flag count, why each flag is on (a ui_text reason), and the mini graph of who controls it. "Open in Explore" is cut
// for the freeze (design 4.2: Explore has no focus seam), the mini graph is interactive in place. The graph is CompanyGraph (lane C), mounted through its stub here.
import type { JSX } from 'preact';
import type { CompanyGraph as CompanyGraphData } from '../../insights/companyGraph';
import { FLAG_ORDER, type FlagId, type InsightsModel, type QueueRow, type Read } from '../../insights/model';
import { W, fill } from './charts';
import type { Refs } from '../../contracts/ui';
import { CompanyGraph } from './CompanyGraph';
import { CopyName } from './CopyName';

/** The slots a reason needs, from the facts of the tile that holds the rule (the rule itself is the shaper's, never typed here). */
function reasonOf(flag: FlagId, model: InsightsModel): string | null {
  const t = model.tiles;
  const say = W.reasons[flag];
  switch (flag) {
    case 'chain': return fill(say, { min: t.chains?.facts.min });
    case 'address': return fill(say, { bucket: t.address?.bars.find((b) => b.flagged)?.key });
    case 'holding': return fill(say, { min: t.holdings?.facts.min });
    default: return say;
  }
}

export function CompanyPane({ model, row, graph, loop = null }: { model: InsightsModel; row: QueueRow | null; graph: Read<CompanyGraphData> | null; loop?: Refs | null }): JSX.Element {
  if (!row) return <aside class="ins-card ins-pane" data-pane=""><p class="ins-eyebrow">{W.pane.title}</p><p class="ins-state">{W.pane.none}</p></aside>;
  const flags = FLAG_ORDER.length;
  return (
    <aside class="ins-card ins-pane" data-pane="" aria-label={W.pane.title}>
      <p class="ins-eyebrow">{W.pane.title}</p>
      <div class="ins-pane-title"><h3>{row.name}</h3><CopyName key={row.id} name={row.name} /></div>
      <div class="ins-idline">
        <span class="ins-mono">{row.id}</span>
        <span class="ins-count">
          <span class="ins-pips" aria-hidden="true">{FLAG_ORDER.map((f, i) => <i key={f} class={i < row.flags.length ? 'on' : ''} />)}</span>
          <span>{fill(W.pane.count, { count: row.flags.length, flags })}</span>
        </span>
      </div>
      <ul class="ins-why">
        {row.flags.map((f) => <li key={f}><b>{W.flags[f]}</b><span>{reasonOf(f, model)}</span></li>)}
      </ul>
      <div class="ins-mini">
        <div class="ins-chart-title"><span>{W.pane.graph}</span></div>
        <CompanyGraph graph={graph} selected={row.id} name={row.name} loop={loop} />
      </div>
    </aside>
  );
}
