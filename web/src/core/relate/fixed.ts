// The fixed-text door, page side (RELATE-DESIGN sec 1.2). A caller names a query with a FixedRef; the Cypher text is resolved HERE from bundled
// contracts and nowhere else: templates through renderCypher (after resolveValues checks the values), analytics through QUERIES (its $$ tokens
// written in from its own declared params), helpers by importing HELPER_TEXTS from exec.ts. No text ever comes from a caller.
// planFixed then makes the steps the client posts: one statement per message (exec.ts splitStatements), each with the params that statement names
// and nothing else, checked here (helpers have a fixed param shape; template params come only from the template values; analytics take only their
// `$name` placeholders from the caller, each checked). planFixed first takes its own plain copy of the caller's params, checks the copy and puts
// only the copy into the steps, so a caller that changes its object or arrays afterwards changes nothing that is posted.
import { QUERIES } from '../../analytics/runs';
import type { JsonObject, JsonValue } from '../../contracts/common';
import { PEOPLE_PARAMS } from '../../insights/people/texts';
import { COMPANY_ID, renderCypher, resolveValues, templateById } from '../../relate/templates';
import { HELPER_TEXTS, splitStatements, type HelperId } from './exec';
import { RelateTabError, type FixedRef } from './runner';

export interface FixedText { name: string; text: string; params: JsonObject }

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const notFixed = (what: string): RelateTabError => new RelateTabError('refused', 'not_fixed', `There is no fixed query ${what}.`);
const badParams = (why: string): RelateTabError => new RelateTabError('bad_params', null, why);

/** The text of a FixedRef. Throws RelateTabError: `refused`/`not_fixed` for a ref that names nothing, `bad_params` for template values that do not pass. */
export function fixedText(ref: FixedRef): FixedText {
  switch (ref.source) {
    case 'template': {
      const t = typeof ref.id === 'string' ? templateById(ref.id) : undefined;
      if (!t) throw notFixed(`template ${String(ref.id)}`);
      const r = resolveValues(t, ref.values ?? {});
      if (!r.ok) throw badParams(r.text);
      return renderCypher(t, r.values);
    }
    case 'analytics': {
      if (typeof ref.id !== 'string' || !has(QUERIES, ref.id)) throw notFixed(`query ${String(ref.id)}`);
      const q = QUERIES[ref.id];
      const text = q.text.replace(/\$\$(\w+)\$\$/g, (_m, k: string) => {
        const n = q.params[k];
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 8) throw notFixed(`query ${q.id} (token ${k})`);
        return String(n);
      });
      return { name: q.id, text, params: q.params };
    }
    case 'helper': {
      if (typeof ref.id !== 'string' || !has(HELPER_TEXTS, ref.id)) throw notFixed(`helper ${String(ref.id)}`);
      return { name: ref.id, text: HELPER_TEXTS[ref.id], params: {} };
    }
    case 'tool':
      throw new RelateTabError('refused', 'not_fixed', 'not built: tool texts (the agent tools run as templates)');
    default:
      throw notFixed(`source ${String((ref as { source?: unknown }).source)}`);
  }
}

// ---- params ----
const NODE_ID_MAX = 64;
const IDS_MAX = 300;
const NEEDLE_MAX = 120;
type Check = (v: JsonValue | undefined) => boolean;
const nodeId: Check = (v) => typeof v === 'string' && v.length >= 1 && v.length <= NODE_ID_MAX;
const nodeIds: Check = (v) => Array.isArray(v) && v.length <= IDS_MAX && v.every(nodeId);
const needle: Check = (v) => typeof v === 'string' && v.length >= 1 && v.length <= NEEDLE_MAX;
const companyId: Check = (v) => typeof v === 'string' && COMPANY_ID.test(v);
/** The exact params of each helper: every key required, no other key allowed. */
export const HELPER_PARAMS: Record<HelperId, Record<string, Check>> = {
  group_edges: { ids: nodeIds },
  counts_nodes: {},
  counts_rels: {},
  nbr_hop: { ids: nodeIds },
  all_links: {},
  all_nodes: {},
  graph_nodes: {},
  graph_links: {},
  company_control: { id: nodeId },
  company_profile: { id: companyId, links: nodeIds },
  find_company: { q: needle },
  browse_companies: {},
  entity_countries: {},
  top_holders: {},
  holder_total: {},
  officer_counts: {},
  officer_total: {},
  board_right: {},
  deepest_chain: {},
  find_anyone: { q: needle },
  nbr_typed_out: { ids: nodeIds },
  nbr_typed_in: { ids: nodeIds },
  insight_status: {},
  insight_years: {},
  insight_bands: {},
  insight_address: {},
  insight_companies: {},
  insight_loops: {},
  insight_chains: {},
  insight_offshore: {},
  insight_jurisdictions: {},
  insight_groups: {},
  insight_holdings: {},
  insight_gaps: {},
  insight_officers: {},
  insight_matches: {},
  insight_company_up: { company: companyId },
  insight_company_down: { company: companyId },
  ...PEOPLE_PARAMS,   // the People section's pins (insights/people/texts.ts), spread last
};

/** A new copy of the caller's params, plain JSON only (finite numbers, strings, booleans, null, arrays with no holes, plain objects, no cycle,
 *  no `__proto__` key); anything else is bad_params. The same rule as client.ts checkParams, which this file must not import (client.ts is lazy). */
function plainCopy(x: unknown): JsonObject {
  const seen = new Set<object>();
  const walk = (v: unknown): JsonValue => {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('not a finite number'); return v; }
    if (typeof v !== 'object') throw new Error('not JSON');
    if (seen.has(v)) throw new Error('a cycle');
    seen.add(v);
    let out: JsonValue;
    if (Array.isArray(v)) {
      const a: JsonValue[] = [];
      for (let i = 0; i < v.length; i++) a.push(walk(v[i]));   // by index, so a hole reads as undefined and is refused
      out = a;
    } else {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new Error('not a plain object');
      const o: JsonObject = {};
      for (const k of Object.keys(v)) { if (k === '__proto__') throw new Error('a __proto__ key'); o[k] = walk((v as Record<string, unknown>)[k]); }
      out = o;
    }
    seen.delete(v);
    return out;
  };
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw badParams('The parameters must be one JSON object.');
  try {
    return walk(x) as JsonObject;
  } catch {
    throw badParams('The parameters are not plain JSON.');
  }
}

/** The check of each analytics `$name` placeholder a caller may set: a company id, or a search needle of 1 to 120 characters. */
const PLACEHOLDER: Record<string, Check> = {
  $company: (v) => typeof v === 'string' && COMPANY_ID.test(v),
  $a: (v) => typeof v === 'string' && COMPANY_ID.test(v),
  $b: (v) => typeof v === 'string' && COMPANY_ID.test(v),
  $person: (v) => typeof v === 'string' && /^p:[A-Za-z0-9]{1,32}$/.test(v),
  $entity: (v) => typeof v === 'string' && /^e:[A-Za-z0-9]{1,32}$/.test(v),
  $q: needle,
};

/** One message: a fixed statement, its own params, and the params it takes from an earlier step's first row (`$stepN.col`). */
export interface Step { text: string; params: JsonObject; from: Record<string, { step: number; col: string }> }
/** The steps of a ref, in order, and which steps' rows make the result (a step that feeds a later one is not part of it, as analytics.py). */
export interface FixedPlan { name: string; text: string; steps: Step[]; outputs: number[] }

const usedNames = (statement: string): string[] => [...new Set([...statement.matchAll(/(?<!\$)\$([A-Za-z_]\w*)/g)].map((m) => m[1]!))];
const STEP_REF = /^\$step([1-9])\.([A-Za-z_]\w*)$/;

/** Turn a ref and the caller's params into the steps to post. Throws RelateTabError (not_fixed, bad_params). */
export function planFixed(ref: FixedRef, given: JsonObject): FixedPlan {
  const ft = fixedText(ref);
  const params = plainCopy(given);
  if (ref.source === 'template') {
    if (Object.keys(params).length > 0) throw badParams('A template takes its values from the FixedRef, not from params.');
    return { name: ft.name, text: ft.text, steps: [{ text: ft.text, params: ft.params, from: {} }], outputs: [0] };
  }
  if (ref.source === 'helper') {
    const spec = HELPER_PARAMS[ref.id];
    for (const k of Object.keys(params)) if (!has(spec, k)) throw badParams(`The helper ${ref.id} takes no parameter ${k}.`);
    for (const [k, ok] of Object.entries(spec)) if (!ok(params[k])) throw badParams(`The parameter ${k} of ${ref.id} is not valid.`);
    return { name: ft.name, text: ft.text, steps: [{ text: ft.text, params: { ...params }, from: {} }], outputs: [0] };
  }
  // analytics: each statement gets the names it uses, from the caller or from the declared value; `$name` placeholders must come from the caller.
  // The caller may set only those placeholders, each checked; a `$$token$$` (the depth), a declared constant and a `$stepN.col` are never the caller's.
  const declared = ft.params;
  const tokens = new Set([...QUERIES[ref.id as keyof typeof QUERIES].text.matchAll(/\$\$(\w+)\$\$/g)].map((m) => m[1]!));
  for (const k of Object.keys(params)) {
    if (!has(declared, k)) throw badParams(`The query ${ft.name} takes no parameter ${k}.`);
    if (tokens.has(k)) throw badParams(`The query ${ft.name} fixes ${k}; a caller cannot change it.`);
    const d = declared[k];
    const check = typeof d === 'string' && has(PLACEHOLDER, d) ? PLACEHOLDER[d]! : null;
    if (!check) throw badParams(`The query ${ft.name} fixes ${k}; a caller cannot change it.`);
    if (!check(params[k])) throw badParams(`The parameter ${k} of ${ft.name} is not valid.`);
  }
  if (declared.a === '$a' && declared.b === '$b' && has(params, 'a') && params.a === params.b) throw badParams(`The query ${ft.name} needs two different companies.`);
  const statements = splitStatements(ft.text);
  const feeds = new Set<number>();
  const steps = statements.map((text, i): Step => {
    const own: JsonObject = {};
    const from: Step['from'] = {};
    for (const k of usedNames(text)) {
      const d = has(declared, k) ? declared[k] : undefined;
      const ref1 = typeof d === 'string' ? STEP_REF.exec(d) : null;
      if (ref1 && !has(params, k)) {
        const step = Number(ref1[1]) - 1;
        if (step >= i) throw badParams(`The query ${ft.name} reads a later step.`);
        from[k] = { step, col: ref1[2]! };
        feeds.add(step);
        continue;
      }
      const v = has(params, k) ? params[k] : d;
      if (v === undefined || (typeof v === 'string' && v.startsWith('$') && !has(params, k))) throw badParams(`The query ${ft.name} needs a value for ${k}.`);
      own[k] = v;
    }
    return { text, params: own, from };
  });
  return { name: ft.name, text: ft.text, steps, outputs: steps.map((_, i) => i).filter((i) => !feeds.has(i)) };
}

/** The params of a step, with the values it takes from earlier steps: the first row's column; a vector gives its plain list (`.values`). */
export function stepParams(step: Step, prior: { columns: string[]; rows: JsonObject[] }[]): JsonObject {
  const out: JsonObject = { ...step.params };
  for (const [k, { step: n, col }] of Object.entries(step.from)) {
    const row = prior[n]?.rows[0];
    let v: JsonValue | undefined = row ? row[col] : undefined;
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && Array.isArray((v as JsonObject).values)) v = (v as JsonObject).values;
    if (!Array.isArray(v)) throw badParams(`The earlier step gave no value for ${k}.`);
    out[k] = v;
  }
  return out;
}

/** The rows of the output steps, in order; the columns are every output column, first seen first. */
export function resultOf(plan: FixedPlan, results: { columns: string[]; rows: JsonObject[] }[]): { columns: string[]; rows: JsonObject[] } {
  const columns: string[] = [];
  const rows: JsonObject[] = [];
  for (const i of plan.outputs) {
    const r = results[i]!;
    for (const c of r.columns) if (!columns.includes(c)) columns.push(c);
    rows.push(...r.rows);
  }
  return { columns, rows };
}
