// The pieces every card is made of: the shell with its stagger index, the parts that build in one after another, the
// source line, the counter and the range track.
import type { ComponentChildren, CSSProperties, HTMLAttributes, ButtonHTMLAttributes } from 'preact';
import { Glyph, kindStyle } from '../graph/KindGlyph';
import type { NodeKind } from '../graph/kinds';
import { useGenUi } from './context';
import { useCountUp, useReducedMotion } from './motion';
import { T } from './strings';
import './genui.css';

/** Five cards start inside 480 ms, so the index stops at the fifth. A card has at most eight staggered parts. */
export const MAX_CARD_INDEX = 4;
export const MAX_PART = 7;

export const partStyle = (n: number): CSSProperties => ({ '--part': String(Math.min(n, MAX_PART)) }) as CSSProperties;

/** One part of a card: it builds in `n` steps after the shell. The content is in the markup from the first frame. */
export function Part({ n, class: cls = '', tag: Tag = 'div', children, ...rest }: { n: number; class?: string; tag?: 'div' | 'p' | 'ol' | 'ul' | 'header' | 'footer'; children?: ComponentChildren } & HTMLAttributes<HTMLElement>) {
  const P = Tag as 'div';
  return (
    <P {...(rest as HTMLAttributes<HTMLDivElement>)} class={`gu-part ${cls}`.trim()} data-part={String(Math.min(n, MAX_PART))} style={partStyle(n)}>
      {children}
    </P>
  );
}

export interface CardProps {
  kind: string;
  id: string;
  title: string;
  index: number;
  aside?: ComponentChildren;
  truncated?: boolean;
  /** How many body parts the card has: the source line builds in after them. */
  parts: number;
  /** Show the tools line. Off for the answer, whose claims carry their own source. */
  source?: boolean;
  class?: string;
  children?: ComponentChildren;
}

export function Card({ kind, id, title, index, aside, truncated = false, parts, source = true, class: cls = '', children }: CardProps) {
  const reduced = useReducedMotion();
  return (
    <section
      class={`gu-card gu-card-${kind} ${cls}`.trim()} data-genui-card="" data-kind={kind} data-key={id}
      data-motion={reduced ? 'reduced' : 'full'} style={{ '--card': String(Math.min(index, MAX_CARD_INDEX)) } as CSSProperties}
    >
      <Part n={1} tag="header" class="gu-card-head">
        <h3 class="gu-title type-title">{title}</h3>
        {aside}
      </Part>
      {children}
      {truncated ? <Part n={parts + 2} tag="p" class="gu-cut">{T.cut}</Part> : null}
      {source ? <SourceLine n={parts + 2} /> : null}
    </section>
  );
}

/** Plain names for the tools a card can name. Anything else is "the query": a raw tool name is never shown (ruling T7). */
const TOOL_WORDS: Record<string, string> = { owners_of: T.sourceOwnersQuery, view_owners: T.sourceOwnersQuery };

/**
 * The query behind a card in plain words, each name once ("the owners query, the query"). On the fictional demo world it ends with
 * "demo data", so an answer worked out there never reads as a live source; a replay ends with the set it was made on (FX0d).
 */
export function sourceWords(tools: string[], recorded = false): string {
  const names = [...new Set(tools.map((t) => TOOL_WORDS[t] ?? T.sourceOtherQuery))];
  if (recorded) return [...names, T.sourceRecorded].join(', ');
  return [...names, T.sourceDemo].join(', ');
}

/** "Source: the owners query". With no tool named the card says so and marks itself unsupported: never a bare fact. */
export function SourceLine({ n }: { n: number }) {
  const { tools, recorded } = useGenUi();
  const ok = tools.length > 0;
  return (
    <Part n={n} tag="p" class={`gu-source${ok ? '' : ' is-unsupported'}`} data-source="" data-supported={ok ? 'true' : 'false'}>
      {ok ? `${T.source}: ${sourceWords(tools, recorded)}` : T.noSource}
    </Part>
  );
}

/** A number that counts up. The real value is in the markup from the first frame, the moving digits are hidden from a screen reader. */
export function Counter({ value, from = 0, go = true }: { value: number; from?: number; go?: boolean }) {
  const shown = useCountUp(value, from, go);
  // The width is the widest the digits will ever be (the final value, or the start if that is wider), so counting never moves the text.
  const width = Math.max(String(value).length, String(from).length);
  return (
    <span class="gu-count">
      <span class="gu-count-real gu-sr-only">{String(value)}</span>
      <span class="gu-count-live" aria-hidden="true" style={{ minWidth: `${width}ch` }}>{String(shown)}</span>
    </span>
  );
}

const pct = (n: number) => `${Number(n.toFixed(2))}%`;

/**
 * A track from 0 to the scale that reads the way the words do (RV43): solid from 0 to the band's lower bound (what is certain), then the
 * rest of the band, lower to upper bound, in a lighter tint (what is uncertain), then empty track. "75 percent or more" is solid to 75
 * and light from 75 to 100. An exact figure has no light part; a band that starts at 0 has no solid part.
 */
export function RangeBar({ lo, hi, scale = 10000, class: cls = '' }: { lo: number; hi: number; scale?: number; class?: string }) {
  const left = Math.min(100, Math.max(0, (lo / scale) * 100));
  const right = Math.min(100, Math.max(left, (hi / scale) * 100));
  return (
    <span class={`gu-range ${cls}`.trim()} aria-hidden="true">
      {left > 0 ? <span class="gu-range-solid" style={{ width: pct(left) }} /> : null}
      {right > left || left === 0 ? <span class="gu-range-fill" style={{ left: pct(left), width: pct(right - left) }} /> : null}
    </span>
  );
}

/** A node's mark, the one the graph draws (graph/KindGlyph.tsx): a person a solid disc, a company a thin ring, a holding a ring with a dot, each in its kind colour. */
export function NodeDot({ kind }: { kind: NodeKind }) {
  return <Glyph kind={kind} cls="gu-dot" style={kindStyle(kind)} />;
}

export function Badge({ text }: { text: string }) {
  return <span class="gu-badge">{text}</span>;
}

/** Tactile button: the hover tint is an overlay that fades with opacity, the press moves a pixel and shrinks a hair. */
export function Btn({ children, class: cls = '', ...rest }: { class?: string; children?: ComponentChildren } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} class={`gu-btn ${cls}`.trim()}>
      <span class="gu-btn-label">{children}</span>
    </button>
  );
}
