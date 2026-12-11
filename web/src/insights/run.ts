// Prefer a live read. The recording is a fallback for the shipped demo when a live read is unavailable.
// D-42 restricts tab reads to the two read-only store modes, ro_cached and ro_built.
// Successful live reads report their own time. Recorded reads carry no timing.
import type { JsonObject } from '../contracts/common';
import { HELPER_TEXTS, type HelperId } from '../core/relate/exec';
import type { StoreInfo } from '../core/relate/protocol';
import { RelateTabError, type FixedRef, type TabRuntime } from '../core/relate/runner';
import demo from '../fixtures/health_demo.json';
import { ranByLine } from '../relate/strings';
import type { Read } from './model';
import { BASE_QUERIES, INSIGHT_QUERIES } from './queries';
import { LOOP_LIMIT, validateRows } from './shape';

export type InsightRanBy = 'relate_tab' | 'relate_local' | 'recorded';
type ReadFn = (ref: FixedRef, params: JsonObject) => Promise<{ rows: JsonObject[]; truncated: boolean; ms: number | null }>;
/** A read AND where it comes from. The origin is made with the read (`insightRead`), so a run can never carry a label its read does not have. */
export type InsightRead = ReadFn & { readonly by: InsightRanBy };
export const insightRead = (by: InsightRanBy, fn: ReadFn): InsightRead => Object.assign(fn, { by });

/** The store modes the reads may run on: the two read-only ones, where the engine itself refuses a write. Never `rw_memory`. */
export const LIVE_MODES: readonly StoreInfo['mode'][] = ['ro_cached', 'ro_built'];
export const liveStore = (store: Pick<StoreInfo, 'mode'> | null | undefined): boolean => !!store && LIVE_MODES.includes(store.mode);

/** The site door: the fixed text through the tab runtime on the user lane. Refuses a store that is not read-only before anything is sent (tab ready), and a result that came from one (any state). */
export function tabRead(rt: TabRuntime): InsightRead {
  return insightRead('relate_tab', async (ref, params) => {
    const st = rt.state();
    const refuse = () => new RelateTabError('refused', 'read_only_unavailable', 'Insights runs only on a read-only store, and this tab holds Relate in memory.');
    if (st.s === 'ready' && !liveStore(st.store)) throw refuse();
    const r = await rt.fixed(ref, params, { lane: 'user' });
    if (!liveStore(r)) throw refuse();   // the store that answered, whatever state the tab was in when the text went out
    return { rows: r.rows, truncated: r.truncated, ms: r.ms };
  });
}

/** The local door: a read of the local server (`localFixedRead`), said to be on this machine. */
export const localRead = (fixed: ReadFn): InsightRead => insightRead('relate_local', fixed);

// ---- the shipped demo recording ----
export const RECORD_FORMAT = 'ubograph-insights-run/2';
export const RECORD_PATH = '/data/demo/insights-run.json';
/** The reads that are recorded: every parameter-free read. The two company reads take a company id and are never recorded. */
export const RECORD_IDS = [...BASE_QUERIES, ...INSIGHT_QUERIES] as const;
export type RecordId = (typeof RECORD_IDS)[number];
export interface InsightsRecord {
  format: typeof RECORD_FORMAT;
  /** Where it was recorded: the Relate version, the sha256 of the .rl it ran on, the day, and `cli`. No time of any run is kept. */
  relate: string; rl_sha256: string; recorded_on: string; where: 'cli';
  queries: Record<RecordId, { sha256: string; rows: JsonObject[] }>;
}

const isObject = (x: unknown): x is JsonObject => typeof x === 'object' && x !== null && !Array.isArray(x);
/** The record, or null when it is not a well-formed one of the current format. */
export function parseRecord(x: unknown): InsightsRecord | null {
  if (!isObject(x) || x.format !== RECORD_FORMAT || x.where !== 'cli') return null;
  if (typeof x.relate !== 'string' || typeof x.rl_sha256 !== 'string' || typeof x.recorded_on !== 'string' || !isObject(x.queries)) return null;
  for (const id of RECORD_IDS) {
    const q = x.queries[id];
    if (!isObject(q) || typeof q.sha256 !== 'string' || !Array.isArray(q.rows) || !q.rows.every(isObject)) return null;
  }
  return x as unknown as InsightsRecord;
}

/** The fallback read: the rows of the record, `ms` null. Any ref but a recorded read (a company read, another helper, another source) is refused. */
export function recordedRead(rec: InsightsRecord): InsightRead {
  return insightRead('recorded', async (ref) => {
    const q = ref.source === 'helper' && (RECORD_IDS as readonly string[]).includes(ref.id) ? rec.queries[ref.id as RecordId] : undefined;
    if (!q) throw new RelateTabError('refused', 'not_fixed', 'There is no recorded run of that query.');
    return { rows: q.rows, truncated: false, ms: null };
  });
}

/** Fetch the record, only on the fallback path. null on any failure: no file, not JSON, or not the current format. */
export async function loadRecorded(fetchFn: typeof fetch): Promise<InsightsRecord | null> {
  try {
    const res = await fetchFn(RECORD_PATH);
    return res.ok ? parseRecord(await res.json()) : null;
  } catch {
    return null;
  }
}

/**
 * Resolve one source for a load. The caller marks fallback eligible after the runtime fails
 * to start, is unsupported, or reports a writable store, and supplies the active snapshot SHA.
 */
export async function resolveInsightsRead(
  { live, fallback, manifestSha }: { live: InsightRead | null; fallback: boolean; manifestSha: string | null },
  fetchFn: typeof fetch = fetch,
): Promise<InsightRead | null> {
  if (live && live.by !== 'recorded') return live;
  if (!fallback || manifestSha !== demo.store.sha) return null;
  const record = await loadRecorded(fetchFn);
  return record ? recordedRead(record) : null;
}

// ---- running ----
/** A read that has not run: waiting for Relate, or not run yet. The text is there so the Cypher shows before Relate is ready. */
export const blankRead = <T = JsonObject[]>(id: HelperId, status: 'waiting' | 'not_run'): Read<T> =>
  ({ status, data: null, ranBy: null, ms: null, rows: null, error: null, text: HELPER_TEXTS[id], query: id });

export function errorOf(e: unknown): NonNullable<Read<unknown>['error']> {
  if (e instanceof RelateTabError) {
    if (e.refusal === 'read_only_unavailable') return 'read_only';
    if (e.code === 'too_large' || e.refusal === 'too_large') return 'too_large';
    if (e.code === 'engine_error') return 'engine_error';
  }
  return 'failed';
}

/** Run one read; the company reads pass their `company` param. Never throws: a failed read or a cut answer is an `error` read with no data and no time. No rows is an `empty` read
 *  with its time and `data: []`. */
export async function runQuery(id: HelperId, read: InsightRead, params: JsonObject = {}): Promise<Read<JsonObject[]>> {
  const by = read.by;
  const base = blankRead(id, 'not_run');
  try {
    const r = await read({ source: 'helper', id }, params);
    if (r.truncated || (id === 'insight_loops' && Array.isArray(r.rows) && r.rows.length >= LOOP_LIMIT)) return { ...base, status: 'error', ranBy: by, error: 'too_large' };   // a cut answer is never drawn
    validateRows(id, r.rows);
    if (id === 'insight_groups') {
      // A company's links point only at companies that have links too, so each peer has a row of its own. A peer missing from the answer means the answer is not whole: never drawn.
      const held = new Set(r.rows.map(({ id }) => id));
      if (r.rows.some(({ peers }) => (peers as string[]).some((peer) => !held.has(peer)))) return { ...base, status: 'error', ranBy: by, error: 'too_large' };
    }
    return { ...base, status: r.rows.length === 0 ? 'empty' : 'ok', data: r.rows, ranBy: by, ms: r.ms, rows: r.rows.length };
  } catch (e) {
    return { ...base, status: 'error', ranBy: by, error: errorOf(e) };
  }
}

/** Every parameter-free read one at a time in INSIGHT_QUERIES order (cheapest first); `onEach` gets each read as soon as it is done. */
export async function runAll(read: InsightRead, onEach: (r: Read<JsonObject[]>) => void): Promise<void> {
  for (const id of INSIGHT_QUERIES) onEach(await runQuery(id, read));
}

/** The words of a run line (ranByLine, the Explore words): only for a live read that has a time. The recorded fallback has none. */
export function runLine(r: Pick<Read<unknown>, 'ranBy' | 'ms'>): string | null {
  return r.ranBy === 'relate_tab' || r.ranBy === 'relate_local' ? ranByLine(r.ranBy, r.ms) : null;
}
