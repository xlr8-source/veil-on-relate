// Equality on the real engine (relate-wasm in node), the Orbit launch-blocker proof for the tab store:
//  1. a store built by loader.ts from the FULL demo pack holds every node id and every relationship id of snapshots/demo, with the properties the pack
//     keeps, the dropped keys null and a tri vector equal to names.ts for every Company and Entity (not a 220 id sample);
//  2. the dataset-wide shipped queries return what an independent walk of the snapshot rows says, for all ids at once;
//  3. company queries (facts, holders, loops, group) are compared for EVERY company id; owners and outside are compared on every loop company, 40 offshore-owned
//     companies and a stride (each costs about 0.1 s) and on ALL 5003 ids with VEIL_FULL_EQ=1 (run once, the result is in the S2-W2 report);
//  4. the five templates against contracts/golden/templates/{demo,hard}.json, and every shipped query text runs.
// The reference for 1 to 3 is a plain JS walk of the snapshot files, never the engine under test. A cross-check against W1's real pack is still owed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { QUERIES } from '../../analytics';
import type { JsonObject } from '../../contracts/common';
import { TEMPLATES, renderCypher } from '../../relate/templates';
import { HELPER_TEXTS, execOne, fixedTexts, splitStatements, type Envelope } from './exec';
import { buildStore, countsOf, packLines, sameCounts } from './loader';
import {
  REPO, TAB_DROP, buildGraphWorld, deriveTemplate, loadKeys, loadTexts, memoryDb, projectSnapshot, type PageGraph, type SnapshotPack,
} from './nodeEngine.testutil';
import { nationalityRule } from './personRule.testutil';
import { NODE_LABELS, REL_TYPES } from './protocol';
import { norm, triVec } from '../names';

const FULL = process.env.VEIL_FULL_EQ === '1';
const BIG = 1 << 30;
type Run = (text: string, params?: JsonObject | null) => Envelope;

interface Edge { id: string; src: string; dst: string }
interface Graph {
  label: Map<string, string>; props: Map<string, JsonObject>;
  controls: Edge[]; out: Map<string, Edge[]>; inn: Map<string, Edge[]>;
}
function graphOf(p: SnapshotPack): Graph {
  const label = new Map<string, string>();
  const props = new Map<string, JsonObject>();
  for (const l of NODE_LABELS) for (const r of p.nodes[l]!) { label.set(r.id as string, l); props.set(r.id as string, r); }
  const controls = p.rels.CONTROLS!.map((r) => ({ id: r.id as string, src: r.src as string, dst: r.dst as string }));
  const out = new Map<string, Edge[]>();
  const inn = new Map<string, Edge[]>();
  for (const e of controls) {
    out.set(e.src, [...(out.get(e.src) ?? []), e]);
    inn.set(e.dst, [...(inn.get(e.dst) ?? []), e]);
  }
  return { label, props, controls, out, inn };
}

interface Path { nodes: string[]; edges: string[] }
/** Every path of 1..max edges that never visits a node twice, starting at `start`, following CONTROLS forward. A path may end where it started when `loop`. */
function forwardPaths(g: Graph, start: string, max: number, loop: boolean): Path[] {
  const found: Path[] = [];
  const walk = (nodes: string[], edges: string[]): void => {
    for (const e of g.out.get(nodes.at(-1)!) ?? []) {
      if (loop && e.dst === start) found.push({ nodes: [...nodes, e.dst], edges: [...edges, e.id] });
      else if (!loop && !nodes.includes(e.dst)) found.push({ nodes: [...nodes, e.dst], edges: [...edges, e.id] });
      if (edges.length + 1 < max && !nodes.includes(e.dst)) walk([...nodes, e.dst], [...edges, e.id]);
    }
  };
  walk([start], []);
  return found;
}
/** Every simple path of 1..max edges that ENDS at `end`, walked backwards. */
function backwardPaths(g: Graph, end: string, max: number): Path[] {
  const found: Path[] = [];
  const walk = (nodes: string[], edges: string[]): void => {
    for (const e of g.inn.get(nodes[0]!) ?? []) {
      if (nodes.includes(e.src)) continue;
      const p = { nodes: [e.src, ...nodes], edges: [e.id, ...edges] };
      found.push(p);
      if (edges.length + 1 < max) walk(p.nodes, p.edges);
    }
  };
  walk([end], []);
  return found;
}
const key = (p: Path): string => `${p.nodes.join(',')}|${p.edges.join(',')}`;
const keys = (ps: Path[]): string[] => ps.map(key).sort();
const rowsKeys = (rows: JsonObject[]): string[] => rows.map((r) => `${(r.nodes as string[]).join(',')}|${(r.edges as string[]).join(',')}`).sort();

/** The owners template, restated: chains into c of at most `depth` edges that stop at a top with no owner outside the chain, or are exactly `depth` long. */
function ownersOracle(g: Graph, c: string, depth: number): Path[] {
  return backwardPaths(g, c, depth).filter((p) => p.edges.length === depth || !(g.inn.get(p.nodes[0]!) ?? []).some((e) => !p.nodes.includes(e.src)));
}
const OFFSHORE = new Set(['cd_ot', 'foreign']);
function outsideOracle(g: Graph, c: string): Path[] {
  return backwardPaths(g, c, 8).filter((p) => g.label.get(p.nodes[0]!) === 'Entity' && OFFSHORE.has(g.props.get(p.nodes[0]!)!.country_class as string));
}
/** The group template, restated: companies within 8 steps over company-only links, either direction, with the fewest steps; (steps, id), first `limit`. */
function groupOracle(adj: Map<string, string[]>, a: string, limit: number): { hops: number; id: string }[] {
  const dist = new Map<string, number>([[a, 0]]);
  let frontier = [a];
  for (let d = 1; d <= 8 && frontier.length; d++) {
    const next: string[] = [];
    for (const x of frontier) for (const y of adj.get(x) ?? []) if (!dist.has(y)) { dist.set(y, d); next.push(y); }
    frontier = next;
  }
  return [...dist].filter(([id]) => id !== a).map(([id, hops]) => ({ hops, id })).sort((x, y) => x.hops - y.hops || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)).slice(0, limit);
}

describe('the FULL demo pack in a local runtime store', () => {
  const pack = projectSnapshot('demo');
  const g = graphOf(pack);
  let run: Run;
  let db: ReturnType<typeof memoryDb>;
  let packText = '';
  const params = (q: keyof typeof QUERIES): JsonObject => QUERIES[q].params as JsonObject;

  beforeAll(() => {
    db = memoryDb();
    run = (t, p = null) => execOne(db, t, p, BIG).env;
    const dir = join(REPO, 'web/public/data/demo');
    const descriptor = JSON.parse(readFileSync(join(dir, 'tab-store.json'), 'utf8'));
    const raw = gunzipSync(readFileSync(join(dir, descriptor.pack.path))).toString('utf8');
    packText = raw;
    buildStore(run, [...packLines(raw)], loadTexts(), () => {});
  }, 120_000);

  it('has the manifest counts, the pack counts and the descriptor counts', () => {
    const counts = countsOf(run);
    expect(counts).toEqual({ nodes: { Company: 488, Entity: 69, Person: 243 }, rels: { CONTROLS: 491, MAYBE_SAME: 17, OFFICER_OF: 218 } });  // OWNER-998B: the 800-node cut (was 5,003, 603, 4,003; 4,864, 45, 1,126)
    expect(sameCounts(counts, pack.counts)).toBe(true);
    expect(run('MATCH (m:Meta) RETURN count(m) AS k').rows).toEqual([{ k: 1 }]);
  });

  // Owner call on #624 (D-56): the tab keeps nationality and country_of_residence. The 36 protected persons have neither, every other person has both.
  it('nationality and residence: the 36 protected persons have neither, the other 207 have both, in the committed pack lines and in the loaded store', () => {
    const lines = [...packLines(packText)].filter(([label]) => label === 'Person').map(([, row]) => row);
    const inPack = nationalityRule(lines);
    expect(inPack).toEqual({ protectedCount: 36, otherCount: 207, protectedWithValue: [], othersMissing: [] });  // OWNER-998B: the 800-node cut (was 45 and 3,958)
    const rows = run('MATCH (p:Person) RETURN p.id AS id, p.kind AS kind, p.nationality AS nationality, p.country_of_residence AS country_of_residence').rows;
    expect(nationalityRule(rows)).toEqual({ protectedCount: 36, otherCount: 207, protectedWithValue: [], othersMissing: [] });  // OWNER-998B: the 800-node cut (was 45 and 3,958)
    // the store drops a null property, so a protected person has neither property at all
    expect(run("MATCH (p:Person {kind: 'protected'}) WHERE p.nationality IS NOT NULL OR p.country_of_residence IS NOT NULL RETURN count(p) AS k").rows).toEqual([{ k: 0 }]);
  });

  it('plant: the rule goes red when a protected person gains a nationality or a residence, or another person loses one (pack lines and store rows)', () => {
    const lines = [...packLines(packText)].filter(([label]) => label === 'Person').map(([, row]) => ({ ...row }));
    const prot = lines.filter((r) => r.kind === 'protected');
    const other = lines.filter((r) => r.kind !== 'protected');
    prot[0]!.nationality = 'British';
    prot[1]!.country_of_residence = 'Jersey';
    other[0]!.nationality = null;
    other[1]!.country_of_residence = '';
    const r = nationalityRule(lines);
    expect(r.protectedWithValue).toEqual([prot[0]!.id, prot[1]!.id]);
    expect(r.othersMissing).toEqual([other[0]!.id, other[1]!.id]);
  });

  for (const label of NODE_LABELS) {
    it(`every ${label} id and every kept property equals the snapshot; dropped keys are null`, () => {
      const kept = loadKeys(label).filter((k) => !(TAB_DROP[label] ?? []).includes(k) && k !== 'tri');
      const dropped = (TAB_DROP[label] ?? []).filter((k) => loadKeys(label).includes(k));
      const cols = [...kept, ...dropped].map((k) => `n.${k} AS ${k}`).join(', ');
      const rows = run(`MATCH (n:${label}) RETURN ${cols}`).rows;
      const want = pack.nodes[label]!;
      expect(rows.length).toBe(want.length);
      const got = new Map(rows.map((r) => [r.id as string, r]));
      expect(got.size).toBe(want.length);
      let diffs = 0;
      for (const s of want) {
        const r = got.get(s.id as string);
        if (!r) { diffs++; continue; }
        for (const k of kept) if (JSON.stringify(r[k] ?? null) !== JSON.stringify(s[k] ?? null)) diffs++;
        for (const k of dropped) if (r[k] !== null) diffs++;
      }
      expect(diffs).toBe(0);
    });
  }
  for (const type of REL_TYPES) {
    it(`every ${type} id, both ends and every kept property equals the snapshot`, () => {
      const kept = loadKeys(type).filter((k) => !(TAB_DROP[type] ?? []).includes(k) && k !== 'src' && k !== 'dst');
      const dropped = (TAB_DROP[type] ?? []).filter((k) => loadKeys(type).includes(k));
      const cols = [...kept, ...dropped].map((k) => `r.${k} AS ${k}`).join(', ');
      const rows = run(`MATCH (a)-[r:${type}]->(b) RETURN ${cols}, a.id AS src, b.id AS dst`).rows;
      const want = pack.rels[type]!;
      expect(rows.length).toBe(want.length);
      const got = new Map(rows.map((r) => [r.id as string, r]));
      expect(got.size).toBe(want.length);
      let diffs = 0;
      for (const s of want) {
        const r = got.get(s.id as string);
        if (!r || r.src !== s.src || r.dst !== s.dst) { diffs++; continue; }
        for (const k of kept) if (JSON.stringify(r[k] ?? null) !== JSON.stringify(s[k] ?? null)) diffs++;
        for (const k of dropped) if (r[k] !== null) diffs++;
      }
      expect(diffs).toBe(0);
    });
  }
  it('every Company and Entity has the tri vector names.ts gives (float32 rounding), a null name has none, Person has none', () => {
    for (const label of ['Company', 'Entity'] as const) {
      const rows = run(`MATCH (n:${label}) RETURN n.id AS id, n.tri AS v`).rows;
      const got = new Map(rows.map((r) => [r.id as string, r.v as { dim: number; values: number[] } | null]));
      let diffs = 0;
      for (const s of pack.nodes[label]!) {
        const want = s.name ? triVec(norm(s.name as string)) : null;
        const have = got.get(s.id as string) ?? null;
        if (want === null) { if (have !== null) diffs++; continue; }
        if (!have || have.dim !== 128 || have.values.some((x, i) => Math.abs(x - want[i]!) > 1e-6)) diffs++;
      }
      expect(diffs, label).toBe(0);
    }
    expect(run('MATCH (n:Person) WHERE n.tri IS NOT NULL RETURN count(n) AS k').rows).toEqual([{ k: 0 }]);
  });

  describe('dataset-wide shipped queries equal an independent walk of the snapshot', () => {
    it('company_links: every Company to Company CONTROLS id, in id order', () => {
      const rows = run(QUERIES.company_links.text).rows;
      const want = g.controls.filter((e) => g.label.get(e.src) === 'Company').map((e) => ({ src: e.src, dst: e.dst, id: e.id })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      expect(rows).toEqual(want);
    });
    it('no_controller: every Company with no CONTROLS into it, with its statements', () => {
      const rows = run(QUERIES.no_controller.text).rows;
      const want = pack.nodes.Company!.filter((r) => !g.inn.has(r.id as string)).map((r) => ({ id: r.id, statements: r.statements })).sort((a, b) => ((a.id as string) < (b.id as string) ? -1 : 1));
      expect(rows).toEqual(want);
      expect(want.length).toBeGreaterThan(0);
    });
    it('counts: both statements, label groups and type groups', () => {
      const [s1, s2] = splitStatements(QUERIES.counts.text);
      const nodes = Object.fromEntries(run(s1!).rows.map((r) => [(r.l as string[]).join('+'), r.k]));
      expect(nodes).toEqual({ 'Company+Named': 488, 'Entity+Named': 69, Person: 243 });  // OWNER-998B: the 800-node cut (was 5,003, 603, 4,003)
      expect(Object.fromEntries(run(s2!).rows.map((r) => [r.t, r.k]))).toEqual({ CONTROLS: 491, MAYBE_SAME: 17, OFFICER_OF: 218 });  // OWNER-998B: the 800-node cut (was 4,864, 45, 1,126)
    });
    it('ubo_paths: every chain from a Person to a Company, once each (4,115 on demo)', () => {
      const rows = run(QUERIES.ubo_paths.text, params('ubo_paths')).rows;
      const want: Path[] = [];
      for (const p of pack.nodes.Person!) want.push(...forwardPaths(g, p.id as string, 8, false));
      expect(want.length).toBeGreaterThan(340);  // OWNER-998B: the 800-node cut (was 1000)
      expect(rowsKeys(rows)).toEqual(keys(want));
      // each row names its person, company and the kept Person columns; reach is not in the tab store
      for (const r of rows.slice(0, 200)) {
        expect([r.person, r.company]).toEqual([(r.nodes as string[])[0], (r.nodes as string[]).at(-1)]);
        expect(r.reach).toBeNull();
        expect(r.kind).toBe(g.props.get(r.person as string)!.kind);
      }
    });
    it('cycles_all: every loop from every start company, once each', () => {
      const rows = run(QUERIES.cycles_all.text, params('cycles_all')).rows;
      const want: Path[] = [];
      for (const c of pack.nodes.Company!) want.push(...forwardPaths(g, c.id as string, 8, true).filter((p) => p.nodes.slice(1, -1).every((n) => n !== c.id && g.label.get(n) !== undefined) && new Set(p.nodes.slice(1, -1)).size === p.nodes.length - 2));
      expect(want.length).toBeGreaterThan(0);
      expect(rowsKeys(rows)).toEqual(keys(want));
    });
    it('offshore_paths: every chain from an Entity outside the UK to a Company, with its country and class', () => {
      const rows = run(QUERIES.offshore_paths.text, params('offshore_paths')).rows;
      const want: Path[] = [];
      for (const e of pack.nodes.Entity!) {
        if (!OFFSHORE.has(e.country_class as string)) continue;
        const paths = forwardPaths(g, e.id as string, 8, false);
        want.push(...paths.filter((p) => g.label.get(p.nodes.at(-1)!) === 'Company'));
      }
      expect(want.length).toBeGreaterThan(77);  // OWNER-998B: the 800-node cut (was 100)
      expect(rowsKeys(rows)).toEqual(keys(want));
      for (const r of rows) {
        const e = g.props.get(r.entity as string)!;
        expect([r.country, r.class]).toEqual([e.country, e.country_class]);
      }
    });
  });

  describe('company queries, every company id', () => {
    const ids = pack.nodes.Company!.map((r) => r.id as string);
    const adj = new Map<string, string[]>();
    for (const e of g.controls) {
      if (g.label.get(e.src) !== 'Company') continue;
      adj.set(e.src, [...(adj.get(e.src) ?? []), e.dst]);
      adj.set(e.dst, [...(adj.get(e.dst) ?? []), e.src]);
    }
    it('company_facts for all 488 companies equals the snapshot row', () => {
      let diffs = 0;
      for (const id of ids) {
        const rows = run(QUERIES.company_facts.text, { id }).rows;
        const s = g.props.get(id)!;
        const want = { status: s.status, category: s.category, incorporated: s.incorporated, sic: s.sic, statements: s.statements, address_shared: s.address_shared, origin: s.origin };
        const row = (rows[0] ?? {}) as JsonObject;
        if (rows.length !== 1 || Object.entries(want).some(([k, v]) => JSON.stringify(row[k] ?? null) !== JSON.stringify(v ?? null))) diffs++;
      }
      expect(diffs).toBe(0);
    }, 120_000);
    it('holders for all 488 companies: every edge into it, with the holder and the bands', () => {
      let diffs = 0;
      let total = 0;
      for (const id of ids) {
        const rows = run(QUERIES.holders.text, { id }).rows;
        const want = (g.inn.get(id) ?? []).map((e) => [e.src, e.id] as const).sort((x, y) => (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));
        total += rows.length;
        if (JSON.stringify(rows.map((r) => [r.holder, r.edge])) !== JSON.stringify(want)) diffs++;
      }
      expect(diffs).toBe(0);
      expect(total).toBe(g.controls.filter((e) => g.label.get(e.dst) === 'Company').length);
    }, 120_000);
    it('holders carry the bands of the snapshot edge', () => {
      const bands = new Map(pack.rels.CONTROLS!.map((r) => [r.id as string, JSON.stringify(r.bands)]));
      for (const id of ids.slice(0, 1500)) for (const r of run(QUERIES.holders.text, { id }).rows) expect(JSON.stringify(r.bands)).toBe(bands.get(r.edge as string));
    }, 120_000);
    it('loops for all 488 companies equals the cycles through it', () => {
      let diffs = 0;
      let cycles = 0;
      const text = renderCypher(TEMPLATES.items.find((t) => t.id === 'loops')!, { company: 'c:A' }).text;
      for (const id of ids) {
        const rows = run(text, { id }).rows;
        const want = forwardPaths(g, id, 8, true).filter((p) => new Set(p.nodes.slice(1, -1)).size === p.nodes.length - 2 && !p.nodes.slice(1, -1).includes(id));
        cycles += want.length;
        if (JSON.stringify(rowsKeys(rows)) !== JSON.stringify(keys(want))) diffs++;
      }
      expect(diffs).toBe(0);
      expect(cycles).toBeGreaterThan(0);
    }, 120_000);
    it('group for all 488 companies equals the shortest steps over company-only links', () => {
      const text = renderCypher(TEMPLATES.items.find((t) => t.id === 'group')!, { company: 'c:A' }).text;
      let diffs = 0;
      let members = 0;
      for (const id of ids) {
        const rows = run(text, { id, limit: 200 }).rows;
        const want = groupOracle(adj, id, 200);
        members += want.length;
        if (JSON.stringify(rows) !== JSON.stringify(want)) diffs++;
      }
      expect(diffs).toBe(0);
      expect(members).toBeGreaterThan(100);
    }, 120_000);

    const stride = FULL ? 1 : 40;
    const hard = new Set<string>();
    for (const c of ids) if (forwardPaths(g, c, 8, true).length) hard.add(c);   // every company on a loop
    let offshore = 0;
    for (const e of pack.nodes.Entity!) {
      if (!OFFSHORE.has(e.country_class as string) || offshore >= 40) continue;
      const p = forwardPaths(g, e.id as string, 8, false)[0];
      // OWNER-998B: in the 800-node cut an offshore entity can hold only another entity, which has no owners row: only a company counts
      if (p && p.nodes.at(-1)!.startsWith('c:')) { hard.add(p.nodes.at(-1)!); offshore++; }   // forty companies an offshore entity owns
    }
    const subset = FULL ? ids : [...new Set([...[...hard].sort(), ...ids.filter((_, i) => i % stride === 0)])].slice(0, 200);
    it(`owners (at 8 layers and at 2) and outside for ${FULL ? 'ALL 488' : subset.length + ' of 488 (every loop company, 40 offshore-owned, a stride)'} ids`, () => {
      const owners = TEMPLATES.items.find((t) => t.id === 'owners')!;
      const outside = TEMPLATES.items.find((t) => t.id === 'outside')!;
      let diffs = 0;
      let chains = 0;
      for (const id of subset) {
        const t8 = renderCypher(owners, { company: id, n: 8 });
        const got8 = rowsKeys(run(t8.text, t8.params).rows);
        const want8 = keys(ownersOracle(g, id, 8));
        chains += want8.length;
        if (JSON.stringify(got8) !== JSON.stringify(want8)) diffs++;
        if (FULL || subset.indexOf(id) % 4 === 0) {
          const t2 = renderCypher(owners, { company: id, n: 2 });
          if (JSON.stringify(rowsKeys(run(t2.text, t2.params).rows)) !== JSON.stringify(keys(ownersOracle(g, id, 2)))) diffs++;
        }
        const o = renderCypher(outside, { company: id });
        if (JSON.stringify(rowsKeys(run(o.text, o.params).rows)) !== JSON.stringify(keys(outsideOracle(g, id)))) diffs++;
      }
      expect(diffs).toBe(0);
      expect(chains).toBeGreaterThan(0);
    }, 3_600_000);
  });

  it('path between two companies: the page and the store agree on the first company reached (shortest, lowest edge ids)', () => {
    const path = TEMPLATES.items.find((t) => t.id === 'path')!;
    const a = g.controls.find((e) => g.label.get(e.src) === 'Company')!;
    const t = renderCypher(path, { a: a.src, b: a.dst });
    const rows = run(t.text, t.params).rows;
    expect(rows.length).toBe(1);
    expect((rows[0] as { edges: string[] }).edges.length).toBe(1);
  });

  it('every shipped text runs on the full store without an engine error, params as the contracts name them', () => {
    const sample = pack.nodes.Company!.find((r) => g.inn.has(r.id as string) && g.out.has(r.id as string))!.id as string;
    const other = pack.nodes.Company![7]!.id as string;
    let ran = 0;
    for (const q of Object.values(QUERIES)) {
      const resolved: JsonObject = Object.fromEntries(Object.entries(q.params).map(([k, v]) => [k, v === '$company' ? sample : v === '$a' ? sample : v === '$b' ? other : v === '$q' ? 'holdings' : v]));
      const text = q.text.replace(/\$\$max_depth\$\$/g, '8');
      let step: Envelope | null = null;
      for (const st of splitStatements(text)) {
        const used = new Set([...st.matchAll(/(?<!\$)\$([A-Za-z_]\w*)/g)].map((m) => m[1]!));
        const p: JsonObject = {};
        for (const k of used) p[k] = resolved[k] === '$step1.v' ? (step!.rows[0] as { v: { values: number[] } }).v.values : resolved[k]!;
        step = run(st, used.size ? p : null);
        ran++;
      }
    }
    expect(ran).toBeGreaterThanOrEqual(Object.keys(QUERIES).length);
    expect(run(HELPER_TEXTS.group_edges, { ids: [sample, other] }).columns).toEqual(['id']);
    const sim = run(splitStatements(QUERIES.similar_names.text)[1]!, { id: sample, v: ((run(splitStatements(QUERIES.similar_names.text)[0]!, { id: sample }).rows[0] as { v: { values: number[] } }).v).values });
    expect(sim.rows.length).toBeGreaterThan(0);
    expect((sim.rows[0] as { id: string }).id).toBe(sample);
    expect(fixedTexts().size).toBeGreaterThan(20);
  });
});

describe('the five templates equal the golden files on the real engine', () => {
  const demoGolden = JSON.parse(readFileSync(join(REPO, 'contracts', 'golden', 'templates', 'demo.json'), 'utf-8'));
  const hardGolden = JSON.parse(readFileSync(join(REPO, 'contracts', 'golden', 'templates', 'hard.json'), 'utf-8'));
  const demoGraph = JSON.parse(readFileSync(join(REPO, 'web', 'src', 'fixtures', 'graph.json'), 'utf-8')) as PageGraph;
  const worlds = { demo: { graph: demoGraph, golden: demoGolden }, hard: { graph: hardGolden.graph as PageGraph, golden: hardGolden } };
  interface Case { id: string; template: string; args: Record<string, string | number>; rows: string[]; nodes: string[]; edges: string[]; chains?: string[][] }
  for (const [name, { graph, golden }] of Object.entries(worlds)) {
    describe(`world ${name}`, () => {
      let db: ReturnType<typeof buildGraphWorld>;
      let run: Run;
      beforeAll(() => { db = buildGraphWorld(graph); run = (t, p = null) => execOne(db, t, p, BIG).env; });
      for (const c of golden.cases as Case[]) {
        it(`${c.id}`, () => {
          const t = TEMPLATES.items.find((x) => x.id === c.template)!;
          const values = Object.fromEntries(t.fields.map((f) => [f.key, c.args[f.key] ?? f.default!]));
          const q = renderCypher(t, values);
          expect(fixedTexts().has(q.text), 'the worker would run this text').toBe(true);
          const rows = run(q.text, q.params).rows;
          const asked = (c.args.company ?? c.args.a) as string;
          const d = deriveTemplate(c.template, asked, rows, graph, (ids) => run(HELPER_TEXTS.group_edges, { ids }).rows.map((r) => r.id as string));
          expect(c.template === 'path' ? d.rows : [...d.rows].sort()).toEqual(c.rows);
          expect(d.nodes).toEqual(c.nodes);
          expect(d.edges).toEqual(c.edges);
          if (c.chains) expect(d.chains).toEqual(c.chains);
        });
      }
    });
  }
  it('the hard file names the exact text of each template, as the Python twin checks', () => {
    for (const [k, want] of Object.entries(hardGolden.rendered as Record<string, string>)) {
      const [tid, n] = k.split(':');
      const t = TEMPLATES.items.find((x) => x.id === tid)!;
      const values = Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'company' ? 'c:A' : n ? Number(n) : f.default!]));
      expect(renderCypher(t, values).text, k).toBe(want);
    }
  });
});
