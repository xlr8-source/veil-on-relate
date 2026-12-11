// Final positions for a mini graph, worked out before the first frame. No live simulation runs inside a card: the
// spring step below is a fixed number of rounds, the same input always gives the same output, and every position is a
// whole number. Four layouts, named by the payload: tree (controllers above), columns (controllers to the left),
// loop (one circle) and force (a settled spring layout).
import type { EdgeChip, MiniGraph, NodeChip, NodeId } from '../contracts/ui';

export const MINI_W = 480;
export const MINI_H = 240;
const PAD_X = 44;
const PAD_TOP = 28;
const PAD_BOTTOM = 40; // room for the label under a node
const MIN_GAP = 24;

export interface Pt { x: number; y: number }
export interface MiniLayout { pos: Record<NodeId, Pt>; order: Record<NodeId, number>; w: number; h: number }

type Graph = Pick<MiniGraph, 'layout' | 'nodes' | 'edges' | 'focus' | 'groups'>;

const round = (n: number) => Math.round(n);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function validEdges(nodes: NodeChip[], edges: EdgeChip[]): EdgeChip[] {
  const ids = new Set(nodes.map((n) => n.id));
  return edges.filter((e) => ids.has(e.src) && ids.has(e.dst) && e.src !== e.dst);
}

/** Depth of each node: the longest chain of controllers above it. Edges that would close a cycle are ignored. */
function depths(nodes: NodeChip[], edges: EdgeChip[]): Map<NodeId, number> {
  const out = new Map<NodeId, NodeId[]>();
  for (const n of nodes) out.set(n.id, []);
  for (const e of edges) out.get(e.src)!.push(e.dst);
  const state = new Map<NodeId, 0 | 1 | 2>();
  const kept: [NodeId, NodeId][] = [];
  const visit = (id: NodeId) => {
    state.set(id, 1);
    for (const to of out.get(id)!) {
      if (state.get(to) === 1) continue; // back edge: closes a cycle
      kept.push([id, to]);
      if (!state.get(to)) visit(to);
    }
    state.set(id, 2);
  };
  const indeg = new Map<NodeId, number>(nodes.map((n) => [n.id, 0]));
  for (const e of edges) indeg.set(e.dst, indeg.get(e.dst)! + 1);
  for (const n of nodes) if (indeg.get(n.id) === 0 && !state.get(n.id)) visit(n.id);
  for (const n of nodes) if (!state.get(n.id)) visit(n.id);
  const depth = new Map<NodeId, number>(nodes.map((n) => [n.id, 0]));
  // Kahn over the kept edges
  const into = new Map<NodeId, number>(nodes.map((n) => [n.id, 0]));
  const next = new Map<NodeId, NodeId[]>(nodes.map((n) => [n.id, []]));
  for (const [a, b] of kept) { into.set(b, into.get(b)! + 1); next.get(a)!.push(b); }
  const queue = nodes.filter((n) => into.get(n.id) === 0).map((n) => n.id);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    for (const to of next.get(id)!) {
      depth.set(to, Math.max(depth.get(to)!, depth.get(id)! + 1));
      into.set(to, into.get(to)! - 1);
      if (into.get(to) === 0) queue.push(to);
    }
  }
  return depth;
}

/** Spread `count` slots along a line of this length; many slots wrap into rows so neighbours never touch. */
function slots(count: number, length: number): { along: number; row: number; rows: number }[] {
  const perRow = Math.max(1, Math.floor(length / MIN_GAP));
  const rows = Math.max(1, Math.ceil(count / perRow));
  const cols = Math.ceil(count / rows);
  return Array.from({ length: count }, (_, i) => {
    const row = i % rows;
    const col = Math.floor(i / rows);
    const stagger = rows > 1 && row % 2 === 1 ? 0.5 : 0;
    return { along: ((col + 0.5 + stagger * 0.5) / (cols + 0.25)) * length, row, rows };
  });
}

function layered(g: Graph, axis: 'y' | 'x'): Record<NodeId, Pt> {
  const edges = validEdges(g.nodes, g.edges);
  const depth = depths(g.nodes, edges);
  const maxDepth = Math.max(0, ...depth.values());
  const layers: NodeId[][] = Array.from({ length: maxDepth + 1 }, () => []);
  const index = new Map(g.nodes.map((n, i) => [n.id, i]));
  const groupRank = new Map<NodeId, number>();
  (g.groups ?? []).forEach(([parent, kids], gi) => {
    groupRank.set(parent, gi * 1000);
    kids.forEach((k, ki) => { if (!groupRank.has(k)) groupRank.set(k, gi * 1000 + ki + 1); });
  });
  for (const n of g.nodes) layers[depth.get(n.id)!]!.push(n.id);
  const place = new Map<NodeId, number>();
  layers.forEach((layer, li) => {
    const parents = new Map<NodeId, NodeId[]>();
    for (const e of edges) if (depth.get(e.dst) === li && depth.get(e.src)! < li) parents.set(e.dst, [...(parents.get(e.dst) ?? []), e.src]);
    const key = (id: NodeId) => {
      const ps = parents.get(id) ?? [];
      const bary = ps.length ? ps.reduce((s, p) => s + (place.get(p) ?? 0), 0) / ps.length : (groupRank.get(id) ?? index.get(id)!);
      return [bary, groupRank.get(id) ?? 0, index.get(id)!] as const;
    };
    layer.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    layer.forEach((id, i) => place.set(id, i));
  });
  const innerW = MINI_W - 2 * PAD_X;
  const innerH = MINI_H - PAD_TOP - PAD_BOTTOM;
  const pos: Record<NodeId, Pt> = {};
  layers.forEach((layer, li) => {
    const along = axis === 'y' ? innerW : innerH;
    const across = axis === 'y' ? innerH : innerW;
    const sl = slots(layer.length, along);
    layer.forEach((id, i) => {
      const s = sl[i]!;
      const bandPos = maxDepth === 0 ? across / 2 : (li / maxDepth) * across;
      const rowShift = (s.row - (s.rows - 1) / 2) * 14;
      const a = s.along;
      pos[id] = axis === 'y'
        ? { x: round(PAD_X + a), y: round(PAD_TOP + bandPos + rowShift) }
        : { x: round(PAD_X + bandPos + rowShift), y: round(PAD_TOP + a) };
    });
  });
  return pos;
}

function loop(g: Graph): Record<NodeId, Pt> {
  const n = g.nodes.length;
  const r = Math.min((MINI_H - PAD_TOP - PAD_BOTTOM) / 2, (MINI_W - 2 * PAD_X) / 2);
  const cx = MINI_W / 2;
  const cy = PAD_TOP + (MINI_H - PAD_TOP - PAD_BOTTOM) / 2;
  const pos: Record<NodeId, Pt> = {};
  g.nodes.forEach((node, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, n);
    pos[node.id] = n === 1 ? { x: round(cx), y: round(cy) } : { x: round(cx + r * Math.cos(a)), y: round(cy + r * Math.sin(a)) };
  });
  return pos;
}

function force(g: Graph): Record<NodeId, Pt> {
  const nodes = [...g.nodes].sort((a, b) => (a.id === g.focus ? -1 : b.id === g.focus ? 1 : 0)); // the focus starts at the middle
  const n = nodes.length;
  const edges = validEdges(nodes, g.edges);
  const idx = new Map(nodes.map((nd, i) => [nd.id, i]));
  const px = new Float64Array(n), py = new Float64Array(n);
  const golden = 2.399963229728653;
  for (let i = 0; i < n; i++) { const r = 14 * Math.sqrt(i); px[i] = r * Math.cos(i * golden); py[i] = r * Math.sin(i * golden); }
  const k = 46; // ideal link length
  const rounds = 220;
  for (let round_ = 0; round_ < rounds; round_++) {
    const t = 1 - round_ / rounds;
    const dx = new Float64Array(n), dy = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let ex = px[i]! - px[j]!, ey = py[i]! - py[j]!;
      let d = Math.hypot(ex, ey);
      if (d < 0.01) { ex = 0.01 * (i + 1); ey = 0.01; d = Math.hypot(ex, ey); }
      const f = (k * k) / d;
      dx[i]! += (ex / d) * f; dy[i]! += (ey / d) * f;
      dx[j]! -= (ex / d) * f; dy[j]! -= (ey / d) * f;
    }
    for (const e of edges) {
      const a = idx.get(e.src)!, b = idx.get(e.dst)!;
      const ex = px[a]! - px[b]!, ey = py[a]! - py[b]!;
      const d = Math.max(0.01, Math.hypot(ex, ey));
      const f = (d * d) / k;
      dx[a]! -= (ex / d) * f; dy[a]! -= (ey / d) * f;
      dx[b]! += (ex / d) * f; dy[b]! += (ey / d) * f;
    }
    for (let i = 0; i < n; i++) {
      dx[i]! -= px[i]! * 0.6; dy[i]! -= py[i]! * 0.9; // gentle gravity, a little stronger on y: the box is wide
      const d = Math.max(0.01, Math.hypot(dx[i]!, dy[i]!));
      const cap = 12 * t + 0.5;
      px[i]! += (dx[i]! / d) * Math.min(d, cap);
      py[i]! += (dy[i]! / d) * Math.min(d, cap);
    }
  }
  // fit into the box, keep the aspect, centre
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) { minX = Math.min(minX, px[i]!); maxX = Math.max(maxX, px[i]!); minY = Math.min(minY, py[i]!); maxY = Math.max(maxY, py[i]!); }
  const innerW = MINI_W - 2 * PAD_X, innerH = MINI_H - PAD_TOP - PAD_BOTTOM;
  // The box is wide, so x and y scale on their own: a settled layout then uses the width it has.
  const sx = maxX > minX ? Math.min(innerW / (maxX - minX), 4) : 1;
  const sy = maxY > minY ? Math.min(innerH / (maxY - minY), 4) : 1;
  const ox = PAD_X + (innerW - (maxX - minX) * sx) / 2 - minX * sx;
  const oy = PAD_TOP + (innerH - (maxY - minY) * sy) / 2 - minY * sy;
  const pts = nodes.map((_, i) => ({ x: ox + px[i]! * sx, y: oy + py[i]! * sy }));
  // Never let two nodes touch. With few nodes every one carries a label, so the gap is wider than it is tall.
  const ax = n <= 14 ? 3 : 1;
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const ex = (pts[i]!.x - pts[j]!.x) / ax, ey = pts[i]!.y - pts[j]!.y;
      const d = Math.hypot(ex, ey);
      if (d < MIN_GAP) {
        const push = (MIN_GAP - d) / 2 + 0.5;
        const ux = d > 0.01 ? ex / d : 1, uy = d > 0.01 ? ey / d : 0;
        pts[i]!.x += ux * push * ax; pts[i]!.y += uy * push; pts[j]!.x -= ux * push * ax; pts[j]!.y -= uy * push;
        moved = true;
      }
    }
    for (const p of pts) { p.x = clamp(p.x, PAD_X / 2, MINI_W - PAD_X / 2); p.y = clamp(p.y, PAD_TOP / 2, MINI_H - PAD_BOTTOM / 2); }
    if (!moved) break;
  }
  const pos: Record<NodeId, Pt> = {};
  nodes.forEach((nd, i) => { pos[nd.id] = { x: round(pts[i]!.x), y: round(pts[i]!.y) }; });
  return pos;
}

/** Settle order: the focus (or the most linked node) first, then outward by link distance, then by position in the list. */
function settleOrder(g: Graph): Record<NodeId, number> {
  const edges = validEdges(g.nodes, g.edges);
  const deg = new Map<NodeId, number>(g.nodes.map((n) => [n.id, 0]));
  const adj = new Map<NodeId, NodeId[]>(g.nodes.map((n) => [n.id, []]));
  for (const e of edges) { deg.set(e.src, deg.get(e.src)! + 1); deg.set(e.dst, deg.get(e.dst)! + 1); adj.get(e.src)!.push(e.dst); adj.get(e.dst)!.push(e.src); }
  const idx = new Map(g.nodes.map((n, i) => [n.id, i]));
  const start = g.focus && idx.has(g.focus) ? g.focus : [...g.nodes].sort((a, b) => deg.get(b.id)! - deg.get(a.id)! || idx.get(a.id)! - idx.get(b.id)!)[0]?.id;
  const dist = new Map<NodeId, number>();
  if (start) {
    dist.set(start, 0);
    const q = [start];
    for (let i = 0; i < q.length; i++) for (const to of adj.get(q[i]!)!) if (!dist.has(to)) { dist.set(to, dist.get(q[i]!)! + 1); q.push(to); }
  }
  const ranked = [...g.nodes].sort((a, b) => (dist.get(a.id) ?? 1e6) - (dist.get(b.id) ?? 1e6) || idx.get(a.id)! - idx.get(b.id)!);
  return Object.fromEntries(ranked.map((n, i) => [n.id, i]));
}

export function layoutMiniGraph(g: Graph): MiniLayout {
  let pos: Record<NodeId, Pt>;
  if (g.nodes.length === 0) pos = {};
  else if (g.layout === 'loop') pos = loop(g);
  else if (g.layout === 'tree') pos = layered(g, 'y');
  else if (g.layout === 'columns') pos = layered(g, 'x');
  else pos = force(g);
  return { pos, order: settleOrder(g), w: MINI_W, h: MINI_H };
}
