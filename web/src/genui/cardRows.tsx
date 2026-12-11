// The clickable rows the composed view and its parts share (moved out of composed.tsx so cardParts.tsx can use them without an import loop).
// composed.tsx re-exports GraphTarget and List. A row lights its nodes on the graph through the hub, exactly as before: no new graph behaviour here.
import type { ComponentChildren } from 'preact';
import type { RankedRow } from '../contracts/card';
import type { Refs } from '../contracts/ui';
import { useGenUi } from './context';

/** A button that lights `lit` on the graph. `id` is the one node it stands for (a group of nodes has none); `label` is its accessible name when its words are not enough. */
export function GraphTarget({ id, lit, className, label, children }: { id?: string; lit: Refs; className: string; label?: string; children: ComponentChildren }) {
  const { hub } = useGenUi();
  return (
    <button
      type="button" class={className} data-node={id} aria-label={label}
      onClick={() => hub.show(lit)} onMouseEnter={() => hub.hover({ do: 'highlight', ...lit })} onMouseLeave={() => hub.hover(null)}
      onFocus={() => hub.hover({ do: 'highlight', ...lit })} onBlur={() => hub.hover(null)}
    >
      {children}
    </button>
  );
}

function Row({ r, index, max }: { r: RankedRow; index: number; max: number }) {
  const lit = { nodes: r.lit?.nodes ?? [r.id], edges: r.lit?.edges ?? [] };
  const bar = r.value !== undefined && max > 0;
  return (
    <li class="gu-cv-item">
      <GraphTarget id={r.id} lit={lit} className={bar ? 'gu-cv-hit' : 'gu-cv-hit is-plain'}>
        <span class="gu-cv-rank">{index + 1}</span>
        <span class="gu-cv-name">{r.name}</span>
        <span class="gu-cv-kind">{r.kind}</span>
        {bar ? <span class="gu-cv-bar" aria-hidden="true"><span class="gu-cv-fill" style={{ width: `${Math.max(2, Math.round((r.value! / max) * 100))}%` }} /></span> : null}
        <span class={bar ? 'gu-cv-figure' : 'gu-cv-figure is-text'}>{r.text}</span>
      </GraphTarget>
    </li>
  );
}

export function List({ rows }: { rows: RankedRow[] }) {
  const max = Math.max(0, ...rows.map((r) => r.value ?? 0));
  return <ol class="gu-cv-list">{rows.map((r, i) => <Row key={`${r.id}:${i}`} r={r} index={i} max={max} />)}</ol>;
}
