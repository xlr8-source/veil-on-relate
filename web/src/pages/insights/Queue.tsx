// "Which companies first?" (stills round 4): the ranked list of the file's companies. One row per company, its flag chips (a dashed chip is a weak signal) and its count of the nine flags,
// never a risk score. Filter chips narrow it by flag; the first row is selected until another is picked. OWNER-963 (owner #963): it lists ALL the companies of the loaded file, as its
// heading says: the flagged ones first, then the rest by ID, every one a row (it used to hold the flagged companies only, ten at 1440 and six at 390). The rows scroll in one box under
// a header that stays, so a file of thousands of companies is one card, not a page. A list the model does not hold says why in a state word.
import type { JSX } from 'preact';
import { QUEUE_READS } from '../../insights/flags';
import { FLAG_ORDER, WEAK_FLAGS, type FlagId, type InsightsModel, type QueueRow } from '../../insights/model';
import { StateBody, W, fill, num, type ReadMap } from './charts';

export type Filter = FlagId | 'all';
type Queue = NonNullable<InsightsModel['queue']>;

/** The rows a filter keeps: every company of the file (all), or the flagged ones that carry the flag, most flags first as the model sorts them. */
export const rowsFor = (queue: Queue, filter: Filter): QueueRow[] => (filter === 'all' ? queue.all : queue.rows.filter((r) => r.flags.includes(filter)));

function Pips({ count }: { count: number }): JSX.Element {
  return <span class="ins-pips" aria-hidden="true">{FLAG_ORDER.map((f, i) => <i key={f} class={i < count ? 'on' : ''} />)}</span>;
}

export function Queue({ model, reads, filter, onFilter, selected, onSelect, onRetry }: {
  model: InsightsModel; reads: ReadMap; filter: Filter; onFilter: (f: Filter) => void; selected: string | null; onSelect: (id: string) => void; onRetry?: (id: string) => void;
}): JSX.Element {
  const queue = model.queue;
  if (!queue) return <div class="ins-card ins-list"><StateBody reads={QUEUE_READS.map((id) => reads[id])} onRetry={onRetry} className="ins-list-empty" /></div>;
  const rows = rowsFor(queue, filter);
  const flags = FLAG_ORDER.length;
  const chip = (f: Filter, label: string, count: number) => (
    <button key={f} type="button" class="ins-filter" data-filter={f} aria-pressed={filter === f} onClick={() => onFilter(f)}><span>{label}</span> <b>{num(count)}</b></button>
  );
  return (
    <div class="ins-card ins-list">
      <div class="ins-filters" role="group" aria-label={W.queue.filters}>
        {chip('all', W.queue.all, queue.all.length)}
        {FLAG_ORDER.map((f) => chip(f, W.flags[f], queue.byFlag[f]))}
      </div>
      <div class="ins-rows" role="table" aria-label={W.queue.title} aria-rowcount={rows.length + 1} tabindex={0}>
        <div class="ins-row head" role="row">
          <span role="columnheader">{W.queue.rank}</span><span role="columnheader">{W.queue.company}</span><span role="columnheader">{W.queue.flags}</span>
          <span role="columnheader" style={{ textAlign: 'right' }}>{W.queue.count_head}</span>
        </div>
        {rows.map((r, i) => (
          <div key={r.id} class="ins-row" role="row" aria-rowindex={i + 2} data-row={r.id} aria-selected={selected === r.id}>
            <span class="ins-rank" role="cell">{r.rank}</span>
            <span role="cell" class="ins-co-cell" style={{ minWidth: 0 }}>
              <button type="button" class="ins-co" onClick={() => onSelect(r.id)}><b>{r.name}</b><span class="ins-mono">{r.id}</span></button>
            </span>
            <span class="ins-chips" role="cell">
              {r.flags.length === 0 ? <span class="ins-none">{W.queue.none}</span> : r.flags.map((f) => <span key={f} class="ins-chip" {...(WEAK_FLAGS.has(f) ? { 'data-weak': '' } : {})}>{W.flags[f]}</span>)}
            </span>
            <span class="ins-count" role="cell"><Pips count={r.flags.length} /><span>{fill(W.queue.count, { count: r.flags.length, flags })}</span></span>
          </div>
        ))}
      </div>
      {rows.length === 0 ? <p class="ins-list-empty">{W.queue.empty}</p> : null}
      <div class="ins-list-foot">
        <span>{fill(W.queue.showing, { shown: num(rows.length), total: num(queue.all.length) })} {fill(W.queue.order, { max: queue.max, flags })}</span>
        <span class="key"><span class="ins-chip" data-weak="">{W.queue.weak_key}</span>{W.queue.weak_key_text}</span>
      </div>
    </div>
  );
}
