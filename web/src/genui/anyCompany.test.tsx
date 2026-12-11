// GenUI must work for ANY company of the demo dataset (lane 14b step 0). The page answers a question about a company in two ways, and this file
// runs both for many companies over the REAL code of the page: the real tab runtime over the real relate-wasm engine holding the demo pack
// (tabEngine.testutil realTab), the real tab engine, the real name search, the real agent loop (scripted model only) and the real answer
// builder, then the real GenUI payload renderer (renderToString of GenUiPayload, the component the Without AI results and the chat draw).
// Per company it asserts: no throw; every part draws (no placeholder notice); a view is never blank (a table or chain with rows, or the plain
// "none in this data" notice); every name and figure shown is the page graph's own for that id (protected persons stay masked); every chain
// ends at the company asked about and runs along real CONTROLS links; the view kinds are the same for every company with the same kind of answer.
import { renderToString } from 'preact-render-to-string';
import { h } from 'preact';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { parseUiPayload, type UiPayload } from '../contracts/ui';
import { indexGraph } from '../graph/logic';
import type { RelateEngine, RelateResult } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { createTabEngine } from '../relate/tabEngine';
import { demoGraph, demoMetaSha, realTab } from '../relate/tabEngine.testutil';
import { RESULT_TEXT } from '../relate/templates';
import { loopsWalk, outsideWalk, ownersWalk } from '../relate/walk';
import { createActionHub } from './actions';
import { GenUiPayload } from './render';
import { bindView } from '../agent/bind';
import { defaultView } from '../agent/defaultView';
import { nameFrom } from '../agent/present';
import { toRows } from '../agent/rows';
import { runTool } from '../agent/tools';
import { ComposedView } from './composed';
import { parseViewSpec } from './spec';
import type { CypherBlock } from '../contracts/ui';

/** A small seeded generator (a Lehmer step over the prime 2^31 - 1): the sample is the same on every run. */
function seeded(seed: number): () => number {
  const prime = 2 ** 31 - 1;
  let state = ((seed * 2654435761) % (prime - 1)) + 1; // a small seed spread over 1 .. prime - 1, never 0
  return () => {
    state = (state * 48271) % prime;
    return (state - 1) / (prime - 1);
  };
}

const draw = (ui: UiPayload): string => renderToString(h(GenUiPayload as never, { payload: ui, hub: createActionHub({ graph: null, base: ui.sync }), applySync: false } as never));
const count = (html: string, attr: string): number => (html.match(new RegExp(attr, 'g')) ?? []).length;

describe('the seeded generator that picks the sample', () => {
  const take = (seed: number, n: number): number[] => {
    const next = seeded(seed);
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(next());
    return out;
  };
  it('gives the same draws for the same seed, other draws for another seed, always in [0, 1)', () => {
    const run = take(14, 1000);
    expect(take(14, 1000)).toEqual(run);
    expect(take(15, 1000)).not.toEqual(run);
    expect(run.every((x) => x >= 0 && x < 1)).toBe(true);
  });
  it('spreads over the whole range: every tenth of [0, 1) is hit, the mean is near a half', () => {
    const run = take(14, 1000);
    const tenths = new Array<number>(10).fill(0);
    for (const x of run) tenths[Math.floor(x * 10)]!++;
    expect(Math.min(...tenths)).toBeGreaterThan(60);
    expect(run.reduce((a, b) => a + b, 0) / run.length).toBeGreaterThan(0.45);
    expect(run.reduce((a, b) => a + b, 0) / run.length).toBeLessThan(0.55);
  });
  it('the sample of seed 14 starts the same on every run (pinned first draws)', () => {
    const first = take(14, 4);
    [0.3209060722225402, 0.45702751861608354, 0.17536332148626757, 0.9629099997346383].forEach((v, i) => expect(first[i]).toBeCloseTo(v, 12));
  });
});

describe('GenUI answers for any company of the demo dataset', () => {
  let graph: GraphData;
  let page: RelateEngine;
  let tab: RelateEngine;
  const nodes = new Map<string, GraphData['nodes'][number]>();
  const edges = new Map<string, GraphData['edges'][number]>();
  const into = new Map<string, GraphData['edges'][number][]>(); // CONTROLS links into a node
  let companies: string[] = [];
  const sets: Record<string, string[]> = {};
  let everyone: string[] = [];

  beforeAll(async () => {
    graph = demoGraph();
    for (const n of graph.nodes) nodes.set(n.id, n);
    for (const e of graph.edges) {
      edges.set(e.id, e);
      if (e.type === 'CONTROLS') into.set(e.dst, [...(into.get(e.dst) ?? []), e]);
    }
    page = createPageEngine(graph);
    const real = await realTab();
    tab = createTabEngine(real.rt, graph, { sha: demoMetaSha(), page });
    const index = indexGraph(graph);
    companies = graph.nodes.filter((n) => n.label === 'Company').map((n) => n.id).sort();
    const officers = new Map<string, number>();
    for (const e of graph.edges) if (e.type === 'OFFICER_OF') officers.set(e.dst, (officers.get(e.dst) ?? 0) + 1);
    const inLoop = companies.filter((id) => loopsWalk(index, id).items.length > 0);
    const agent = graph.edges.filter((e) => e.type === 'CONTROLS' && e.src === 'p:W0009').map((e) => e.dst);
    const protectedIds = new Set(graph.nodes.filter((n) => n.text === 'Protected person').map((n) => n.id));
    const behindProtected = [...new Set(graph.edges.filter((e) => protectedIds.has(e.src) && nodes.get(e.dst)?.label === 'Company').map((e) => e.dst))].sort();
    const offshore = companies.filter((id) => outsideWalk(index, id).items.length > 0);
    const depth = new Map<string, number>();
    for (const id of companies) depth.set(id, Math.max(0, ...ownersWalk(index, id, 8).items.map((c) => c.layers)));
    const deepest = Math.max(...depth.values());
    sets.noOfficers = companies.filter((id) => !officers.has(id));
    sets.loops = inLoop;
    sets.agent = [...new Set(agent)].sort();
    sets.protected = behindProtected;
    sets.deepest = companies.filter((id) => depth.get(id) === deepest);
    sets.offshore = offshore;
    sets.oneOfficer = companies.filter((id) => officers.get(id) === 1);
    // a seeded sample of 300, stratified by the country of the nearest foreign holder (or none), so every country is in it
    const rnd = seeded(14);
    const byCountry = new Map<string, string[]>();
    for (const id of companies) {
      const holder = (into.get(id) ?? []).map((e) => nodes.get(e.src)!).find((n) => n.label === 'Entity');
      const country = holder?.sub?.split(', ').at(-1) ?? 'none';
      byCountry.set(country, [...(byCountry.get(country) ?? []), id]);
    }
    const picked: string[] = [];
    for (const [, ids] of [...byCountry].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const pool = [...ids];
      for (let i = 0; i < Math.max(2, Math.round((300 * ids.length) / companies.length)) && pool.length > 0; i++) picked.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]!);
    }
    sets.sample = picked;
    everyone = [...new Set([...Object.values(sets).flat()])].sort();
  }, 180_000);

  it('the company set holds every kind the brief names', () => {
    for (const k of ['noOfficers', 'loops', 'agent', 'protected', 'deepest', 'offshore', 'oneOfficer', 'sample']) expect(sets[k]!.length, k).toBeGreaterThan(0);
    expect(sets.agent!.length).toBe(120);
    expect(sets.sample!.length).toBeGreaterThanOrEqual(300);
    expect(everyone.length).toBeGreaterThan(430);  // OWNER-998B: the 800-node cut (was 800)
  });

  /** Every node and link chip a payload carries, read from its parts. */
  function chips(ui: UiPayload): { nodes: { id: string; text: string; label: string; sub: string | null }[]; edges: { id: string; src: string; dst: string; lo: number | null; hi: number | null }[] } {
    const ns: ReturnType<typeof chips>['nodes'] = [];
    const es: ReturnType<typeof chips>['edges'] = [];
    for (const c of ui.components) {
      if (c.kind === 'chain_card') for (const hop of c.hops) { ns.push(hop.node); if (hop.edge) es.push(hop.edge); }
      if (c.kind === 'table') for (const r of c.rows) for (const v of Object.values(r.cells)) if (typeof v === 'object' && v !== null && 'label' in v) ns.push(v);
    }
    return { nodes: ns, edges: es };
  }

  /** Every check one answer must pass, whatever company asked. Returns the kind signature of the view. */
  function check(ui: UiPayload, template: string, company: string): string {
    const html = draw(ui);
    const here = `${template} ${company}`;
    expect(ui.components.length, `${here}: has parts`).toBeGreaterThan(0);
    expect(count(html, 'data-genui-card'), `${here}: one card per part`).toBe(ui.components.length);
    expect(count(html, 'data-broken'), `${here}: no part is replaced by "could not be shown"`).toBe(0);
    expect(count(html, 'data-unknown'), `${here}: no unknown part`).toBe(0);
    expect(count(html, 'data-code="unshown"'), `${here}: no placeholder`).toBe(0);
    const main = ui.components[0]!;
    const rows = main.kind === 'table' ? main.rows.length : main.kind === 'chain_card' ? main.hops.length : 0;
    if (rows === 0) {
      expect(main.kind, `${here}: an empty answer is the plain notice`).toBe('notice');
      if (main.kind === 'notice') {
        expect(main.code, here).toBe('no_rows');
        expect(main.text, here).toBe(RESULT_TEXT.empty[template]!.replace('{n}', '8').replace('{layers}', '8 layers'));
      }
    } else {
      expect(['table', 'chain_card'], `${here}: a non-empty answer is a table or a chain`).toContain(main.kind);
    }
    expect(ui.sync.focus, `${here}: it is about this company`).toBe(company);
    // every name and figure is the page graph's own for that id; a protected person is masked
    const shown = chips(ui);
    for (const n of shown.nodes) {
      const g = nodes.get(n.id);
      expect(g, `${here}: ${n.id} is on the page graph`).toBeDefined();
      expect([n.text, n.label, n.sub], `${here}: ${n.id} is shown as the graph names it`).toEqual([g!.text, g!.label, g!.sub]);
      if (g!.text === 'Protected person') expect(n.sub, `${here}: a protected person has no detail`).toBeNull();
    }
    for (const e of shown.edges) {
      const g = edges.get(e.id);
      expect(g, `${here}: link ${e.id} is on the page graph`).toBeDefined();
      expect([e.src, e.dst, e.lo, e.hi], `${here}: link ${e.id} shows the graph's own figures`).toEqual([g!.src, g!.dst, g!.lo, g!.hi]);
    }
    if (rows > 0 && main.kind === 'table' && (template === 'owners' || template === 'outside')) {
      for (const r of main.rows) {
        const hover = r.on_hover as { nodes: string[]; edges: string[] } | null;
        expect(hover, `${here}: row ${r.key} lights its chain`).not.toBeNull();
        for (const id of hover!.edges) expect(edges.get(id)?.type, `${here}: ${id} is an ownership link`).toBe('CONTROLS');
        expect(hover!.nodes.includes(company), `${here}: row ${r.key} ends at the company asked about`).toBe(true);
        // the chain of the row runs top to company along real links
        let at = r.node as string;
        const left = new Set(hover!.edges);
        while (at !== company) {
          const next = [...left].map((id) => edges.get(id)!).find((e) => e.src === at);
          expect(next, `${here}: row ${r.key} is a chain from ${r.node} to the company`).toBeDefined();
          left.delete(next!.id);
          at = next!.dst;
        }
        expect(left.size, `${here}: row ${r.key} shows no link off its chain`).toBe(0);
      }
    }
    return `${ui.components.map((c) => (c.kind === 'table' ? `table:${c.variant}` : c.kind === 'chain_card' ? `chain:${c.variant}` : c.kind)).join('+')}|${rows > 0 ? 'rows' : 'none'}`;
  }

  const QUESTIONS: [string, (id: string) => Record<string, string | number>][] = [
    ['owners', (id) => ({ company: id, n: 8 })],
    ['loops', (id) => ({ company: id })],
    ['outside', (id) => ({ company: id })],
    ['group', (id) => ({ company: id })],
  ];

  describe.each(['page', 'tab'] as const)('Without AI on the %s engine', (which) => {
    const kindsSeen = new Map<string, Set<string>>();
    it.each(['noOfficers', 'loops', 'agent', 'protected', 'deepest', 'offshore', 'oneOfficer', 'sample'])('set %s: every company, every question, draws', async (set) => {
      const engine = which === 'page' ? page : tab;
      // the tab engine runs a real query per question: the biggest sets are cut to a seeded 150
      const ids = which === 'tab' && sets[set]!.length > 150 ? sets[set]!.filter((_, i) => i % Math.ceil(sets[set]!.length / 150) === 0) : sets[set]!;
      const failures: string[] = [];
      for (const id of ids) {
        for (const [template, args] of QUESTIONS) {
          try {
            const res: RelateResult = await engine.run(template, args(id));
            const sig = check(parseUiPayload(res.ui), template, id);
            const k = `${template}:${sig.endsWith('rows') ? 'rows' : 'none'}`;
            kindsSeen.set(k, (kindsSeen.get(k) ?? new Set()).add(sig));
          } catch (e) {
            failures.push(`${template} ${nodes.get(id)!.text} (${id}): ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
          }
        }
      }
      expect(failures.length, `${failures.length} failing, first 5:\n${failures.slice(0, 5).join('\n')}`).toBe(0);
    }, 300_000);

    it('companies with the same kind of answer get the same kind of view', () => {
      for (const [k, sigs] of kindsSeen) expect([...sigs], k).toHaveLength(1);
    });
  });

  // The composed answer (D-42, the any-company rule): the same companies, now through toRows -> defaultView -> bindView -> ComposedView, with no model
  // involved. Per company and question class: it never throws, never draws a blank frame, every name and figure is the page graph's or the rows' own,
  // a protected person stays masked, a company never shows another company's figures, and sibling companies of one class get the same kind of view.
  describe.each(['page', 'tab'] as const)('the composed answer on the %s engine', (which) => {
    const TOOLS: [string, string, (id: string) => Record<string, string | number>][] = [
      ['owners', 'owners_of', (id) => ({ id })],
      ['loops', 'cycles_of', (id) => ({ id })],
      ['outside', 'outside_uk', (id) => ({ id })],
      ['group', 'group_of', (id) => ({ id })],
    ];
    const signatures = new Map<string, Set<string>>();

    it.each(['noOfficers', 'loops', 'agent', 'protected', 'deepest', 'offshore', 'oneOfficer', 'sample'])('set %s: every company, every question class, draws a traced composed view', async (set) => {
      const engine = which === 'page' ? page : tab;
      const ids = which === 'tab' && sets[set]!.length > 150 ? sets[set]!.filter((_, i) => i % Math.ceil(sets[set]!.length / 150) === 0) : sets[set]!;
      const failures: string[] = [];
      for (const id of ids) {
        const company = nodes.get(id)!;
        for (const [klass, tool, args] of TOOLS) {
          const here = `${tool} ${company.text} (${id})`;
          try {
            const run = await runTool(engine, tool, args(id));
            expect(run.ok, `${here}: the tool answered`).toBe(true);
            const rows = toRows(run, 'r1');
            const question = `Who is behind ${company.text}?`;
            const saved = bindView(parseViewSpec(JSON.stringify({ v: 1, lead: { t: 'Here is what was found.', s: [] }, saved: 'r1' })), [rows], { question, name: nameFrom(engine) });
            const def = defaultView([rows]);
            expect(def, `${here}: the default view exists`).not.toBeNull();
            expect(saved.ok, `${here}: the saved view binds`).toBe(true);
            if (!def || !saved.ok) continue;
            for (const view of [def, saved.view]) {
              const html = renderToString(h(ComposedView as never, { view } as never));
              expect(view.lead.trim().length, `${here}: a lead`).toBeGreaterThan(0);
              expect(html, `${here}: no hole is left unfilled`).not.toMatch(/undefined|NaN|\[object|\{\d\}/);
              if (rows.rows.length > 0) expect(view.blocks.length, `${here}: blocks`).toBeGreaterThan(0);
              else if (view === def) expect(view.lead, `${here}: an empty answer says so in the engine's words`).toBe(rows.notice);
              for (const b of view.blocks) {
                if (b.k !== 'ranked') continue;
                expect(b.rows.length, `${here}: a list with rows`).toBeGreaterThan(0);
                for (const r of b.rows) {
                  const g = nodes.get(r.id);
                  expect(g, `${here}: ${r.id} is on the page graph`).toBeDefined();
                  expect(r.name, `${here}: ${r.id} is named as the graph names it`).toBe(g!.text);
                  if (g!.text === 'Protected person') expect(html, `${here}: a protected person has no detail`).not.toContain(g!.sub ?? '\u0000');
                  expect(rows.rows.some((row) => Object.values(row).some((c) => typeof c === 'object' && 'id' in c && c.id === r.id)), `${here}: ${r.id} is a row of the result`).toBe(true);
                  if (klass === 'owners' || klass === 'outside' || klass === 'group') expect(r.lit?.nodes.includes(id), `${here}: row ${r.id} lights a chain that holds this company`).toBe(true);
                }
              }
              // the default lead is the page's own sentence: it names this company and carries this result's count (a single one is the word "one")
              if (view === def && rows.rows.length > 0 && klass !== 'loops') expect(view.lead, `${here}: the lead names this company and no other`).toContain(company.text);
              // OWNER-1065 D: the one owner of an ownership answer is named in the lead, with the chain's link count ("directly" for one link) in place of the word "one"
              const oneOwner = klass === 'owners' && rows.total === 1 && rows.rows.length === 1 ? rows.rows[0]!.who : undefined;
              if (view === def && rows.rows.length > 0 && oneOwner && typeof oneOwner === 'object' && 'id' in oneOwner) {
                expect(view.lead, `${here}: the lead names the one owner`).toContain(oneOwner.name);
                expect(view.lead, `${here}: the lead carries the chain's own link count`).toMatch(/ directly, with | through .+: \d+ links, each /);
              } else if (view === def && rows.rows.length > 0) expect(view.lead, `${here}: the lead carries this result's own count`).toMatch(rows.total === 1 ? /\b[Oo]ne\b/ : new RegExp(`\\b${rows.total.toLocaleString('en-GB').replace(',', ',')}\\b`));
            }
            expect(JSON.stringify(def.blocks), `${here}: the saved view is the default view's blocks`).toBe(JSON.stringify(saved.view.blocks));
            // OWNER-1041 type 02: a chain card, with the two section titles that head it and its owner list, joins the view exactly when the result carries a chain (an owner
            // whose path has two links or more). That is the one part of a view that follows the data; the rest is the same for every company of the class.
            const hasChain = def.blocks.some((b) => b.k === 'chain');
            expect(hasChain, `${here}: a chain card is drawn exactly when the result carries a chain`).toBe(rows.chain !== undefined);
            expect(def.blocks.filter((b) => b.k === 'section').length, `${here}: the section titles come only with the chain card`).toBe(hasChain ? 2 : 0);
            const sig = `${def.blocks.filter((b) => b.k !== 'chain' && b.k !== 'section').map((b) => b.k).join('+') || 'none'}|${rows.rows.length > 0 ? 'rows' : 'none'}`;
            signatures.set(klass, (signatures.get(klass) ?? new Set()).add(sig));
          } catch (e) {
            failures.push(`${here}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
          }
        }
      }
      expect(failures.length, `${failures.length} failing, first 5:\n${failures.slice(0, 5).join('\n')}`).toBe(0);
    }, 300_000);

    it('companies of the same class get the same kind of view', () => {
      for (const [klass, sigs] of signatures) expect([...sigs].filter((x) => x.endsWith('|rows')).length, `${klass}: one kind of view for every company with rows`).toBeLessThanOrEqual(1);
    });
  });

  // The owner tools (B1) meet the composed view (B2) here: owner_view and company_view on any node, on both engines. Per node and tool: it never
  // throws, never draws a blank frame, every ranked name is the page graph's text for that id (a protected person stays "Protected person" with no
  // detail), every ranked row is a row of the result, and the lead names the node asked about. The view is the page's default view, the saved view
  // ("saved": "r1") and the model's own owner or company block over the same rows: all three must hold.
  describe.each(['page', 'tab'] as const)('the owner tools through the composed view on the %s engine', (which) => {
    const ONE_OF: Record<string, string> = { owner_view: 'owner', company_view: 'company' };
    let named: Record<string, string[]> = {};
    beforeAll(() => {
      const index = indexGraph(graph);
      const first = (ids: string[], n: number): string[] => ids.slice(0, n);
      const isProtected = (id: string): boolean => nodes.get(id)?.text === 'Protected person';
      // no entity of the demo data is held by anything (CONTROLS runs Entity or Person to Company, or Company to Company), so "held" is read two ways:
      // an entity that holds companies, and a company that another company holds
      const entityHolders = graph.nodes.filter((n) => n.label === 'Entity' && graph.edges.some((e) => e.type === 'CONTROLS' && e.src === n.id)).map((n) => n.id).sort();
      const heldByCompany = companies.filter((id) => (into.get(id) ?? []).some((e) => nodes.get(e.src)?.label === 'Company'));
      const officers = new Set(graph.edges.filter((e) => e.type === 'OFFICER_OF').map((e) => e.dst));
      named = {
        zorvex: ['p:W0009'],
        harlow: graph.nodes.filter((n) => n.text.startsWith('Harlow Corporate Services')).map((n) => n.id).sort(),
        protectedPerson: first(graph.nodes.filter((n) => isProtected(n.id) && n.label === 'Person').map((n) => n.id).sort(), 2),
        entityHolder: first(entityHolders.slice(1), 2),
        heldCompany: first(heldByCompany, 2),
        withOfficers: first(companies.filter((id) => officers.has(id)), 3),
        noHolder: first(companies.filter((id) => (into.get(id) ?? []).length === 0), 3),
        noLinks: first(graph.nodes.filter((n) => !index.incident.has(n.id)).map((n) => n.id).sort(), 2),
        sample: sets.sample!.filter((_, i) => i % Math.ceil(sets.sample!.length / 20) === 0).slice(0, 20),
      };
    });

    it('the node sets are all there', () => {
      for (const k of ['zorvex', 'harlow', 'protectedPerson', 'entityHolder', 'heldCompany', 'withOfficers', 'noHolder', 'noLinks', 'sample']) expect(named[k]!.length, k).toBeGreaterThan(0);
      expect(named.sample!.length).toBe(20);
    });

    it.each(['zorvex', 'harlow', 'protectedPerson', 'entityHolder', 'heldCompany', 'withOfficers', 'noHolder', 'noLinks', 'sample'])('set %s: owner_view and company_view draw a traced composed view', async (set) => {
      const engine = which === 'page' ? page : tab;
      const failures: string[] = [];
      for (const id of named[set]!) {
        const node = nodes.get(id)!;
        for (const tool of ['owner_view', 'company_view']) {
          const here = `${tool} ${node.text} (${id})`;
          try {
            const run = await runTool(engine, tool, { id });
            if (tool === 'company_view' && node.label !== 'Company') {
              // company_view takes a company id: for a person or an entity it refuses, and the page still never draws a blank frame
              expect(run.error?.code, `${here}: refused as a bad id`).toBe('bad_args');
              const refused = toRows(run, 'r1');
              const view = defaultView([refused]);
              expect(refused.rows, `${here}: no rows`).toHaveLength(0);
              expect(view?.lead.trim().length ?? 0, `${here}: the refusal is said in words`).toBeGreaterThan(0);
              continue;
            }
            expect(run.ok, `${here}: the tool answered: ${JSON.stringify(run.error)}`).toBe(true);
            const rows = toRows(run, 'r1');
            const ctx = { question: `Who is behind ${node.text}?`, name: nameFrom(engine) };
            const spec = (blocks: unknown[]) => parseViewSpec(JSON.stringify({ v: 1, lead: { t: 'Here is what was found.', s: [] }, ...(blocks.length ? { blocks } : { saved: 'r1' }) }));
            const def = defaultView([rows]);
            const saved = bindView(spec([]), [rows], ctx);
            const grouped = bindView(spec([{ k: ONE_OF[tool], r: 'r1' }]), [rows], ctx);
            expect(def, `${here}: the default view exists`).not.toBeNull();
            expect(saved.ok, `${here}: the saved view binds`).toBe(true);
            // a node with no link has no rows: a block over nothing is refused in words (the loop then draws the default view), never a blank frame
            expect(grouped.ok, `${here}: the ${ONE_OF[tool]} block ${rows.rows.length > 0 ? 'binds' : 'is refused'}${grouped.ok ? '' : ': ' + grouped.reason}`).toBe(rows.rows.length > 0);
            if (!def || !saved.ok || !grouped.ok) continue;
            for (const view of [def, saved.view, grouped.view]) {
              const html = renderToString(h(ComposedView as never, { view } as never));
              expect(view.lead.trim().length, `${here}: a lead`).toBeGreaterThan(0);
              expect(html, `${here}: no hole is left unfilled`).not.toMatch(/undefined|NaN|\[object|\{\d\}/);
              if (rows.rows.length > 0) {
                expect(view.blocks.length, `${here}: blocks`).toBeGreaterThan(0);
                expect(html.length, `${here}: a frame with content`).toBeGreaterThan(200);
              } else if (view === def) expect(view.lead, `${here}: an empty answer says so in the engine's words`).toBe(rows.notice);
              const ranked = view.blocks.flatMap((b) => (b.k === 'ranked' ? b.rows : b.k === 'groups' ? b.groups.flatMap((g) => g.rows) : []));
              // a part with nothing in it is a "None in this data." row (text in the name column): the default view is then the small table, which says so
              const tableRows = view.blocks.reduce((n, b) => n + (b.k === 'table' ? b.rows.length : 0), 0);
              if (rows.rows.length > 0) expect(ranked.length + tableRows, `${here}: a list of names, or a table that says what is empty`).toBeGreaterThan(0);
              for (const r of ranked) {
                const g = nodes.get(r.id);
                expect(g, `${here}: ${r.id} is on the page graph`).toBeDefined();
                expect(r.name, `${here}: ${r.id} is named as the graph names it`).toBe(g!.text);
                if (g!.text === 'Protected person') expect(html, `${here}: a protected person has no detail`).not.toContain(g!.sub ?? '\u0000');
                expect(rows.rows.some((row) => Object.values(row).some((c) => typeof c === 'object' && 'id' in c && c.id === r.id)), `${here}: ${r.id} is a row of the result`).toBe(true);
                if (r.lit) expect(r.lit.nodes, `${here}: row ${r.id} lights its own node`).toContain(r.id);
              }
              if (rows.rows.length > 0 && view === def) expect(view.lead, `${here}: the lead names the node asked about`).toContain(node.text);
            }
          } catch (e) {
            failures.push(`${here}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
          }
        }
      }
      expect(failures.length, `${failures.length} failing, first 5:\n${failures.slice(0, 5).join('\n')}`).toBe(0);
    }, 300_000);
  });
});
