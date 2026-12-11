// From the rows a template's Cypher returns (Relate, in the tab) to what the page does with rows (RELATE-DESIGN sec 0 and 2.2): Relate decides
// WHICH rows; the page shapes them the way walk.ts shapes its own (the strongest chain per owner, the effective range, the order, the truncation
// flag, the hover path of a group member). So a tab answer is the page's answer whenever Relate returns the rows the page walkers find, and
// tabEngine.equality.test.ts proves that on the whole demo world. Pure: no DOM, no clock, no engine.
//   deriveTemplate: moved here from core/relate/nodeEngine.testutil.ts (the TS port of `_derive` in tests/test_relate_templates.py, the
//     goldens' view: ids only). The testutil re-exports it, unchanged.
//   foundOf: the full walk.ts `Found` (items with their chains, eff and order) that pageEngine's payload is built from.
import { chainEffective, type GraphIndex } from '../graph/logic';
import { MAX_CHAINS, MAX_LOOPS, outsideUk, type ChainItem, type Found, type GroupItem } from './walk';

type Row = Record<string, unknown>;
export interface Derived { rows: string[]; nodes: string[]; edges: string[]; chains: string[][] | null }
/** What deriveTemplate reads of a page graph: each edge's id and its lower bound. */
export interface DeriveGraph { edges: readonly { id: string; lo: number | null }[] }

/** Port of `_derive` and `strongest` in tests/test_relate_templates.py: from the rows a template returns to the ids a golden file names. */
export function deriveTemplate(
  tid: string, asked: string, rows: Row[], graph: DeriveGraph, groupEdges: (ids: string[]) => string[],
): Derived {
  const sorted = (s: Iterable<string>): string[] => [...s].sort();
  if (tid === 'group') {
    const ids = rows.map((r) => r.id as string);
    const nodes = ids.length ? new Set([asked, ...ids]) : new Set<string>();
    return { rows: sorted(ids), nodes: sorted(nodes), edges: sorted(ids.length ? groupEdges(sorted(nodes)) : []), chains: null };
  }
  const edgeLists = rows.map((r) => r.edges as string[]);
  const chains = [...edgeLists].sort((a, b) => (a.join('\u0000') < b.join('\u0000') ? -1 : a.join('\u0000') > b.join('\u0000') ? 1 : 0));
  if (tid === 'owners' || tid === 'outside') {
    const lo = new Map(graph.edges.map((e) => [e.id, e.lo as number]));
    const byTop = new Map<string, { nodes: string[]; edges: string[] }[]>();
    for (const r of rows) {
      const top = (r.nodes as string[])[0]!;
      byTop.set(top, [...(byTop.get(top) ?? []), { nodes: r.nodes as string[], edges: r.edges as string[] }]);
    }
    const key = (c: { edges: string[] }): [number, number, string] => [-Math.min(...c.edges.map((e) => lo.get(e)!)), c.edges.length, c.edges.join(',')];
    const cmp = (a: [number, number, string], b: [number, number, string]): number => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
    const kept = [...byTop.values()].map((cs) => cs.reduce((best, c) => (cmp(key(c), key(best)) < 0 ? c : best)));
    return { rows: sorted(byTop.keys()), nodes: sorted(new Set(kept.flatMap((k) => k.nodes))), edges: sorted(new Set(kept.flatMap((k) => k.edges))), chains };
  }
  const nodes = new Set(rows.flatMap((r) => r.nodes as string[]));
  const edges = new Set(rows.flatMap((r) => r.edges as string[]));
  if (tid === 'path') return { rows: rows.length ? (rows[0]!.nodes as string[]) : [], nodes: sorted(nodes), edges: sorted(edges), chains: null };
  return { rows: sorted([...nodes].filter((n) => n !== asked)), nodes: sorted(nodes), edges: sorted(edges), chains };
}

// ---- foundOf: the page's shaping of Relate's rows ----
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const uniq = (xs: Iterable<string>) => [...new Set(xs)].sort(cmp);
const strs = (v: unknown): string[] => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? v as string[] : []);
const chainRows = (rows: readonly Row[]) => rows.map((r) => ({ nodes: strs(r.nodes), edges: strs(r.edges) })).filter((c) => c.edges.length > 0 && c.nodes.length === c.edges.length + 1);
const chains = (items: ChainItem[], rows: string[], truncated: boolean): Found<ChainItem> => (
  { items, rows, nodes: uniq(items.flatMap((i) => i.nodes)), edges: uniq(items.flatMap((i) => i.edges)), truncated }
);

/**
 * The strongest chain to each owner, as graph/logic.ts traceChains picks it (the largest weakest link, then the fewest layers, then the
 * smallest edge ids), with its effective range from the page's own edges (chainEffective), in traceChains' order (the effective range,
 * highest first, then the owner id). `rows` are the owner chains Relate returned, top first.
 */
function strongest(rows: readonly Row[], index: GraphIndex): ChainItem[] {
  const best = new Map<string, { item: ChainItem; weakest: number }>();
  for (const c of chainRows(rows)) {
    const hops = c.edges.map((e) => index.edges.get(e));
    if (hops.some((h) => h === undefined)) continue;           // a link the page does not draw: never shaped into an answer (the sha check makes this unreachable)
    const weakest = hops.reduce((m, e) => Math.min(m, e!.lo ?? 0), 10000);
    const item: ChainItem = { top: c.nodes[0]!, nodes: c.nodes, edges: c.edges, layers: c.edges.length, eff: chainEffective(hops as { lo: number | null; hi: number | null }[]) };
    const cur = best.get(item.top);
    const better = !cur || weakest > cur.weakest || (weakest === cur.weakest && (item.layers < cur.item.layers || (item.layers === cur.item.layers && item.edges.join(',') < cur.item.edges.join(','))));
    if (better) best.set(item.top, { item, weakest });
  }
  return [...best.values()].map((b) => b.item).sort((a, b) => b.eff![0] - a.eff![0] || b.eff![1] - a.eff![1] || cmp(a.top, b.top));
}

/**
 * The page's `Found` for a template from Relate's rows (walk.ts walkTemplate is the reference; the equality test holds the two together).
 * owners and outside: rows `{nodes, edges}` top first. path: at most one row. loops: rows `{nodes, edges}` from the company back to it.
 * group: rows `{id, hops}` in Relate's order (hops, then id), and `groupEdges` the group_edges helper's ids over the group's node set.
 */
export function foundOf(tid: string, asked: string, rows: readonly Row[], index: GraphIndex, groupEdges: readonly string[] = []): Found<ChainItem> | Found<GroupItem> {
  switch (tid) {
    case 'owners': {
      const items = strongest(rows, index);
      // the page marks the answer truncated past MAX_CHAINS chains (walk.ts moreChainsThan counts the same chains this Cypher returns)
      return chains(items, uniq(items.map((i) => i.top)), rows.length > MAX_CHAINS);
    }
    case 'outside': {
      const items = strongest(rows, index).filter((i) => { const n = index.nodes.get(i.top); return n !== undefined && outsideUk(n); });
      return chains(items, uniq(items.map((i) => i.top)), rows.length > MAX_CHAINS);
    }
    case 'path': {
      const c = chainRows(rows)[0];
      if (!c) return { items: [], rows: [], nodes: [], edges: [], truncated: false };
      return { items: [{ top: c.nodes[0]!, nodes: c.nodes, edges: c.edges, layers: c.edges.length, eff: null }], rows: c.nodes, nodes: uniq(c.nodes), edges: uniq(c.edges), truncated: false };
    }
    case 'loops': {
      const all = chainRows(rows).map((c): ChainItem => ({ top: asked, nodes: c.nodes, edges: c.edges, layers: c.edges.length, eff: null }));
      all.sort((x, y) => x.layers - y.layers || cmp(x.edges.join(','), y.edges.join(',')));
      const found = all.slice(0, MAX_LOOPS);
      return chains(found, uniq(found.flatMap((i) => i.nodes).filter((n) => n !== asked)), all.length > MAX_LOOPS);
    }
    case 'group': return groupFound(asked, rows, index, groupEdges);
    default: throw new Error(`no shaping for template ${tid}`);
  }
}

/**
 * A group from Relate's `{id, hops}` rows. Each member's hover path is the page's own pick (walk.ts groupWalk): its way in from the first
 * company one step nearer, in id order, over the lowest edge id between the two. Every company nearer than a member is in the group (the
 * rows are cut by hops, then id), so that pick reads only the group's own links (group_edges).
 */
function groupFound(asked: string, rows: readonly Row[], index: GraphIndex, groupEdges: readonly string[]): Found<GroupItem> {
  const got = rows.flatMap((r) => (typeof r.id === 'string' && typeof r.hops === 'number' ? [{ id: r.id, hops: r.hops }] : []));
  if (got.length === 0) return { items: [], rows: [], nodes: [], edges: [], truncated: false };
  const links = groupEdges.flatMap((id) => { const e = index.edges.get(id); return e ? [e] : []; });
  const byLayer = new Map<number, string[]>([[0, [asked]]]);
  for (const g of got) byLayer.set(g.hops, [...(byLayer.get(g.hops) ?? []), g.id]);
  for (const l of byLayer.values()) l.sort(cmp);
  const parent = new Map<string, { prev: string; edge: string }>();
  for (const g of got) {
    for (const n of byLayer.get(g.hops - 1) ?? []) {
      const e = links.filter((x) => (x.src === n && x.dst === g.id) || (x.dst === n && x.src === g.id)).sort((x, y) => cmp(x.id, y.id))[0];
      if (e) { parent.set(g.id, { prev: n, edge: e.id }); break; }
    }
  }
  const items: GroupItem[] = got.map((g) => {
    const nodes = [g.id];
    const edges: string[] = [];
    for (let at = g.id; at !== asked;) {
      const p = parent.get(at);
      if (!p) break;
      nodes.push(p.prev);
      edges.push(p.edge);
      at = p.prev;
    }
    return { id: g.id, hops: g.hops, nodes: nodes.reverse(), edges: edges.reverse() };
  });
  return { items, rows: items.map((i) => i.id).sort(cmp), nodes: uniq([asked, ...items.map((i) => i.id)]), edges: uniq(links.map((e) => e.id)), truncated: false };
}
