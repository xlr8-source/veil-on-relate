// The three kinds of node the graph draws (owner ruling A, ask #369): Person, Company and Holding. Every node stays round, and each
// kind reads at once by a shape cue inside the circle as well as by its colour, never by colour alone:
//  - Person: a solid filled circle;
//  - Company: an outline ring with an empty centre;
//  - Holding: a ring with a solid centre dot. A Holding is a company (or another legal person, an Entity) that holds shares in at least one
//    other company in the data. It is worked out from the ownership links, never from the name. An Entity that holds nothing is a Company.
// Protected persons are Person (their display name is masked at the source; the kind never reads a name). Pure: data in, kinds out.
import type { EdgeChip, NodeChip } from '../contracts/ui';
import uiText from '../../../contracts/ui_text.json';

export type NodeKind = 'person' | 'company' | 'holding';
/** The kinds in the order the legend lists them. */
export const NODE_KINDS: readonly NodeKind[] = ['person', 'company', 'holding'];

/**
 * How each kind looks, in one place: the legend, the renderer and the card all read it.
 *  - `word`: the kind in words (the legend, the pinned card; the hover card says it in lower case).
 *  - `token`: the theme token of its colour (theme/tokens.css).
 *  - `ring`: the fill pattern the node program draws (0 solid, 1 ring with an empty centre, 2 ring with a centre dot).
 */
export const KIND_LOOK: Record<NodeKind, { word: string; token: '--node' | '--node-company' | '--node-holding'; ring: 0 | 1 | 2 }> = {
  person: { word: 'Person', token: '--node', ring: 0 },
  company: { word: 'Company', token: '--node-company', ring: 1 },
  holding: { word: 'Holding', token: '--node-holding', ring: 2 },
};

/** More than 25 percent, in basis points: the lowest share band the register files (bands.mjs `shares_25_50`). */
const SHARES_MIN_BP = 2501;

/**
 * True when a link says its holder holds shares in the company it points at: a CONTROLS link with a share band. A link filed only as a right
 * (significant influence, another kind of control, or the right to appoint directors, which carries a 50 to 100 range but no share) is not a
 * share link. The band reads shares or votes, as the register files them.
 */
export function isShareLink(e: Pick<EdgeChip, 'type' | 'lo' | 'text'>): boolean {
  if (e.type !== 'CONTROLS') return false;
  if (typeof e.lo !== 'number' || !Number.isInteger(e.lo) || e.lo < SHARES_MIN_BP) return false;
  return e.text !== uiText.bands.appoints_directors;
}

/** The kind a node has with no links to go on: a Person is a person, any other node a company. */
export const kindFromLabel = (label: NodeChip['label']): NodeKind => (label === 'Person' ? 'person' : 'company');

const cache = new WeakMap<object, Map<string, NodeKind>>();

/**
 * The kind of every node of the data: Person for a person; Holding for a company or entity with at least one share link to another company or
 * entity of the same data; Company otherwise. Worked out once per data object (the world, not the view, so a node keeps its kind in every view).
 */
export function nodeKinds(data: { nodes: readonly Pick<NodeChip, 'id' | 'label'>[]; edges: readonly Pick<EdgeChip, 'type' | 'src' | 'dst' | 'lo' | 'text'>[] }): Map<string, NodeKind> {
  const hit = cache.get(data);
  if (hit) return hit;
  const label = new Map(data.nodes.map((n) => [n.id, n.label] as const));
  const holds = new Set<string>();
  for (const e of data.edges) {
    if (e.src === e.dst || !isShareLink(e)) continue;
    const from = label.get(e.src), to = label.get(e.dst);
    if (from === undefined || from === 'Person' || (to !== 'Company' && to !== 'Entity')) continue;
    holds.add(e.src);
  }
  const out = new Map<string, NodeKind>();
  for (const n of data.nodes) out.set(n.id, n.label === 'Person' ? 'person' : holds.has(n.id) ? 'holding' : 'company');
  cache.set(data, out);
  return out;
}
