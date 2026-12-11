// The Landing with its data: the five-step diagram from a recorded answer, the ask control that opens Explore, the hero contract, the repo link.
// Truth per door is in landing.truth.test.tsx; the diagram's timeline and motion in diagram.test.tsx.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext, ThemeContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend } from '../../backend/types';
import type { Component } from '../../contracts/ui';
import { FakeElement, installDom, mount, tick } from '../../genui/testdom';
import { P } from '../shared/strings';
import { textOf } from '../testkit';

const heroProps: Record<string, unknown>[] = [];
vi.mock('../../home-hero', () => ({
  HomeHero: (p: Record<string, unknown>) => { heroProps.push(p); return h('div', { 'data-hero': 'stub' }, h('div', { role: 'img', 'aria-label': 'Preview' })); },
}));

const { Landing } = await import('./Landing');

let undo: (() => void) | null = null;
beforeEach(() => { heroProps.length = 0; undo = installDom(); });
// FX0-T6: an ask leaves one task behind it (the field clears after the hand-over); let it run while the fake DOM is still installed
afterEach(async () => { await act(async () => { await tick(5); }); undo?.(); undo = null; });

async function open(opts: { backend?: Backend; theme?: 'light' | 'dark'; props?: Record<string, unknown> } = {}): Promise<FakeElement> {
  const backend = opts.backend ?? createFixtureBackend();
  const root = await mount(h(BackendContext.Provider, { value: backend }, h(ThemeContext.Provider, { value: opts.theme ?? 'light' }, h(Landing as never, (opts.props ?? {}) as never))));
  await act(async () => { await tick(20); });
  return root;
}
const step = (root: FakeElement, id: string) => root.byAttr('data-step', id)[0]!;

describe('How Relate answers: one recorded answer in five steps', () => {
  it('reads a recorded answer through the replays (no question is asked, no tool is run) and shows its question, its Cypher and its card', async () => {
    const backend = createFixtureBackend();
    const ask = vi.spyOn(backend, 'ask');
    const tool = vi.spyOn(backend, 'tool');
    const root = await open({ backend });
    expect(ask).not.toHaveBeenCalled();
    expect(tool).not.toHaveBeenCalled();
    const run = await backend.replay((await backend.replays()).items[0]!.id);
    expect(step(root, 'ask').text).toContain(run.replay.question);
    const block = run.ui.components.find((c) => c.kind === 'cypher_block') as Extract<Component, { kind: 'cypher_block' }>;
    const agentQuery = block.queries.find((q) => q.origin === 'agent')!;
    expect(step(root, 'cypher').byAttr('data-cypher-writer')[0]!.text.replace(/\s+/g, ' ')).toBe(agentQuery.text.replace(/\s+/g, ' '));
    expect(step(root, 'card').byAttr('data-kind', 'chain_card').length).toBe(1);
    expect(step(root, 'card').byAttr('data-genui-card').length).toBeGreaterThan(0);
  });

  it('the five steps are in order, each with a number, a title and its words in the DOM', async () => {
    const root = await open();
    const ids = root.byAttr('data-step').map((e) => e.getAttribute('data-step'));
    expect(ids).toEqual(['ask', 'cypher', 'relate', 'graph', 'card']);
    for (const id of ids) {
      const s = step(root, id!);
      expect(s.byTag('h3')[0]!.getAttribute('class'), id!).toBe('dg-title');
      expect(s.byAttr('class', 'dg-n')[0]!.text).toBe(`0${ids.indexOf(id) + 1}`);
      expect(s.text.length, id!).toBeGreaterThan(20);
    }
  });

  it('the store counts come from Health; the graph step names the chain, top owner first', async () => {
    const backend = createFixtureBackend();
    const health = await backend.health();
    const root = await open({ backend });
    // STEP3-LOGO: the counts moved out of the engine art to the quiet line under the card
    const facts = root.byAttr('data-facts')[0]!;
    expect(facts.text).toContain(`${health.store.counts['Company']} companies`);
    expect(facts.text).toContain(`${health.store.counts['CONTROLS']} control links`);
    expect(step(root, 'relate').text).not.toContain('companies');
    const svg = step(root, 'graph').byTag('svg')[0]!;
    expect(svg.getAttribute('aria-label')).toBe('The chain, top owner first: Jane D., then Hollow Oak Group Ltd, then Brindle Mill Foods Ltd.');
  });

  it('the page text has no exact share and no UK register id', async () => {
    const root = await open();
    expect(root.text).not.toMatch(/\d\s?%/);
    expect(textOf(root.text)).not.toMatch(/officers?\//);
  });

  it('R1 S6: the demo door replays the worked example (demo-owners.json, the query make verify runs), picked from the door\'s own examples, not the hand index', async () => {
    const backend = createFixtureBackend({ dataset: 'demo', loadDemo: async () => ({ nodes: [], edges: [] }) });
    const replays = vi.spyOn(backend, 'replays');
    const replay = vi.spyOn(backend, 'replay');
    const root = await open({ backend });
    expect(replays).not.toHaveBeenCalled();
    expect(replay).toHaveBeenCalledWith('demo-owners-1');
    expect(step(root, 'ask').text).toContain('Who controls Brindle Property Ltd?');
    const svg = step(root, 'graph').byTag('svg')[0]!;
    expect(svg.getAttribute('aria-label')).toMatch(/then Brindle Property Ltd\.$/);
  });

  it('R1 S6: the graph is asked for once, as Explore\'s warm-up only: the diagram draws from the run alone, even when the graph fails', async () => {
    const backend = createFixtureBackend();
    const graph = vi.spyOn(backend, 'graph').mockRejectedValue(new Error('down'));
    const root = await open({ backend });
    expect(graph).toHaveBeenCalledTimes(1);
    expect(root.byAttr('data-diagram').length).toBe(1);
  });

  it('R1 S6: a failed Health falls back to the hand index, and the diagram still draws', async () => {
    const backend = createFixtureBackend();
    backend.health = async () => { throw new Error('down'); };
    const root = await open({ backend });
    expect(step(root, 'ask').text).toContain('Who controls Brindle Mill Foods Ltd?');
  });

  it('no recorded answer gives one calm line and the page still stands', async () => {
    const backend = createFixtureBackend();
    backend.replays = async () => { throw new Error('down'); };
    const root = await open({ backend });
    expect(root.byAttr('data-section', 'how')[0]!.text).toContain(P.landing.how.failed);
    expect(root.byAttr('data-diagram').length).toBe(0);
  });

  it('a recorded answer with no chain card is skipped; none left means the calm line', async () => {
    const backend = createFixtureBackend();
    const real = backend.replay.bind(backend);
    backend.replay = async (id) => { const r = await real(id); r.ui.components = r.ui.components.filter((c) => c.kind !== 'chain_card'); return r; };
    const root = await open({ backend });
    expect(root.text).toContain(P.landing.how.failed);
  });
});

describe('the ask control opens Explore with the question', () => {
  const field = (root: FakeElement) => {
    const f = root.byTag('input')[0]! as FakeElement & { value?: string };
    if (!('value' in f)) f.value = '';
    return f as FakeElement & { value: string };
  };
  const type = async (root: FakeElement, text: string) => { await act(async () => { field(root).value = text; field(root).fire('input'); await tick(0); }); };
  const enter = async (root: FakeElement) => { await act(async () => { field(root).fire('keydown', { key: 'Enter' }); await tick(0); }); };

  it('send (Enter or the button) goes to #/explore with the question in the address, encoded', async () => {
    const navigate = vi.fn();
    const root = await open({ props: { navigate } });
    await type(root, 'Who owns Brindle Mill Foods Ltd?');
    await enter(root);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('#/explore?ask=Who%20owns%20Brindle%20Mill%20Foods%20Ltd%3F');
    await type(root, 'next one');
    await act(async () => { root.byAttr('data-ask', 'send')[0]!.click(); await tick(0); });
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it('empties the field once the question has gone, so the hero is not left filled behind Explore', async () => {
    const navigate = vi.fn();
    const root = await open({ props: { navigate } });
    await type(root, 'Who owns Brindle Mill Foods Ltd?');
    await enter(root);
    expect(navigate).toHaveBeenCalledTimes(1);
    await act(async () => { await tick(0); }); // FX0-T6: the field stays pressed with the question until the hand-over has run, then empties
    expect(field(root).getAttribute('value') ?? field(root).value).toBe('');
    expect(root.byAttr('data-ask', 'field')[0]!.getAttribute('data-state')).toBe('rest');
  });

  it('a blank question goes nowhere, and there is no mic on the Landing', async () => {
    const navigate = vi.fn();
    const root = await open({ props: { navigate } });
    await type(root, '   ');
    await enter(root);
    expect(navigate).not.toHaveBeenCalled();
    expect(root.byAttr('data-chat', 'mic').length).toBe(0);
    expect(root.byAttr('data-ask', 'mic').length).toBe(0);
    // the button too: a blank field arms nothing
    await act(async () => { root.byAttr('data-ask', 'send')[0]!.click(); await tick(0); });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('is its own control, native to the hero (RV1): a plain search box with no dock plate and not the chat input', async () => {
    const root = await open();
    const box = root.byAttr('role', 'search')[0]!;
    expect(box.byAttr('data-ask', 'field').length).toBe(1);
    expect(root.byAttr('data-chat', 'field').length).toBe(0);
    expect(box.className ?? '').not.toMatch(/ask-dock|ask-box/);
    expect(root.all((n) => /\bask-(dock|box)\b/.test(n.className ?? '')).length).toBe(0);
    expect(root.all((n) => n.getAttribute('data-input-style') !== null).length).toBe(0);
  });

  it('the field is labelled and a phone keyboard shows Send; the send button is a real button with a name, quiet while the field is blank and armed once there is text', async () => {
    const root = await open();
    const f = field(root);
    expect(f.getAttribute('aria-label')).toBeTruthy();
    expect(f.getAttribute('enterkeyhint')).toBe('send');
    expect(f.getAttribute('autocomplete')).toBe('off');
    const send = () => root.byAttr('data-ask', 'send')[0]!;
    expect(send().localName).toBe('button');
    expect(send().getAttribute('type')).toBe('button');
    expect(send().getAttribute('aria-label')).toBeTruthy();
    expect(send().getAttribute('aria-disabled')).toBe('true');
    expect(root.byAttr('data-ask', 'field')[0]!.getAttribute('data-state')).toBe('rest');
    await type(root, 'Who owns Hollow Oak Group Ltd?');
    expect(send().getAttribute('aria-disabled')).toBeNull();
    expect(root.byAttr('data-ask', 'field')[0]!.getAttribute('data-state')).toBe('typing');
  });

  it('the send button comes after the field in the tab order (field, then send), and neither takes a tabindex of its own', async () => {
    const root = await open();
    const order = root.byAttr('role', 'search')[0]!.all((n) => n.localName === 'input' || n.localName === 'button').map((n) => n.localName);
    expect(order).toEqual(['input', 'button']);
    expect(root.byAttr('role', 'search')[0]!.all((n) => n.getAttribute('tabindex') !== null).length).toBe(0);
  });
});

describe('the hero contract', () => {
  it('the page passes only theme, live and className, no data and no children, and the theme follows the shell', async () => {
    await open({ theme: 'dark' });
    expect(heroProps.length).toBeGreaterThan(0);
    for (const p of heroProps) {
      expect(Object.keys(p).filter((k) => !['theme', 'live', 'className'].includes(k))).toEqual([]);
      expect(p['children']).toBeUndefined();
    }
    expect(heroProps[heroProps.length - 1]!['theme']).toBe('dark');
  });

  it('the hero is live by default', async () => {
    await open();
    expect(heroProps[heroProps.length - 1]!['live']).toBe(true);
  });

  it('#/?hero=off (hero false) still draws the Hero, with live false: the still only (ruling Q3); the ask control is still there', async () => {
    const root = await open({ props: { hero: false } });
    expect(heroProps.length).toBeGreaterThan(0);
    for (const p of heroProps) expect(p['live']).toBe(false);
    expect(root.byAttr('data-hero').length).toBe(1);
    expect(root.byAttr('data-ask', 'field').length).toBe(1);
  });
});

describe('the repository credit (the repository is not public yet, S8)', () => {
  it('shows a repo link only when an address is supplied, with no deleted clone point', async () => {
    const none = await open({ props: { repoUrl: null } });
    expect(none.byAttr('data-point', 'clone').length).toBe(0);
    expect(none.byAttr('data-link', 'repo').length).toBe(0);
    undo?.(); undo = installDom();
    const root = await open({ props: { repoUrl: 'https://example.test/o/r' } });
    expect(root.byAttr('data-point', 'clone').length).toBe(0);
    const a = root.byAttr('data-link', 'repo');
    expect(a.length).toBe(1);
    expect(a[0]!.getAttribute('href')).toBe('https://example.test/o/r');
  });
});

// FX0-T6 (Orbit ruling): after Enter the field shows a pressed, busy look within 100 ms and keeps it until Explore paints. Explore's first
// render can be one long task (the graph warm-up), so the busy state is set in the Enter task itself, the page lets one frame paint it, and
// only then changes the address. The field clears once the hand-over has run. While busy, a second Enter or a click sends nothing.
describe('the ask field is busy from Enter until the hand-over (FX0-T6)', () => {
  const field = (root: FakeElement) => root.byTag('input')[0]! as FakeElement & { value: string };
  const box = (root: FakeElement) => root.byAttr('data-ask', 'field')[0]!;
  const send = (root: FakeElement) => root.byAttr('data-ask', 'send')[0]!;
  const microtasks = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  let frames: Array<(t: number) => void> = [];
  let savedRaf: unknown;
  const g = globalThis as unknown as Record<string, unknown>;
  beforeEach(() => { frames = []; savedRaf = g['requestAnimationFrame']; });
  afterEach(() => { g['requestAnimationFrame'] = savedRaf; });
  /** From here on the test paints the frames itself: a frame runs only when `frame()` is called. */
  const holdFrames = () => { g['requestAnimationFrame'] = (fn: (t: number) => void) => { frames.push(fn); return frames.length; }; };
  const frame = async () => { const run = frames; frames = []; for (const fn of run) fn(Date.now()); await microtasks(); };
  async function typed(navigate: (h: string) => void, q: string): Promise<FakeElement> {
    const root = await open({ props: { navigate } });
    await act(async () => { field(root).value = q; field(root).fire('input'); await tick(0); });
    holdFrames();
    return root;
  }

  it('Enter sets aria-busy in the same task, before any frame or timer; the address changes only after one frame', async () => {
    const navigate = vi.fn();
    const root = await typed(navigate, 'Who owns Brindle Mill Foods Ltd?');
    const t0 = performance.now();
    field(root).fire('keydown', { key: 'Enter' });
    await microtasks(); // the Enter task and its microtasks: no frame, no timer has run
    expect(performance.now() - t0).toBeLessThan(100);
    expect(box(root).getAttribute('aria-busy')).toBe('true');
    expect(send(root).getAttribute('aria-disabled')).toBe('true');
    expect(field(root).value).toBe('Who owns Brindle Mill Foods Ltd?'); // the question stays in the pressed field
    expect(navigate).not.toHaveBeenCalled();
    await frame(); // the busy look is painted with this frame; the address changes inside it, so Explore comes after the paint
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('#/explore?ask=Who%20owns%20Brindle%20Mill%20Foods%20Ltd%3F');
    expect(box(root).getAttribute('aria-busy')).toBe('true'); // still busy in that frame: nothing un-presses before Explore
  });

  it('the busy state is cleared once the hand-over has run: no aria-busy, the field empty and at rest', async () => {
    const navigate = vi.fn();
    const root = await typed(navigate, 'Who owns Brindle Mill Foods Ltd?');
    field(root).fire('keydown', { key: 'Enter' });
    await microtasks();
    await frame();
    await act(async () => { await tick(5); });
    expect(box(root).getAttribute('aria-busy')).toBeNull();
    expect(field(root).getAttribute('value') ?? field(root).value).toBe('');
    expect(box(root).getAttribute('data-state')).toBe('rest');
  });

  it('while busy, Enter again and the send button send nothing more', async () => {
    const navigate = vi.fn();
    const root = await typed(navigate, 'Who owns Brindle Mill Foods Ltd?');
    field(root).fire('keydown', { key: 'Enter' });
    await microtasks();
    field(root).fire('keydown', { key: 'Enter' });
    send(root).click();
    await microtasks();
    await frame();
    await frame();
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});
