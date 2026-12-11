// Explore with the two modes (G1b-b M1): the switch, the address, the gated graph, and what survives a switch. The graph drawing is a
// recording stand-in (the real one needs WebGL); the chat is the real one on the fixture backend.
import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

const shared = vi.hoisted(() => ({ mounts: 0, unmounts: 0, props: [] as any[], view: null as any, setPin: null as null | ((id: string | null) => void) }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    shared.props.push(p);
    const [pin, setPin] = useState<string | null>(null);
    shared.setPin = setPin;
    useEffect(() => { shared.mounts++; p.onView?.(shared.view); return () => { shared.unmounts++; }; }, []);
    return h('div', { 'data-testid': 'graph-panel', 'data-pin': pin ?? '' });
  },
}));

const { Explore } = await import('./Explore');
const { L } = await import('../shared/layoutStrings');
const { modeHref } = await import('./modes');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let replaced: string[] = [];
let pushed: string[] = [];
let hashSet: string[] = [];
let hashHandlers: Array<() => void> = [];
const loc = { hash: '#/explore' };
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  shared.mounts = 0; shared.unmounts = 0; shared.props.length = 0; shared.setPin = null;
  shared.view = graphDouble();
  replaced = []; pushed = []; hashSet = []; hashHandlers = [];
  loc.hash = '#/explore';
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, {
    history: { replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(url); }, pushState: (_s: unknown, _t: string, url: string) => { pushed.push(url); } },
    location: { get hash() { return loc.hash; }, set hash(v: string) { hashSet.push(v); loc.hash = v; } },
    addEventListener: (t: string, f: () => void) => { if (t === 'hashchange') hashHandlers.push(f); },
    removeEventListener: (t: string, f: () => void) => { if (t === 'hashchange') hashHandlers = hashHandlers.filter((x) => x !== f); },
  });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function mount(props: Record<string, unknown> = {}, backend?: ReturnType<typeof createFixtureBackend>) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  const draw = (p: Record<string, unknown>) => render(h(BackendContext.Provider, { value: backend ?? createFixtureBackend() }, h(Explore, { speech: null, ...p })), root as unknown as Element);
  await act(async () => { draw(props); await vi.advanceTimersByTimeAsync(5); });
  return { r: root, redraw: (p: Record<string, unknown>) => act(async () => { draw(p); await vi.advanceTimersByTimeAsync(5); }) };
}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const tab = (r: FakeElement, m: 'ai' | 'relate') => r.byAttr('id', `explore-tab-${m}`)[0]!;
const panel = (r: FakeElement, m: 'ai' | 'relate') => r.byAttr('id', `explore-panel-${m}`)[0]!;
const pick = async (r: FakeElement, m: 'ai' | 'relate') => { await act(async () => { tab(r, m).click(); }); };
const graph = () => shared.view as ReturnType<typeof graphDouble>;
const lastApplied = () => graph().applied().at(-1)!;
/** Play the first recorded example: with no AI connected (the fixture door) the chips are the only way to an answer (M2). */
async function ask(r: FakeElement, _q?: string) {
  await act(async () => { r.byAttr('data-chat', 'chip')[0]!.click(); await vi.advanceTimersByTimeAsync(0); });
  await advance(600);
}
const EMPTY = { highlight: { nodes: [], edges: [] }, glow: [], focus: null };

describe('the switch is the first item of the bar, with true roles', () => {
  it('Ask and Trace sit in the graph overlay with no data line over the graph (OWNER-963); two tabpanels stay labelled and mounted', async () => {
    const { r } = await mount();
    const graph = r.byClass('explore-stage')[0]!;
    const kids = graph.childNodes.filter((c): c is FakeElement => c instanceof FakeElement);
    const head = kids.find((c) => c.className === 'explore-stage-head')!;
    const headKids = head.childNodes.filter((c): c is FakeElement => c instanceof FakeElement);
    expect(headKids[0]!.getAttribute('role')).toBe('tablist');
    // the bar line ends with the chat toggle; the head's second line (the file row: status, error, the open file) follows it in reading order, and nothing else does
    const bar = headKids.filter((c) => c.className !== 'explore-byod');
    expect(bar.at(-1)!.getAttribute('data-control')).toBe('chat-toggle');
    expect(headKids.slice(bar.length).every((c) => c.className === 'explore-byod')).toBe(true);
    expect(r.byClass('explore-bar')).toHaveLength(0);
    // no data tag, store line or count chips over the graph: the facts are behind the "?" button in the Save case group
    expect(r.byAttr('data-data-label', 'tag')).toHaveLength(0);
    expect(r.byAttr('data-explore', 'store')).toHaveLength(0);
    expect(r.byClass('explore-counts')).toHaveLength(0);
    expect(head.byClass('explore-save')[0]!.byAttr('data-control', 'data-facts')).toHaveLength(1);
    // the Trace panel holds the ownership report and no question form (OWNER-963), and it is no extra tab stop while hidden
    expect(panel(r, 'relate').getAttribute('tabindex')).toBeNull();
    expect(panel(r, 'relate').byAttr('role', 'radiogroup').length).toBe(0);
    expect(panel(r, 'ai').getAttribute('role')).toBe('tabpanel');
    expect(panel(r, 'ai').getAttribute('aria-labelledby')).toBe('explore-tab-ai');
    expect(panel(r, 'relate').getAttribute('role')).toBe('tabpanel');
    expect(panel(r, 'relate').getAttribute('aria-labelledby')).toBe('explore-tab-relate');
    expect(panel(r, 'ai').attrs.has('hidden')).toBe(false);
    expect(panel(r, 'relate').attrs.has('hidden')).toBe(true);
    expect(r.byAttr('data-chat', 'panel').length).toBe(1); // the chat is mounted whichever tab is open
    expect(tab(r, 'ai').getAttribute('aria-selected')).toBe('true');
  });
  it('the toggle keeps its id link to the whole panel column', async () => {
    const { r } = await mount();
    expect(r.byAttr('data-control', 'chat-toggle')[0]!.getAttribute('aria-controls')).toBe('explore-chat-panel');
    expect(r.byAttr('id', 'explore-chat-panel').length).toBe(1);
  });
});

describe('the address', () => {
  it('?mode=relate opens Without AI; ?ask forces AI; any other value is AI', async () => {
    let m = await mount({ mode: 'relate' });
    expect(tab(m.r, 'relate').getAttribute('aria-selected')).toBe('true');
    expect(panel(m.r, 'relate').attrs.has('hidden')).toBe(false);
    expect(panel(m.r, 'ai').attrs.has('hidden')).toBe(true);
    await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
    m = await mount({ mode: 'relate', ask: 'who owns it' });
    expect(tab(m.r, 'ai').getAttribute('aria-selected')).toBe('true');
    await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
    m = await mount({ mode: 'bogus' });
    expect(tab(m.r, 'ai').getAttribute('aria-selected')).toBe('true');
  });
  it('a changed mode prop is followed (a link to ?mode=relate works), without a remount of the graph', async () => {
    const { r, redraw } = await mount();
    await redraw({ mode: 'relate' });
    expect(tab(r, 'relate').getAttribute('aria-selected')).toBe('true');
    await redraw({ mode: 'ai' });
    expect(tab(r, 'ai').getAttribute('aria-selected')).toBe('true');
    expect(shared.mounts).toBe(1);
  });
  it('a hashchange to ?mode=relate is followed even when the prop did not change (the switch writes with replaceState, so the page prop can be stale)', async () => {
    const { r } = await mount({ mode: 'relate' });
    await pick(r, 'ai');
    expect(replaced.at(-1)).toBe('#/explore');
    loc.hash = '#/explore?mode=relate';
    await act(async () => { for (const f of hashHandlers) f(); });
    expect(tab(r, 'relate').getAttribute('aria-selected')).toBe('true');
    loc.hash = '#/explore';
    await act(async () => { for (const f of hashHandlers) f(); });
    expect(tab(r, 'ai').getAttribute('aria-selected')).toBe('true');
  });
  it('a hashchange that carries a handed-over question opens the chat even with mode=relate in the same address', async () => {
    const { r } = await mount({ mode: 'relate' });
    expect(tab(r, 'relate').getAttribute('aria-selected')).toBe('true');
    loc.hash = '#/explore?ask=who%20owns%20it&mode=relate';
    await act(async () => { for (const f of hashHandlers) f(); });
    expect(tab(r, 'ai').getAttribute('aria-selected')).toBe('true');
  });
  it('a hashchange to another page changes nothing here', async () => {
    const { r } = await mount({ mode: 'relate' });
    loc.hash = '#/insights';
    await act(async () => { for (const f of hashHandlers) f(); });
    expect(tab(r, 'relate').getAttribute('aria-selected')).toBe('true');
  });
  it('a switch writes the address with replaceState only: no history entry, no hash assignment (so no hashchange), no remount', async () => {
    const { r } = await mount();
    const chatEl = r.byAttr('data-chat', 'panel')[0]!;
    await pick(r, 'relate');
    expect(replaced).toEqual([modeHref('relate')]);
    await pick(r, 'ai');
    expect(replaced).toEqual([modeHref('relate'), modeHref('ai')]);
    expect(pushed).toEqual([]);
    expect(hashSet).toEqual([]);
    expect(r.byAttr('data-chat', 'panel')[0]).toBe(chatEl);
  });
  it('mounting writes nothing, and picking the tab that is already open writes nothing', async () => {
    const { r } = await mount({ mode: 'relate' });
    expect(replaced).toEqual([]);
    await pick(r, 'relate');
    expect(replaced).toEqual([]);
  });
  it('the hashchange listener is removed on unmount', async () => {
    await mount();
    expect(hashHandlers.length).toBe(1);
    await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
    root = null;
    expect(hashHandlers.length).toBe(0);
  });
});

describe('the graph is one and keeps its state across switches', () => {
  it('GraphPanel mounts once and never unmounts over ten switches, and Explore gives it no camera or sync state', async () => {
    const { r } = await mount();
    for (let i = 0; i < 10; i++) await pick(r, i % 2 === 0 ? 'relate' : 'ai');
    expect(shared.mounts).toBe(1);
    expect(shared.unmounts).toBe(0);
    expect(r.byAttr('data-testid', 'graph-panel').length).toBe(1);
    for (const p of shared.props) expect(p.sync).toBeUndefined();
  });
  it('a pinned card (kept inside the graph) survives a switch there and back; so does the lit answer on return', async () => {
    const { r } = await mount();
    await ask(r, 'who owns it');
    const lit = lastApplied();
    expect(lit.highlight.nodes.length).toBeGreaterThan(0);
    await act(async () => { shared.setPin!('c:C1'); });
    await pick(r, 'relate');
    await pick(r, 'ai');
    await pick(r, 'relate');
    expect(r.byAttr('data-testid', 'graph-panel')[0]!.getAttribute('data-pin')).toBe('c:C1');
    await act(async () => { shared.props.at(-1).onSelect('c:C1'); }); // selecting a node leaves the answer lit
    await pick(r, 'ai');
    expect(lastApplied()).toEqual(lit);
    expect(r.byAttr('data-testid', 'graph-panel')[0]!.getAttribute('data-pin')).toBe('c:C1');
  });
});

describe('the lit answer belongs to its mode', () => {
  it('the AI answer is gone from the graph in Without AI, and back when you return', async () => {
    const { r } = await mount();
    await ask(r, 'who owns it');
    const lit = lastApplied();
    expect(lit.highlight.nodes.length).toBeGreaterThan(0);
    await pick(r, 'relate');
    expect(lastApplied()).toEqual(EMPTY);
    await pick(r, 'ai');
    expect(lastApplied()).toEqual(lit);
  });
  it('with nothing asked, a switch lights nothing either way', async () => {
    const { r } = await mount();
    await pick(r, 'relate');
    await pick(r, 'ai');
    for (const a of graph().applied()) expect(a).toEqual(EMPTY);
  });
  it('an AI answer that finishes while Without AI is open does not reach the graph; it waits for the return', async () => {
    // the backend's replay() is held on a deferred promise: the question is in flight when the switch happens, and resolves after it
    const real = createFixtureBackend();
    let release: (() => void) | null = null;
    const gate = new Promise<void>((res) => { release = res; });
    const held = { ...real, replay: async (id: string) => { await gate; return real.replay(id); } } as typeof real;
    const { r } = await mount({}, held);
    await act(async () => { r.byAttr('data-chat', 'chip')[0]!.click(); await vi.advanceTimersByTimeAsync(0); });
    expect(graph().applied().filter((a) => a.highlight.nodes.length > 0)).toEqual([]); // nothing has landed yet
    await pick(r, 'relate');
    await act(async () => { release!(); await vi.advanceTimersByTimeAsync(0); });
    await advance(900);
    expect(graph().applied().filter((a) => a.highlight.nodes.length > 0)).toEqual([]); // the answer landed in the panel, not on the graph
    expect(lastApplied()).toEqual(EMPTY);
    await pick(r, 'ai');
    expect(lastApplied().highlight.nodes.length).toBeGreaterThan(0);
  });
  it('Escape clears the active mode only: in Without AI it leaves the AI answer for the return; in AI it clears the AI answer', async () => {
    const { r } = await mount();
    await ask(r, 'who owns it');
    const lit = lastApplied();
    await pick(r, 'relate');
    await act(async () => { r.byAttr('data-route', 'explore')[0]!.fire('keydown', { key: 'Escape' }); });
    expect(lastApplied()).toEqual(EMPTY);
    await pick(r, 'ai');
    expect(lastApplied()).toEqual(lit);
    await act(async () => { r.byAttr('data-route', 'explore')[0]!.fire('keydown', { key: 'Escape' }); });
    expect(lastApplied()).toEqual(EMPTY);
    await pick(r, 'relate');
    await pick(r, 'ai');
    expect(lastApplied()).toEqual(EMPTY);
  });
  it('a click on the empty graph clears the active mode only, the same way', async () => {
    const { r } = await mount();
    await ask(r, 'who owns it');
    const lit = lastApplied();
    await pick(r, 'relate');
    await act(async () => { shared.props.at(-1).onSelect(null); });
    await pick(r, 'ai');
    expect(lastApplied()).toEqual(lit);
    await act(async () => { shared.props.at(-1).onSelect(null); });
    expect(lastApplied()).toEqual(EMPTY);
  });
  it('Escape in the AI panel stays in the panel; the same holds in the Trace panel', async () => {
    const { r } = await mount();
    await ask(r, 'who owns it');
    const n = graph().calls.length;
    await act(async () => { panel(r, 'ai').fire('keydown', { key: 'Escape' }); });
    expect(graph().calls.length).toBe(n);
    await pick(r, 'relate');
    const m = graph().calls.length;
    await act(async () => { panel(r, 'relate').fire('keydown', { key: 'Escape' }); });
    expect(graph().calls.length).toBe(m);
  });
});

describe('the panel column, collapsed or not', () => {
  it('a tab picked while the panel is collapsed opens it, also the tab already selected', async () => {
    const { r } = await mount();
    const toggle = r.byAttr('data-control', 'chat-toggle')[0]!;
    await act(async () => { toggle.click(); });
    expect(r.byAttr('data-route', 'explore')[0]!.getAttribute('data-chat')).toBe('closed');
    await pick(r, 'relate');
    expect(r.byAttr('data-route', 'explore')[0]!.getAttribute('data-chat')).toBe('open');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(tab(r, 'relate').getAttribute('aria-selected')).toBe('true');
    await act(async () => { toggle.click(); });
    await pick(r, 'relate');
    expect(r.byAttr('data-route', 'explore')[0]!.getAttribute('data-chat')).toBe('open');
  });
  it('the tabs stay in the document while the panel is collapsed', async () => {
    const { r } = await mount();
    await act(async () => { r.byAttr('data-control', 'chat-toggle')[0]!.click(); });
    expect(r.byAttr('role', 'tablist').length).toBe(1);
    expect(r.byClass('explore-chat-panel')[0]!.attrs.has('hidden')).toBe(true);
  });
  it('the toggle names the panel for the mode: "Hide the chat" with AI, "Hide the query panel" without', async () => {
    const { r } = await mount();
    const toggle = r.byAttr('data-control', 'chat-toggle')[0]!;
    expect(toggle.getAttribute('aria-label')).toBe(L.explore.chatHide);
    await pick(r, 'relate');
    expect(toggle.getAttribute('aria-label')).toBe(L.explore.relateHide);
    expect(toggle.getAttribute('title')).toBe(L.explore.relateHide);
    await act(async () => { toggle.click(); });
    expect(toggle.getAttribute('aria-label')).toBe(L.explore.relateShow);
    expect(L.explore.relateHide).toBe('Hide the query panel');
  });
});

describe('the Trace panel is the ownership report, with no question form (OWNER-963, was M4)', () => {
  it('shows the report, no form and no "Fixed queries" band, and has no meter and no chat mascot', async () => {
    const { r } = await mount({ mode: 'relate' });
    const p = panel(r, 'relate');
    expect(p.byAttr('data-report').length).toBe(1);
    expect(p.byAttr('data-rp')).toHaveLength(0);
    expect(p.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(p.text).not.toMatch(/Fixed queries|Open question form|question form/i);
    expect(r.byAttr('data-chat', 'meter').length).toBe(0);
    expect(p.byClass('mascot-status').length).toBe(0);
  });
});

describe('the no-key card in the Ask pane (P10) leads somewhere that works', () => {
  it('Open Trace does what the Trace tab does (same page, same graph, address written), and Open Insights links to the Insights route', async () => {
    const { r } = await mount();
    const card = panel(r, 'ai').byAttr('data-chat', 'key-card')[0]!;
    expect(card.getAttribute('aria-label')).toBe('Other ways to explore');
    expect(card.byAttr('data-chat', 'key-insights')[0]!.getAttribute('href')).toBe('#/insights');
    const mounts = shared.mounts;
    await act(async () => { card.byAttr('data-chat', 'key-trace')[0]!.click(); });
    expect(tab(r, 'relate').getAttribute('aria-selected')).toBe('true');
    expect(panel(r, 'relate').attrs.has('hidden')).toBe(false);
    expect(panel(r, 'ai').attrs.has('hidden')).toBe(true);
    expect(replaced.at(-1)).toBe(modeHref('relate'));
    expect(shared.mounts).toBe(mounts); // the graph is the same one: it never remounted
    expect(shared.unmounts).toBe(0);
  });
});

describe('the no-key card waits for the door (P10 review P2-1)', () => {
  it('is not drawn while Health is still on its way, then is drawn once a door with no AI has answered', async () => {
    // A live-door build also reads "no AI" until Health arrives, and the card says live Ask needs your own key: untrue there.
    const base = createFixtureBackend();
    let answer!: () => void;
    const late = new Promise<void>((resolve) => { answer = resolve; });
    const backend = { ...base, health: async () => { await late; return base.health(); } };
    const { r } = await mount({}, backend);
    await advance(1000);
    expect(panel(r, 'ai').byAttr('data-chat', 'key-card').length).toBe(0);
    await act(async () => { answer(); await vi.advanceTimersByTimeAsync(5); });
    expect(panel(r, 'ai').byAttr('data-chat', 'key-card').length).toBe(1);
  });
});

// S9 (R1-DESIGN-1202): on the demo door Ask offers three more examples, answered live by the Without AI engine's whole-graph questions.
describe('the demo door offers the live examples (S9)', () => {
  const settle = async () => { for (let i = 0; i < 4; i++) await advance(1500); };
  const chipTexts = (r: FakeElement) => panel(r, 'ai').byAttr('data-chat', 'chip').map((c) => c.text.replace(/\s+/g, ' ').trim());
  it("the chips list the owners example, the three live questions, then the refused one", async () => {
    const { r } = await mount({}, createFixtureBackend({ dataset: 'demo' }));
    await settle();
    expect(chipTexts(r)).toEqual([
      'Who controls Brindle Property Ltd?', 'Who holds the most companies?', 'Are there ownership loops anywhere?',
      'Which companies are held from outside the UK?', "What is Jane D.'s date of birth?",
    ]);
  });
  it('a live chip is answered on the page with no replay asked and no failure notice', async () => {
    const backend = createFixtureBackend({ dataset: 'demo' });
    const replay = vi.spyOn(backend, 'replay');
    const { r } = await mount({}, backend);
    await settle();
    const chip = panel(r, 'ai').byAttr('data-chat', 'chip').find((c) => c.text.includes('Who holds the most companies?'))!;
    await act(async () => { chip.click(); await vi.advanceTimersByTimeAsync(0); });
    await settle();
    await settle();
    const turns = panel(r, 'ai').byAttr('data-chat', 'turn');
    expect(turns.map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(replay).not.toHaveBeenCalled();
  });
  it('the fixture door (no demo examples) gets none of them', async () => {
    const { r } = await mount();
    await settle();
    expect(chipTexts(r).some((t) => /most companies|loops anywhere|outside the UK/.test(t))).toBe(false);
  });
});
