// G1b modes, slice M2 (AI-mode truth): where no AI is connected (the fixture door, and the unknown door until Health says otherwise) the chat
// answers nothing it was typed. Its chips are the recorded examples (backend.replays), a pick plays backend.replay(id) and says "Recorded
// example", and explore() is never called. A hosted or own-key agent keeps the live path. Rulings G15 (no agent claim), G17, G18, T6, T7.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { BackendContext } from '../app/context';
import { createFixtureBackend } from '../backend/fixture';
import type { Backend, ExploreStep, Health } from '../backend/types';
import { parseUiPayload } from '../contracts/ui';
import { FakeElement, installDom } from '../genui/testdom';
import { exampleFiles } from '../testing/contracts';
import { aiLive } from '../pages/explore/modes';
import { RELATE_TAB_WIRED } from '../core/relate';
import { KEY_GATE, S } from './strings';
import { FakeRecognition, rig, type Rig } from './testrig';

// The graph drawing is a stand-in (the real one needs WebGL): only the page's wiring of the chat is tested here.
vi.mock('../graph/GraphPanel', () => ({ GraphPanel: () => h('div', { 'data-testid': 'graph-panel' }) }));

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; });
const open = async (props: Record<string, unknown> = {}, backend?: Backend) => (current = await rig({ backend, props: { examplesOnly: true, ...props } }));

const fixture = createFixtureBackend();
const text = (e: { text: string }) => e.text;
const tableExample = (exampleFiles('ui').find((f) => f.name === 'table.json')!.data) as Record<string, any>;
const run = { do: 'run', command: { op: 'view_owners', id: 'c:ZZ000501' } };
/**
 * A backend whose recorded example carries (a) a card with a `run` action on its first ranked row and (b) envelopes with elapsed_ms, which a real
 * replay never has. So a card command from an example answer is reachable, and an example turn that computed milliseconds from envelopes would show them.
 */
async function withRunnableReplay(): Promise<Backend> {
  const base = await fixture.replay('fixture-owners-1');
  const ui = structuredClone(tableExample);
  ui.components.find((c: any) => c.kind === 'table' && c.variant === 'ranked').rows[0].on_click = run;
  const env = (await fixture.explore({ text: 'x' })).envelopes[0]!;
  const stub = { ...base, ui: parseUiPayload(ui), envelopes: [{ ...env, elapsed_ms: 7 }, { ...env, elapsed_ms: 12 }] };
  // explore() answers with it too, for the live-path control below
  return { ...fixture, replay: async () => structuredClone(stub) as typeof base, explore: async () => structuredClone(stub) as unknown as ExploreStep };
}
const chips = (r: Rig) => r.root.byAttr('data-chat', 'chip');
/** What the chat itself says in each turn: the turn text with the card badges taken out (a badge is the card's word, see the report). */
const own = (r: Rig) => r.turns().map((t) => {
  let words = t.text;
  for (const b of t.byClass('gu-badge')) words = words.replace(b.text, '');
  return words;
});

describe('examplesOnly: free text is never answered and explore() is never called', () => {
  // AI-KEY-954 (owner #954): "when there's no AI, the text box should be shut". It is gone, not greyed out: no field, no Send and no mic.
  it('there is no field at all, and the mic and its consent popover are not drawn even when the browser has a speech engine', async () => {
    // A real engine is passed on purpose: with `speech: undefined` the rig finds none, so the mic would be absent for the wrong reason.
    const r = await open({ speech: FakeRecognition });
    expect(r.root.byAttr('data-chat', 'field').length).toBe(0);
    expect(r.root.byAttr('data-chat', 'send').length).toBe(0);
    expect(r.root.byAttr('data-chat', 'mic').length).toBe(0);
    expect(r.root.byAttr('data-chat', 'voice-consent').length).toBe(0);
    // the same engine on the live path does draw the field and the mic, so the zeros above are the rule and not the rig
    await current!.dispose();
    const live = await open({ speech: FakeRecognition, examplesOnly: false });
    expect(live.root.byAttr('data-chat', 'field').length).toBe(1);
    expect(live.root.byAttr('data-chat', 'mic').length).toBe(1);
  });

  it('with nothing to type into, nothing is asked: no turn, no explore(), no replay', async () => {
    const r = await open();
    const replay = vi.spyOn(r.backend, 'replay');
    expect(r.field()).toBeUndefined();
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(replay).not.toHaveBeenCalled();
    expect(r.turns().length).toBe(0);
  });

  it('shows the worked examples welcome on the Ask tab', async () => {
    const r = await open();
    expect(r.root.byClass('chat-welcome')[0]!.text).toBe(S.noAiWelcome);
    // Orbit FX0 MUST-2 (19 Nov): the replay files are hand-written fixtures, so the line says so; never "on the demo data" (Explore draws
    // the 5,000-company demo world, which the examples do not name) and never "Live questions arrive with Relate in your tab" (not true today)
    expect(S.noAiWelcome).not.toContain('on the demo data');
    expect(r.root.text).not.toMatch(/No AI/);
  });

  // RV31b, after AI-KEY-954: the field's place (the key gate) points at the worked examples in short words, on a build whose agent is not live.
  it('RV31b: where the field was, one line points at the worked examples, on a build whose agent is not live', async () => {
    const r = await open();
    // this rig has no key store (a hosted build), so the gate says only to pick one (FIX1 review P2-2); with a key store it adds the key words (keyGate.test.tsx)
    expect(r.root.byAttr('data-chat', 'key-line')[0]!.text).toBe(KEY_GATE.pick);
    expect(KEY_GATE.pick).toMatch(/pick a worked example/i);
    expect(r.root.byAttr('data-chat', 'key-add')).toHaveLength(0);
  });

  // R2 W5b, the RV31 fix (RELATE-DESIGN sec 2.4, Orbit Q9): the switch keys off "the agent is live" (aiLive), never off RELATE_TAB_WIRED.
  // Relate in the tab answers Trace questions; it does not make the AI live, so the flip leaves the key gate where the field was.
  it('RV31 after the flip: RELATE_TAB_WIRED is on, and the replay build still shows the key gate, not a field it cannot answer', async () => {
    expect(RELATE_TAB_WIRED).toBe(true);
    const r = await open();
    expect(r.root.byAttr('data-chat', 'key-gate').length).toBe(1);
    expect(r.field()).toBeUndefined();
  });

  it('RV31 switch point: the field only where the agent is live (aiLive), never from the tab flag', async () => {
    for (const agent of ['replay_only', undefined] as const) expect(aiLive({ agent } as Health)).toBe(false);
    for (const agent of ['hosted', 'byok'] as const) expect(aiLive({ agent } as Health)).toBe(true);
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ChatPanel.tsx'), 'utf-8');
    expect(src).not.toMatch(/RELATE_TAB_WIRED|tabWired/);
  });

  it('RV31: the new With AI copy is the chat panel\'s alone; the Without AI panel keeps its own words', () => {
    const relateDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'relate');
    const src = readdirSync(relateDir).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => readFileSync(join(relateDir, f), 'utf-8')).join('\n');
    expect(src).not.toMatch(/noAiWelcome|KEY_GATE|Live answers are coming|recorded runs of the AI|not one of the recorded runs/);
  });

  it('a command from a card on an example answer (the run action) is dropped: explore() is never called', async () => {
    const r = await open({}, await withRunnableReplay());
    chips(r)[0]!.click();
    await r.advance(5000); // answered, and the V is asleep again, so a command now would not be held back by the busy flag
    const hit = r.root.byAttr('data-row', 'p0')[0]!.byClass('gu-row-hit')[0]!;
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    hit.click();
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']); // nothing was added by the command
  });

  it('control: the same card command does reach explore() on the live path, so the test above drops it for the rule, not because the row is dead', async () => {
    const r = await open({ examplesOnly: false }, await withRunnableReplay());
    await r.type('q');
    await r.enter();
    await r.advance(5000);
    r.root.byAttr('data-row', 'p0')[0]!.byClass('gu-row-hit')[0]!.click();
    await r.advance(700);
    expect(r.explore).toHaveBeenLastCalledWith({ command: run.command });
  });
});

describe('examplesOnly: the chips are the recorded examples', () => {
  it('the group is named "Worked examples" (Orbit FX0 MUST-2) and holds exactly backend.replays(), in order, none of the try-asking chips', async () => {
    const r = await open();
    const want = (await fixture.replays()).items.map((i) => i.question);
    const group = r.root.byClass('chat-chips')[0]!;
    expect(group.getAttribute('aria-label')).toBe('Worked examples');
    expect(group.byClass('chat-chips-label')[0]!.text).toBe('Worked examples');
    expect(chips(r).map(text)).toEqual(want);
    expect(chips(r).map(text)).not.toContain('Top 100');
  });

  it('a pick plays replay(id) and renders its payload: no explore(), the replay is what the backend holds for that id', async () => {
    const r = await open();
    const replay = vi.spyOn(r.backend, 'replay');
    chips(r)[0]!.click();
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(replay).toHaveBeenCalledWith('fixture-owners-1');
    const roles = r.turns().map((t) => t.getAttribute('data-role'));
    expect(roles).toEqual(['user', 'answer']);
    expect(r.root.byAttr('data-kind', 'cypher_block').length).toBe(1);
  });

  it('the second chip plays the refused example (a notice card), also with no explore()', async () => {
    const r = await open();
    chips(r)[1]!.click();
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.root.byAttr('data-kind', 'notice').length).toBeGreaterThan(0);
  });

  it('G15, G18, T6: an example turn claims no agent, no "Relate ran" and no milliseconds', async () => {
    const r = await open();
    chips(r)[0]!.click();
    await r.advance(700);
    expect(r.root.byAttr('data-relate').length).toBe(0);
    for (const w of own(r)) expect(w).not.toMatch(/\bms\b|Relate (ran|runs|took)|agent (chose|picked|wrote)|ran in Relate/i);
  });

  it('T6 on a replay that carries envelopes: still no milliseconds and no "Relate ran" line (the time of an example is never computed)', async () => {
    const r = await open({}, await withRunnableReplay());
    chips(r)[0]!.click();
    await r.advance(700);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(r.root.byAttr('data-kind', 'cypher_block').length).toBe(1); // the block that would carry the line is on screen
    expect(r.root.byAttr('data-relate').length).toBe(0);
    expect(r.root.text).not.toMatch(/\b\d+ ms\b|ran in Relate/i);
  });

  it('chips with no replays (the index failed) draw no group and still answer nothing', async () => {
    const r = await open({}, { ...fixture, replays: async () => { throw new Error('down'); } });
    expect(chips(r).length).toBe(0);
    expect(r.field()).toBeUndefined(); // AI-KEY-954: no field to type into either
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
  });
});

describe('examplesOnly: every example turn says "Worked example" (Orbit FX0 MUST-2) and none says "You asked"', () => {
  it('the visitor turn and the answer turn of a pick both carry the label; neither says "You asked"', async () => {
    const r = await open();
    chips(r)[0]!.click();
    await r.advance(700);
    const words = own(r);
    expect(words.length).toBe(2);
    for (const w of words) {
      expect(w).toContain(S.exampleKicker);
      expect(w).not.toContain('You asked');
    }
    expect(S.exampleKicker).toBe('Worked example');
    expect(text(r.turns()[0]!)).toContain('Who controls Brindle Mill Foods Ltd?');
  });

  it('the refused example is labelled the same way', async () => {
    const r = await open();
    chips(r)[1]!.click();
    await r.advance(700);
    for (const w of own(r)) { expect(w).toContain('Worked example'); expect(w).not.toContain('You asked'); }
  });

  it('the chat turn label of the live path is untouched ("You asked" stays where the visitor really asked)', () => {
    expect(S.you).toBe('You asked');
  });
});

describe('examplesOnly: a question handed over by the Landing (initialAsk)', () => {
  it('equal to a replay question (case and spaces ignored) plays that replay: labelled example turns, no explore()', async () => {
    const r = await open({ initialAsk: '  who controls   BRINDLE mill foods ltd? ' });
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    for (const w of own(r)) { expect(w).toContain('Worked example'); expect(w).not.toContain('You asked'); }
  });

  it('asked once only, even when the panel re-renders', async () => {
    const r = await open({ initialAsk: 'Who controls Brindle Mill Foods Ltd?' });
    await r.advance(700);
    await r.setProps({ clearSignal: 1 });
    await r.advance(700);
    expect(r.turns().length).toBe(2);
  });

  it('RV31b: a question no example holds gets the visitor turn and a "not one of the worked examples" notice (never "No AI"), and nothing is answered', async () => {
    const r = await open({ initialAsk: 'Who owns Acme Ltd?' });
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'notice']);
    expect(text(r.turns()[1]!)).toBe(S.noAiNotice);
    expect(r.root.text).not.toMatch(/No AI/);
    expect(r.root.byAttr('data-kind').length).toBe(0);
  });

  it('typed Cypher gets the notice, is never sent anywhere, and no card is drawn', async () => {
    const r = await open({ initialAsk: 'MATCH (c:Company) RETURN c LIMIT 3' });
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'notice']);
    expect(text(r.turns()[1]!)).toBe(S.cypherNotice);
    // M2 ticket, landed at M4: the notice points to the tab where each question shows its fixed query (WOA-WORDING row 5: named Trace)
    expect(S.cypherNotice).toBe('Ask takes plain questions, not typed Cypher. Trace shows the fixed Cypher query for each question.');
    // Orbit (19 Nov, call 3): no claim before it is true. Trace shows one fixed query per question today; "every step" comes back
    // only with WOA-STORY, in its own slice, with its own test that every step has its Cypher.
    for (const [k, v] of Object.entries(S)) if (typeof v === 'string') expect(v, k).not.toMatch(/\bevery\s+step\b/i);
    expect(S.cypherNotice).not.toMatch(/recorded example/i);
    expect(r.root.byAttr('data-kind').length).toBe(0);
  });
  // WOA-WORDING reconcile (Orbit, 20 Nov): with R2, Trace runs each fixed query on Relate in the tab once it is ready, so Orbit's own
  // words "Trace shows the Cypher it runs" are true then, and only then. The page says so with traceRuns (modeHead.ts traceRuns).
  it('typed Cypher while Relate runs Trace\'s queries (traceRuns): the notice says "Trace shows the Cypher it runs"', async () => {
    const r = await open({ initialAsk: 'MATCH (c:Company) RETURN c LIMIT 3', traceRuns: true });
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(text(r.turns()[1]!)).toBe('Ask takes plain questions, not typed Cypher. Trace shows the Cypher it runs.');
    expect(S.cypherNoticeRuns).toBe('Ask takes plain questions, not typed Cypher. Trace shows the Cypher it runs.');
    expect(r.root.byAttr('data-kind').length).toBe(0);
  });
});

describe('examplesOnly false (a hosted or own-key agent): today\'s live path is kept', () => {
  it('free text goes to explore(); the try-asking chips are the chips; the label is "Try asking" and "You asked"', async () => {
    const r = await open({ examplesOnly: false });
    expect(r.field().getAttribute('placeholder')).toBe(S.placeholder);
    expect(r.root.byClass('chat-chips-label')[0]!.text).toBe('Try asking');
    expect(chips(r).length).toBeGreaterThan(0);
    await r.type('Who controls Brindle Mill Foods Ltd?');
    await r.press('send');
    await r.advance(700);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.turns()[0]!.text).toContain('Who controls Brindle Mill Foods Ltd?');
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
  });

  it('the default (no prop) is the live path, so every older caller is unchanged', async () => {
    const r = await open({ examplesOnly: undefined });
    await r.type('x');
    await r.press('send');
    await r.advance(700);
    expect(r.explore).toHaveBeenCalledTimes(1);
  });
});

describe('Explore wires examplesOnly from the door (aiLive)', () => {
  const healthOf = async (agent: Health['agent']): Promise<Health> => ({ ...(await fixture.health()), agent });
  it('aiLive is true only for byok and hosted', async () => {
    expect(aiLive(await healthOf('hosted'))).toBe(true);
    expect(aiLive(await healthOf('byok'))).toBe(true);
    expect(aiLive(await healthOf('replay_only'))).toBe(false);
    expect(aiLive(null)).toBe(false);
  });

  async function mount(backend: Backend, speech: unknown = null) {
    vi.useFakeTimers();
    const undo = installDom();
    const { Explore } = await import('../pages/explore/Explore');
    const root = new FakeElement('div', null);
    await act(async () => {
      render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech } as never)), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(20);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    const done = async () => { await act(async () => { render(null, root as unknown as Element); }); vi.useRealTimers(); undo(); };
    return { root, done };
  }
  const type = async (root: FakeElement, q: string) => {
    const f = root.byTag('input')[0]! as FakeElement & { value?: string };
    if (!('value' in f)) f.value = '';
    await act(async () => { f.value = q; f.fire('input'); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { f.fire('keydown', { key: 'Enter' }); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  };

  // AI-KEY-954: the chat has no field to type into on these doors; the key line stands in its place.
  it('fixture door (replay_only): the chat is examples only, with no field, and nothing calls explore()', async () => {
    const explore = vi.fn(fixture.explore);
    const { root, done } = await mount({ ...fixture, explore });
    try {
      expect(root.byClass('chat-chips-label')[0]!.text).toBe('Worked examples');
      expect(root.byAttr('data-chat', 'field').length).toBe(0);
      expect(root.byAttr('data-chat', 'key-line')[0]!.text).toBe(KEY_GATE.pick);
      await act(async () => { await vi.advanceTimersByTimeAsync(700); });
      expect(explore).not.toHaveBeenCalled();
      expect(root.byAttr('data-chat', 'turn').length).toBe(0);
    } finally { await done(); }
  });

  it('fixture door with a speech engine in the browser: no mic and no voice popover (there is no AI to feed), where a hosted agent draws it', async () => {
    const fixtureDoor = await mount({ ...fixture }, FakeRecognition);
    try {
      expect(fixtureDoor.root.byAttr('data-chat', 'mic').length).toBe(0);
      expect(fixtureDoor.root.byAttr('data-chat', 'voice-consent').length).toBe(0);
    } finally { await fixtureDoor.done(); }
    const hosted = await mount({ ...fixture, health: async () => healthOf('hosted') }, FakeRecognition);
    try {
      expect(hosted.root.byAttr('data-chat', 'mic').length).toBe(1);
    } finally { await hosted.done(); }
  });

  it('unknown door (Health fails): the same safe words', async () => {
    const explore = vi.fn(fixture.explore);
    const { root, done } = await mount({ ...fixture, explore, health: async () => { throw new Error('down'); } });
    try {
      expect(root.byClass('chat-chips-label')[0]!.text).toBe('Worked examples');
      expect(root.byAttr('data-chat', 'field').length).toBe(0);
      expect(root.byAttr('data-chat', 'key-line').length).toBe(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(700); });
      expect(explore).not.toHaveBeenCalled();
    } finally { await done(); }
  });

  it('a hosted-agent fake keeps today\'s live path: the typed question reaches explore() and is answered', async () => {
    const explore = vi.fn(fixture.explore);
    const { root, done } = await mount({ ...fixture, explore, health: async () => healthOf('hosted') });
    try {
      // OWNER-1065 B: the demo's worked examples are suggested from the start with the AI on too (examplesFromStart.test.tsx); the field and the live path are what this test keeps
      expect(root.byClass('chat-chips-label')[0]!.text).toBe('Worked examples');
      expect(root.byAttr('data-chat', 'field').length).toBe(1);
      await type(root, 'Who controls Brindle Mill Foods Ltd?');
      expect(explore).toHaveBeenCalledTimes(1);
      expect(root.byAttr('data-chat', 'turn').map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    } finally { await done(); }
  });
});

describe('the Landing placeholder is a demo-world question, not a worked example (FX0c, Orbit FX0 rule 3; FX0d flips the dead end)', () => {
  // It used to be a recorded question (pinned here so the hand-over would play it). Explore now draws the demo world, where the examples'
  // companies are not, so the placeholder names a demo-world company whose Owners answer has rows in Without AI (backend/demoWorld.test.tsx).
  // FX0c pinned its dead end here (handed to this chat, it got the not-in-set notice). FX0d (Orbit FX0c ruling b, review MUST-3): Explore
  // routes it to Without AI's Owners answer instead (pages/explore/askRoute.ts), so this chat is never handed it.
  it('"Try: Who controls ...?" is no question replays() holds, and Explore opens it on Without AI\'s Owners answer for that company, not in this chat', async () => {
    const { P } = await import('../pages/shared/strings');
    const { routeAsk } = await import('../pages/explore/askRoute');
    const ph = P.landing.askPlaceholderDemo;
    expect(ph.startsWith('Try: ')).toBe(true);
    const q = ph.slice('Try: '.length);
    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
    const questions = (await fixture.replays()).items.map((i) => i.question);
    expect(questions.map(norm)).not.toContain(norm(q));
    const demo = createFixtureBackend({ dataset: 'demo' });
    const route = routeAsk(q, { live: aiLive(await demo.health()), recorded: questions, data: await demo.graph() });
    expect(route?.mode).toBe('relate');
    expect(route && route.mode === 'relate' ? route.company.text : null).toBe('Eddy Park Health Ltd');
  });
});
