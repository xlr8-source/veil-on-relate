// The precomputed layout: ForceAtlas2 (graphology) from a start that depends only on the node ids, so the same graph gives the
// same layout on every machine. Output is integers (the float rule) and a sha256 over the sorted id:x:y lines.
// Plain .mjs: scripts/build-data.mjs runs it under node and the tests import it. It uses node:crypto, so it is not for the browser bundle.
import { createHash } from 'node:crypto';
import Graph from 'graphology';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import { fnv1a } from './hash.mjs';

export { fnv1a };

const unit = (h) => h / 0x100000000;

/**
 * @param {string[]} ids node ids, any order
 * @param {[string, string][]} pairs edges as id pairs, any order
 * @param {{ iterations?: number, extent?: number, scalingRatio?: number, gravity?: number }} [opts]
 * @returns {Record<string, [number, number]>} integer coordinates, largest absolute value about `extent`
 */
export function computeLayout(ids, pairs, opts = {}) {
  const iterations = opts.iterations ?? 300;
  const extent = opts.extent ?? 6000;
  const sorted = [...new Set(ids)].sort();
  if (sorted.length === 0) return {};
  const g = new Graph({ type: 'undirected', multi: false, allowSelfLoops: false });
  for (const id of sorted) {
    const a = unit(fnv1a(`x:${id}`)) * 2 * Math.PI;
    const r = 5 + Math.sqrt(unit(fnv1a(`r:${id}`))) * Math.sqrt(sorted.length) * 2;
    g.addNode(id, { x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  for (const [a, b] of [...pairs].sort((p, q) => (p[0] + p[1] < q[0] + q[1] ? -1 : p[0] + p[1] > q[0] + q[1] ? 1 : 0))) {
    if (a !== b && g.hasNode(a) && g.hasNode(b) && !g.hasEdge(a, b)) g.addEdge(a, b);
  }
  if (sorted.length > 1) {
    const settings = {
      ...forceAtlas2.inferSettings(g),
      barnesHutOptimize: sorted.length > 500,
      scalingRatio: opts.scalingRatio ?? 8,
      gravity: opts.gravity ?? 0.6,
      slowDown: 4,
    };
    forceAtlas2.assign(g, { iterations, settings });
  }
  let max = 1;
  g.forEachNode((_, a) => { max = Math.max(max, Math.abs(a.x), Math.abs(a.y)); });
  const k = extent / max;
  const out = {};
  for (const id of sorted) {
    const a = g.getNodeAttributes(id);
    out[id] = [Math.round(a.x * k), Math.round(a.y * k)];
  }
  return out;
}

/** sha256 hex of the layout: lines "id:x:y" sorted by id. */
export function layoutSha(layout) {
  const h = createHash('sha256');
  for (const id of Object.keys(layout).sort()) h.update(`${id}:${layout[id][0]}:${layout[id][1]}\n`);
  return h.digest('hex');
}
