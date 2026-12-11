// The dossier frame of one analytic block (PAGES-P2u). Data on the left with the "How Relate got this" footnote under it; the Run on Relate
// rail (summary, state, full Cypher) on the right from 1280 px, tops aligned, one rail width for every block (Orbit P2U-SPACE).
// Below that the rail stacks under the data. All by CSS (analytics.css); the DOM order is data, footnote, rail.
// Insights cards use the same frame, so the element sits in the same place on every page. No copy depends on the logo or the mascot.
import type { ComponentChildren } from 'preact';
import type { RelateRun } from '../../../analytics';
import { RunHow, RunOnRelate } from './RunOnRelate';
import './analytics.css';

export interface BlockFrameProps {
  /** The card's id: the heading anchor and the `data-block` hook the page tests count. */
  id: string;
  title: string;
  /** The one "what this counts" line. */
  what: string;
  /** The count chip, for example "Top 10 of 31". Omitted when there is none. */
  chip?: string;
  /** An optional plain note: what the block is not. */
  note?: string;
  run: RelateRun;
  /**
   * Where the Run on Relate rail sits from 1280 px. `side` (the default) puts it beside the data. `below` puts it in a full-width row under the data,
   * with the Cypher next to the summary, so a block whose data is much shorter or taller than its rail leaves no hole (Orbit P2U-SPACE: no column
   * more than 1.4 times the other). A block that was not built has no Cypher and no rail of its own height, so it is always `below`.
   * The footnote under the data shows only for a recorded or live run, so a not_run block's left column is short: the page gives it `below` under the
   * fit rule (left column between 0.72 and 1.4 times the rail).
   */
  fit?: 'side' | 'below';
  children?: ComponentChildren;
}

export function BlockFrame({ id, title, what, chip, note, run, fit = 'side', children }: BlockFrameProps) {
  const heading = `block-${id}`;
  const placed = run.state === 'not_built' ? 'below' : fit;
  return (
    <section class="ab-block" data-block={id} data-fit={placed} aria-labelledby={heading}>
      <div class="ab-grid">
        <div class="ab-data">
          <header class="ab-head">
            <h2 class="ab-title" id={heading}>{title}</h2>
            {chip ? <span class="ab-chip">{chip}</span> : null}
          </header>
          <p class="ab-what">{what}</p>
          {children}
          {note ? <p class="ab-note">{note}</p> : null}
          <RunHow run={run} />
        </div>
        <div class="ab-rail"><RunOnRelate run={run} title={title} /></div>
      </div>
    </section>
  );
}
