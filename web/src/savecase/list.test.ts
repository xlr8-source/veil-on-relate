import { afterEach, describe, expect, it } from 'vitest';
import { LIST_KEY, LIST_MAX, addEntry, clearList, defaultName, lastWriteKept, loadList, removeEntry, subjectOf, type SavedEntry } from './list';
import type { StoredTurn } from './chat';
import { encodeCase } from './schema';

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const text = (id: string) => encodeCase({ v: 1, d: 'demo', f: { q: 'owners', a: `c:${id}` } });
const entry = (id: string, name = `Owners of ${id}`): SavedEntry => ({ name, mode: 'relate', text: text(id) });
const withStorage = () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) } });
  return values;
};

describe('the saved cases list in this browser', () => {
  afterEach(() => { clearList(); if (original) Object.defineProperty(globalThis, 'localStorage', original); else Reflect.deleteProperty(globalThis, 'localStorage'); });

  it('keeps the newest first, saves the same case once (moved to the top), and holds at most LIST_MAX', () => {
    const values = withStorage();
    expect(loadList()).toEqual([]);
    addEntry(entry('A1')); addEntry(entry('B2'));
    expect(loadList().map((e) => e.name)).toEqual(['Owners of B2', 'Owners of A1']);
    addEntry(entry('A1', 'Renamed')); // the same case again: one row, on top, with the new name
    expect(loadList().map((e) => e.name)).toEqual(['Renamed', 'Owners of B2']);
    for (let i = 0; i < LIST_MAX + 5; i++) addEntry(entry(`X${i}`));
    expect(loadList()).toHaveLength(LIST_MAX);
    expect(loadList()[0]!.text).toBe(text(`X${LIST_MAX + 4}`));
    expect(JSON.parse(values.get(LIST_KEY)!)).toHaveLength(LIST_MAX);
  });

  it('a write that fails (storage full) keeps the new row for the visit and never loses the old list: the stored copy stays, the visit sees both', () => {
    const values = withStorage();
    addEntry(entry('A1'));
    const stored = values.get(LIST_KEY)!;
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => values.get(k) ?? null, setItem: () => { throw new Error('quota'); }, removeItem: (k: string) => values.delete(k) } });
    expect(addEntry(entry('B2')).map((e) => e.name)).toEqual(['Owners of B2', 'Owners of A1']);
    expect(loadList().map((e) => e.name)).toEqual(['Owners of B2', 'Owners of A1']); // a later read must not drop the case just saved
    expect(values.get(LIST_KEY)).toBe(stored); // the old list on disk is untouched
    removeEntry(text('A1'));
    expect(loadList().map((e) => e.name)).toEqual(['Owners of B2']);
    expect(lastWriteKept()).toBe(false);
  });

  it('a write that works again is stored, and the list is read from storage again', () => {
    const values = withStorage();
    addEntry(entry('A1'));
    let full = true;
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error('quota'); values.set(k, v); }, removeItem: (k: string) => values.delete(k) } });
    addEntry(entry('B2'));
    full = false;
    addEntry(entry('C3'));
    expect(JSON.parse(values.get(LIST_KEY)!).map((e: SavedEntry) => e.name)).toEqual(['Owners of C3', 'Owners of B2', 'Owners of A1']);
    expect(lastWriteKept()).toBe(true);
  });

  it('removes one case by its text', () => {
    withStorage();
    addEntry(entry('A1')); addEntry(entry('B2'));
    removeEntry(text('A1'));
    expect(loadList().map((e) => e.text)).toEqual([text('B2')]);
  });

  it('drops every row that is not a well-formed case, and a stored list that is not a list', () => {
    const values = withStorage();
    values.set(LIST_KEY, JSON.stringify([entry('A1'), { name: 'x', mode: 'relate', text: 'garbage' }, { name: 5, mode: 'relate', text: text('B2') }, { name: 'm', mode: 'other', text: text('B2') }, null, 'x', entry('C3')]));
    expect(loadList().map((e) => e.text)).toEqual([text('A1'), text('C3')]);
    values.set(LIST_KEY, '{"not":"a list"}'); expect(loadList()).toEqual([]);
    values.set(LIST_KEY, 'not json'); expect(loadList()).toEqual([]);
  });

  it('works without storage: the list lives in memory for the visit, and a blocked storage never throws', () => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
    expect(loadList()).toEqual([]);
    addEntry(entry('A1'));
    expect(loadList().map((e) => e.text)).toEqual([text('A1')]);
    removeEntry(text('A1'));
    expect(loadList()).toEqual([]);
  });

  it('the default name is the company (or the question), the mode and the size step, short, with no control characters and no dash', () => {
    expect(defaultName('ai', 'Brindle Property Ltd', 'Focus')).toBe('Brindle Property Ltd, Ask, Focus');
    expect(defaultName('relate', 'Alpha Ltd', '1k')).toBe('Alpha Ltd, Trace, 1k');
    expect(defaultName('ai', null, 'Focus')).toBe('Ask, Focus');
    expect(defaultName('relate', null, null)).toBe('Trace');
    const long = defaultName('relate', 'N'.repeat(200), '1k');
    expect(long.length).toBeLessThanOrEqual(80);
    expect(defaultName('ai', 'A\u0007B\n', null)).toBe('A B, Ask');
    expect(defaultName('ai', 'Who controls it', '10k')).not.toMatch(/[\u2013\u2014]/);
  });

  it('a worked example question gives its company: "Who controls X?" is X, any other text is itself', () => {
    expect(subjectOf('Who controls Brindle Property Ltd?')).toBe('Brindle Property Ltd');
    expect(subjectOf('  who controls  Alpha Ltd ')).toBe('Alpha Ltd');
    expect(subjectOf('How are A and B linked?')).toBe('How are A and B linked?');
  });

  it('keeps a chat on its row, a case with a chat and the same text under another name is a second row, and the same name replaces it', () => {
    withStorage();
    const chat = [{ role: 'user', text: 'who owns it' }, { role: 'answer', ui: { components: [], sync: {} }, caption: 'c', relate: null }] as unknown as StoredTurn[];
    addEntry({ ...entry('A1', 'First'), chat });
    const other: StoredTurn[] = [{ role: 'user', text: 'other' }, chat[1]!];
    addEntry({ ...entry('A1', 'Second'), chat: other });
    expect(loadList().map((e) => e.name)).toEqual(['Second', 'First']);
    expect(loadList()[1]!.chat).toEqual(chat);
    addEntry({ ...entry('A1', 'First'), chat: other });
    expect(loadList().map((e) => e.name)).toEqual(['First', 'Second']);
    expect(loadList()[0]!.chat).toEqual(other);
    removeEntry(text('A1'), 'First');
    expect(loadList().map((e) => e.name)).toEqual(['Second']);
  });

  it('a stored chat that is not a chat is dropped and the row stays; a row without a chat has no chat key', () => {
    const values = withStorage();
    values.set(LIST_KEY, JSON.stringify([{ ...entry('A1'), chat: [{ role: 'answer', ui: 5 }] }, { ...entry('B2'), chat: 'x' }, entry('C3')]));
    const rows = loadList();
    expect(rows.map((e) => e.text)).toEqual([text('A1'), text('B2'), text('C3')]);
    expect(rows.every((e) => !('chat' in e))).toBe(true);
  });
});
