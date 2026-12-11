// OWNER-1025 (owner #1025): unsaved work. What counts as work (a question asked, a Trace company, a card pinned), when it is saved (a Saved cases row, or the case in the address, holds it),
// the record kept in sessionStorage for a reload, how Restore and Save as case use the case path that already exists, and the leave warning's arm and disarm. No page needed.
import type { UiPayload } from '../contracts/ui';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { caseBridge } from './bridge';
import type { StoredTurn } from './chat';
import { takeSnapshot, writeCase } from './keep';
import { clearList, loadList } from './list';
import { decodeCase, encodeCase } from './schema';
import { UNSAVED_KEY, armLeave, holds, keepUnsaved, readUnsaved, restoreUnsaved, unsavedNow, writeUnsaved, type Unsaved } from './unsaved';

const user = (text: string, example?: boolean): StoredTurn => ({ role: 'user', text, ...(example ? { example } : {}) });
const answer = (caption = 'c', example?: boolean): StoredTurn => ({ role: 'answer', ui: { format: 'x', source: { kind: 'k', tools: [], digests: [] }, caption, components: [], sync: { highlight: { nodes: [], edges: [] } }, mascot: null } as unknown as UiPayload, caption, relate: { ms: 5 }, ...(example ? { example } : {}) });
const BRINDLE = 'c:ZZ030010';

const local = new Map<string, string>();
const session = new Map<string, string>();
const fakeStore = (m: Map<string, string>, over: Partial<Storage> = {}) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, ...over });
beforeEach(() => {
  local.clear(); session.clear();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: fakeStore(local) });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeStore(session) });
  caseBridge.reset();
  clearList();
});
afterEach(() => { Reflect.deleteProperty(globalThis, 'localStorage'); Reflect.deleteProperty(globalThis, 'sessionStorage'); caseBridge.reset(); });

const now = (mode: 'ai' | 'relate' = 'ai', address: string | null = null) => unsavedNow(mode, 'demo', address);
/** Press Save case in `mode` with a name, as the button does. */
const saveHere = (mode: 'ai' | 'relate', typed = '') => writeCase(takeSnapshot(mode), mode, 'demo', typed);

describe('what counts as unsaved work', () => {
  it('the start state holds none', () => {
    expect(now('ai')).toBeNull();
    expect(now('relate')).toBeNull();
  });

  it('the graph size alone is not work (Explore opens on 1k, and the step is chosen for every view)', () => {
    caseBridge.setView({ s: '1k' });
    expect(now()).toBeNull();
    caseBridge.setView({ s: 'focus' as never });
    expect(now()).toBeNull();
  });

  it('a question asked is work, even before its answer is in', () => {
    caseBridge.setChat([user('Who controls Brindle Property Ltd?')]);
    expect(now()).not.toBeNull();
    caseBridge.setChat([user('Who controls Brindle Property Ltd?'), answer()]);
    const work = now()!;
    expect(work.mode).toBe('ai');
    expect(work.d).toBe('demo');
    expect(work.chat?.map((t) => t.role)).toEqual(['user', 'answer']);
  });

  it('a Trace company is work: the report open on a company a case can keep', () => {
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    const work = now('relate')!;
    expect(work.mode).toBe('relate');
    expect(work.report?.t).toBe(BRINDLE);
  });

  it('a Trace subject no case can keep (a person) is not work: there is nothing Save case could keep of it', () => {
    caseBridge.setSubject({ t: null, name: 'A Person' });
    expect(now('relate')).toBeNull();
  });

  it('a pinned company card is work (a selected node)', () => {
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    expect(now()!.view?.p).toBe('c:ZZ000501');
  });

  it('the record is the page as a case can keep it: the chat, the report subject, the example, the view, and the mode and store they were made in', () => {
    caseBridge.setChat([user('Who controls Brindle Property Ltd?'), answer()]);
    caseBridge.setView({ s: '1k' });
    const work = now()!;
    expect(Object.keys(work).sort()).toEqual(['chat', 'd', 'example', 'mode', 'report', 'v', 'view']);
  });
});

describe('when work is saved', () => {
  it('Save case makes the asked question saved, and one more question makes it unsaved again', () => {
    caseBridge.setChat([user('q1'), answer()]);
    expect(now()).not.toBeNull();
    saveHere('ai');
    expect(now()).toBeNull();
    caseBridge.setChat([user('q1'), answer(), user('q2'), answer()]);
    expect(now()).not.toBeNull();
  });

  it('the graph highlight an answer was left with is not work of its own: only turns count', () => {
    caseBridge.setChat([user('q1'), answer()]);
    saveHere('ai');
    caseBridge.setChat([user('q1'), { ...answer(), ui: { ...(answer() as { ui: object }).ui, sync: { highlight: { nodes: ['c:1'], edges: [] } } } as unknown as UiPayload } as StoredTurn]);
    expect(now()).toBeNull();
  });

  it('Save case in Trace saves the Trace company, and a different company is unsaved again', () => {
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    saveHere('relate');
    expect(now('relate')).toBeNull();
    caseBridge.setSubject({ t: 'c:ZZ000501', name: 'Other Ltd' });
    expect(now('relate')).not.toBeNull();
  });

  it('a chat asked in Ask is still unsaved when only Trace was saved', () => {
    caseBridge.setChat([user('q1'), answer()]);
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    saveHere('relate'); // Save case in Trace keeps the report, not the chat
    expect(now('relate')).not.toBeNull();
    saveHere('ai');
    expect(now('relate')).toBeNull();
  });

  it('a pinned card is saved by any row that holds it, and a new card is unsaved', () => {
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    saveHere('ai');
    expect(now()).toBeNull();
    caseBridge.setView({ s: '1k', p: 'c:ZZ000777' });
    expect(now()).not.toBeNull();
  });

  it('opening a saved case is not unsaved work: the live chat and Trace company are the row\'s own', () => {
    // saved earlier, in another visit
    caseBridge.setChat([user('q1'), answer()]);
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    saveHere('ai');
    caseBridge.reset();
    // the row is opened: the same chat and card are published again
    caseBridge.setChat([user('q1'), answer()]);
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    expect(now()).toBeNull();
  });

  it('removing the saved row makes the work unsaved again', () => {
    caseBridge.setChat([user('q1'), answer()]);
    saveHere('ai');
    clearList();
    expect(now()).not.toBeNull();
  });

  it('a case of another store saves nothing here', () => {
    caseBridge.setChat([user('q1'), answer()]);
    writeCase(takeSnapshot('ai'), 'ai', 'fother1234567890', '');
    expect(now()).not.toBeNull();
  });

  it('a case held in the address (a shared link) is not unsaved work while nothing was added to it', () => {
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    const text = encodeCase({ v: 1, d: 'demo', t: BRINDLE, w: { s: '1k' } });
    expect(now('relate', text)).toBeNull();
    caseBridge.setSubject({ t: 'c:ZZ000501', name: 'Other Ltd' });
    expect(now('relate', text)).not.toBeNull();
  });

  it('a worked example replayed from the address is not unsaved work, but a typed question on top of it is', () => {
    const text = encodeCase({ v: 1, d: 'demo', x: 'owners-of', w: { s: '1k' } });
    caseBridge.setExample({ id: 'owners-of', question: 'Who owns it?' });
    caseBridge.setChat([user('Who owns it?', true), answer('c', true)]);
    expect(now('ai', text)).toBeNull();
    caseBridge.setChat([user('Who owns it?', true), answer('c', true), user('And then?'), answer()]);
    expect(now('ai', text)).not.toBeNull();
  });
});

describe('the record kept for a reload', () => {
  const sample = (): Unsaved => {
    caseBridge.setChat([user('q1'), answer()]);
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    return now('relate')!;
  };

  it('is written to sessionStorage, read back whole, and never touches localStorage', () => {
    const work = sample();
    writeUnsaved(work);
    expect(session.has(UNSAVED_KEY)).toBe(true);
    expect(local.size).toBe(0);
    expect(readUnsaved()).toEqual(work);
  });

  it('writing null removes it', () => {
    writeUnsaved(sample());
    writeUnsaved(null);
    expect(session.has(UNSAVED_KEY)).toBe(false);
    expect(readUnsaved()).toBeNull();
  });

  it('what is not a record is not read: not JSON, another version, a bad case part, a bad chat, a bad mode', () => {
    const good = JSON.parse(JSON.stringify(sample())) as Record<string, unknown>;
    const bad: unknown[] = ['{', 'null', '[]', { ...good, v: 2 }, { ...good, mode: 'x' }, { ...good, d: 5 }, { ...good, report: { t: 'not a company', name: 'x' } }, { ...good, view: { p: 'p:person' } }, { ...good, chat: [{ role: 'user' }] }, { ...good, example: { id: 5, question: 'q' } }];
    for (const b of bad) { session.set(UNSAVED_KEY, typeof b === 'string' ? b : JSON.stringify(b)); expect(readUnsaved()).toBeNull(); }
  });

  it('blocked storage never throws', () => {
    const boom = () => { throw new Error('blocked'); };
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeStore(session, { getItem: boom, setItem: boom, removeItem: boom }) });
    expect(readUnsaved()).toBeNull();
    expect(() => writeUnsaved(sample())).not.toThrow();
    expect(() => writeUnsaved(null)).not.toThrow();
  });

  it('no storage at all is the same as nothing kept', () => {
    Reflect.deleteProperty(globalThis, 'sessionStorage');
    expect(readUnsaved()).toBeNull();
    expect(() => writeUnsaved(sample())).not.toThrow();
  });
});

describe('Restore and Save as case use the existing case path', () => {
  it('Restore hands the case to the bridge: the chat, the Trace company, the card, in the store they were made on', () => {
    caseBridge.setChat([user('q1'), answer()]);
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    const work = now('relate')!;
    caseBridge.reset();
    restoreUnsaved(work);
    expect(caseBridge.pendingChat('demo')?.map((t) => t.role)).toEqual(['user', 'answer']);
    expect(caseBridge.pendingSubject('demo')).toEqual({ t: BRINDLE });
    expect(caseBridge.pendingView('demo')).toEqual({ s: '1k', p: 'c:ZZ000501' });
    expect(caseBridge.pendingChat('fother')).toBeNull();
  });

  it('Restore of a Trace-only record asks for no chat', () => {
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    const work = now('relate')!;
    caseBridge.reset();
    restoreUnsaved(work);
    expect(caseBridge.pendingChat('demo')).toBeNull();
    expect(caseBridge.pendingSubject('demo')).toEqual({ t: BRINDLE });
  });

  it('Save as case writes the same row Save case would, under its default name, and the work is then saved', () => {
    caseBridge.setChat([user('Who controls Brindle Property Ltd?'), answer()]);
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    const work = now('ai')!;
    const expected = writeCase(takeSnapshot('ai'), 'ai', 'demo', ''); // what the button writes
    const expectedName = takeSnapshot('ai').name;
    clearList();
    caseBridge.reset();
    expect(keepUnsaved(work)).toBe('saved');
    const rows = loadList();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.mode).toBe('ai');
    expect(rows[0]!.name).toBe(expectedName);
    expect(rows[0]!.chat?.map((t) => t.role)).toEqual(['user', 'answer']);
    expect(rows[0]!.text).toBe(expected.refused ? '' : encodeCase(expected.c));
    expect(decodeCase(rows[0]!.text)).toEqual({ ok: true, value: { v: 1, d: 'demo', w: { s: '1k', p: 'c:ZZ000501' } } });
    caseBridge.setChat([user('Who controls Brindle Property Ltd?'), answer()]);
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    expect(now('ai')).toBeNull();
  });

  it('Save as case on work that holds a chat and a Trace company keeps both, as the two rows Save case writes in Ask and in Trace, the open mode newest', () => {
    caseBridge.setChat([user('Who controls Brindle Property Ltd?'), answer()]);
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    const work = now('ai')!;
    clearList();
    caseBridge.reset();
    expect(keepUnsaved(work)).toBe('saved');
    const rows = loadList();
    expect(rows.map((r) => r.mode)).toEqual(['ai', 'relate']);
    expect(rows[0]!.chat?.map((t) => t.role)).toEqual(['user', 'answer']);
    expect(decodeCase(rows[1]!.text)).toEqual({ ok: true, value: { v: 1, d: 'demo', t: BRINDLE } });
    expect(rows[1]!.chat).toBeUndefined();
    expect(rows[1]!.name).toBe('Brindle Property Ltd, Trace');
    // both are in a row now
    caseBridge.setChat([user('Who controls Brindle Property Ltd?'), answer()]);
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    expect(now('ai')).toBeNull();
  });

  it('Save as case does not write a part a row already holds: a saved chat and a new Trace company make the one Trace row', () => {
    caseBridge.setChat([user('Who controls Brindle Property Ltd?'), answer()]);
    writeCase(takeSnapshot('ai'), 'ai', 'demo', 'mine'); // the chat is saved
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    const work = now('relate')!;
    expect(work.chat).not.toBeNull();
    keepUnsaved(work);
    expect(loadList().map((r) => r.mode)).toEqual(['relate', 'ai']);
  });

  it('Save as case on a Trace company alone writes one Trace row; on a pinned card alone, one row in the mode it was made in', () => {
    caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' });
    keepUnsaved(now('relate')!);
    expect(loadList().map((r) => r.mode)).toEqual(['relate']);
    clearList();
    caseBridge.reset();
    caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
    keepUnsaved(now('ai')!);
    expect(loadList().map((r) => r.mode)).toEqual(['ai']);
  });

  it('a question not yet answered arms the warning but leaves nothing a reload could bring back', () => {
    caseBridge.setChat([user('q1')]);
    const work = now()!;
    expect(holds(work)).toBe(false);
    caseBridge.setChat([user('q1'), answer()]);
    expect(holds(now()!)).toBe(true);
  });
});

describe('the leave warning', () => {
  const fakeWindow = () => {
    const on = new Map<string, Set<(e: unknown) => void>>();
    return {
      on,
      addEventListener: (t: string, f: (e: unknown) => void) => { if (!on.has(t)) on.set(t, new Set()); on.get(t)!.add(f); },
      removeEventListener: (t: string, f: (e: unknown) => void) => { on.get(t)?.delete(f); },
      fire: (t: string) => { const e = { type: t, defaultPrevented: false, returnValue: undefined as unknown, preventDefault() { e.defaultPrevented = true; } }; for (const f of [...(on.get(t) ?? [])]) f(e); return e; },
      count: (t: string) => on.get(t)?.size ?? 0,
    };
  };

  it('arming adds the browser\'s leave handler and disarming takes it away', () => {
    const w = fakeWindow();
    const off = armLeave(w as never, () => true, () => undefined);
    expect(w.count('beforeunload')).toBe(1);
    off();
    expect(w.count('beforeunload')).toBe(0);
    expect(w.count('pagehide')).toBe(0);
  });

  it('asks the browser to confirm (its own generic dialog, no custom text) while work is unsaved', () => {
    const w = fakeWindow();
    armLeave(w as never, () => true, () => undefined);
    const e = w.fire('beforeunload');
    expect(e.defaultPrevented).toBe(true);
    expect(e.returnValue).toBe(true);
  });

  it('does not ask if the work was saved in the meantime (the check is made at leave time)', () => {
    const w = fakeWindow();
    let dirty = true;
    armLeave(w as never, () => dirty, () => undefined);
    dirty = false;
    const e = w.fire('beforeunload');
    expect(e.defaultPrevented).toBe(false);
  });

  it('keeps the record fresh as the page is left (leave and hide), only while work is unsaved', () => {
    const w = fakeWindow();
    let flushes = 0;
    let dirty = true;
    armLeave(w as never, () => dirty, () => { flushes += 1; });
    w.fire('beforeunload');
    w.fire('pagehide');
    expect(flushes).toBe(2);
    dirty = false;
    w.fire('pagehide');
    expect(flushes).toBe(2);
  });
});
