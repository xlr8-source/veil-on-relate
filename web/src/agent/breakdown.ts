// OWNER-1039 ADD2 chart (design OWNER-1041 sec 7.2): `breakdown {by}`, the tool a chart is drawn from. It adds no Cypher. Each `by` is one of the reviewed Insights reads
// (insights/run.ts runQuery, HELPER_TEXTS) shaped by the Insights shapers (shapeMap, shapeSectors, shapeChains, shapeAddress), so a chart in Ask shows the numbers the
// Insights page shows. Only imports from web/src/insights: nothing there changes. The result is one table (group, companies), every group, never cut; `chart` says what
// the binder needs to draw it (rows.ts Rows.chart). Every word on the chart is the page's (contracts/agent/views.json `breakdown`, ui_text insights).
import views from '../../../contracts/agent/views.json';
import uiText from '../../../contracts/ui_text.json';
import type { JsonObject } from '../contracts/common';
import type { HelperId } from '../core/relate/exec';
import type { Table, TableRow } from '../contracts/ui';
import { shapeAddress, shapeChains, shapeMap } from '../insights/findings';
import { insightRead, runQuery } from '../insights/run';
import { shapeSectors } from '../insights/sectors';
import { compare, decode, MIN_CHAIN_DEPTH } from '../insights/shape';
import type { RelateEngine, RelateResult, WholeResult } from '../relate/engine';
import type { TemplateArgs } from '../relate/templates';
import { noticePayload, uiPayload } from '../relate/pageEngine';

export const BREAKDOWNS = ['country', 'sector', 'status', 'year', 'depth', 'address'] as const;
export type By = (typeof BREAKDOWNS)[number];

/** What the binder needs to draw bars from a breakdown result. `whole` is the number of companies the groups split exactly once, or null when one company can be in two groups. */
export interface ChartInfo { by: By; whole: number | null; ordinal: boolean; title: string; unit: string; groupWord: string }
export type BreakdownResult = WholeResult & { chart?: ChartInfo };

const TOOL = 'breakdown';
const W = views.breakdown;
const fill = (text: string, vars: Record<string, string | number>): string => text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k]));

/** One group of the answer: the page's label, the number of companies, and the ids of those companies (null when the read of the figure has no ids). */
interface Group { label: string; n: number; ids: string[] | null }
interface Shaped { groups: Group[]; whole: number | null; ordinal: boolean; scope: string[] }
type Read = (id: HelperId) => Promise<JsonObject[] | null>;

const sorted = (ids: Iterable<string>): string[] => [...new Set(ids)].sort(compare);
const push = (m: Map<string, string[]>, key: string, id: string): void => { const l = m.get(key); if (l) l.push(id); else m.set(key, [id]); };
const total = (groups: readonly Group[]): number => groups.reduce((n, g) => n + g.n, 0);

/** The company ids of each value of one column of insight_companies (the status or address bucket), or null when that read cannot be had in full. */
async function companiesBy(read: Read, field: 'status' | 'address'): Promise<Map<string, string[]> | null> {
  const raw = await read('insight_companies');
  if (!raw) return null;
  const by = new Map<string, string[]>();
  for (const company of decode('insight_companies', raw)) push(by, company[field], company.id);
  return by;
}

async function byCountry(read: Read): Promise<Shaped | null> {
  const raw = await read('insight_jurisdictions');
  if (!raw) return null;
  const rows = decode('insight_jurisdictions', raw);
  const map = shapeMap(rows);
  const members = new Map<string, string[]>();
  // the place of one row is the shaper's own answer for that row alone, so the spellings of one country are rolled together by Insights' rule, not a copy of it
  for (const row of rows) { const place = shapeMap([row]).rows[0]?.place; if (place !== undefined) push(members, place, row.id); }
  const unknown = map.unknown?.companies ?? 0;
  const by = W.by.country;
  return {
    groups: map.rows.map(({ place, companies }) => ({ label: place, n: companies, ids: sorted(members.get(place) ?? []) })),
    whole: null, ordinal: false,
    scope: [by.scope, ...(unknown > 0 ? [fill(unknown === 1 ? by.unknown_one : by.unknown, { n: unknown })] : [])],
  };
}

async function bySector(read: Read): Promise<Shaped | null> {
  const raw = await read('insight_companies');
  if (!raw) return null;
  const companies = decode('insight_companies', raw);
  const members = new Map<string, string[]>();
  for (const company of companies) for (const { section } of shapeSectors([company], null)) push(members, section, company.id);
  const names = uiText.insights.strip.sectors.names as Record<string, string>;
  const groups = shapeSectors(companies, null)
    .map(({ section, all }): Group => ({ label: names[section] ?? section, n: all, ids: sorted(members.get(section) ?? []) }))
    .sort((a, b) => b.n - a.n || compare(a.label, b.label));
  return { groups, whole: null, ordinal: false, scope: [W.by.sector.scope] };
}

async function byStatus(read: Read): Promise<Shaped | null> {
  const raw = await read('insight_status');
  if (!raw) return null;
  const ids = await companiesBy(read, 'status');
  const words = uiText.insights.strip.status.words as Record<string, string>;
  const groups = decode('insight_status', raw).map(({ key, companies }): Group => ({
    label: key === 'Missing' ? W.not_stated : words[key] ?? key, n: companies, ids: ids ? sorted(ids.get(key) ?? []) : null,
  }));
  return { groups, whole: total(groups), ordinal: false, scope: [W.by.status.scope] };
}

async function byYear(read: Read): Promise<Shaped | null> {
  const raw = await read('insight_years');
  if (!raw) return null;
  const decades = new Map<number | null, number>();
  for (const { year, companies } of decode('insight_years', raw)) {
    const decade = year !== null && /^\d{4}$/.test(year) ? Math.floor(Number(year) / 10) * 10 : null;
    decades.set(decade, (decades.get(decade) ?? 0) + companies);
  }
  // the read of a year has no company ids, and a new Cypher is not allowed here: a decade bar lights nothing
  const groups = [...decades].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a - b))
    .map(([decade, n]): Group => ({ label: decade === null ? W.not_stated : fill(W.decade, { d: decade }), n, ids: null }));
  return { groups, whole: total(groups), ordinal: true, scope: [W.by.year.scope] };
}

async function byDepth(read: Read): Promise<Shaped | null> {
  const raw = await read('insight_chains');
  if (!raw) return null;
  const rows = decode('insight_chains', raw);
  const chains = shapeChains(rows);
  const members = new Map<string, string[]>();
  for (const { id, depth } of rows) push(members, String(depth), id);
  const counts: [number, number][] = [[MIN_CHAIN_DEPTH, chains.facts.exact], ...chains.bars.map((bar): [number, number] => [Number(bar.key.slice('depth_'.length)), bar.values[0]!])];
  const groups = counts.filter(([, n]) => n > 0).map(([depth, n]): Group => ({ label: fill(W.links, { n: depth }), n, ids: sorted(members.get(String(depth)) ?? []) }));
  return { groups, whole: total(groups), ordinal: true, scope: [fill(W.by.depth.scope, { min: MIN_CHAIN_DEPTH })] };
}

async function byAddress(read: Read): Promise<Shaped | null> {
  const raw = await read('insight_address');
  if (!raw) return null;
  const ids = await companiesBy(read, 'address');
  const labels = W.address as Record<string, string>;
  const groups = shapeAddress(decode('insight_address', raw)).bars.filter((bar) => bar.values[0]! > 0)
    .map((bar): Group => ({ label: labels[bar.key] ?? bar.key, n: bar.values[0]!, ids: ids ? sorted(ids.get(bar.key) ?? []) : null }));
  return { groups, whole: total(groups), ordinal: true, scope: [W.by.address.scope] };
}

const SHAPERS: Record<By, (read: Read) => Promise<Shaped | null>> = {
  country: byCountry, sector: bySector, status: byStatus, year: byYear, depth: byDepth, address: byAddress,
};

/** The chart question of a result, when it has one (a breakdown result made by `breakdown`). */
export const chartOf = (r: RelateResult): ChartInfo | null => (r as BreakdownResult).chart ?? null;

export async function breakdown(engine: RelateEngine, by: By): Promise<BreakdownResult> {
  const base = { template: TOOL, args: { by } as TemplateArgs };
  const unavailable = (): BreakdownResult => ({
    ...base, ranBy: 'page', ms: null, total: 0, scope: '', ui: noticePayload(TOOL, 'refused', 'charts_unavailable', W.no_tab),
  });
  const query = engine.query?.bind(engine);
  if (!query || engine.ranBy !== 'relate_tab') return unavailable();
  let ms = 0;
  const live = insightRead('relate_tab', async (ref, params) => {
    const result = await query(ref, params);
    if (!result) throw new Error('Read unavailable');
    return result;
  });
  const read: Read = async (id) => { const r = await runQuery(id, live); ms += r.ms ?? 0; return r.data; };
  const shaped = await SHAPERS[by](read);
  if (!shaped) return unavailable();

  const words = W.by[by];
  const chart: ChartInfo = { by, whole: shaped.whole, ordinal: shaped.ordinal, title: words.title, unit: W.unit, groupWord: words.groups };
  const scope = shaped.scope.join(' ');
  if (shaped.groups.length === 0) {
    const empty = fill(words.empty, { min: MIN_CHAIN_DEPTH });
    return { ...base, ranBy: 'relate_tab', ms, total: 0, scope, chart, ui: noticePayload(TOOL, 'info', 'no_rows', empty) };
  }
  const rows: TableRow[] = shaped.groups.map((g, i) => ({
    key: `g${i}`, node: null, cells: { group: g.label, companies: g.n }, on_click: null,
    on_hover: g.ids ? { do: 'highlight', nodes: g.ids, edges: [] } : null,
  }));
  const table: Table = {
    kind: 'table', key: 'c0', title: words.title, variant: 'ranked', refs: { nodes: [], edges: [] }, truncated: false,
    columns: [{ key: 'group', label: words.column, type: 'text', sortable: false }, { key: 'companies', label: 'Companies', type: 'int', sortable: false }],
    rows, sort: { key: 'companies', order: 'desc' }, total: rows.length,
  };
  const sync = { highlight: { nodes: [], edges: [] }, focus: null, glow: [] };
  return { ...base, ranBy: 'relate_tab', ms, total: rows.length, scope, chart, ui: uiPayload(TOOL, scope, [table], sync) };
}
