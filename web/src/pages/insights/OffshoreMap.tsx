// The Offshore card's world map (owner #621, D-55; the accepted round 3 look): a monochrome outline, one dot per jurisdiction sized by the companies it reaches, two colours only
// (accent = Crown Dependency or Overseas Territory, neutral = other non-UK), the offshore dots on top with short labels and thin flows into the UK. A place outside the map keeps its
// dot in a row under it; the unknown-country group is a line, never a dot. Every figure comes from model.map (insight_jurisdictions); offshoreMap.ts holds only geography.
import type { JSX } from 'preact';
import type { MapRow, OffshoreMap } from '../../insights/model';
import { Reveal, W, fill, num, tipNote, tipProps } from './charts';
import { LAND, dotRadius, layoutMap, placeLabels, type Dot } from './offshoreMap';

const pctOf = (v: number, of: number): string => `${((v / of) * 100).toFixed(3)}%`;
const dotClass = (row: MapRow): string => (row.kind === 'cd_ot' ? 'a' : 'o');

export function OffshoreMapView({ map }: { map: OffshoreMap }): JSX.Element {
  const w = W.tiles.offshore;
  const { dots, beyond, uk, max } = layoutMap(map.rows);
  const counts = map.rows.map((r) => r.companies);
  const min = Math.min(...counts);
  // the tooltip of a dot, as on every chart: its count and its share of the companies the known places reach (a company two places reach counts in both)
  const note = (row: MapRow): string => tipNote(row.companies, map.totals.companies);
  const offshore = map.rows.filter((r) => r.kind === 'cd_ot');
  const flow = (d: Dot): string => {
    const bow = Math.hypot(uk.x - d.x, uk.y - d.y) * 0.22;
    return `M${d.x.toFixed(1)} ${d.y.toFixed(1)}Q${((d.x + uk.x) / 2).toFixed(1)} ${((d.y + uk.y) / 2 - bow).toFixed(1)} ${uk.x.toFixed(1)} ${uk.y.toFixed(1)}`;
  };
  const scaleR = (n: number): number => dotRadius(n, max);
  return (
    <div class="ins-chart ins-omap">
      <div class="ins-chart-title"><span>{w.map}</span></div>
      <Reveal class="ins-omap-body">
        <div class="ins-world" data-map="">
          <svg viewBox={`0 0 ${LAND.w} ${LAND.h}`} role="group" aria-label={w.map} data-tipgroup={dots.length ? '' : undefined}>
            <path class="land" data-land="" d={LAND.d} aria-hidden="true" />
            <g class="flows" aria-hidden="true">{dots.filter((d) => d.row.kind === 'cd_ot').map((d) => <path key={d.row.place} d={flow(d)} />)}</g>
            <circle class="uk" cx={uk.x.toFixed(1)} cy={uk.y.toFixed(1)} r={uk.r} aria-hidden="true" />
            {dots.map((d, i) => (
              <circle
                key={d.row.place} class={dotClass(d.row)} data-dot={d.row.place} data-kind={d.row.kind} cx={d.x.toFixed(1)} cy={d.y.toFixed(1)} r={d.r.toFixed(2)} style={`--i:${i}`}
                {...tipProps(d.row.place, note(d.row), i, 'img')}
              />
            ))}
          </svg>
          {placeLabels(dots, uk).map(({ dot, text, side, ax, y, dy }) => (
            <span
              key={dot.row.place} class={`ins-world-label ${side}`} data-label="" aria-hidden="true"
              style={`${side === 'l' ? `right:${pctOf(LAND.w - ax, LAND.w)}` : `left:${pctOf(ax, LAND.w)}`};top:${pctOf(y, LAND.h)};--dy:${dy.toFixed(1)}px`}
            >{text}</span>
          ))}
        </div>
      </Reveal>
      <div class="ins-map-key">
        <span><i class="a" />{w.key_offshore}</span>
        <span><i class="o" />{w.other}</span>
        {counts.length ? <span class="scale">
          <svg viewBox="0 0 26 14" aria-hidden="true"><circle cx="5" cy="7" r={scaleR(min).toFixed(2)} /><circle cx="18" cy="7" r={scaleR(max).toFixed(2)} /></svg>
          {fill(w.scale, { min, max })}
        </span> : null}
      </div>
      {offshore.length ? <p class="ins-map-line"><b>{w.offshore_line}</b> {offshore.map((r) => `${r.place} ${num(r.companies)}`).join(', ')}.</p> : null}
      {beyond.length ? (
        <div class="ins-map-line ins-beyond" data-beyond="">
          <b>{w.beyond}</b>
          <ul data-tipgroup="">
            {beyond.map((r, i) => (
              <li key={r.place} data-dot={r.place} data-kind={r.kind} {...tipProps(r.place, note(r), i, 'listitem')}>
                <svg viewBox="-7 -7 14 14" aria-hidden="true"><circle class={dotClass(r)} r={scaleR(r.companies).toFixed(2)} /></svg>
                <span aria-hidden="true">{r.place} {num(r.companies)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p class="ins-map-line">
        {fill(w.reach, { places: map.totals.places, companies: map.totals.companies })}
        {map.unknown ? <> <span data-unknown="">{fill(w.unknown, { companies: map.unknown.companies })}</span></> : null}
      </p>
    </div>
  );
}
