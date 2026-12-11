// The decorative field on a surface: one hidden layer that fills its parent and holds the field as a still SVG. The parent must be
// positioned and should isolate, so the layer sits under its words. It takes no pointer, has no name and never moves.
import type { JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import './deco-nodes.css';
import { buildDeco, decoSvg } from './deco';
import { DECO_SURFACES } from './surfaces';
import type { DecoSurface, DecoSurfaceId } from './surfaces';

export interface DecoNodesProps {
  /** Which surface this is: picks its seed and box from the one list. */
  surface: DecoSurfaceId;
  className?: string;
}

export function DecoNodes({ surface, className }: DecoNodesProps): JSX.Element {
  const spec: DecoSurface = DECO_SURFACES[surface];
  const html = useMemo(() => decoSvg(buildDeco(spec)), [spec]);
  return (
    <span
      class={['deco-nodes', className ?? ''].filter(Boolean).join(' ')}
      data-deco={surface}
      data-anchor={spec.anchor}
      data-ground={spec.ground}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
