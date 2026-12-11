// Pure walkers for the five templates, over a GraphIndex (graph/logic.ts, not edited). No DOM, no clock, no randomness: the same graph
// always gives the same answer, in the same order. Chains follow CONTROLS edges only; officers never count. Each walker answers the
// same question as the template's Cypher (contracts/relate_templates.json) and is tested against the SAME golden file that the
// Relate pytest runs that Cypher against (contracts/golden/templates/demo.json).
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { chainEffective, traceChains, type GraphIndex } from '../graph/logic';
import type { TemplateArgs } from './templates';

export const MAX_DEPTH = 8;
export const MAX_LOOPS = 200;
/** The most chains the owners walk looks at (the same cap graph/logic.ts traceChains has by default). Past it the answer says truncated. */
export const MAX_CHAINS = 20000;

/** One chain of control: `nodes[i]` joins `nodes[i + 1]` by `edges[i]`. */
export interface ChainItem {
  /** The named owner (owners, outside), the company asked about (loops), or the first company (path). */
  top: string;
  nodes: string[];
  edges: string[];
  layers: number;
  /** Effective control range in basis points; set for owners and outside. */
  eff: [number, number] | null;
}
export interface GroupItem { id: string; hops: number; nodes: string[]; edges: string[] }
/**
 * `rows`: what the answer names. Owners and outside: the owners, sorted. Path: the nodes in order from a to b. Loops and group: the
 * other companies, sorted. `nodes` and `edges` are exactly what the page lights, sorted, and empty when nothing matches.
 */
export interface Found<I> { items: I[]; rows: string[]; nodes: string[]; edges: string[]; truncated: boolean }

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const uniq = (xs: Iterable<string>) => [...new Set(xs)].sort(cmp);
const controlsAround = (index: GraphIndex, id: string) => (index.incident.get(id) ?? []).filter((e) => e.type === 'CONTROLS');
const isCompany = (index: GraphIndex, id: string) => index.nodes.get(id)?.label === 'Company';

function chains(items: ChainItem[], rows: string[], truncated = false): Found<ChainItem> {
  return { items, rows, nodes: uniq(items.flatMap((i) => i.nodes)), edges: uniq(items.flatMap((i) => i.edges)), truncated };
}

/**
 * Whether the owners walk has more than `cap` chains to look at, so that traceChains (which stops at `cap`) left some out. The same walk
 * as traceChains (an owner not already on the chain; a chain ends where no such owner is left, or at the depth bound), only counting.
 */
function moreChainsThan(index: GraphIndex, id: string, maxDepth: number, cap: number): boolean {
  if (!index.nodes.has(id)) return false;
  const stack = [id];
  let paths = 0;
  const walk = (node: string, depth: number): void => {
    if (paths > cap) return;
    const ins = (index.inControls.get(node) ?? []).filter((e) => !stack.includes(e.src));
    if (ins.length === 0) {
      if (stack.length > 1) paths++;
      return;
    }
    if (depth >= maxDepth) {
      paths++;
      return;
    }
    for (const e of ins) {
      stack.push(e.src);
      walk(e.src, depth + 1);
      stack.pop();
    }
  };
  walk(id, 0);
  return paths > cap;
}

/** The top owners above a company, within `maxDepth` layers, with the strongest chain to each. */
export function ownersWalk(index: GraphIndex, id: string, maxDepth: number): Found<ChainItem> {
  const items = traceChains(index, id, { maxDepth, maxPaths: MAX_CHAINS }).map((c): ChainItem => ({ top: c.top, nodes: c.nodes, edges: c.edges, layers: c.layers, eff: c.eff }));
  return chains(items, uniq(items.map((i) => i.top)), moreChainsThan(index, id, maxDepth, MAX_CHAINS));
}

/**
 * The fewest hops between two nodes along CONTROLS in either direction. When several paths are that short, the one whose edge ids read
 * lowest, compared from `a` as text, one id at a time: the same pick as the shown query (`ORDER BY edges LIMIT 1` over ALL SHORTEST).
 * Searching from `a` and taking each node's first way in, over edges in id order, gives exactly that path. Empty when none within the bound.
 */
export function pathWalk(index: GraphIndex, a: string, b: string, maxDepth: number): Found<ChainItem> {
  const none: Found<ChainItem> = { items: [], rows: [], nodes: [], edges: [], truncated: false };
  if (a === b || !index.nodes.has(a) || !index.nodes.has(b)) return none;
  const from = new Map<string, { prev: string; edge: string }>();
  const seen = new Set<string>([a]);
  let frontier = [a];
  for (let depth = 0; depth < maxDepth && frontier.length > 0 && !seen.has(b); depth++) {
    const next: string[] = [];
    for (const n of frontier) {
      for (const e of [...controlsAround(index, n)].sort((x, y) => cmp(x.id, y.id))) {
        const o = e.src === n ? e.dst : e.src;
        if (seen.has(o) || !index.nodes.has(o)) continue;
        seen.add(o);
        from.set(o, { prev: n, edge: e.id });
        next.push(o);
      }
    }
    frontier = next;
  }
  if (!seen.has(b)) return none;
  const nodes = [b];
  const edges: string[] = [];
  for (let at = b; at !== a;) {
    const step = from.get(at)!;
    edges.push(step.edge);
    nodes.push(step.prev);
    at = step.prev;
  }
  nodes.reverse();
  edges.reverse();
  return { items: [{ top: a, nodes, edges, layers: edges.length, eff: null }], rows: nodes, nodes: uniq(nodes), edges: uniq(edges), truncated: false };
}

/** Every ownership loop through a company: each loop once, no inner node twice. Fewest layers first, then by edge ids. */
export function loopsWalk(index: GraphIndex, id: string, maxDepth: number = MAX_DEPTH): Found<ChainItem> {
  const found: ChainItem[] = [];
  let truncated = false;
  if (index.nodes.has(id)) {
    const nodes = [id];
    const edges: string[] = [];
    const go = (at: string): void => {
      for (const e of index.outControls.get(at) ?? []) {
        if (truncated) return;
        if (e.dst === id) {
          if (found.length >= MAX_LOOPS) { truncated = true; return; }
          found.push({ top: id, nodes: [...nodes, id], edges: [...edges, e.id], layers: edges.length + 1, eff: null });
        } else if (!nodes.includes(e.dst) && edges.length + 2 <= maxDepth && index.nodes.has(e.dst)) {
          nodes.push(e.dst);
          edges.push(e.id);
          go(e.dst);
          edges.pop();
          nodes.pop();
        }
      }
    };
    go(id);
  }
  found.sort((x, y) => x.layers - y.layers || cmp(x.edges.join(','), y.edges.join(',')));
  return chains(found, uniq(found.flatMap((i) => i.nodes).filter((n) => n !== id)), truncated);
}

const UK_NATIONS = new Set(['united kingdom', 'uk', 'great britain', 'england', 'scotland', 'wales', 'northern ireland']);

/** The country an Entity chip states in its `sub` ("Entity, Jersey" gives Jersey), or null. */
export function entityCountry(n: Pick<NodeChip, 'label' | 'sub'>): string | null {
  if (n.label !== 'Entity' || !n.sub) return null;
  const i = n.sub.indexOf(',');
  const c = i < 0 ? '' : n.sub.slice(i + 1).trim();
  return c === '' ? null : c;
}

/** An owner entity whose stated country is not a UK nation. A country that is not stated is not claimed to be outside. */
export const outsideUk = (n: Pick<NodeChip, 'label' | 'sub'>): boolean => {
  const c = entityCountry(n);
  return c !== null && !UK_NATIONS.has(c.toLowerCase());
};

/**
 * The entities behind a company that are registered outside the UK, with the strongest chain from each: every such entity with a simple
 * control path of up to `maxDepth` links into the company, whether or not another owner holds it (the shown `outside_uk` query, D-42). A
 * chain is picked as the owners walk picks it: the largest weakest link, then the fewest layers, then the lowest edge ids. The walk goes up
 * from the company, never onto a node already on the chain, and names an entity at every step; it counts the chains it ends, and past
 * MAX_CHAINS (the same count as moreChainsThan, so the same `truncated`) it stops and says so.
 */
export function outsideWalk(index: GraphIndex, id: string, maxDepth: number = MAX_DEPTH): Found<ChainItem> {
  const best = new Map<string, { item: ChainItem; weakest: number }>();
  const stack = [id];
  const up: EdgeChip[] = [];
  let ended = 0;
  const walk = (node: string): void => {
    if (ended > MAX_CHAINS) return;
    const n = index.nodes.get(node);
    if (up.length > 0 && n && outsideUk(n)) {
      const down = [...up].reverse();
      const item: ChainItem = { top: node, nodes: [...stack].reverse(), edges: down.map((e) => e.id), layers: down.length, eff: chainEffective(down) };
      const weakest = down.reduce((m, e) => Math.min(m, e.lo ?? 0), 10000);
      const cur = best.get(node);
      const stronger = !cur || weakest > cur.weakest || (weakest === cur.weakest && (item.layers < cur.item.layers || (item.layers === cur.item.layers && item.edges.join(',') < cur.item.edges.join(','))));
      if (stronger) best.set(node, { item, weakest });
    }
    const ins = (index.inControls.get(node) ?? []).filter((e) => !stack.includes(e.src));
    if (ins.length === 0 || up.length >= maxDepth) {
      ended++;
      return;
    }
    for (const e of ins) {
      stack.push(e.src);
      up.push(e);
      walk(e.src);
      up.pop();
      stack.pop();
    }
  };
  if (index.nodes.has(id)) walk(id);
  const items = [...best.values()].map((b) => b.item).sort((a, b) => b.eff![0] - a.eff![0] || b.eff![1] - a.eff![1] || cmp(a.top, b.top));
  return chains(items, uniq(items.map((i) => i.top)), ended > MAX_CHAINS);
}

/** The companies linked to this one by company-to-company control, either way, up to `maxDepth` steps away. Nearest first, ties by id, cut at `limit`. */
export function groupWalk(index: GraphIndex, id: string, limit: number, maxDepth: number = MAX_DEPTH): Found<GroupItem> {
  const out: Found<GroupItem> = { items: [], rows: [], nodes: [], edges: [], truncated: false };
  if (!isCompany(index, id) || limit < 1) return out;
  const parent = new Map<string, { prev: string; edge: string }>();
  const seen = new Set<string>([id]);
  const items: GroupItem[] = [];
  const pathTo = (n: string): { nodes: string[]; edges: string[] } => {
    const nodes = [n];
    const edges: string[] = [];
    for (let at = n; at !== id;) {
      const p = parent.get(at)!;
      nodes.push(p.prev);
      edges.push(p.edge);
      at = p.prev;
    }
    return { nodes: nodes.reverse(), edges: edges.reverse() };
  };
  let frontier = [id];
  for (let hops = 1; hops <= maxDepth && frontier.length > 0 && items.length < limit; hops++) {
    const layer: string[] = [];
    for (const n of frontier) {
      for (const e of controlsAround(index, n)) {
        const o = e.src === n ? e.dst : e.src;
        if (seen.has(o) || !isCompany(index, o)) continue;
        seen.add(o);
        parent.set(o, { prev: n, edge: e.id });
        layer.push(o);
      }
    }
    layer.sort(cmp);
    for (const n of layer) if (items.length < limit) items.push({ id: n, hops, ...pathTo(n) });
    frontier = layer;
  }
  if (items.length === 0) return out;
  const nodes = uniq([id, ...items.map((i) => i.id)]);
  const inSet = new Set(nodes);
  const edges = uniq(
    nodes.flatMap((n) => controlsAround(index, n).filter((e) => inSet.has(e.src) && inSet.has(e.dst) && isCompany(index, e.src)).map((e) => e.id)),
  );
  return { items, rows: items.map((i) => i.id).sort(cmp), nodes, edges, truncated: false };
}

/** Run a template's walker by id. Unknown ids throw: they are a programming error, not a visitor's mistake. */
export function walkTemplate(index: GraphIndex, template: string, args: TemplateArgs): Found<ChainItem> | Found<GroupItem> {
  const company = String(args.company ?? '');
  switch (template) {
    case 'owners': return ownersWalk(index, company, Number(args.n ?? MAX_DEPTH));
    case 'path': return pathWalk(index, String(args.a ?? ''), String(args.b ?? ''), MAX_DEPTH);
    case 'loops': return loopsWalk(index, company);
    case 'outside': return outsideWalk(index, company);
    case 'group': return groupWalk(index, company, 200);
    default: throw new Error(`no walker for template ${template}`);
  }
}
