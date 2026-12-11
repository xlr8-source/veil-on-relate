import type { Action, BandBar, BandChart } from '../contracts/ui';
import { Btn, Card, Counter, Part, RangeBar } from './card';
import { useGenUi } from './context';
import { T } from './strings';

/** A text like "38 companies" keeps its words; only the leading number counts. */
function CountText({ bar }: { bar: BandBar }) {
  const lead = bar.value !== null ? String(bar.value) : null;
  if (lead === null || !bar.text.startsWith(lead)) return <span class="gu-bar-text">{bar.text}</span>;
  return (
    <span class="gu-bar-text">
      <Counter value={bar.value!} />{bar.text.slice(lead.length)}
    </span>
  );
}

export function BandChartView({ c, index }: { c: BandChart; index: number }) {
  const { hub } = useGenUi();
  /** Hover lights what the click would: a highlight Action as it is, otherwise the bar's own node and edges. */
  const hoverAction = (b: BandBar): Action | null => {
    if (b.on_click?.do === 'highlight') return b.on_click;
    const nodes = b.node ? [b.node.id] : [];
    return nodes.length || b.edge_ids.length ? { do: 'highlight', nodes, edges: b.edge_ids } : null;
  };
  return (
    <Card kind="band_chart" id={c.key} title={c.title} index={index} truncated={c.truncated} parts={c.mode === 'band' ? 2 : 1}>
      <Part n={2} tag="ul" class="gu-bars">
        {c.bars.map((b, i) => {
          const hover = hoverAction(b);
          const live = b.on_click !== null;
          const mark = (
            <>
              <span class="gu-bar-label">{b.label}</span>
              <RangeBar lo={b.lo} hi={b.hi} scale={c.scale_max} class={`gu-range-bar gu-range-${c.mode}`} />
              {c.mode === 'count' ? <CountText bar={b} /> : <span class="gu-bar-text">{b.text}</span>}
            </>
          );
          return (
            <li
              key={b.key} class="gu-bar" data-bar={b.key} style={{ '--bar': String(Math.min(i, 7)) }}
              onMouseEnter={() => hover && hub.hover(hover)} onMouseLeave={() => hover && hub.hover(null)}
            >
              {live ? (
                <button
                  type="button" class="gu-bar-hit" data-control="bar" onClick={() => hub.dispatch(b.on_click!)}
                  onFocus={() => hover && hub.hover(hover)} onBlur={() => hover && hub.hover(null)}
                >
                  {mark}
                </button>
              ) : <div class="gu-bar-hit is-plain">{mark}</div>}
            </li>
          );
        })}
      </Part>
      {c.mode === 'band' ? <Part n={3} tag="p" class="range-note">{T.rangeNoteDemo}</Part> : null}
    </Card>
  );
}
