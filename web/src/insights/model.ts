import type { InsightQuery } from './queries';
import type { InsightRanBy } from './run';
import { FLAG_ORDER, FLAG_READS, idsOf, rankFlags, topFlagged, type FlagId } from './flags';
import { crowdedCompanies, shapeAddress, shapeChains, shapeGaps, shapeGroups, shapeHoldings, shapeLoops, shapeMap, shapeOffshore } from './findings';
import { shapeSectors } from './sectors';
import { CROWD_BUCKET, shapeBase, shapeRows, type InsightRows } from './shape';

export { FLAG_ORDER, WEAK_FLAGS, type FlagId } from './flags';

/** One read of the page and how it went. `text` is the Cypher exactly as sent, shown behind the card's "Relate query" toggle. */
export interface Read<T> {
  status: 'waiting' | 'not_run' | 'ok' | 'empty' | 'error';
  data: T | null;
  ranBy: InsightRanBy | null;
  ms: number | null;
  rows: number | null;
  /** `engine_error`: the engine answered, but a row is not the shape the shaper reads (S1, design 7.1). `failed`: the read did not complete. */
  error: 'failed' | 'too_large' | 'read_only' | 'engine_error' | null;
  text: string;
  query: string;
}

export interface Bar { key: string; values: number[]; flagged: boolean }   // labels come from ui_text by key, or from a returned name
export interface TopRow { id: string; name: string; flags: number; note: Record<string, number> | null }
export interface Kpi {
  id: 'flagged' | 'loops' | 'offshore' | 'no_controller' | 'address' | 'phoenix';
  value: number; part: number; of: number; detail: Record<string, number>; reads: InsightQuery[];
}
export interface Tile {
  id: 'loops' | 'chains' | 'offshore' | 'address' | 'phoenix' | 'holdings'; flag: FlagId; value: number;
  share: { part: number; of: number; unit: 'companies' | 'groups' }; bars: Bar[];
  /** Render the ranked rows once the queue's cohorts have all answered. */
  top: TopRow[]; facts: Record<string, number>; query: InsightQuery;
}
export interface QueueRow { rank: number; id: string; name: string; flags: FlagId[] }
export interface Strip {
  status: { key: string; companies: number }[];
  years: { year: string | null; companies: number }[];
  sectors: { section: string; all: number; flagged: number | null }[];
  bands: { band: '25_50' | '50_75' | '75_100'; shares: number; votes: number }[];
  bandFacts: { links: number; numeric: number };
}

/** One dot of the Offshore world map (owner #621 / D-55, slice M draws it). `place` is the jurisdiction as one name (the spellings of one country are rolled together by a
 *  reference table in the shaper, never in the text); for the unknown-country group `kind` is 'unknown' and `place` is ''. Counts are DISTINCT companies, so a company that two
 *  jurisdictions reach is counted in each row and once in the totals. The read is `insight_jurisdictions`; its rows give the entity, the company and the hops. */
export interface MapRow {
  place: string; kind: 'cd_ot' | 'foreign' | 'unknown';
  controllers: number; direct: number; indirectOnly: number; companies: number;
}
export interface OffshoreMap {
  /** Known jurisdictions, most companies first, then place. */
  rows: MapRow[];
  /** The controllers whose country is not stated, as a row of their own (not a place, not drawn as a dot); null when there are none. */
  unknown: MapRow | null;
  /** Distinct companies reached by the known places (all kinds), and by the offshore (cd_ot) kind alone. */
  totals: { places: number; controllers: number; companies: number; cdOtPlaces: number; cdOtControllers: number; cdOtCompanies: number };
  query: InsightQuery;
}

export interface InsightsModel {
  base: { companies: number; links: number } | null;
  kpis: Partial<Record<Kpi['id'], Kpi>>;
  tiles: Partial<Record<Tile['id'], Tile>>;
  /**
   * `rows`: the flagged companies, most flags first (the Flagged figure, the tiles' worst three and the sectors read them); `total` is their count. `all`: EVERY company of the
   * file, those rows first and then the unflagged ones by ID, ranks running on (the list "Which companies first?", OWNER-963: it lists all of them, as its heading says).
   */
  queue: { rows: QueueRow[]; all: QueueRow[]; total: number; byFlag: Record<FlagId, number>; max: number } | null;
  strip: Partial<Strip>;
  /** The world map of the Offshore card; null until `insight_jurisdictions` came back ok. */
  map: OffshoreMap | null;
}

export const emptyModel = (): InsightsModel => ({ base: null, kpis: {}, tiles: {}, queue: null, strip: {}, map: null });

/** Each piece uses the successful rows it needs from the current load. */
export function buildModel(raw: InsightRows, base: InsightsModel['base'] = shapeBase(raw)): InsightsModel {
  const model = emptyModel();
  model.base = base;
  const rows = shapeRows(raw);
  const companies = rows.insight_companies;
  const loops = rows.insight_loops && shapeLoops(rows.insight_loops);
  const chains = rows.insight_chains && shapeChains(rows.insight_chains);
  const offshore = rows.insight_offshore && shapeOffshore(rows.insight_offshore);
  const address = rows.insight_address && shapeAddress(rows.insight_address);
  const groups = rows.insight_groups && shapeGroups(rows.insight_groups);
  const holdings = rows.insight_holdings && shapeHoldings(rows.insight_holdings);
  const gaps = rows.insight_gaps && shapeGaps(rows.insight_gaps);
  const queue = companies ? rankFlags({
    loop: loops?.members,
    chain: chains?.members,
    offshore: offshore?.members,
    address: crowdedCompanies(companies),
    phoenix: groups?.members,
    holding: holdings?.members,
    psc: gaps?.unidentified,
    match: rows.insight_matches && idsOf(rows.insight_matches),
    officer: rows.insight_officers && idsOf(rows.insight_officers),
  }, companies) : null;

  model.queue = queue;
  if (rows.insight_status) model.strip.status = rows.insight_status;
  if (rows.insight_years) model.strip.years = rows.insight_years;
  if (companies) model.strip.sectors = shapeSectors(companies, queue && idsOf(queue.rows));
  if (rows.insight_bands) {
    const bands = rows.insight_bands[0];
    model.strip.bands = bands?.bands ?? [];
    model.strip.bandFacts = { links: bands?.links ?? 0, numeric: bands?.numeric ?? 0 };
  }
  if (rows.insight_jurisdictions) model.map = shapeMap(rows.insight_jurisdictions);

  if (!base) return model;
  const kpi = (id: Kpi['id'], value: number, reads: InsightQuery[], detail: Kpi['detail'] = {}, part = value) => {
    model.kpis[id] = { id, value, part, of: base.companies, detail, reads };
  };
  if (queue) kpi('flagged', queue.total, FLAG_ORDER.map((flag) => FLAG_READS[flag]), { flags: FLAG_ORDER.length });
  if (loops) kpi('loops', loops.count, ['insight_loops'], { companies: loops.members.size }, loops.members.size);
  if (offshore) kpi('offshore', offshore.members.size, ['insight_offshore'], offshore.facts);
  if (gaps) kpi('no_controller', gaps.count, ['insight_gaps'], { unidentified: gaps.unidentified.size });
  if (address) kpi('address', address.count, ['insight_address']);
  if (groups) kpi('phoenix', groups.mixed.length, ['insight_groups'], { companies: groups.members.size, groups: groups.groups }, groups.members.size);

  const companyNames = new Map((companies ?? []).map(({ id, name }) => [id, name ?? id]));
  const flagCounts = new Map((queue?.rows ?? []).map(({ id, flags }) => [id, flags.length]));
  const tile = (id: Tile['id'], flag: FlagId, value: number, bars: Bar[], facts: Tile['facts'], opts: {
    query?: InsightQuery; share?: Tile['share']; top?: TopRow[];
  } = {}) => {
    model.tiles[id] = {
      id, flag, value, bars, facts,
      query: opts.query ?? FLAG_READS[flag],
      share: opts.share ?? { part: value, of: base.companies, unit: 'companies' },
      top: queue ? opts.top ?? topFlagged(queue, flag) : [],
    };
  };
  if (loops) tile('loops', 'loop', loops.count, loops.bars, { total: loops.members.size },
    { share: { part: loops.members.size, of: base.companies, unit: 'companies' } });
  if (chains) tile('chains', 'chain', chains.members.size, chains.bars, chains.facts);
  if (offshore) tile('offshore', 'offshore', offshore.members.size, offshore.bars, offshore.facts);
  if (address && queue && companies) {
    const buckets = new Map(companies.map(({ id, address }) => [id, address]));
    const overlap = (bucket: string) => queue.rows.filter(({ id, flags }) =>
      buckets.get(id) === bucket && flags.some((flag) => flag !== 'address')).length;
    tile('address', 'address', address.count, address.bars, {
      other_flag: overlap(CROWD_BUCKET), single_other_flag: overlap('1'), single: address.single,
    }, { query: 'insight_address' });
  }
  if (groups) tile('phoenix', 'phoenix', groups.mixed.length, groups.bars, { companies: groups.members.size }, {
    share: { part: groups.mixed.length, of: groups.groups, unit: 'groups' },
    top: groups.mixed.slice(0, 3).map(({ id, name, active, size }) => ({
      id, name, flags: flagCounts.get(id) ?? 0, note: { active, size },
    })),
  });
  if (holdings) tile('holdings', 'holding', holdings.members.size, holdings.bars, holdings.facts, {
    top: holdings.widest.map(({ id, below }) => ({
      id, name: companyNames.get(id) ?? id, flags: flagCounts.get(id) ?? 0, note: { below },
    })),
  });
  return model;
}
