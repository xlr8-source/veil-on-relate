import type { GraphData } from '../../backend/types';
import type { JsonObject } from '../../contracts/common';
import type { Answer, BandChart, MiniGraph, UiPayload } from '../../contracts/ui';
import { indexGraph } from '../../graph/logic';
import { foundOf } from '../../relate/derive';
import { chainCard, templatePayload, uiPayload } from '../../relate/pageEngine';
import { shapeControl } from '../../relate/report/shape';
import { templateById } from '../../relate/templates';
import index from '../../fixtures/demo-replays.json';

export const DEMO_EXAMPLE = index.items[0]!;
export const DEMO_OWNERS = { id: 'owners', values: { company: 'c:ZZ030010', n: 8 } };

/** The same cards for native recording and live tab rows. The answer's prose uses the links the query returned. */
export function demoExamplePayload(data: Pick<GraphData, 'nodes' | 'edges'>, rows: JsonObject[]): UiPayload {
  const index = indexGraph({ ...data, nodes: data.nodes.map((node) => node.label === 'Person' ? { ...node, sub: null } : node) });
  const company = DEMO_OWNERS.values.company;
  const found = foundOf(DEMO_OWNERS.id, company, rows, index);
  const lead = found.items[0];
  const template = templateById(DEMO_OWNERS.id)!;
  const ui = templatePayload(template, DEMO_OWNERS.values, found, index, { count: 1, noneReason: rows.length ? null : 'no_rows' });
  if (!lead) return ui;
  if (!('top' in lead)) throw new Error('Unexpected Owners result.');
  const nodes = found.nodes.map((id) => index.nodes.get(id)!);
  const edges = found.edges.map((id) => index.edges.get(id)!);
  // OWNER-1018 P2-1: the first line is the control sentence Trace gives (shapeControl), worked out from the links the query returned
  const returned = indexGraph({ nodes, edges });
  const text = shapeControl(returned, company, edges.filter((edge) => edge.dst === company).map((edge) => ({ edge: edge.id })),
    found.items.map((item) => ({ nodes: item.nodes, edges: item.edges }))).answer;
  if (text === null) throw new Error('The worked example company has no holder of control.');
  const [table, cypher] = ui.components;
  const refs = ui.sync.highlight;
  const answer: Answer = { kind: 'answer', key: 'c0', title: 'Answer', refs, truncated: false, text, claims: [], measure_text: null };
  const direct = edges.filter((edge) => edge.dst === company);
  const chart: BandChart = {
    kind: 'band_chart', key: 'c3', title: 'Direct controllers', refs: { nodes: [...new Set([company, ...direct.map((edge) => edge.src)])], edges: direct.map((edge) => edge.id) },
    truncated: false, mode: 'band', scale_max: 10000,
    bars: direct.map((edge, i) => {
      const node = index.nodes.get(edge.src)!;
      return { key: `b${i}`, node, label: node.text, lo: edge.lo ?? 0, hi: edge.hi ?? 0, value: null, text: edge.text ?? '', edge_ids: [edge.id], on_click: { do: 'zoom', node: node.id } };
    }),
  };
  const mini: MiniGraph = { kind: 'mini_graph', key: 'c4', title: 'Neighbourhood', refs, truncated: false, layout: 'force', nodes, edges, focus: company, groups: null };
  return uiPayload(template.tool, null, [
    answer,
    chainCard('c1', 'Who controls it', lead, 'owners', index),
    { ...table!, key: 'c2', title: 'Ranked by effective control' },
    chart,
    mini,
    { ...cypher!, key: 'c5' },
  ], ui.sync);
}
