import type { JsonObject } from '../contracts/common';
import { HELPER_TEXTS, type HelperId } from '../core/relate/exec';
import { RelateTabError } from '../core/relate/runner';
import type { NodeChip } from '../contracts/ui';
import { BASE_QUERIES, COMPANY_GRAPH_QUERIES, INSIGHT_QUERIES } from './queries';

export const ADDRESS_BUCKETS = ['1', '2-4', '5-19', '20+', 'Missing'] as const;
export const BAND_KEYS = ['25_50', '50_75', '75_100'] as const;
export const HOLDING_ACCOUNTS = ['dormant', 'micro-entity'] as const;
export const CROWD_BUCKET = '20+';
export const MIN_HOLDING_REACH = 3;
export const MIN_CHAIN_DEPTH = Number(HELPER_TEXTS.insight_chains.match(/depth >= (\d+)\b/)![1]);
export const OWNERSHIP_CAP = Number(HELPER_TEXTS.insight_company_up.match(/CONTROLS\*1\.\.(\d+)/)![1]);
export const LOOP_LIMIT = Number(HELPER_TEXTS.insight_loops.match(/LIMIT (\d+)$/)![1]);
export const UP_LIMIT = Number(HELPER_TEXTS.insight_company_up.match(/LIMIT (\d+)$/)![1]);
export const DOWN_LIMIT = Number(HELPER_TEXTS.insight_company_down.match(/LIMIT (\d+)$/)![1]);

export const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

function invalid(): never {
  throw new RelateTabError('engine_error', null, 'Relate returned an invalid Insights row.');
}

function string(value: unknown): string {
  return typeof value === 'string' ? value : invalid();
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
}

function pathLength(value: unknown): number {
  const length = count(value);
  return length > 0 && length <= OWNERSHIP_CAP ? length : invalid();
}

function boolean(value: unknown): boolean {
  return typeof value === 'boolean' ? value : invalid();
}

function nullable<T>(read: (v: unknown) => T) {
  return (value: unknown): T | null => value === null ? null : read(value);
}

function list<T>(read: (v: unknown) => T) {
  return (value: unknown): T[] => Array.isArray(value) ? value.map(read) : invalid();
}

function oneOf<const T extends string>(...values: T[]) {
  return (value: unknown): T => values.includes(value as T) ? value as T : invalid();
}

const strings = list(string);
const optionalString = nullable(string);
const bandValues = nullable(strings);
const status = (value: unknown) => optionalString(value) || 'Missing';
const address = (value: unknown) => optionalString(value) || 'Missing';
const idOnly = (r: JsonObject) => ({ id: string(r.id) });
const reach = (r: JsonObject) => ({ country: string(r.country), entity: string(r.entity), id: string(r.id), hops: pathLength(r.hops) });
const classes = oneOf('cd_ot', 'foreign', 'unknown');

function nodeLabel(labels: unknown): NodeChip['label'] {
  const values = strings(labels);
  const known = (['Company', 'Entity', 'Person'] as const).filter((label) => values.includes(label));
  return known.length === 1 ? known[0]! : invalid();
}

const decoders = {
  counts_nodes: (r: JsonObject) => ({ l: strings(r.l), k: count(r.k) }),
  counts_rels: (r: JsonObject) => ({ t: string(r.t), k: count(r.k) }),
  insight_status: (r: JsonObject) => ({ key: status(r.status), companies: count(r.companies) }),
  insight_years: (r: JsonObject) => ({ year: optionalString(r.year), companies: count(r.companies) }),
  insight_bands: (r: JsonObject) => {
    const links = count(r.links);
    const numeric = nullable(count)(r.numeric);
    const counts = BAND_KEYS.map((band) => ({
      band, shares: nullable(count)(r[`shares_${band}`]), votes: nullable(count)(r[`votes_${band}`]),
    }));
    if (links && (numeric === null || counts.some((row) => row.shares === null || row.votes === null))) invalid();
    return { links, numeric: numeric ?? 0, bands: counts.map((row) => ({ band: row.band, shares: row.shares ?? 0, votes: row.votes ?? 0 })) };
  },
  insight_address: (r: JsonObject) => ({ bucket: address(r.bucket), companies: count(r.companies) }),
  insight_companies: (r: JsonObject) => ({
    id: string(r.id), name: optionalString(r.name), status: status(r.status), address: address(r.address), sic: nullable(strings)(r.sic) ?? [],
  }),
  insight_loops: (r: JsonObject) => {
    const nodes = strings(r.nodes);
    const names = list(optionalString)(r.names);
    const edges = strings(r.edges);
    if (edges.length === 0 || nodes.length !== edges.length + 1 || nodes.length !== names.length || nodes[0] !== nodes.at(-1) ||
        new Set(nodes.slice(0, -1)).size !== edges.length) invalid();
    return { nodes, names, edges };
  },
  insight_chains: (r: JsonObject) => ({ id: string(r.id), depth: pathLength(r.depth) }),
  insight_offshore: reach,
  insight_jurisdictions: (r: JsonObject) => ({ ...reach(r), kind: classes(r.class) }),
  insight_groups: (r: JsonObject) => ({
    id: string(r.id), name: optionalString(r.name), status: status(r.status), peers: strings(r.peers), root: boolean(r.root), below: count(r.below),
  }),
  insight_holdings: (r: JsonObject) => ({
    id: string(r.id), accounts: oneOf(...HOLDING_ACCOUNTS)(r.accounts), below: count(r.below),
  }),
  insight_gaps: (r: JsonObject) => ({
    id: string(r.id), linked: boolean(r.linked), unidentified: nullable(boolean)(r.unidentified) ?? false,
  }),
  insight_matches: idOnly,
  insight_officers: idOnly,
  insight_company_up: (r: JsonObject) => {
    const ids = strings(r.ids);
    const labels = list(nodeLabel)(r.labels);
    const names = list(optionalString)(r.names);
    const countries = list(optionalString)(r.countries);
    const edges = strings(r.edges);
    const bands = list(bandValues)(r.bands);
    if (!edges.length || ids.length !== edges.length + 1 || edges.length !== bands.length ||
        labels.length !== ids.length || names.length !== ids.length || countries.length !== ids.length ||
        labels.some((label, i) => label === 'Person' && names[i] === null)) invalid();
    return { ids, labels, names, countries, edges, bands };
  },
  insight_company_down: (r: JsonObject) => ({
    id: string(r.id), dst: string(r.dst), name: optionalString(r.name), bands: bandValues(r.bands),
  }),
} satisfies Record<(typeof INSIGHT_QUERIES | typeof COMPANY_GRAPH_QUERIES | typeof BASE_QUERIES)[number], (r: JsonObject) => unknown>;

export type RowId = keyof typeof decoders;
export type ShapedRow<K extends RowId> = ReturnType<(typeof decoders)[K]>;
export type InsightRows = Partial<Record<RowId, JsonObject[]>>;
export type ShapedRows = { [K in RowId]?: ShapedRow<K>[] };

function isRowId(id: HelperId): id is RowId {
  return Object.hasOwn(decoders, id);
}

export function decode<K extends RowId>(id: K, rows: JsonObject[]): ShapedRow<K>[] {
  if (!Array.isArray(rows) || (id === 'insight_bands' && rows.length > 1)) invalid();
  return rows.map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) invalid();
    return decoders[id](row) as ShapedRow<K>;
  });
}

export function validateRows(id: HelperId, rows: JsonObject[]): void {
  if (!Array.isArray(rows)) invalid();
  if (isRowId(id)) decode(id, rows);
}

export function shapeBase(rows: InsightRows): { companies: number; links: number } | null {
  if (!rows.counts_nodes || !rows.counts_rels) return null;
  return {
    companies: decode('counts_nodes', rows.counts_nodes).reduce((n, row) => n + (row.l.includes('Company') ? row.k : 0), 0),
    links: decode('counts_rels', rows.counts_rels).reduce((n, row) => n + (row.t === 'CONTROLS' ? row.k : 0), 0),
  };
}

export function shapeRows(rows: InsightRows): ShapedRows {
  return Object.fromEntries(INSIGHT_QUERIES.flatMap((id) => {
    const answer = rows[id];
    return answer === undefined || (id === 'insight_loops' && answer.length >= LOOP_LIMIT) ? [] : [[id, decode(id, answer)]];
  }));
}
