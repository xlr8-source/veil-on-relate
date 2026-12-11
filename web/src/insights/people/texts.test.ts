// The People lane's fixed read-only texts (Insights v2, owner #622 to #624, D-56). These tests read the rule constants BACK from the texts, so a
// threshold, a cap or a nationality pair cannot drift from what the page says. A small WASM store tests unfamiliar values.
// The full demo pack and CLI are covered in src/relate/people.equality.test.ts.
import { describe, expect, it } from 'vitest';
import { HELPER_TEXTS, INSIGHT_TEXTS, execOne, fixedTexts } from '../../core/relate/exec';
import { HELPER_PARAMS, planFixed } from '../../core/relate/fixed';
import { memoryDb } from '../../core/relate/nodeEngine.testutil';
import { LIMITS } from '../../core/relate/protocol';
import { PEOPLE_PARAMS, PEOPLE_QUERIES, PEOPLE_TEXTS, type PeopleQuery } from './texts';
import { shapePeople } from './shape';
import { HOME_COUNTRY } from './testing/oracle';

const IDS = (Object.keys(PEOPLE_TEXTS) as PeopleQuery[]).sort();
const text = (id: PeopleQuery): string => PEOPLE_TEXTS[id];
/** Same rule as pack.mjs BIRTH_KEY (birth, dob, born, month, year in any spelling): no People text may read such a key. */
const BIRTH_KEY = /birth|dob|born|month|year/i;
/** Every property a text reads (`alias.key`), without the literals. */
const keysRead = (id: PeopleQuery): string[] => [...new Set([...text(id).replace(/'[^']*'/g, "''").matchAll(/\b([a-z]+)\.([a-z_]+)\b/g)].map((m) => m[2]!))].sort();

describe('the People texts, as texts', () => {
  it('the six ids cover five cards (card 6 is two reads) and the run order lists each once, cheap reads first', () => {
    expect(IDS).toEqual(['people_abroad', 'people_deep', 'people_layers', 'people_nat_all', 'people_nat_behind', 'people_officers']);
    expect([...PEOPLE_QUERIES].sort()).toEqual(IDS);
    expect(new Set(PEOPLE_QUERIES).size).toBe(PEOPLE_QUERIES.length);
    expect(PEOPLE_QUERIES.slice(0, 3)).toEqual(['people_officers', 'people_abroad', 'people_nat_all']);
  });

  it('every text is read-only, one statement and has no parameter: the page joins in its own code', () => {
    for (const id of IDS) {
      expect(text(id), id).not.toMatch(/\$/);
      expect(text(id), id).not.toMatch(/;/);
      expect(text(id), id).not.toMatch(/\b(CREATE|MERGE|SET|DELETE|REMOVE|DROP|LOAD|CALL\s+db|apoc)\b/i);
      expect(text(id).startsWith('MATCH '), id).toBe(true);
      expect(PEOPLE_PARAMS[id], id).toEqual({});
    }
    expect(Object.keys(PEOPLE_PARAMS).sort()).toEqual(IDS);
  });

  it('every People read is fixed, read-only and parameter-free', () => {
    expect(Object.keys(HELPER_TEXTS).filter((id) => id.startsWith('people_')).sort()).toEqual(IDS);
    for (const id of IDS) {
      expect(fixedTexts().has(text(id)), id).toBe(true);
      expect(INSIGHT_TEXTS.has(text(id)), id).toBe(true);
      expect(HELPER_TEXTS[id], id).toBe(text(id));
      expect(HELPER_PARAMS[id], id).toEqual({});
      const ref = { source: 'helper', id } as const;
      expect(planFixed(ref, {}).steps).toEqual([{ text: text(id), params: {}, from: {} }]);
      expect(() => planFixed(ref, { unexpected: 1 })).toThrow(expect.objectContaining({ code: 'bad_params' }));
    }
  });

  it('the rule constants read back from the texts: the cap is 8, boards 5, and depth 3', () => {
    for (const id of ['people_layers', 'people_deep', 'people_nat_behind'] as const) {
      const caps = [...text(id).matchAll(/\*1\.\.(\d+)\]/g)].map((m) => Number(m[1]));
      expect(caps.length, id).toBeGreaterThan(0);
      expect(new Set(caps), id).toEqual(new Set([8]));
    }
    for (const id of IDS) for (const m of text(id).matchAll(/\*(\d*)\.\.(\d*)/g)) expect(Number(m[2]), id).toBe(8);
    expect(text('people_officers').match(/boards >= (\d+)/)?.[1]).toBe('5');
    expect(text('people_officers')).toContain('nominee > 0');
    expect(text('people_deep').match(/depth >= (\d+)/)?.[1]).toBe('3');
  });

  it('every ranking skips the one person flagged not_ranked, and a count of people does not rank anyone', () => {
    expect(text('people_layers')).toContain('NOT coalesce(p.not_ranked, false)');
    expect(text('people_deep')).toContain('NOT coalesce(o.not_ranked, false)');
    expect(text('people_officers')).toContain('NOT coalesce(o.not_ranked, false)');
    for (const id of ['people_abroad', 'people_nat_all', 'people_nat_behind'] as const) expect(text(id), id).not.toContain('not_ranked');
  });

  it('the deepest-owner text keeps its simple-path filter, and is written from its bound end (B0-3)', () => {
    expect(text('people_deep')).toContain('ALL(x IN nodes(p) WHERE single(y IN nodes(p) WHERE y = x))');
    expect(text('people_deep')).toMatch(/^MATCH \(:Company\)-\[:CONTROLS\]->\(c:Company\) WITH DISTINCT c MATCH p = \(c\)<-\[:CONTROLS\*1\.\.8\]-\(o:Person\)/);
  });

  it('the nationality-and-residence map covers both samples with each demonym listed once', () => {
    const pairs = [...text('people_abroad').matchAll(/WHEN '([^']+)' THEN '([^']+)'/g)].map((m) => [m[1]!, m[2]!] as const);
    expect(Object.fromEntries(pairs)).toEqual(HOME_COUNTRY);
    expect(pairs.length).toBe(Object.keys(HOME_COUNTRY).length);
    expect(new Set(pairs.map((p) => p[1])).size).toBe(pairs.length);
  });

  it('counts living abroad across the home countries of both samples', () => {
    const db = memoryDb();
    const run = (statement: string, params = {}) => execOne(db, statement, params, LIMITS.fixedMaxBytes).env.rows;
    for (const [nationality, residence] of Object.entries(HOME_COUNTRY)) {
      run('CREATE (:Person {nationality: $nationality, country_of_residence: $residence})', { nationality, residence });
    }
    run('CREATE (:Person {nationality: "British", country_of_residence: "France"}), (:Person {nationality: "Manx", country_of_residence: "United Kingdom"})');
    expect(shapePeople('people_abroad', run(text('people_abroad')))).toMatchObject({
      value: 2,
      facts: { mapped: 19, unmapped: 0, unknown: 0 },
    });
  });

  it('does not count unfamiliar nationalities or residences as abroad', () => {
    const db = memoryDb();
    const run = (statement: string, params = {}) => execOne(db, statement, params, LIMITS.fixedMaxBytes).env.rows;
    const pairs = [
      ['British', 'United Kingdom'], ['British', 'Ireland'],
      ['British', 'Unknown residence'], ['Unknown nationality', 'United Kingdom'],
    ] as const;
    for (const [nationality, residence] of pairs) {
      run('CREATE (:Person {nationality: $nationality, country_of_residence: $residence})', { nationality, residence });
    }
    run('CREATE (:Person), (:Person {country_of_residence: "United Kingdom"}), (:Person {nationality: "British"})');
    expect(run(text('people_abroad'))).toEqual([
      { nationality: null, residence: null, people: 2, abroad: false, unmapped: false },
      { nationality: 'British', residence: 'Ireland', people: 1, abroad: true, unmapped: false },
      { nationality: 'British', residence: 'United Kingdom', people: 1, abroad: false, unmapped: false },
      { nationality: 'British', residence: 'Unknown residence', people: 1, abroad: false, unmapped: true },
      { nationality: 'Unknown nationality', residence: 'United Kingdom', people: 1, abroad: false, unmapped: true },
    ]);
  });

  it('card 6: the people behind a company are those who control it through up to 8 links or are its officers, each pair once', () => {
    const t = text('people_nat_behind');
    expect(t).toMatch(/\(p:Person\)-\[:CONTROLS\*1\.\.8\]->\(c:Company\)/);
    expect(t).toMatch(/\(p:Person\)-\[:OFFICER_OF\]->\(c:Company\)/);
    // UNION (not UNION ALL) joins the halves and drops a pair reached by two routes: the page counts people, so a person is one row per company.
    expect(t).toMatch(/ UNION MATCH /);
    expect(t).not.toMatch(/UNION ALL/);
    expect(t.match(/RETURN c\.id AS company, p\.id AS person, p\.nationality AS nationality/g)).toHaveLength(2);
    expect(text('people_nat_all')).toBe('MATCH (p:Person) RETURN p.nationality AS nationality, count(*) AS people ORDER BY people DESC, nationality');
  });

  it('privacy: a Person is read by id, display and not_ranked; nationality and residence only in cards 5 and 6; no birth data anywhere', () => {
    expect(keysRead('people_layers')).toEqual(['display', 'id', 'not_ranked']);
    expect(keysRead('people_deep')).toEqual(['display', 'id', 'not_ranked']);
    expect(keysRead('people_officers')).toEqual(['display', 'id', 'name', 'nominee', 'not_ranked']);
    expect(text('people_officers')).toContain('CASE WHEN o:Person THEN o.display ELSE o.name END AS name');
    expect(keysRead('people_abroad')).toEqual(['country_of_residence', 'nationality']);
    expect(keysRead('people_nat_all')).toEqual(['nationality']);
    expect(keysRead('people_nat_behind')).toEqual(['id', 'nationality']);
    for (const id of IDS) {
      expect(text(id), id).not.toMatch(BIRTH_KEY);
      expect(text(id), id).not.toMatch(/\.(reach|kind)\b/);
    }
    // Card 5 returns aggregates only: no person id and no display in its columns.
    expect(text('people_abroad')).not.toMatch(/\bp\.(id|display)\b/);
  });
});
