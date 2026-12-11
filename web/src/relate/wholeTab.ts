// AI-BRAIN B1 RELATE-RUNS-ALL (reports/AI-BRAIN-DESIGN.md sec 5): the whole-graph questions of the AI run on Relate in the visitor's tab.
// Each question is a few FIXED texts (core/relate/exec.ts HELPER_TEXTS and the shipped analytics texts) through the fixed-text door; Relate
// picks the rows and this file only turns them into the inputs of wholeGraph.ts (a WholeSource), which shapes the answer with the very
// functions the page walkers use. wholeTab.equality.test.ts holds the two equal on the whole demo, row for row.
// The truth rules (R3b, tabEngine.ts), kept here:
//  - ranBy relate_tab and a time only when THIS call ran queries in the tab; the time is the sum of those queries' own engine ms. Nothing is
//    kept between calls, so no time is ever carried to a call that did not spend it.
//  - Relate not ready (starting past TAB_WAIT_MS, failed, or a store that is not the page's snapshot): the page walker answers, with page
//    words (ranBy page, no time), and the header is told once (giveUp). A refused argument and a node the graph does not hold are the page's
//    own words too, and ask nothing of Relate.
//  - a Relate error is the failure notice with ranBy relate_tab and ms null, never re-answered by the walkers; bad_params is the one
//    exception (the page answers). A cut answer (the row cap) is never shown as Relate's.
//  - find_anyone uses the Relate node projection when the search needs folding beyond Relate's toLower.
//  - Did-you-mean, Ltd/Limited forgiveness and the rank are the normaliser's (agent/find.ts, matchAnyone), never a Relate query.
import uiText from '../../../contracts/ui_text.json';
import type { Backend, GraphData } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import type { NodeChip } from '../contracts/ui';
import { RelateTabError, type FixedRef, type TabRuntime } from '../core/relate';
import { planFixed } from '../core/relate/fixed';
import { graphEdge, graphNode } from '../graph/chips.mjs';
import { projectedNodes } from '../graph/tabData';
import { indexGraph, type GraphIndex } from '../graph/logic';
import { sicSection } from '../insights/sectors';
import type { RanBy, RelateEngine, WholeId } from './engine';
import { controlSentence, noticePayload } from './pageEngine';
import { fold } from './search';
import { RESULT_TEXT } from './templates';
import {
  WHOLE_IDS, createWhole, factsOf, findableNodes, groupCountries, loopsFromRows, matchAnyone, neighboursOf, outsideFromRows, resolveWholeArgs, shapeNeighbours,
  suggestCompanies, type Holder, type NeighbourLink, type Spend, type WholeSource,
} from './wholeGraph';

/** The longest needle find_anyone takes (core/relate/fixed.ts HELPER_PARAMS: 1 to 120 characters). Longer folds use the node projection. */
const NEEDLE_MAX = 120;
/** The most node ids one fixed neighbour text takes (core/relate/fixed.ts IDS_MAX). */
const IDS_MAX = 300;
const PROTECTED = 'Protected person';

/** True when every name and company number folds (search.ts) to its plain lower case, so Relate's toLower + CONTAINS finds what the page finds. */
export function foldsPlainEverywhere(data: Pick<GraphData, 'nodes'>): boolean {
  return data.nodes.every((n) => n.text === PROTECTED || (fold(n.text) === n.text.toLowerCase() && (n.label !== 'Company' || n.sub === null || fold(n.sub) === n.sub.toLowerCase())));
}

type Row = JsonObject;
const num = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RelateTabError('engine_error', null, 'Relate returned a count that is not a number.');
  return v;
};
const str = (v: unknown): string => {
  if (typeof v !== 'string') throw new RelateTabError('engine_error', null, 'Relate returned an id that is not text.');
  return v;
};

type FixedRead = (ref: FixedRef, params: JsonObject) => Promise<{ rows: Row[]; truncated: boolean; ms: number }>;
type RelateDoor = Exclude<RanBy, 'page'>;

/** Both doors run the same fixed reads and shape their rows against the displayed graph. */
function relateSource(by: RelateDoor, fixed: FixedRead, index: GraphIndex, data: GraphData): WholeSource {
  const plainNames = foldsPlainEverywhere(data);
  let findable: ReturnType<typeof findableNodes> | null = null;
  const ask = async (ref: FixedRef, params: JsonObject, sp: Spend): Promise<Row[]> => {
    const r = await fixed(ref, params);
    if (r.truncated) throw new RelateTabError('too_large', 'too_large', "A cut answer is not shown as Relate's.");
    sp.ran = true;
    sp.ms += r.ms;
    return r.rows;
  };
  const helper = (id: Extract<FixedRef, { source: 'helper' }>['id']): FixedRef => ({ source: 'helper', id });
  const known = (id: string): string => {
    if (!index.nodes.has(id)) throw new RelateTabError('engine_error', null, 'Relate returned a node the page graph does not hold.');
    return id;
  };
  const counted = async (list: Extract<FixedRef, { source: 'helper' }>['id'], total: Extract<FixedRef, { source: 'helper' }>['id'], sp: Spend) => {
    const rows = await ask(helper(list), {}, sp);
    const t = await ask(helper(total), {}, sp);
    const top: Holder[] = rows.map((r) => ({ id: known(str(r.id)), held: num(r.k) }));
    return { top, total: t.length === 0 ? 0 : num(t[0]!.k) };
  };
  const loops = async (sp: Spend) => loopsFromRows(await ask({ source: 'analytics', id: 'cycles_all' }, {}, sp));
  const outside = async (sp: Spend) => outsideFromRows(index, await ask({ source: 'analytics', id: 'offshore_paths' }, {}, sp));
  return {
    by,
    async facts(sp) {
      const nodes = await ask(helper('counts_nodes'), {}, sp);
      const rels = await ask(helper('counts_rels'), {}, sp);
      const countries = await ask(helper('entity_countries'), {}, sp);
      const withLabel = (l: string) => nodes.filter((r) => Array.isArray(r.l) && r.l.includes(l)).reduce((a, r) => a + num(r.k), 0);
      const links = (t: string) => rels.filter((r) => r.t === t).reduce((a, r) => a + num(r.k), 0);
      const groups = groupCountries(countries.map((r): [string | null, number] => [typeof r.country === 'string' ? r.country : null, num(r.k)]));
      return { facts: factsOf({ companies: withLabel('Company'), people: withLabel('Person'), entities: withLabel('Entity'), control: links('CONTROLS'), officer: links('OFFICER_OF') }, groups.length), groups };
    },
    holders: (sp) => counted('top_holders', 'holder_total', sp),
    officers: (sp) => counted('officer_counts', 'officer_total', sp),
    loops,
    outside,
    async suggested(intent, sp) {
      const l = await loops(sp);
      const o = await outside(sp);
      const board = await ask(helper('board_right'), {}, sp);
      const deepest = await ask(helper('deepest_chain'), {}, sp);
      return suggestCompanies(index, l, o, { deepest: deepest.map((r) => ({ id: known(str(r.id)), n: num(r.n) })), board: board.map((r) => known(str(r.id))) }, intent);
    },
    async anyone(q, sp): Promise<NodeChip[]> {
      const needle = fold(q);
      if (!plainNames || !needle || needle.length > NEEDLE_MAX) {
        // Fallback: reads every graph_nodes row per call (accepted, F8); the rows carry nationality and residence, so Person chips get their subtitle.
        const nodes = projectedNodes(await ask(helper('graph_nodes'), {}, sp));
        return matchAnyone(findableNodes(indexGraph({ nodes, edges: [] })), q);
      }
      findable ??= findableNodes(index);
      const ids = new Set((await ask(helper('find_anyone'), { q: needle }, sp)).flatMap((r) => (typeof r.id === 'string' ? [r.id] : [])));
      return matchAnyone(findable.filter((f) => ids.has(f.node.id)), q); // rank, near order and the protected persons stay with the page
    },
    async profile(id, links, sp) {
      const [row] = await ask(helper('company_profile'), { id, links }, sp);
      if (!row) return null;
      const optionalText = (value: unknown) => typeof value === 'string' && value !== '' ? value : null;
      const texts = (value: unknown) => Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string') : [];
      const stakes: [string, string[]][] = [];
      if (Array.isArray(row.stakes)) for (const stake of row.stakes) {
        if (stake && typeof stake === 'object' && !Array.isArray(stake) && typeof stake.id === 'string') {
          stakes.push([stake.id, texts(stake.bands)]);
        }
      }
      const sic = texts(row.sic);
      const activityNames: Record<string, string> = uiText.insights.strip.sectors.names;
      const activity = [...new Set(sic.map((code) => activityNames[sicSection(code)]!))];
      return {
        status: optionalText(row.status), incorporated: optionalText(row.incorporated), accounts: optionalText(row.accounts),
        sic, activity, address_shared: optionalText(row.address_shared), stakes: Object.fromEntries(stakes),
      };
    },
    async neighbours(id, sp) {
      if (!index.nodes.has(id)) return neighboursOf(index, id); // null: the page's not_found, nothing asked of Relate
      const link = (r: Row, src: string, dst: string): NeighbourLink => {
        const rid = str(r.r);
        return { id: rid, src, dst, type: str(r.t), text: index.edges.get(rid)?.text ?? null };
      };
      const out = await ask(helper('nbr_typed_out'), { ids: [id] }, sp);
      const inn = await ask(helper('nbr_typed_in'), { ids: [id] }, sp);
      return shapeNeighbours(index, id, [...out.map((r) => link(r, str(r.a), str(r.b))), ...inn.map((r) => link(r, str(r.b), str(r.a)))]);
    },
    async links(ids, dir, sp) {
      const found: NeighbourLink[] = [];
      for (let i = 0; i < ids.length; i += IDS_MAX) { // the fixed text takes at most IDS_MAX ids a time
        const rows = await ask(helper(dir === 'out' ? 'nbr_typed_out' : 'nbr_typed_in'), { ids: ids.slice(i, i + IDS_MAX) }, sp);
        for (const r of rows) {
          const [src, dst] = dir === 'out' ? [str(r.a), str(r.b)] : [str(r.b), str(r.a)];
          const rid = str(r.r);
          // nbr_typed_in also returns what the store files on the link (`bands`, null for an officer link); nbr_typed_out does not
          const bands = Array.isArray(r.bands) ? r.bands.filter((b): b is string => typeof b === 'string') : null;
          found.push({ id: rid, src, dst, type: str(r.t), text: index.edges.get(rid)?.text ?? null, bands });
        }
      }
      return found;
    },
  };
}

export interface TabWholeDeps {
  tab: TabRuntime;
  data: GraphData;
  index: GraphIndex;
  /** The page's engine over the same graph: it answers when Relate cannot, and it owns the refusals. */
  page: RelateEngine;
  /** 'ready' now or within TAB_WAIT_MS; 'not_ready' on failure or time out; 'stale' for a store that is not the page's snapshot (tabEngine.ts). */
  ready(): Promise<'ready' | 'not_ready' | 'stale'>;
  /** Told when the page answered because Relate was not there for it. */
  giveUp(): void;
}

/** engine.whole for the tab engine: Relate runs it when ready, else the page does, saying so. */
export function createTabWhole(d: TabWholeDeps): NonNullable<RelateEngine['whole']> | undefined {
  const pageWhole = d.page.whole;
  if (typeof pageWhole !== 'function') return undefined;
  const viaPage = (id: WholeId, args: Parameters<NonNullable<RelateEngine['whole']>>[1]) => pageWhole.call(d.page, id, args);
  const inner = createWhole(d.index, relateSource('relate_tab', (ref, params) => d.tab.fixed(ref, params, { lane: 'user' }), d.index, d.data));
  return async (id, args) => {
    if (!(WHOLE_IDS as readonly string[]).includes(id)) throw new Error(`no whole-graph question ${id}`);
    const r = resolveWholeArgs(id, args);
    if (!r.ok) return viaPage(id, args); // a refusal is the page's own words and asks nothing of Relate
    if ((id === 'neighbours_of' || id === 'owner_view' || id === 'company_view') && !d.index.nodes.has(r.text)) return viaPage(id, args);
    if ((await d.ready()) !== 'ready') { d.giveUp(); return viaPage(id, args); }
    try {
      return await inner(id, args);
    } catch (e) {
      if (e instanceof RelateTabError && e.code === 'bad_params') return viaPage(id, args);
      return { template: id, args: r.args, ui: noticePayload(id, 'error', 'failed', RESULT_TEXT.failed), ranBy: 'relate_tab', ms: null, total: 0, scope: '' };
    }
  };
}

/** The local door's fixed read: one fixed single-statement text through its typed backend (`read_cypher`), with the time the engine measured. */
export function localFixedRead(backend: Backend): FixedRead {
  return async (ref, params) => {
    const { steps } = planFixed(ref, params);
    if (steps.length !== 1) throw new Error('Expected one fixed statement.');
    const step = steps[0]!;
    const { envelope } = await backend.tool('read_cypher', { statement: step.text, parameters: step.params });
    const rows = envelope.data.rows;
    if (!envelope.ok || !Array.isArray(rows) || !rows.every((row): row is Row => row !== null && typeof row === 'object' && !Array.isArray(row))
      || !Number.isFinite(envelope.elapsed_ms) || envelope.elapsed_ms < 0) throw new Error('Invalid local query result.');
    return { rows, truncated: envelope.truncated, ms: envelope.elapsed_ms };
  };
}

/** Run local whole-graph and company-control reads through the shared fixed adapter. */
export function createLocalWhole(backend: Backend, data: GraphData | null): Pick<RelateEngine, 'control' | 'whole'> {
  const fixed = localFixedRead(backend);
  let index: GraphIndex | undefined;
  const control: RelateEngine['control'] = async (id, source) => {
    if (source === 'page') return data ? controlSentence(index ??= indexGraph(data), id) : null;
    const { rows, truncated } = await fixed({ source: 'helper', id: 'company_control' }, { id });
    if (truncated || rows.length === 0) return null;
    const company = rows[0]!;
    const holders = rows.filter((row) => row.link !== null);
    const nodes = [
      graphNode('Company', { id: str(company.company), name: company.company_name ?? null, number: company.company_number ?? null }),
      ...projectedNodes(holders.map((row) => ({
        id: str(row.holder), labels: row.holder_labels ?? null, name: row.holder_name ?? null,
        number: row.holder_number ?? null, display: row.holder_display ?? null,
      }))),
    ];
    const edges = holders.map((row) => graphEdge('CONTROLS', {
      id: str(row.link), src: str(row.holder), dst: id, bands: row.bands ?? null,
    }, uiText.bands));
    return controlSentence(indexGraph({ nodes, edges }), id);
  };
  if (!data) return { control };
  let whole: ReturnType<typeof createWhole> | undefined;
  const runWhole: RelateEngine['whole'] = async (id, args) => {
    if (!whole) {
      index ??= indexGraph(data);
      whole = createWhole(index, relateSource('relate_local', fixed, index, data));
    }
    if (!WHOLE_IDS.includes(id)) throw new Error(`no whole-graph question ${id}`);
    try {
      return await whole(id, args);
    } catch {
      return { template: id, args, ui: noticePayload(id, 'error', 'failed', RESULT_TEXT.failed), ranBy: 'relate_local', ms: null, total: 0, scope: '' };
    }
  };
  return { control, whole: runWhole };
}
