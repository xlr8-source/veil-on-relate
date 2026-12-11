import { useId, useState } from 'preact/hooks';
import type { EdgeChip, MiniGraph, NodeChip, NodeId } from '../contracts/ui';
import { GLYPH_BOX, GLYPH_R, KindMarks, kindStyle } from '../graph/KindGlyph';
import { nodeKinds } from '../graph/kinds';
import { Card, Part } from './card';
import { useGenUi } from './context';
import { layoutMiniGraph, MINI_H, MINI_W, type Pt } from './layout';
import { useReducedMotion } from './motion';
import { T } from './strings';

/** Nodes stagger from the centre outward, up to this step, so a card of sixty still settles quickly. */
const MAX_ORDER_STEP = 6;
/** The outer radius of a node's marks, from the glyph itself (graph/KindGlyph.tsx: the disc fills r GLYPH_R of a GLYPH_BOX square, centred). */
const NODE_R = GLYPH_R;
const MARK_SHIFT = `translate(${-GLYPH_BOX / 2} ${-GLYPH_BOX / 2})`;
const MAX_LABEL = 22;
/** A label this close to the side starts (or ends) at its node, so it never runs out of the card. */
const LABEL_EDGE = 100;

const short = (s: string) => (s.length > MAX_LABEL ? `${s.slice(0, MAX_LABEL - 1)}…` : s);

/** A soft arc between two nodes, ending at the edge of the target dot so the arrowhead is not hidden under it. */
function arc(a: Pt, b: Pt, bend: number): { d: string; mid: Pt } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / len, uy = dy / len;
  const mx = (a.x + b.x) / 2 - uy * len * bend, my = (a.y + b.y) / 2 + ux * len * bend;
  const ex = b.x - ux * (NODE_R + 3), ey = b.y - uy * (NODE_R + 3);
  const sx = a.x + ux * (NODE_R + 1), sy = a.y + uy * (NODE_R + 1);
  return { d: `M${sx.toFixed(1)} ${sy.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`, mid: { x: mx, y: my } };
}

export function MiniGraphView({ c, index }: { c: MiniGraph; index: number }) {
  const { hub } = useGenUi();
  const reduced = useReducedMotion();
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, '');
  const [hot, setHot] = useState<NodeId | null>(null);
  const lay = layoutMiniGraph(c);
  const kinds = nodeKinds(c);
  const cx = MINI_W / 2, cy = MINI_H / 2;
  // Crop the view to the drawing, with room above for the halo and below for the labels, so a card has no dead space.
  const ys = Object.values(lay.pos).map((p) => p.y);
  const top = ys.length ? Math.min(...ys) - 18 : 0;
  const bottom = ys.length ? Math.max(...ys) + 30 : MINI_H;
  const viewTop = Math.max(0, Math.min(top, bottom - 90));
  const viewH = Math.max(90, bottom - viewTop);
  const incident = (id: NodeId) => c.edges.filter((e) => e.src === id || e.dst === id).map((e) => e.id);
  const lit = new Set<NodeId>();
  if (hot) { lit.add(hot); for (const e of c.edges) { if (e.src === hot) lit.add(e.dst); if (e.dst === hot) lit.add(e.src); } }
  const labelAll = c.nodes.length <= 14;
  /** The node, then the far end of each of its links, so the graph never draws a lit link between two dimmed nodes. */
  const withEnds = (id: NodeId): NodeId[] => {
    const ids = [id];
    for (const e of c.edges) {
      if (e.src === id && !ids.includes(e.dst)) ids.push(e.dst);
      if (e.dst === id && !ids.includes(e.src)) ids.push(e.src);
    }
    return ids;
  };
  const enter = (n: NodeChip) => { setHot(n.id); hub.hover({ do: 'highlight', nodes: withEnds(n.id), edges: incident(n.id) }); };
  const leave = () => { setHot(null); hub.hover(null); };
  const nameOf = (id: NodeId) => c.nodes.find((n) => n.id === id)?.text ?? id;
  // AI-T2c: a link of 25 to 50 percent is significant, not control, so no link says "controls"; every CONTROLS link is a PSC registration
  const edgeLine = (e: EdgeChip) => `${nameOf(e.src)} ${e.type === 'CONTROLS' ? 'has significant control of' : 'is an officer of'} ${nameOf(e.dst)}${e.text ? `: ${e.text}` : ''}`;
  const aria = `${c.title}: ${c.nodes.length} ${c.nodes.length === 1 ? 'node' : 'nodes'}, ${c.edges.length} ${c.edges.length === 1 ? 'link' : 'links'}`;
  return (
    <Card kind="mini_graph" id={c.key} title={c.title} index={index} truncated={c.truncated} parts={2} class={`gu-mini-${c.layout}`}>
      <Part n={2} class="gu-mini-wrap">
        <svg class="gu-mini" viewBox={`0 ${viewTop} ${MINI_W} ${viewH}`} role="group" aria-label={aria} focusable="false">
          <defs>
            <marker id={`${uid}-arrow`} viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path class="gu-arrow" d="M0.5 0.8 L7 4 L0.5 7.2 Z" />
            </marker>
          </defs>
          <g class="gu-mini-edges">
            {c.edges.map((e) => {
              const a = lay.pos[e.src], b = lay.pos[e.dst];
              if (!a || !b) return null;
              const bend = e.type === 'OFFICER_OF' ? -0.16 : 0.16;
              const dim = hot !== null && e.src !== hot && e.dst !== hot;
              const on = hot !== null && !dim;
              return (
                <g key={e.id} class={`gu-medge is-${e.type === 'CONTROLS' ? 'controls' : 'officer'}${dim ? ' is-dim' : ''}${on ? ' is-on' : ''}`} data-edge={e.id}>
                  <path d={arc(a, b, bend).d} markerEnd={`url(#${uid}-arrow)`} />
                  <title>{edgeLine(e)}</title>
                </g>
              );
            })}
          </g>
          <g class="gu-mini-nodes">
            {c.nodes.map((n) => {
              const p = lay.pos[n.id]!;
              const focus = c.focus === n.id;
              const dim = hot !== null && !lit.has(n.id);
              const order = Math.min(lay.order[n.id] ?? 0, MAX_ORDER_STEP);
              return (
                <g key={n.id} transform={`translate(${p.x} ${p.y})`}>
                  <g
                    class={`gu-mnode${focus ? ' is-focus' : ''}${dim ? ' is-dim' : ''}`}
                    data-node={n.id} data-focus={focus ? 'true' : 'false'} data-settle={reduced ? 'still' : 'moving'}
                    style={{ ...kindStyle(kinds.get(n.id)!), '--sx': `${cx - p.x}px`, '--sy': `${cy - p.y}px`, '--order': String(order) }}
                    tabindex={0} role="button" aria-label={`${T.zoomTo} ${n.text}`}
                    onClick={() => hub.dispatch({ do: 'zoom', node: n.id })}
                    onKeyDown={(ev: KeyboardEvent) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); hub.dispatch({ do: 'zoom', node: n.id }); } }}
                    onMouseEnter={() => enter(n)} onMouseLeave={leave} onFocus={() => enter(n)} onBlur={leave}
                  >
                    {focus ? <circle class="gu-mnode-halo" r={NODE_R + 6} /> : null}
                    <circle class="gu-mnode-ring" r={NODE_R + 8} />
                    <circle class="gu-mnode-hit" r={NODE_R + 4} />
                    <g class="gu-mnode-dot"><g transform={MARK_SHIFT}><KindMarks kind={kinds.get(n.id)!} /></g></g>
                    {labelAll || focus || hot === n.id ? (
                      <text class="gu-mnode-label" y={NODE_R + 15} text-anchor={p.x < LABEL_EDGE ? 'start' : p.x > MINI_W - LABEL_EDGE ? 'end' : 'middle'} x={p.x < LABEL_EDGE ? -NODE_R : p.x > MINI_W - LABEL_EDGE ? NODE_R : 0}>{short(n.text)}</text>
                    ) : null}
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
        <ul class="gu-sr-only">
          {c.nodes.map((n) => <li key={n.id}>{n.text}{n.sub ? `, ${n.sub}` : ''}</li>)}
          {c.edges.map((e) => <li key={e.id}>{edgeLine(e)}</li>)}
        </ul>
      </Part>
    </Card>
  );
}
