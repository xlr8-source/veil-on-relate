// The six red-flag tiles (INSIGHTS-V2-BUILD-DESIGN sec 2.2, the stills of round 4) and TileFrame, the card shape the People section builds on. A tile is drawn from the model's Tile
// only: its value, share, bars, worst three and facts. A tile the model does not hold says why in a state word (the reads it needs), at the height of a tile. Words are ui_text
// templates; a sentence whose slots the model does not fill is left out, never typed around.
import type { ComponentChildren, JSX } from 'preact';
import type { FlagId, InsightsModel, OffshoreMap, Tile } from '../../insights/model';
import type { InsightQuery } from '../../insights/queries';
import { Cols, HBars, Reveal, StateBody, Top3, W, fill, flagsWord, num, pct, type ColDatum, type ReadMap, type Top3Row } from './charts';
import { Icon, type IconName } from './icons';
import { OffshoreMapView } from './OffshoreMap';
import { QueryToggle } from './QueryToggle';

export const TILE_ORDER: readonly Tile['id'][] = ['loops', 'chains', 'offshore', 'address', 'phoenix', 'holdings'];
/** The reads a card waits for; the first is the one that draws it. Offshore waits for both its figure and its map, so it is drawn once, as the map. */
export const TILE_READS: Record<Tile['id'], readonly InsightQuery[]> = {
  loops: ['insight_loops'], chains: ['insight_chains'], offshore: ['insight_jurisdictions', 'insight_offshore'], address: ['insight_address'], phoenix: ['insight_groups'], holdings: ['insight_holdings'],
};
const TILE_ICON: Record<Tile['id'], IconName> = { loops: 'loops', chains: 'chains', offshore: 'offshore', address: 'address', phoenix: 'phoenix', holdings: 'holdings' };

export interface TileFrameProps {
  id: string;
  icon?: IconName;
  title: string;
  /** "0.6% of 5,000 companies": the how-common line. */
  share?: ComponentChildren;
  /** The big number and its unit. */
  big?: ComponentChildren;
  rule?: ComponentChildren;
  chart?: ComponentChildren;
  top?: ComponentChildren;
  /** The buttons of the foot row (the query toggle goes there). */
  foot?: ComponentChildren;
}

/** One card: title and share, the big number, the rule in words, the chart, the worst three, and a foot row. Every part is optional so a card without a figure keeps its shape. */
export function TileFrame({ id, icon, title, share, big, rule, chart, top, foot }: TileFrameProps): JSX.Element {
  return (
    <article class="ins-card ins-tile" data-tile={id}>
      <div class="ins-tile-top">
        <h3 id={id}>
          <span class="ins-badge" aria-hidden="true">{icon ? <Icon name={icon} size={16} /> : null}</span>
          <span>{title}</span>
        </h3>
        {share ? <span class="ins-share">{share}</span> : null}
      </div>
      {big ? <div class="ins-big">{big}</div> : null}
      <p class="ins-rule">{rule ?? null}</p>
      {chart}
      {top}
      <div class="ins-foot">{foot}</div>
    </article>
  );
}

const ofAll = (part: number, of: number, template: string, slots: Record<string, string | number>): string | null =>
  of > 0 ? fill(template, { percent: pct(part, of), ...slots }) : null;

const nameOf = (flags: number): string => flagsWord(flags);
/** "loops_3" -> "3", "depth_4" -> "4": the number a bar key carries. */
const tail = (key: string, prefix: string): string => key.slice(prefix.length);
const bucketLabel = (key: string): string => {
  const range = /^(\d+)-(\d+)$/.exec(key);
  if (range) return fill(W.tiles.address.range, { from: range[1]!, to: range[2]! })!;
  return key === 'Missing' ? W.tiles.address.missing : key;
};
const holdingLabel = (key: string): string => {
  const parts = key.slice('below_'.length).split('_');
  if (parts.length === 2 && parts[1] === 'plus') return fill(W.tiles.holdings.plus, { from: parts[0]! })!;
  if (parts.length === 2) return fill(W.tiles.holdings.range, { from: parts[0]!, to: parts[1]! })!;
  return fill(W.tiles.holdings.below, { count: parts[0]! })!;
};

/** `top` is null where the chart takes the worst three's place (the Offshore map, as in the accepted round 3 still). */
interface Body { big: ComponentChildren; rule: string | null; chart: ComponentChildren; top: Top3Row[] | null; topTitle: string }

function bodyOf(t: Tile, map: OffshoreMap | null): { body: Body; share: string | null } {
  const w = W.tiles;
  const f = t.facts;
  const where = (key: string): string => fill(w.top, { where: key })!;
  const topRows = (rows = t.top): Top3Row[] => rows.map((r) => ({ id: r.id, name: r.name, how: nameOf(r.flags) }));
  const unit = (n: number, word: string, more?: string): ComponentChildren => <><b>{num(n)}</b><span>{more ? `${word}, ${more}` : word}</span></>;
  const sharePct = t.share.unit === 'groups' ? ofAll(t.share.part, t.share.of, w.phoenix.share, { groups: num(t.share.of) }) : ofAll(t.share.part, t.share.of, w.of_all, { total: num(t.share.of) });
  switch (t.id) {
    case 'loops': {
      const companies = f.total === undefined ? undefined : `${num(f.total)} ${w.unit.companies}`;
      const bars = [...t.bars].sort((a, b) => Number(tail(b.key, 'loops_')) - Number(tail(a.key, 'loops_')))
        .map((b) => ({ label: fill(w.loops.bar, { links: tail(b.key, 'loops_'), companies: b.values[1] })!, value: b.values[0] ?? 0, hi: b.flagged }));
      return { share: sharePct, body: { big: unit(t.value, w.unit.loops, companies), rule: w.loops.rule, chart: <Chart title={w.loops.bars}><HBars data={bars} /></Chart>, top: topRows(), topTitle: where(w.loops.top) } };
    }
    case 'chains': {
      const data: ColDatum[] = t.bars.map((b) => ({ label: fill(w.chains.bar, { links: tail(b.key, 'depth_') })!, values: b.values, hi: b.flagged }));
      return { share: sharePct, body: { big: unit(t.value, w.unit.companies), rule: fill(w.chains.rule, f), chart: <Chart title={fill(w.chains.bars, f)}><Cols data={data} /></Chart>, top: topRows(), topTitle: where(w.chains.top) } };
    }
    case 'offshore':
      // the world map (D-55); in place of the worst three, as in the accepted round 3 still
      return { share: sharePct, body: { big: unit(t.value, w.unit.companies), rule: fill(w.offshore.rule, f), chart: <OffshoreMapView map={map!} />, top: null, topTitle: '' } };
    case 'address': {
      const crowded = t.bars.find((b) => b.flagged)?.key;
      const data: ColDatum[] = t.bars.map((b) => ({ label: bucketLabel(b.key), values: b.values, hi: b.flagged }));
      const rate = f.other_flag !== undefined && t.value > 0 ? pct(f.other_flag, t.value) : null;
      const base = f.single_other_flag !== undefined && f.single ? pct(f.single_other_flag, f.single) : null;
      const rule = [fill(w.address.rule, { bucket: crowded }), fill(w.address.rule_rate, { rate, base })].filter(Boolean).join(' ') || null;
      const legend = <span class="ins-legend"><span><i class="flag" />{w.address.crowded}</span></span>;
      return { share: sharePct, body: { big: unit(t.value, w.unit.companies), rule, chart: <Chart title={w.address.bars} extra={legend}><Cols data={data} /></Chart>, top: topRows(), topTitle: where(w.address.top) } };
    }
    case 'phoenix': {
      const companies = f.companies === undefined ? undefined : `${num(f.companies)} ${w.unit.companies}`;
      const bars = t.bars.map((b) => ({ label: (w.phoenix as Record<string, string>)[b.key] ?? b.key, value: b.values[0] ?? 0, hi: b.flagged }));
      const top = t.top.map((r) => ({ id: r.id, name: r.name, how: (r.note && fill(w.phoenix.active_of, { active: r.note.active, size: r.note.size })) ?? nameOf(r.flags) }));
      return { share: sharePct, body: { big: unit(t.value, w.unit.groups, companies), rule: w.phoenix.rule, chart: <Chart title={w.phoenix.bars}><HBars data={bars} /></Chart>, top, topTitle: w.phoenix.largest } };
    }
    case 'holdings': {
      // a bar is [dormant, micro]: micro first (filled), dormant second (outline), as in the still
      const data: ColDatum[] = t.bars.map((b) => ({ label: holdingLabel(b.key), values: [b.values[1] ?? 0, b.values[0] ?? 0], hi: b.flagged }));
      const under = fill(w.holdings.under, { min: f.min });
      const legend = (
        <span class="ins-legend">
          <span><i class="flag" />{w.holdings.micro}</span>
          <span><i class="flag2" />{w.holdings.dormant}</span>
          {under ? <span><i class="data" />{under}</span> : null}
        </span>
      );
      const top = t.top.map((r) => ({ id: r.id, name: r.name, how: (r.note && fill(w.holdings.below, { count: r.note.below })) ?? nameOf(r.flags) }));
      return { share: sharePct, body: { big: unit(t.value, w.unit.companies), rule: fill(w.holdings.rule, f), chart: <Chart title={w.holdings.bars} extra={legend}><Cols data={data} series={[w.holdings.micro, w.holdings.dormant]} /></Chart>, top, topTitle: w.holdings.widest } };
    }
  }
}

function Chart({ title, extra, children }: { title: string | null; extra?: ComponentChildren; children: ComponentChildren }): JSX.Element {
  return (
    <div class="ins-chart">
      <div class="ins-chart-title"><span>{title}</span>{extra}</div>
      <Reveal class="ins-chart-body">{children}</Reveal>
    </div>
  );
}
export { Chart };

export interface TilesProps {
  model: InsightsModel;
  reads: ReadMap;
  /** The flag the list is filtered by, or 'all'. */
  filter: FlagId | 'all';
  onShow: (flag: FlagId) => void;
  onPick: (id: string) => void;
  onRetry?: (id: string) => void;
  /** Whether a queue exists to show tile members in (its absence is why a worst-three is empty). */
  hasQueue: boolean;
}

export function Tiles({ model, reads, filter, onShow, onPick, onRetry, hasQueue }: TilesProps): JSX.Element {
  return (
    <div class="ins-tiles">
      {TILE_ORDER.map((id) => {
        // the Offshore card is the map or its state word, never a first draw that is replaced when the map arrives
        const tile = id === 'offshore' && !model.map ? undefined : model.tiles[id];
        // a card that failed names the read that failed; every other card names the read that draws it (the first of its reads)
        const own = TILE_READS[id].map((q) => reads[q]);
        const read = own.find((r) => r?.status === 'error') ?? own[0];
        const title = W.tiles[id].name;
        const foot = (flag: FlagId | null) => (
          <>
            {flag ? (
              <button type="button" class="ins-link-btn" data-show="" aria-pressed={filter === flag} onClick={() => onShow(flag)}>{W.tiles.show}</button>
            ) : <span class="ins-tile-spacer" />}
            <QueryToggle read={read} title={title} />
          </>
        );
        if (!tile) {
          return <TileFrame key={id} id={id} icon={TILE_ICON[id]} title={title} chart={<StateBody reads={own} onRetry={onRetry} className="ins-chart-body" />} foot={foot(null)} />;
        }
        const { body, share } = bodyOf(tile, model.map);
        return (
          <TileFrame
            key={id} id={id} icon={TILE_ICON[id]} title={title} share={share} big={body.big} rule={body.rule} chart={body.chart}
            top={body.top && <Top3 title={body.topTitle} rows={body.top} empty={hasQueue ? W.queue.empty : W.states.unavailable} onPick={onPick} />}
            foot={foot(tile.flag)}
          />
        );
      })}
    </div>
  );
}
