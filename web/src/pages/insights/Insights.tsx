// The Insights page (INSIGHTS-V2-BUILD-DESIGN sec 5.2, the approved stills of round 4). Order: head with the data label, jump bar, headline row, "What does the dataset look like?", the six
// red-flag tiles, the People section, then the ranked list with the selected-company pane. The page types no figure: every number is a value of the model (lane A), a share of two of them, or
// the time of a read; every sentence is a ui_text template with slots.
//  - `Dashboard` draws a model and the state of each read; it holds only the page's own choices (the list filter and the selected company).
//  - `InsightsView` runs the reads (useInsights) and hands them to `Dashboard`.
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { TARGET } from '../../app/target';
import { FileControl, OpenData } from '../../byod/OpenData';
import { FLAG_READS, idsOf } from '../../insights/flags';
import { FLAG_ORDER, type InsightsModel } from '../../insights/model';
import type { InsightRead, InsightsRecord } from '../../insights/run';
import { W, fill, type ReadMap } from './charts';
import { CompanyPane } from './CompanyPane';
import { Icon } from './icons';
import { JumpBar, type JumpSection } from './JumpBar';
import { InsightsDeco } from './Deco';
import { Kpis } from './Kpis';
import { loopOf } from './loop';
import { PeopleSection } from './people/PeopleSection';
import { Queue, rowsFor, type Filter } from './Queue';
import { Strip } from './Strip';
import { Tiles } from './Tiles';
import { attachTips } from './tips';
import { useCompanyGraph, useInsights, type Door, type Mode } from './useInsights';
import './insights.css';

/** The sections the jump bar goes to, in page order (the ids are the headings below). */
const JUMP: readonly JumpSection[] = [
  { id: 'dataset', key: 'dataset' }, { id: 'loops', key: 'loops', group: true }, { id: 'chains', key: 'chains' }, { id: 'offshore', key: 'offshore' },
  { id: 'address', key: 'address' }, { id: 'phoenix', key: 'phoenix' }, { id: 'holdings', key: 'holdings' },
  { id: 'people', key: 'people', rangeId: 'people-section' }, { id: 'queue', key: 'queue', group: true },
];
const JUMP_WITHOUT_PEOPLE = JUMP.filter(({ id }) => id !== 'people');

export interface DashboardProps {
  footer?: ComponentChildren;
  model: InsightsModel;
  reads: ReadMap;
  mode: Mode;
  /** `demo`: the loaded store is the shipped demo, which carries no tag on this page (owner #953: the footer line says how the data was made). `file`: the visitor's own file, which the file control beside the title already names (no tag either, #956). `loaded`: any other database, the neutral line. */
  label: 'demo' | 'file' | 'loaded';
  /** The page's read, for the sections that run their own texts; null when nothing can be read. */
  read: InsightRead | null;
  why?: string | null;
  /** Start or retry Relate in this tab. Without it no Start control is drawn. */
  onStart?: () => void;
  /** Run one read again (live only). */
  onRetry?: (id: string) => void;
}

function Head({ mode, label, why, onStart }: Pick<DashboardProps, 'mode' | 'label' | 'why' | 'onStart'>): JSX.Element {
  const text = mode === 'waiting' ? why ?? W.states.waiting
    : mode === 'stale' ? W.states.stale
    : mode === 'unavailable' ? why ?? W.states.no_relate
    : mode === 'pending' ? W.states.recorded_wait
    : mode === 'recorded' ? why : null;
  const start = onStart && (mode === 'declined' || mode === 'stale' || mode === 'recorded' || mode === 'unavailable');
  return (
    <div class="ins-head-side">
      {label === 'loaded' ? <p class="ins-label" data-data-label="loaded">{W.label.loaded}</p> : null}
      {text || mode === 'recorded' || start ? (
        <div class="ins-head-state" data-head-state="" aria-live="polite">
          {mode === 'recorded' ? <strong data-recorded="">{W.states.recorded}</strong> : null}
          {text ? <span>{text}</span> : null}
          {start ? <button type="button" class="ins-btn" data-start="" onClick={onStart}>{mode === 'declined' ? W.states.start : W.states.retry}</button> : null}
        </div>
      ) : null}
    </div>
  );
}

/** The footer's door line: what answers this page, said from the mode (the shell's generic "Data door: fixture" does not know that Relate runs in the tab). */
export function doorLine(mode: Mode, read: InsightRead | null): string {
  if (mode === 'live') return read?.by === 'relate_local' ? W.door.live_local : W.door.live_tab;
  return mode === 'recorded' ? W.door.recorded : mode === 'pending' ? W.door.pending : mode === 'waiting' ? W.door.waiting : W.door.off;
}

export function Dashboard({ footer, model, reads, mode, label, read, why, onStart, onRetry }: DashboardProps): JSX.Element {
  const [filter, setFilter] = useState<Filter>('all');
  const [picked, setPicked] = useState<string | null>(null);
  const queue = model.queue;
  // the pane shows the company the list shows: the pick if it is in the active filter, else the first row of that filter (or nothing)
  const rows = queue ? rowsFor(queue, filter) : [];
  const row = rows.find((r) => r.id === picked) ?? rows[0] ?? null;
  const graph = useCompanyGraph(read, row?.id ?? null, mode === 'waiting');
  const loop = useMemo(() => loopOf(reads.insight_loops, row?.id ?? null), [reads.insight_loops, row?.id]);
  // the flagged companies (every company with at least one flag), for the people behind them; null until the page has all its flag reads
  const flagged = useMemo(() => (queue ? idsOf(queue.rows) : null), [queue]);
  const inFilter = (f: Filter, id: string | null): boolean => !!queue && id !== null && rowsFor(queue, f).some((r) => r.id === id);
  // a filter that drops the pick drops the pick; a pick from a tile outside the filter opens the whole list, so the list and the pane never disagree
  const show = (f: Filter): void => { setFilter(f); if (!inFilter(f, picked)) setPicked(null); };
  const pick = (id: string): void => { setPicked(id); if (!inFilter(filter, id)) setFilter('all'); };
  // one tooltip for every chart of the page (tips.ts); the page root holds it
  const main = useRef<HTMLElement>(null);
  useEffect(() => (main.current ? attachTips(main.current) : undefined), []);
  const intro = model.base ? fill(W.intro, { companies: model.base.companies, links: model.base.links }) : W.intro_plain;
  return (
    <main class="shell-main ins" data-route="insights" ref={main}>
      <InsightsDeco />
      <header class="ins-head">
        <h1>{W.title}</h1>
        {TARGET === 'site' ? <div class="ins-head-act"><FileControl /></div> : null}
        <p class="ins-intro">{intro}</p>
        <Head mode={mode} label={label} why={why} onStart={onStart} />
        {TARGET === 'site' ? <div class="ins-byod"><OpenData /></div> : null}
      </header>
      <JumpBar sections={read ? JUMP : JUMP_WITHOUT_PEOPLE} />

      <section data-section="kpis" aria-label={W.kpi.label}><Kpis model={model} reads={reads} onRetry={onRetry} /></section>

      <section data-section="dataset" class="ins-strip-section" aria-labelledby="dataset">
        <div class="ins-section-head"><h2 id="dataset"><Icon name="dataset" size={20} />{W.strip.title}</h2></div>
        <Strip model={model} reads={reads} onRetry={onRetry} />
      </section>

      <section data-section="tiles" class="ins-tiles-section" aria-labelledby="tiles-title">
        <div class="ins-section-head"><h2 id="tiles-title"><Icon name="flag" size={20} />{W.tiles.title}</h2><p>{W.tiles.lead}</p></div>
        <Tiles model={model} reads={reads} filter={filter} onShow={show} onPick={pick} onRetry={onRetry} hasQueue={!!queue} />
      </section>

      {read ? (
        <section id="people-section" data-section="people" class="ins-people" aria-labelledby="people">
          <PeopleSection read={read} flagged={flagged} flagReads={FLAG_ORDER.map((f) => reads[FLAG_READS[f]])} onRetry={onRetry} />
        </section>
      ) : null}

      <section data-section="queue" class="ins-queue-section" aria-labelledby="queue">
        <div class="ins-section-head"><h2 id="queue"><Icon name="queue" size={20} />{W.queue.title}</h2><p>{queue ? fill(W.queue.lead, { flags: FLAG_ORDER.length }) : null}</p></div>
        <div class="ins-work">
          <Queue model={model} reads={reads} filter={filter} onFilter={show} selected={row?.id ?? null} onSelect={pick} onRetry={onRetry} />
          <CompanyPane model={model} row={row} graph={graph} loop={loop} />
        </div>
      </section>

      <p class="ins-foot-lines"><span>{W.queue.note}</span></p>
      <p class="shell-door ins-door" data-door={mode}>{doorLine(mode, read)}</p>
      {footer}
    </main>
  );
}

export interface InsightsViewProps {
  footer?: ComponentChildren;
  door: Door;
  label: 'demo' | 'file' | 'loaded';
  /** Start or retry Relate in this tab. Without it no Start control is drawn. */
  onStart?: () => void;
  loadRecord?: () => Promise<InsightsRecord | null>;
}

export function InsightsView({ footer, door, label, onStart, loadRecord }: InsightsViewProps): JSX.Element {
  const s = useInsights(door, { demo: label === 'demo', loadRecord });
  return <Dashboard footer={footer} model={s.model} reads={s.reads} mode={s.mode} label={label} read={s.read} why={s.why} onStart={onStart} onRetry={s.retry ?? undefined} />;
}
