import { describe, expect, it, vi } from 'vitest';
import type { JsonObject } from '../../contracts/common';
import { insightRead } from '../run';
import { runPeopleQuery } from './run';
import { shapeMix, shapePeople } from './shape';
import { PEOPLE_QUERIES, PEOPLE_TEXTS, type PeopleQuery } from './texts';

const person = (id: string) => ({ id, name: 'Protected person', display: 'Unused column', nationality: 'Omit this field' });
const layers = (id: string, reached: number, direct = 1) => ({ ...person(id), direct, reached });
const officer = (id: string, label: string, boards: number, nominee: number) => ({ ...person(id), labels: [label], boards, nominee });
const deep = (id: string, depth: number) => ({ ...person(id), depth });
const abroad = (nationality: string, residence: string, people: number, flags = { abroad: true, unmapped: false }) =>
  ({ nationality, residence, people, ...flags });
const behind = (company: string, person: string, nationality: string | null) => ({ company, person, nationality });

describe('People shapers', () => {
  it('layers buckets the forward reach, keeps direct counts and shows only the returned display', () => {
    const rows = [layers('p:E', 10), layers('p:D', 9, 3), layers('p:C', 5), layers('p:B', 4), layers('p:A', 2)];
    const tile = shapePeople('people_layers', rows)!;
    expect(tile).toMatchObject({ id: 'layers', query: 'people_layers', value: 5, share: null, facts: { cap: 8 } });
    expect(tile.bars.map(({ key, values }) => [key, values])).toEqual([['2', [1]], ['3-4', [1]], ['5-9', [2]], ['10+', [1]]]);
    expect(tile.top).toEqual([
      { id: 'p:E', name: 'Protected person', flags: 10, note: { direct: 1 } },
      { id: 'p:D', name: 'Protected person', flags: 9, note: { direct: 3 } },
      { id: 'p:C', name: 'Protected person', flags: 5, note: { direct: 1 } },
    ]);
  });

  it('officers leads with nominee people, counts firms at the board threshold and keeps the two chart series', () => {
    const tile = shapePeople('people_officers', [
      { ...officer('e:A', 'Entity', 9, 4), labels: ['Entity', 'Named'], name: null }, officer('c:B', 'Company', 5, 0),
      officer('p:A', 'Person', 4, 2), officer('p:B', 'Person', 3, 3), officer('p:C', 'Person', 6, 0),
    ])!;
    expect(tile).toMatchObject({
      id: 'officers', value: 2, share: null, facts: { boardsMin: 5, serialFirms: 2 },
    });
    expect(tile.bars.map(({ key, values }) => [key, values])).toEqual([['person', [1, 2]], ['firm', [2, 1]]]);
    expect(tile.top).toEqual([
      { id: 'p:B', name: 'Protected person', flags: 3, note: { boards: 3 } },
      { id: 'p:A', name: 'Protected person', flags: 2, note: { boards: 4 } },
    ]);
  });

  it('deep emits every depth from the query minimum through the deepest row', () => {
    const tile = shapePeople('people_deep', [deep('p:A', 6), deep('p:B', 4), deep('p:C', 4)])!;
    expect(tile).toMatchObject({ id: 'deep', value: 3, facts: { minDepth: 3, maxDepth: 6, cap: 8 } });
    expect(tile.bars.map(({ key, values }) => [key, values])).toEqual([['3', [0]], ['4', [2]], ['5', [0]], ['6', [1]]]);
    expect(tile.top[0]).toEqual({ id: 'p:A', name: 'Protected person', flags: 6, note: null });
  });

  it('abroad excludes unknown nationality from the comparison and groups the top five', () => {
    const rows = [
      abroad('A', 'R1', 12), abroad('A', 'R2', 4), abroad('B', 'R2', 10),
      abroad('C', 'R1', 8), abroad('D', 'R1', 7), abroad('E', 'R2', 6), abroad('F', 'R1', 5),
      abroad('A', 'R3', 20, { abroad: false, unmapped: false }),
      { nationality: null, residence: null, people: 45, abroad: false, unmapped: false },
    ];
    const tile = shapePeople('people_abroad', rows)!;
    expect(tile).toMatchObject({ id: 'abroad', value: 52, share: { part: 52, of: 72 }, facts: { mapped: 72, unmapped: 0, unknown: 45 } });
    expect(tile.bars.map(({ key, values }) => [key, values])).toEqual([
      ['A', [16]], ['B', [10]], ['C', [8]], ['D', [7]], ['E', [6]], ['other', [5]],
    ]);
    expect(tile.top.map(({ name, residence, flags }) => [name, residence, flags])).toEqual([
      ['A', 'R1', 12], ['B', 'R2', 10], ['C', 'R1', 8],
    ]);
  });

  it('abroad preserves unmapped counts without making a comparison when none can be made', () => {
    const tile = shapePeople('people_abroad', [abroad('U', 'R', 4, { abroad: false, unmapped: true })]);
    expect(tile).toMatchObject({ value: null, share: null, facts: { unmapped: 4, mapped: 0 }, bars: [], top: [] });
    expect(shapePeople('people_abroad', [abroad('A', 'R', 2), abroad('U', 'R', 4, { abroad: false, unmapped: true })]))
      .toMatchObject({ value: null, share: null, facts: { unmapped: 4, mapped: 2 }, bars: [], top: [] });
    expect(shapePeople('people_abroad', [{ nationality: null, residence: null, people: 45, abroad: false, unmapped: false }]))
      .toMatchObject({ value: null, share: null, facts: { unmapped: 0, mapped: 0, unknown: 45 }, bars: [], top: [] });
  });

  it('mix counts flagged people once across companies and keeps missing nationality out of named bars', () => {
    const all = [{ nationality: 'A', people: 11 }, { nationality: 'B', people: 8 }, { nationality: null, people: 3 }];
    const rows = [
      behind('c:A', 'p:A', 'A'), behind('c:B', 'p:A', 'A'), behind('c:A', 'p:B', null),
      behind('c:B', 'p:B', null), behind('c:C', 'p:C', 'B'),
    ];
    const tile = shapeMix(all, rows, new Set(['c:A', 'c:B']))!;
    expect(tile).toMatchObject({
      id: 'mix', query: 'people_nat_all', value: 1, share: { part: 1, of: 19 },
      facts: { all: 22, flagged: 2, allUnknown: 3, flaggedUnknown: 1 },
    });
    expect(tile.bars.map(({ key, values }) => [key, values])).toEqual([['A', [11, 1]], ['B', [8, 0]]]);
    expect(tile.top).toEqual([]);
    expect(tile).not.toHaveProperty('people');
    expect(shapeMix(all, rows, new Set())?.share).toEqual({ part: 0, of: 19 });
  });

  it.each<{ id: Exclude<PeopleQuery, 'people_nat_all' | 'people_nat_behind'>; row: JsonObject; bad: JsonObject }>([
    { id: 'people_layers', row: layers('p:A', 2), bad: { reached: '2' } },
    { id: 'people_officers', row: officer('p:A', 'Person', 1, 1), bad: { labels: 'Person' } },
    { id: 'people_deep', row: deep('p:A', 4), bad: { depth: 4.5 } },
    { id: 'people_abroad', row: abroad('A', 'R', 4), bad: { abroad: 'true' } },
  ])('$id returns no tile for an empty answer and rejects a malformed row', ({ id, row, bad }) => {
    expect(shapePeople(id, [])).toBeNull();
    expect(() => shapePeople(id, [null])).toThrow(expect.objectContaining({ code: 'engine_error' }));
    expect(() => shapePeople(id, [row, { ...row, ...bad }])).toThrow(expect.objectContaining({ code: 'engine_error' }));
  });

  it('requires a Person display in every ranking', () => {
    expect(() => shapePeople('people_layers', [{ ...layers('p:A', 2), name: null }])).toThrow(expect.objectContaining({ code: 'engine_error' }));
    expect(() => shapePeople('people_officers', [{ ...officer('p:A', 'Person', 1, 1), name: null }])).toThrow(expect.objectContaining({ code: 'engine_error' }));
    expect(() => shapePeople('people_deep', [{ ...deep('p:A', 4), name: null }])).toThrow(expect.objectContaining({ code: 'engine_error' }));
  });

  it('mix requires both reads and rejects a bad column on either read, even outside the flagged cohort', () => {
    const all = [{ nationality: 'A', people: 3 }];
    const rows = [behind('c:A', 'p:A', 'A')];
    const flagged = new Set(['c:A']);
    expect(shapeMix([], rows, flagged)).toBeNull();
    expect(shapeMix(all, [], flagged)).toBeNull();
    expect(() => shapeMix([{ nationality: 'A', people: '3' }], rows, flagged)).toThrow(expect.objectContaining({ code: 'engine_error' }));
    expect(() => shapeMix(all, [...rows, { company: 'c:B', nationality: 'A' }], flagged)).toThrow(expect.objectContaining({ code: 'engine_error' }));
  });

  const validRows = {
    people_layers: [layers('p:A', 2)],
    people_officers: [officer('p:A', 'Person', 1, 1)],
    people_deep: [deep('p:A', 4)],
    people_abroad: [abroad('A', 'R', 4)],
    people_nat_all: [{ nationality: null, people: 2 }],
    people_nat_behind: [behind('c:A', 'p:A', 'A')],
  } satisfies Record<PeopleQuery, JsonObject[]>;

  it.each(PEOPLE_QUERIES)('%s preserves complete reads and reports truncated and malformed answers as errors', async (id) => {
    const rows = validRows[id];
    const malformed = [...rows, { sentinel: 4 }];
    const read = vi.fn().mockResolvedValueOnce({ rows: malformed, truncated: true, ms: 7 })
      .mockResolvedValueOnce({ rows: [], truncated: false, ms: 8 })
      .mockResolvedValueOnce({ rows, truncated: false, ms: 9 })
      .mockResolvedValueOnce({ rows: malformed, truncated: false, ms: 10 });
    const door = insightRead('relate_tab', read);
    expect(await runPeopleQuery(id, door)).toEqual({
      status: 'error', data: null, ranBy: 'relate_tab', ms: null, rows: null, error: 'too_large', query: id, text: PEOPLE_TEXTS[id],
    });
    expect(await runPeopleQuery(id, door)).toMatchObject({ status: 'empty', data: [], ms: 8, rows: 0 });
    expect(await runPeopleQuery(id, door)).toMatchObject({ status: 'ok', data: rows, ms: 9, rows: 1 });
    expect(await runPeopleQuery(id, door)).toEqual({
      status: 'error', data: null, ranBy: 'relate_tab', ms: null, rows: null, error: 'engine_error', query: id, text: PEOPLE_TEXTS[id],
    });
    expect(read).toHaveBeenCalledWith({ source: 'helper', id }, {});
  });

  it('keeps the People reads out of the recorded fallback', async () => {
    const read = vi.fn();
    expect(await runPeopleQuery('people_layers', insightRead('recorded', read))).toMatchObject({
      status: 'not_run', data: null, ms: null,
    });
    expect(read).not.toHaveBeenCalled();
  });
});
