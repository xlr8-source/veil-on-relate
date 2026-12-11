// The Run on Relate data (N-REL): one RelateRun for each analytic, read from the runs.json of the snapshot. Relate ran every query when
// the snapshot was built, so the only honest states today are recorded (with the numbers it measured), not_run (too slow, so none), and
// not_built (no record). Nothing here ever says live or in the tab: those states need a runner, and none ships yet (arch sec 9).
import queriesFile from '../../../contracts/relate_analytics.json';
import templatesFile from '../../../contracts/relate_templates.json';
import type { JsonObject } from '../contracts/common';
import type { NodeId } from '../contracts/ui';
import { renderCypher, templateById } from '../relate/templates';
import { parseQueries } from './parse';
import { usToMs } from './text';
import { COMPANY_QUERIES, type AnalyticsQuery, type CompanyQueryId, type QueryId, type RelateRun, type Runs } from './types';

/** contracts/relate_analytics.json, parsed, with every `ref` resolved to the template text byte for byte. */
export const QUERIES: Record<QueryId, AnalyticsQuery> = parseQueries(queriesFile, templatesFile);

/** The four answers the page computes with a walker that a whole-dataset test proves equal to the recorded Relate rows (consistency.test.ts). */
const CHECKED: readonly QueryId[] = ['owners', 'loops', 'outside', 'group'];
const isCompanyQuery = (q: QueryId): q is CompanyQueryId => (COMPANY_QUERIES as readonly string[]).includes(q);

function shownQuery(q: QueryId, runs: Runs | null, companyId: NodeId | undefined, params: JsonObject | undefined): { text: string; params: JsonObject } | null {
  const spec = QUERIES[q];
  if (spec.scope === 'company') {
    if (companyId === undefined) throw new Error(`runFor(${q}) needs a company`);
    const t = CHECKED.includes(q) ? templateById(q) : undefined;
    if (t) {
      const r = renderCypher(t, t.fields.some((f) => f.key === 'n') ? { company: companyId, n: 8 } : { company: companyId });
      return { text: r.text, params: r.params };
    }
    return { text: spec.text, params: Object.fromEntries(Object.entries(spec.params).map(([k, v]) => [k, v === '$company' ? companyId : v])) as JsonObject };
  }
  if (q === 'path' || q === 'search') {
    const given = params ?? (runs?.dataset_params?.[q] as JsonObject | undefined);
    if (!given) return null;
    if (q === 'path') {
      const r = renderCypher(templateById('path')!, { a: String(given['a']), b: String(given['b']) });
      return { text: r.text, params: r.params };
    }
    return { text: spec.text, params: { q: given['q'] ?? null } as JsonObject };
  }
  return { text: spec.text, params: spec.params };
}

const notBuilt = (q: QueryId): RelateRun => ({
  query: { name: null, text: '', params: {} }, capability: QUERIES[q].capability, state: 'not_built', where: null, rows: null, ms: null,
  relate: null, at: null, shaping: [], matches: null, not_run_reason: null,
});

/**
 * The run of one analytic. `companyId` is required for a company query; `params` for the two dataset queries that take some
 * (path, search) when the caller wants other values than the recorded ones.
 */
export function runFor(q: QueryId, runs: Runs | null, companyId?: NodeId, params?: JsonObject): RelateRun {
  const spec = QUERIES[q];
  const shown = shownQuery(q, runs, companyId, params);
  if (!runs || !shown) return notBuilt(q);
  let rec: [number | null, number | null] | undefined;
  if (isCompanyQuery(q)) {
    const i = runs.company_order.indexOf(q);
    rec = i < 0 ? undefined : runs.company_runs[companyId!]?.[i];
  } else {
    const d = spec.scope === 'dataset' ? runs.dataset_runs[q as keyof Runs['dataset_runs']] : undefined;
    rec = d ? [d.rows, d.us] : undefined;
  }
  if (!rec) return notBuilt(q);
  const base = { query: { name: q, text: shown.text, params: shown.params }, capability: spec.capability, relate: runs.relate, at: runs.at, shaping: [...spec.shaping] };
  if (rec[0] === null || rec[1] === null) return { ...base, state: 'not_run', where: null, rows: null, ms: null, matches: null, not_run_reason: 'too_slow' };
  return { ...base, state: 'recorded', where: runs.where, rows: rec[0], ms: usToMs(rec[1]), matches: CHECKED.includes(q) ? 'checked' : null, not_run_reason: null };
}
