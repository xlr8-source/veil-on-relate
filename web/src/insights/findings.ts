import { idsOf, type Company } from './flags';
import type { Bar, MapRow, OffshoreMap } from './model';
import { ADDRESS_BUCKETS, compare, CROWD_BUCKET, HOLDING_ACCOUNTS, MIN_CHAIN_DEPTH, MIN_HOLDING_REACH, type ShapedRow } from './shape';

function groupBy<T, K>(rows: readonly T[], key: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const existing = groups.get(k);
    if (existing) existing.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}

export type LoopMark = Pick<ShapedRow<'insight_loops'>, 'nodes' | 'edges'>;

export function shapeLoops(rows: ShapedRow<'insight_loops'>[]) {
  const loops = new Map<string, LoopMark>();
  for (const { nodes, edges } of rows) {
    const ring = nodes.slice(0, -1);
    const first = ring.reduce((at, id, i) => compare(id, ring[at]!) < 0 ? i : at, 0);
    const ordered = [...ring.slice(first), ...ring.slice(0, first)];
    const links = [...edges.slice(first), ...edges.slice(0, first)];
    const key = JSON.stringify(ordered);
    const previous = loops.get(key);
    if (!previous || compare(JSON.stringify(links), JSON.stringify(previous.edges)) < 0) {
      loops.set(key, { nodes: [...ordered, ordered[0]!], edges: links });
    }
  }
  const ordered = [...loops.entries()].sort(([a], [b]) => compare(a, b)).map(([, loop]) => loop);
  const members = new Set(ordered.flatMap(({ nodes }) => nodes));
  const bars: Bar[] = [...groupBy(ordered, ({ edges }) => edges.length)].sort(([a], [b]) => a - b)
    .map(([length, loops]) => ({
      key: `loops_${length}`, values: [loops.length, new Set(loops.flatMap(({ nodes }) => nodes)).size], flagged: true,
    }));
  return { count: ordered.length, members, bars, loops: ordered };
}

export function shapeChains(rows: ShapedRow<'insight_chains'>[]) {
  const qualifying = rows.filter(({ depth }) => depth >= MIN_CHAIN_DEPTH);
  const byDepth = groupBy(qualifying, ({ depth }) => depth);
  const exact = byDepth.get(MIN_CHAIN_DEPTH)?.length ?? 0;
  const max = qualifying.reduce((max, { depth }) => Math.max(max, depth), 0);
  const bars: Bar[] = Array.from({ length: Math.max(0, max - MIN_CHAIN_DEPTH) }, (_, i) => {
    const depth = MIN_CHAIN_DEPTH + 1 + i;
    return { key: `depth_${depth}`, values: [byDepth.get(depth)?.length ?? 0], flagged: true };
  });
  return { members: idsOf(qualifying), bars, facts: { min: MIN_CHAIN_DEPTH, exact, deeper: qualifying.length - exact, from: MIN_CHAIN_DEPTH + 1, max } };
}

const US_ALIASES = new Set(['USA', 'U.S.A.', 'Delaware', 'State of Delaware']);
const country = (name: string) => US_ALIASES.has(name) ? 'United States' : name;
type Reach = ShapedRow<'insight_offshore'>;
type Jurisdiction = ShapedRow<'insight_jurisdictions'>;

function reachCounts(rows: Reach[]) {
  const controllers = new Set(rows.map(({ entity }) => entity)).size;
  const direct = new Set(rows.filter(({ hops }) => hops === 1).map(({ id }) => id)).size;
  const companies = idsOf(rows).size;
  return { controllers, direct, indirectOnly: companies - direct, companies };
}

const biggest = (a: MapRow, b: MapRow) => b.companies - a.companies || compare(a.place, b.place);

export function shapeOffshore(rows: Reach[]) {
  const places: MapRow[] = [...groupBy(rows, (row) => country(row.country))]
    .map(([place, reached]) => ({ place, kind: 'cd_ot', ...reachCounts(reached) }));
  const bars: Bar[] = places.sort(biggest).map((row) => ({
    key: row.place, values: [row.direct, row.indirectOnly, row.controllers], flagged: true,
  }));
  return { members: idsOf(rows), bars, facts: { controllers: reachCounts(rows).controllers } };
}

export function shapeMap(rows: Jurisdiction[]): OffshoreMap {
  const known = rows.filter((row) => row.kind !== 'unknown' && row.country !== '');
  const unknown = rows.filter((row) => row.kind === 'unknown' || row.country === '');
  const offshore = known.filter((row) => row.kind === 'cd_ot');
  const places: MapRow[] = [...groupBy(known, (row) => country(row.country))]
    .map(([place, reached]) => ({
      place, kind: reached.some((row) => row.kind === 'cd_ot') ? 'cd_ot' : 'foreign', ...reachCounts(reached),
    }));
  const allCounts = reachCounts(known);
  const cdOtCounts = reachCounts(offshore);
  return {
    rows: places.sort(biggest),
    unknown: unknown.length ? { place: '', kind: 'unknown', ...reachCounts(unknown) } : null,
    totals: {
      places: places.length, controllers: allCounts.controllers, companies: allCounts.companies,
      cdOtPlaces: places.filter(({ kind }) => kind === 'cd_ot').length,
      cdOtControllers: cdOtCounts.controllers, cdOtCompanies: cdOtCounts.companies,
    },
    query: 'insight_jurisdictions',
  };
}

export function shapeAddress(rows: ShapedRow<'insight_address'>[]) {
  const counts = new Map<string, number>();
  for (const { bucket, companies } of rows) counts.set(bucket, (counts.get(bucket) ?? 0) + companies);
  const extras = [...counts.keys()].filter((key) => !(ADDRESS_BUCKETS as readonly string[]).includes(key)).sort(compare);
  const bars: Bar[] = [...ADDRESS_BUCKETS, ...extras].filter((key) => key !== 'Missing' || counts.has(key))
    .map((key) => ({ key, values: [counts.get(key) ?? 0], flagged: key === CROWD_BUCKET }));
  return { count: counts.get(CROWD_BUCKET) ?? 0, single: counts.get('1') ?? 0, bars };
}

/** The group key of each company in the answer: the lowest ID among the companies its links join, however long the chain (INSIGHTS-UPLOAD-1204). A peer the answer does not hold is skipped here; run.ts never lets such an answer through. */
function groupKeys(rows: readonly ShapedRow<'insight_groups'>[]): Map<string, string> {
  const up = new Map(rows.map(({ id }) => [id, id]));
  const find = (id: string): string => {
    let at = id;
    while (up.get(at) !== at) { const next = up.get(at)!; up.set(at, up.get(next)!); at = next; }
    return at;
  };
  for (const { id, peers } of rows) {
    for (const peer of peers) {
      if (!up.has(peer)) continue;
      const [a, b] = [find(id), find(peer)];
      if (a !== b) { const [low, high] = compare(a, b) < 0 ? [a, b] : [b, a]; up.set(high, low); }   // the lower ID stays the key
    }
  }
  return new Map(rows.map(({ id }) => [id, find(id)]));
}

export function shapeGroups(rows: ShapedRow<'insight_groups'>[]) {
  const key = groupKeys(rows);
  const groups = groupBy(rows, ({ id }) => key.get(id)!);
  const members = new Set<string>();
  const mixed = [...groups].flatMap(([grp, group]) => {
    const active = group.filter((row) => row.status === 'active').length;
    const dissolved = group.filter((row) => row.status === 'dissolved').length;
    const liquidation = group.filter((row) => row.status === 'liquidation').length;
    if (!active || !(dissolved || liquidation)) return [];
    for (const { id } of group) members.add(id);
    const lead = group.filter(({ root }) => root).sort((a, b) => b.below - a.below || compare(a.id, b.id))[0]
      ?? group.find(({ id }) => id === grp)
      ?? group.reduce((first, row) => compare(row.id, first.id) < 0 ? row : first);
    const mix = liquidation && dissolved ? 'mix_both' : liquidation ? 'mix_liquidation' : 'mix_dissolved';
    return [{ id: lead.id, name: lead.name ?? lead.id, active, size: group.length, inactive: dissolved + liquidation, mix }];
  }).sort((a, b) => b.size - a.size || b.inactive - a.inactive || compare(a.id, b.id));
  const bars: Bar[] = ['mix_liquidation', 'mix_dissolved', 'mix_both'].map((key) => ({
    key, values: [mixed.filter(({ mix }) => mix === key).length], flagged: true,
  }));
  return { groups: groups.size, mixed, members, bars };
}

const HOLDING_RANGES = [
  ['below_1', 1, 1], ['below_2', 2, 2], ['below_3_4', 3, 4], ['below_5_9', 5, 9], ['below_10_plus', 10, Infinity],
] as const;

export function shapeHoldings(rows: ShapedRow<'insight_holdings'>[]) {
  const qualifying = rows.filter(({ below }) => below >= MIN_HOLDING_REACH);
  const bars: Bar[] = HOLDING_RANGES.map(([key, lo, hi]) => ({
    key, flagged: lo >= MIN_HOLDING_REACH,
    values: HOLDING_ACCOUNTS.map((accounts) => rows.filter((row) => row.accounts === accounts && lo <= row.below && row.below <= hi).length),
  }));
  return {
    members: idsOf(qualifying), bars,
    widest: qualifying.sort((a, b) => b.below - a.below || compare(a.id, b.id)).slice(0, 3),
    facts: {
      min: MIN_HOLDING_REACH,
      dormant: qualifying.filter(({ accounts }) => accounts === 'dormant').length,
      micro: qualifying.filter(({ accounts }) => accounts === 'micro-entity').length,
    },
  };
}

export function shapeGaps(rows: ShapedRow<'insight_gaps'>[]) {
  return {
    count: rows.filter(({ linked }) => !linked).length,
    unidentified: idsOf(rows.filter((row) => row.unidentified)),
  };
}

export function crowdedCompanies(companies: Company[]): Set<string> {
  return idsOf(companies.filter((row) => row.address === CROWD_BUCKET));
}
