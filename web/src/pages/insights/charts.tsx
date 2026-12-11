// The small charts of the Insights page and the helpers every card shares. The focusable parts expose their label and value as an accessible name.
// Exported for the People section (R6): Cols, HBars, Top3 (here), QueryToggle (QueryToggle.tsx), TileFrame (Tiles.tsx).
import type { ComponentChildren, JSX } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import uiText from '../../../../contracts/ui_text.json';
import type { Read } from '../../insights/model';
import type { InsightQuery } from '../../insights/queries';

export const W = uiText.insights;

/** 7711 -> "7,711". */
export const num = (n: number): string => n.toLocaleString('en-GB');
/** A share of the whole to one decimal place, with the sign: pct(1, 8) is "12.5%". */
export const pct = (part: number, of: number): string => `${((part / of) * 100).toFixed(1)}%`;

/** A ui_text template with its slots filled, or null when a slot has no value: a sentence is drawn whole or not at all, never with a hole in it. */
export function fill(template: string, slots: Record<string, string | number | null | undefined>): string | null {
  let missing = false;
  const text = template.replace(/\{(\w+)\}/g, (_m, key: string) => {
    const v = slots[key];
    if (v === null || v === undefined) { missing = true; return ''; }
    return typeof v === 'number' ? num(v) : v;
  });
  return missing ? null : text;
}

// ---- the life of a chart: its tooltip and its entrance ----
/** The note of a chart part: its count and its share of the chart ("1,204 (12.5% of the chart)"), with the series name first for a column that holds two series. No share for an empty chart. */
export function tipNote(count: number, total: number, series?: string): string {
  const base = total > 0 ? fill(W.tip.note, { count, percent: pct(count, total) })! : num(count);
  return series ? `${series}: ${base}` : base;
}

/** The attributes of a part that has a tooltip (tips.ts). `stop` is its place in its chart's keyboard group (the first part is the tab stop, the others take the arrow keys); with no `stop` the part is hover only. */
export function tipProps(title: string, note: string, stop?: number, role: 'img' | 'listitem' = 'img'): Record<string, string | number> {
  const part = { 'data-tip': title, 'data-tip-note': note };
  if (stop === undefined) return part;
  return { ...part, tabindex: stop === 0 ? 0 : -1, role, 'aria-label': `${title}: ${note}` };
}

/**
 * The body of a chart that enters when it scrolls into view: hidden (`data-anim="wait"`, insights.css) until half a screen's worth of it is seen, then `go` plays once. Under
 * prefers-reduced-motion, or with no IntersectionObserver, it never sets the attribute: the chart is just drawn. The attribute is set before the first paint, so there is no flash.
 */
export function Reveal({ class: cls, children }: { class: string; children?: ComponentChildren }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.setAttribute('data-anim', 'wait');
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      requestAnimationFrame(() => el.setAttribute('data-anim', 'go'));
    }, { threshold: 0.25 });
    io.observe(el);
    return () => { io.disconnect(); el.removeAttribute('data-anim'); };
  }, []);
  return <div class={cls} ref={ref}>{children}</div>;
}

// ---- the state of a card ----
export type StateKey = 'waiting' | 'not_run' | 'empty' | 'failed' | 'too_large' | 'read_only' | 'unavailable';
export type ReadMap = Partial<Record<InsightQuery | 'counts_nodes' | 'counts_rels', Read<unknown>>>;

/**
 * Why a card has no figure, from the reads it needs (a read that is not in the map is not waited for). A read that failed beats one that is still to come, because a card with a
 * failure will not fill by waiting. `unavailable` is a card whose reads are fine but whose piece the shaper withheld. `retry` is the read to run again, only for a failed read.
 */
export function cardState(reads: readonly (Read<unknown> | undefined)[]): { key: StateKey; retry: string | null } {
  const mine = reads.filter((r): r is Read<unknown> => !!r);
  const failed = mine.find((r) => r.status === 'error');
  if (failed) {
    const key: StateKey = failed.error === 'read_only' ? 'read_only' : failed.error === 'too_large' ? 'too_large' : 'failed';
    return { key, retry: key === 'read_only' ? null : failed.query };
  }
  if (mine.some((r) => r.status === 'waiting')) return { key: 'waiting', retry: null };
  if (mine.some((r) => r.status === 'not_run')) return { key: 'not_run', retry: null };
  if (mine.some((r) => r.status === 'empty')) return { key: 'empty', retry: null };
  return { key: 'unavailable', retry: null };
}

/** The word of a card that has no figure, at the height of the card, with a Retry when its read can be run again. */
export function StateBody({ reads, onRetry, className = '' }: { reads: readonly (Read<unknown> | undefined)[]; onRetry?: (id: string) => void; className?: string }): JSX.Element {
  const s = cardState(reads);
  return (
    <div class={`ins-state ${className}`.trim()} data-state={s.key} role="status">
      <span>{W.states[s.key]}</span>
      {s.retry && onRetry ? <button type="button" class="ins-link-btn" data-retry="" onClick={() => onRetry(s.retry!)}>{W.states.retry}</button> : null}
    </div>
  );
}

// ---- columns ----
export interface ColDatum { label: string; values: number[]; hi?: boolean }

/** Columns, each with its value on top. `outline` is the index of the series drawn as an outline (the second series of a pair). Bars share one scale, the largest value of the chart.
 *  `series` names each value of a column that holds more than one in the tooltip and accessible name. */
export function Cols({ data, outline = 1, wrap = false, scale = 76, series }: { data: readonly ColDatum[]; outline?: number; wrap?: boolean; scale?: number; series?: readonly string[] }): JSX.Element {
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  // the share of a bar is a share of its own series (the sum of that value over every column)
  const sums = data.reduce<number[]>((acc, d) => { d.values.forEach((v, i) => { acc[i] = (acc[i] ?? 0) + v; }); return acc; }, []);
  let stop = 0;
  return (
    <ul class={`ins-cols${wrap ? ' wrap' : ''}`} data-tipgroup="">
      {data.map((d, c) => (
        <li key={d.label} class={`ins-col${d.hi ? ' hi' : ''}`} style={`--i:${c}`}>
          <div class="ins-bars">
            {d.values.map((v, i) => (
              <span key={i} class={`ins-bar${d.values.length > 1 && i === outline ? ' b2' : ''}`} {...tipProps(d.label, tipNote(v, sums[i] ?? 0, d.values.length > 1 ? series?.[i] : undefined), stop++)}>
                <span class="v">{num(v)}</span>
                <i aria-hidden="true" style={{ height: `${Math.round((v / max) * scale)}px` }} />
              </span>
            ))}
          </div>
          <span class="ins-x">{d.label}</span>
        </li>
      ))}
    </ul>
  );
}

// ---- ranked horizontal bars ----
export interface HBarDatum { label: string; value: number; hi?: boolean }

export function HBars({ data }: { data: readonly HBarDatum[] }): JSX.Element {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((n, d) => n + d.value, 0);
  return (
    <ul class={`ins-hbars${data.length <= 3 ? ` n${data.length}` : ''}`} data-tipgroup="">
      {data.map((d, i) => (
        <li key={d.label} class={`ins-hbar${d.hi ? ' hi' : ''}`} style={`--i:${i}`} {...tipProps(d.label, tipNote(d.value, total), i, 'listitem')}>
          <span class="name" aria-hidden="true">{d.label}</span>
          <span class="track" aria-hidden="true"><i style={{ width: `${(d.value / max) * 100}%` }} /></span>
          <b class="val" aria-hidden="true">{num(d.value)}</b>
        </li>
      ))}
    </ul>
  );
}

// ---- the worst three ----
/** `id` is the company or person id (drawn beside the name unless `showId` is false: a row that is a pair, not a record, has no id to show). */
export interface Top3Row { id: string; name: string; how: string; showId?: boolean }

/** A short ranked list, each row a button that picks it into the pane when `onPick` is given (a company), else plain text (a person: there is no pane for one). `empty` is the line when there is none. */
export function Top3({ title, rows, empty, onPick }: { title: string; rows: readonly Top3Row[]; empty: string; onPick?: (id: string) => void }): ComponentChildren {
  return (
    <div class="ins-top3">
      <h4>{title}</h4>
      {rows.length === 0 ? <p class="ins-top-note">{empty}</p> : (
        <ul>
          {rows.map((r) => (
            <li key={r.id}>
              {onPick ? (
                <button type="button" class="ins-pick" data-pick={r.id} onClick={() => onPick(r.id)}>
                  <b>{r.name}</b>
                  <span class="ins-mono">{r.id}</span>
                </button>
              ) : (
                <span class="ins-pick plain">
                  <b>{r.name}</b>
                  {r.showId === false ? null : <span class="ins-mono">{r.id}</span>}
                </span>
              )}
              <span class="ins-how">{r.how}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "3 flags" and "1 flag". */
export const flagsWord = (count: number): string => fill(count === 1 ? W.tiles.flags_one : W.tiles.flags_many, { count })!;
