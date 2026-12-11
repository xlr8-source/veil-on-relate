// OWNER-1024 (owner #1024): the sorts of Trace's "Browse companies" list. Every value a sort uses is read from the loaded file by Relate (one fixed read each: `browse_companies`,
// `deepest_chain`, and the nine flags' reads of Insights through insights/queue.ts), so it works for the demo, the second demo and any upload. A sort is offered only when the
// companies of the file do not all share its value (counting "no value" as a value): a sort that could put no company before another is not a sort, and a file with no data for
// it never shows it. A company with no value comes last, whichever way the sort runs; ties break by name, then by id, so the order is the same on every load.
// OWNER-1064: the demo's Relate takes seconds to start, so its sorts are in the select at once from SHIPPED (the sorts the file this build ships can tell apart, a test holds the table to
// what the reads find) and the values come when the reads land; any other file offers a sort only once its own reads have proved it. A sort picked before its read lands says "Sorting".
import { useEffect, useMemo, useState } from 'preact/hooks';
import uiText from '../../../../contracts/ui_text.json';
import type { JsonObject } from '../../contracts/common';
import type { NodeChip } from '../../contracts/ui';
import { FLAG_ORDER } from '../../insights/flags';
import { readQueue } from '../../insights/queue';
import { sicSection } from '../../insights/sectors';
import type { RelateEngine } from '../engine';

export type SortId = 'name' | 'number' | 'sector' | 'status' | 'country' | 'newest' | 'oldest' | 'flags' | 'owners' | 'chain';
type Key = string | number | null;
type Query = NonNullable<RelateEngine['query']>;

/** What each read of the file gave. A field that is absent was not read (no Relate to ask, or the read failed): the sorts that need it are not offered. */
export interface Facts {
  base?: ReadonlyMap<string, { sic: string[]; status: string | null; incorporated: string | null; origin: string | null; owners: number }>;
  /** The longest ownership chain above a company, in layers; only the companies with a chain of two or more are in it. */
  chain?: ReadonlyMap<string, number>;
  /** How many of the nine Insights flags each flagged company carries. */
  flags?: ReadonlyMap<string, number>;
  /** Every read has answered or failed: what is missing now will not come. */
  settled?: true;
}

interface Sort {
  id: SortId;
  label: string;
  /** Biggest first. */
  desc?: true;
  key(company: NodeChip, facts: Facts): Key;
  /** The small grey line under the name: the value the list is sorted on. */
  note(company: NodeChip, facts: Facts): string | null;
  /** The grey line of a company with no value. */
  none?: string;
  /** The read whose answer the sort orders by. Name and number need none: the page's own list holds them. */
  needs?: 'base' | 'chain' | 'flags';
}

const compareText = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const names = uiText.insights.strip.sectors.names as Record<string, string>;
const statusWords = uiText.insights.strip.status.words as Record<string, string>;
const day = (iso: string) => `Incorporated ${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const place = (slug: string) => slug.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const fact = (company: NodeChip, facts: Facts) => facts.base?.get(company.id);
const same = (company: NodeChip) => (company.sub && company.sub !== company.text ? company.sub : null);

/** In the order of the select. */
export const SORTS: readonly Sort[] = [
  { id: 'name', label: 'Company name', key: c => c.text, note: same },
  { id: 'number', label: 'Company number', key: c => c.sub ?? c.id, note: same },
  { id: 'sector', label: 'Sector (SIC)', needs: 'base', none: names.none!, key: (c, f) => fact(c, f)?.sic[0] ?? null, note: (c, f) => {
    const code = fact(c, f)?.sic[0];
    return code ? `${code} · ${names[sicSection(code)]}` : null;
  } },
  { id: 'status', label: 'Status', needs: 'base', key: (c, f) => fact(c, f)?.status ?? null, note: (c, f) => { const s = fact(c, f)?.status; return s ? statusWords[s] ?? s : null; } },
  { id: 'country', label: 'Country', needs: 'base', key: (c, f) => fact(c, f)?.origin ?? null, note: (c, f) => { const o = fact(c, f)?.origin; return o ? place(o) : null; } },
  { id: 'newest', label: 'Newest incorporated', needs: 'base', desc: true, key: (c, f) => fact(c, f)?.incorporated ?? null, note: (c, f) => { const d = fact(c, f)?.incorporated; return d ? day(d) : null; } },
  { id: 'oldest', label: 'Oldest incorporated', needs: 'base', key: (c, f) => fact(c, f)?.incorporated ?? null, note: (c, f) => { const d = fact(c, f)?.incorporated; return d ? day(d) : null; } },
  { id: 'flags', label: 'Most flags first', needs: 'flags', desc: true, key: (c, f) => f.flags ? f.flags.get(c.id) ?? 0 : null,
    note: (c, f) => { const n = f.flags?.get(c.id) ?? 0; return n ? `${n} of ${FLAG_ORDER.length} flags` : uiText.insights.queue.none; } },
  { id: 'owners', label: 'Most owners or controllers', needs: 'base', desc: true, key: (c, f) => fact(c, f)?.owners ?? null,
    note: (c, f) => plural(fact(c, f)?.owners ?? 0, 'owner or controller', 'owners or controllers') },
  { id: 'chain', label: 'Longest chain', needs: 'chain', desc: true, none: 'No chain', key: (c, f) => f.chain ? f.chain.get(c.id) ?? null : null,
    note: (c, f) => { const n = f.chain?.get(c.id); return n ? plural(n, 'layer', 'layers') : null; } },
];

/**
 * The sorts of the files this build ships, by manifest sha: what their own reads find (browse.test.tsx holds each entry to that). Known before Relate has started in the tab,
 * which on the demo takes seconds. The demo's companies differ in all ten; nothing else is listed, so a visitor's file is never taken for one of these.
 */
const SHIPPED: Readonly<Record<string, readonly SortId[]>> = {
  '455b31ee8698d1eaa6c2314a2befea0ee9760d905b232c1fe77ea9ba1ce68eaf': ['name', 'number', 'sector', 'status', 'country', 'newest', 'oldest', 'flags', 'owners', 'chain'],
};
export const shippedSorts = (sha: string | null | undefined): readonly SortId[] | undefined => (sha ? SHIPPED[sha] : undefined);

/** Every sort the file's companies can be told apart by. Name is always there. Until the reads have all answered, `shipped` (if the file is one this build ships) stands for them. */
export const offeredSorts = (companies: readonly NodeChip[], facts: Facts, shipped?: readonly SortId[]): Sort[] =>
  SORTS.filter(sort => shipped && !facts.settled ? shipped.includes(sort.id) : sort.id === 'name' || new Set(companies.map(company => sort.key(company, facts))).size > 1);

/** True while the sort's read has not answered (and may still): its values are not there yet, so the list keeps its order and shows no value line. */
export const waitingFor = (sort: Sort, facts: Facts): boolean => !facts.settled && !!sort.needs && !facts[sort.needs];

export function orderCompanies(companies: readonly NodeChip[], facts: Facts, sort: Sort): NodeChip[] {
  const keys = new Map(companies.map(company => [company.id, sort.key(company, facts)]));
  return [...companies].sort((a, b) => {
    const ka = keys.get(a.id)!;
    const kb = keys.get(b.id)!;
    if ((ka === null) !== (kb === null)) return ka === null ? 1 : -1;
    const by = ka === null || kb === null ? 0 : (typeof ka === 'number' && typeof kb === 'number' ? ka - kb : compareText(String(ka), String(kb))) * (sort.desc ? -1 : 1);
    return by || compareText(a.text, b.text) || compareText(a.id, b.id);
  });
}

export const noteOf = (sort: Sort, company: NodeChip, facts: Facts): string | null =>
  sort.note(company, facts) ?? (sort.key(company, facts) === null ? sort.none ?? 'Not given' : null);

// ---- the reads ----
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const rowsOf = async (query: Query, id: 'browse_companies' | 'deepest_chain', signal: AbortSignal): Promise<JsonObject[] | undefined> => {
  try {
    const answer = await query({ source: 'helper', id }, {}, signal);
    return answer && !answer.truncated ? answer.rows : undefined;
  } catch {
    return undefined;
  }
};

/** The three reads, one after another (a click on a company never waits behind more than one of them); `put` gets each as it lands, then `settled`. */
export async function readFacts(query: Query, signal: AbortSignal, put: (facts: Facts) => void): Promise<void> {
  const base = await rowsOf(query, 'browse_companies', signal);
  if (base) put({ base: new Map(base.flatMap(row => typeof row.id !== 'string' ? [] : [[row.id, {
    sic: Array.isArray(row.sic) ? row.sic.filter((code): code is string => typeof code === 'string') : [],
    status: text(row.status), incorporated: text(row.incorporated), origin: text(row.origin), owners: typeof row.owners === 'number' ? row.owners : 0,
  }] as const])) });
  const chain = await rowsOf(query, 'deepest_chain', signal);
  if (chain) put({ chain: new Map(chain.flatMap(row => typeof row.id === 'string' && typeof row.n === 'number' ? [[row.id, row.n] as const] : [])) });
  const ranked = signal.aborted ? null : await readQueue((ref, params) => query(ref, params, signal)).catch(() => null);
  if (ranked) put({ flags: new Map(ranked.queue.rows.map(row => [row.id, row.flags.length] as const)) });
  put({ settled: true });
}

/** The facts of the file the engine answers for, read once the list is on screen (`active`); nothing for an engine that cannot ask Relate. */
export function useFacts(engine: RelateEngine | null | undefined, active: boolean): Facts {
  const [got, setGot] = useState<{ engine: unknown; facts: Facts }>({ engine: null, facts: {} });
  useEffect(() => {
    const query = engine?.query?.bind(engine);
    if (!query || !active || (got.engine === engine && got.facts.settled)) return;
    const abort = new AbortController();
    void readFacts(query, abort.signal, facts => {
      if (!abort.signal.aborted) setGot(previous => ({ engine, facts: { ...(previous.engine === engine ? previous.facts : {}), ...facts } }));
    });
    return () => abort.abort();
  }, [engine, active]);
  return useMemo(() => (got.engine === engine ? got.facts : {}), [got, engine]);
}
