// "What does the dataset look like?" (stills round 4): four equal cards of context. Status donut, incorporations by year, sector mix (all companies against the
// flagged ones) and control share bands. Every figure is a value of the model's Strip, or a share of two of them; a card whose piece the model does not hold says why in a state word.
import type { JSX } from 'preact';
import type { InsightsModel, Strip as StripData } from '../../insights/model';
import type { InsightQuery } from '../../insights/queries';
import { Cols, Reveal, StateBody, W, fill, num, pct, tipNote, tipProps, type ReadMap } from './charts';
import { Icon, type IconName } from './icons';
import { QueryToggle } from './QueryToggle';

export const STRIP_READS = { status: 'insight_status', years: 'insight_years', sectors: 'insight_companies', bands: 'insight_bands' } as const satisfies Record<string, InsightQuery>;
/** How many sectors the card draws: a rule of the card, said in its caption ("Top N of M"). */
const SECTORS_SHOWN = 6;
/** A sector is said to stand out when its share of the flagged companies differs from its share of all by this many points or more. */
const STAND_OUT_POINTS = 1;
const YEAR_TICKS = 4;

const CARD_ICON: Record<keyof typeof STRIP_READS, IconName> = { status: 'status', years: 'years', sectors: 'sectors', bands: 'bands' };

function Card({ id, title, caption, body, legend, read, children }: {
  id: keyof typeof STRIP_READS; title: string; caption?: string | null; body: JSX.Element | null; legend?: JSX.Element | null; read: ReadMap[InsightQuery]; children?: never;
}): JSX.Element {
  return (
    <article class="ins-card ins-stat" data-card={id}>
      <h3><span class="ins-badge data" aria-hidden="true"><Icon name={CARD_ICON[id]} size={16} /></span><span>{title}</span></h3>
      <p class="ins-cap">{caption ?? null}</p>
      {body}
      {legend}
      <div class="ins-foot"><span class="ins-tile-spacer" /><QueryToggle read={read} title={title} /></div>
    </article>
  );
}

const wordOf = (key: string): string => (W.strip.status.words as Record<string, string>)[key] ?? key;

function Donut({ status }: { status: NonNullable<StripData['status']> }): JSX.Element {
  const total = status.reduce((n, s) => n + s.companies, 0);
  const R = 50;
  const C = 2 * Math.PI * R;
  let used = 0;
  return (
    <Reveal class="ins-stat-body"><div class="ins-donut">
      <svg viewBox="0 0 128 128" role="img" aria-label={`${num(total)} ${W.strip.status.center}`}>
        <g transform="rotate(-90 64 64)">
          {status.map((s, i) => {
            const len = total > 0 ? (s.companies / total) * C : 0;
            const el = <circle key={s.key} class={`ins-s${i % 4}`} cx="64" cy="64" r={R} stroke-dasharray={`${len} ${C - len}`} stroke-dashoffset={-used} style={`--i:${i}`} {...tipProps(wordOf(s.key), tipNote(s.companies, total))} />;
            used += len;
            return el;
          })}
        </g>
        <text class="mid" x="64" y="64" text-anchor="middle" dominant-baseline="auto">{num(total)}</text>
        <text class="mid2" x="64" y="82" text-anchor="middle">{W.strip.status.center}</text>
      </svg>
      <ul data-tipgroup="">
        {status.map((s, i) => (
          <li key={s.key} {...tipProps(wordOf(s.key), tipNote(s.companies, total), i, 'listitem')}>
            <i class={`ins-s${i % 4}`} aria-hidden="true" />
            <span aria-hidden="true">{wordOf(s.key)}</span>
            <b aria-hidden="true">{num(s.companies)}</b>
            <em aria-hidden="true">{total > 0 ? pct(s.companies, total) : null}</em>
          </li>
        ))}
      </ul>
    </div></Reveal>
  );
}

function Years({ years }: { years: NonNullable<StripData['years']> }): { body: JSX.Element; caption: string | null } {
  const rows = years.filter((y) => y.year !== null && /^\d+$/.test(y.year)).map((y) => ({ year: y.year!, companies: y.companies })).sort((a, b) => Number(a.year) - Number(b.year));
  const max = Math.max(1, ...rows.map((r) => r.companies));
  const sum = rows.reduce((n, r) => n + r.companies, 0);
  const top = rows.reduce((a, r) => (r.companies > a.companies ? r : a), rows[0]!);
  const low = rows.reduce((a, r) => (r.companies < a.companies ? r : a), rows[0]!);
  const n = Math.min(YEAR_TICKS, rows.length);
  const ticks = Array.from({ length: n }, (_x, i) => rows[Math.round((i * (rows.length - 1)) / Math.max(1, n - 1))]!.year);
  return {
    caption: rows.length ? fill(W.strip.years.caption, { max_year: top.year, max: top.companies, min_year: low.year, min: low.companies }) : null,
    body: (
      <Reveal class="ins-stat-body">
        <ul class="ins-years" aria-label={W.strip.years.name} data-tipgroup="">
          {rows.map((r, i) => (
            <li key={r.year} style={`--i:${i}`} {...tipProps(r.year, tipNote(r.companies, sum), i, 'listitem')}>
              <i aria-hidden="true" style={{ height: `${(r.companies / max) * 100}%` }} />
            </li>
          ))}
        </ul>
        <div class="ins-axis">{ticks.map((t) => <span key={t}>{t}</span>)}</div>
      </Reveal>
    ),
  };
}

function Sectors({ model }: { model: InsightsModel }): { body: JSX.Element | null; title: string; caption: string | null; legend: JSX.Element | null } {
  const sectors = model.strip.sectors;
  const total = model.base?.companies ?? 0;
  const flaggedTotal = model.queue?.total ?? 0;
  if (!sectors || total <= 0) return { body: null, title: W.strip.sectors.name, caption: null, legend: null };
  const withFlag = flaggedTotal > 0 && sectors.some((s) => s.flagged !== null);
  const rows = [...sectors].sort((a, b) => b.all - a.all || (a.section < b.section ? -1 : 1)).map((s) => ({
    name: (W.strip.sectors.names as Record<string, string>)[s.section] ?? s.section,
    all: (s.all / total) * 100, allN: s.all, allText: pct(s.all, total),
    flagged: withFlag && s.flagged !== null ? (s.flagged / flaggedTotal) * 100 : null,
    flaggedN: s.flagged, flaggedText: withFlag && s.flagged !== null ? pct(s.flagged, flaggedTotal) : null,
  }));
  const same = withFlag && rows.every((r) => r.flagged === null || Math.abs(r.all - r.flagged) < STAND_OUT_POINTS);
  const shown = rows.slice(0, SECTORS_SHOWN);
  const scale = Math.max(1, ...shown.flatMap((r) => [r.all, r.flagged ?? 0]));
  const caption = withFlag
    ? [fill(W.strip.sectors.caption, { flagged: flaggedTotal, total, shown: shown.length, sectors: rows.length }), same ? fill(W.strip.sectors.gap, { points: STAND_OUT_POINTS }) : null].filter(Boolean).join(' ')
    : fill(W.strip.sectors.caption_all, { total, shown: shown.length, sectors: rows.length });
  return {
    title: same ? W.strip.sectors.same : W.strip.sectors.name,
    caption,
    body: (
      <Reveal class="ins-stat-body">
        <div class="ins-pairs" data-tipgroup="">
          <div class="ins-pair-row head"><span /><span>{W.strip.sectors.all}</span>{withFlag ? <span>{W.strip.sectors.flagged}</span> : <span />}</div>
          {shown.map((r, i) => (
            <div key={r.name} class="ins-pair-row" style={`--i:${i}`} {...tipProps(r.name, [`${W.strip.sectors.all}: ${num(r.allN)} (${r.allText})`, r.flaggedText !== null ? `${W.strip.sectors.flagged}: ${num(r.flaggedN ?? 0)} (${r.flaggedText})` : null].filter(Boolean).join(' · '), i)}>
              <span class="name">{r.name}</span>
              <b>{r.allText}</b>
              {r.flaggedText !== null ? <b>{r.flaggedText}</b> : <b />}
              <span class="ins-two" aria-hidden="true">
                <i style={{ width: `${(r.all / scale) * 100}%` }} />
                {r.flagged !== null ? <u style={{ left: `${(r.flagged / scale) * 100}%` }} /> : null}
              </span>
            </div>
          ))}
        </div>
      </Reveal>
    ),
    legend: (
      <div class="ins-legend">
        <span><i />{W.strip.sectors.all}</span>
        {withFlag ? <span><i class="tick" />{W.strip.sectors.flagged}</span> : null}
      </div>
    ),
  };
}

export function Strip({ model, reads, onRetry }: { model: InsightsModel; reads: ReadMap; onRetry?: (id: string) => void }): JSX.Element {
  const s = model.strip;
  const missing = (id: keyof typeof STRIP_READS, extra: readonly (InsightQuery | 'counts_nodes' | 'counts_rels')[] = []): JSX.Element =>
    <StateBody reads={[reads[STRIP_READS[id]], ...extra.map((r) => reads[r])]} onRetry={onRetry} className="ins-stat-body" />;
  const total = (s.status ?? []).reduce((n, x) => n + x.companies, 0);
  const years = s.years ? Years({ years: s.years }) : null;
  const sectors = Sectors({ model });
  const bands = s.bands && s.bandFacts ? s.bands : null;
  return (
    <div class="ins-strip">
      <Card id="status" title={W.strip.status.name} read={reads.insight_status} caption={s.status ? fill(W.strip.status.caption, { total }) : null} body={s.status ? <Donut status={s.status} /> : missing('status')} />
      <Card id="years" title={W.strip.years.name} read={reads.insight_years} caption={years?.caption ?? null} body={years ? years.body : missing('years')} />
      <Card id="sectors" title={sectors.title} read={reads.insight_companies} caption={sectors.caption} body={sectors.body ?? missing('sectors', ['counts_nodes', 'counts_rels'])} legend={sectors.legend} />
      <Card
        id="bands" title={W.strip.bands.name} read={reads.insight_bands} body={bands ? <Reveal class="ins-stat-body"><Cols outline={1} wrap series={[W.strip.bands.shares, W.strip.bands.votes]} data={bands.map((b) => ({ label: fill(W.strip.bands.band, { from: b.band.split('_')[0], to: b.band.split('_')[1] })!, values: [b.shares, b.votes] }))} /></Reveal> : missing('bands')}
        caption={bands && s.bandFacts ? fill(W.strip.bands.caption, { numeric: s.bandFacts.numeric, links: s.bandFacts.links, none: s.bandFacts.links - s.bandFacts.numeric }) : null}
        legend={bands ? <div class="ins-legend"><span><i />{W.strip.bands.shares}</span><span><i class="bar2" />{W.strip.bands.votes}</span></div> : null}
      />
    </div>
  );
}
