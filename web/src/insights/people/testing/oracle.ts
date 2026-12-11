// Test-only oracle for the People cards: plain graph walks over the snapshot rows, written WITHOUT Cypher, so a wrong text and a wrong engine cannot
// agree with it by accident. Nothing in the app imports this file. Input is the snapshot as projectSnapshot (nodeEngine.testutil) returns it:
// `nodes.Person` rows (id, display, nationality, not_ranked), `rels.CONTROLS` and `rels.OFFICER_OF` rows (src, dst).
import type { JsonObject } from '../../../contracts/common';

export interface PackRows { nodes: Record<string, JsonObject[]>; rels: Record<string, JsonObject[]> }

/** The cap on a control path, as the texts' `*1..8`. */
export const CAP = 8;
/** The People cards' thresholds, as the texts say them. */
export const DEEP_MIN = 3;

/** The home countries expected for the nationalities in the two sample files. */
export const HOME_COUNTRY: Readonly<Record<string, string>> = {
  American: 'United States', Belgian: 'Belgium', British: 'United Kingdom', Canadian: 'Canada',
  Danish: 'Denmark', Dutch: 'Netherlands', French: 'France', German: 'Germany', Irish: 'Ireland',
  Italian: 'Italy', Manx: 'Isle of Man', Norwegian: 'Norway', Portuguese: 'Portugal',
  Singaporean: 'Singapore', Spanish: 'Spain', Swedish: 'Sweden', Swiss: 'Switzerland',
};

const str = (v: unknown): string => String(v);
const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** CONTROLS as a map: source id to its distinct target companies (a company controls and is controlled; a Person only controls). */
function controlsOut(p: PackRows): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  for (const r of p.rels.CONTROLS!) {
    const set = out.get(str(r.src)) ?? new Set<string>();
    set.add(str(r.dst));
    out.set(str(r.src), set);
  }
  return new Map([...out].map(([k, v]) => [k, [...v]]));
}

/** Every company a start node reaches by 1 to `cap` CONTROLS links (breadth first: the first time a node is seen is its shortest path). */
function reach(out: Map<string, string[]>, start: string, cap: number): Set<string> {
  const seen = new Set<string>();
  let frontier = [start];
  for (let depth = 1; depth <= cap && frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const n of frontier) for (const d of out.get(n) ?? []) if (!seen.has(d)) { seen.add(d); next.push(d); }
    frontier = next;
  }
  return seen;
}

const ranked = (p: PackRows): JsonObject[] => p.nodes.Person!.filter((x) => x.not_ranked !== true);

/** Card 1: people with a company reached through another company: the companies they control directly, and every company they reach. */
export function layersOracle(p: PackRows, cap: number = CAP): { id: string; name: string; direct: number; reached: number }[] {
  const out = controlsOut(p);
  const rows: { id: string; name: string; direct: number; reached: number }[] = [];
  for (const person of ranked(p)) {
    const id = str(person.id);
    const direct = out.get(id) ?? [];
    if (!direct.some((d) => (out.get(d) ?? []).length > 0)) continue; // no Person -> Company -> Company path
    rows.push({ id, name: str(person.display), direct: direct.length, reached: reach(out, id, cap).size });
  }
  return rows.sort((a, b) => b.reached - a.reached || byId(a, b));
}

/** The longest path from `start` that never visits a node twice and has at most `cap` links. */
function longestSimple(out: Map<string, string[]>, start: string, cap: number): number {
  let best = 0;
  const onPath = new Set<string>([start]);
  const walk = (node: string, length: number): void => {
    if (length > best) best = length;
    if (length === cap) return;
    for (const d of out.get(node) ?? []) {
      if (onPath.has(d)) continue;
      onPath.add(d);
      walk(d, length + 1);
      onPath.delete(d);
    }
  };
  walk(start, 0);
  return best;
}

/** Card 4: people whose longest simple control path (at most `cap` links) has `min` links or more. */
export function deepOracle(p: PackRows, cap: number = CAP, min: number = DEEP_MIN): { id: string; name: string; depth: number }[] {
  const out = controlsOut(p);
  const rows: { id: string; name: string; depth: number }[] = [];
  for (const person of ranked(p)) {
    const depth = longestSimple(out, str(person.id), cap);
    if (depth >= min) rows.push({ id: str(person.id), name: str(person.display), depth });
  }
  return rows.sort((a, b) => b.depth - a.depth || byId(a, b));
}

/** Card 6: every (company, person, nationality) where the person controls the company through up to `cap` links or is one of its officers, each once. */
export function behindOracle(p: PackRows, cap: number = CAP): { company: string; person: string; nationality: string | null }[] {
  const out = controlsOut(p);
  const pairs = new Map<string, { company: string; person: string; nationality: string | null }>();
  const add = (company: string, person: JsonObject): void => {
    const nationality = typeof person.nationality === 'string' ? person.nationality : null;
    pairs.set(`${company}\u0000${str(person.id)}`, { company, person: str(person.id), nationality });
  };
  const people = new Map(p.nodes.Person!.map((x) => [str(x.id), x]));
  for (const person of people.values()) for (const c of reach(out, str(person.id), cap)) add(c, person);
  for (const r of p.rels.OFFICER_OF!) {
    const person = people.get(str(r.src));
    if (person) add(str(r.dst), person);
  }
  return [...pairs.values()].sort((a, b) => (a.company < b.company ? -1 : a.company > b.company ? 1 : a.person < b.person ? -1 : 1));
}

/** Cards 5 and 6 (first read): the people per nationality (null is the people with none), most first, then by name. */
export function nationalityOracle(p: PackRows): { nationality: string | null; people: number }[] {
  const n = new Map<string | null, number>();
  for (const x of p.nodes.Person!) {
    const k = typeof x.nationality === 'string' ? x.nationality : null;
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return [...n].map(([nationality, people]) => ({ nationality, people })).sort((a, b) => b.people - a.people || (str(a.nationality) < str(b.nationality) ? -1 : 1));
}

/** Card 5 counts people who live outside their nationality's home country. A nationality or residence outside the owner's map is unmapped. */
export function abroadOracle(p: PackRows, homes: Record<string, string>): { people: number; abroad: number; unmapped: number; unknown: number } {
  const residences = new Set(Object.values(homes));
  let people = 0, abroad = 0, unmapped = 0, unknown = 0;
  for (const x of p.nodes.Person!) {
    if (typeof x.nationality !== 'string') {
      unknown++;
      continue;
    }
    if (typeof x.country_of_residence !== 'string') continue;
    people++;
    if (!Object.hasOwn(homes, x.nationality) || !residences.has(x.country_of_residence)) unmapped++;
    else if (homes[x.nationality] !== x.country_of_residence) abroad++;
  }
  return { people, abroad, unmapped, unknown };
}
