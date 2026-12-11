// The answer parts the composed view draws beyond its first set (OWNER-1041, design sec 2 and 7): facts (label and value rows, one side or two),
// flags (one group per Insights flag, with the companies that carry it), next (question chips) and bars (a bar chart of groups). Every string is a Preact text node, so a name
// that looks like markup is drawn as text. A part with nothing to show draws nothing. Clickable names reuse GraphTarget and List unchanged.
import type { BoundBlock, TableCell } from '../contracts/card';
import { GraphTarget, List } from './cardRows';
import { CARD_TEXT } from './cardStrings';
import { useGenUi } from './context';
import { fill } from './strings';

const EN_DASH = '–';
/** A value longer than this takes the whole row under its label. */
const LONG = 24;

const cellText = (c: TableCell | undefined): string => (c === undefined ? '' : typeof c === 'string' ? c : c.text);

function Cell({ c }: { c: TableCell | undefined }) {
  if (c === undefined || cellText(c) === '') return <>{EN_DASH}</>;
  if (typeof c === 'string') return <>{c}</>;
  return <GraphTarget id={c.node} lit={{ nodes: [c.node], edges: [] }} className="gu-row-hit">{c.text}</GraphTarget>;
}

/** Label and value rows. No side: one company's facts. Two sides: the two names head the columns and each row holds one value under each. */
export function FactsView({ b }: { b: Extract<BoundBlock, { k: 'facts' }> }) {
  const compare = b.sides.length >= 2;
  const width = compare ? 2 : 1;
  // a row is drawn only when at least one of its values is non-empty
  const rows = b.rows.filter((r) => Array.from({ length: width }, (_, i) => cellText(r.cells[i])).some((t) => t !== ''));
  if (rows.length === 0) return null;
  return (
    <div class={compare ? 'gu-cv-block gu-cv-facts is-compare' : 'gu-cv-block gu-cv-facts'}>
      {compare ? (
        <div class="gu-cv-sides">
          {b.sides.slice(0, 2).map((s) => <GraphTarget key={s.id} id={s.id} lit={s.lit} className="gu-cv-side">{s.text}</GraphTarget>)}
        </div>
      ) : null}
      <dl class="gu-cv-fact-list">
        {rows.map((r, i) => {
          const long = !compare && cellText(r.cells[0]).length > LONG;
          return (
            <div key={i} class={long ? 'gu-cv-fact is-long' : 'gu-cv-fact'}>
              <dt class="gu-cv-fact-label">{r.label}</dt>
              {Array.from({ length: width }, (_, j) => (
                <dd key={j} class="gu-cv-fact-value">
                  {compare ? <span class="gu-cv-fact-side">{b.sides[j]!.text}</span> : null}
                  <Cell c={r.cells[j]} />
                </dd>
              ))}
            </div>
          );
        })}
      </dl>
    </div>
  );
}

/** One group per flag that has companies to show: its title, why it is there, the companies. A weak signal says so in words and in a dashed edge. */
export function FlagsView({ b }: { b: Extract<BoundBlock, { k: 'flags' }> }) {
  const items = b.items.filter((it) => it.rows.length > 0);
  if (items.length === 0) return null;
  return (
    <div class="gu-cv-block gu-cv-flags">
      {items.map((it, i) => (
        <section key={`${it.flag}:${i}`} class={it.weak ? 'gu-cv-flag is-weak' : 'gu-cv-flag'} data-flag={it.flag} aria-label={it.title}>
          <div class="gu-cv-flag-head">
            <h5 class="gu-cv-flag-title">{it.title}</h5>
            {it.weak ? <span class="gu-cv-tag">{CARD_TEXT.weakSignal}</span> : null}
          </div>
          <p class="gu-cv-flag-reason">{it.reason}</p>
          <List rows={it.rows} />
          {it.note ? <p class="gu-cv-note">{it.note}</p> : null}
        </section>
      ))}
      <p class="gu-cv-caveat">{CARD_TEXT.flagCaveat}</p>
    </div>
  );
}

/** Questions to ask next. A click asks it as if the visitor had typed it; with no way to ask, the questions are a plain list. */
export function NextView({ b }: { b: Extract<BoundBlock, { k: 'next' }> }) {
  const { onAsk } = useGenUi();
  if (b.items.length === 0) return null;
  return (
    <div class="gu-cv-block gu-cv-next">
      <p class="gu-cv-next-title">{b.title}</p>
      {onAsk ? (
        <ul class="gu-cv-chips">
          {b.items.map((q, i) => (
            <li key={i}>
              <button type="button" class="gu-cv-chip" aria-label={fill(CARD_TEXT.askChip, { question: q })} onClick={() => onAsk(q)}><span class="gu-cv-chip-text">{q}</span></button>
            </li>
          ))}
        </ul>
      ) : (
        <ul class="gu-cv-chips is-plain">
          {b.items.map((q, i) => <li key={i} class="gu-cv-chip-plain">{q}</li>)}
        </ul>
      )}
    </div>
  );
}

type Bars = Extract<BoundBlock, { k: 'bars' }>;
/** A bar's length is its value, or nothing: a value that is not a positive number is a bar of no length. */
const length = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);

/**
 * A bar chart of groups: a caption, one row per bar (label, bar, figure), then the scope line. The page builds every word and figure; the view only
 * draws them and never formats a number: `value` sets a length, `text` is what is printed. The scale runs from zero to the longest drawn bar, Others
 * included, so no axis is cut. A row with companies to light is a graph target; a row without is plain.
 */
export function BarsView({ b }: { b: Bars }) {
  const max = Math.max(0, ...b.bars.map((x) => length(x.value)));
  if (b.bars.length === 0 || max === 0) return null;
  return (
    <figure class={b.bars.length <= 3 ? 'gu-cv-block gu-cv-bars is-few' : 'gu-cv-block gu-cv-bars'} data-part="bars" data-mode={b.mode}>
      <figcaption class="gu-cv-bars-cap">{b.title}</figcaption>
      <ol class="gu-cv-bars-list">
        {b.bars.map((x, i) => {
          const len = length(x.value);
          const inside = (
            <>
              <span class="gu-cv-bars-label"><bdi>{x.label}</bdi></span>
              <span class="gu-cv-bars-track" aria-hidden="true">
                {len > 0 ? <span class={x.others ? 'gu-cv-fill is-others' : 'gu-cv-fill'} style={{ width: `${Math.round((len / max) * 10000) / 100}%` }} /> : null}
              </span>
              <span class="gu-cv-bars-fig">{x.text}</span>
            </>
          );
          return (
            <li key={`${x.label}:${i}`} class={x.others ? 'gu-cv-bars-row is-others' : 'gu-cv-bars-row'} aria-label={x.aria}>
              {x.lit && x.lit.nodes.length > 0
                ? <GraphTarget lit={x.lit} className="gu-cv-bars-hit" label={x.aria}>{inside}</GraphTarget>
                : <div class="gu-cv-bars-hit is-plain">{inside}</div>}
            </li>
          );
        })}
      </ol>
      {b.scope ? <p class="gu-cv-scope">{b.scope}</p> : null}
    </figure>
  );
}
