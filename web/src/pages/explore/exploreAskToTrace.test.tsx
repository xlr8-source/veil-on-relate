// OWNER-1038 (owner #1038): Trace opens on its start state (the search box, the hint, Browse companies) after an Ask answer too. A node the visitor picked in Ask is
// a card pinned on the graph; it belongs to Ask. A plain switch to Trace, with no company asked for, does not carry it over (before: the card stayed up over Trace's
// start state, so Trace "opened on a selected node"). What a visitor or an address asks for is not touched: a company in the address, a pick, a click on a node while
// Trace is open. Trace -> Ask never touches the card either: it is the Ask side's.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { caseBridge } from '../../savecase/bridge';

const shared = vi.hoisted(() => ({ view: null as any, panel: null as any, pins: [] as unknown[] }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    shared.panel = p;
    if (shared.pins.at(-1) !== p.pin) shared.pins.push(p.pin);
    useEffect(() => { p.onView?.(shared.view); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));

const { Explore } = await import('./Explore');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  caseBridge.reset();
  shared.view = graphDouble();
  shared.pins = [];
  Object.assign(globalThis.window, {
    innerWidth: 1280,
    history: { replaceState() {}, pushState() {} },
    location: { hash: '#/explore' },
  });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  vi.useRealTimers();
  undo?.();
});

async function mount(props: Record<string, unknown>) {
  const { render } = await import('preact');
  const backend = createFixtureBackend();
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...props })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(20);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  return root;
}
const advance = (ms = 50) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const tab = (r: FakeElement, m: 'ai' | 'relate') => r.byAttr('id', `explore-tab-${m}`)[0]!;
const choose = async (r: FakeElement, m: 'ai' | 'relate') => { await act(async () => { tab(r, m).click(); }); await advance(); };
const shown = (r: FakeElement) => r.byAttr('data-report')[0]!.getAttribute('data-subject');
/** The card GraphPanel pins when a node is clicked, as the page hears it (the card reaches the page after the click, in an effect). */
const pinCard = async (id: string | null) => { await act(async () => { shared.panel.onPin?.(id); }); await advance(); };
/** How many times the page told the graph to close or set its card: each hand-over is one object (GraphPanel takes it once). */
const handedPins = () => shared.pins.filter((p) => p !== null && p !== undefined);

describe('a plain switch from Ask to Trace (#1038)', () => {
  it('closes the card picked in Ask when Trace has no company: the start state shows no node selected', async () => {
    const r = await mount({});
    expect(tab(r, 'ai').getAttribute('aria-selected')).toBe('true');
    await pinCard('p:W0001'); // a node clicked in Ask: its card is pinned on the graph
    expect(handedPins()).toHaveLength(0); // Ask keeps its own card
    await choose(r, 'relate');
    expect(tab(r, 'relate').getAttribute('aria-selected')).toBe('true');
    expect(shown(r)).toBe(''); // the start state, no company
    expect(handedPins()).toHaveLength(1);
    expect(shared.panel.pin).toEqual({ source: 'demo', id: null }); // the graph is told to close the card (GraphPanel pin: a null id closes it)
  });

  it('does it every time Trace is entered from Ask, whatever the card was', async () => {
    const r = await mount({});
    await pinCard('p:W0001');
    await choose(r, 'relate');
    await choose(r, 'ai');
    await pinCard('c:ZZ030010');
    await choose(r, 'relate');
    expect(handedPins()).toHaveLength(2);
    expect(shared.panel.pin).toEqual({ source: 'demo', id: null });
    expect(shown(r)).toBe('');
  });

  it('leaves the card alone going the other way: Trace to Ask is the Ask side\'s', async () => {
    const r = await mount({ mode: 'relate' });
    await pinCard('p:W0001');
    await choose(r, 'ai');
    expect(handedPins()).toHaveLength(0);
  });

  it('does not touch what was asked for: Trace on a company from the address keeps its company and its card across a visit to Ask', async () => {
    const r = await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    expect(shown(r)).toBe('c:ZZ000501');
    await pinCard('c:ZZ000501');
    await choose(r, 'ai');
    await choose(r, 'relate');
    expect(shown(r)).toBe('c:ZZ000501');
    expect(handedPins()).toHaveLength(0);
  });

  it('a click on a node while Trace is open at its start state still opens Trace on that company', async () => {
    const r = await mount({});
    await choose(r, 'relate');
    expect(shown(r)).toBe('');
    await act(async () => { shared.panel.onSelect('c:ZZ000502'); });
    await advance();
    expect(shown(r)).toBe('c:ZZ000502');
  });

  it('a click on a node while Ask is open does not give Trace a company', async () => {
    const r = await mount({});
    await act(async () => { shared.panel.onSelect('c:ZZ000502'); });
    await advance();
    await choose(r, 'relate');
    expect(shown(r)).toBe('');
  });
});

// OWNER-1051 ruling 1 (Trace keep-as-built): the three rules together. (a) The first open of Trace is the company list with nothing selected (above, "a click on a node while
// Trace is open at its start state", and e2e/owner-1020.spec.mjs). (c) An Ask answer or a node clicked in Ask never gives Trace a company (above, and the OWNER-1038 e2e test).
// (b) is pinned here: a company the visitor opened in Trace by picking it from the list (not only one named in the address) is still the open company after a visit to Ask.
describe('a company the visitor opened in Trace stays open across a visit to Ask (#1051 ruling 1b)', () => {
  const firstListed = (r: FakeElement) => r.byAttr('aria-label', 'Browse companies')[0]!.byTag('li')[0]!.byTag('button')[0]!;

  it('a company picked from the Browse companies list is the same company when the visitor comes back from Ask', async () => {
    const r = await mount({ mode: 'relate' });
    expect(shown(r)).toBe(''); // (a) the list, nothing selected
    await act(async () => { firstListed(r).click(); });
    await advance();
    const picked = shown(r);
    expect(picked).toMatch(/^c:/); // the pick opened a company (not an address, not a node click)
    await choose(r, 'ai');
    await choose(r, 'relate');
    expect(shown(r)).toBe(picked);
    expect(handedPins()).toHaveLength(0); // and no card was closed on the way: the plain switch only clears a start state
  });
});
