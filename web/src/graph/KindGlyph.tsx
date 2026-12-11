// A kind's mark, drawn the way the graph's node program draws it (visuals.ts RING_MODE, kinds.ts KIND_LOOK): a solid disc (Person), a ring round the
// stage colour (Company), a ring with a centre dot (Holding), in the kind's own colour (--gc-kind, set from KIND_LOOK[kind].token). It is the one
// source of the shapes: the graph legend and the cards of the AI pane (genui NodeDot, mini graph) both draw from it. Tokens only, in legend.css.
import type { CSSProperties } from 'preact';
import { KIND_LOOK, type NodeKind } from './kinds';
import './legend.css';

/** The colour of a kind as the inline style the marks read: the token the graph draws that kind in. */
export const kindStyle = (kind: NodeKind): CSSProperties => ({ '--gc-kind': `var(${KIND_LOOK[kind].token})` }) as CSSProperties;

/** The glyph's box (a square, GLYPH_BOX across) and the outer radius of its marks: a card that draws the marks round a node centres and sizes from these. */
export const GLYPH_BOX = 12;
export const GLYPH_R = 5;
const C = GLYPH_BOX / 2;

/** The circles of one kind in a GLYPH_BOX square (the legend's own markup): the disc, or the ring with its dot. */
export const KindMarks = ({ kind }: { kind: NodeKind }) => {
  const ring = KIND_LOOK[kind].ring;
  return (
    <>
      {ring === 0 ? <circle class="gc-glyph-disc" cx={C} cy={C} r={GLYPH_R} /> : <circle class="gc-glyph-ring" cx={C} cy={C} r="4.05" />}
      {ring === 2 ? <circle class="gc-glyph-dot" cx={C} cy={C} r="1.5" /> : null}
    </>
  );
};

/** The legend's glyph: the marks in their own small svg. `cls` and `style` let a card size it and give it the kind colour. */
export const Glyph = ({ kind, cls, style }: { kind: NodeKind; cls?: string; style?: CSSProperties }) => (
  <svg class={cls ? `gc-glyph ${cls}` : 'gc-glyph'} style={style} viewBox={`0 0 ${GLYPH_BOX} ${GLYPH_BOX}`} aria-hidden="true">
    <KindMarks kind={kind} />
  </svg>
);
