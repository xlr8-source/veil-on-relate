// What the components need from the graph, and nothing more. GraphView (task S3b) has these three methods, so it fits
// this type as it stands; until it is merged the tests use a double that records the calls.
import type { NodeId, Sync } from '../contracts/ui';

export interface GraphDriver {
  /** Highlight, glow order and focus, all at once. The one way a component changes what the graph shows. */
  apply(sync: Sync): void;
  zoomTo(id: NodeId): void;
  /** Where a node is on screen, or null when it is not drawn. Read by the mascot, never used to draw a guide line. */
  screenPos(id: NodeId): { x: number; y: number } | null;
}
