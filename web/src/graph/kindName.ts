// What a node is called, in words, in one place (OWNER-1027, owner #1027). The graph card, the hover tip, the Trace header chip, the Trace
// search rows and the Insights card all read it, so they cannot disagree about one node.
//  - Person: "Person".
//  - Company: "Company", or "Holding" when it holds shares in another company of the data (owner ruling A, kinds.ts: the word the legend gives its circle).
//  - Entity: "Entity" and the jurisdiction the data states ("Entity, Jersey"). An entity is never a Company. One that holds shares adds "holding".
//  - Anything the data does not place: "Node".
// A node that serves as an officer of a company says so after a dot: "Person · officer", "Entity, Jersey · corporate officer".
// Pure: data in, words out. The circle a node is drawn with is another matter (kinds.ts); this is only what a reader is told.
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { entityCountry } from '../relate/walk';
import type { GraphIndex } from './logic';
import { nodeKinds } from './kinds';

/** `word` is the head ("Entity"); `text` is the whole line ("Entity, Jersey · corporate officer"). */
export interface KindName { word: string; text: string }
/** What the links of the data say about a node: it holds shares in another company, and it is an officer of one. */
export interface KindFacts { holds?: boolean; officer?: boolean }

const MID = ' · ';

/** The kind of one node in words. `node` is null for a node the data does not hold. */
export function kindName(node: Pick<NodeChip, 'label' | 'sub'> | null | undefined, facts: KindFacts = {}): KindName {
  const label = node?.label;
  const holds = facts.holds === true, officer = facts.officer === true;
  let word: string, text: string;
  if (label === 'Person') {
    word = 'Person';
    text = officer ? `${word}${MID}officer` : word;
  } else if (label === 'Company') {
    word = holds ? 'Holding' : 'Company';
    text = officer ? `${word}${MID}corporate officer` : word;
  } else if (label === 'Entity') {
    word = 'Entity';
    const country = entityCountry(node!);
    text = [country ? `${word}, ${country}` : word, ...(holds ? ['holding'] : []), ...(officer ? ['corporate officer'] : [])].join(MID);
  } else {
    word = text = 'Node';
  }
  return { word, text };
}

const cache = new WeakMap<object, Map<string, KindName>>();

/**
 * The name of every node of the data, from the links of the whole data (the world, not the view, so a node keeps its name in every view):
 * holds shares is nodeKinds' Holding, officer is an OFFICER_OF link out of the node. Worked out once per data object.
 */
export function kindNames(data: { nodes: readonly Pick<NodeChip, 'id' | 'label' | 'sub'>[]; edges: readonly Pick<EdgeChip, 'type' | 'src' | 'dst' | 'lo' | 'text'>[] }): ReadonlyMap<string, KindName> {
  const hit = cache.get(data);
  if (hit) return hit;
  const kinds = nodeKinds(data);
  const officers = new Set<string>();
  for (const e of data.edges) if (e.type === 'OFFICER_OF') officers.add(e.src);
  const out = new Map<string, KindName>();
  for (const n of data.nodes) out.set(n.id, kindName(n, { holds: kinds.get(n.id) === 'holding', officer: officers.has(n.id) }));
  cache.set(data, out);
  return out;
}

const ofIndex = new WeakMap<GraphIndex, ReadonlyMap<string, KindName>>();

/** kindNames for a page that holds its graph as an index (the Trace report): the same names, once per index. */
export function kindNamesOf(index: GraphIndex): ReadonlyMap<string, KindName> {
  let names = ofIndex.get(index);
  if (!names) {
    names = kindNames({ nodes: [...index.nodes.values()], edges: [...index.edges.values()] });
    ofIndex.set(index, names);
  }
  return names;
}
