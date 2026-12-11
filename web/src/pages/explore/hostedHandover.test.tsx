// Explore on the hosted door (STEP3 S4, design sec 3 Explore.tsx and demo.tsx, sec 9 S4). A question handed over from the Landing goes to
// the agent on a live hosted door, also when the door's Health comes later than the worked examples (before S4 the chat read the question at
// mount, while Health was still null, and answered it with the worked-examples notice). On the fixture door the hand-over is unchanged. A
// hard failure turns the chat into the worked examples for the rest of the page session: the page follows the door through subscribe. The
// browser bits are as in freshLoad.test.tsx: location.hash is live, replaceState writes it, and the Landing's hash change fires a hashchange.
import { h, render } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashes } from '../../agent/contract';
import { noticeText } from '../../agent/notice';
import { normalizeQuestion } from '../../agent/question';
import { App } from '../../app/shell';
import { createFixtureBackend } from '../../backend/fixture';
import { ANSWER_TEXT, OPEN, answers, fakeDoor, hostedOn, type FakeDoor } from '../../backend/hostedkit';
import type { Backend } from '../../backend/types';
import { AI_HEAD, S as CHAT } from '../../chat/strings';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', { 'data-testid': 'graph-panel' }); },
}));
vi.mock('../../home-hero', () => ({ HomeHero: () => h('div', { 'data-hero': 'stub' }) }));
vi.setConfig({ testTimeout: 30_000 });

const PLAIN = 'Which companies share a director?';          // not a company question: it opens With AI at once
const WORKED = 'Who controls Brindle Mill Foods Ltd?';      // a worked example on the fixture door, and a company question
const askHash = (q: string) => `#/explore?ask=${encodeURIComponent(q)}`;

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let hash = '';
let listeners: Record<string, Array<() => void>> = {};
beforeAll(async () => { await hashes(); });
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  listeners = {};
  const win = globalThis.window as unknown as Record<string, unknown>;
  Object.defineProperty(win, 'location', { configurable: true, get: () => ({ hash }) });
  Object.assign(win, {
    addEventListener: (t: string, f: () => void) => { (listeners[t] ??= []).push(f); },
    removeEventListener: (t: string, f: () => void) => { listeners[t] = (listeners[t] ?? []).filter((g) => g !== f); },
    history: { replaceState: (_s: unknown, _t: string, url: string) => { hash = url; }, pushState() {} },
  });
  (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  (FakeElement.prototype as unknown as { focus(): void }).focus = () => {};
});
afterEach(async () => {
  if (root) await act(async () => { render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function settle(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
}
async function boot(start: string, backend: Backend): Promise<FakeElement> {
  hash = start;
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(App, { backend }), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(50);
  });
  return root;
}
/** The Landing hands the question over: the hash changes and the router hears it. */
async function handOver(q: string): Promise<void> {
  await act(async () => {
    hash = askHash(q);
    for (const f of listeners['hashchange'] ?? []) f();
    await vi.advanceTimersByTimeAsync(50);
  });
}
const turns = (r: FakeElement) => r.byAttr('data-chat', 'turn');
const roles = (r: FakeElement) => turns(r).map((t) => t.getAttribute('data-role'));
const aiPanel = (r: FakeElement) => r.byAttr('id', 'explore-panel-ai')[0]!;
const chips = (r: FakeElement) => aiPanel(r).byAttr('data-chat', 'chip').map((c) => c.text);
const fieldDisabled = (r: FakeElement) => aiPanel(r).byAttr('data-chat', 'field')[0]!.getAttribute('aria-disabled') === 'true';
const headLabel = (r: FakeElement) => aiPanel(r).byClass('mode-head-label')[0]?.text ?? null;

/** A hosted door whose Health answers only after `ms` (fake time); the worked examples and the graph come at once. */
function slowHealth(ms: number, script = answers()): FakeDoor {
  return fakeDoor(() => new Promise((resolve) => { setTimeout(() => resolve(OPEN), ms); }), script);
}

describe('the Landing hand-over on a live hosted door goes to the agent', () => {
  for (const q of [PLAIN, WORKED]) {
    it(`"${q}": the turn request holds the question, the composed answer shows, no worked example is played`, async () => {
      const door = fakeDoor(OPEN, answers());
      const backend = hostedOn(door);
      const replay = vi.spyOn(backend, 'replay');
      const r = await boot('#/', backend);
      await settle(1);
      const playedByLanding = replay.mock.calls.length;                // the Landing's "How Relate answers" plays a worked example itself
      await handOver(q);
      await settle();
      expect(door.requests[0]?.messages[0]).toEqual({ role: 'user', content: [{ type: 'text', text: normalizeQuestion(q) }] });
      expect(roles(r)).toEqual(['user', 'answer']);
      expect(turns(r)[0]!.text).toContain(q);
      const composed = turns(r)[1]!.byAttr('data-genui', 'composed');
      expect(composed).toHaveLength(1);
      expect(composed[0]!.byClass('gu-cv-lead')[0]?.text).toContain('Brindle Mill Foods Ltd');
      expect(replay.mock.calls.length).toBe(playedByLanding);          // the chat played no worked example
      expect(r.byAttr('data-chat', 'example')).toEqual([]);
      expect(r.byAttr('data-route', 'explore')[0]!.getAttribute('data-mode')).toBe('ai');
    });
  }

  it('the door\'s Health comes after the worked examples: the hand-over waits for it and still goes to the agent, never the worked-examples notice', async () => {
    const door = slowHealth(1_000);
    const backend = hostedOn(door);
    const r = await boot(askHash(PLAIN), backend);
    await settle();
    expect(roles(r)).toEqual(['user', 'answer']);
    expect(r.text).not.toContain(CHAT.noAiNotice);
    expect(door.requests).toHaveLength(2);
    expect(door.requests[0]!.messages[0]).toEqual({ role: 'user', content: [{ type: 'text', text: normalizeQuestion(PLAIN) }] });
  });

  it('a door that says no (replay_only) answers the hand-over as the fixture door does: the worked-examples notice, nothing sent', async () => {
    const door = fakeDoor({ ok: false, code: 'closed' }, answers());
    const r = await boot(askHash(PLAIN), hostedOn(door));
    await settle();
    expect(roles(r)).toEqual(['user', 'notice']);
    expect(turns(r)[1]!.text).toBe(CHAT.noAiNotice);
    expect(door.requests).toEqual([]);
  });
});

describe('the hand-over on the fixture door is unchanged', () => {
  it('a worked example plays its replay; a plain question gets the worked-examples notice; explore() is never called', async () => {
    const backend = createFixtureBackend();
    const explore = vi.spyOn(backend, 'explore');
    const replay = vi.spyOn(backend, 'replay');
    const r = await boot(askHash(WORKED), backend);
    await settle();
    expect(roles(r)).toEqual(['user', 'answer']);
    expect(replay).toHaveBeenCalledTimes(1);
    await act(async () => { render(null, r as unknown as Element); });
    const r2 = await boot(askHash(PLAIN), backend);
    await settle();
    expect(roles(r2)).toEqual(['user', 'notice']);
    expect(turns(r2)[1]!.text).toBe(CHAT.noAiNotice);
    expect(explore).not.toHaveBeenCalled();
  });
});

describe('a hard failure: Explore follows the door through subscribe', () => {
  // AI-KEY-954: the worked examples have no field at all (the key gate stands in its place), so "shut" is now "gone".
  it('the chat turns into the worked examples (chips, no field, the header) and the thread stays; the door is never asked again', async () => {
    const door = fakeDoor(OPEN, [{ ok: false, code: 'daily_cap', retryAfter: 600 }]);
    const backend = hostedOn(door);
    const r = await boot('#/explore', backend);
    await settle(1);
    expect([headLabel(r), fieldDisabled(r)]).toEqual([AI_HEAD.page.label, false]);
    const input = aiPanel(r).byTag('input')[0]! as FakeElement & { value?: string };
    if (!('value' in input)) input.value = '';
    await act(async () => { input.value = 'Who owns Quill Ltd?'; input.fire('input'); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { input.fire('keydown', { key: 'Enter' }); await vi.advanceTimersByTimeAsync(0); });
    await settle();
    expect(roles(r)).toEqual(['user', 'answer']);
    expect(turns(r)[1]!.byAttr('data-kind', 'notice').map((n) => n.byClass('gu-notice-text')[0]!.text)).toEqual([noticeText('daily_cap')]);
    const examples = (await createFixtureBackend().replays()).items.map((i) => i.question);
    expect([headLabel(r), aiPanel(r).byAttr('data-chat', 'field').length, aiPanel(r).byAttr('data-chat', 'key-gate').length, chips(r)]).toEqual([AI_HEAD.replay.label, 0, 1, examples]);
    expect(door.requests).toHaveLength(1);
  });
});
