// Worker-internal: run ONE Cypher statement on the engine and bound what comes back. The only engine call in the whole tab runtime is
// `execute()`. Nothing here, in loader.ts, in cache.ts or in worker.ts ever calls the script runner or `reset` (a test reads the built worker).
// This file also owns the list of fixed texts the worker will run: it resolves them itself from the bundled contracts, so a text that
// arrives in a message is only ever compared with that list, never trusted (the wire accepts kind 'fixed' with any string).
import { isWasmTrap } from '@relate/relate-wasm/trap.js';
import { QUERIES } from '../../analytics/runs';
import type { JsonObject } from '../../contracts/common';
import { PEOPLE_TEXTS } from '../../insights/people/texts';
import { TEMPLATES, renderCypher } from '../../relate/templates';
import { RelateTabError } from './runner';

export interface Envelope { columns: string[]; rows: JsonObject[]; error: string | null; elapsed_ms: number; plan: unknown; stats: unknown; notifications: unknown[] }
/** What the engine handle must offer. execute ONLY: a handle that offers more is still only ever asked for this. */
export interface DbLike { execute(text: string, params: string | null): string }

const MESSAGE_MAX = 300;
const clip = (s: string): string => (s.length > MESSAGE_MAX ? `${s.slice(0, MESSAGE_MAX - 3)}...` : s);

/** JSON for the engine: finite numbers only. JSON.stringify would turn NaN into null without a word, so it is refused here. */
function paramsJson(params: JsonObject | null): string | null {
  if (params === null) return null;
  try {
    return JSON.stringify(params, (_k, v: unknown) => {
      if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError('not a finite number');
      if (v === undefined || typeof v === 'function' || typeof v === 'bigint' || typeof v === 'symbol') throw new TypeError('not JSON');
      return v;
    });
  } catch {
    throw new RelateTabError('bad_params', null, 'The parameters are not plain JSON.');
  }
}

const utf8Bytes = (s: string): number => new TextEncoder().encode(s).byteLength;

function asEnvelope(x: unknown): Envelope {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new RelateTabError('engine_error', null, 'Relate returned something that is not a result.');
  const o = x as Record<string, unknown>;
  if (!Array.isArray(o.columns) || !Array.isArray(o.rows)) throw new RelateTabError('engine_error', null, 'Relate returned a result without columns or rows.');
  return {
    columns: o.columns as string[], rows: o.rows as JsonObject[], error: typeof o.error === 'string' ? o.error : null,
    elapsed_ms: typeof o.elapsed_ms === 'number' && Number.isFinite(o.elapsed_ms) ? o.elapsed_ms : 0,
    plan: o.plan ?? null, stats: o.stats ?? null, notifications: Array.isArray(o.notifications) ? o.notifications : [],
  };
}

/**
 * One statement, one engine call. Returns the envelope and its size in bytes. Throws RelateTabError: bad_params before the call,
 * trap or out_of_memory or engine_error for what the call throws, too_large when the answer is over `maxBytes`, engine_error when the
 * engine answers with an error.
 */
export function execOne(db: DbLike, text: string, params: JsonObject | null, maxBytes: number): { env: Envelope; bytes: number } {
  const p = paramsJson(params);
  let raw: string;
  try {
    raw = db.execute(text, p);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (isWasmTrap(e)) throw new RelateTabError('trap', null, clip(`Relate stopped in an unexpected way: ${msg}`));
    if (e instanceof RangeError || /out of memory|could not allocate/i.test(msg)) throw new RelateTabError('out_of_memory', null, clip(`Relate ran out of memory: ${msg}`));
    throw new RelateTabError('engine_error', null, clip(msg));
  }
  if (typeof raw !== 'string') throw new RelateTabError('engine_error', null, 'Relate returned something that is not text.');
  if (raw.length > maxBytes) throw new RelateTabError('too_large', 'too_large', `The answer is bigger than ${maxBytes} bytes.`);
  const bytes = utf8Bytes(raw);
  if (bytes > maxBytes) throw new RelateTabError('too_large', 'too_large', `The answer is bigger than ${maxBytes} bytes.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RelateTabError('engine_error', null, 'Relate returned text that is not JSON.');
  }
  const env = asEnvelope(parsed);
  // B0-7: a write that got past the gate and met a read-only store. It has its own code so it is logged as a gate escape, never shown as a plain engine error.
  if (env.error !== null && /WriteOnReadOnlyAccessDatabase/.test(env.error)) throw new RelateTabError('refused', 'write_on_read_only', 'That query tried to write, and this store only reads. Nothing was changed.');
  if (env.error !== null) throw new RelateTabError('engine_error', null, clip(env.error));
  return { env, bytes };
}

export function capRows(rows: JsonObject[], maxRows: number | null): { rows: JsonObject[]; truncated: boolean } {
  if (maxRows === null || rows.length <= maxRows) return { rows, truncated: false };
  return { rows: rows.slice(0, maxRows), truncated: true };
}

export interface Caps { maxBytes: number; maxRows: number | null }
/** The one call for a query that comes back to the page: statement, byte cap and row cap together. `elapsedMs` is the engine's own number. */
export function runCapped(db: DbLike, text: string, params: JsonObject | null, caps: Caps): { columns: string[]; rows: JsonObject[]; truncated: boolean; elapsedMs: number } {
  const { env } = execOne(db, text, params, caps.maxBytes);
  return { columns: env.columns, ...capRows(env.rows, caps.maxRows), elapsedMs: env.elapsed_ms };
}

/** Statements of a text, split on `;` outside single and double quotes. `execute()` takes one statement, so a two-step query is two messages. */
export function splitStatements(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < text.length) cur += text[++i]!;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      cur += ch;
    } else if (ch === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * The texts of the helper FixedRefs (runner.ts). `group_edges` is the one extra query the group template needs (as tests/test_relate_templates.py
 * `_derive`); the two counts read the store back after a build and on a cache hit. R1 W3 (RELATE-DESIGN sec 1.2) adds four, so one review covers
 * every text the tab runs: `nbr_hop` (one hop both ways from up to 300 ids, for the graph's Focus), `all_links` and `all_nodes` (the size steps),
 * `find_company` (search: `$q` is the page's folded needle, 1 to 120 characters). MAYBE_SAME is left out of the graph helpers: the page graph
 * has no such links. AI-BRAIN B1 adds ten for the whole-graph tools (see the block below). This is the ONE place these texts are written; fixed.ts imports them and nothing retypes them.
 */
export const HELPER_TEXTS = {
  group_edges: 'MATCH (x:Company)-[r:CONTROLS]->(y:Company) WHERE x.id IN $ids AND y.id IN $ids RETURN r.id AS id',
  counts_nodes: 'MATCH (n) WHERE NOT n:Meta RETURN labels(n) AS l, count(*) AS k',
  counts_rels: 'MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS k',
  nbr_hop: "MATCH (a)-[r]-(b) WHERE a.id IN $ids AND type(r) <> 'MAYBE_SAME' RETURN a.id AS a, b.id AS b",
  all_links: "MATCH (a)-[r]->(b) WHERE type(r) <> 'MAYBE_SAME' RETURN r.id AS id, a.id AS a, b.id AS b",
  all_nodes: 'MATCH (n) WHERE NOT n:Meta RETURN n.id AS id',
  graph_nodes: 'MATCH (n) WHERE NOT n:Meta RETURN n.id AS id, labels(n) AS labels, n.name AS name, n.number AS number, n.country AS country, n.display AS display, n.nationality AS nationality, n.country_of_residence AS country_of_residence',
  graph_links: "MATCH (a)-[r]->(b) WHERE type(r) IN ['CONTROLS', 'OFFICER_OF'] RETURN r.id AS id, type(r) AS type, a.id AS src, b.id AS dst, r.bands AS bands, r.role AS role, r.role_class AS role_class, r.appointed_on AS appointed_on",
  company_control: 'MATCH (c:Company {id: $id}) OPTIONAL MATCH (h)-[r:CONTROLS]->(c) RETURN c.id AS company, c.name AS company_name, c.number AS company_number, h.id AS holder, labels(h) AS holder_labels, h.name AS holder_name, h.number AS holder_number, h.display AS holder_display, r.id AS link, r.bands AS bands',
  company_profile: 'MATCH (c:Company {id: $id}) OPTIONAL MATCH ()-[r:CONTROLS]->() WHERE r.id IN $links RETURN c.status AS status, c.incorporated AS incorporated, c.accounts AS accounts, c.sic AS sic, c.address_shared AS address_shared, collect({id: r.id, bands: r.bands}) AS stakes',
  find_company: 'MATCH (c:Company) WHERE toLower(c.name) CONTAINS $q OR toLower(c.number) CONTAINS $q RETURN c.id AS id',
  // OWNER-1024: what Trace's Browse companies list sorts on, one row per company: its status, SIC codes, incorporation date, country of origin and how many holders control it directly.
  browse_companies: 'MATCH (c:Company) OPTIONAL MATCH (h)-[:CONTROLS]->(c) RETURN c.id AS id, c.status AS status, c.sic AS sic, c.incorporated AS incorporated, c.origin AS origin, count(DISTINCT h) AS owners ORDER BY id',
  // AI-BRAIN B1 (RELATE-RUNS-ALL, reports/AI-BRAIN-DESIGN.md sec 5 and B0 findings): the texts the AI's whole-graph tools run on Relate in the tab.
  // Each equals its page walker on the demo (wholeTab.equality.test.ts). `entity_countries` and `top_holders` were shown-only until now.
  // B0-3: a var-length segment is written from its bound end (deepest_chain: 150 ms from the company end, 42.6 s the other way).
  entity_countries: 'MATCH (e:Entity) RETURN e.country AS country, count(*) AS k',
  top_holders: 'MATCH (h)-[:CONTROLS]->(c:Company) RETURN h.id AS id, count(DISTINCT c) AS k ORDER BY k DESC, id LIMIT 100',
  holder_total: 'MATCH (h)-[:CONTROLS]->(:Company) RETURN count(DISTINCT h) AS k',
  officer_counts: 'MATCH (h)-[:OFFICER_OF]->(c:Company) RETURN h.id AS id, count(DISTINCT c) AS k ORDER BY k DESC, id LIMIT 100',
  officer_total: 'MATCH (h)-[:OFFICER_OF]->(:Company) RETURN count(DISTINCT h) AS k',
  board_right: "MATCH ()-[r:CONTROLS]->(c:Company) WHERE 'appoints_directors' IN r.bands RETURN DISTINCT c.id AS id",
  deepest_chain: 'MATCH (:Company)-[:CONTROLS]->(c:Company) WITH DISTINCT c MATCH p = (c)<-[:CONTROLS*1..8]-(h) WHERE ALL(x IN nodes(p) WHERE single(y IN nodes(p) WHERE y = x)) WITH c, max(length(p)) AS n WHERE n >= 2 RETURN c.id AS id, n ORDER BY n DESC, id',
  // find_anyone: a Person carries `display`, not `name` (B0-1). `$q` is the page's folded needle, 1 to 120 characters. The rank, the protected
  // persons, did-you-mean and Ltd/Limited forgiveness are the page's (agent/find.ts, wholeGraph.ts matchAnyone), not this text's.
  find_anyone: 'MATCH (n) WHERE NOT n:Meta AND (toLower(coalesce(n.name, n.display)) CONTAINS $q OR toLower(n.number) CONTAINS $q) RETURN n.id AS id',
  nbr_typed_out: "MATCH (a)-[r]->(b) WHERE a.id IN $ids AND type(r) <> 'MAYBE_SAME' RETURN r.id AS r, type(r) AS t, a.id AS a, b.id AS b",
  // CONTROL-1087: nbr_typed_in also returns the bands the store files on the link (null for an officer link), which the card words as shares, votes or both.
  nbr_typed_in: "MATCH (a)<-[r]-(b) WHERE a.id IN $ids AND type(r) <> 'MAYBE_SAME' RETURN r.id AS r, type(r) AS t, a.id AS a, b.id AS b, r.bands AS bands",
  // INSIGHTS v2 (reports/INSIGHTS-V2-BUILD-DESIGN-1126.md sec 2.1, slice S0): the fixed reads of the Insights page, one text per figure group, all read-only. Fourteen take no
  // parameter; the two company reads take one company id (fixed.ts HELPER_PARAMS). Each variable-length segment is capped at 8 links and a list read ends in a LIMIT the
  // shapers read back from the text. No text uses CALL (the sweep in exec.test.ts forbids the word): a per-company count is a WITH aggregation instead.
  // The page unions nine cohorts of company ids in page code, so there is no per-company flag count in any text.
  insight_status: 'MATCH (c:Company) RETURN c.status AS status, count(*) AS companies ORDER BY companies DESC, status',
  insight_years: 'MATCH (c:Company) RETURN substring(c.incorporated, 0, 4) AS year, count(*) AS companies ORDER BY year',
  insight_bands: "MATCH ()-[r:CONTROLS]->() RETURN count(r) AS links, sum(CASE WHEN 'shares_25_50' IN r.bands THEN 1 ELSE 0 END) AS shares_25_50, sum(CASE WHEN 'votes_25_50' IN r.bands THEN 1 ELSE 0 END) AS votes_25_50, sum(CASE WHEN 'shares_50_75' IN r.bands THEN 1 ELSE 0 END) AS shares_50_75, sum(CASE WHEN 'votes_50_75' IN r.bands THEN 1 ELSE 0 END) AS votes_50_75, sum(CASE WHEN 'shares_75_100' IN r.bands THEN 1 ELSE 0 END) AS shares_75_100, sum(CASE WHEN 'votes_75_100' IN r.bands THEN 1 ELSE 0 END) AS votes_75_100, sum(CASE WHEN any(b IN r.bands WHERE b IN ['shares_25_50', 'shares_50_75', 'shares_75_100', 'votes_25_50', 'votes_50_75', 'votes_75_100']) THEN 1 ELSE 0 END) AS numeric",
  insight_address: 'MATCH (c:Company) RETURN c.address_shared AS bucket, count(*) AS companies ORDER BY bucket',
  insight_companies: 'MATCH (c:Company) RETURN c.id AS id, c.name AS name, c.status AS status, c.address_shared AS address, c.sic AS sic ORDER BY id',
  insight_loops: 'MATCH (a:Company) WHERE EXISTS { MATCH (:Company)-[:CONTROLS]->(a) } AND EXISTS { MATCH (a)-[:CONTROLS]->(:Company) } MATCH p = (a)-[:CONTROLS*1..8]->(a) WHERE ALL(x IN nodes(p)[1..-1] WHERE x <> a AND single(y IN nodes(p)[1..-1] WHERE y = x)) RETURN [x IN nodes(p) | x.id] AS nodes, [x IN nodes(p) | coalesce(x.name, x.number)] AS names, [r IN relationships(p) | r.id] AS edges LIMIT 2000',
  insight_chains: 'MATCH p = (:Person)-[:CONTROLS*1..8]->(c:Company) WHERE ALL(x IN nodes(p) WHERE single(y IN nodes(p) WHERE y = x)) WITH c, max(length(p)) AS depth WHERE depth >= 3 RETURN c.id AS id, depth ORDER BY depth DESC, id',
  insight_offshore: "MATCH p = (e:Entity)-[:CONTROLS*1..8]->(c:Company) WHERE e.country_class = 'cd_ot' AND coalesce(e.country, '') <> '' RETURN e.country AS country, e.id AS entity, c.id AS id, min(length(p)) AS hops ORDER BY country, entity, id",
  insight_jurisdictions: "MATCH p = (e:Entity)-[:CONTROLS*1..8]->(c:Company) WHERE e.country_class <> 'uk' RETURN coalesce(e.country, '') AS country, e.country_class AS class, e.id AS entity, c.id AS id, min(length(p)) AS hops ORDER BY country, entity, id",
  // insight_groups: one row per company that has a company link, with its direct company links (peers, sorted). A group is the companies those links join, however long the chain: the page
  // joins the peers (findings.ts shapeGroups). The text does not search for the group itself: a search capped at 8 links split a chain longer than 8 (INSIGHTS-UPLOAD-1204).
  insight_groups: 'MATCH (a:Company)-[:CONTROLS]-(p:Company) WHERE p <> a WITH a, p ORDER BY p.id WITH a, collect(DISTINCT p.id) AS peers OPTIONAL MATCH (a)-[:CONTROLS*1..8]->(d:Company) WHERE d <> a WITH a, peers, count(DISTINCT d) AS below RETURN a.id AS id, a.name AS name, a.status AS status, peers, NOT EXISTS { MATCH (x:Company)-[:CONTROLS]->(a) WHERE x <> a } AS root, below ORDER BY id',
  insight_holdings: "MATCH (h:Company) WHERE h.accounts IN ['dormant', 'micro-entity'] MATCH (h)-[:CONTROLS*1..8]->(d:Company) WHERE d <> h WITH h, count(DISTINCT d) AS below RETURN h.id AS id, h.accounts AS accounts, below ORDER BY below DESC, id",
  insight_gaps: "MATCH (c:Company) WHERE NOT EXISTS { MATCH ()-[:CONTROLS]->(c) } OR 'psc-exists-but-not-identified' IN c.statements RETURN c.id AS id, EXISTS { MATCH ()-[:CONTROLS]->(c) } AS linked, 'psc-exists-but-not-identified' IN c.statements AS unidentified ORDER BY id",
  insight_officers: 'MATCH (o)-[:OFFICER_OF]->(x:Company) WITH o, count(DISTINCT x) AS n MATCH (o)-[r:OFFICER_OF]->(c:Company) WHERE r.nominee OR n >= 5 RETURN DISTINCT c.id AS id ORDER BY id',
  insight_matches: 'MATCH (:Entity)-[:MAYBE_SAME]->(c:Company) RETURN DISTINCT c.id AS id ORDER BY id',
  insight_company_up: 'MATCH p = (h)-[:CONTROLS*1..8]->(c:Company {id: $company}) RETURN [x IN nodes(p) | x.id] AS ids, [x IN nodes(p) | labels(x)] AS labels, [x IN nodes(p) | coalesce(x.name, x.display, x.number)] AS names, [x IN nodes(p) | x.country] AS countries, [r IN relationships(p) | r.id] AS edges, [r IN relationships(p) | r.bands] AS bands ORDER BY length(p), ids, edges LIMIT 200',
  insight_company_down: 'MATCH (c:Company {id: $company})-[r:CONTROLS]->(d:Company) RETURN r.id AS id, d.id AS dst, coalesce(d.name, d.number) AS name, r.bands AS bands ORDER BY id LIMIT 41',
  // The People section's texts (insights/people/texts.ts, empty until the People lane lands): spread LAST so that lane edits no S0 file.
  ...PEOPLE_TEXTS,
} as const;
export type HelperId = keyof typeof HELPER_TEXTS;
/** The Insights texts (every `insight_*` helper) and the People texts (every key of the People registry, whatever it is named). They run only on a read-only store: worker.ts refuses them on `rw_memory` (D-42 hard limit 8). */
export const INSIGHT_TEXTS: ReadonlySet<string> = new Set((Object.keys(HELPER_TEXTS) as HelperId[]).filter((k) => k.startsWith('insight_') || Object.hasOwn(PEOPLE_TEXTS, k)).map((k) => HELPER_TEXTS[k]));

/** Most tokens in shipped texts are a depth bound; a template field allows 1 to 8. */
const TOKEN_VALUES = [1, 2, 3, 4, 5, 6, 7, 8];

let cached: ReadonlySet<string> | null = null;
/**
 * Every statement the worker will run for a fixed message: the five templates at every allowed integer, each statement of each shipped
 * query (a text with a `;` is run one statement per message), and the helpers. Built once, from bundled contracts only.
 */
export function fixedTexts(): ReadonlySet<string> {
  if (cached) return cached;
  const set = new Set<string>();
  for (const t of TEMPLATES.items) {
    const int = t.fields.find((f) => f.type === 'int');
    const options: (number | null)[] = int ? Array.from({ length: int.max! - int.min! + 1 }, (_, i) => int.min! + i) : [null];
    for (const v of options) {
      const values = Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'company' ? 'c:A' : v!]));
      set.add(renderCypher(t, values).text);
    }
  }
  for (const q of Object.values(QUERIES)) {
    const tokens = [...new Set([...q.text.matchAll(/\$\$(\w+)\$\$/g)].map((m) => m[1]!))];
    const variants = tokens.length === 0 ? [q.text] : TOKEN_VALUES.map((n) => tokens.reduce((s, k) => s.replaceAll(`$$${k}$$`, String(n)), q.text));
    for (const v of variants) for (const s of splitStatements(v)) set.add(s);
  }
  for (const t of Object.values(HELPER_TEXTS)) set.add(t);
  cached = set;
  return set;
}
