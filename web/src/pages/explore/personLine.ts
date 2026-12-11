// What a node's line says when it is picked in the graph. A person reads inline, "Jane D., British, lives in the UK": the first name and
// last-name initial, then the nationality and country of residence exactly as the data carries them (the chip's `sub`). A value the data does
// not hold shows nothing, never a guess. Only these two fields are read: a birth, title or middle-name field, an id or a path cannot reach the screen.
import type { NodeChip } from '../../contracts/ui';

export function nodeLine(node: Pick<NodeChip, 'label' | 'text' | 'sub'>): string {
  const parts = [node.text, node.sub].map((s) => (typeof s === 'string' ? s.trim() : '')).filter((s) => s !== '');
  return parts.join(', ');
}
