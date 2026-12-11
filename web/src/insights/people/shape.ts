import type { JsonObject } from '../../contracts/common';
import { RelateTabError } from '../../core/relate/runner';
import type { Bar, TopRow } from '../model';
import { PEOPLE_TEXTS, type PeopleQuery } from './texts';

type SingleQuery = Exclude<PeopleQuery, 'people_nat_all' | 'people_nat_behind'>;

export interface PeopleTile {
  id: 'layers' | 'officers' | 'deep' | 'abroad' | 'mix';
  value: number | null;
  share: { part: number; of: number } | null;
  bars: Bar[];
  top: (TopRow & { residence?: string })[];
  facts: Record<string, number>;
  query: PeopleQuery;
}

function bad(field: string): never {
  throw new RelateTabError('engine_error', null, `Invalid People result field: ${field}.`);
}

function objectOf(value: unknown): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return bad('row');
  return value as JsonObject;
}

function nameOf(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) return bad(field);
  return value;
}

function count(value: unknown, field: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) return bad(field);
  return value;
}

function rule(text: string, pattern: RegExp): number {
  return count(Number(text.match(pattern)?.[1]), 'query rule', 1);
}

const depthCap = (text: string) => rule(text, /\*1\.\.(\d+)\]/);
const bar = (key: string, ...values: number[]): Bar => ({ key, values, flagged: false });
const byName = (a: string, b: string) => a < b ? -1 : Number(a > b);
const displayRow = (row: JsonObject) => ({ id: nameOf(row.id, 'id'), name: nameOf(row.name, 'name') });

function shapeLayers(rows: readonly JsonObject[], text: string): PeopleTile {
  const buckets = [['2', 2], ['3-4', 4], ['5-9', 9], ['10+', Infinity]] as const;
  const people = rows.map((row) => {
    const reached = count(row.reached, 'reached', 2);
    return { ...displayRow(row), flags: reached, note: { direct: count(row.direct, 'direct', 1, reached) } };
  });
  const counts = buckets.map(() => 0);
  for (const p of people) {
    const index = buckets.findIndex(([, limit]) => p.flags <= limit);
    counts[index]!++;
  }
  return {
    id: 'layers', query: 'people_layers', value: people.length, share: null,
    bars: buckets.map(([key], i) => bar(key, counts[i]!)), top: people.slice(0, 3), facts: { cap: depthCap(text) },
  };
}

function shapeOfficers(rows: readonly JsonObject[], text: string): PeopleTile {
  const boardsMin = rule(text, /boards >= (\d+)/);
  type Officer = TopRow & { note: { boards: number } };
  const people: Officer[] = [];
  const firms: { boards: number; nominee: number }[] = [];
  for (const row of rows) {
    const { labels } = row;
    if (!Array.isArray(labels) || !labels.every((label) => typeof label === 'string')) bad('labels');
    const kinds = labels.filter((label) => label === 'Person' || label === 'Entity' || label === 'Company');
    if (kinds.length !== 1) bad('labels');
    const boards = count(row.boards, 'boards', 1);
    const nominee = count(row.nominee, 'nominee');
    if (kinds[0] === 'Person') {
      people.push({ ...displayRow(row), flags: nominee, note: { boards } });
    } else {
      nameOf(row.id, 'id');
      if (row.name !== null) nameOf(row.name, 'name');
      firms.push({ boards, nominee });
    }
  }
  const nominees = people.filter((p) => p.flags > 0);
  const serialPeople = people.filter((p) => p.note.boards >= boardsMin).length;
  const serialFirms = firms.filter((firm) => firm.boards >= boardsMin).length;
  const top = nominees.sort((a, b) => b.flags - a.flags || b.note.boards - a.note.boards || byName(a.id, b.id));
  return {
    id: 'officers', query: 'people_officers', value: nominees.length, share: null,
    bars: [bar('person', serialPeople, nominees.length), bar('firm', serialFirms, firms.filter((firm) => firm.nominee > 0).length)],
    top: top.slice(0, 3), facts: { boardsMin, serialFirms },
  };
}

function shapeDeep(rows: readonly JsonObject[], text: string): PeopleTile {
  const minDepth = rule(text, /depth >= (\d+)/);
  const cap = depthCap(text);
  const counts = new Map<number, number>();
  let maxDepth = minDepth;
  const people = rows.map((row) => {
    const depth = count(row.depth, 'depth', minDepth, cap);
    counts.set(depth, (counts.get(depth) ?? 0) + 1);
    maxDepth = Math.max(maxDepth, depth);
    return { ...displayRow(row), flags: depth, note: null };
  });
  const bars = Array.from({ length: maxDepth - minDepth + 1 }, (_, i) => {
    const depth = minDepth + i;
    return bar(String(depth), counts.get(depth) ?? 0);
  });
  return {
    id: 'deep', query: 'people_deep', value: people.length, share: null, bars, top: people.slice(0, 3),
    facts: { minDepth, maxDepth, cap },
  };
}

function shapeAbroad(rows: readonly JsonObject[]): PeopleTile {
  let mapped = 0;
  let unmapped = 0;
  let unknown = 0;
  let abroad = 0;
  const counts = new Map<string, number>();
  const pairs = [];
  for (const row of rows) {
    const people = count(row.people, 'people', 1);
    if (typeof row.abroad !== 'boolean' || typeof row.unmapped !== 'boolean' || (row.abroad && row.unmapped)) bad('comparison');
    if (row.nationality === null) {
      if (row.residence !== null || row.abroad || row.unmapped) bad('comparison');
      unknown += people;
      continue;
    }
    const nationality = nameOf(row.nationality, 'nationality');
    const residence = nameOf(row.residence, 'residence');
    if (row.unmapped) {
      unmapped += people;
      continue;
    }
    mapped += people;
    if (row.abroad) {
      abroad += people;
      counts.set(nationality, (counts.get(nationality) ?? 0) + people);
      pairs.push({ id: JSON.stringify([nationality, residence]), name: nationality, residence, flags: people, note: null });
    }
  }
  const facts = { mapped, unmapped, unknown };
  if (!mapped || unmapped) return { id: 'abroad', query: 'people_abroad', value: null, share: null, bars: [], top: [], facts };
  const ranked = [...counts].sort(([a, x], [b, y]) => y - x || byName(a, b));
  const bars = ranked.slice(0, 5).map(([key, people]) => bar(key, people));
  if (ranked.length > 5) bars.push(bar('other', ranked.slice(5).reduce((total, [, people]) => total + people, 0)));
  return {
    id: 'abroad', query: 'people_abroad', value: abroad, share: { part: abroad, of: mapped }, bars,
    top: pairs.sort((a, b) => b.flags - a.flags || byName(a.name, b.name) || byName(a.residence, b.residence)).slice(0, 3),
    facts,
  };
}

const shapers = {
  people_layers: shapeLayers,
  people_officers: shapeOfficers,
  people_deep: shapeDeep,
  people_abroad: shapeAbroad,
} satisfies Record<SingleQuery, (rows: readonly JsonObject[], text: string) => PeopleTile>;

/** Shape a complete read. An empty read has no tile. */
export function shapePeople(id: SingleQuery, rows: readonly unknown[], text: string = PEOPLE_TEXTS[id]): PeopleTile | null {
  return rows.length ? shapers[id](rows.map(objectOf), text) : null;
}

const nationalityOf = (value: unknown) => value === null ? null : nameOf(value, 'nationality');

function mixTotals(rows: readonly unknown[]): Map<string | null, number> {
  const totals = new Map<string | null, number>();
  for (const value of rows) {
    const row = objectOf(value);
    const nationality = nationalityOf(row.nationality);
    if (totals.has(nationality)) bad('duplicate nationality');
    totals.set(nationality, count(row.people, 'people', 1));
  }
  return totals;
}

function mixPerson(value: unknown) {
  const row = objectOf(value);
  return {
    company: nameOf(row.company, 'company'), person: nameOf(row.person, 'person'), nationality: nationalityOf(row.nationality),
  };
}

/** Validate each complete People answer before it is exposed as a successful read. */
export function validatePeopleRows(id: PeopleQuery, rows: readonly JsonObject[]): void {
  if (id === 'people_nat_all') mixTotals(rows);
  else if (id === 'people_nat_behind') rows.forEach(mixPerson);
  else shapePeople(id, rows);
}

/** Join two complete reads to the Insights cohort. Keep missing nationalities as aggregate counts. */
export function shapeMix(all: readonly unknown[], behind: readonly unknown[], flaggedCompanies: ReadonlySet<string>): PeopleTile | null {
  if (!all.length || !behind.length) return null;
  const totals = mixTotals(all);
  const people = new Map<string, string | null>();
  for (const value of behind) {
    const { company, person, nationality } = mixPerson(value);
    if (flaggedCompanies.has(company)) people.set(person, nationality);
  }
  const flagged = new Map<string | null, number>();
  for (const nationality of people.values()) {
    flagged.set(nationality, (flagged.get(nationality) ?? 0) + 1);
  }
  const bars = [...totals].flatMap(([key, total]) => key === null ? [] : [bar(key, total, flagged.get(key) ?? 0)]);
  const allPeople = [...totals.values()].reduce((sum, n) => sum + n, 0);
  const allUnknown = totals.get(null) ?? 0;
  const flaggedUnknown = flagged.get(null) ?? 0;
  const known = allPeople - allUnknown;
  const value = people.size - flaggedUnknown;
  return {
    id: 'mix', query: 'people_nat_all', value, share: known ? { part: value, of: known } : null,
    bars, top: [], facts: { all: allPeople, flagged: people.size, allUnknown, flaggedUnknown },
  };
}
