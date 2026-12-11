// Parsers for the analytics files. Each takes unknown data and returns it typed, or throws a ContractError naming the first problem.
// They are as strict as contracts/analytics.schema.json (closed objects, ints and strings only, no person key or register path anywhere)
// and add the cross-reference rules a schema cannot say (every id a block names has a chip). The Python twin of the rules is in
// tests/test_analytics_contract.py (`reference_problems`, `query_problems`).
import { ContractError, arr, int, jsonValue, nullable, obj, oneOf, pattern, str, type JsonObject } from '../contracts/common';
import { parseEdgeChip, parseNodeChip, type BandValue, type EdgeChip, type NodeChip } from '../contracts/ui';
import {
  CAPABILITIES, COMPANY_QUERIES, DATASET_QUERIES, NODE_QUERIES, FACTS_FORMAT, FEATURES_FORMAT, INSIGHTS_FORMAT, QUERIES_FORMAT, RUNS_FORMAT,
  type AnalyticsQuery, type Block, type CompanyFacts, type CompanyQueryId, type DatasetQueryId, type DatasetRef, type Facts, type GroupRow,
  type InsightCounts, type Insights, type LoopRow, type OffshoreChain, type OffshoreView, type PersonFacts, type QueryId, type RelateFeature,
  type Runs, type StatementRow, type UboRow,
} from './types';

const NODE_ID = /^[cep]:[A-Za-z0-9]{1,32}$/;
const COMPANY_ID = /^c:[A-Za-z0-9]{1,32}$/;
const PERSON_ID = /^p:[A-Za-z0-9]{1,32}$/;
const ENTITY_ID = /^e:[A-Za-z0-9]{1,32}$/;
const EDGE_ID = /^r:[A-Za-z0-9]{1,32}$/;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
// What must never reach a page: a reach key, a UK register path. A birth word has no key to live in, because every object is closed.
const FORBIDDEN = /k:[a-z2-7]{26}|\/officers\/|\/persons-with-significant-control\//;
const ALL_QUERIES: readonly string[] = [...COMPANY_QUERIES, ...DATASET_QUERIES, ...NODE_QUERIES];

const companyId = (x: unknown, p: string) => pattern(x, p, COMPANY_ID, 'a company id (c:)');
const nodeId = (x: unknown, p: string) => pattern(x, p, NODE_ID, 'a node id');
const edgeId = (x: unknown, p: string) => pattern(x, p, EDGE_ID, 'a control edge id (r:)');
const count = (x: unknown, p: string) => int(x, p, 0);
const strings = (x: unknown, p: string) => arr(x, p, str);
const date = (x: unknown, p: string) => pattern(x, p, DATE, 'a date, yyyy-mm-dd');

/** An object with exactly these keys: every required one present, nothing unlisted. */
function closed(x: unknown, p: string, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  const o = obj(x, p, required);
  for (const k of Object.keys(o)) if (!required.includes(k) && !optional.includes(k)) throw new ContractError(`${p}.${k}`, 'is not allowed here');
  return o;
}

function noPersonKey(x: unknown, p: string): void {
  if (typeof x === 'string') {
    if (FORBIDDEN.test(x)) throw new ContractError(p, 'holds a person key or a register path');
  } else if (Array.isArray(x)) x.forEach((v, i) => noPersonKey(v, `${p}[${i}]`));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { noPersonKey(k, `${p}.<key ${k}>`); noPersonKey(v, `${p}.${k}`); }
}

function format(o: Record<string, unknown>, p: string, want: string): void {
  if (o['format'] !== want) throw new ContractError(`${p}.format`, `must be ${want}`);
}

function datasetRef(x: unknown, p: string): DatasetRef {
  const o = closed(x, p, ['id', 'kind', 'manifest_sha256', 'slice_rule']);
  const sliceRule = nullable(o['slice_rule'], `${p}.slice_rule`, str);
  if (sliceRule !== null) throw new ContractError(`${p}.slice_rule`, 'must be null for the invented dataset');
  return {
    id: oneOf(o['id'], `${p}.id`, ['demo'] as const), kind: oneOf(o['kind'], `${p}.kind`, ['invented'] as const),
    manifest_sha256: pattern(o['manifest_sha256'], `${p}.manifest_sha256`, /^[0-9a-f]{64}$/, '64 hex characters'),
    slice_rule: null,
  };
}

function bandValue(x: unknown, p: string): BandValue {
  const o = closed(x, p, ['lo', 'hi', 'text']);
  const lo = int(o['lo'], `${p}.lo`, 0, 10000);
  return { lo, hi: int(o['hi'], `${p}.hi`, lo, 10000), text: str(o['text'], `${p}.text`) };
}

function chip(x: unknown, p: string): NodeChip {
  closed(x, p, ['id', 'label', 'text', 'sub', 'badge']);
  return parseNodeChip(x, p);
}
function edgeChip(x: unknown, p: string): EdgeChip {
  closed(x, p, ['id', 'type', 'src', 'dst', 'lo', 'hi', 'text']);
  const e = parseEdgeChip(x, p);
  if (e.type !== 'CONTROLS' || !EDGE_ID.test(e.id)) throw new ContractError(p, 'must be a CONTROLS edge (no officer or maybe-same edge on these pages)');
  return e;
}

function block<T>(x: unknown, p: string, id: string, query: DatasetQueryId, item: (v: unknown, p: string) => T, maxItems: number): Block<T> {
  const o = closed(x, p, ['id', 'query', 'status', 'total', 'notes', 'items']);
  if (o['id'] !== id) throw new ContractError(`${p}.id`, `must be ${id}`);
  if (o['query'] !== query) throw new ContractError(`${p}.query`, `must be ${query}`);
  const items = arr(o['items'], `${p}.items`, item, maxItems);
  const status = oneOf(o['status'], `${p}.status`, ['ok', 'empty'] as const);
  if ((status === 'empty') !== (items.length === 0)) throw new ContractError(`${p}.status`, 'must be empty exactly when there are no items');
  const total = count(o['total'], `${p}.total`);
  if (total < items.length) throw new ContractError(`${p}.total`, 'is smaller than the items listed');
  return { id, query, status, total, notes: strings(o['notes'], `${p}.notes`), items };
}

const uboRow = (x: unknown, p: string): UboRow => {
  const o = closed(x, p, ['rank', 'person', 'companies', 'majority', 'items_total', 'items']);
  const person = closed(o['person'], `${p}.person`, ['key', 'text', 'sub']);
  const items = arr(o['items'], `${p}.items`, (v, ip) => {
    const i = closed(v, ip, ['company', 'band', 'layers', 'majority']);
    if (typeof i['majority'] !== 'boolean') throw new ContractError(`${ip}.majority`, 'must be true or false');
    return { company: companyId(i['company'], `${ip}.company`), band: bandValue(i['band'], `${ip}.band`), layers: int(i['layers'], `${ip}.layers`, 1, 8), majority: i['majority'] };
  }, 20);
  const items_total = count(o['items_total'], `${p}.items_total`);
  if (items_total < items.length) throw new ContractError(`${p}.items_total`, 'is smaller than the companies listed');
  return {
    rank: int(o['rank'], `${p}.rank`, 1, 10),
    person: {
      key: pattern(person['key'], `${p}.person.key`, /^(g[0-9]+|p:[A-Za-z0-9]{1,32})$/, 'a group key (g7) or a per-company person id (p:...)'),
      text: str(person['text'], `${p}.person.text`), sub: nullable(person['sub'], `${p}.person.sub`, str),
    },
    companies: count(o['companies'], `${p}.companies`), majority: count(o['majority'], `${p}.majority`), items_total, items,
  };
};

const loopRow = (x: unknown, p: string): LoopRow => {
  const o = closed(x, p, ['size', 'nodes', 'edges']);
  const size = int(o['size'], `${p}.size`, 1, 8);
  const nodes = arr(o['nodes'], `${p}.nodes`, companyId);
  const edges = arr(o['edges'], `${p}.edges`, edgeId);
  if (nodes.length !== size + 1 || edges.length !== size || nodes[0] !== nodes[size]) throw new ContractError(p, 'is not a closed loop of its size');
  return { size, nodes, edges };
};

const offshoreView = (x: unknown, p: string): OffshoreView => {
  const o = closed(x, p, ['by_country', 'longest']);
  return {
    by_country: arr(o['by_country'], `${p}.by_country`, (v, cp) => {
      const c = closed(v, cp, ['country', 'class', 'companies', 'owners']);
      return { country: str(c['country'], `${cp}.country`), class: oneOf(c['class'], `${cp}.class`, ['cd_ot', 'foreign', 'other'] as const), companies: count(c['companies'], `${cp}.companies`), owners: count(c['owners'], `${cp}.owners`) };
    }, 9),
    longest: arr(o['longest'], `${p}.longest`, (v, cp): OffshoreChain => {
      const c = closed(v, cp, ['top', 'company', 'nodes', 'edges', 'layers']);
      const layers = int(c['layers'], `${cp}.layers`, 1, 8);
      const nodes = arr(c['nodes'], `${cp}.nodes`, nodeId);
      const edges = arr(c['edges'], `${cp}.edges`, edgeId);
      if (nodes.length !== layers + 1 || edges.length !== layers) throw new ContractError(cp, 'has a length that does not match its layers');
      return { top: pattern(c['top'], `${cp}.top`, ENTITY_ID, 'an entity id (e:)'), company: companyId(c['company'], `${cp}.company`), nodes, edges, layers };
    }, 5),
  };
};

const groupRow = (x: unknown, p: string): GroupRow => {
  const o = closed(x, p, ['key', 'label', 'members', 'sample', 'cut_below']);
  return {
    key: pattern(o['key'], `${p}.key`, /^G[0-9]+$/, 'a group key like G1'), label: companyId(o['label'], `${p}.label`), members: int(o['members'], `${p}.members`, 2),
    sample: arr(o['sample'], `${p}.sample`, companyId, 8), cut_below: nullable(o['cut_below'], `${p}.cut_below`, (v, vp) => int(v, vp, 1)),
  };
};

const statementRow = (x: unknown, p: string): StatementRow => {
  const o = closed(x, p, ['code', 'companies']);
  return { code: pattern(o['code'], `${p}.code`, /^[a-z0-9_-]{1,120}$/, 'a statement code'), companies: count(o['companies'], `${p}.companies`) };
};

export function parseInsights(x: unknown): Insights {
  noPersonKey(x, 'insights');
  const o = closed(x, 'insights', ['format', 'dataset', 'counts', 'nodes', 'edges', 'blocks']);
  format(o, 'insights', INSIGHTS_FORMAT);
  const c = closed(o['counts'], 'insights.counts', ['companies', 'persons', 'entities', 'controls', 'loops', 'companies_in_loops', 'offshore_companies', 'groups', 'no_identified_controller']);
  const counts = Object.fromEntries(Object.keys(c).map((k) => [k, count(c[k], `insights.counts.${k}`)])) as unknown as InsightCounts;
  const nodes = Object.fromEntries(Object.entries(obj(o['nodes'], 'insights.nodes')).map(([k, v]) => {
    const n = chip(v, `insights.nodes.${k}`);
    if (n.id !== k) throw new ContractError(`insights.nodes.${k}`, 'has a chip with another id');
    return [k, n];
  }));
  const edges = Object.fromEntries(Object.entries(obj(o['edges'], 'insights.edges')).map(([k, v]) => {
    const e = edgeChip(v, `insights.edges.${k}`);
    if (e.id !== k) throw new ContractError(`insights.edges.${k}`, 'has a chip with another id');
    for (const end of [e.src, e.dst]) if (!(end in nodes)) throw new ContractError(`insights.edges.${k}`, `has no chip for ${end}`);
    return [k, e];
  }));
  const b = closed(o['blocks'], 'insights.blocks', ['ubo_ranking', 'loops', 'offshore', 'groups', 'unidentified']);
  const blocks: Insights['blocks'] = {
    ubo_ranking: block(b['ubo_ranking'], 'insights.blocks.ubo_ranking', 'ubo_ranking', 'ubo_paths', uboRow, 10),
    loops: block(b['loops'], 'insights.blocks.loops', 'loops', 'cycles_all', loopRow, 200),
    offshore: block(b['offshore'], 'insights.blocks.offshore', 'offshore', 'offshore_paths', offshoreView, 1),
    groups: block(b['groups'], 'insights.blocks.groups', 'groups', 'company_links', groupRow, 8),
    unidentified: block(b['unidentified'], 'insights.blocks.unidentified', 'unidentified', 'no_controller', statementRow, 40),
  };
  blocks.ubo_ranking.items.forEach((r, i) => { if (r.rank !== i + 1) throw new ContractError(`insights.blocks.ubo_ranking.items[${i}].rank`, 'must be the position in the ranking, 1 to n'); });
  const needNode = (id: string, p: string) => { if (!(id in nodes)) throw new ContractError(p, `has no chip for ${id}`); };
  const needEdge = (id: string, p: string) => { if (!(id in edges)) throw new ContractError(p, `has no chip for ${id}`); };
  blocks.ubo_ranking.items.forEach((r, i) => r.items.forEach((it, j) => needNode(it.company, `insights.blocks.ubo_ranking.items[${i}].items[${j}]`)));
  blocks.loops.items.forEach((r, i) => { r.nodes.forEach((n) => needNode(n, `insights.blocks.loops.items[${i}]`)); r.edges.forEach((e) => needEdge(e, `insights.blocks.loops.items[${i}]`)); });
  blocks.offshore.items.forEach((v) => v.longest.forEach((ch, i) => {
    for (const n of [ch.top, ch.company, ...ch.nodes]) needNode(n, `insights.blocks.offshore.items[0].longest[${i}]`);
    ch.edges.forEach((e) => needEdge(e, `insights.blocks.offshore.items[0].longest[${i}]`));
  }));
  blocks.groups.items.forEach((g, i) => [g.label, ...g.sample].forEach((n) => needNode(n, `insights.blocks.groups.items[${i}]`)));
  return { format: INSIGHTS_FORMAT, dataset: datasetRef(o['dataset'], 'insights.dataset'), counts, nodes, edges, blocks };
}

const companyFacts = (x: unknown, p: string): CompanyFacts => {
  const o = closed(x, p, ['status', 'category', 'incorporated', 'sic', 'statements', 'address_shared', 'origin'], ['loop', 'group', 'similar', 'cut_below']);
  const out: CompanyFacts = {
    status: str(o['status'], `${p}.status`), category: nullable(o['category'], `${p}.category`, str), incorporated: nullable(o['incorporated'], `${p}.incorporated`, date),
    sic: strings(o['sic'], `${p}.sic`), statements: strings(o['statements'], `${p}.statements`),
    address_shared: nullable(o['address_shared'], `${p}.address_shared`, (v, vp) => oneOf(v, vp, ['1', '2-4', '5-19', '20+'] as const)),
    origin: nullable(o['origin'], `${p}.origin`, str),
  };
  if (o['loop'] !== undefined) { if (o['loop'] !== 1) throw new ContractError(`${p}.loop`, 'must be 1 or absent'); out.loop = 1; }
  if (o['group'] !== undefined) {
    const g = arr(o['group'], `${p}.group`, (v, vp) => (typeof v === 'string' ? v : int(v, vp, 2)));
    if (g.length !== 2 || typeof g[0] !== 'string' || typeof g[1] !== 'number') throw new ContractError(`${p}.group`, 'must be [group key, member count]');
    out.group = [g[0], g[1]];
  }
  if (o['similar'] !== undefined) {
    out.similar = arr(o['similar'], `${p}.similar`, (v, vp): [string, number] => {
      const t = arr(v, vp, (e, ep) => (typeof e === 'string' ? e : int(e, ep, 0, 1000)));
      if (t.length !== 2 || typeof t[0] !== 'string' || typeof t[1] !== 'number') throw new ContractError(vp, 'must be [node id, per-mille score]');
      return [nodeId(t[0], `${vp}[0]`), t[1]];
    });
  }
  if (o['cut_below'] !== undefined) out.cut_below = int(o['cut_below'], `${p}.cut_below`, 1);
  return out;
};

const one = (x: unknown, p: string): 1 => { if (x !== 1) throw new ContractError(p, 'must be 1'); return 1; };

export function parseFacts(x: unknown): Facts {
  noPersonKey(x, 'facts');
  const o = closed(x, 'facts', ['format', 'dataset', 'companies', 'persons', 'entities', 'reach']);
  format(o, 'facts', FACTS_FORMAT);
  const keyed = <T>(v: unknown, p: string, re: RegExp, what: string, item: (v: unknown, p: string) => T): Record<string, T> =>
    Object.fromEntries(Object.entries(obj(v, p)).map(([k, val]) => {
      if (!re.test(k)) throw new ContractError(`${p}.${k}`, `key must be ${what}`);
      return [k, item(val, `${p}.${k}`)];
    }));
  const persons = keyed(o['persons'], 'facts.persons', PERSON_ID, 'a person id (p:)', (v, p): PersonFacts => {
    const f = closed(v, p, [], ['reach', 'not_ranked', 'protected']);
    const out: PersonFacts = {};
    if (f['reach'] !== undefined) out.reach = int(f['reach'], `${p}.reach`, 0);
    if (f['not_ranked'] !== undefined) out.not_ranked = one(f['not_ranked'], `${p}.not_ranked`);
    if (f['protected'] !== undefined) out.protected = one(f['protected'], `${p}.protected`);
    return out;
  });
  const reach = keyed(o['reach'], 'facts.reach', /^[0-9]+$/, 'a reach number', (v, p) => arr(v, p, (e, ep) => pattern(e, ep, PERSON_ID, 'a person id (p:)')));
  for (const [rid, members] of Object.entries(reach)) {
    if (members.length < 2) throw new ContractError(`facts.reach.${rid}`, 'lists a group of fewer than 2 people');
    for (const m of members) if (persons[m]?.reach !== Number(rid)) throw new ContractError(`facts.reach.${rid}`, `lists ${m}, which does not carry that reach`);
  }
  for (const [pid, p] of Object.entries(persons)) {
    if (p.reach !== undefined && !(reach[String(p.reach)] ?? []).includes(pid)) throw new ContractError(`facts.persons.${pid}`, 'is not listed in its reach group');
  }
  return {
    format: FACTS_FORMAT, dataset: datasetRef(o['dataset'], 'facts.dataset'),
    companies: keyed(o['companies'], 'facts.companies', COMPANY_ID, 'a company id (c:)', companyFacts), persons,
    entities: keyed(o['entities'], 'facts.entities', ENTITY_ID, 'an entity id (e:)', (v, p) => {
      const f = closed(v, p, [], ['unnamed']);
      return f['unnamed'] === undefined ? {} : { unnamed: one(f['unnamed'], `${p}.unnamed`) };
    }),
    reach,
  };
}

const pair = (x: unknown, p: string): [number, number] | [null, null] => {
  const t = arr(x, p, (v) => v);
  if (t.length !== 2) throw new ContractError(p, 'must be [rows, microseconds]');
  if (t[0] === null && t[1] === null) return [null, null];
  return [int(t[0], `${p}[0]`, 0), int(t[1], `${p}[1]`, 0)];
};

export function parseRuns(x: unknown): Runs {
  noPersonKey(x, 'runs');
  const o = closed(x, 'runs', ['format', 'dataset', 'engine', 'relate', 'where', 'at', 'dataset_runs', 'company_order', 'company_runs'], ['dataset_params']);
  format(o, 'runs', RUNS_FORMAT);
  const order = arr(o['company_order'], 'runs.company_order', (v, p) => oneOf(v, p, COMPANY_QUERIES));
  if (order.join() !== COMPANY_QUERIES.join()) throw new ContractError('runs.company_order', 'must be the seven company queries, in order');
  const dataset_runs: Runs['dataset_runs'] = {};
  for (const [k, v] of Object.entries(obj(o['dataset_runs'], 'runs.dataset_runs'))) {
    const q = oneOf(k, `runs.dataset_runs.<key ${k}>`, DATASET_QUERIES);
    const r = closed(v, `runs.dataset_runs.${k}`, ['rows', 'us']);
    dataset_runs[q] = { rows: count(r['rows'], `runs.dataset_runs.${k}.rows`), us: count(r['us'], `runs.dataset_runs.${k}.us`) };
  }
  const out: Runs = {
    format: RUNS_FORMAT, dataset: datasetRef(o['dataset'], 'runs.dataset'), engine: oneOf(o['engine'], 'runs.engine', ['relate-db'] as const),
    relate: pattern(o['relate'], 'runs.relate', /^[0-9]+\.[0-9]+\.[0-9]+$/, 'a version like 1.0.1'), where: oneOf(o['where'], 'runs.where', ['build'] as const),
    at: date(o['at'], 'runs.at'), dataset_runs, company_order: order,
    company_runs: Object.fromEntries(Object.entries(obj(o['company_runs'], 'runs.company_runs')).map(([k, v]) => {
      if (!COMPANY_ID.test(k)) throw new ContractError(`runs.company_runs.${k}`, 'key must be a company id (c:)');
      const runs = arr(v, `runs.company_runs.${k}`, pair);
      if (runs.length !== order.length) throw new ContractError(`runs.company_runs.${k}`, `must hold ${order.length} runs`);
      return [k, runs];
    })),
  };
  const params: NonNullable<Runs['dataset_params']> = {};
  if (o['dataset_params'] !== undefined) {
    for (const [k, v] of Object.entries(obj(o['dataset_params'], 'runs.dataset_params'))) {
      const q = oneOf(k, `runs.dataset_params.<key ${k}>`, DATASET_QUERIES);
      params[q] = Object.fromEntries(Object.entries(obj(v, `runs.dataset_params.${k}`)).map(([name, val]) => [name, typeof val === 'string' ? val : int(val, `runs.dataset_params.${k}.${name}`)])) as JsonObject;
    }
    out.dataset_params = params;
  }
  // the one-example runs show their parameters, so a recorded path or search run must carry them
  for (const q of ['path', 'search'] as const) if (q in dataset_runs && !(q in params)) throw new ContractError(`runs.dataset_params.${q}`, `is required because dataset_runs has ${q}`);
  return out;
}

// ---- the query list (contracts/relate_analytics.json) and the feature list (contracts/relate_features.json)

const WRITE_WORDS = /\b(CREATE|MERGE|INSERT|SET|DELETE|DETACH|REMOVE|DROP|LOAD|CALL|FOREACH|USE|SHOW|EXPLAIN|PROFILE)\b/i;
export interface TemplateTexts { items: { id: string; cypher: { text: string } }[] }

export function parseQueries(x: unknown, templates: TemplateTexts): Record<QueryId, AnalyticsQuery> {
  const o = closed(x, 'queries', ['format', 'items']);
  format(o, 'queries', QUERIES_FORMAT);
  const out: Partial<Record<QueryId, AnalyticsQuery>> = {};
  for (const [i, v] of arr(o['items'], 'queries.items', (e) => e).entries()) {
    const p = `queries.items[${i}]`;
    const it = closed(v, p, ['id', 'scope', 'capability', 'params', 'shaping'], ['text', 'ref']);
    const id = oneOf(it['id'], `${p}.id`, ALL_QUERIES as readonly QueryId[]);
    if (id in out) throw new ContractError(`${p}.id`, `${id} is listed twice`);
    const scope = oneOf(it['scope'], `${p}.scope`, ['dataset', 'company', 'node'] as const);
    if (scope !== ((COMPANY_QUERIES as readonly string[]).includes(id) ? 'company' : (NODE_QUERIES as readonly string[]).includes(id) ? 'node' : 'dataset')) throw new ContractError(`${p}.scope`, 'is wrong for this query');
    const capability = oneOf(it['capability'], `${p}.capability`, CAPABILITIES);
    if ((it['text'] === undefined) === (it['ref'] === undefined)) throw new ContractError(p, 'needs exactly one of text and ref');
    let text: string;
    if (it['ref'] !== undefined) {
      const ref = pattern(it['ref'], `${p}.ref`, /^relate_templates\.json#[a-z]+$/, 'relate_templates.json#<id>');
      const found = templates.items.find((t) => t.id === ref.split('#')[1]);
      if (!found) throw new ContractError(`${p}.ref`, 'names no template');
      text = found.cypher.text;
    } else text = str(it['text'], `${p}.text`);
    const params = jsonValue(it['params'], `${p}.params`) as JsonObject;
    if (typeof params !== 'object' || params === null || Array.isArray(params)) throw new ContractError(`${p}.params`, 'must be an object');
    for (const statement of text.replace(/'[^']*'/g, "''").split(';')) if (WRITE_WORDS.test(statement)) throw new ContractError(`${p}.text`, 'holds a write word: shown queries are read-only');
    const used = new Set([...text.matchAll(/(?<!\$)\$([A-Za-z_]\w*)/g), ...text.matchAll(/\$\$(\w+)\$\$/g)].map((m) => m[1]!));
    const listed = Object.keys(params);
    if (used.size !== listed.length || listed.some((k) => !used.has(k))) throw new ContractError(`${p}.params`, `must list exactly the parameters the text uses (${[...used].join(', ')})`);
    if (capability === 'path_query' || capability === 'shortest_path') {
      if (!text.includes(':CONTROLS')) throw new ContractError(`${p}.text`, 'a path query must name :CONTROLS');
      for (const m of text.matchAll(/\*1\.\.(\d+|\$\$(\w+)\$\$)/g)) {
        const bound = m[2] ? params[m[2]] : Number(m[1]);
        if (typeof bound !== 'number' || bound > 8) throw new ContractError(`${p}.text`, 'a path bound must be 8 or less');
      }
    }
    out[id] = { id, scope, capability, text, params, shaping: strings(it['shaping'], `${p}.shaping`) };
  }
  for (const id of ALL_QUERIES) if (!(id in out)) throw new ContractError('queries.items', `${id} is missing`);
  return out as Record<QueryId, AnalyticsQuery>;
}

export function parseFeatures(x: unknown): RelateFeature[] {
  const o = closed(x, 'features', ['format', 'items']);
  format(o, 'features', FEATURES_FORMAT);
  const seen = new Set<string>();
  return arr(o['items'], 'features.items', (v, p): RelateFeature => {
    const f = closed(v, p, ['id', 'feature', 'capability', 'queries', 'runs', 'proof', 'status']);
    const id = pattern(f['id'], `${p}.id`, /^[a-z_]+$/, 'a feature id');
    if (seen.has(id)) throw new ContractError(`${p}.id`, 'is listed twice');
    seen.add(id);
    const status = oneOf(f['status'], `${p}.status`, ['shipped', 'not_built'] as const);
    const queries = arr(f['queries'], `${p}.queries`, (q, qp) => oneOf(q, qp, ALL_QUERIES));
    const runs = arr(f['runs'], `${p}.runs`, (r, rp) => oneOf(r, rp, ['tests', 'build', 'local', 'tab'] as const));
    const proof = strings(f['proof'], `${p}.proof`);
    if ((status === 'not_built') !== (runs.length === 0 && proof.length === 0 && queries.length === 0)) throw new ContractError(p, 'a not_built feature has no queries, runs or proof, and a shipped one has all three');
    return { id, feature: str(f['feature'], `${p}.feature`), capability: oneOf(f['capability'], `${p}.capability`, CAPABILITIES), queries, runs, proof, status };
  });
}
