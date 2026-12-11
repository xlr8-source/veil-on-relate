// The marks the info pages draw with (About, How it works): a node as the graph draws it. A person is a disc, a company a ring, a holding a
// ring with a dot; a lit one takes the chain colour. SVG only, coloured by about.css (.pg-*), so both themes follow the tokens.
export type MarkKind = 'person' | 'company' | 'holding';

export function Node({ kind, x, y, lit = false, r = 6 }: { kind: MarkKind; x: number; y: number; lit?: boolean; r?: number }) {
  return (
    <g class={`pg-node pg-${kind}${lit ? ' is-lit' : ''}`}>
      <circle class="pg-node-body" cx={x} cy={y} r={r} />
      {kind === 'holding' ? <circle class="pg-node-dot" cx={x} cy={y} r={r / 3} /> : null}
    </g>
  );
}
