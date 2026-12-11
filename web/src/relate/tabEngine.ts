// The Without-AI engine when Relate runs in this tab (RELATE-DESIGN sec 2.2 and 2.3). Relate decides WHICH rows: each question runs as the
// template's own fixed Cypher in the tab (core/relate, the fixed-text door). The page keeps doing what it does with rows: derive.ts shapes them
// exactly as walk.ts shapes its own, and pageEngine.ts templatePayload builds the same payload. So an answer here equals the page's answer,
// except who ran it: ranBy 'relate_tab' and ms, the engine's own time for the statements of this answer (tabEngine.equality.test.ts).
// The truth rules this file holds:
//  - what is posted is a FixedRef and the R1 params contract only: a template takes its values from the ref and no params; group_edges takes
//    `ids`; find_company takes `q`. Never runFor().query.params (R1-W3-recheck "What R2 must pass").
//  - a failed run is the failure notice with ranBy relate_tab and ms null: no time and no "Relate ran it" (strings.ts ranByLine). It is never
//    re-answered by the page walkers inside the same result. bad_params is the one exception, as R1 rules: the page answers, saying so (ranBy page).
//  - while Relate starts, a Run waits for it up to TAB_WAIT_MS; then (or at once when it fails) the page answers with its own words, and
//    onGiveUp tells the page once, so the header turns to the page words (Explore). The engine never starts Relate itself.
//  - a store that is not the page's snapshot (sha or dataset) never answers: the page does.
//  - AI-BRAIN B4 (tier 2): cypher() is the ONE caller of TabRuntime.free in the page. The model's text goes through the gate here (a write never
//    reaches Relate: no card, no time), Relate runs the gate's print on a read-only store, and the answer is the rows reduced to ids (cypherRows.ts)
//    with a cypher_block of origin 'agent'. A refused, stopped or cut query says so in words (tier2Words.ts) and a refused one never shows a time.
//  - AI-BRAIN B1: the AI's whole-graph tools run on Relate too (wholeTab.ts, same rules: ranBy relate_tab and a time only for a call that ran
//    queries; the page walker only when Relate is not ready; a refusal is the page's).
import type { GraphData } from '../backend/types';
import type { CypherBlock, Component } from '../contracts/ui';
import type { JsonObject } from '../contracts/common';
import { RelateTabError, type FixedRef, type RunResult, type TabRuntime } from '../core/relate';
import { projectedNodes, readTabProjection } from '../graph/tabData';
import { indexGraph } from '../graph/logic';
import { rowsTable } from './cypherRows';
import { foundOf } from './derive';
import type { RelateEngine, RelateResult, SearchHit } from './engine';
import { chipsOf, controlSentence, noticePayload, refusalOf, templatePayload, uiPayload } from './pageEngine';
import { fold, searchCompanies, SEARCH_K } from './search';
import { RESULT_TEXT, templateById } from './templates';
import {
  TIER2_CUT, TIER2_NOT_READY, TIER2_NO_ROWS, TIER2_OFF_MEMORY, TIER2_QUERY_NAME, TIER2_STOPPED, TIER2_TIMEOUT, TIER2_TOO_LARGE,
} from './tier2Words';
import { createTabWhole } from './wholeTab';

/** The longest a Run waits for Relate to get ready in this tab before the page answers (RELATE-DESIGN sec 2.3 and 5.2). */
export const TAB_WAIT_MS = 10_000;
/** The longest needle find_company takes (core/relate/fixed.ts HELPER_PARAMS: 1 to 120 characters). Longer needles use the name projection. */
const NEEDLE_MAX = 120;

export interface TabEngineOptions {
  /** The page's snapshot (meta.json manifest_sha256, Health.store.sha): a store with another sha never answers. */
  sha: string;
  /** The page engine over the same graph: it answers when Relate cannot (not ready in time, failed, stale store, bad_params). */
  page: RelateEngine;
  /** Told once, the first time a Run is answered by the page because Relate was not there for it. */
  onGiveUp?: () => void;
}

/** True when every company name and number folds (search.ts) to its plain lower case, so Relate's toLower + CONTAINS finds what the page finds. */
export function foldsPlain(data: Pick<GraphData, 'nodes'>): boolean {
  return data.nodes.every((n) => n.label !== 'Company' || (fold(n.text) === n.text.toLowerCase() && (n.sub === null || fold(n.sub) === n.sub.toLowerCase())));
}

type Ready = 'ready' | 'not_ready' | 'stale';

export function createTabEngine(tab: TabRuntime, data: GraphData, opts: TabEngineOptions): RelateEngine {
  const index = indexGraph(data);
  const plainSearch = foldsPlain(data); // decided once: a dataset that does not fold plainly uses the name projection
  let toldGiveUp = false;
  const giveUp = (): void => { if (!toldGiveUp) { toldGiveUp = true; opts.onGiveUp?.(); } };

  const storeOk = (): Ready => {
    const st = tab.state();
    if (st.s !== 'ready') return 'not_ready';
    return st.store.manifest_sha256 === opts.sha && st.store.dataset === tab.dataset ? 'ready' : 'stale';
  };
  /** Ready now, or within TAB_WAIT_MS; 'not_ready' on failure or time out. Never starts Relate (Explore's auto-start is the one start). */
  const whenReady = (): Promise<Ready> => {
    const now = storeOk();
    if (now !== 'not_ready' || tab.state().s === 'failed') return Promise.resolve(now);
    return new Promise((resolve) => {
      let done = false;
      const finish = (r: Ready) => { if (done) return; done = true; clearTimeout(timer); off(); resolve(r); };
      const timer = setTimeout(() => finish('not_ready'), TAB_WAIT_MS);
      const off = tab.subscribe((s) => { if (s.s === 'ready') finish(storeOk()); else if (s.s === 'failed') finish('not_ready'); });
    });
  };

  const run1 = (ref: FixedRef, params: JsonObject, signal?: AbortSignal): Promise<RunResult> => tab.fixed(ref, params, { lane: 'user', ...(signal ? { signal } : {}) }).then((r) => {
    if (r.truncated) throw new RelateTabError('too_large', 'too_large', 'A cut answer is not shown as Relate\'s.');
    return r;
  });

  return {
    ranBy: 'relate_tab',
    chips: chipsOf(index),
    async query(ref, params, signal) {
      const state = tab.state();
      if (state.s !== 'ready' || state.store.mode === 'rw_memory' || storeOk() !== 'ready') return null;
      return run1(ref, params, signal);
    },
    async control(id, source) {
      if (source === 'page') return opts.page.control?.(id) ?? null;
      const state = tab.state();
      if (state.s !== 'ready' || storeOk() !== 'ready') return null;
      return controlSentence(indexGraph(await readTabProjection(tab, state.store)), id);
    },
    whole: createTabWhole({ tab, data, index, page: opts.page, ready: whenReady, giveUp }), // AI-BRAIN B1: Relate runs every whole-graph tool; the page walker only when Relate is not ready
    async search(q, k = SEARCH_K, didRunRelate): Promise<SearchHit[]> {
      const needle = fold(q);
      if (needle === '' || k < 1) return [];
      // search never waits for Relate: while it starts (or on a stale store) the page searches, and search shows no claim either way
      if (storeOk() !== 'ready') return opts.page.search(q, k);
      try {
        let nodes;
        if (plainSearch && needle.length <= NEEDLE_MAX) {
          const r = await run1({ source: 'helper', id: 'find_company' }, { q: needle });
          const ids = new Set(r.rows.map(row => row.id));
          nodes = data.nodes.filter(n => ids.has(n.id));
        } else {
          // Fallback: reads every graph_nodes row per call (accepted, F8); the rows carry nationality and residence, so Person chips get their subtitle.
          const r = await run1({ source: 'helper', id: 'graph_nodes' }, {});
          nodes = projectedNodes(r.rows);
        }
        const hits = searchCompanies({ nodes }, q, k);
        didRunRelate?.();
        return hits;
      } catch {
        return opts.page.search(q, k);
      }
    },
    async cypher(statement): Promise<RelateResult> {
      const done = (ui: RelateResult['ui'], ms: number | null): RelateResult => ({ template: TIER2_QUERY_NAME, args: {}, ui, ranBy: 'relate_tab', ms });
      const notice = (level: 'refused' | 'error', code: string, text: string): RelateResult => done(noticePayload(TIER2_QUERY_NAME, level, code, text), null);
      // loaded on first use: the gate pulls protocol.ts, whose text must stay out of the landing chunk (check-bundle rule 1)
      const { gate } = await import('../core/relate/cypherGate');
      const g = gate(statement);
      if (!g.ok) return notice('refused', g.code, g.message);
      const inMemory = (): boolean => { const s = tab.state(); return s.s === 'ready' && s.store.mode === 'rw_memory'; };
      if (inMemory()) return notice('refused', 'read_only_unavailable', TIER2_OFF_MEMORY);
      if ((await whenReady()) !== 'ready') return notice('error', 'relate_not_ready', TIER2_NOT_READY);
      if (inMemory()) return notice('refused', 'read_only_unavailable', TIER2_OFF_MEMORY);
      try {
        const r = await tab.free(g.canonical);
        const read = rowsTable(r.columns, r.rows, { node: (id) => index.nodes.get(id), edge: (id) => index.edges.get(id) });
        const table = { ...read.table, truncated: r.truncated };
        const block: CypherBlock = {
          kind: 'cypher_block', key: 'c1', title: RESULT_TEXT.cypherTitle, refs: { nodes: [], edges: [] }, truncated: false,
          queries: [{ name: TIER2_QUERY_NAME, text: r.text, params: r.params, params_cut: [], origin: 'agent', count: 1 }],
          shaping: [], copy_text: `// ${TIER2_QUERY_NAME}\n// params: ${JSON.stringify(r.params)}\n${r.text}`, none_reason: r.rows.length === 0 ? 'no_rows' : null,
        };
        const parts: Component[] = r.rows.length === 0
          ? [{ kind: 'notice', key: 'c0', title: RESULT_TEXT.noticeTitle, refs: { nodes: [], edges: [] }, truncated: false, level: 'info', code: 'no_rows', text: TIER2_NO_ROWS }, block]
          : [table, ...(r.truncated ? [{ kind: 'notice', key: 'c2', title: RESULT_TEXT.noticeTitle, refs: { nodes: [], edges: [] }, truncated: false, level: 'info', code: 'cut', text: TIER2_CUT } as Component] : []), block];
        return done(uiPayload(TIER2_QUERY_NAME, null, parts, { highlight: { nodes: read.nodes, edges: read.edges }, glow: [], focus: null }), r.ms);
      } catch (e) {
        if (!(e instanceof RelateTabError)) return notice('error', 'failed', TIER2_STOPPED);
        if (e.code === 'refused') return notice('refused', e.refusal ?? 'refused', e.refusal === 'read_only_unavailable' ? TIER2_OFF_MEMORY : e.message);
        if (e.code === 'timeout') return notice('error', 'timeout', TIER2_TIMEOUT);
        if (e.code === 'too_large') return notice('error', 'too_large', TIER2_TOO_LARGE);
        if (e.code === 'engine_error') return notice('error', 'engine_error', e.message);
        return notice('error', e.code, TIER2_STOPPED);
      }
    },
    async run(id, args): Promise<RelateResult> {
      const t = templateById(id);
      if (!t) throw new Error(`no template ${id}`);
      const done = (ui: RelateResult['ui'], ms: number | null): RelateResult => ({ template: id, args, ui, ranBy: 'relate_tab', ms });
      const v = refusalOf(t, args, index);
      if (!v.ok) return done(v.ui, null);
      if ((await whenReady()) !== 'ready') { giveUp(); return opts.page.run(id, args); }
      try {
        const main = await run1({ source: 'template', id, values: v.values }, {});
        let ms = main.ms;
        let edges: string[] = [];
        if (id === 'group' && main.rows.length > 0) {
          const ids = [String(v.values.company), ...main.rows.flatMap((r) => (typeof r.id === 'string' ? [r.id] : []))];
          const g = await run1({ source: 'helper', id: 'group_edges' }, { ids });
          ms += g.ms;
          edges = g.rows.flatMap((r) => (typeof r.id === 'string' ? [r.id] : []));
        }
        // "The query ran and found nothing" is a claim about Relate's query: its own rows, not what the page's shaping keeps of them
        const found = foundOf(id, String(v.values.company ?? v.values.a ?? ''), main.rows, index, edges);
        return done(templatePayload(t, v.values, found, index, { count: 1, noneReason: main.rows.length === 0 ? 'no_rows' : null }), ms);
      } catch (e) {
        if (e instanceof RelateTabError && e.code === 'bad_params') return opts.page.run(id, args);
        return done(noticePayload(t.tool, 'error', 'failed', RESULT_TEXT.failed), null);
      }
    },
  };
}
