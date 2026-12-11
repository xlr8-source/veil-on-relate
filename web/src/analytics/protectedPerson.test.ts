// PROTECTED-PERSON (Orbit ruling S3; OWNER-998B: the 800-node demo keeps 36 of the full world's 45): all 36 protected persons of the demo world read "Protected person" on every surface and carry no
// part of a name: no first name, no initial, no nationality, no residence. The name source is one place, the demo world's own Person rows
// (src/ubograph/fixtures/world.py: a protected person is built with display "Protected person" and no other field), which the graph build
// (web/scripts/build-data.mjs) reads by display only. This test holds the committed files and each surface that reads them: the AI tool
// payload (renderForModel, the only text that goes to the model: its node triples, its flattened row cells and its chain cards), the page
// engine's answers, find_anyone, the dossier, the Explore hover tooltip and pinned card (rendered), the label the graph draws (nodeAttrs),
// and the Relate tab store. A surface that names a protected person any other way fails here.
// Coverage note (PROTECTED-PERSON-2 SHOULD-4): the AI tools run here on the page engine only, the engine the site door uses. The relate_tab
// and relate_local engines (relate/engine.ts) are held at the data level only (the store rows below), not through their own answers.
// path_between takes two companies, and in the demo world no company-to-company chain passes through a protected person (each has one
// link), so the chain render path is held by a direct chain card built from the graph (the last AI case), not by a live path_between call.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { NodeChip } from '../contracts/ui';
import { renderForModel } from '../agent/render';
import { runTool, type ToolRun } from '../agent/tools';
import uiText from '../../../contracts/ui_text.json';
import { loadFacts, loadGraph } from '../data/files';
import { NodeCard, cardLines } from '../graph/NodeCard';
import { nodeKinds, type NodeKind } from '../graph/kinds';
import { shortForms } from '../graph/labels';
import { indexGraph } from '../graph/logic';
import { G } from '../graph/strings';
import { FALLBACK_THEME } from '../graph/theme';
import { NO_HOVER, nodeAttrs } from '../graph/visuals';
import { textOf } from '../pages/testkit';
import type { RelateResult } from '../relate/engine';
import { chainCard, createPageEngine } from '../relate/pageEngine';
import { WEB } from '../testing/contracts';
import { buildDossier } from './dossier';
import { makeWorld } from './world';
import type { Facts, World } from './types';

const LABEL = 'Protected person';
const DATA = join(WEB, 'public', 'data', 'demo');
/** The keys an object may name a node by. An object with a protected id must carry one of them, or be an allowed id-only shape. */
const NAME_KEYS = ['text', 'name', 'display', 'title'] as const;
const KIND_WORDS = new Set(['Person', 'Company', 'Entity']);
/** Objects with a protected id that carry no name by design, by their exact key set. Today none: every such object is a chip. */
const ID_ONLY_SHAPES: readonly string[] = [];

let graph: GraphData;
let facts: Facts;
let world: World;
let PROT: string[];
let PROT_SET: Set<string>;
/** Every company a protected person holds a link to, in graph order. */
let companies: string[];
/** The vocabulary of what a named person shows: every first name and every nationality and residence word of the unprotected persons. */
let nameWords: Set<string>;
let placeWords: Set<string>;

beforeAll(async () => {
  [graph, facts] = await Promise.all([loadGraph('demo'), loadFacts('demo')]);
  world = makeWorld({ graph, facts, runs: null });
  PROT = Object.entries(facts.persons).filter(([, f]) => f.protected === 1).map(([id]) => id);
  PROT_SET = new Set(PROT);
  companies = [...new Set(graph.edges.filter((e) => PROT_SET.has(e.src)).map((e) => e.dst))];
  nameWords = new Set();
  placeWords = new Set();
  for (const n of graph.nodes) {
    if (n.label !== 'Person' || PROT_SET.has(n.id)) continue;
    nameWords.add(n.text.split(' ')[0]!);
    for (const w of (n.sub ?? '').split(/,? lives in /)) if (w !== '') placeWords.add(w);
  }
});

type Slot = { id: string; name: unknown; sub: unknown };
/** The AI-T2f link record the model reads: both ends by id and name, the filed band and the one fixed sentence (agent/render.ts LinkT). */
type LinkRec = { holder_id: unknown; holder_name: unknown; held_id: unknown; held_name: unknown; band: unknown; says: unknown };

const isLinkRec = (o: Record<string, unknown>): boolean => 'holder_id' in o && 'held_id' in o && 'says' in o;

/** Every link record under `x` with a protected holder or held end. */
function protectedLinksOf(x: unknown, out: LinkRec[] = []): LinkRec[] {
  if (Array.isArray(x)) for (const v of x) protectedLinksOf(v, out);
  else if (x !== null && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    if (isLinkRec(o) && [o['holder_id'], o['held_id']].some((id) => typeof id === 'string' && PROT_SET.has(id))) out.push(o as LinkRec);
    for (const v of Object.values(o)) protectedLinksOf(v, out);
  }
  return out;
}

/**
 * Every name shown for a protected person under `x`: each name key of an object with a protected id (a non-kind `label` counts as a name),
 * the name of every [id, label, name] triple, and the holder_name or held_name of a link record whose holder_id or held_id is protected
 * (AI-T2g, review MUST-1: the record's own id is the link's r: id, so it was never a slot). An object with a protected id and no name key
 * is a slot that fails, unless its key set is an allowed id-only shape.
 */
function slotsOf(x: unknown, out: Slot[] = []): Slot[] {
  if (Array.isArray(x)) {
    if (typeof x[0] === 'string' && PROT_SET.has(x[0]) && x.length === 3) out.push({ id: x[0], name: x[2], sub: null });
    for (const v of x) slotsOf(v, out);
  } else if (x !== null && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    if (isLinkRec(o)) {
      for (const end of ['holder', 'held'] as const) {
        const id = o[`${end}_id`];
        if (typeof id === 'string' && PROT_SET.has(id)) out.push({ id, name: o[`${end}_name`], sub: null });
      }
    }
    if (typeof o['id'] === 'string' && PROT_SET.has(o['id'])) {
      const id = o['id'];
      const names: unknown[] = NAME_KEYS.filter((k) => k in o).map((k) => o[k]);
      if (typeof o['label'] === 'string' && !KIND_WORDS.has(o['label'])) names.push(o['label']);
      const shape = Object.keys(o).sort().join(',');
      if (names.length === 0 && !ID_ONLY_SHAPES.includes(shape)) out.push({ id, name: `(no name key: ${shape})`, sub: o['sub'] ?? null });
      for (const name of names) out.push({ id, name, sub: o['sub'] ?? null });
    }
    for (const v of Object.values(o)) slotsOf(v, out);
  }
  return out;
}

/**
 * A protected person shown in `payload` shows the placeholder and nothing else; returns how many times one was shown. A link record with a
 * protected end also has its says sentence checked whole: exactly the fixed form, so nothing rides along in it.
 */
function expectMasked(payload: unknown, where: string): number {
  const slots = slotsOf(payload);
  for (const s of slots) {
    expect(s.name, `${where}: ${s.id}`).toBe(LABEL);
    expect(s.sub, `${where}: ${s.id} sub`).toBeNull();
  }
  for (const l of protectedLinksOf(payload)) {
    expect(l.says, `${where}: says of a link with a protected end`).toBe(`${String(l.holder_name)} holds ${String(l.band)} of ${String(l.held_name)}`);
  }
  return slots.length;
}

/** The JSON a payload text holds: a tool_result's <untrusted_data> wrapper is taken off. */
const jsonOf = (text: string): unknown => JSON.parse(text.startsWith('<untrusted_data') ? text.slice(text.indexOf('\n') + 1, text.lastIndexOf('\n')) : text);
/** A string as it reads in JSON text, plain and as agent/render.ts escapes it (<, >, &, line separators and bidi marks as \uXXXX). */
const asJson = (s: string): string[] => {
  const plain = JSON.stringify(s);
  return [plain, plain.replace(/[<>&\u2028\u2029\p{Bidi_Control}]/gu, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)];
};
/**
 * Every owners_of `control` sentence under `x` (AI-T2h: the engine's one fixed sentence the model copies), and every suggest_companies
 * `reason` that is that sentence (AI-REACH S2: the same sentence with a full stop, so it is held to the same whole-sentence check).
 */
function controlsOf(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) for (const v of x) controlsOf(v, out);
  else if (x !== null && typeof x === 'object') {
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
      if (k === 'control' && typeof v === 'string') out.push(v);
      else if (k === 'reason' && typeof v === 'string' && v.includes(' holds control of ')) out.push(v);
      else controlsOf(v, out);
    }
  }
  return out;
}
/** The bases a control sentence may name (relate/pageEngine.ts controlBasis), and the one sentence with no holder. */
const BASES = ['25-50% of shares, plus the right to appoint most directors', '50-75% of shares, plus the right to appoint most directors',
  '75% or more of shares, plus the right to appoint most directors', 'more than 25% of shares, plus the right to appoint most directors',
  'more than 50 and under 75 percent of shares', '75 percent or more of shares', 'the right to appoint most directors'];
const NO_CONTROL = 'No single person or company holds control in this data.';

/**
 * In JSON text the placeholder is always a whole string: nothing before it or after it in the same string (no surname, no nationality).
 * Two fixed sentences may start with it, and each is checked whole HERE before it is cut out, so this guard holds on its own at any call
 * site (AI-T2h, re-check N3: it used to cut any "says":"Protected person holds ..." and trust expectMasked to have checked it first):
 * a link record's says, exactly "<holder_name> holds <band> of <held_name>", and an owners_of control sentence, exactly "<holder> holds
 * control of <company> through <basis>" (joined by "; ") with the holder the placeholder alone. Only the exact checked strings are cut.
 */
function expectPlaceholderAlone(json: string, where: string): void {
  let payload: unknown = null;
  try { payload = jsonOf(json); } catch { /* not JSON: nothing is cut */ }
  const whole: string[] = [];
  for (const l of protectedLinksOf(payload)) {
    const says = `${String(l.holder_name)} holds ${String(l.band)} of ${String(l.held_name)}`;
    expect(l.says, `${where}: says of a link with a protected end, whole`).toBe(says);
    whole.push(says);
  }
  for (const full of controlsOf(payload)) {
    if (!full.includes(LABEL)) continue;
    const c = full.replace(/\.$/, ''); // a suggest_companies reason ends with a full stop the control sentence has not
    for (const part of c.split('; ')) {
      const m = /^(.+) holds control of (.+) through (.+)$/.exec(part);
      expect(m, `${where}: control sentence "${part}", whole`).not.toBeNull();
      expect(m![1] === LABEL || !m![1]!.includes(LABEL), `${where}: control holder "${m![1]}"`).toBe(true);
      expect(m![2], `${where}: control company`).not.toContain(LABEL);
      expect(BASES, `${where}: control basis "${m![3]}"`).toContain(m![3]);
    }
    expect(c, where).not.toBe(NO_CONTROL);
    whole.push(full);
  }
  let rest = json;
  for (const w of whole) for (const j of asJson(w)) rest = rest.split(j).join('""');
  expect(rest, `${where}: something attached to the placeholder`).not.toMatch(/Protected person[^"]|[^"]Protected person/);
}

/** No unprotected person's first name followed by an initial, and no nationality or residence word, anywhere in the text. */
function expectNoNameShape(text: string, where: string): void {
  for (const w of nameWords) expect(text, `${where}: first name ${w}`).not.toMatch(new RegExp(`\\b${w} [A-Z]\\.`));
  expect(text, `${where}: nationality or residence`).not.toMatch(/lives in/);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type ModelItem = { nodes: [string, string | null, string | null][]; links: unknown[]; layers: number; row?: Record<string, string | number> };

/**
 * Each AI-payload item that holds a protected person: its row's who cell is exactly the placeholder, and no cell of that row holds a place
 * word (a nationality or residence of the world) or a name shape. Returns how many such rows there were.
 */
function expectProtectedRowsMasked(items: ModelItem[], where: string): number {
  let rows = 0;
  for (const item of items) {
    const prot = item.nodes.map((n) => n[0]).filter((id) => PROT_SET.has(id));
    if (prot.length === 0 || !item.row) continue;
    rows += 1;
    expect(item.row['who'] ?? LABEL, `${where}: who cell of ${prot.join(' ')}`).toBe(LABEL);
    for (const [k, v] of Object.entries(item.row)) {
      if (typeof v !== 'string') continue;
      for (const p of placeWords) expect(v, `${where}: ${k} cell of ${prot.join(' ')} holds the place word ${p}`).not.toMatch(new RegExp(`\\b${escapeRe(p)}\\b`));
      expectNoNameShape(v, `${where}: ${k} cell of ${prot.join(' ')}`);
    }
  }
  return rows;
}

/** The JSON inside a renderForModel tool_result. */
const payloadOf = (text: string) => JSON.parse(text.slice(text.indexOf('\n') + 1, text.lastIndexOf('\n</untrusted_data>'))) as { ok: boolean; items: ModelItem[] };

describe('the committed demo world: 36 protected persons, no part of a name in any file', () => {
  it('36 persons are protected, every one a Person node with the placeholder and nothing else', () => {
    expect(PROT).toHaveLength(36);  // OWNER-998B: the 800-node cut (was 45)
    for (const id of PROT) {
      const n = graph.nodes.find((x) => x.id === id)!;
      expect(n, id).toEqual({ id, label: 'Person', text: LABEL, sub: null, badge: null });
    }
  });

  it('the protected persons are the only Person nodes that read "Protected person", and no other node does', () => {
    const shown = graph.nodes.filter((n) => n.text === LABEL).map((n) => n.id).sort();
    expect(shown).toEqual([...PROT].sort());
  });

  it('the snapshot rows and the Relate tab store carry the same: display and kind, no nationality value, no residence value, no name field', () => {
    const snap = readFileSync(join(WEB, '..', 'snapshots', 'demo', 'nodes', 'Person.jsonl'), 'utf-8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
    const pack = (JSON.parse(readFileSync(join(DATA, 'tab-store.json'), 'utf-8')) as { pack: { path: string } }).pack.path;
    const store = gunzipSync(readFileSync(join(DATA, pack))).toString('utf-8').split('\n').filter(Boolean)
      .map((l) => JSON.parse(l) as [string, Record<string, unknown>]).filter(([label]) => label === 'Person').map(([, row]) => row);
    for (const [name, rows] of [['snapshot', snap], ['store', store]] as const) {
      const prot = rows.filter((r) => PROT_SET.has(r['id'] as string));
      expect(prot, name).toHaveLength(36);  // OWNER-998B: the 800-node cut (was 45)
      for (const r of prot) {
        expect(r['display'], `${name} ${String(r['id'])}`).toBe(LABEL);
        expect(r['kind']).toBe('protected');
        // the pack writes a key a row lacks as null (owner call on #624: the tab keeps both Person fields), so the two keys may be present but hold no value
        const extra = Object.keys(r).filter((k) => !['id', 'display', 'kind', 'not_ranked'].includes(k));
        expect(extra.filter((k) => !['nationality', 'country_of_residence'].includes(k)), `${name} ${String(r['id'])} fields`).toEqual([]);
        expect(extra.filter((k) => r[k] !== null), `${name} ${String(r['id'])} values`).toEqual([]);
      }
    }
  });

  it('no other data file of the build names a protected person but the graph and the facts', () => {
    for (const f of ['insights.json', 'runs.json', 'meta.json', 'tab-store.json']) {
      const text = readFileSync(join(DATA, f), 'utf-8');
      for (const id of PROT) expect(text.includes(`"${id}"`), `${f} ${id}`).toBe(false);
    }
  });
});

describe('the AI path: the tool payload the model reads', () => {
  it('owners_of, cycles_of, outside_uk and group_of succeed and name every protected person by the placeholder only, in triples and row cells', async () => {
    const engine = createPageEngine(graph);
    let shown = 0;
    let rows = 0;
    let controls = 0;
    const seen = new Set<string>();
    for (const c of companies) {
      const calls: [string, Record<string, string | number>][] = [
        ['owners_of', { id: c, max_depth: 8 }], ['cycles_of', { id: c }], ['outside_uk', { id: c }], ['group_of', { id: c }],
      ];
      for (const [tool, input] of calls) {
        const run = await runTool(engine, tool, input);
        expect(run.ok, `${tool} ${c}: ${JSON.stringify(run.error)}`).toBe(true);
        const text = renderForModel(run);
        const json = payloadOf(text);
        expect(json.ok, `${tool} ${c} payload ok`).toBe(true);
        const n = expectMasked(json, `${tool} ${c}`);
        shown += n;
        if (n > 0) for (const s of slotsOf(json)) seen.add(s.id);
        rows += expectProtectedRowsMasked(json.items, `${tool} ${c}`);
        controls += controlsOf(json).filter((x) => x.includes(LABEL)).length;
        expectPlaceholderAlone(text, `${tool} ${c}`);
        expectNoNameShape(text, `${tool} ${c}`);
      }
    }
    expect(shown).toBeGreaterThanOrEqual(39);
    expect(seen.size).toBe(36);  // owners_of names every one of the 36, as the review counted  // OWNER-998B: the 800-node cut (was 45)
    expect(rows).toBeGreaterThanOrEqual(34);  // 34 owners rows; every protected person is seen (line above)  // OWNER-998B: the 800-node cut (was 45)
    expect(controls).toBe(23);  // OWNER-998B: was 29 on the 45 protected persons of the full world. AI-T2h: the owners_of control sentences that name a protected holder, each checked whole
  });

  it('a chain card that holds a protected person (the chainItem path) gives the model only the placeholder in its node triple', async () => {
    const engine = createPageEngine(graph);
    const index = indexGraph(graph);
    const base = await runTool(engine, 'owners_of', { id: companies[0]!, max_depth: 8 });
    expect(base.ok).toBe(true);
    const res = base.result as RelateResult;
    const seen = new Set<string>();
    for (const id of PROT) {
      const e = graph.edges.find((x) => x.src === id)!;
      const card = chainCard('c0', 'path', { top: id, nodes: [id, e.dst], edges: [e.id], layers: 1, eff: null }, 'path', index);
      const run: ToolRun = { name: 'path_between', ok: true, error: null, result: { ...res, ui: { ...res.ui, components: [card] } } };
      const text = renderForModel(run);
      const json = payloadOf(text);
      expect(json.items, id).toHaveLength(1);
      expect(json.items[0]!.nodes[0], id).toEqual([id, 'Person', LABEL]);
      expect(expectMasked(json, `chain ${id}`), id).toBe(2);  // the node triple and the link record's holder (AI-T2f)
      for (const s of slotsOf(json)) seen.add(s.id);
      expectPlaceholderAlone(text, `chain ${id}`);
      expectNoNameShape(text, `chain ${id}`);
    }
    expect(seen.size).toBe(36);  // OWNER-998B: the 800-node cut (was 45)
  });

  it('find_anyone never returns a protected person by any name', async () => {
    const engine = createPageEngine(graph);
    const placeholderQueries = [LABEL, 'protected', 'person'];
    for (const q of [...placeholderQueries, ...[...nameWords].slice(0, 20)]) {
      const run = await runTool(engine, 'find_anyone', { q, k: 10 });
      expect(run.ok, q).toBe(true);
      const text = renderForModel(run);
      const payload = payloadOf(text);
      expect(slotsOf(run), q).toEqual([]);
      expect(slotsOf(payload), q).toEqual([]);
      expect(text, q).not.toContain(LABEL);
      if (placeholderQueries.includes(q)) {
        // The fixed scope sentence uses "person" as a node kind.
        const resultText = JSON.stringify({ ...payload, scope: undefined });
        expect(resultText, q).not.toMatch(/\b(?:protected|person)\b/i);
      }
    }
  });
});

describe('AI-REACH S2 (review carry 3): every whole-graph tool and the new tools hold only the placeholder', () => {
  /** The model's text of one tool call on the page engine, checked whole: masked slots, the placeholder alone, no name shape. Returns the slots seen. */
  async function sweep(engine: ReturnType<typeof createPageEngine>, tool: string, input: Record<string, string | number>, where: string): Promise<Set<string>> {
    const run = await runTool(engine, tool, input);
    expect(run.ok, `${where}: ${JSON.stringify(run.error)}`).toBe(true);
    const text = renderForModel(run);
    const json = payloadOf(text);
    expectMasked(json, where);
    expectProtectedRowsMasked(json.items, where);
    expectPlaceholderAlone(text, where);
    // (no expectNoNameShape over the whole text here: an unprotected person is named by the graph on purpose, Zorvex Q. is the top owner.
    // A row that holds a protected person is held to it by expectProtectedRowsMasked above.)
    // the page's own table cards (what the answer card draws): every chip of a protected person is the placeholder with no sub text
    const chips = (x: unknown, out: { id: string; text: string; sub: unknown }[] = []): typeof out => {
      if (Array.isArray(x)) for (const v of x) chips(v, out);
      else if (x !== null && typeof x === 'object') {
        const o = x as Record<string, unknown>;
        if (typeof o['id'] === 'string' && typeof o['text'] === 'string' && 'label' in o) out.push({ id: o['id'], text: o['text'], sub: o['sub'] ?? null });
        for (const v of Object.values(o)) chips(v, out);
      }
      return out;
    };
    for (const c of chips((run.result as RelateResult).ui)) if (PROT_SET.has(c.id)) { expect(c.text, `${where} ui ${c.id}`).toBe(LABEL); expect(c.sub, `${where} ui ${c.id} sub`).toBeNull(); }
    return new Set(slotsOf(json).map((x) => x.id));
  }

  /** The demo's 36 protected persons put at the head of every list: each holds, and is an officer of, a different number of companies. */
  function protectedWorld(): GraphData {
    const people = PROT.map((id) => graph.nodes.find((n) => n.id === id)!);
    const cos = Array.from({ length: 50 }, (_, i): GraphData['nodes'][number] => ({ id: `c:PX${i}`, label: 'Company', text: `Held ${i} Ltd`, sub: `PX${i}`, badge: null }));
    const B = (uiText as unknown as { bands: Record<string, string> }).bands;
    const edges: GraphData['edges'] = [];
    people.forEach((p, i) => {
      for (let j = 0; j <= i; j++) edges.push({ id: `r:PX${i}-${j}`, type: 'CONTROLS', src: p.id, dst: `c:PX${j}`, lo: 2501, hi: 5000, text: `${B['25_50']}; ${B.appoints_directors}` });
      for (let j = 0; j <= i; j++) edges.push({ id: `o:PX${i}-${j}`, type: 'OFFICER_OF', src: p.id, dst: `c:PX${j + 1}`, lo: null, hi: null, text: null });
    });
    return { nodes: [...people, ...cos], edges, layout: {} };
  }

  it('top_owners, top_officers, held_outside_uk, loops_anywhere, suggest_companies and dataset_stats at their largest k, and find_anyone for the placeholder and name parts', async () => {
    for (const [tool, input] of [['top_owners', { k: 100 }], ['top_officers', { k: 100 }], ['held_outside_uk', { n: 50 }], ['loops_anywhere', { n: 20 }], ['suggest_companies', { k: 10 }], ['dataset_stats', {}]] as const) {
      await sweep(createPageEngine(graph), tool, input, `demo ${tool}`);
    }
    // the demo's own lists reach no protected person at these k, so the same tools run on a world that puts all 36 at the head of the lists
    const world = protectedWorld();
    const seen = new Set<string>();
    for (const [tool, input] of [['top_owners', { k: 100 }], ['top_officers', { k: 100 }], ['suggest_companies', { k: 10 }], ['dataset_stats', {}]] as const) {
      for (const id of await sweep(createPageEngine(world), tool, input, `world ${tool}`)) seen.add(id);
    }
    expect(seen.size).toBeGreaterThanOrEqual(36);   // the render cut keeps the first rows, so most of the 36 are in the text  // OWNER-998B: the 800-node cut (was 40)
    const engine = createPageEngine(graph);
    for (const q of [LABEL, 'protected', 'person', 'Protected person', ...[...nameWords].slice(0, 15)]) {
      const run = await runTool(engine, 'find_anyone', { q, k: 10 });
      expect(run.ok, q).toBe(true);
      const text = renderForModel(run);
      expect(text, q).not.toContain(LABEL);
      for (const s of slotsOf(payloadOf(text))) expect(PROT_SET.has(s.id), `${q}: ${s.id}`).toBe(false);
      expect(run.suggest ?? [], q).toEqual(expect.not.arrayContaining([expect.arrayContaining([LABEL])]));
    }
  });

  it('neighbours_of for each of the 36 protected persons, and for every company one of them holds or is an officer of: only the placeholder, in every row', async () => {
    const engine = createPageEngine(graph);
    const seen = new Set<string>();
    for (const id of PROT) for (const s of await sweep(engine, 'neighbours_of', { id, k: 50 }, `neighbours_of ${id}`)) seen.add(s);
    const links = graph.edges.filter((e) => PROT_SET.has(e.src) || PROT_SET.has(e.dst));
    const near = [...new Set(links.flatMap((e) => [e.src, e.dst]).filter((x) => !PROT_SET.has(x)))].slice(0, 150);
    for (const id of near) for (const s of await sweep(engine, 'neighbours_of', { id, k: 50 }, `neighbours_of ${id}`)) seen.add(s);
    expect(seen.size).toBe(36);  // OWNER-998B: the 800-node cut (was 45)
    // the demo's protected persons hold companies but are no officer anywhere: on the world where they are both, each link type is swept too
    const world = createPageEngine(protectedWorld());
    for (const id of PROT) await sweep(world, 'neighbours_of', { id, k: 50 }, `world neighbours_of ${id}`);
    for (const id of ['c:PX0', 'c:PX1', 'c:PX20']) await sweep(world, 'neighbours_of', { id, k: 50 }, `world neighbours_of ${id}`);
  });

  it('a suggest_companies board reason with a protected holder is the control sentence with a full stop, the placeholder alone as its holder', async () => {
    const B = (uiText as unknown as { bands: Record<string, string> }).bands;
    const holder = graph.edges.find((e) => PROT_SET.has(e.src) && e.type === 'CONTROLS')!;
    const fx: GraphData = {
      nodes: [graph.nodes.find((n) => n.id === holder.src)!, { id: 'c:BX1', label: 'Company', text: 'Board Ltd', sub: 'BX1', badge: null }],
      edges: [{ ...holder, dst: 'c:BX1', lo: 2501, hi: 5000, text: `${B['25_50']}; ${B.appoints_directors}` }], layout: {},
    };
    const engine = createPageEngine(fx);
    const run = await runTool(engine, 'suggest_companies', { k: 5 });
    const json = payloadOf(renderForModel(run)) as unknown as { items: { row: { reason: string } }[] };
    expect(json.items[0]!.row.reason).toBe(`${LABEL} holds control of Board Ltd through 25-50% of shares, plus the right to appoint most directors.`);
    expect(controlsOf(json)).toHaveLength(1);
    expectPlaceholderAlone(renderForModel(run), 'board reason');
    // a name next to the placeholder in that reason is caught
    const taint = renderForModel(run).replace('Protected person holds', 'Protected person (Okafor) holds');
    expect(() => expectPlaceholderAlone(taint, 'taint')).toThrow();
  });
});

describe('the page: engine answers, dossier, Explore hover tooltip and pinned card, the drawn label', () => {
  it('the page engine answers (the Relate page and the landing run) hold only the placeholder, for every template', async () => {
    const engine = createPageEngine(graph);
    for (const c of companies) {
      for (const [t, args] of [['owners', { company: c, n: 8 }], ['loops', { company: c }], ['outside', { company: c }], ['group', { company: c }]] as const) {
        const res = await engine.run(t, args);
        expectMasked(res.ui, `${t} ${c}`);
        const json = JSON.stringify(res.ui);
        expectPlaceholderAlone(json, `${t} ${c}`);
        expectNoNameShape(json, `${t} ${c}`);
      }
    }
  });

  it('the dossier of every company a protected person holds shows the placeholder, no node and no name part, and names them somewhere', () => {
    let shown = 0;
    for (const c of companies) {
      const r = buildDossier(world, c.slice(2));
      expect(r.ok, c).toBe(true);
      if (!r.ok) continue;
      const text = JSON.stringify(r.dossier);
      shown += expectMasked(r.dossier, `dossier ${c}`);
      expectPlaceholderAlone(text, `dossier ${c}`);
      expectNoNameShape(text, `dossier ${c}`);
    }
    expect(shown).toBeGreaterThanOrEqual(39);
  });

  it('every protected person is a person by the kind path the cards and the renderer read, never a company or a holding', () => {
    const kinds = nodeKinds(graph);
    expect(PROT).toHaveLength(36);  // OWNER-998B: the 800-node cut (was 45)
    for (const id of PROT) expect(kinds.get(id), id).toBe('person');
  });

  it('the Explore hover tooltip and the pinned card for each of the 36, rendered, read the placeholder with no nationality or residence line', () => {
    const kinds = nodeKinds(graph);
    const html = (node: NodeChip, variant: 'hover' | 'pinned', kind?: NodeKind) => renderToString(h(NodeCard, { node, kind, variant, controllers: null, anchorOf: () => null }));
    for (const id of PROT) {
      const n = graph.nodes.find((x) => x.id === id)!;
      const kind = kinds.get(id);
      // the tooltip through the real kind path (LABELS-3 kind API) and with no kind (the default kindFromLabel): the same one line
      expect(textOf(html(n, 'hover', kind)), `${id} tooltip`).toBe('Protected person, person');
      expect(textOf(html(n, 'hover')), `${id} tooltip, no kind`).toBe('Protected person, person');
      expect(textOf(html(n, 'hover', kind)), `${id} tooltip`).toBe(G.popover(LABEL, 'person'));
      const lines = cardLines(n, null);
      expect(lines, id).toEqual({ kind: 'Person', title: LABEL, rows: [] });
      expect(cardLines(n, null, 'person'), `${id} with the kind`).toEqual({ kind: 'Person', title: LABEL, rows: [] });
      const pinned = html(n, 'pinned', kind);
      expect(pinned, `${id} card name`).toContain(`aria-label="${G.cardName(LABEL)}"`);
      expect(pinned, `${id} card name`).toContain('aria-label="Details of Protected person"');
      expect(textOf(pinned), `${id} card text`).toBe('Person Protected person');
      expect(textOf(html(n, 'pinned')), `${id} card text, no kind`).toBe('Person Protected person');
    }
  });

  it('the label the graph draws (nodeAttrs) is the placeholder for each of the 36, plain, lit or hovered, at rest and in the 1k regime, and the index every view reads says so', () => {
    for (const opts of [{ kind: 'person' as const }, { hoverDim: 'none' as const, kind: 'person' as const }]) {
      for (const id of PROT) {
        const chip = world.index.nodes.get(id)!;
        expect(chip.text, id).toBe(LABEL);
        expect(chip.sub, id).toBeNull();
        const plain = nodeAttrs(chip, 1, { mark: 'normal', glow: null }, NO_HOVER, id, FALLBACK_THEME, opts);
        const lit = nodeAttrs(chip, 1, { mark: 'lit', glow: 0 }, NO_HOVER, id, FALLBACK_THEME, opts);
        const hover = { node: id, near: new Set<string>(), nearEdges: new Set<string>() };
        const hovered = nodeAttrs(chip, 1, { mark: 'normal', glow: null }, hover, id, FALLBACK_THEME, opts);
        expect(plain.label, `${id} plain`).toBe(LABEL);
        expect(lit.label, `${id} lit`).toBe(LABEL);
        expect(hovered.label, `${id} hovered`).toBe(LABEL);
        expect(plain.labelVisibility, `${id} plain visibility`).toBe('auto');
        expect(lit.labelVisibility, `${id} lit visibility`).toBe('auto'); // OWNER-981: lighting never forces a name (the placeholder included)
        expect(hovered.labelVisibility, `${id} hovered visibility`).toBe('visible');
      }
    }
  });

  it('the cut label the renderer draws past the zoom threshold (a cut of the chip text) is a prefix of the placeholder and nothing else', () => {
    const forms = shortForms(LABEL);
    expect(forms).toEqual(['Protected person', 'Protected pe\u2026', 'Protecte\u2026', 'Prote\u2026', 'Pro\u2026']);
    for (const f of forms) {
      expectNoNameShape(f, `cut ${f}`);
      expect(f.replace(/\u2026$/, ''), `cut ${f}`).toBe(LABEL.slice(0, f.replace(/\u2026$/, '').length));
    }
  });
});

describe('the gate that keeps it so', () => {
  it('this test sees a name if one is there: a tainted chip is caught by every check above', () => {
    const tainted = { id: PROT[0]!, label: 'Person', text: 'Wanda F.', sub: 'Spanish, lives in Spain', badge: null };
    expect(() => expectMasked({ node: tainted }, 'taint')).toThrow();
    expect(() => expectMasked([PROT[0]!, 'Person', 'Wanda F.'], 'taint')).toThrow();
    expect(() => expectNoNameShape('owner Ostrel B., lives in Spain', 'taint')).toThrow();
  });

  it('an object with a protected id and another name key, or no name key at all, is caught', () => {
    expect(() => expectMasked({ id: PROT[0]!, name: 'Zed Q.' }, 'taint')).toThrow();
    expect(() => expectMasked({ id: PROT[0]!, display: 'Zed Q.' }, 'taint')).toThrow();
    expect(() => expectMasked({ id: PROT[0]!, label: 'Person' }, 'taint')).toThrow();
    expect(expectMasked({ id: PROT[0]!, label: 'Person', text: LABEL, sub: null }, 'clean')).toBe(1);
  });

  it('a link record (AI-T2f) with a protected holder or held end is a slot by its name, and its says sentence is checked whole', () => {
    const rec = (o: Record<string, string | null> = {}) => ({
      id: 'r:1', holder_id: PROT[0]!, holder_name: LABEL, held_id: 'c:X1', held_name: 'X Ltd', band: '75 percent or more',
      says: `${LABEL} holds 75 percent or more of X Ltd`, ...o,
    });
    expect(expectMasked({ links: [rec()] }, 'clean')).toBe(1);
    expectPlaceholderAlone(JSON.stringify({ links: [rec()] }), 'clean');
    // the review's plant P2: a name-shaped leak in holder_name (and so in says), no placeholder left anywhere
    expect(() => expectMasked({ links: [rec({ holder_name: 'Zed Q.', says: 'Zed Q. holds 75 percent or more of X Ltd' })] }, 'taint')).toThrow();
    // the review's plant P1: a surname attached in says only
    const okafor = rec({ says: `${LABEL} (Okafor) holds 75 percent or more of X Ltd` });
    expect(() => expectMasked({ links: [okafor] }, 'taint')).toThrow();
    expect(() => expectPlaceholderAlone(JSON.stringify({ links: [okafor] }), 'taint')).toThrow();
    // a protected held end is a slot too
    expect(() => expectMasked({ links: [rec({ holder_id: 'c:Y1', holder_name: 'Y Ltd', held_id: PROT[0]!, held_name: 'Zed Q.', says: 'Y Ltd holds 75 percent or more of Zed Q.' })] }, 'taint')).toThrow();
    // AI-T2h (re-check N3): expectPlaceholderAlone checks a says sentence whole on its own, so a leak at the END of says (the re-check's P2)
    // is caught even at a call site that never runs expectMasked
    expect(() => expectPlaceholderAlone(JSON.stringify({ links: [rec({ says: `${LABEL} holds 75 percent or more of X Ltd (Okafor)` })] }), 'taint')).toThrow();
    expect(() => expectPlaceholderAlone(`<untrusted_data tool="owners_of">\n${JSON.stringify({ links: [rec({ says: `${LABEL} holds 75 percent or more of X Ltd, Spanish` })] })}\n</untrusted_data>`, 'taint')).toThrow();
  });

  it('an owners_of control sentence (AI-T2h) with the placeholder is checked whole: the holder is the placeholder alone, the basis a fixed one', () => {
    const doc = (control: string) => `<untrusted_data tool="owners_of">\n${JSON.stringify({ control, items: [] })}\n</untrusted_data>`;
    expectPlaceholderAlone(doc(`${LABEL} holds control of X Ltd through 75 percent or more of shares`), 'clean');
    expectPlaceholderAlone(doc(`Y Ltd holds control of X Ltd through the right to appoint most directors; ${LABEL} holds control of X Ltd through 75 percent or more of shares`), 'clean');
    expectPlaceholderAlone(doc(NO_CONTROL), 'clean');
    expect(() => expectPlaceholderAlone(doc(`${LABEL} (Okafor) holds control of X Ltd through 75 percent or more of shares`), 'taint')).toThrow();
    expect(() => expectPlaceholderAlone(doc(`${LABEL} holds control of X Ltd through 75 percent or more of shares, Spanish`), 'taint')).toThrow();
    expect(() => expectPlaceholderAlone(doc(`${LABEL} holds control of X Ltd`), 'taint')).toThrow();
  });

  it('a row cell with a surname or a nationality next to the placeholder, or a name in its place, is caught', () => {
    expect(() => expectPlaceholderAlone('{"who":"Protected person, Spanish"}', 'taint')).toThrow();
    expect(() => expectPlaceholderAlone('{"who":"Protected person (Okafor)"}', 'taint')).toThrow();
    expect(() => expectPlaceholderAlone('{"who":"Okafor Protected person"}', 'taint')).toThrow();
    expectPlaceholderAlone('{"who":"Protected person"}', 'clean');
    const item = (who: string, extra: Record<string, string> = {}): ModelItem => ({ nodes: [[PROT[0]!, 'Person', LABEL]], links: [], layers: 1, row: { who, ...extra } });
    expect(() => expectProtectedRowsMasked([item('Zed Q.')], 'taint')).toThrow();
    const place = [...placeWords][0]!;
    expect(() => expectProtectedRowsMasked([item(LABEL, { note: place })], 'taint')).toThrow();
    expect(expectProtectedRowsMasked([item(LABEL)], 'clean')).toBe(1);
  });
});
