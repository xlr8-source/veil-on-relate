// PAGES-P0: the analytics contract from the TypeScript side. The Python twin is tests/test_analytics_contract.py; both read the SAME files:
// contracts/analytics.schema.json, contracts/examples/analytics/*.json, the negatives in examples/analytics/negatives/mutations.json,
// contracts/relate_analytics.json, contracts/relate_features.json and the UBO rule vectors in contracts/golden/analytics/.
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import templates from '../../../contracts/relate_templates.json';
import { ContractError } from '../contracts/common';
import type { ChainCard, EdgeChip, NodeChip } from '../contracts/ui';
import { ownerLabel } from '../genui/psc';
import { chainEffective } from '../graph/logic';
import { CONTRACTS, assertValid, contractJson, exampleFiles, readJson, validator } from '../testing/contracts';
import { FEATURES, QUERIES, parseFacts, parseFeatures, parseInsights, parseQueries, parseRuns } from './index';
import { A, fill, msText, plural, rowsText, usToMs } from './text';
import {
  CAPABILITIES, COMPANY_QUERIES, NODE_QUERIES, FACTS_FORMAT, FEATURES_FORMAT, INSIGHTS_FORMAT, QUERIES_FORMAT, RUNS_FORMAT, SIGNAL_CODES,
  type DatasetQueryId, type QueryId, type RelateRun,
} from './types';

type Json = Record<string, any>;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const schema = contractJson('analytics.schema.json') as Json;
const defs = schema['$defs'] as Json;
const DATASET_QUERIES = ['ubo_paths', 'cycles_all', 'offshore_paths', 'company_links', 'no_controller', 'counts', 'path', 'search'] as const satisfies readonly DatasetQueryId[];

const KINDS = ['insights', 'facts', 'runs', 'queries', 'features'] as const;
type Kind = (typeof KINDS)[number];
const DEF_OF: Record<Kind, string> = { insights: 'Insights', facts: 'Facts', runs: 'Runs', queries: 'Queries', features: 'Features' };
const PARSE: Record<Kind, (x: unknown) => unknown> = { insights: parseInsights, facts: parseFacts, runs: parseRuns, queries: (x) => parseQueries(x, templates), features: parseFeatures };
const check = (kind: Kind) => validator('analytics.schema.json', DEF_OF[kind]);
const BASE: Record<Kind, unknown> = {
  insights: readJson(`${CONTRACTS}/examples/analytics/insights.json`), facts: readJson(`${CONTRACTS}/examples/analytics/facts.json`),
  runs: readJson(`${CONTRACTS}/examples/analytics/runs.json`), queries: contractJson('relate_analytics.json'), features: contractJson('relate_features.json'),
};

const floats = (x: unknown): unknown[] =>
  typeof x === 'number' ? (Number.isInteger(x) ? [] : [x]) : Array.isArray(x) ? x.flatMap(floats) : x && typeof x === 'object' ? Object.values(x).flatMap(floats) : [];

describe('the examples', () => {
  const files = exampleFiles('analytics');
  it('contains only the invented dataset artefacts', () => {
    expect(files.map((f) => f.name)).toEqual(['facts.json', 'insights.json', 'runs.json']);
  });
  for (const { name, data } of files) {
    const kind = (['insights', 'facts', 'runs'] as const).find((k) => name.startsWith(k))!;
    it(`${name} validates against the schema and parses into the TS types unchanged`, () => {
      assertValid(check(kind), data, name);
      expect(PARSE[kind](data)).toEqual(data);
    });
  }
  it('the invented example carries no slice rule', () => {
    const get = (n: string) => files.find((f) => f.name === n)!.data as Json;
    expect(get('insights.json').dataset.slice_rule).toBeNull();
  });
  it('hold no person key, no register path, no birth word and no float', () => {
    for (const f of files) {
      const text = JSON.stringify(f.data);
      expect(text, f.name).not.toMatch(/k:[a-z2-7]{26}|\/officers\/|\/persons-with-significant-control\/|born|birth|date_of/i);
      expect(floats(f.data), f.name).toEqual([]);
    }
  });
});

type Mutation = { id: string; target: Kind; op: 'set' | 'add' | 'delete'; path: (string | number)[]; value?: unknown; schema: boolean };
const mutations = (readJson(`${CONTRACTS}/examples/analytics/negatives/mutations.json`) as { items: Mutation[] }).items;

function mutate(good: unknown, m: Mutation): unknown {
  const out = clone(good) as any;
  let node = out;
  for (const step of m.path.slice(0, -1)) node = node[step];
  const last = m.path[m.path.length - 1]!;
  if (m.op === 'delete') delete node[last];
  else node[last] = clone(m.value);
  return out;
}

describe('the negatives', () => {
  it('cover the eight the note names', () => {
    const ids = new Set(mutations.map((m) => m.id));
    for (const id of ['extra_key', 'float', 'k_string', 'birth_key', 'unknown_format', 'unknown_capability', 'unknown_query_id', 'missing_chip']) expect(ids.has(id), id).toBe(true);
  });
  for (const m of mutations) {
    it(`${m.id}: the parser refuses it, and the schema refuses it exactly when the file says so (${m.schema})`, () => {
      expect(check(m.target)(BASE[m.target])).toBe(true);
      expect(() => PARSE[m.target](BASE[m.target])).not.toThrow();
      const bad = mutate(BASE[m.target], m);
      expect(bad).not.toEqual(BASE[m.target]);
      expect(() => PARSE[m.target](bad), 'parser').toThrow(ContractError);
      expect(check(m.target)(bad) === false, 'schema').toBe(m.schema);
    });
  }
});

describe('the vocabularies', () => {
  it('equal the schema enums', () => {
    expect([...CAPABILITIES]).toEqual(defs.Capability.enum);
    expect([...COMPANY_QUERIES]).toEqual(defs.CompanyQueryId.enum);
    expect([...DATASET_QUERIES]).toEqual(defs.DatasetQueryId.enum);
    expect([INSIGHTS_FORMAT, FACTS_FORMAT, RUNS_FORMAT, QUERIES_FORMAT, FEATURES_FORMAT]).toEqual(
      ['Insights', 'Facts', 'Runs', 'Queries', 'Features'].map((d) => defs[d].properties.format.const));
  });
});

describe('QUERIES', () => {
  const ids = [...COMPANY_QUERIES, ...DATASET_QUERIES, ...NODE_QUERIES] as QueryId[];
  it('holds all dataset, company and subject queries, each with a text, a capability and a scope', () => {
    expect(Object.keys(QUERIES).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const q = QUERIES[id];
      expect(q.id).toBe(id);
      expect(q.text.length).toBeGreaterThan(20);
      expect(CAPABILITIES).toContain(q.capability);
      expect(q.scope).toBe((COMPANY_QUERIES as readonly string[]).includes(id) ? 'company' : (NODE_QUERIES as readonly string[]).includes(id) ? 'node' : 'dataset');
    }
  });
  it('resolves every ref to the template text byte for byte', () => {
    const byId = new Map(templates.items.map((t) => [t.id, t.cypher.text]));
    for (const id of ['owners', 'loops', 'outside', 'group', 'path'] as const) expect(QUERIES[id].text).toBe(byId.get(id));
  });
  it('is read-only and every path query names :CONTROLS with a bound of 8 or less', () => {
    for (const q of Object.values(QUERIES)) {
      const quoted = q.text.replace(/'[^']*'/g, "''");
      expect(quoted, q.id).not.toMatch(/\b(CREATE|MERGE|INSERT|SET|DELETE|DETACH|REMOVE|DROP|LOAD|CALL|FOREACH|USE|SHOW|EXPLAIN|PROFILE)\b/i);
      if (q.capability === 'path_query' || q.capability === 'shortest_path') {
        expect(q.text, q.id).toContain(':CONTROLS');
        for (const m of q.text.matchAll(/\*1\.\.(\d+|\$\$(\w+)\$\$)/g)) {
          const n = m[2] ? Number(q.params[m[2]]) : Number(m[1]);
          expect(n, q.id).toBeLessThanOrEqual(8);
        }
      }
    }
  });
  it('the parser refuses a query text that writes, the GQL INSERT form included', () => {
    for (const text of ['CREATE (n:Company) RETURN n.id AS id', "INSERT (:Meta {id: 'x'}) WITH 1 AS one MATCH (a:Company)-[r:CONTROLS]->(b:Company) RETURN a.id AS src, b.id AS dst, r.id AS id ORDER BY id"]) {
      const doc = clone(BASE.queries) as { items: { id: string; text?: string }[] };
      doc.items.find((i) => i.id === 'company_links')!.text = text;
      expect(() => parseQueries(doc, templates), text.slice(0, 12)).toThrow(/write word/);
    }
  });
  it('lists every $param and $$token$$ its text uses, and no other', () => {
    for (const q of Object.values(QUERIES)) {
      const used = new Set([...q.text.matchAll(/(?<!\$)\$([A-Za-z_]\w*)/g)].map((m) => m[1]!).concat([...q.text.matchAll(/\$\$(\w+)\$\$/g)].map((m) => m[1]!)));
      expect(new Set(Object.keys(q.params)), q.id).toEqual(used);
    }
  });
  it('the build cap is 200000 on every dataset path query', () => {
    for (const q of Object.values(QUERIES)) if (q.scope === 'dataset' && q.capability === 'path_query') expect(q.params, q.id).toEqual({ path_cap: 200000 });
  });
});

describe('FEATURES', () => {
  it('parses, with unique ids and shipped items that name queries, runs and proof', () => {
    expect(FEATURES.map((f) => f.id).sort()).toEqual(['agent_lock', 'chains', 'group', 'loops', 'map', 'mcp', 'outside', 'path', 'search', 'similar_names', 'store', 'ubo_ranking']);
    const known = new Set<string>([...COMPANY_QUERIES, ...DATASET_QUERIES]);
    for (const f of FEATURES) {
      for (const q of f.queries) expect(known.has(q), `${f.id} ${q}`).toBe(true);
      if (f.status === 'not_built') expect([f.runs, f.proof, f.queries]).toEqual([[], [], []]);
      else expect(f.runs.length && f.proof.length && f.queries.length, f.id).toBeTruthy();
    }
  });
});

// ---- the one UBO rule: the same vector file as pytest. Explore shows genui/psc.ts ownerLabel, so that is what runs here.
interface Hop { lo: number | null; hi: number | null; band: string }
interface Vector { id: string; person: 'ranked' | 'not_ranked' | 'protected'; layers: number; hops: Hop[]; eff: [number, number]; expected: string }
const vectors = (contractJson('golden', 'analytics', 'ubo_rule_vectors.json') as { cases: Vector[] }).cases;
const bandText = (h: Hop): string =>
  h.band === 'range' ? uiText.bands.range.replace('{lo}', String(Math.floor((h.lo ?? 0) / 100))).replace('{hi}', String(Math.floor((h.hi ?? 0) / 100)))
    : (uiText.bands as Record<string, string>)[h.band] ?? '';

function cardOf(v: Vector): ChainCard {
  const person: NodeChip = { id: 'p:P1', label: 'Person', text: 'Jane D.', sub: null, badge: null };
  const hops = v.hops.map((h, i) => {
    const edge: EdgeChip = { id: `r:${i + 1}`, type: 'CONTROLS', src: i === 0 ? 'p:P1' : `c:ZZ00000${i}`, dst: `c:ZZ00000${i + 1}`, lo: h.lo, hi: h.hi, text: bandText(h) };
    return { node: i === 0 ? person : { id: `c:ZZ00000${i}`, label: 'Company' as const, text: `Co ${i}`, sub: null, badge: null }, edge };
  });
  hops.push({ node: { id: `c:ZZ00000${v.hops.length + 1}`, label: 'Company', text: 'Target', sub: null, badge: null }, edge: null as unknown as EdgeChip });
  // a one-layer chain carries no effective band, so the filed link decides (a text band such as significant influence counts); longer chains carry theirs
  const effective = v.layers === 1 ? null : { lo: v.eff[0], hi: v.eff[1], text: uiText.bands.range };
  return { kind: 'chain_card', key: 'c0', title: 't', refs: { nodes: [], edges: [] }, truncated: false, variant: 'owners', reason: null, layers: v.layers, hops, effective };
}

describe('the UBO rule vectors', () => {
  it('are 40 cases with the four expected labels', () => {
    expect(vectors).toHaveLength(40);
    expect(new Set(vectors.map((v) => v.expected))).toEqual(new Set(['ubo', 'connected', 'not_ranked', 'protected']));
  });
  for (const v of vectors) {
    it(`${v.id}: chainEffective and ownerLabel give the expected label`, () => {
      expect(chainEffective(v.hops)).toEqual(v.eff);
      if (v.person !== 'ranked') expect(v.expected).toBe(v.person); // excluded before the rule runs: no label of the rule applies
      else expect(ownerLabel(cardOf(v))).toBe(v.expected);
    });
  }
});

describe('ui_text analytics', () => {
  it('has a label and a line for each of the nine capabilities and one line for each of the twelve signals', () => {
    expect(Object.keys(A.run_on_relate.capability).sort()).toEqual([...CAPABILITIES].sort());
    expect(Object.keys(A.signals)).toEqual([...SIGNAL_CODES]);
  });
  it('has no toggle words, and "tab" and "live" appear in the live sentences only', () => {
    const r = A.run_on_relate;
    expect(JSON.stringify(r).toLowerCase()).not.toMatch(/details|show cypher|hide cypher|expand|collapse/);
    for (const k of ['recorded', 'not_run_too_slow', 'not_built', 'facts_recorded'] as const) expect(r[k].toLowerCase()).not.toMatch(/\btab\b|\blive\b/);
    expect(r.live_tab).toContain('this tab');
    expect(r.how_title).toBe('How Relate got this');
  });
  it('fill puts values in, rowsText and msText follow the element copy', () => {
    expect(fill('Relate {relate} returned {rows} in {ms} ms.', { relate: '1.0.1', rows: '3 rows', ms: '0.4' })).toBe('Relate 1.0.1 returned 3 rows in 0.4 ms.');
    expect(() => fill('{missing}', {})).toThrow();
    expect([0, 1, 1234].map(rowsText)).toEqual(['no rows', '1 row', '1,234 rows']);
    expect([0, 412.3, 9.1, 0.999, 1234.56].map(msText)).toEqual(['0.0', '412.3', '9.1', '1.0', '1,234.6']);
    expect(usToMs(412300)).toBe(412.3);
  });
});

describe('PAGES-P0 fix1', () => {
  it('a run is not_run exactly when the reason is too_slow: not_built is never a reason', () => {
    const reason: RelateRun['not_run_reason'][] = ['too_slow', null];
    // @ts-expect-error not_built is the state's own reason, so it is not a value of not_run_reason
    const bad: RelateRun['not_run_reason'] = 'not_built';
    expect(reason).toHaveLength(2);
    expect(bad).toBe('not_built');
  });
  it('plural picks the one or many form and fills {n} with commas', () => {
    expect(plural(A.insights.loops.chip, 1)).toBe('1 loop');
    expect(plural(A.insights.loops.chip, 12)).toBe('12 loops');
    expect(plural(A.insights.ubo.more, 1234)).toBe('and 1,234 more companies');
    expect(plural(A.insights.offshore.chain, 1, { name: 'Acme' })).toBe('top owner Acme · 1 link');
    expect(plural(A.insights.offshore.chain, 3, { name: 'Acme' })).toBe('top owner Acme · 3 links');
  });
  it('every counted phrase has a one form with its own 1 and a many form with {n}', () => {
    for (const forms of [A.insights.ubo.layers, A.insights.ubo.more, A.insights.loops.chip, A.insights.loops.row, A.insights.offshore.chip,
      A.insights.offshore.owners, A.insights.offshore.chain, A.insights.unidentified.chip, A.insights.groups.cut_below, A.company.owners.chip, A.company.pscs.also_more]) {
      expect(Object.keys(forms).sort()).toEqual(['many', 'one']);
      expect(forms.one).not.toContain('{n}');
      expect(forms.one).toContain('1');
      expect(forms.many).toContain('{n}');
    }
  });
  it('chips say how many are shown, and no engine version is baked into the copy', () => {
    expect(A.insights.ubo.chip).toBe('Top {shown} of {total}');
    expect(A.insights.groups.chip).toBe('Top {shown} of {total}');
    expect(JSON.stringify(A)).not.toMatch(/\b\d+\.\d+\.\d+\b/);
  });
  it('the address signal fills {address_scope}, which has only a demo form', () => {
    expect(A.signals.address_shared_20plus).toContain('{address_scope}');
    expect(Object.keys(A.address_scope)).toEqual(['demo']);
  });
  it('every dataset block of the example covers its items, and dataset_params match the schema', () => {
    const doc = clone(BASE.insights) as Json;
    doc.blocks.unidentified.total = 1;
    expect(() => parseInsights(doc)).toThrow(ContractError);
    const runs = clone(BASE.runs) as Json;
    runs.dataset_params.path.a = { x: 1 };
    expect(() => parseRuns(runs)).toThrow(ContractError);
    const missing = clone(BASE.runs) as Json;
    delete missing.dataset_params.search;
    expect(() => parseRuns(missing)).toThrow(ContractError);
    const none = clone(BASE.runs) as Json;
    delete none.dataset_params;
    expect(() => parseRuns(none)).toThrow(ContractError);
  });
  it('each feature capability is one that a listed query has', () => {
    for (const f of FEATURES) if (f.queries.length) expect(f.queries.map((q) => QUERIES[q as QueryId].capability), f.id).toContain(f.capability);
  });
});
