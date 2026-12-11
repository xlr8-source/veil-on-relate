// The People section of the Insights page (Insights v2, owner #622 to #624, D-56): the six fixed read-only texts behind its five cards, run live in the tab.
// This is the ONE place these texts are written. exec.ts spreads PEOPLE_TEXTS into HELPER_TEXTS and fixed.ts spreads PEOPLE_PARAMS into
// HELPER_PARAMS (registrations R1 and R2, made by the slice that owns those files), so each text is a fixed text of the tab and nothing retypes it.
// Every text is one read-only statement with NO parameter: the page joins the reads in its own code.
// A Person is read by id, display and not_ranked only; nationality and country_of_residence only in cards 5 and 6, which never return a display (D-30).
// Nothing here reads a birth key. The one Person flagged not_ranked is left out of every ranking (cards 1, 2 and 4); a count of people ranks no one.
// A control path is capped at 8 links, as the other texts. Where a var-length segment is written from its bound end, that is B0-3 (a fast shape).

const homeCountries = [
  ['American', 'United States'],
  ['Belgian', 'Belgium'],
  ['British', 'United Kingdom'],
  ['Canadian', 'Canada'],
  ['Danish', 'Denmark'],
  ['Dutch', 'Netherlands'],
  ['French', 'France'],
  ['German', 'Germany'],
  ['Irish', 'Ireland'],
  ['Italian', 'Italy'],
  ['Manx', 'Isle of Man'],
  ['Norwegian', 'Norway'],
  ['Portuguese', 'Portugal'],
  ['Singaporean', 'Singapore'],
  ['Spanish', 'Spain'],
  ['Swedish', 'Sweden'],
  ['Swiss', 'Switzerland'],
] as const;
const homeCountryCases = homeCountries.map(([nationality, country]) => `WHEN '${nationality}' THEN '${country}'`).join(' ');
const mappedResidences = homeCountries.map(([, country]) => `'${country}'`).join(', ');

export const PEOPLE_TEXTS = {
  // Card 1, control through layers. Rule: a person is listed when a company they control directly controls another company (Person, Company,
  // Company). `direct` is the companies they control directly; `reached` is every company they reach by 1 to 8 CONTROLS links (the direct ones included).
  people_layers: 'MATCH (p:Person)-[:CONTROLS]->(:Company)-[:CONTROLS]->(:Company) WHERE NOT coalesce(p.not_ranked, false) WITH DISTINCT p MATCH path = (p)-[:CONTROLS*1..8]->(c:Company) WITH p, count(DISTINCT c) AS reached, count(DISTINCT CASE WHEN length(path) = 1 THEN c.id END) AS direct RETURN p.id AS id, p.display AS name, direct, reached ORDER BY reached DESC, id',
  // Card 2, serial and nominee officers. Rule: an officer (a person or a firm) with 5 or more boards, or with any nominee appointment. `boards` is the
  // distinct companies it is an officer of; `nominee` is its nominee appointments. `labels` says whether it is a Person, an Entity or a Company.
  people_officers: 'MATCH (o)-[r:OFFICER_OF]->(c:Company) WHERE NOT coalesce(o.not_ranked, false) WITH o, count(DISTINCT c) AS boards, sum(CASE WHEN r.nominee THEN 1 ELSE 0 END) AS nominee WHERE boards >= 5 OR nominee > 0 RETURN o.id AS id, labels(o) AS labels, CASE WHEN o:Person THEN o.display ELSE o.name END AS name, boards, nominee ORDER BY boards DESC, nominee DESC, id',
  // Card 4, deepest hidden owners. Rule: a person whose longest control path (no node twice, at most 8 links) has 3 links or more. Written from the
  // company end (B0-3, as deepest_chain in exec.ts).
  people_deep: 'MATCH (:Company)-[:CONTROLS]->(c:Company) WITH DISTINCT c MATCH p = (c)<-[:CONTROLS*1..8]-(o:Person) WHERE NOT coalesce(o.not_ranked, false) AND ALL(x IN nodes(p) WHERE single(y IN nodes(p) WHERE y = x)) WITH o, max(length(p)) AS depth WHERE depth >= 3 RETURN o.id AS id, o.display AS name, depth ORDER BY depth DESC, id',
  // Card 5, living outside their nationality's country. Rule: a person with a nationality and a country of residence lives abroad when the home
  // country of that nationality differs from the residence. The map covers the nationalities and residences in both samples.
  // A nationality or residence outside the map is `unmapped`. People without nationality appear in one separate aggregate.
  people_abroad: 'MATCH (p:Person) WHERE p.nationality IS NULL OR p.country_of_residence IS NOT NULL '
    + 'WITH p.nationality AS nationality, CASE WHEN p.nationality IS NULL THEN null ELSE p.country_of_residence END AS residence, '
    + `CASE p.nationality ${homeCountryCases} END AS home `
    + `WITH nationality, residence, home, CASE WHEN nationality IS NULL THEN false ELSE home IS NULL OR NOT (residence IN [${mappedResidences}]) END AS unmapped `
    + 'RETURN nationality, residence, CASE WHEN nationality IS NULL OR unmapped THEN false ELSE home <> residence END AS abroad, unmapped, '
    + 'count(*) AS people ORDER BY people DESC, nationality, residence',
  // Card 6, nationality mix, first read: the people of each nationality, all people (a null nationality is the people who have none, the protected ones).
  people_nat_all: 'MATCH (p:Person) RETURN p.nationality AS nationality, count(*) AS people ORDER BY people DESC, nationality',
  // Card 6, second read. Rule: the people behind a company are the Persons who control it through 1 to 8 CONTROLS links, and the Persons who are its
  // officers. UNION keeps one row per company and person (a person reached by two routes, or who is both, is one row, so the page counts people), with
  // the person's nationality. The one row of a protected person has a null nationality.
  // The page joins this to its flagged cohort (the nine cohort reads) by company id.
  people_nat_behind: 'MATCH (p:Person)-[:CONTROLS*1..8]->(c:Company) RETURN c.id AS company, p.id AS person, p.nationality AS nationality UNION MATCH (p:Person)-[:OFFICER_OF]->(c:Company) RETURN c.id AS company, p.id AS person, p.nationality AS nationality',
} as const;

export type PeopleQuery = keyof typeof PEOPLE_TEXTS;

/** The fixed params of each text: none. Registered into HELPER_PARAMS (fixed.ts) by the slice that owns that file. */
export const PEOPLE_PARAMS = {
  people_layers: {}, people_officers: {}, people_deep: {}, people_abroad: {}, people_nat_all: {}, people_nat_behind: {},
} as const satisfies Record<PeopleQuery, Record<string, never>>;

/** The order the page runs them in, cheap reads first. */
export const PEOPLE_QUERIES = ['people_officers', 'people_abroad', 'people_nat_all', 'people_deep', 'people_layers', 'people_nat_behind'] as const satisfies readonly PeopleQuery[];
