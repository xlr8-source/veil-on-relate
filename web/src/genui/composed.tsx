// The one renderer of a bound view (AI-BRAIN-DESIGN sec 2.6, D-31 "never raw HTML"): lead, more, blocks, footer. Every string is a Preact text node,
// so a company named `<script>` is drawn as text. There is no field here that takes markup. Tokens only (genui.css), light and dark.
import type { BoundBlock, BoundView } from '../agent/viewParts';
import { BarsView, FactsView, FlagsView, NextView } from './cardParts';
import { GraphTarget, List } from './cardRows';
import { ChainCardView } from './chainCard';

export { GraphTarget, List };

type Stat = Extract<BoundBlock, { k: 'stat' }>;

function StatTile({ b, scope = true }: { b: Stat; scope?: boolean }) {
  return <div class="gu-cv-stat"><p class="gu-cv-number">{b.text}</p><p class="gu-cv-label">{b.label}</p>{scope && b.scope ? <p class="gu-cv-scope">{b.scope}</p> : null}</div>;
}

function Block({ b }: { b: BoundBlock }) {
  switch (b.k) {
    case 'heading': return <h3 class="gu-cv-heading type-title">{b.text}</h3>;
    case 'stat': return <StatTile b={b} />;
    case 'ranked': return <div class="gu-cv-block"><List rows={b.rows} />{b.note ? <p class="gu-cv-note">{b.note}</p> : null}</div>;
    case 'table': {
      // more than 2 columns stack into label and value rows in a narrow card: roles keep the table meaning, data-label names each cell's column
      const wide = b.cols.length > 2;
      const role = <R extends 'table' | 'rowgroup' | 'row' | 'columnheader' | 'cell'>(r: R): R | undefined => (wide ? r : undefined);
      return (
        <div class="gu-cv-block">
          <div class="gu-cv-scroll">
            <table class={wide ? 'gu-cv-table is-wide' : 'gu-cv-table'} role={role('table')}>
              <thead role={role('rowgroup')}><tr role={role('row')}>{b.cols.map((c, i) => <th key={i} scope="col" role={role('columnheader')}>{c}</th>)}</tr></thead>
              <tbody role={role('rowgroup')}>
                {b.rows.map((r, i) => (
                  <tr key={i} role={role('row')}>
                    {r.cells.map((c, j) => {
                      const label = wide ? b.cols[j] : undefined;
                      if (typeof c === 'string') return <td key={j} role={role('cell')} data-label={label}>{c}</td>;
                      const lit = { nodes: [...new Set([...(r.lit?.nodes ?? []), c.node])], edges: r.lit?.edges ?? [] };
                      return <td key={j} role={role('cell')} data-label={label}><GraphTarget id={c.node} lit={lit} className="gu-row-hit">{c.text}</GraphTarget></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {b.note ? <p class="gu-cv-note">{b.note}</p> : null}
        </div>
      );
    }
    case 'chain': return <div class="gu-cv-block"><ChainCardView c={b.chain} index={0} /></div>;
    case 'section': return <h4 class="gu-cv-group-title">{b.title}</h4>;
    case 'groups':
      return (
        <div class="gu-cv-block">
          {b.groups.map((g, i) => <section key={i} class="gu-cv-group"><h4 class="gu-cv-group-title">{g.title}</h4><List rows={g.rows} /></section>)}
        </div>
      );
    case 'facts': return <FactsView b={b} />;
    case 'flags': return <FlagsView b={b} />;
    case 'next': return <NextView b={b} />;
    case 'bars': return <BarsView b={b} />;
    default: return null;
  }
}

/** What the view draws: a loose block, a run of tiles, or a section holding its own parts (`n` is its station number, or null). */
type Part = { t: 'block'; b: BoundBlock } | { t: 'tiles'; stats: Stat[] } | { t: 'sec'; title: string; n: string | null; body: Part[] };

/** Runs of 2 or more adjacent stats become one tile row; a lone stat stays a block. */
function tiled(blocks: BoundBlock[]): Part[] {
  const out: Part[] = [];
  for (let i = 0; i < blocks.length;) {
    let j = i;
    while (blocks[j]?.k === 'stat') j++;
    if (j - i >= 2) { out.push({ t: 'tiles', stats: blocks.slice(i, j) as Stat[] }); i = j; } else { out.push({ t: 'block', b: blocks[i]! }); i++; }
  }
  return out;
}

/**
 * A `section` block opens a section that holds the blocks after it, up to the next section or the next questions (which stand on their own at the
 * end). A section with nothing under it is not drawn. Blocks before the first section stay loose. Sections are numbered 01, 02 ... only when a card
 * draws two or more of them.
 */
function parts(blocks: BoundBlock[]): Part[] {
  const out: Part[] = [];
  let loose: BoundBlock[] = [];
  let sec: { title: string; items: BoundBlock[] } | null = null;
  const end = (s: { title: string; items: BoundBlock[] } | null) => { if (s && s.items.length > 0) out.push({ t: 'sec', title: s.title, n: null, body: tiled(s.items) }); };
  for (const b of blocks) {
    if (b.k === 'section') { end(sec); out.push(...tiled(loose)); loose = []; sec = { title: b.title, items: [] }; }
    else if (b.k === 'next') { end(sec); sec = null; loose.push(b); }
    else if (sec) sec.items.push(b);
    else loose.push(b);
  }
  end(sec);
  out.push(...tiled(loose));
  const secs = out.filter((p): p is Extract<Part, { t: 'sec' }> => p.t === 'sec');
  if (secs.length >= 2) secs.forEach((p, i) => { p.n = String(i + 1).padStart(2, '0'); });
  return out;
}

function PartView({ p }: { p: Part }) {
  if (p.t === 'block') return <Block b={p.b} />;
  if (p.t === 'tiles') {
    const shared = p.stats[0]!.scope !== '' && p.stats.every((s) => s.scope === p.stats[0]!.scope);
    return (
      <>
        <div class="gu-cv-tiles">{p.stats.map((s, i) => <StatTile key={i} b={s} scope={!shared} />)}</div>
        {shared ? <p class="gu-cv-scope">{p.stats[0]!.scope}</p> : null}
      </>
    );
  }
  return (
    <section class="gu-cv-sec" aria-label={p.title}>
      <h4 class="gu-cv-group-title">{p.n ? <span class="gu-cv-station" aria-hidden="true">{p.n}</span> : null}{p.title}</h4>
      {p.body.map((q, i) => <PartView key={i} p={q} />)}
    </section>
  );
}

/** A bound view: the finding first, one more sentence at most, the blocks, then one quiet line saying who ran it. */
export function ComposedView({ view }: { view: BoundView }) {
  return (
    <section class="gu-cv" data-genui="composed" aria-label="Answer" lang={view.lang}>
      <p class="gu-cv-lead type-body-strong">{view.lead}</p>
      {view.more ? <p class="gu-cv-more">{view.more}</p> : null}
      {parts(view.blocks).map((p, i) => <PartView key={i} p={p} />)}
      {view.footer ? <p class="gu-cv-footer">{view.footer}</p> : null}
    </section>
  );
}
