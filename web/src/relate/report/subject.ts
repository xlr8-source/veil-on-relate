import type { NodeChip } from '../../contracts/ui';
import type { KindName } from '../../graph/kindName';
import type { GraphIndex } from '../../graph/logic';

export type SubjectKind = 'company' | 'person' | 'holding' | 'officer' | 'agent';

export function subjectKind(index: GraphIndex, id: string, notRanked = false): SubjectKind | null {
  const node = index.nodes.get(id);
  if (!node || node.text === 'Protected person') return null;
  if (node.label === 'Company') return 'company';
  if (node.label === 'Person' && notRanked) return 'agent';
  const controls = index.outControls.get(id)?.length ?? 0;
  const roles = (index.incident.get(id) ?? []).filter(edge => edge.src === id && edge.type === 'OFFICER_OF').length;
  if (node.label === 'Person') return roles && !controls ? 'officer' : 'person';
  return roles > controls ? 'officer' : 'holding';
}

/** One row of the Trace search: the name, the kind in words (kindName.ts, as the graph card says it) and, only when two rows would read alike, what tells them apart. */
export interface SearchRow { id: string; text: string; kind: string; detail: string | null }

const ownLine = (node: NodeChip): string => (node.label === 'Entity' ? '' : (node.sub ?? '').trim()); // an entity's jurisdiction is in its kind already

/**
 * The rows for the hits, in order. A row reads its name and kind. Two rows that read the same get the detail that tells their nodes apart: the
 * company number, or the person's nationality and residence; and if they still read the same, the node's id. Never two rows alike.
 */
export function searchRows(hits: readonly NodeChip[], names: ReadonlyMap<string, KindName>): SearchRow[] {
  const rows: SearchRow[] = hits.map(hit => ({ id: hit.id, text: hit.text, kind: names.get(hit.id)?.text ?? '', detail: null }));
  const repeats = (key: (row: SearchRow) => string): Set<string> => {
    const seen = new Map<string, number>();
    for (const row of rows) seen.set(key(row), (seen.get(key(row)) ?? 0) + 1);
    return new Set([...seen].filter(([, count]) => count > 1).map(([key]) => key));
  };
  const alike = (row: SearchRow) => `${row.text}\n${row.kind}`;
  const first = repeats(alike);
  hits.forEach((hit, i) => { if (first.has(alike(rows[i]!))) rows[i]!.detail = ownLine(hit) || null; });
  const second = repeats(row => `${alike(row)}\n${row.detail ?? ''}`);
  rows.forEach(row => { if (second.has(`${alike(row)}\n${row.detail ?? ''}`)) row.detail = row.id; });
  return rows;
}
