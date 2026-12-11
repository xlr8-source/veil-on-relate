// The loop the selected company sits on, for the mini graph (lane C draws the ids it is given). The page reads it from the rows of the loops read of THIS load: every loop is a closed
// path that starts and ends at one of its companies, so the rows that start at the selected company are the loops it sits on. The shortest one is lit (ties by link ids, so the same
// load always lights the same loop). Nothing is typed: a company on no loop, a read that did not come back whole, or a row that is not a path gives null.
import type { JsonObject } from '../../contracts/common';
import type { Read } from '../../insights/model';
import { LOOP_LIMIT } from '../../insights/shape';
import type { Refs } from '../../contracts/ui';

const strings = (x: unknown): string[] | null => (Array.isArray(x) && x.every((s) => typeof s === 'string') ? (x as string[]) : null);

export function loopOf(read: Read<unknown> | null | undefined, company: string | null): Refs | null {
  if (!company || !read || read.status !== 'ok' || !Array.isArray(read.data)) return null;
  const rows = read.data as JsonObject[];
  // a read that hit its row cap is withheld by the shaper (the loops flag is not drawn), so no loop is lit from it either
  if (rows.length >= LOOP_LIMIT) return null;
  let best: Refs | null = null;
  for (const row of rows) {
    const nodes = strings(row.nodes);
    const edges = strings(row.edges);
    if (!nodes || !edges || nodes.length !== edges.length + 1 || nodes[0] !== company || nodes.at(-1) !== company) continue;
    if (!best || edges.length < best.edges.length || (edges.length === best.edges.length && edges.join(',') < best.edges.join(','))) best = { nodes: nodes.slice(0, -1), edges };
  }
  return best;
}
