// Test-only (slice S0, for lanes B, C and D): a SENTINEL InsightsModel whose numbers are made up and recognisable (77xx), so a page test can prove that every digit it shows comes
// from the model and not from a typed constant, and a fake InsightRead that answers every read with sentinel rows of the REAL columns (the probe harness holds the columns equal to
// the real engine's). Nothing in the app imports this file.
import type { JsonObject } from '../../contracts/common';
import { HELPER_TEXTS } from '../../core/relate/exec';
import type { FixedRef } from '../../core/relate/runner';
import type { CompanyGraphQuery } from '../queries';
import { FLAG_ORDER, type FlagId, type InsightsModel } from '../model';
import { insightRead, type InsightRanBy, type InsightRead, type RecordId } from '../run';

const byFlag = Object.fromEntries(FLAG_ORDER.map((f, i) => [f, 7700 + 11 * (i + 1)])) as Record<FlagId, number>;

/** Every figure is a sentinel (7711, 7722, ...). It is a full model: every piece present. */
export const SENTINEL_MODEL: InsightsModel = {
  base: { companies: 7701, links: 7702 },
  kpis: {
    flagged: { id: 'flagged', value: 7711, part: 7711, of: 7701, detail: { flags: 9 }, reads: ['insight_status'] },
    loops: { id: 'loops', value: 7722, part: 7722, of: 7701, detail: { companies: 7723 }, reads: ['insight_loops'] },
    offshore: { id: 'offshore', value: 7733, part: 7733, of: 7701, detail: { controllers: 7734 }, reads: ['insight_offshore'] },
    no_controller: { id: 'no_controller', value: 7744, part: 7744, of: 7701, detail: { unidentified: 7745 }, reads: ['insight_gaps'] },
    address: { id: 'address', value: 7755, part: 7755, of: 7701, detail: {}, reads: ['insight_address'] },
    phoenix: { id: 'phoenix', value: 7766, part: 7766, of: 7701, detail: { companies: 7767, groups: 7768 }, reads: ['insight_groups'] },
  },
  tiles: {
    loops: { id: 'loops', flag: 'loop', value: 7722, share: { part: 7722, of: 7701, unit: 'companies' }, bars: [{ key: 'loops_2', values: [7771, 7772], flagged: true }], top: [{ id: 'c:S1', name: 'Sentinel One Ltd', flags: 3, note: null }], facts: { total: 7773 }, query: 'insight_loops' },
    chains: { id: 'chains', flag: 'chain', value: 7774, share: { part: 7774, of: 7701, unit: 'companies' }, bars: [{ key: 'depth_4', values: [7775], flagged: true }], top: [{ id: 'c:S2', name: 'Sentinel Two Ltd', flags: 2, note: null }], facts: { exact: 7776 }, query: 'insight_chains' },
    offshore: { id: 'offshore', flag: 'offshore', value: 7733, share: { part: 7733, of: 7701, unit: 'companies' }, bars: [{ key: 'Sentinelia', values: [7777, 7778, 7779], flagged: true }], top: [], facts: { controllers: 7734 }, query: 'insight_offshore' },
    address: { id: 'address', flag: 'address', value: 7755, share: { part: 7755, of: 7701, unit: 'companies' }, bars: [{ key: '20+', values: [7780], flagged: true }], top: [], facts: { other_flag: 7781 }, query: 'insight_address' },
    phoenix: { id: 'phoenix', flag: 'phoenix', value: 7766, share: { part: 7766, of: 7782, unit: 'groups' }, bars: [{ key: 'mix_both', values: [7783], flagged: true }], top: [{ id: 'c:S3', name: 'Sentinel Three Ltd', flags: 1, note: { active: 7784, size: 7785 } }], facts: {}, query: 'insight_groups' },
    holdings: { id: 'holdings', flag: 'holding', value: 7786, share: { part: 7786, of: 7701, unit: 'companies' }, bars: [{ key: 'below_1', values: [7787, 7788], flagged: false }], top: [], facts: { dormant: 7789, micro: 7790 }, query: 'insight_holdings' },
  },
  queue: {
    rows: [{ rank: 1, id: 'c:S1', name: 'Sentinel One Ltd', flags: ['loop', 'chain', 'officer'] }, { rank: 2, id: 'c:S2', name: 'Sentinel Two Ltd', flags: ['chain'] }],
    all: [{ rank: 1, id: 'c:S1', name: 'Sentinel One Ltd', flags: ['loop', 'chain', 'officer'] }, { rank: 2, id: 'c:S2', name: 'Sentinel Two Ltd', flags: ['chain'] }, { rank: 3, id: 'c:S3', name: 'Sentinel Three Ltd', flags: [] }],
    total: 7791, byFlag, max: 3,
  },
  strip: {
    status: [{ key: 'active', companies: 7792 }, { key: 'dissolved', companies: 7793 }],
    years: [{ year: '1901', companies: 7794 }, { year: '1902', companies: 7795 }],
    sectors: [{ section: 'G', all: 7796, flagged: 7797 }],
    bands: [{ band: '25_50', shares: 7798, votes: 7799 }],
    bandFacts: { links: 7702, numeric: 7800 },
  },
  map: {
    rows: [{ place: 'Sentinelia', kind: 'foreign', controllers: 7801, direct: 7802, indirectOnly: 7803, companies: 7804 }, { place: 'Isle of Sentinel', kind: 'cd_ot', controllers: 7805, direct: 7806, indirectOnly: 7807, companies: 7808 }],
    unknown: { place: '', kind: 'unknown', controllers: 7809, direct: 7810, indirectOnly: 0, companies: 7810 },
    totals: { places: 2, controllers: 7851, companies: 7852, cdOtPlaces: 1, cdOtControllers: 7853, cdOtCompanies: 7854 },
    query: 'insight_jurisdictions',
  },
};

/** Sentinel rows of each read, with the real column names of its text. */
export const SENTINEL_ROWS: Record<RecordId | CompanyGraphQuery, JsonObject[]> = {
  counts_nodes: [{ l: ['Company', 'Named'], k: 7701 }, { l: ['Person'], k: 7890 }],
  counts_rels: [{ t: 'CONTROLS', k: 7702 }, { t: 'OFFICER_OF', k: 7860 }],
  insight_status: [{ status: 'active', companies: 7792 }, { status: 'dissolved', companies: 7793 }],
  insight_years: [{ year: '1901', companies: 7794 }, { year: '1902', companies: 7795 }],
  insight_bands: [{ links: 7702, shares_25_50: 7811, votes_25_50: 7812, shares_50_75: 7813, votes_50_75: 7814, shares_75_100: 7815, votes_75_100: 7816, numeric: 7800 }],
  insight_address: [{ bucket: '1', companies: 7820 }, { bucket: '20+', companies: 7755 }],
  insight_companies: [{ id: 'c:S1', name: 'Sentinel One Ltd', status: 'active', address: '20+', sic: ['47110'] }, { id: 'c:S2', name: 'Sentinel Two Ltd', status: 'dissolved', address: '1', sic: ['86900'] }],
  insight_loops: [{ nodes: ['c:S1', 'c:S2', 'c:S1'], names: ['Sentinel One Ltd', 'Sentinel Two Ltd', 'Sentinel One Ltd'], edges: ['r:S12', 'r:S21'] }],
  insight_chains: [{ id: 'c:S2', depth: 4 }],
  insight_offshore: [{ country: 'Isle of Sentinel', entity: 'e:S9', id: 'c:S1', hops: 1 }],
  insight_jurisdictions: [{ country: 'Sentinelia', class: 'foreign', entity: 'e:S8', id: 'c:S2', hops: 2 }, { country: '', class: 'unknown', entity: 'e:S7', id: 'c:S3', hops: 1 }],
  insight_groups: [{ id: 'c:S1', name: 'Sentinel One Ltd', status: 'active', peers: ['c:S3'], root: true, below: 1 }, { id: 'c:S3', name: 'Sentinel Three Ltd', status: 'liquidation', peers: ['c:S1'], root: false, below: 0 }],
  insight_holdings: [{ id: 'c:S1', accounts: 'dormant', below: 3 }],
  insight_gaps: [{ id: 'c:S3', linked: false, unidentified: true }],
  insight_officers: [{ id: 'c:S2' }],
  insight_matches: [{ id: 'c:S3' }],
  insight_company_up: [{ ids: ['p:S5', 'c:S1'], labels: [['Person'], ['Company', 'Named']], names: ['Sentinel P.', 'Sentinel One Ltd'], countries: [null, null], edges: ['r:S51'], bands: [['shares_75_100']] }],
  insight_company_down: [{ id: 'r:S12', dst: 'c:S2', name: 'Sentinel Two Ltd', bands: ['shares_25_50'] }],
};

/** A fake read: the sentinel rows of the read the ref names (or `rows`), a given time, and a log of what it was asked. It refuses a ref outside the Insights reads. */
export function fakeInsightRead(opts: { ms?: number | null; rows?: Partial<Record<RecordId | CompanyGraphQuery, JsonObject[]>>; by?: InsightRanBy } = {}): { read: InsightRead; asked: { ref: FixedRef; params: JsonObject }[] } {
  const asked: { ref: FixedRef; params: JsonObject }[] = [];
  const read = insightRead(opts.by ?? 'relate_tab', async (ref, params) => {
    asked.push({ ref, params });
    const id = ref.source === 'helper' && Object.hasOwn(SENTINEL_ROWS, ref.id) ? (ref.id as RecordId | CompanyGraphQuery) : null;
    if (!id || !(id in HELPER_TEXTS)) throw new Error('The fake read answers only the insight reads.');
    return { rows: opts.rows?.[id] ?? SENTINEL_ROWS[id], truncated: false, ms: opts.ms === undefined ? 1 : opts.ms };
  });
  return { read, asked };
}
