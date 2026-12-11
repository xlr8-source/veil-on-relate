// What the Insights page runs, and when (INSIGHTS-V2-BUILD-DESIGN sec 3). The page never picks a database: it is handed a Door.
//  - live: the two base counts, then every Insights read one at a time in run order (cheapest first, so cards fill as the heavy reads run), each read kept as it lands;
//  - fallback: the labelled recorded rows, and only when Relate could not start AND the loaded store is the shipped demo (the record is of that file). Any other store gets a state word,
//    never the demo's numbers. A store that answers `read_only` is treated the same way;
//  - waiting, declined, stale: nothing runs, so no figure and no time is shown.
// Every figure the page draws is a value of the model built from the reads of THIS load (`buildModel`, lane A). Nothing is kept from another load.
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JsonObject } from '../../contracts/common';
import uiText from '../../../../contracts/ui_text.json';
import type { TabState } from '../../core/relate';
import { readCompanyGraph, type CompanyGraph } from '../../insights/companyGraph';
import { buildModel, type InsightsModel, type Read } from '../../insights/model';
import { INSIGHT_QUERIES, type InsightQuery } from '../../insights/queries';
import { blankRead, loadRecorded, recordedRead, runQuery, type InsightRead, type InsightsRecord } from '../../insights/run';
import type { TabHead } from '../explore/modeHead';
import type { ReadMap } from './charts';

const W = uiText.insights;
const TR = uiText.tab_runtime as { starting: string; error: Record<string, string> };

export type Door =
  | { kind: 'live'; read: InsightRead }
  | { kind: 'waiting'; status: string }
  | { kind: 'declined' }
  | { kind: 'stale' }
  | { kind: 'fallback'; why: string | null };

/** What the page shows in its head: `live` reads are being or were made; `pending` the recorded rows of the demo are being loaded (no recorded status yet); `recorded` they are here; `unavailable` nothing can be shown (and why, in `why`). */
export type Mode = 'live' | 'waiting' | 'declined' | 'stale' | 'pending' | 'recorded' | 'unavailable';

/**
 * The Explore door rows (pages/explore/modeHead.ts tabHead), read for this page. The local door reads the database the app was started on.
 * A failed row is told apart by the tab state: Relate failed (the fallback), holds another copy (stale), or was never started (declined).
 */
export function insightsDoor(i: { local: InsightRead | null; tab: TabHead; state: TabState; live: () => InsightRead; declined?: boolean; known?: boolean }): Door {
  const door = doorOf(i);
  // the recorded rows are the demo's: until Health has said which store this is, nothing stands in for it
  return i.known === false && door.kind === 'fallback' ? { kind: 'waiting', status: TR.starting } : door;
}

function doorOf(i: { local: InsightRead | null; tab: TabHead; state: TabState; live: () => InsightRead; declined?: boolean }): Door {
  if (i.local) return { kind: 'live', read: i.local };
  if (i.tab.kind === 'ready') return { kind: 'live', read: i.live() };
  if (i.tab.kind === 'starting') return { kind: 'waiting', status: i.tab.status };
  if (i.tab.kind === 'none') return { kind: 'fallback', why: null };
  if (i.state.s === 'failed') return { kind: 'fallback', why: TR.error[i.state.code] ?? null };
  if (i.state.s === 'ready') return { kind: 'stale' };
  if (i.state.s !== 'off') return { kind: 'waiting', status: TR.starting };
  // never started: the visitor's Save-Data or memory kept auto-start away (a Start button), or this browser cannot run Relate at all (the recorded demo rows)
  return (i.declined ?? true) ? { kind: 'declined' } : { kind: 'fallback', why: null };
}

type Rows = Record<InsightQuery, Read<JsonObject[]>>;
type Counts = Partial<Record<'counts_nodes' | 'counts_rels', Read<JsonObject[]>>>;
const blankRows = (status: 'waiting' | 'not_run'): Rows => Object.fromEntries(INSIGHT_QUERIES.map((id) => [id, blankRead(id, status)])) as Rows;
/** The rows of a read that came back with some. An empty read is no answer about the register: the base and the register-wide reads need rows to draw a figure. */
const rowsOf = (r: Read<JsonObject[]> | undefined): JsonObject[] | null => (r && r.status === 'ok' ? r.data : null);
/** The reads that may truly find nothing (a store with no loops has an honest empty cohort): their empty answer is kept, so a card says zero. */
const COHORT_READS: ReadonlySet<InsightQuery> = new Set<InsightQuery>(['insight_loops', 'insight_chains', 'insight_offshore', 'insight_jurisdictions', 'insight_groups', 'insight_holdings', 'insight_gaps', 'insight_matches', 'insight_officers']);
const usableRows = (id: InsightQuery, r: Read<JsonObject[]> | undefined): JsonObject[] | null => rowsOf(r) ?? (r && r.status === 'empty' && COHORT_READS.has(id) ? r.data : null);
const numberOf = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

/** The companies and control links of the store: the base counts when both came back, else (the recorded rows carry no counts) the sum of the status read and the links of the bands read. */
export function baseOf(rows: Partial<Rows>, counts: Counts): InsightsModel['base'] {
  const nodes = rowsOf(counts.counts_nodes);
  const rels = rowsOf(counts.counts_rels);
  if (nodes && rels) {
    const companies = nodes.filter((r) => Array.isArray(r.l) && r.l.includes('Company')).reduce((n, r) => n + numberOf(r.k), 0);
    const links = rels.filter((r) => r.t === 'CONTROLS').reduce((n, r) => n + numberOf(r.k), 0);
    return { companies, links };
  }
  const status = rowsOf(rows.insight_status);
  const bands = rowsOf(rows.insight_bands);
  if (status && bands?.[0]) return { companies: status.reduce((n, r) => n + numberOf(r.companies), 0), links: numberOf(bands[0].links) };
  return null;
}

/** Where the page starts: a fallback on the demo is `pending` until its recorded rows are in hand. */
const modeOf = (door: Door, demo: boolean): Mode => (door.kind === 'live' ? 'live' : door.kind === 'fallback' ? (demo ? 'pending' : 'unavailable') : door.kind);

export interface InsightsState {
  reads: ReadMap;
  model: InsightsModel;
  mode: Mode;
  /** The read of this load (live or recorded), for the sections that run their own texts; null when nothing can be read. */
  read: InsightRead | null;
  /** One line for the head: the status of a Relate that is starting, or the reason it did not start. */
  why: string | null;
  /** Run one read again (a failed card's Retry). Null unless the reads are live. */
  retry: ((id: string) => void) | null;
}

export interface InsightsOptions {
  /** The loaded store is the shipped demo: only then may the recorded rows stand in. */
  demo: boolean;
  loadRecord?: () => Promise<InsightsRecord | null>;
}

export function useInsights(door: Door, { demo, loadRecord = () => loadRecorded((u) => fetch(u)) }: InsightsOptions): InsightsState {
  const read = door.kind === 'live' ? door.read : null;
  const [rows, setRows] = useState<Rows>(() => blankRows(door.kind === 'waiting' || door.kind === 'live' ? 'waiting' : 'not_run'));
  const [counts, setCounts] = useState<Counts>({});
  const [mode, setMode] = useState<Mode>(modeOf(door, demo));
  // a read is a function: state is set through a thunk, or preact would call it as an initialiser or an updater
  const [used, setUsed] = useState<InsightRead | null>(() => read);
  const [why, setWhy] = useState<string | null>(door.kind === 'waiting' ? door.status : door.kind === 'fallback' ? door.why : null);
  const turn = useRef(0);

  useEffect(() => {
    const mine = ++turn.current;
    const on = (): boolean => mine === turn.current;
    const fresh = door.kind === 'waiting' || door.kind === 'live' ? 'waiting' : 'not_run';
    setRows(blankRows(fresh));
    setCounts({});
    setUsed(() => read);
    setMode(modeOf(door, demo));
    setWhy(door.kind === 'waiting' ? door.status : door.kind === 'fallback' ? door.why : null);
    const set = (r: Read<JsonObject[]>): void => setRows((prev) => ({ ...prev, [r.query as InsightQuery]: r }));

    /** Relate could not give a live answer: the demo gets its recorded rows (once they are loaded: `pending` until then; `note` is the line the recorded head adds), any other store the word and nothing else. */
    const fallBack = async (reason: string | null, note: string | null): Promise<void> => {
      setUsed(null);
      setRows(blankRows('not_run'));
      setCounts({});
      if (!demo) { setMode('unavailable'); setWhy(reason); return; }
      setMode('pending');
      setWhy(null);
      const rec = await loadRecord();
      if (!on()) return;
      if (!rec) { setMode('unavailable'); setWhy(reason); return; }
      const r = recordedRead(rec);
      setMode('recorded');
      setWhy(note);
      setUsed(() => r);
      for (const id of INSIGHT_QUERIES) { const run = await runQuery(id, r); if (!on()) return; set(run); }
    };
    const goLive = async (r: InsightRead): Promise<void> => {
      for (const id of ['counts_nodes', 'counts_rels'] as const) {
        const run = await runQuery(id, r);
        if (!on()) return;
        if (run.error === 'read_only') return fallBack(W.states.read_only, W.states.read_only);   // the store that answered is writable: no live figure is shown (hard limit)
        setCounts((prev) => ({ ...prev, [id]: run }));
      }
      for (const id of INSIGHT_QUERIES) {
        const run = await runQuery(id, r);
        if (!on()) return;
        if (run.error === 'read_only') return fallBack(W.states.read_only, W.states.read_only);
        set(run);
      }
    };
    if (read) void goLive(read);
    else if (door.kind === 'fallback') void fallBack(door.why ? `${W.states.no_relate} ${door.why}` : null, door.why);
    return () => { turn.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [door.kind, read, demo]);

  const retry = useCallback((id: string) => {
    if (!read || mode !== 'live') return;
    const mine = turn.current;
    void (async () => {
      const run = await runQuery(id as never, read);
      if (mine !== turn.current) return;
      if (id === 'counts_nodes' || id === 'counts_rels') setCounts((prev) => ({ ...prev, [id]: run }));
      else setRows((prev) => ({ ...prev, [id]: run }));
    })();
  }, [read, mode]);

  const model = useMemo(() => {
    const ok: Partial<Record<InsightQuery, JsonObject[]>> = {};
    for (const id of INSIGHT_QUERIES) { const d = usableRows(id, rows[id]); if (d) ok[id] = d; }
    return buildModel(ok, baseOf(rows, counts));
  }, [rows, counts]);

  return { reads: { ...rows, ...counts }, model, mode, read: used, why, retry: mode === 'live' ? retry : null };
}

/**
 * The selected company's neighbourhood for the mini graph: the two reads of the company, run on the live read only (never recorded: the recorded rows have no company reads). The answer
 * is kept with the company it is for, so a late answer for an older selection is dropped and the new selection reads "waiting" until its own answer comes. Without a live read the pane
 * says "Not run yet" (no picture while Relate is not running), or "waiting" while Relate is starting. Null only while there is no company.
 */
export function useCompanyGraph(read: InsightRead | null, company: string | null, starting = false): Read<CompanyGraph> | null {
  const [answer, setAnswer] = useState<{ read: InsightRead; company: string; graph: Read<CompanyGraph> } | null>(null);
  const live = !!read && read.by !== 'recorded';
  useEffect(() => {
    if (!read || read.by === 'recorded' || !company) return undefined;
    let current = true;
    void readCompanyGraph(read, company).then((graph) => { if (current) setAnswer({ read, company, graph }); });
    return () => { current = false; };
  }, [read, company]);
  if (!company) return null;
  if (!live) return blankRead<CompanyGraph>('insight_company_up', starting ? 'waiting' : 'not_run');
  return answer && answer.read === read && answer.company === company ? answer.graph : blankRead<CompanyGraph>('insight_company_up', 'waiting');
}
