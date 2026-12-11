import type { InsightsModel, TopRow } from './model';
import { compare } from './shape';
import type { ShapedRow } from './shape';
import type { InsightQuery } from './queries';

export type FlagId = 'loop' | 'chain' | 'offshore' | 'address' | 'phoenix' | 'holding' | 'psc' | 'match' | 'officer';
/** The chip order of the stills. Its length is the "9" of "n of 9" (a rule count of the page, not a data figure). */
export const FLAG_ORDER: readonly FlagId[] = ['loop', 'chain', 'offshore', 'address', 'phoenix', 'holding', 'psc', 'match', 'officer'];
/** Flags drawn as a dashed chip: a weak signal (an officer count alone is not a finding). */
export const WEAK_FLAGS: ReadonlySet<FlagId> = new Set<FlagId>(['officer']);

export const FLAG_READS: Record<FlagId, InsightQuery> = {
  loop: 'insight_loops',
  chain: 'insight_chains',
  offshore: 'insight_offshore',
  address: 'insight_companies',
  phoenix: 'insight_groups',
  holding: 'insight_holdings',
  psc: 'insight_gaps',
  match: 'insight_matches',
  officer: 'insight_officers',
};

/** The reads the ranked list waits for: one per flag (the address flag comes from the companies read). The Flagged cell and the list both say why from these. */
export const QUEUE_READS: readonly InsightQuery[] = [...new Set(Object.values(FLAG_READS))];

export type Cohorts = Record<FlagId, ReadonlySet<string> | undefined>;
export type Queue = NonNullable<InsightsModel['queue']>;
export type Company = ShapedRow<'insight_companies'>;
export const idsOf = (rows: readonly { id: string }[]): Set<string> => new Set(rows.map(({ id }) => id));

export function rankFlags(cohorts: Cohorts, companies: readonly Company[]): Queue | null {
  const flags = new Map<string, FlagId[]>();
  const counts: [FlagId, number][] = [];
  for (const flag of FLAG_ORDER) {
    const members = cohorts[flag];
    if (!members) return null;
    counts.push([flag, members.size]);
    for (const id of members) {
      const own = flags.get(id) ?? [];
      own.push(flag);
      flags.set(id, own);
    }
  }

  const names = new Map(companies.map((company) => [company.id, company.name]));
  const rows = [...flags.entries()].sort(([a, aFlags], [b, bFlags]) => bFlags.length - aFlags.length || compare(a, b))
    .map(([id, flags], i) => ({ id, flags, name: names.get(id) ?? id, rank: i + 1 }));
  // every company of the file, once: the flagged rows as ranked, then the others by ID (ranks run on)
  const flagged = new Set(rows.map(({ id }) => id));
  const rest = [...new Set(companies.map(({ id }) => id))].filter((id) => !flagged.has(id)).sort(compare);
  const all = [...rows, ...rest.map((id, i) => ({ id, flags: [], name: names.get(id) ?? id, rank: rows.length + i + 1 }))];
  return { rows, all, total: rows.length, byFlag: Object.fromEntries(counts) as Queue['byFlag'], max: rows[0]?.flags.length ?? 0 };
}

export function topFlagged(queue: Queue, flag: FlagId): TopRow[] {
  return queue.rows.filter(({ flags }) => flags.includes(flag)).slice(0, 3)
    .map(({ id, name, flags }) => ({ id, name, flags: flags.length, note: null }));
}
