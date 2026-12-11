// Wraps the graph driver the chat holds, for the phone sheet: when an answer lights the graph (or zooms it) the page is told first, so it can
// bring a full-height sheet back to half and move the camera's cover BEFORE the graph moves, and the lit chain lands in the visible part.
import type { Sync } from '../../../contracts/ui';
import type { GraphDriver } from '../../../genui';

const isAnswer = (s: Sync): boolean => s.highlight.nodes.length > 0 || s.highlight.edges.length > 0 || s.glow.length > 0 || s.focus !== null;

export function wrapForSheet(d: GraphDriver, onAnswer: () => void): GraphDriver {
  return {
    apply(sync) {
      if (isAnswer(sync)) onAnswer();
      d.apply(sync);
    },
    zoomTo(id) {
      onAnswer();
      d.zoomTo(id);
    },
    screenPos: (id) => d.screenPos(id),
  };
}
