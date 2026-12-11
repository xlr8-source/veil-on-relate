import uiText from '../../../contracts/ui_text.json';
import type { GraphData } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import { RelateTabError } from '../core/relate/runner';
import { graphEdge, graphNode } from '../graph/chips.mjs';
import type { Read } from './model';
import { blankRead, errorOf, runQuery, type InsightRead } from './run';
import { compare, decode, DOWN_LIMIT, UP_LIMIT } from './shape';

export { OWNERSHIP_CAP } from './shape';

export interface CompanyGraph { data: GraphData; focus: string; more: boolean }

export const emptyCompanyGraph = (focus: string): CompanyGraph => ({ data: { nodes: [], edges: [], layout: {} }, focus, more: false });

export function shapeCompanyGraph(up: JsonObject[], down: JsonObject[], focus: string): CompanyGraph {
  const nodes = new Map<string, GraphData['nodes'][number]>();
  const edges = new Map<string, GraphData['edges'][number]>();
  for (const path of decode('insight_company_up', up).slice(0, UP_LIMIT)) {
    if (path.ids.at(-1) !== focus || path.labels.at(-1) !== 'Company') {
      throw new RelateTabError('engine_error', null, 'Relate returned an Insights path to a different company.');
    }
    path.ids.forEach((id, i) => {
      if (nodes.has(id)) return;
      const label = path.labels[i]!;
      const name = path.names[i] ?? null;
      const row: JsonObject = label === 'Person' ? { id, display: name! } : { id, name, country: path.countries[i] ?? null };
      nodes.set(id, graphNode(label, row));
    });
    path.edges.forEach((id, i) => {
      edges.set(id, graphEdge('CONTROLS', { id, src: path.ids[i]!, dst: path.ids[i + 1]!, bands: path.bands[i] ?? [] }, uiText.bands));
    });
  }
  for (const row of decode('insight_company_down', down).slice(0, DOWN_LIMIT - 1)) {
    if (!nodes.has(focus)) nodes.set(focus, graphNode('Company', { id: focus }));
    if (!nodes.has(row.dst)) nodes.set(row.dst, graphNode('Company', { id: row.dst, name: row.name }));
    edges.set(row.id, graphEdge('CONTROLS', { id: row.id, src: focus, dst: row.dst, bands: row.bands ?? [] }, uiText.bands));
  }
  const byId = (a: { id: string }, b: { id: string }) => compare(a.id, b.id);
  return {
    data: { nodes: [...nodes.values()].sort(byId), edges: [...edges.values()].sort(byId), layout: {} },
    focus, more: up.length >= UP_LIMIT || down.length >= DOWN_LIMIT,
  };
}

/** The caller owns selection lifetime and discards late results for a previous company. */
export async function readCompanyGraph(read: InsightRead, company: string): Promise<Read<CompanyGraph>> {
  const base = blankRead<CompanyGraph>('insight_company_up', 'not_run');
  if (read.by === 'recorded') return base;
  const up = await runQuery('insight_company_up', read, { company });
  if (up.data === null) return { ...up, data: null };
  const down = await runQuery('insight_company_down', read, { company });
  if (down.data === null) return { ...down, data: null };
  try {
    const data = shapeCompanyGraph(up.data, down.data, company);
    const rows = up.data.length + down.data.length;
    const ms = up.ms === null || down.ms === null ? null : up.ms + down.ms;
    return { ...base, status: rows ? 'ok' : 'empty', ranBy: read.by, data, rows, ms };
  } catch (error) {
    return { ...base, status: 'error', ranBy: read.by, data: null, error: errorOf(error) };
  }
}
