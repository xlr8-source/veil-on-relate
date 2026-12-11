// The People section of the Insights page (owner #622 to #624, D-56): five cards, each one fixed read-only text behind its "Relate query" toggle, run live in the tab. Control through layers,
// nominee officers, deepest hidden owners, living outside the nationality's country, and the nationality mix behind the flagged companies. Every figure is a value of a People shaper
// (insights/people/shape.ts), a share of two of them, or the time of a read; the section is the same card shape as the red-flag tiles (TileFrame). A person is shown by display name only
// (masked at the source, D-30) and never links to the company pane. Recorded rows carry no people: the section then says it shows only while Relate runs.
import type { ComponentChildren, JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import type { Read } from '../../../insights/model';
import { shapeMix, shapePeople, type PeopleTile } from '../../../insights/people/shape';
import { PEOPLE_QUERIES } from '../../../insights/people/texts';
import type { InsightRead } from '../../../insights/run';
import { Cols, HBars, StateBody, Top3, W, fill, num, pct, type ColDatum } from '../charts';
import { QueryToggle } from '../QueryToggle';
import { Chart, TileFrame } from '../Tiles';
import { PEOPLE } from './strings';
import { usePeople, type PeopleReads } from './usePeople';

/** The People section: `read` is the page's read of this load. `flagged` is the set of flagged companies (null until the page has its flags) and `flagReads` the reads that make it, so the mix card
 *  says what it waits for. */
export interface PeopleSectionProps {
  read: InsightRead;
  flagged?: ReadonlySet<string> | null;
  flagReads?: readonly (Read<unknown> | undefined)[];
  /** Run one of the page's own reads again (a flag read the mix card waits on); the section runs its own People reads again itself. */
  onRetry?: (id: string) => void;
}

const rowsOf = (r: Read<unknown[]>): unknown[] | null => ((r.status === 'ok' || r.status === 'empty') && r.data ? r.data : null);
type CountForms = readonly [one: string, many: string];
const inflect = (n: number | string, [one, many]: CountForms): string => n === 1 || n === '1' ? one : many;
// Bucket labels can be ranges such as "3-4" or "10+". Only an exact count of one takes the singular.
const countWith = (n: number | string | undefined, forms: CountForms): string | null =>
  n === undefined ? null : `${typeof n === 'number' ? num(n) : n} ${inflect(n, forms)}`;

function shaped(f: () => PeopleTile | null): PeopleTile | null {
  try { return f(); } catch { return null; }
}

/** One card made of two reads (the nationality mix): their statements together, their times added. Only when both have come back. */
function joined(a: Read<unknown[]>, b: Read<unknown[]>): Read<unknown[]> {
  const ms = a.ms === null || b.ms === null ? null : a.ms + b.ms;
  return { ...a, text: `${a.text}\n\n${b.text}`, ms, rows: (a.rows ?? 0) + (b.rows ?? 0) };
}

const how = (tile: PeopleTile, row: PeopleTile['top'][number]): string | null => {
  switch (tile.id) {
    case 'layers': return fill(PEOPLE.layers.how, { reached: countWith(row.flags, PEOPLE.unit.company), direct: row.note?.direct });
    case 'officers': return fill(PEOPLE.officers.how, { nominee: countWith(row.flags, PEOPLE.unit.appointment), boards: countWith(row.note?.boards, PEOPLE.unit.board) });
    case 'deep': return fill(PEOPLE.deep.how, { depth: countWith(row.flags, PEOPLE.unit.link) });
    case 'abroad': return `${fill(PEOPLE.abroad.lives, { residence: row.residence })}: ${num(row.flags)}`;
    default: return null;
  }
};
const topOf = (tile: PeopleTile, title: string): ComponentChildren => (
  <Top3 title={title} empty={W.states.empty} rows={tile.top.map((r) => ({ id: r.id, name: r.name, how: how(tile, r) ?? '', showId: tile.id !== 'abroad' }))} />
);
const unit = (n: number, forms: CountForms): ComponentChildren => <><b>{num(n)}</b><span>{inflect(n, forms)}</span></>;

interface Card { share: string | null; big: ComponentChildren; rule: string | null; chart: ComponentChildren; top: ComponentChildren }

function cardOf(t: PeopleTile): Card | null {
  const f = t.facts;
  switch (t.id) {
    case 'layers': {
      const data: ColDatum[] = t.bars.map((b) => ({ label: countWith(b.key, PEOPLE.unit.company)!, values: b.values }));
      return { share: null, big: unit(t.value ?? 0, PEOPLE.unit.people), rule: fill(PEOPLE.layers.rule, { cap: countWith(f.cap, PEOPLE.unit.link) }), chart: <Chart title={PEOPLE.layers.bars}><Cols data={data} /></Chart>, top: topOf(t, PEOPLE.layers.top) };
    }
    case 'officers': {
      const data: ColDatum[] = t.bars.map((b) => ({ label: b.key === 'person' ? PEOPLE.officers.person : PEOPLE.officers.firm, values: b.values }));
      const boardsMin = countWith(f.boardsMin, PEOPLE.unit.board);
      const firmsMin = countWith(f.boardsMin, PEOPLE.unit.company);
      const serial = fill(PEOPLE.officers.serial, { min: boardsMin });
      const legend = (
        <span class="ins-legend">
          <span><i class="flag" />{serial}</span>
          <span><i class="flag2" />{PEOPLE.officers.nominee}</span>
        </span>
      );
      const firms = f.serialFirms ? fill(inflect(f.serialFirms, PEOPLE.officers.firms), { firms: f.serialFirms, min: firmsMin }) : null;
      const rule = [fill(PEOPLE.officers.rule, { min: boardsMin }), firms].filter(Boolean).join(' ');
      return {
        share: null, big: unit(t.value ?? 0, PEOPLE.unit.nominee), rule, top: topOf(t, PEOPLE.officers.top),
        chart: <Chart title={PEOPLE.officers.bars} extra={legend}><Cols data={data} series={serial ? [serial, PEOPLE.officers.nominee] : undefined} /></Chart>,
      };
    }
    case 'deep': {
      const data: ColDatum[] = t.bars.map((b) => ({ label: countWith(b.key, PEOPLE.unit.link)!, values: b.values }));
      return { share: null, big: unit(t.value ?? 0, PEOPLE.unit.people), rule: fill(PEOPLE.deep.rule, { min: countWith(f.minDepth, PEOPLE.unit.link), cap: f.cap }), chart: <Chart title={PEOPLE.deep.bars}><Cols data={data} /></Chart>, top: topOf(t, PEOPLE.deep.top) };
    }
    case 'abroad': {
      if (t.value === null || !t.share) return null;
      const bars = t.bars.map((b) => ({ label: b.key === 'other' ? PEOPLE.abroad.other : b.key, value: b.values[0] ?? 0 }));
      const unknown = f.unknown ? fill(inflect(f.unknown, PEOPLE.abroad.unknown), { unknown: f.unknown }) : null;
      const rule = [PEOPLE.abroad.rule, unknown].filter(Boolean).join(' ');
      return {
        share: t.share.of > 0 ? fill(PEOPLE.abroad.share, { percent: pct(t.share.part, t.share.of), mapped: countWith(t.share.of, PEOPLE.unit.mapped) }) : null,
        big: unit(t.value, PEOPLE.unit.abroad), rule, chart: <Chart title={PEOPLE.abroad.bars}><HBars data={bars} /></Chart>, top: topOf(t, PEOPLE.abroad.top),
      };
    }
    case 'mix': {
      if (!t.share) return null;
      const all = t.bars.reduce((n, b) => n + (b.values[0] ?? 0), 0);
      const flagged = t.bars.reduce((n, b) => n + (b.values[1] ?? 0), 0);
      const rows = [...t.bars].sort((a, b) => (b.values[0] ?? 0) - (a.values[0] ?? 0) || (a.key < b.key ? -1 : 1));
      const scale = Math.max(1, ...rows.flatMap((b) => [(b.values[0] ?? 0) / all, flagged ? (b.values[1] ?? 0) / flagged : 0])) * 100;
      const legend = <span class="ins-legend"><span><i />{PEOPLE.mix.all}</span><span><i class="tick" />{PEOPLE.mix.flagged}</span></span>;
      const body = (
        <div class="ins-pairs">
          <div class="ins-pair-row head"><span /><span>{PEOPLE.mix.all}</span><span>{PEOPLE.mix.flagged}</span></div>
          {rows.map((b) => (
            <div key={b.key} class="ins-pair-row">
              <span class="name" title={b.key}>{b.key}</span>
              <b>{pct(b.values[0] ?? 0, all)}</b>
              <b>{flagged ? pct(b.values[1] ?? 0, flagged) : ''}</b>
              <span class="ins-two" aria-hidden="true">
                <i style={{ width: `${(((b.values[0] ?? 0) / all) * 100 / scale) * 100}%` }} />
                {flagged ? <u style={{ left: `${(((b.values[1] ?? 0) / flagged) * 100 / scale) * 100}%` }} /> : null}
              </span>
            </div>
          ))}
        </div>
      );
      const unknown = f.allUnknown ? fill(inflect(f.allUnknown, PEOPLE.mix.unknown), { unknown: f.allUnknown }) : null;
      const rule = [PEOPLE.mix.rule, unknown].filter(Boolean).join(' ');
      return {
        share: fill(PEOPLE.mix.share, { percent: pct(t.share.part, t.share.of), known: countWith(t.share.of, PEOPLE.unit.known) }),
        big: unit(t.value ?? 0, PEOPLE.unit.behind), rule, chart: <Chart title={PEOPLE.mix.bars} extra={legend}>{body}</Chart>, top: null,
      };
    }
  }
}

export function PeopleSection({ read, flagged = null, flagReads = [], onRetry }: PeopleSectionProps): JSX.Element {
  const { reads, retry: retryPeople } = usePeople(read);
  const retry = retryPeople && ((id: string) => ((PEOPLE_QUERIES as readonly string[]).includes(id) ? retryPeople(id) : onRetry?.(id)));
  const tiles = useMemo(() => {
    const one = (id: 'people_layers' | 'people_officers' | 'people_deep' | 'people_abroad') => { const rows = rowsOf(reads[id]); return rows && shaped(() => shapePeople(id, rows)); };
    const all = rowsOf(reads.people_nat_all);
    const behind = rowsOf(reads.people_nat_behind);
    return {
      layers: one('people_layers'), officers: one('people_officers'), deep: one('people_deep'), abroad: one('people_abroad'),
      mix: all && behind && flagged ? shaped(() => shapeMix(all, behind, flagged)) : null,
    };
  }, [reads, flagged]);
  const head = <div class="ins-section-head"><h2 id="people">{PEOPLE.title}</h2><p>{PEOPLE.lead}</p></div>;
  if (read.by === 'recorded') return <div>{head}<p class="ins-state" data-people-recorded="" role="status">{PEOPLE.recorded}</p></div>;

  const card = (id: 'layers' | 'officers' | 'deep' | 'abroad' | 'mix', title: string, own: readonly (Read<unknown> | undefined)[], toggle: Read<unknown>, nomap = false): JSX.Element => {
    const tile = tiles[id];
    const body = tile ? cardOf(tile) : null;
    const foot = <><span class="ins-tile-spacer" /><QueryToggle read={toggle} title={title} /></>;
    if (!body) {
      const state = nomap && tile && tile.value === null ? <p class="ins-state ins-chart-body" data-state="unavailable" role="status">{PEOPLE.abroad.nomap}</p> : <StateBody reads={own} onRetry={retry ?? undefined} className="ins-chart-body" />;
      return <TileFrame key={id} id={`people-${id}`} title={title} chart={state} foot={foot} />;
    }
    return <TileFrame key={id} id={`people-${id}`} title={title} share={body.share} big={body.big} rule={body.rule} chart={body.chart} top={body.top} foot={foot} />;
  };
  const r = reads;
  return (
    <div>
      {head}
      <div class="ins-people-grid">
        {card('layers', PEOPLE.layers.name, [r.people_layers], r.people_layers)}
        {card('officers', PEOPLE.officers.name, [r.people_officers], r.people_officers)}
        {card('deep', PEOPLE.deep.name, [r.people_deep], r.people_deep)}
        {card('abroad', PEOPLE.abroad.name, [r.people_abroad], r.people_abroad, true)}
        {card('mix', PEOPLE.mix.name, [r.people_nat_all, r.people_nat_behind, ...flagReads], joined(r.people_nat_all, r.people_nat_behind))}
      </div>
    </div>
  );
}
export type { PeopleReads };
