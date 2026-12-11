// Applying a `sync` object (highlight, glow, focus) to the graph: a pure function from data and sync to the marks every node
// and edge should show. The renderer only draws these marks. Nothing is lit that the answer did not name, and an id the data
// does not hold is reported, never invented.
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';

export const EMPTY_SYNC: Sync = Object.freeze({
  highlight: Object.freeze({ nodes: [], edges: [] }),
  glow: [],
  focus: null,
}) as Sync;

export type Mark = 'normal' | 'dim' | 'lit';
export interface NodeVis { mark: Mark; /** Position in the glow list, or null. */ glow: number | null }
export interface EdgeVis { mark: Mark; /** When the pulse reaches this edge (0 for the first), or null. */ order: number | null }

export interface GraphMarks {
  nodes: Map<string, NodeVis>;
  edges: Map<string, EdgeVis>;
  glowOrder: string[];
  focus: string | null;
  /**
   * The company the question was about (`sync.focus`), when the data holds it: drawn with an accent ring at full opacity. It is NOT a lit
   * node: the lit set is exactly `sync.highlight`, whatever the focus is, and the ring never adds a node to it (the runner's G2 ruling).
   */
  asked?: string | null;
  /** False: lit links carry no band text (the first view's marks, FX0d: a mark, not an answer). Absent: they do, as an answer's always have. */
  bands?: boolean;
  /**
   * True: lit nodes are not forced to show their name, only the asked company is (the first view's marks on the whole set, where the chain is a
   * tight knot of 1,000 nodes' worth of names). A hover still names its node. Absent: every lit node is named, as an answer's always are.
   */
  askedNameOnly?: boolean;
  /** True: these marks are a hover's on a report line (Sync.lightOnly): the picture lights what it holds and the camera stays where it is. */
  keepCamera?: boolean;
  unknown: { nodes: string[]; edges: string[] };
}

export function computeState(data: Pick<GraphData, 'nodes' | 'edges'>, sync: Sync): GraphMarks {
  const nodeIds = new Set(data.nodes.map((n) => n.id));
  const edgeIds = new Set(data.edges.map((e) => e.id));
  const unknown = { nodes: [] as string[], edges: [] as string[] };
  const noted = new Set<string>();
  const note = (list: string[], id: string) => { if (!noted.has(list === unknown.nodes ? `n${id}` : `e${id}`)) { noted.add(list === unknown.nodes ? `n${id}` : `e${id}`); list.push(id); } };

  const litNodes = new Set<string>();
  for (const id of sync.highlight.nodes) (nodeIds.has(id) ? litNodes.add(id) : note(unknown.nodes, id));
  const litEdgeSet = new Set<string>();
  for (const id of sync.highlight.edges) (edgeIds.has(id) ? litEdgeSet.add(id) : note(unknown.edges, id));
  const litEdges = [...litEdgeSet];

  const glowSet = new Set<string>();
  for (const id of sync.glow) (nodeIds.has(id) ? glowSet.add(id) : note(unknown.nodes, id));
  const glowOrder = [...glowSet];
  const glowIndex = new Map(glowOrder.map((id, i) => [id, i] as const));

  const anything = litNodes.size > 0 || litEdges.length > 0 || glowOrder.length > 0;
  const nodes = new Map<string, NodeVis>();
  for (const n of data.nodes) {
    const glow = glowIndex.get(n.id) ?? null;
    const mark: Mark = litNodes.has(n.id) ? 'lit' : anything && glow === null ? 'dim' : 'normal';
    nodes.set(n.id, { mark, glow });
  }

  const litEdgeIndex = new Map(litEdges.map((id, i) => [id, i] as const));
  const edges = new Map<string, EdgeVis>();
  for (const e of data.edges) {
    const at = litEdgeIndex.get(e.id);
    if (at === undefined) {
      edges.set(e.id, { mark: anything ? 'dim' : 'normal', order: null });
      continue;
    }
    const a = glowIndex.get(e.src);
    const b = glowIndex.get(e.dst);
    edges.set(e.id, { mark: 'lit', order: a !== undefined && b !== undefined ? Math.max(a, b) : at });
  }

  // a focus the data does not hold is reported, never invented
  if (sync.focus !== null && !nodeIds.has(sync.focus)) note(unknown.nodes, sync.focus);
  const focus = sync.focus !== null && nodeIds.has(sync.focus) ? sync.focus : null;
  return { nodes, edges, glowOrder, focus, asked: focus, unknown };
}

/**
 * The same marks with nothing dimmed: what is lit stays lit, the rest is plain. The first view uses it (BUG-EXPLORE-1127, owner #692): with no
 * selection, focus or answer there is nothing to be dim relative to, so the ring and the chain are marked and the rest keeps full strength.
 */
export function undim(marks: GraphMarks): GraphMarks {
  const nodes = new Map<string, NodeVis>();
  for (const [id, v] of marks.nodes) nodes.set(id, v.mark === 'dim' ? { ...v, mark: 'normal' } : v);
  const edges = new Map<string, EdgeVis>();
  for (const [id, v] of marks.edges) edges.set(id, v.mark === 'dim' ? { ...v, mark: 'normal' } : v);
  return { ...marks, nodes, edges };
}
