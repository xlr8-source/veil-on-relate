// The Save case button next to the chat toggle: what it saves, where the case goes (the address and the list in this browser), the list's
// keyboard and names, and the opening of a case from the address (on mount and on a hash change), with the notices for a bad or stale one.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import { L } from '../pages/shared/layoutStrings';
import { voiceViolations } from '../pages/testkit';
import { caseBridge } from './bridge';
import type { StoredTurn } from './chat';
import { addEntry, clearList, loadList } from './list';
import { SaveCase } from './SaveCase';
import { caseAddress, decodeCase, encodeCase, readCaseParam, type SavedCase } from './schema';

const W = L.saveCase;
let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let focused: FakeElement[] = [];
const loc = { hash: '#/explore?mode=relate' };
const storage = new Map<string, string>();

beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  focused = [];
  loc.hash = '#/explore?mode=relate';
  storage.clear();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) } });
  Object.assign(globalThis.window, { location: loc, history: { replaceState: (_s: unknown, _t: string, url: string) => { loc.hash = url; } } });
  (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused.push(this); };
  caseBridge.reset();
  clearList();
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  Reflect.deleteProperty(globalThis, 'localStorage');
  vi.useRealTimers();
  undo?.();
});

async function mount(mode: 'ai' | 'relate' | null = 'relate', source?: string) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(SaveCase, { mode, ...(source ? { source } : {}) }), root as unknown as Element); await vi.advanceTimersByTimeAsync(2); });
  return root;
}
/** The shell re-renders Explore on every hash change: the same render again, after the address was changed. */
async function rerender(mode: 'ai' | 'relate' | null = 'relate', source?: string) {
  const { render } = await import('preact');
  await act(async () => { render(h(SaveCase, { mode, ...(source ? { source } : {}) }), root as unknown as Element); await vi.advanceTimersByTimeAsync(2); });
}
const saveBtn = (r: FakeElement) => r.byAttr('data-control', 'save-case')[0]!;
const listBtn = (r: FakeElement) => r.byAttr('data-control', 'saved-cases')[0]!;
const note = (r: FakeElement) => r.byAttr('data-explore', 'save-note')[0]!;
const press = async (el: FakeElement) => { await act(async () => { el.click(); await vi.advanceTimersByTimeAsync(2); }); };
const nameField = (r: FakeElement) => r.byAttr('data-control', 'case-name')[0];
/** Save case now asks for a name first: press it, optionally type a name, press Enter. */
const saveIt = async (r: FakeElement, name?: string) => {
  await press(saveBtn(r));
  const f = nameField(r) as (FakeElement & { value?: string }) | undefined;
  if (!f) return;
  if (name !== undefined) await act(async () => { f.value = name; f.fire('input'); await vi.advanceTimersByTimeAsync(0); });
  await act(async () => { f.key('Enter'); await vi.advanceTimersByTimeAsync(2); });
};
// OWNER-963: Trace is the report alone, so what it publishes is the report's subject and the graph's view (there is no question form).
const publishFull = () => {
  caseBridge.setSubject({ t: 'c:ZZ000501', name: 'Brindle Mill Foods Ltd' });
  caseBridge.setView({ s: '1k', p: 'c:ZZ000501' });
};
const FORM_CASE: SavedCase = { v: 1, d: 'demo', t: 'c:ZZ000501', w: { s: '1k' } };
/** A case saved while Trace still had its question form: it carries the `f` part. */
const OLD_FORM_CASE: SavedCase = { v: 1, d: 'demo', f: { q: 'owners', a: 'c:ZZ000501', n: 8, r: 1 }, w: { s: '1k' } };

describe('placement, names and keyboard', () => {
  it('is a real button named Save case, with an icon, a tooltip and no submit behaviour', async () => {
    const r = await mount();
    const b = saveBtn(r);
    expect(b.localName).toBe('button');
    expect(b.getAttribute('type')).toBe('button');
    expect(b.text).toBe(W.save);
    expect(b.getAttribute('title')).toBe(W.saveTip);
    expect(b.byTag('svg')).toHaveLength(1);
    expect(b.byTag('svg')[0]!.getAttribute('aria-hidden')).toBe('true');
    expect(b.getAttribute('disabled')).toBeNull();
  });
  it('the list button is a disclosure: named Saved cases, collapsed, and pointing at a list that exists', async () => {
    const r = await mount();
    const b = listBtn(r);
    expect(b.localName).toBe('button');
    expect(b.getAttribute('aria-label')).toBe(W.list);
    expect(b.getAttribute('aria-expanded')).toBe('false');
    const list = r.byAttr('id', b.getAttribute('aria-controls')!)[0]!;
    expect(list).toBeDefined();
    expect(list.getAttribute('hidden')).not.toBeNull();
  });
  it('save comes before the list button in the tab order, and the status region is polite and always mounted', async () => {
    const r = await mount();
    const buttons = r.byTag('button').map((x) => x.getAttribute('data-control'));
    expect(buttons.indexOf('save-case')).toBeLessThan(buttons.indexOf('saved-cases'));
    expect(note(r).getAttribute('role')).toBe('status');
    expect(note(r).text).toBe('');
  });
  it('is off while the page has no mode yet (a handed-over question is still being routed)', async () => {
    const r = await mount(null);
    expect(saveBtn(r).getAttribute('disabled')).not.toBeNull();
    await saveIt(r);
    expect(loadList()).toEqual([]);
  });
  it('every word it shows passes the voice rules and avoids the banned phrases', () => {
    for (const s of Object.values(W)) {
      expect(voiceViolations(s)).toEqual([]);
      expect(s).not.toMatch(/\b(with\s+ai|without\s+ai|no\s+ai|ai\s+off)\b/i);
    }
  });
});

describe('saving a case', () => {
  it('in Trace: the list gets a named row holding the report subject and the view, the address is left alone; the status says so', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r);
    const text = loadList()[0]!.text;
    const got = decodeCase(text);
    expect(got).toEqual({ ok: true, value: { v: 1, d: 'demo', t: 'c:ZZ000501', w: { s: '1k', p: 'c:ZZ000501' } } });
    expect(loc.hash).toBe('#/explore?mode=relate'); // Save never writes the address (Orbit ruling)
    expect(loadList()).toEqual([{ name: 'Brindle Mill Foods Ltd, Trace, 1k', mode: 'relate', text, savedAt: expect.any(Number) }]);
    expect(note(r).text).toBe(W.saved);
  });
  it('when the browser cannot store the list, the note does not say "saved": it says what to do first, and the row is still in the list for this visit', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r, 'my secret name');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => storage.get(k) ?? null, setItem: () => { throw new Error('quota'); }, removeItem: (k: string) => storage.delete(k) } });
    await saveIt(r, 'second one');
    expect(note(r).text).toBe(W.notKept);
    expect(note(r).text).not.toBe(W.saved);
    expect(note(r).text).not.toMatch(/second one|my secret name/);
    expect(W.notKept).toMatch(/^(Remove|Free)/);
    expect(W.notKept).not.toMatch(/—/);
    await press(listBtn(r));
    expect(r.byAttr('data-saved', 'open').map((x) => x.text).join('|')).toContain('second one');
  });
  it('the saved note says the case is in the list, and does not claim the address holds it (Save never writes the address)', () => {
    expect(W.saved).not.toMatch(/address|link|bookmark|share/i);
    expect(W.saved).toMatch(/saved cases|list/i);
  });
  it('in Ask: the report subject is not saved (it belongs to Trace), only the view; the address stays plain', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    publishFull();
    await saveIt(r);
    expect(loc.hash).toBe('#/explore');
    expect(decodeCase(loadList()[0]!.text)).toEqual({ ok: true, value: { v: 1, d: 'demo', w: { s: '1k', p: 'c:ZZ000501' } } });
    expect(loadList()[0]).toMatchObject({ name: 'Ask, 1k', mode: 'ai' });
  });
  it('TRACE-LIFE-948 (f): in Trace on the report, the report subject is saved (t) and names the row', async () => {
    const r = await mount('relate');
    caseBridge.setSubject({ t: 'person', name: 'Zorvex Q.' });
    caseBridge.setView({ s: '1k' });
    await saveIt(r);
    expect(decodeCase(loadList()[0]!.text)).toEqual({ ok: true, value: { v: 1, d: 'demo', t: 'person', w: { s: '1k' } } });
    expect(loadList()[0]).toMatchObject({ name: 'Zorvex Q., Trace, 1k', mode: 'relate' });
    caseBridge.setSubject(null);
  });
  it('review P2-1: a report subject a case cannot keep (any other person) is said on save, the case holds no subject, and the row is not named for it', async () => {
    const r = await mount('relate');
    caseBridge.setSubject({ t: null, name: 'Someone Else' });
    caseBridge.setView({ s: '1k' });
    await saveIt(r);
    expect(decodeCase(loadList()[0]!.text)).toEqual({ ok: true, value: { v: 1, d: 'demo', w: { s: '1k' } } });
    expect(loadList()[0]).toMatchObject({ name: 'Trace, 1k' });
    expect(caseBridge.notice()?.kind).toBe('subjectNotKept');
    expect(note(r).text).toBe(W.subjectNotKept);
    caseBridge.setSubject(null);
  });
  it('a report subject a case keeps is saved with the plain notice', async () => {
    const r = await mount('relate');
    caseBridge.setSubject({ t: 'holding', name: 'Hold Co' });
    await saveIt(r);
    expect(caseBridge.notice()?.kind).toBe('saved');
    caseBridge.setSubject(null);
  });
  it('with nothing published it still saves the smallest valid case', async () => {
    const r = await mount('relate');
    await saveIt(r);
    expect(decodeCase(loadList()[0]!.text)).toEqual({ ok: true, value: { v: 1, d: 'demo' } });
  });
  it('saving twice keeps one row', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r); await saveIt(r);
    expect(loadList()).toHaveLength(1);
  });
  it('a Trace case holds only its encoded view, name, mode and save time', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r);
    const text = loadList()[0]!.text;
    expect(atob(text.replace(/-/g, '+').replace(/_/g, '/'))).toMatch(/^[\x20-\x7e]*$/);
    expect(Object.keys(JSON.parse(storage.get('veil:explore:cases:v1')!)[0]).sort()).toEqual(['mode', 'name', 'savedAt', 'text']);
  });
  it('the status goes away by itself', async () => {
    const r = await mount('relate');
    await saveIt(r);
    expect(note(r).text).toBe(W.saved);
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(note(r).text).toBe('');
    expect(caseBridge.notice()).toBeNull();
  });
});

describe('the saved cases list', () => {
  it('opens on press, shows each case as a link to its address, and says so when there are none', async () => {
    const r = await mount('relate');
    await press(listBtn(r));
    expect(listBtn(r).getAttribute('aria-expanded')).toBe('true');
    expect(r.byAttr('id', listBtn(r).getAttribute('aria-controls')!)[0]!.text).toContain(W.listEmpty);
    publishFull();
    await saveIt(r);
    const links = r.byAttr('data-saved', 'open');
    expect(links).toHaveLength(1);
    expect(links[0]!.localName).toBe('a');
    expect(links[0]!.byClass('explore-saved-name')[0]!.text).toBe('Brindle Mill Foods Ltd, Trace, 1k');
    expect(links[0]!.getAttribute('href')).toMatch(/^#\/explore\?mode=relate&case=/); // the row's link is the case address; Save itself left the address alone
  });
  it('Escape closes it, returns focus to its button, and does not reach the page (which would clear the graph)', async () => {
    const r = await mount('relate');
    await press(listBtn(r));
    const region = r.byAttr('id', listBtn(r).getAttribute('aria-controls')!)[0]!;
    await act(async () => { region.key('Escape'); });
    expect(listBtn(r).getAttribute('aria-expanded')).toBe('false');
    expect(focused.at(-1)).toBe(listBtn(r));
    const page = new FakeElement('main', null);
    const seen = vi.fn();
    page.addEventListener('keydown', seen);
    page.appendChild(r);
    await act(async () => { listBtn(r).click(); });
    await act(async () => { r.byAttr('id', listBtn(r).getAttribute('aria-controls')!)[0]!.key('Escape'); });
    expect(seen).not.toHaveBeenCalled();
    page.removeChild(r);
  });
  it('a row can be removed, by a button named for it', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r);
    await press(listBtn(r));
    const rm = r.byAttr('data-saved', 'remove')[0]!;
    expect(rm.localName).toBe('button');
    expect(rm.getAttribute('aria-label')).toBe(W.remove.replace('{name}', 'Brindle Mill Foods Ltd, Trace, 1k'));
    await press(rm);
    expect(loadList()).toEqual([]);
    expect(r.byAttr('data-saved', 'open')).toHaveLength(0);
  });
  it('choosing a row opens that case: a different address is set, and the same address opens it again at once', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r);
    caseBridge.reset();
    await press(listBtn(r));
    const link = r.byAttr('data-saved', 'open')[0]!;
    loc.hash = link.getAttribute('href')!; // the address already is the case (it was opened from the list before)
    const ev = link.fire('click');
    expect(ev.defaultPrevented).toBe(true);
    expect(caseBridge.pendingView('demo')).toEqual({ s: '1k', p: 'c:ZZ000501' }); // the same address: no hash change, so it opens directly
    expect(loc.hash).toBe(link.getAttribute('href'));
  });
  it('a row whose address is not the current one sets the hash, and the next render opens it', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r);
    loc.hash = '#/explore';
    caseBridge.reset();
    await press(listBtn(r));
    const link = r.byAttr('data-saved', 'open')[0]!;
    await act(async () => { link.fire('click'); });
    expect(loc.hash).toBe(link.getAttribute('href'));
    await rerender(); // the shell re-renders Explore on the hash change
    expect(caseBridge.pendingView('demo')?.s).toBe('1k');
  });
});

describe('opening a case from the address', () => {
  const at = (c: SavedCase, mode: 'ai' | 'relate' = 'relate') => caseAddress('#/explore', mode, c);
  it('on mount: a good case goes to the page parts, and the address keeps it (it is the link)', async () => {
    loc.hash = at(FORM_CASE);
    await mount('relate');
    expect(caseBridge.pendingView('demo')).toEqual(FORM_CASE.w);
    expect(loc.hash).toBe(at(FORM_CASE));
    expect(caseBridge.notice()).toBeNull();
  });
  it('OWNER-963: a case saved with the old question form (its f part) still opens: the view is requested, the form is ignored, and nothing is said', async () => {
    loc.hash = at(OLD_FORM_CASE);
    await mount('relate');
    expect(caseBridge.pendingView('demo')).toEqual(OLD_FORM_CASE.w);
    expect(caseBridge.pendingSubject('demo')).toEqual({ t: null });
    expect(caseBridge.notice()).toBeNull();
    expect(loc.hash).toBe(at(OLD_FORM_CASE));
  });
  it('no case in the address: nothing is requested and nothing is said', async () => {
    await mount('relate');
    expect(caseBridge.pendingView('demo')).toBeNull();
    expect(caseBridge.notice()).toBeNull();
  });
  it('a bad case: the page opens as usual, a short notice says so, and the case key leaves the address', async () => {
    loc.hash = '#/explore?mode=relate&case=%%%not-a-case';
    const r = await mount('relate');
    expect(caseBridge.pendingView('demo')).toBeNull();
    expect(note(r).text).toBe(W.bad);
    expect(loc.hash).toBe('#/explore?mode=relate');
    loc.hash = '#/explore?mode=relate&case=e30';
    await rerender();
    expect(note(r).text).toBe(W.bad);
    expect(loc.hash).toBe('#/explore?mode=relate');
  });
  it('a case of another dataset is stale: the same notice route, nothing requested', async () => {
    loc.hash = `#/explore?mode=relate&case=${encodeCase({ v: 1, d: 'uk', f: { q: 'owners', a: 'c:ZZ000501' } })}`;
    const r = await mount('relate');
    expect(caseBridge.pendingView('demo')).toBeNull();
    expect(note(r).text).toBe(W.stale);
    expect(loc.hash).toBe('#/explore?mode=relate');
  });
  it('a case the page parts reject (stale) shows the stale notice and leaves the address clean', async () => {
    loc.hash = at(FORM_CASE);
    const r = await mount('relate');
    await act(async () => { caseBridge.reject('stale'); await vi.advanceTimersByTimeAsync(2); });
    expect(note(r).text).toBe(W.stale);
    expect(loc.hash).toBe('#/explore?mode=relate');
  });
  it('an address that changed by the next render opens the new case, and a remount of the button does not open the same case twice', async () => {
    const r = await mount('relate');
    loc.hash = at(FORM_CASE);
    await rerender();
    expect(caseBridge.pendingView('demo')).toEqual(FORM_CASE.w);
    caseBridge.acceptView();
    await act(async () => { (await import('preact')).render(null, r as unknown as Element); });
    await mount('relate');
    expect(caseBridge.pendingView('demo')).toBeNull(); // the same text is not requested again
  });
  it('the case in an address is opened again when the address changes back to it, even though it was the last one opened', async () => {
    loc.hash = at(FORM_CASE);
    await mount('relate');
    caseBridge.acceptView();
    loc.hash = '#/explore?mode=relate';
    await rerender();
    expect(caseBridge.pendingView('demo')).toBeNull();
    loc.hash = at(FORM_CASE);
    await rerender();
    expect(caseBridge.pendingView('demo')).toEqual(FORM_CASE.w);
  });
  it('a save opens nothing and writes no address, so a re-render has no case to open', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r);
    await rerender();
    expect(caseBridge.pendingView('demo')).toBeNull();
  });
  it('adds no listener to the window: the page holds exactly one hashchange handler, the shell\'s and Explore\'s own', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const r = await mount('relate');
    await press(listBtn(r));
    expect(add.mock.calls.filter((c) => c[0] === 'hashchange')).toHaveLength(0);
  });
  it('where the window has no location at all it does nothing and does not throw', async () => {
    Object.assign(globalThis.window, { location: undefined, history: undefined });
    const r = await mount('relate');
    await saveIt(r);
    expect(caseBridge.pendingView('demo')).toBeNull();
  });
});

describe('naming a case (owner #693: "it should ask me to name it")', () => {
  it('pressing Save case saves nothing yet: it opens a small named field, prefilled with the company and the mode, and puts the focus in it', async () => {
    const r = await mount('relate');
    publishFull();
    expect(nameField(r)).toBeUndefined();
    await press(saveBtn(r));
    const f = nameField(r) as FakeElement & { value?: string };
    expect(f).toBeDefined();
    expect(f.localName).toBe('input');
    expect(f.getAttribute('aria-label')).toBe(W.nameLabel);
    expect(f.value ?? f.getAttribute('value')).toBe('Brindle Mill Foods Ltd, Trace, 1k');
    expect(focused.at(-1)).toBe(f);
    expect(loadList()).toEqual([]);
    expect(readCaseParam(loc.hash)).toBeNull();
  });
  it('Enter saves under the typed name; the list shows that name', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r, 'Mill foods, my first look');
    expect(loadList()[0]!.name).toBe('Mill foods, my first look');
    expect(nameField(r)).toBeUndefined();
    expect(note(r).text).toBe(W.saved);
    await press(listBtn(r));
    expect(r.byClass('explore-saved-name')[0]!.text).toBe('Mill foods, my first look');
  });
  it('an emptied name falls back to the default one, so Enter never saves a nameless row', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    publishFull();
    await saveIt(r, '   ');
    expect(loadList()[0]!.name).toBe('Ask, 1k');
  });
  it('Escape cancels: nothing saved, the address unchanged, the field gone, the focus back on Save case, and the page does not hear the key', async () => {
    const r = await mount('relate');
    publishFull();
    const before = loc.hash;
    const page = new FakeElement('main', null);
    const seen = vi.fn();
    page.addEventListener('keydown', seen);
    page.appendChild(r);
    await press(saveBtn(r));
    await act(async () => { nameField(r)!.key('Escape'); });
    expect(nameField(r)).toBeUndefined();
    expect(loadList()).toEqual([]);
    expect(loc.hash).toBe(before);
    expect(focused.at(-1)).toBe(saveBtn(r));
    expect(seen).not.toHaveBeenCalled();
    page.removeChild(r);
  });
  it('has a Save button and a Cancel button beside the field, both real buttons, for a touch screen with no Enter', async () => {
    const r = await mount('relate');
    publishFull();
    await press(saveBtn(r));
    const ok = r.byAttr('data-control', 'case-name-save')[0]!;
    const no = r.byAttr('data-control', 'case-name-cancel')[0]!;
    expect(ok.localName).toBe('button');
    expect(no.localName).toBe('button');
    await press(no);
    expect(loadList()).toEqual([]);
    await press(saveBtn(r));
    await press(r.byAttr('data-control', 'case-name-save')[0]!);
    expect(loadList()).toHaveLength(1);
  });
  it('names stay out of the address: only the list row holds the name', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r, 'Secret nickname');
    expect(decodeURIComponent(loc.hash)).not.toMatch(/Secret|nickname/);
  });
  it('the field, its buttons and the list rows are 44 px targets and the name field is keyboard reachable in the stylesheet', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('./saveCase.css', import.meta.url), 'utf8');
    const rule = (sel: string) => css.split('}').find((b) => b.includes(sel)) ?? '';
    expect(rule('.explore-save-name-field')).toMatch(/min-height:\s*44px/);
    expect(rule('.explore-save-name-btn')).toMatch(/min-height:\s*44px/);
    expect(css).toMatch(/^\.explore-saved-open \{[^}]*min-height: 44px/m);
    expect(css).toMatch(/^\.explore-saved-remove \{[^}]*width: 44px; height: 44px/m);
    expect(css).toMatch(/\.explore-save-name-field:focus-visible/);
  });
  it('every word of the name field passes the voice rules', () => {
    for (const k of ['nameLabel', 'nameSave', 'nameCancel'] as const) expect(voiceViolations(W[k])).toEqual([]);
  });
});

describe('a case keeps its chat in the list, never in the address (owner #692)', () => {
  const answer = { role: 'answer', ui: { components: [], sync: {} }, caption: 'c', relate: null } as unknown as StoredTurn;
  const chat: StoredTurn[] = [{ role: 'user', text: 'who owns Alpha' }, answer];
  const stored = () => JSON.parse(storage.get('veil:explore:cases:v1')!);

  it('a free-text chat on screen is saved with the row (not in the address) and named from its first question', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    publishFull();
    caseBridge.setChat(chat);
    await saveIt(r);
    expect(stored()[0].chat).toEqual(chat);
    expect(decodeURIComponent(loc.hash)).not.toMatch(/Alpha|owns/);
    expect(stored()[0].name).toBe('who owns Alpha, Ask, 1k');
  });
  it('keeps the worked example transcript on the row and its ID in the shareable case', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    publishFull();
    caseBridge.setExample({ id: 'demo-owners-1', question: 'Who controls Brindle Property Ltd?' });
    caseBridge.setChat(chat);
    await saveIt(r);
    expect(stored()[0].chat).toEqual(chat);
    expect(decodeCase(loadList()[0]!.text)).toMatchObject({ ok: true, value: { x: 'demo-owners-1' } });
    expect(loadList()[0]!.name).toBe('Brindle Property Ltd, Ask, 1k');
  });
  it('Trace has no chat to keep', async () => {
    const r = await mount('relate');
    publishFull();
    caseBridge.setChat(chat);
    await saveIt(r);
    expect(stored()[0]).not.toHaveProperty('chat');
  });
  it('a chat with no answer yet is not stored', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    caseBridge.setChat([chat[0]!]);
    await saveIt(r);
    expect(stored()[0]).not.toHaveProperty('chat');
  });
  it('choosing the row in the list hands its chat to the chat panel; the view goes as before', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    publishFull();
    caseBridge.setChat(chat);
    await saveIt(r);
    loc.hash = '#/explore';
    caseBridge.reset();
    await press(listBtn(r));
    await act(async () => { r.byAttr('data-saved', 'open')[0]!.fire('click'); await vi.advanceTimersByTimeAsync(2); });
    await rerender('ai');
    expect(caseBridge.pendingChat('demo')).toEqual(chat);
    expect(caseBridge.pendingView('demo')).toEqual({ s: '1k', p: 'c:ZZ000501' });
  });
  it('two rows with the same view and different chats each bring back their own chat', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    publishFull();
    const other: StoredTurn[] = [{ role: 'user', text: 'second question' }, answer];
    caseBridge.setChat(chat); await saveIt(r, 'one');
    caseBridge.setChat(other); await saveIt(r, 'two');
    expect(loadList().map((e) => e.name)).toEqual(['two', 'one']);
    loc.hash = '#/explore';
    caseBridge.reset();
    await press(listBtn(r));
    const links = r.byAttr('data-saved', 'open');
    await act(async () => { links[1]!.fire('click'); await vi.advanceTimersByTimeAsync(2); });
    await rerender('ai');
    expect(caseBridge.pendingChat('demo')).toEqual(chat);
  });
  it('the same case opened from a shared address (no row in this browser) has no chat; a plain address asks for none even with rows in the list', async () => {
    const view: SavedCase = { v: 1, d: 'demo', w: { s: '1k' } };
    loc.hash = caseAddress('#/explore', 'ai', view);
    await mount('ai');
    expect(caseBridge.pendingChat('demo')).toBeNull();
    expect(caseBridge.pendingView('demo')).toEqual({ s: '1k' });
    caseBridge.reset();
    addEntry({ name: 'kept', mode: 'ai', text: encodeCase(view), chat });
    loc.hash = '#/explore';
    await rerender('ai');
    expect(caseBridge.pendingChat('demo')).toBeNull();
    expect(caseBridge.pendingView('demo')).toBeNull();
  });
  it('refresh after Save is clean: the address is unchanged by Save, and a new page load at it asks for no chat and no view (Orbit ruling)', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    publishFull();
    caseBridge.setChat(chat);
    await saveIt(r);
    expect(loc.hash).toBe('#/explore');
    expect(loadList()[0]!.chat).toEqual(chat); // the chat is in the list, for opening the case from it
    await act(async () => { (await import('preact')).render(null, r as unknown as Element); });
    caseBridge.reset(); // a new page load knows nothing
    await mount('ai');
    expect(caseBridge.pendingChat('demo')).toBeNull();
    expect(caseBridge.pendingView('demo')).toBeNull();
  });
  it('a refresh at an opened case address brings no chat back, whichever of two rows sharing that view was opened (a fresh load cannot know which)', async () => {
    const view: SavedCase = { v: 1, d: 'demo', w: { s: '1k' } };
    const other: StoredTurn[] = [{ role: 'user', text: 'second question' }, answer];
    addEntry({ name: 'one', mode: 'ai', text: encodeCase(view), chat });
    addEntry({ name: 'two', mode: 'ai', text: encodeCase(view), chat: other });
    loc.hash = caseAddress('#/explore', 'ai', view); // the address after opening a row, then F5: nothing chose a row on this load
    await mount('ai');
    expect(caseBridge.pendingChat('demo')).toBeNull();
    expect(caseBridge.pendingView('demo')).toEqual({ s: '1k' }); // the view itself still comes back from the address
  });
  it('a case that is turned away drops its chat too', async () => {
    const view: SavedCase = { v: 1, d: 'demo', w: { s: '1k' } };
    addEntry({ name: 'kept', mode: 'ai', text: encodeCase(view), chat });
    loc.hash = caseAddress('#/explore', 'ai', view);
    await mount('ai');
    await act(async () => { caseBridge.reject('stale'); await vi.advanceTimersByTimeAsync(2); });
    expect(caseBridge.pendingChat('demo')).toBeNull();
  });
});

// R3-FIX3-1203 (Codex P1-3): a case belongs to the store it was saved on (the demo, or the visitor's file by its bytes), not to the address's dataset key, which stays
// the demo's while a file is open. A case of the other store is turned away as stale, so its chat and view never reach the graph of the store now shown.
describe('a case is bound to the store it was saved on', () => {
  const FILE = 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12';
  const answer = { role: 'answer', ui: { components: [], sync: {} }, caption: 'c', relate: null } as unknown as StoredTurn;
  const chat: StoredTurn[] = [{ role: 'user', text: 'who owns Alpha' }, answer];
  const openRow = async (r: FakeElement, source?: string) => {
    loc.hash = '#/explore';
    caseBridge.reset();
    await press(listBtn(r));
    await act(async () => { r.byAttr('data-saved', 'open')[0]!.fire('click'); await vi.advanceTimersByTimeAsync(2); });
    await rerender('ai', source);
  };

  it('a demo case with a chat, opened while a file is open, is turned away: its chat and view are not handed to the page', async () => {
    const r = await mount('ai');
    loc.hash = '#/explore';
    publishFull();
    caseBridge.setChat(chat);
    await saveIt(r);
    await rerender('ai', FILE);
    await openRow(r, FILE);
    expect(caseBridge.pendingChat('demo')).toBeNull();
    expect(caseBridge.pendingView('demo')).toBeNull();
    expect(note(r).text).toBe(W.stale);
  });
  it('a case saved while a file is open names that file, so the demo turns it away and the same file opens it', async () => {
    const r = await mount('ai', FILE);
    loc.hash = '#/explore';
    publishFull();
    caseBridge.setChat(chat);
    await saveIt(r);
    const got = decodeCase(loadList()[0]!.text);
    expect(got.ok && got.value.d).toBe(`f${FILE.slice(0, 15)}`);
    expect(r.byAttr('data-saved', 'open')[0]?.getAttribute('href') ?? '').not.toContain('data=');   // the address names no dataset for a file
    await rerender('ai');
    await openRow(r);
    expect(caseBridge.pendingView('demo')).toBeNull();
    expect(note(r).text).toBe(W.stale);
    await rerender('ai', FILE);
    await openRow(r, FILE);
    expect(caseBridge.pendingChat(`f${FILE.slice(0, 15)}`)).toEqual(chat);
    expect(caseBridge.pendingView(`f${FILE.slice(0, 15)}`)).toEqual({ s: '1k', p: 'c:ZZ000501' });
  });
  it('clears the current marker on a newly saved row when the store changes', async () => {
    const r = await mount('relate');
    publishFull();
    await saveIt(r);
    await press(listBtn(r));
    expect(r.byAttr('data-saved', 'open')[0]!.getAttribute('aria-current')).toBe('true');
    await rerender('relate', FILE);
    expect(r.byAttr('data-saved', 'open')[0]!.getAttribute('aria-current')).toBeNull();
  });

  it('a case still waiting for the graph when the store swaps is dropped, not restored onto the new store', async () => {
    await mount('relate');
    await act(async () => { caseBridge.request(FORM_CASE); await vi.advanceTimersByTimeAsync(2); });
    expect(caseBridge.pendingView('demo')).not.toBeNull();   // the control: it waits for the page's data
    await rerender('relate', FILE);
    expect(caseBridge.pendingView('demo')).toBeNull();
  });
  it('a case still waiting for another store when the page mounts is dropped, so it does not come back when that file is opened again (R3-FIX6-1203 F2)', async () => {
    const fileStore = `f${FILE.slice(0, 15)}`;
    await act(async () => { caseBridge.request({ ...FORM_CASE, d: fileStore }); await vi.advanceTimersByTimeAsync(2); });   // it waited while Explore was away
    expect(caseBridge.pendingView(fileStore)).not.toBeNull();   // the control: it waits for its own store
    await mount('relate');   // Explore comes back on the demo
    expect(caseBridge.pendingView(fileStore)).toBeNull();
    await rerender('relate', FILE);   // the same file is opened again
    expect(caseBridge.pendingView(fileStore)).toBeNull();
  });
});

// OWNER-963 (owner #963): the "?" button sits right of Save case and shows the facts of the loaded data. SaveCase draws it from the facts the page hands in, and keeps
// the group to one open box at a time: the facts, the saved list and the name field never stand on top of each other.
describe('the "?" facts button (OWNER-963)', () => {
  const FACTS = { name: 'relate-demo.rl', fictional: true, companies: 5003, people: 4003, entities: 603, links: 4864, ms: 30 };
  async function mountFacts(mode: 'ai' | 'relate' | null = 'ai') {
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    await act(async () => { render(h(SaveCase, { mode, facts: FACTS }), root as unknown as Element); await vi.advanceTimersByTimeAsync(2); });
    return root;
  }
  const factsBtn = (r: FakeElement) => r.byAttr('data-control', 'data-facts')[0]!;
  const box = (r: FakeElement) => r.byAttr('data-facts', 'popover')[0]!;
  const controls = (r: FakeElement) => r.byTag('button').map((b) => b.getAttribute('data-control')).filter((c) => c !== null);

  it('with facts it is right of Save case, before New case and the saved list; without facts the group has no "?"', async () => {
    const r = await mountFacts('ai');
    expect(controls(r).slice(0, 4)).toEqual(['save-case', 'data-facts', 'new-case', 'saved-cases']);
    await act(async () => { (await import('preact')).render(h(SaveCase, { mode: 'ai' }), r as unknown as Element); await vi.advanceTimersByTimeAsync(2); });
    expect(r.byAttr('data-control', 'data-facts')).toHaveLength(0);
    expect(controls(r)).toEqual(['save-case', 'new-case', 'saved-cases']);
  });

  it('the facts live inside the Save case group, so its press-away and layout cover them', async () => {
    const r = await mountFacts('relate');
    expect(r.byAttr('data-explore', 'save-case')[0]!.byAttr('data-control', 'data-facts')).toHaveLength(1);
    expect(box(r).getAttribute('aria-label')).toBe('About this data');
  });

  it('opening the facts closes the saved list; opening the list closes the facts; the name field does too', async () => {
    const r = await mountFacts('relate');
    await press(listBtn(r));
    expect(listBtn(r).getAttribute('aria-expanded')).toBe('true');
    await press(factsBtn(r));
    expect(factsBtn(r).getAttribute('aria-expanded')).toBe('true');
    expect(listBtn(r).getAttribute('aria-expanded')).toBe('false');
    await press(listBtn(r));
    expect(listBtn(r).getAttribute('aria-expanded')).toBe('true');
    expect(factsBtn(r).getAttribute('aria-expanded')).toBe('false');
    await press(factsBtn(r));
    await press(saveBtn(r));
    expect(nameField(r)).toBeDefined();
    expect(factsBtn(r).getAttribute('aria-expanded')).toBe('false');
    await press(factsBtn(r));
    expect(factsBtn(r).getAttribute('aria-expanded')).toBe('true');
    expect(nameField(r)).toBeUndefined();
  });

  it('Escape with the facts open closes only the facts and does not reach the page', async () => {
    const r = await mountFacts('relate');
    const reached: unknown[] = [];
    (r as FakeElement).addEventListener('keydown', (e) => reached.push(e));
    await press(factsBtn(r));
    await act(async () => { box(r).key('Escape'); await vi.advanceTimersByTimeAsync(2); });
    expect(factsBtn(r).getAttribute('aria-expanded')).toBe('false');
    expect(reached).toHaveLength(0);
  });
});
