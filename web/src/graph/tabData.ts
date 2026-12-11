import uiText from '../../../contracts/ui_text.json';
import type { JsonObject } from '../contracts/common';
import type { GraphData } from '../backend/types';
import type { TabRuntime } from '../core/relate';
import type { StoreInfo } from '../core/relate/protocol';
import { graphEdge, graphNode } from './chips.mjs';

/** One Relate read behind a picture (R1 S1): the helper's name, the Cypher that ran, Relate's own engine ms and the rows it returned. */
export interface RelateRead { name: string; text: string; ms: number; rows: number }
/** The graph of the open store, as Relate read it, with the reads that gave it. */
export type TabProjection = Pick<GraphData, 'nodes' | 'edges'> & { reads: RelateRead[] };

const projections = new WeakMap<StoreInfo, Promise<TabProjection>>();

/** Explore and its worked example share one projection per ready store. */
export function readTabProjection(tab: Pick<TabRuntime, 'fixed'>, store: StoreInfo): Promise<TabProjection> {
  const known = projections.get(store);
  if (known) return known;
  const pending = queryProjection(tab).catch((error: unknown) => {
    projections.delete(store);
    throw error;
  });
  projections.set(store, pending);
  return pending;
}

const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export function projectedNodes(rows: JsonObject[]) {
  return (['Company', 'Entity', 'Person'] as const).flatMap(label => rows
    .filter(row => Array.isArray(row.labels) && row.labels.includes(label))
    .map(row => graphNode(label, row)).sort(byId));
}

async function queryProjection(tab: Pick<TabRuntime, 'fixed'>): Promise<TabProjection> {
  const nodes = await tab.fixed({ source: 'helper', id: 'graph_nodes' }, {}, { lane: 'background' });
  const links = await tab.fixed({ source: 'helper', id: 'graph_links' }, {}, { lane: 'background' });
  if (nodes.truncated || links.truncated) throw new Error('The graph query was truncated.');
  return {
    nodes: projectedNodes(nodes.rows),
    edges: (['CONTROLS', 'OFFICER_OF'] as const).flatMap((type) => links.rows
      .filter((row) => row.type === type)
      .map((row) => graphEdge(type, row, uiText.bands)).sort(byId)),
    reads: [
      { name: 'graph_nodes', text: nodes.text, ms: nodes.ms, rows: nodes.rows.length },
      { name: 'graph_links', text: links.text, ms: links.ms, rows: links.rows.length },
    ],
  };
}

const EDGE_FIELDS = ['src', 'dst', 'type', 'lo', 'hi', 'text', 'role', 'role_class', 'appointed_on'] as const;

/**
 * The same picture, regardless of row order: nodes by id with the same label and words, links by id with every field a link shows (ends, type,
 * bounds, words, officer role, role class and appointment date; a field an older snapshot omits counts as null).
 * "The picture matches" (GraphReadLine) is said only when this holds.
 */
export function sameGraph(a: Pick<GraphData, 'nodes' | 'edges'>, b: Pick<GraphData, 'nodes' | 'edges'>): boolean {
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false;
  const nodes = new Map(a.nodes.map((n) => [n.id, n]));
  const edges = new Map(a.edges.map((e) => [e.id, e]));
  return b.nodes.every((n) => {
    const node = nodes.get(n.id);
    return node?.label === n.label && node.text === n.text && (node.sub ?? null) === (n.sub ?? null);
  }) && b.edges.every((e) => {
    const edge = edges.get(e.id);
    return !!edge && EDGE_FIELDS.every((f) => (edge[f] ?? null) === (e[f] ?? null));
  });
}
