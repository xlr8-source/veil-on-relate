// Independent calculations from pack records, following metrics.py with bounds for path-based reads.
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import type { JsonObject } from '../../contracts/common';
import { REPO } from '../../core/relate/nodeEngine.testutil';
import type { PackLine } from '../../core/relate/protocol';
import type { Bar, FlagId, InsightsModel, Kpi, MapRow, Tile, TopRow } from '../model';

const CAP = 8;
const order: FlagId[] = ['loop', 'chain', 'offshore', 'address', 'phoenix', 'holding', 'psc', 'match', 'officer'];
const cmp = (a: string, b: string) => a === b ? 0 : a < b ? -1 : 1;
const ids = (rows: JsonObject[]) => rows.map((r) => r.id as string);
const unique = <T>(values: Iterable<T>) => [...new Set(values)];
const tally = <T>(values: T[], condition: (value: T) => boolean) => values.filter(condition).length;

export function readDemoPack(): PackLine[] {
  const directory = join(REPO, 'web', 'public', 'data', 'demo');
  const descriptor = JSON.parse(readFileSync(join(directory, 'tab-store.json'), 'utf8')) as { pack: { path: string } };
  return gunzipSync(readFileSync(join(directory, descriptor.pack.path))).toString('utf8').trimEnd().split('\n')
    .map((line) => JSON.parse(line) as PackLine);
}

function index(rows: JsonObject[], first: 'src' | 'dst', second: 'src' | 'dst'): Map<string, string[]> {
  const map = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = row[first] as string;
    if (!map.has(key)) map.set(key, new Set<string>());
    map.get(key)!.add(row[second] as string);
  }
  return new Map([...map].map(([key, targets]) => [key, [...targets]]));
}

type Neighbors = (key: string) => readonly string[];
function reachable(start: string, next: Neighbors, maxDepth = CAP): string[] {
  const reached = new Set([start]);
  let frontier = [start];
  for (let length = 1; length <= maxDepth && frontier.length; length++) {
    frontier = unique(frontier.flatMap((id) => [...next(id)])).filter((id) => !reached.has(id));
    frontier.forEach((id) => reached.add(id));
  }
  reached.delete(start);
  return [...reached];
}

function visitPaths(start: string, next: Neighbors, visit: (seen: string[], target: string) => void) {
  const paths = [[start]];
  while (paths.length) {
    const path = paths.pop()!;
    for (const target of next(path.at(-1)!)) {
      visit(path, target);
      if (path.length < CAP && !path.includes(target)) paths.push([...path, target]);
    }
  }
}

function bandFacts(control: JsonObject[]) {
  const labels = ['25_50', '50_75', '75_100'] as const;
  const filed = (row: JsonObject, key: string) => Array.isArray(row.bands) && row.bands.includes(key);
  const bands = labels.map((band) => ({
    band, shares: tally(control, (r) => filed(r, `shares_${band}`)), votes: tally(control, (r) => filed(r, `votes_${band}`)),
  }));
  const numeric = tally(control, (r) => labels.some((label) => filed(r, `shares_${label}`) || filed(r, `votes_${label}`)));
  return { bands, bandFacts: { links: control.length, numeric } };
}

// Independent lookup by two-digit division. Spaces denote divisions missing from UK SIC.
const SIC = [
  ' AAA BBBBB', 'CCCCCCCCCC', 'CCCCCCCCCC', 'CCCC DEEEE', ' FFF GGG H',
  'HHHH II JJ', 'JJJJKKK LM', 'MMMMMM NNN', 'NNN OPQQQ ', 'RRRRSSSTTU',
].join('');

function sectionOf(code: unknown): string {
  if (typeof code !== 'string' || !/^\d\d/.test(code)) return 'unmapped';
  const division = Number(code.substring(0, 2));
  const section = SIC[division];
  return section?.trim() || 'unmapped';
}

function mapMetrics(entities: JsonObject[], next: Neighbors, isCompany: (id: string) => boolean) {
  const candidates = entities.filter((r) => r.country_class !== 'uk' && r.country_class !== null);
  const reach = new Map(ids(candidates).map((id) => [id, reachable(id, next).filter(isCompany)])); // an entity that controls an entity is a stop on the way, not a company it controls
  const covered = candidates.filter((r) => reach.get(r.id as string)!.length);
  const countries = new Map<string, JsonObject[]>();
  for (const entity of covered) {
    const raw = entity.country as string | null;
    const alias = ['USA', 'U.S.A.', 'Delaware', 'State of Delaware'].includes(raw ?? '') ? 'United States' : raw;
    const place = entity.country_class === 'unknown' ? '' : alias ?? '';
    countries.set(place, [...(countries.get(place) ?? []), entity]);
  }
  const targets = (entities: JsonObject[]) => unique(ids(entities).flatMap((id) => reach.get(id)!));
  const state = (owners: JsonObject[], place: string): MapRow => {
    const direct = unique(ids(owners).flatMap((id) => [...next(id)].filter(isCompany))).length;
    const companies = targets(owners).length;
    return { place, kind: place ? owners.some((r) => r.country_class === 'cd_ot') ? 'cd_ot' : 'foreign' : 'unknown',
      controllers: owners.length, direct, indirectOnly: companies - direct, companies };
  };
  const known = [...countries.entries()].filter(([place]) => place !== '').flatMap(([, owners]) => owners);
  const cdOt = known.filter((r) => r.country_class === 'cd_ot');
  const offshore = [...countries.entries()].filter(([place]) => place !== '').map(([place, owners]) => ({ place, owners: owners.filter((r) => r.country_class === 'cd_ot') }))
    .filter(({ owners }) => owners.length).map(({ place, owners }) => state(owners, place));
  const comparePlaces = (a: MapRow, b: MapRow) => b.companies - a.companies || cmp(a.place, b.place);
  const rows = [...countries.entries()].filter(([place]) => place !== '').map(([place, owners]) => state(owners, place)).sort(comparePlaces);
  return {
    map: {
      rows, unknown: countries.has('') ? state(countries.get('')!, '') : null,
      totals: { places: rows.length, controllers: known.length, companies: targets(known).length,
        cdOtPlaces: offshore.length, cdOtControllers: cdOt.length, cdOtCompanies: targets(cdOt).length },
      query: 'insight_jurisdictions' as const,
    },
    offshore: offshore.sort(comparePlaces), offshoreTargets: targets(cdOt),
  };
}

export function oracle(lines: PackLine[]): InsightsModel {
  const records = (label: PackLine[0]) => lines.filter(([kind]) => kind === label).map(([, row]) => row);
  const companies = records('Company');
  const control = records('CONTROLS');
  const officer = records('OFFICER_OF');
  const companyIds = new Set(ids(companies));
  const company = new Map(companies.map((r) => [r.id as string, r]));
  const name = (id: string) => (company.get(id)?.name as string | null) ?? id;
  const labeling = (r: JsonObject) => (r.status as string | null) || 'Missing';
  const address = (r: JsonObject) => (r.address_shared as string | null) || 'Missing';
  const outgoing = index(control, 'src', 'dst');
  const incoming = index(control, 'dst', 'src');
  const next: Neighbors = (id) => outgoing.get(id) ?? [];
  const parents: Neighbors = (id) => incoming.get(id) ?? [];

  // Root each simple directed cycle at the lowest company ID. Node adjacency collapses parallel edges.
  const cycles: string[][] = [];
  for (const start of companyIds) {
    visitPaths(start, (id) => next(id).filter((target) => companyIds.has(target) && cmp(target, start) >= 0), (path, target) => {
      if (target === start) cycles.push(path);
    });
  }
  const depth = new Map<string, number>();
  for (const start of ids(records('Person'))) {
    visitPaths(start, next, (path, target) => {
      if (companyIds.has(target) && !path.includes(target)) depth.set(target, Math.max(depth.get(target) ?? 0, path.length));
    });
  }
  const deep = [...depth].filter(([, links]) => links >= 3);
  const max = Math.max(0, ...deep.map(([, links]) => links));

  const companyNeighbors: Neighbors = (id) => [...next(id), ...parents(id)].filter((neighbor) => companyIds.has(neighbor));
  const grouped = new Set<string>();
  const groups = new Map<string, string[]>();
  for (const id of companyIds) {
    if (grouped.has(id)) continue;
    const members = [id, ...reachable(id, companyNeighbors, Infinity)];
    for (const member of members) grouped.add(member);
    if (members.length > 1) groups.set(members.sort(cmp)[0]!, members);
  }
  const mixed = [...groups].flatMap(([key, members]) => {
    const statuses = members.map((id) => labeling(company.get(id)!));
    const active = tally(statuses, (s) => s === 'active');
    const dissolved = tally(statuses, (s) => s === 'dissolved');
    const liquidation = tally(statuses, (s) => s === 'liquidation');
    if (!active || dissolved + liquidation === 0) return [];
    const roots = members.filter((id) => !parents(id).some((parent) => parent !== id && companyIds.has(parent)));
    const descendantCount = new Map(roots.map((id) => [id, reachable(id, next).filter((x) => companyIds.has(x)).length]));
    const id = roots.sort((a, b) => descendantCount.get(b)! - descendantCount.get(a)! || cmp(a, b))[0] ?? key;
    return [{ id, members, active, inactive: dissolved + liquidation, mix: dissolved && liquidation ? 'mix_both' : dissolved ? 'mix_dissolved' : 'mix_liquidation' }];
  }).sort((a, b) => b.members.length - a.members.length || b.inactive - a.inactive || cmp(a.id, b.id));

  const allHoldings = companies.filter((r) => r.accounts === 'dormant' || r.accounts === 'micro-entity')
    .map((r) => ({ id: r.id as string, accounts: r.accounts, below: reachable(r.id as string, next).filter((x) => companyIds.has(x)).length }));
  const broad = allHoldings.filter(({ below }) => below >= 3).sort((a, b) => b.below - a.below || cmp(a.id, b.id));
  const knownOfficers = index(officer, 'src', 'dst');
  const { map, offshore, offshoreTargets } = mapMetrics(records('Entity'), next, (id) => companyIds.has(id));
  const cohorts = {
    loop: new Set(cycles.flat()),
    chain: new Set(deep.map(([id]) => id)),
    offshore: new Set(offshoreTargets),
    address: new Set(ids(companies.filter((r) => address(r) === '20+'))),
    phoenix: new Set(mixed.flatMap(({ members }) => members)),
    holding: new Set(broad.map(({ id }) => id)),
    psc: new Set(ids(companies.filter((r) => Array.isArray(r.statements) && r.statements.includes('psc-exists-but-not-identified')))),
    match: new Set(records('MAYBE_SAME').filter((r) => String(r.src).startsWith('e:')).map((r) => r.dst as string)),
    officer: new Set(officer.filter((r) => r.nominee === true || knownOfficers.get(r.src as string)!.length >= 5).map((r) => r.dst as string)),
  };
  // OWNER-963: every company, most flags first then by ID; the flagged ones are the first of them
  const everyone = [...companyIds].map((id) => ({ id, name: name(id), flags: order.filter((flag) => cohorts[flag].has(id)) }))
    .sort((a, b) => b.flags.length - a.flags.length || cmp(a.id, b.id)).map((row, i) => ({ ...row, rank: i + 1 }));
  const ranked = everyone.filter(({ flags }) => flags.length);
  const byFlag = Object.fromEntries(order.map((flag) => [flag, cohorts[flag].size])) as Record<FlagId, number>;

  const rankById = new Map(ranked.map((r) => [r.id, r]));
  const rankedIds = new Set(rankById.keys());

  const status = unique(companies.map(labeling)).map((key) => ({ key, companies: tally(companies, (r) => labeling(r) === key) }))
    .sort((a, b) => b.companies - a.companies || cmp(a.key, b.key));
  const yearOf = (r: JsonObject) => typeof r.incorporated === 'string' ? r.incorporated.slice(0, 4) : null;
  const years = unique(companies.map(yearOf)).sort((a, b) => a === null ? (b === null ? 0 : 1) : b === null ? -1 : cmp(a, b))
    .map((year) => ({ year, companies: tally(companies, (r) => yearOf(r) === year) }));
  const sections = companies.map((r) => ({ id: r.id as string, keys: Array.isArray(r.sic) && r.sic.length ? unique(r.sic.map(sectionOf)) : ['none'] }));
  const sectors = unique(sections.flatMap(({ keys }) => keys)).sort(cmp).map((section) => ({
    section, all: tally(sections, ({ keys }) => keys.includes(section)), flagged: tally(sections, ({ id, keys }) => keys.includes(section) && rankedIds.has(id)),
  }));

  function kpi(id: Kpi['id'], value: number, reads: Kpi['reads'], detail: Kpi['detail'] = {}, part = value): Kpi {
    return { id, value, part, of: companies.length, detail, reads };
  }
  function top(id: string, note: TopRow['note'] = null): TopRow {
    return { id, name: name(id), flags: rankById.get(id)?.flags.length ?? 0, note };
  }
  function tile(id: Tile['id'], flag: FlagId, query: Tile['query'], value: number, bars: Bar[], facts: Tile['facts'],
    share: Tile['share'] = { part: value, of: companies.length, unit: 'companies' },
    picks = ranked.filter(({ id }) => cohorts[flag].has(id)).slice(0, 3).map(({ id }) => top(id))): Tile {
    return { id, flag, query, value, bars, facts, share, top: picks };
  }

  const noController = tally(companies, (r) => parents(r.id as string).length === 0);
  const exact = tally(deep, ([, links]) => links === 3);
  const countAt = (bucket: string) => tally(companies, (r) => address(r) === bucket);
  const overlaps = (bucket: string) => tally(ranked, (r) => address(company.get(r.id)!) === bucket && r.flags.some((f) => f !== 'address'));
  const bar = (key: string, values: number[], flagged = true): Bar => ({ key, values, flagged });

  return {
    base: { companies: companies.length, links: control.length },
    kpis: {
      flagged: kpi('flagged', ranked.length, ['insight_loops', 'insight_chains', 'insight_offshore', 'insight_companies', 'insight_groups', 'insight_holdings', 'insight_gaps', 'insight_matches', 'insight_officers'], { flags: order.length }),
      loops: kpi('loops', cycles.length, ['insight_loops'], { companies: byFlag.loop }, byFlag.loop),
      offshore: kpi('offshore', byFlag.offshore, ['insight_offshore'], { controllers: map.totals.cdOtControllers }),
      no_controller: kpi('no_controller', noController, ['insight_gaps'], { unidentified: byFlag.psc }),
      address: kpi('address', byFlag.address, ['insight_address']),
      phoenix: kpi('phoenix', mixed.length, ['insight_groups'], { companies: byFlag.phoenix, groups: groups.size }, byFlag.phoenix),
    },
    tiles: {
      loops: tile('loops', 'loop', 'insight_loops', cycles.length, unique(cycles.map((path) => path.length)).sort((a, b) => a - b).map((length) => {
        const same = cycles.filter((path) => path.length === length);
        return bar(`loops_${length}`, [same.length, unique(same.flat()).length]);
      }), { total: byFlag.loop }, { part: byFlag.loop, of: companies.length, unit: 'companies' }),
      chains: tile('chains', 'chain', 'insight_chains', byFlag.chain, Array.from({ length: Math.max(0, max - 3) }, (_, i) =>
        bar(`depth_${i + 4}`, [tally(deep, ([, d]) => d === i + 4)])), { min: 3, exact, deeper: deep.length - exact, from: 4, max }),
      offshore: tile('offshore', 'offshore', 'insight_offshore', byFlag.offshore,
        offshore.map((r) => bar(r.place, [r.direct, r.indirectOnly, r.controllers])), { controllers: map.totals.cdOtControllers }),
      address: tile('address', 'address', 'insight_address', byFlag.address,
        ['1', '2-4', '5-19', '20+', ...(countAt('Missing') ? ['Missing'] : [])].map((key) => bar(key, [countAt(key)], key === '20+')),
        { other_flag: overlaps('20+'), single_other_flag: overlaps('1'), single: countAt('1') }),
      phoenix: tile('phoenix', 'phoenix', 'insight_groups', mixed.length,
        ['mix_liquidation', 'mix_dissolved', 'mix_both'].map((key) => bar(key, [tally(mixed, (r) => r.mix === key)])),
        { companies: byFlag.phoenix }, { part: mixed.length, of: groups.size, unit: 'groups' },
        mixed.slice(0, 3).map((row) => top(row.id, { active: row.active, size: row.members.length }))),
      holdings: tile('holdings', 'holding', 'insight_holdings', broad.length, [
        ['below_1', 1, 1], ['below_2', 2, 2], ['below_3_4', 3, 4], ['below_5_9', 5, 9], ['below_10_plus', 10, Infinity],
      ].map(([key, lo, hi]) => bar(String(key), ['dormant', 'micro-entity'].map((account) =>
        tally(allHoldings, (r) => r.accounts === account && Number(lo) <= r.below && r.below <= Number(hi))), Number(lo) >= 3)),
      { min: 3, dormant: tally(broad, (r) => r.accounts === 'dormant'), micro: tally(broad, (r) => r.accounts === 'micro-entity') },
      undefined, broad.slice(0, 3).map(({ id, below }) => top(id, { below }))),
    },
    queue: { rows: ranked, all: everyone, total: ranked.length, byFlag, max: ranked[0]?.flags.length ?? 0 },
    strip: { status, years, sectors, ...bandFacts(control) },
    map,
  };
}
