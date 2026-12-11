// People parity (Insights v2, owner #622 to #624, D-56): each People text gives the SAME rows on the Relate CLI (relate-demo.rl, read-only) and on the
// real relate-wasm engine in node, which runs the demo pack as the tab does; and the rows of cards 1, 4, 5 and 6 equal an oracle that walks the
// snapshot without Cypher (insights/people/testing/oracle.ts). Without the CLI (RELATE_CLI, else `relate` on the PATH) the test is skipped, except in
// the parity gate (VEIL_PARITY_GATE=1), where a missing CLI is a failure.
//
// Nationality and residence: the committed tab pack drops them until the pack-nat lane lands (TAB_DROP in pack.mjs). Until then cards 5 and 6 run on a
// SCRATCH store, projected from the same snapshot with only `reach` dropped (what pack-nat's pack holds); cards 1 to 4 run on both stores. Once the
// committed pack keeps the two fields (its descriptor's `dropped.Person` no longer lists them), the cards 5 and 6 tests run on it too, unskipped.
//
// The wasm side calls runCapped as worker.ts does for a fixed text (no row cap, the fixed byte ceiling); the fixed-text door itself (the text is in
// fixedTexts and takes no parameter) is checked in insights/people/texts.test.ts through the fixed helper registry.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { execOne, runCapped, type DbLike } from '../core/relate/exec';
import { buildStore } from '../core/relate/loader';
import { REPO, TAB_DROP, loadTexts, memoryDb, projectSnapshot, type SnapshotPack } from '../core/relate/nodeEngine.testutil';
import { LIMITS } from '../core/relate/protocol';
import { shapeMix, shapePeople } from '../insights/people/shape';
import { PEOPLE_TEXTS, type PeopleQuery } from '../insights/people/texts';
import { HOME_COUNTRY, abroadOracle, behindOracle, deepOracle, layersOracle, nationalityOracle } from '../insights/people/testing/oracle';
import { demoStore } from './tabEngine.testutil';

const GATE = process.env.VEIL_PARITY_GATE === '1';
const DEMO = join(REPO, 'web', 'public', 'data', 'demo');
const DB = join(DEMO, 'relate-demo.rl');
const CLI = process.env.RELATE_CLI || 'relate';
const env = { ...process.env, DO_NOT_TRACK: '1', RELATE_TELEMETRY: 'off' };
const haveCli = spawnSync(CLI, ['--version'], { encoding: 'utf8', env }).status === 0;
vi.setConfig({ testTimeout: 120_000 });

type Row = Record<string, unknown>;
/** The CLI's rows of a text. `--max-rows 0`: the CLI stops at 100 rows otherwise (and says so on stderr). */
function cli(text: string): Row[] {
  const r = spawnSync(CLI, ['query', '--database', DB, '--read-only', '--jsonl', '--max-rows', '0', text], { encoding: 'utf8', env, maxBuffer: 64 << 20 });
  expect(r.status, r.stderr).toBe(0);
  expect(r.stderr, 'the CLI truncated the rows').not.toContain('truncated');
  return r.stdout.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Row);
}
/** The tab engine's rows of a text, with its own milliseconds and the size of the answer. */
function wasm(db: DbLike, text: string): { rows: Row[]; ms: number; bytes: number } {
  const r = runCapped(db, text, {}, { maxBytes: LIMITS.fixedMaxBytes, maxRows: null });
  expect(r.truncated).toBe(false);
  return { rows: r.rows as Row[], ms: r.elapsedMs, bytes: JSON.stringify({ columns: r.columns, rows: r.rows }).length };
}

// ---- the two stores ----
const NAT_FIELDS = ['nationality', 'country_of_residence'];
const committedHasNat = (): boolean => {
  const dropped = (JSON.parse(readFileSync(join(DEMO, 'tab-store.json'), 'utf-8')) as { dropped: { Person?: string[] } }).dropped.Person ?? [];
  return !NAT_FIELDS.some((k) => dropped.includes(k));
};
/** The demo snapshot as a tab pack that keeps nationality and residence (only `reach` is dropped), loaded into the real engine. */
function scratchStore(): { db: DbLike; snap: SnapshotPack } {
  const saved = TAB_DROP.Person!;
  TAB_DROP.Person = ['reach'];
  let snap: SnapshotPack;
  try { snap = projectSnapshot('demo'); } finally { TAB_DROP.Person = saved; }
  const db = memoryDb();
  buildStore((t, p) => execOne(db, t, p, LIMITS.fixedMaxBytes).env, snap.lines, loadTexts(), () => {});
  return { db, snap };
}

const COLUMNS: Record<PeopleQuery, string[]> = {
  people_layers: ['direct', 'id', 'name', 'reached'],
  people_officers: ['boards', 'id', 'labels', 'name', 'nominee'],
  people_deep: ['depth', 'id', 'name'],
  people_abroad: ['abroad', 'nationality', 'people', 'residence', 'unmapped'],
  people_nat_all: ['nationality', 'people'],
  people_nat_behind: ['company', 'nationality', 'person'],
};
const NEEDS_NAT: PeopleQuery[] = ['people_abroad', 'people_nat_all', 'people_nat_behind'];
const ALL = Object.keys(COLUMNS) as PeopleQuery[];
/** A text with no ORDER BY has no row order to compare: compare it as a set of rows. */
const ORDERED = (id: PeopleQuery): boolean => /ORDER BY/.test(PEOPLE_TEXTS[id]);
const canon = (r: Row): string => JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1))));
const same = (id: PeopleQuery, a: Row[], b: Row[]): void => {
  const x = a.map(canon);
  const y = b.map(canon);
  if (!ORDERED(id)) { x.sort(); y.sort(); }
  expect(x).toEqual(y);
};
/** 1,500 ms: the tab's budget for one People read (the wasm engine's own time). */
const BUDGET_MS = 1500;

describe.skipIf(!haveCli && !GATE)('the People texts: the Relate CLI, the tab engine and the oracle agree on relate-demo.rl', () => {
  let committed: DbLike;
  let scratch: { db: DbLike; snap: SnapshotPack };
  const theirs = new Map<PeopleQuery, Row[]>();
  beforeAll(async () => {
    committed = (await demoStore()).db;
    scratch = scratchStore();
    for (const id of ALL) theirs.set(id, cli(PEOPLE_TEXTS[id]));
  }, 120_000);

  it('the Relate CLI is there (a gate run needs it)', () => {
    expect(haveCli, 'the relate CLI is not on the PATH').toBe(true);
  });

  it.each(ALL)('%s: the CLI and the tab engine return the same columns and rows, inside the time budget', (id) => {
    const t = wasm(scratch.db, PEOPLE_TEXTS[id]);
    expect(t.rows.length, 'a card with no rows would prove nothing').toBeGreaterThan(0);
    for (const r of [...t.rows.slice(0, 3), ...theirs.get(id)!.slice(0, 3)]) expect(Object.keys(r).sort()).toEqual(COLUMNS[id]);
    same(id, t.rows, theirs.get(id)!);
    expect(t.ms, `${id} took ${t.ms} ms in the tab engine`).toBeLessThan(BUDGET_MS);
    expect(t.bytes).toBeLessThan(LIMITS.fixedMaxBytes);
  });

  it.each(ALL.filter((id) => !NEEDS_NAT.includes(id)))('%s: the committed demo pack answers as the CLI does', (id) => {
    const t = wasm(committed, PEOPLE_TEXTS[id]);
    same(id, t.rows, theirs.get(id)!);
    expect(t.ms).toBeLessThan(BUDGET_MS);
  });

  // Skipped (and shown as skipped) until the pack-nat lane lands and the committed pack keeps nationality and residence; the scratch store above carries the proof until then.
  describe.skipIf(!committedHasNat())('cards 5 and 6 on the committed demo pack', () => {
    it.each(NEEDS_NAT)('%s: the committed demo pack answers as the CLI does', (id) => {
      const t = wasm(committed, PEOPLE_TEXTS[id]);
      same(id, t.rows, theirs.get(id)!);
      expect(t.ms).toBeLessThan(BUDGET_MS);
    });
  });

  it('card 1: every row equals the oracle (direct controls, companies reached within 8 links) and the not-ranked person is absent', () => {
    const rows = theirs.get('people_layers')!;
    const want = layersOracle(scratch.snap);
    expect(rows.map(canon)).toEqual(want.map(canon));
    expect(rows.length).toBe(27);  // OWNER-998B: the 800-node cut (was 226)
    expect(shapePeople('people_layers', rows)?.value).toBe(27);  // OWNER-998B: the 800-node cut (was 226)
    expect(rows.every((r) => r.id !== 'p:W0009')).toBe(true);
  });

  it('card 2: the headline counts 41 distinct nominee people and the footnote counts two firms', () => {
    const rows = theirs.get('people_officers')!;
    const nomineePeople = rows.filter((r) => Array.isArray(r.labels) && r.labels.includes('Person') && Number(r.nominee) > 0);
    expect(new Set(nomineePeople.map((r) => r.id)).size).toBe(1);  // OWNER-998B: the 800-node cut (was 41)
    expect(shapePeople('people_officers', rows)).toMatchObject({ value: 1, facts: { serialFirms: 2 } });  // OWNER-998B: the 800-node cut (was 41)
  });

  it('card 4: every row equals the oracle (longest simple control path, 3 links or more)', () => {
    const rows = theirs.get('people_deep')!;
    expect(rows.map(canon)).toEqual(deepOracle(scratch.snap).map(canon));
    expect(rows.every((r) => r.id !== 'p:W0009')).toBe(true);
  });

  it('card 4: the shaper counts the named deep owners and reports the deepest path', () => {
    const rows = theirs.get('people_deep')!;
    expect(rows).toHaveLength(23);  // OWNER-998B: the 800-node cut (was 189)
    expect(rows.every(({ name }) => typeof name === 'string')).toBe(true);
    expect(rows.some(({ name }) => name === 'Protected person')).toBe(false);
    expect(shapePeople('people_deep', rows)).toMatchObject({ value: 23, facts: { maxDepth: 7 } });  // OWNER-998B: the 800-node cut (was 189)
  });

  it('card 5: abroad, unmapped, unknown and the people it compares equal the oracle', () => {
    const rows = theirs.get('people_abroad')!;
    const sum = (f: (r: Row) => boolean): number => rows.filter(f).reduce((n, r) => n + Number(r.people), 0);
    const got = {
      people: sum((r) => r.nationality !== null), abroad: sum((r) => r.abroad === true),
      unmapped: sum((r) => r.unmapped === true), unknown: sum((r) => r.nationality === null),
    };
    expect(got).toEqual(abroadOracle(scratch.snap, HOME_COUNTRY));
    // The owner's probe on the committed store (INSIGHTS-V2-PEOPLE-ADDENDUM-624): 3,958 with both fields, 1,128 abroad, none unmapped.
    expect(got).toEqual({ people: 207, abroad: 58, unmapped: 0, unknown: 36 });  // OWNER-998B: the 800-node cut (was 3,958, 1,128, 0, 45)
    expect(rows.filter((r) => r.nationality === null)).toEqual([
      { nationality: null, residence: null, people: 36, abroad: false, unmapped: false },  // OWNER-998B: was 45
    ]);
    expect(shapePeople('people_abroad', rows)).toMatchObject({
      value: 58, share: { part: 58, of: 207 }, facts: { mapped: 207, unmapped: 0, unknown: 36 },  // OWNER-998B: the 800-node cut (was 1,128 of 3,958, 45 unknown)
    });
  });

  it('card 6, first read: the people per nationality equal the oracle, and the 45 without one are their own row', () => {
    const rows = theirs.get('people_nat_all')!;
    expect(rows.map(canon)).toEqual(nationalityOracle(scratch.snap).map(canon));
    expect(rows.filter((r) => r.nationality === null).map((r) => r.people)).toEqual([36]);  // OWNER-998B: was 45
    const missing = scratch.snap.nodes.Person!.filter((p) => p.nationality == null);
    expect(missing).toHaveLength(36);  // OWNER-998B: was 45
    expect(missing.every((p) => p.country_of_residence == null && p.display === 'Protected person')).toBe(true);
    expect(rows.reduce((n, r) => n + Number(r.people), 0)).toBe(243);  // OWNER-998B: the 800-node cut (was 4,003 people)
  });

  it('card 6, second read: every (company, person) pair equals the oracle, each pair once; the answer is small enough for the tab', () => {
    const rows = theirs.get('people_nat_behind')!;
    const keys = rows.map((r) => `${String(r.company)}|${String(r.person)}`);
    expect(new Set(keys).size, 'a pair came back twice').toBe(keys.length);
    expect([...rows].sort((a, b) => (canon(a) < canon(b) ? -1 : 1)).map(canon)).toEqual(behindOracle(scratch.snap).map(canon).sort());
    expect(rows.length).toBeGreaterThan(420);  // OWNER-998B: the 800-node cut (was 1000)
    expect(JSON.stringify(rows).length).toBeLessThan(LIMITS.fixedMaxBytes / 8);
  });

  it('card 6: the shaper joins both CLI reads and counts each person in the cohort once', () => {
    // The first two demo companies share one person. The third adds one person without a nationality.
    const cohort = new Set(['c:ZZ030004', 'c:ZZ030010', 'c:ZZ032176']);
    const tile = shapeMix(theirs.get('people_nat_all')!, theirs.get('people_nat_behind')!, cohort);
    expect(tile).toMatchObject({
      value: 5,
      share: { part: 5, of: 207 },  // OWNER-998B: the 800-node cut (was 3,958)
      facts: { all: 243, flagged: 6, allUnknown: 36, flaggedUnknown: 1 },  // OWNER-998B: the 800-node cut (was 4,003, 6, 45, 1)
    });
    expect(tile?.bars).toHaveLength(10);
  });
});
