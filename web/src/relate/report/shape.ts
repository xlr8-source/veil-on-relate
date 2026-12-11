import { statementWords } from '../../analytics/signals';
import type { JsonObject, JsonValue } from '../../contracts/common';
import type { Refs } from '../../contracts/ui';
import { indexGraph, type GraphIndex } from '../../graph/logic';
import { isMajority } from '../../genui/psc';
import { controlSentence } from '../pageEngine';
import { fold } from '../search';
import { layersWord } from '../templates';
import { COUNTRY_ALIASES } from '../wholeGraph';

export const strings = (v: JsonValue | undefined): string[] =>
  Array.isArray(v) ? v.filter((item): item is string => typeof item === 'string') : [];

const nodeKeys = ['holder', 'holding', 'company', 'officer', 'other', 'owner', 'sister', 'id'];
export const nameOf = (index: GraphIndex, id: string): string => index.nodes.get(id)?.text ?? 'Unavailable subject';
const word = (value: string): string => value.replaceAll('_', ' ');
const edgeIds = (r: JsonObject): string[] => [...strings(r.edges), ...[r.edge, r.shared_edge].filter((id): id is string => typeof id === 'string')];
export const refsOf = (index: GraphIndex, rows: readonly JsonObject[]): Refs => {
  const edges = [...new Set(rows.flatMap(edgeIds))].filter(id => index.edges.has(id));
  const nodes = rows.flatMap(r => [...strings(r.nodes), ...nodeKeys.map(k => r[k]).filter((id): id is string => typeof id === 'string')]);
  for (const id of edges) {
    const edge = index.edges.get(id)!;
    nodes.push(edge.src, edge.dst);
  }
  return { nodes: [...new Set(nodes)].filter(id => index.nodes.has(id)), edges };
};

/**
 * Whether an owners chain was stopped by the Layers limit rather than ending. The shown query lets a path end in two ways: at the limit, or
 * where no owner outside the path is left. A chain of exactly `depth` layers whose top still has such an owner ended the first way.
 */
export function stoppedByLimit(index: GraphIndex, row: JsonObject, depth: number): boolean {
  const nodes = strings(row.nodes);
  return strings(row.edges).length === depth && (index.inControls.get(nodes[0] ?? '') ?? []).some(edge => !nodes.includes(edge.src));
}

export function rowText(index: GraphIndex, row: JsonObject, section: string): string {
  if (Array.isArray(row.nodes)) {
    const chain = strings(row.nodes).map(id => nameOf(index, id)).join(' → ');
    return row.cut === true ? `${chain} · ${nameOf(index, String(row.nodes[0]))} has owners beyond ${layersWord(strings(row.edges).length)}` : chain;
  }
  if (typeof row.answer === 'string') return row.answer;
  if (section === 'C9') return `${nameOf(index, String(row.sister))} via ${nameOf(index, String(row.owner))}`;
  if (section === 'C10') return `${nameOf(index, String(row.company))} shares ${nameOf(index, String(row.officer))}`;
  if (section === 'P5' || section === 'A5') {
    const relation = (v: JsonValue | undefined) => v === 'OFFICER_OF' ? 'serves as an officer' : 'holds a stake';
    return `${nameOf(index, String(row.company))} · Subject ${relation(row.subject_link)} · ${nameOf(index, String(row.other))} ${relation(row.other_link)}`;
  }
  const detail: Record<string, (v: JsonValue) => string> = {
    status: v => `Status ${word(String(v))}`,
    category: v => word(String(v)),
    incorporated: v => `Incorporated ${v}`,
    sic: v => `Sector codes ${strings(v).join(', ')}`,
    sectors: v => `Sector codes ${strings(v).join(', ')}`,
    companies: v => `${v} companies`,
    statements: v => strings(v).map(statementWords).join(' '),
    kind: v => word(String(v)),
    country: v => String(v),
    class: v => ({ cd_ot: 'Crown dependency or overseas territory', foreign: 'Outside the UK', uk: 'United Kingdom' })[String(v)] ?? word(String(v)),
    role: v => word(String(v)),
    nominee: v => v === true ? 'Nominee' : '',
    appointed: v => `Appointed ${v}`,
    hops: v => `${v} ${v === 1 ? 'layer' : 'layers'} away`,
  };
  const band = typeof row.edge === 'string' ? index.edges.get(row.edge)?.text : null;
  return [...nodeKeys.flatMap(key => typeof row[key] === 'string' ? [nameOf(index, row[key] as string)] : []),
    ...Object.entries(detail).flatMap(([key, format]) => row[key] == null || (Array.isArray(row[key]) && row[key].length === 0) ? [] : [format(row[key]!)]),
    ...(band && (row.bands || section === 'C3') ? [band] : [])].filter(Boolean).join(' · ');
}

export function shapeRows(index: GraphIndex, id: string, section: string, rows: JsonObject[]): JsonObject[] {
  switch (section) {
    case 'A5': return rows.filter(r => r.subject_link === 'CONTROLS' && r.other_link === 'CONTROLS');
    case 'H6': {
      const country = (v: unknown): string => {
        const key = typeof v === 'string' ? fold(v) : '';
        return COUNTRY_ALIASES.get(key) ?? key;
      };
      return rows.filter(row => country(row.subject_country) && country(row.subject_country) === country(row.country));
    }
    case 'C12': return rows.filter(r => r.id !== id && typeof r.id === 'string' && index.nodes.get(r.id)?.label === 'Company');
    default: return rows;
  }
}

export function shapeControl(index: GraphIndex, id: string, holders: JsonObject[], paths: JsonObject[]) {
  const edges = refsOf(index, holders).edges.map(edge => index.edges.get(edge)!).filter(isMajority);
  const direct = controlSentence(indexGraph({ nodes: [...index.nodes.values()], edges }), id);
  const chains = paths.filter(row => {
    const hops = strings(row.edges);
    return hops.length > 1 && edges.some(edge => edge.id === hops.at(-1))
      && hops.every(hop => { const edge = index.edges.get(hop); return edge && isMajority(edge); });
  });
  const top = [...new Set(chains.map(row => strings(row.nodes)[0]).filter((n): n is string => !!n))];
  const answer = top.length === 1 && edges.length === 1
    ? `${nameOf(index, top[0]!)} holds control of ${nameOf(index, id)} through ${nameOf(index, edges[0]!.src)}.`
    : direct;
  return { answer: edges.length ? answer : null, lit: refsOf(index, [...edges.map(edge => ({ edge: edge.id })), ...chains]) };
}
