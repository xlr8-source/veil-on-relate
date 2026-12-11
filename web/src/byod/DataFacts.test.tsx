// OWNER-963 (owner #963): the "?" button next to Save case. It opens a small popover with the facts of the data that is loaded (file name, companies, people, entities, control
// links, Relate count time) and the privacy line; "Fictional data" only on the demo. It is a button with a name, the popover opens on press, Escape closes it and the focus goes back to the
// button, and a press outside closes it. The fake DOM has no layout, so no-sideways-scroll and fit are proved in a real browser (e2e/owner-963-ui.spec.mjs).
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import { voiceViolations } from '../pages/testkit';
import { DataFactsButton } from './DataFacts';
import type { DataFacts } from './dataFacts';
import { BYOD } from './strings';

const DEMO: DataFacts = { name: 'relate-demo.rl', fictional: true, companies: 5003, people: 4003, entities: 603, links: 4864, ms: 30 };
const FILE: DataFacts = { name: 'mine.rl', fictional: false, companies: 34, people: 10, entities: 0, links: 34, ms: 4.2 };

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let focused: FakeElement[] = [];
let pointerAway: ((e: { target: unknown }) => void)[] = [];
beforeEach(() => {
  undo = installDom();
  focused = [];
  pointerAway = [];
  (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused.push(this); };
  // the fake document has no listeners of its own: a spy that keeps the pointerdown handler, so a press outside can be sent
  Object.assign(globalThis.document, {
    addEventListener: (t: string, f: (e: { target: unknown }) => void) => { if (t === 'pointerdown') pointerAway.push(f); },
    removeEventListener: (t: string, f: (e: { target: unknown }) => void) => { pointerAway = pointerAway.filter((x) => x !== f || t !== 'pointerdown'); },
  });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  undo?.();
});
async function mount(facts: DataFacts, outer: { onKeyDown?: (e: unknown) => void } = {}): Promise<FakeElement> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h('div', { onKeyDown: outer.onKeyDown }, h(DataFactsButton, { facts })), root as unknown as Element); });
  return root;
}
const button = (r: FakeElement) => r.byAttr('data-control', 'data-facts')[0]!;
const popover = (r: FakeElement) => r.byAttr('data-facts', 'popover')[0]!;
const row = (r: FakeElement, key: string) => r.byAttr('data-facts', key)[0]?.text;
const open = async (r: FakeElement) => { await act(async () => { button(r).click(); }); };

describe('the "?" button', () => {
  it('is one real button with an accessible name, not just a tooltip; it says whether the facts are open and which box it opens', async () => {
    const r = await mount(DEMO);
    const b = button(r);
    expect(b.localName).toBe('button');
    expect(b.getAttribute('type')).toBe('button');
    expect(b.getAttribute('aria-label')).toBe(BYOD.facts.open);
    expect(b.getAttribute('aria-label')).toBe('About this data');
    expect(b.getAttribute('aria-expanded')).toBe('false');
    expect(b.getAttribute('aria-controls')).toBe(popover(r).getAttribute('id'));
    expect(b.text).toBe('');                                         // an icon only: the name is not drawn
    expect(b.byTag('svg')[0]?.getAttribute('aria-hidden')).toBe('true');
    expect(popover(r).attrs.has('hidden')).toBe(true);
  });

  it('opens the facts on a press (the box takes the focus, like the graph key) and closes them on a second press', async () => {
    const r = await mount(DEMO);
    await open(r);
    expect(button(r).getAttribute('aria-expanded')).toBe('true');
    expect(popover(r).attrs.has('hidden')).toBe(false);
    expect(focused).toContain(popover(r));
    await open(r);
    expect(button(r).getAttribute('aria-expanded')).toBe('false');
    expect(popover(r).attrs.has('hidden')).toBe(true);
  });

  it('Escape closes the facts, the focus goes back to the button, and the key is used up (it must not also clear the graph answer)', async () => {
    const outer: unknown[] = [];
    const r = await mount(DEMO, { onKeyDown: (e) => outer.push(e) });
    await open(r);
    focused.length = 0;
    let event!: { defaultPrevented: boolean };
    await act(async () => { event = popover(r).key('Escape'); });
    expect(popover(r).attrs.has('hidden')).toBe(true);
    expect(button(r).getAttribute('aria-expanded')).toBe('false');
    expect(focused).toEqual([button(r)]);
    expect(event.defaultPrevented).toBe(true);
    expect(outer).toHaveLength(0);
  });

  it('Escape with the facts closed is not taken: the page still hears it', async () => {
    const outer: unknown[] = [];
    const r = await mount(DEMO, { onKeyDown: (e) => outer.push(e) });
    await act(async () => { button(r).key('Escape'); });
    expect(outer).toHaveLength(1);
    expect(focused).toEqual([]);
  });

  it('a press outside closes the facts; a press inside does not', async () => {
    const r = await mount(DEMO);
    await open(r);
    expect(pointerAway).toHaveLength(1);
    await act(async () => { pointerAway[0]!({ target: popover(r).byTag('dl')[0] }); });
    expect(popover(r).attrs.has('hidden')).toBe(false);
    await act(async () => { pointerAway[0]!({ target: new FakeElement('main', null) }); });
    expect(popover(r).attrs.has('hidden')).toBe(true);
    expect(pointerAway).toHaveLength(0);                                // the listener is let go when it is closed
  });
});

describe('the facts', () => {
  it('the demo shows the file name, fictional mark, counts, Relate count time and privacy line', async () => {
    const r = await mount(DEMO);
    expect(row(r, 'name')).toBe('relate-demo.rl');
    expect(row(r, 'fictional')).toBe('Fictional data');
    expect([row(r, 'companies'), row(r, 'people'), row(r, 'entities'), row(r, 'links'), row(r, 'read')]).toEqual(['5,003', '4,003', '603', '4,864', '30 ms']);
    expect(popover(r).byTag('dt').map((e) => e.text)).toEqual(['Companies', 'People', 'Entities', 'Control links', 'Counted by Relate in']);
    expect(row(r, 'privacy')).toBe('Read in this tab. Nothing leaves this machine.');
  });

  it('an uploaded file: its own name and figures, the privacy line, and no "Fictional data" anywhere in the facts', async () => {
    const r = await mount(FILE);
    expect(row(r, 'name')).toBe('mine.rl');
    expect(r.byAttr('data-facts', 'fictional')).toHaveLength(0);
    expect(popover(r).text).not.toContain('Fictional');
    expect([row(r, 'companies'), row(r, 'people'), row(r, 'entities'), row(r, 'links'), row(r, 'read')]).toEqual(['34', '10', '0', '34', '4 ms']);
    expect(row(r, 'privacy')).toBe('Read in this tab. Nothing leaves this machine.');
  });

  it('a count time under half a millisecond says "<1 ms", never "0 ms"', async () => {
    const r = await mount({ ...FILE, ms: 0.3 });
    expect(row(r, 'read')).toBe('<1 ms');
  });

  it('a figure not known yet says so in words (never a zero it does not know), and so does a time Relate has not measured', async () => {
    const r = await mount({ ...DEMO, companies: null, people: null, entities: null, links: null, ms: null });
    for (const key of ['companies', 'people', 'entities', 'links', 'read']) expect(row(r, key), key).toBe('Not counted yet');
    expect(popover(r).byTag('dt').at(-1)?.text).toBe('Relate count time');
  });

  it('the count time row carries the proof hooks (data-relate-run counts and the ms) only once Relate counted', async () => {
    const r = await mount(DEMO);
    const proof = r.byAttr('data-relate-run', 'counts');
    expect(proof).toHaveLength(1);
    expect(proof[0]!.getAttribute('data-relate-ms')).toBe('30');
    const none = await (async () => { await act(async () => { (await import('preact')).render(null, root as unknown as Element); }); return mount({ ...DEMO, ms: null }); })();
    expect(none.byAttr('data-relate-run')).toHaveLength(0);
  });

  it('a long file name is cut to 32 characters with an ellipsis, and the whole name is its title', async () => {
    const name = `${'a'.repeat(60)}.rl`;
    const r = await mount({ ...FILE, name });
    const shown = r.byAttr('data-facts', 'name')[0]!;
    expect(Array.from(shown.text)).toHaveLength(32);
    expect(shown.text.endsWith('…')).toBe(true);
    expect(shown.getAttribute('title')).toBe(name);
  });

  it('a file name is shown as text, never as markup', async () => {
    const r = await mount({ ...FILE, name: '<img src=x onerror=alert(1)>.rl' });
    expect(r.byTag('img')).toHaveLength(0);
    expect(row(r, 'name')).toBe('<img src=x onerror=alert(1)>.rl');
  });

  it('every word of the facts passes the voice rules (no em dash, no banned phrase)', () => {
    for (const text of Object.values(BYOD.facts)) expect(voiceViolations(String(text)), String(text)).toEqual([]);
  });
});

// OWNER-987 (owner #987): the box opens right under the "?" with a small pointer at it. The fake DOM has no layout, so these only prove the parts: the pointer is its own element
// (so a browser can measure where it aims), it exists only while the box is open, and the corner is chosen from the measurements the page gives. The real geometry is in e2e/owner-987.spec.mjs.
describe('the box is anchored at the "?" (owner #987)', () => {
  const tip = (r: FakeElement) => r.byAttr('data-facts', 'tip')[0];

  it('has a pointer that screen readers skip, drawn only while the box is open', async () => {
    const r = await mount(DEMO);
    expect(tip(r)).toBeDefined();
    expect(tip(r)!.getAttribute('aria-hidden')).toBe('true');
    expect(tip(r)!.attrs.has('hidden')).toBe(true);
    await open(r);
    expect(tip(r)!.attrs.has('hidden')).toBe(false);
    await open(r);
    expect(tip(r)!.attrs.has('hidden')).toBe(true);
  });

  it('puts the box on the start of the "?" while it fits and on its end when it would pass the edge of the window', async () => {
    Object.assign(globalThis.window, { innerWidth: 1000 });
    const r = await mount(DEMO);
    button(r).box = { left: 200, top: 60, width: 32, height: 32 };
    popover(r).box = { left: 0, top: 0, width: 304, height: 200 };
    await open(r);
    expect(popover(r).getAttribute('data-align')).toBe('start');
    await open(r);
    button(r).box = { left: 900, top: 60, width: 32, height: 32 };
    await open(r);
    expect(popover(r).getAttribute('data-align')).toBe('end');
  });
});
