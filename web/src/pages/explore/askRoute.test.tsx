// FX0d item 2 (Orbit FX0c ruling (b)): where a question handed over from the Landing (#/explore?ask=...) opens. The rule, in order:
//   1. a door with a live AI: With AI (the AI answers it);
//   2. one of the recorded runs (the chat's match: case and runs of spaces do not count): With AI, which plays the recording;
//   3. "Who controls <company>?" or "Who owns <company>?" about one company the page holds, by its name: Trace, the ownership report on
//      that company (OWNER-963: Trace has no question form to fill any more);
//   4. anything else: With AI, as before (the chat shows the question and says it is not one of the recorded runs).
// The Landing hint names a demo company, so it opens on its Owners answer; the recorded questions keep opening With AI and its replay.
import { h, render } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend, demoExamplesFor } from '../../backend/fixture';
import type { Backend, GraphData } from '../../backend/types';
import demoGraph from '../../../public/data/demo/graph.json';
import { S as CHAT } from '../../chat/strings';
import { rig, type Rig } from '../../chat/testrig';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { P } from '../shared/strings';
import { firstMode, ownersCompanyName, routeAsk, waitsForGraph } from './askRoute';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', { 'data-testid': 'graph-panel' }); },
}));

const demo = demoGraph as unknown as GraphData;
const HINT = P.landing.askPlaceholderDemo.replace(/^Try:\s*/, ''); // "Who controls Eddy Park Health Ltd?"
const RECORDED = ['Who controls Brindle Mill Foods Ltd?', "What is Jane D.'s date of birth?"];
const facts = (o: Partial<Parameters<typeof routeAsk>[1]> = {}) => ({ live: false, recorded: RECORDED, data: demo, ...o });

// FX0-T3 item 3: Explore asks for the graph before its first paint only when this says the route waits for it.
describe('waitsForGraph (pure)', () => {
  it('true only when Health and the worked examples are in, they do not route the question, and the graph is not', () => {
    expect(waitsForGraph(HINT, facts({ data: null }))).toBe(true);
    expect(waitsForGraph('Who controls Acme Widgets Ltd?', facts({ data: null }))).toBe(true);
    expect(waitsForGraph(HINT, facts())).toBe(false); // the graph is in: routed
    expect(waitsForGraph(HINT, facts({ data: null, live: null }))).toBe(false); // Health not known yet
    expect(waitsForGraph(HINT, facts({ data: null, recorded: null }))).toBe(false); // the worked examples not known yet
    expect(waitsForGraph(RECORDED[0]!, facts({ data: null }))).toBe(false); // a worked example: routed with no graph
    expect(waitsForGraph(HINT, facts({ data: null, live: true }))).toBe(false); // a live AI: routed with no graph
    expect(waitsForGraph('Which companies have loops?', facts({ data: null }))).toBe(false); // not a company question
  });
});

describe('the rule (pure)', () => {
  it('the Landing hint asks about a demo company: Trace, that company (the route carries no question template)', () => {
    expect(HINT).toBe('Who controls Eddy Park Health Ltd?');
    const r = routeAsk(HINT, facts());
    expect(r).toEqual({ mode: 'relate', company: { id: 'c:ZZ031182', label: 'Company', text: 'Eddy Park Health Ltd', sub: 'ZZ031182' } });
  });

  it('case, runs of spaces and the question mark do not count, and "Who owns" asks the same', () => {
    for (const q of ['  who   CONTROLS eddy park  health ltd ', 'Who owns Eddy Park Health Ltd?', 'WHO OWNS EDDY PARK HEALTH LTD ??']) {
      const r = routeAsk(q, facts());
      expect(r?.mode, q).toBe('relate');
      expect(r && r.mode === 'relate' ? r.company.id : null, q).toBe('c:ZZ031182');
    }
  });

  it('a recorded question opens With AI, even one about a company the page holds (the recording wins)', () => {
    expect(routeAsk(RECORDED[0]!, facts())).toEqual({ mode: 'ai' });
    expect(routeAsk('  who controls BRINDLE mill foods ltd? ', facts())).toEqual({ mode: 'ai' });
    expect(routeAsk(HINT, facts({ recorded: [...RECORDED, 'who controls eddy park health ltd?'] }))).toEqual({ mode: 'ai' });
  });

  it('a live AI answers every question With AI', () => {
    expect(routeAsk(HINT, facts({ live: true }))).toEqual({ mode: 'ai' });
    expect(routeAsk(HINT, { live: true, recorded: null, data: null })).toEqual({ mode: 'ai' });
  });

  it('anything the page cannot answer opens With AI: no such company, a person, a name two companies share, another question', () => {
    expect(routeAsk('Who controls Acme Widgets Ltd?', facts())).toEqual({ mode: 'ai' });
    const person = demo.nodes.find((n) => n.label === 'Person')!;
    expect(routeAsk(`Who controls ${person.text}?`, facts())).toEqual({ mode: 'ai' });
    const twin = { nodes: [...demo.nodes, { id: 'c:ZZ999999', label: 'Company', text: 'Eddy Park Health Ltd', sub: 'ZZ999999', badge: null }] } as Pick<GraphData, 'nodes'>;
    expect(routeAsk(HINT, facts({ data: twin }))).toEqual({ mode: 'ai' });
    expect(routeAsk('Is Eddy Park Health Ltd in an ownership loop?', facts())).toEqual({ mode: 'ai' });
    expect(routeAsk('MATCH (c:Company) RETURN c', facts())).toEqual({ mode: 'ai' });
  });

  it('it waits (null) only for what it needs: Health, the recorded list, then the graph, and only for a company question', () => {
    expect(routeAsk(HINT, facts({ live: null }))).toBeNull();
    expect(routeAsk('What is this?', { live: null, recorded: null, data: null })).toEqual({ mode: 'ai' });
    expect(routeAsk(RECORDED[1]!, { live: null, recorded: null, data: null })).toEqual({ mode: 'ai' });
    expect(routeAsk(HINT, facts({ recorded: null }))).toBeNull();
    expect(routeAsk(HINT, facts({ data: null }))).toBeNull();
    expect(routeAsk(RECORDED[0]!, facts({ data: null }))).toEqual({ mode: 'ai' });
    expect(routeAsk('What is this?', facts({ data: null }))).toEqual({ mode: 'ai' });
  });

  it('the first paint guesses from the words alone: a company question shows Without AI, the rest With AI', () => {
    expect(ownersCompanyName(HINT)).toBe('Eddy Park Health Ltd');
    expect(ownersCompanyName('who owns  Maple Wick Security Ltd ?')).toBe('Maple Wick Security Ltd');
    expect(ownersCompanyName("What is Jane D.'s date of birth?")).toBeNull();
    expect(ownersCompanyName('Who controls ?')).toBeNull();
    expect(firstMode(HINT)).toBe('relate');
    expect(firstMode(RECORDED[1]!)).toBe('ai');
  });
});

// ---- the page --------------------------------------------------------------------------------------------------------------------

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let replaced: string[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  replaced = [];
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, {
    history: { replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(url); }, pushState() {} },
    location: { hash: '#/explore' },
    addEventListener() {}, removeEventListener() {},
  });
});
afterEach(async () => {
  if (root) await act(async () => { render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function open(ask: string, backend: Backend = createFixtureBackend({ dataset: 'demo' })): Promise<FakeElement> {
  const { Explore } = await import('./Explore');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ask })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(50);
  });
  // the demo graph arrives, the route decides, a recording plays (the chat's thinking beat included)
  for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
  return root;
}
const main = (r: FakeElement) => r.byAttr('data-route', 'explore')[0]!;
const relatePanel = (r: FakeElement) => r.byAttr('id', 'explore-panel-relate')[0]!;
const turns = (r: FakeElement) => r.byAttr('data-chat', 'turn');
const val = (el: FakeElement): string => (el as unknown as { value?: string }).value ?? el.getAttribute('value') ?? '';

describe('Explore opens where the rule says', () => {
  it('the Landing hint: Trace, the ownership report on Eddy Park Health Ltd, with no form; the chat asked nothing', async () => {
    const backend = createFixtureBackend({ dataset: 'demo' });
    const replay = vi.spyOn(backend, 'replay');
    const r = await open(HINT, backend);
    expect(main(r).getAttribute('data-mode')).toBe('relate');
    const panel = relatePanel(r);
    expect(panel.attrs.has('hidden')).toBe(false);
    expect(panel.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(panel.byAttr('data-rp')).toHaveLength(0);
    const report = panel.byAttr('data-report')[0]!;
    expect(report.getAttribute('data-subject')).toBe('c:ZZ031182');
    expect(report.text).toContain('Eddy Park Health Ltd');
    // nothing went to the chat: no visitor turn, no "not one of the recorded runs" notice, no replay
    expect(turns(r).length).toBe(0);
    expect(r.text).not.toContain(CHAT.noAiNotice);
    expect(replay).not.toHaveBeenCalled();
    // the address says the mode it opened and the company (a reload stays there and asks nothing again)
    expect(replaced[replaced.length - 1]).toBe(`#/explore?mode=relate&subject=${encodeURIComponent('c:ZZ031182')}&store=demo`); // the report's own address: a reload opens on the same company
  });

  it('the demo worked question opens Ask from the Landing and uses the capture when the tab cannot start', async () => {
    const backend = createFixtureBackend({ dataset: 'demo' });
    const example = demoExamplesFor(await backend.health())!.items[0]!;
    const replay = vi.spyOn(backend, 'replay');
    const r = await open(example.question, backend);
    await vi.dynamicImportSettled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(main(r).getAttribute('data-mode')).toBe('ai');
    expect(replay).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledWith(example.id);
    const t = turns(r);
    expect(t[0]!.getAttribute('data-role')).toBe('user');
    expect(t[0]!.text).toContain(example.question);
    expect(t.some((x) => x.getAttribute('data-role') === 'answer')).toBe(true);
    expect(relatePanel(r).byClass('gu-row').length).toBe(0);
    expect(replaced[replaced.length - 1]).toBe('#/explore');
  });

  it('a company question the page cannot answer: With AI, the question and its notice, as before', async () => {
    const r = await open('Who controls Acme Widgets Ltd?');
    expect(main(r).getAttribute('data-mode')).toBe('ai');
    const t = turns(r);
    expect(t.map((x) => x.getAttribute('data-role'))).toEqual(['user', 'notice']);
    expect(t[1]!.text).toBe(CHAT.noAiNotice);
    expect(relatePanel(r).byClass('gu-row').length).toBe(0);
  });

  it('no question handed over: the page opens as before (With AI, nothing asked, nothing run)', async () => {
    const { Explore } = await import('./Explore');
    root = new FakeElement('div', null);
    await act(async () => {
      render(h(BackendContext.Provider, { value: createFixtureBackend({ dataset: 'demo' }) }, h(Explore, { speech: null })), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(main(root).getAttribute('data-mode')).toBe('ai');
    expect(turns(root).length).toBe(0);
    expect(relatePanel(root).byClass('gu-row').length).toBe(0);
    expect(replaced.length).toBe(0);
  });
});

describe('the chat takes a question handed over after it mounted (the page passes it once it knows it opens With AI)', () => {
  let current: Rig | null = null;
  afterEach(async () => { await current?.dispose(); current = null; });

  it('where no AI is connected: the late question plays its recording once; a later value asks nothing more', async () => {
    const r = (current = await rig({ props: { examplesOnly: true } }));
    const replay = vi.spyOn(r.backend, 'replay');
    await r.advance(700);
    expect(r.turns().length).toBe(0);
    await r.setProps({ initialAsk: RECORDED[0]! });
    await r.advance(3000);
    expect(replay).toHaveBeenCalledTimes(1);
    expect(r.turns()[0]!.text).toContain(RECORDED[0]!);
    await r.setProps({ initialAsk: RECORDED[1]! });
    await r.advance(3000);
    expect(replay).toHaveBeenCalledTimes(1);
  });

  it('on the live path: the late question is asked once', async () => {
    const r = (current = await rig());
    await r.advance(600);
    expect(r.explore).not.toHaveBeenCalled();
    await r.setProps({ initialAsk: 'Who controls Brindle Mill Foods Ltd?' });
    await r.advance(600);
    expect(r.explore).toHaveBeenCalledTimes(1);
    await r.setProps({ initialAsk: undefined });
    await r.advance(600);
    expect(r.explore).toHaveBeenCalledTimes(1);
  });
});
