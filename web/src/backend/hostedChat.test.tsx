// The chat panel on the hosted door (STEP3 S4, design sec 9 S4), mounted by the chat's own testrig. A live answer draws the answer card,
// the card Without AI draws and the Cypher, and no Relate time. Each failure code shows its notice. A hard one flips the panel to the worked
// examples: the page passes examplesOnly = !aiLive(health) (Explore.tsx), and the hosted door says the new Health through subscribe; the
// thread already on screen stays. Here the test plays the page's part: it hands the panel the Health the door told it.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { noticeText } from '../agent/notice';
import { DOOR_CODES, HARD_CODES, hashes, type AgentErrorCode, type TurnReply } from '../agent/contract';
import { GREETING, RELATE_LINE } from '../agent/strings';
import { S } from '../chat/strings';
import { rig, type Rig } from '../chat/testrig';
import { aiLive } from '../pages/explore/modes';
import { createFixtureBackend } from './fixture';
import { ANSWER_TEXT, OPEN, answers, fakeDoor, hostedOn, ok, text } from './hostedkit';
import type { Backend, Health } from './types';

beforeAll(async () => { await hashes(); });
let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; });

/** The panel on a live hosted door, wired as the page wires it: examplesOnly follows the door's Health, also after a subscribe call. */
async function live(script: TurnReply[]) {
  const backend = hostedOn(fakeDoor(OPEN, script));
  let told: Health | null = null;
  backend.subscribe!((h) => { told = h; });
  const r = (current = await rig({ backend, props: { examplesOnly: !aiLive(await backend.health()) } }));
  const ask = async (q: string) => {
    await r.type(q);
    await r.enter();
    await r.advance(2000);
    if (told) await r.setProps({ examplesOnly: !aiLive(told) });
    await r.advance(50);
  };
  return { r, backend, ask, told: () => told as Health | null };
}
const kindsIn = (el: { byAttr(n: string): { getAttribute(k: string): string | null }[] }) => el.byAttr('data-genui-card').map((c) => c.getAttribute('data-kind'));
const chips = (r: Rig) => r.root.byAttr('data-chat', 'chip').map((c) => c.text);
/** The words of each notice card under `el` (the card's own text, without its decorative mark). */
const notices = (el: { byAttr(n: string, v: string): { byClass(c: string): { text: string }[] }[] }) => el.byAttr('data-kind', 'notice').map((n) => n.byClass('gu-notice-text')[0]!.text);
const fieldDisabled = (r: Rig) => r.root.byAttr('data-chat', 'field')[0]!.getAttribute('aria-disabled') === 'true';
/** AI-KEY-954: the worked examples have no field at all; the key gate stands in its place. */
const fieldGone = (r: Rig) => r.root.byAttr('data-chat', 'field').length === 0 && r.root.byAttr('data-chat', 'key-gate').length === 1;

describe('a live answer in the chat', () => {
  it('draws the composed view of what the tool found (not the model\'s raw text), the Cypher block, and no Relate time', async () => {
    const { r } = await live(answers());
    expect(fieldDisabled(r)).toBe(false);
    await r.type('Who controls Brindle Mill Foods Ltd?');
    await r.enter();
    await r.advance(2000);
    expect(r.explore).toHaveBeenCalledWith({ text: 'Who controls Brindle Mill Foods Ltd?' });
    const turns = r.turns();
    expect(turns.map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    // lane 14b-B2 (D-42): the composed view replaces the answer card and the plain table for every company; the Cypher block stays
    // OWNER-1041 type 02: the composed view of an owners_of result with a path of two links or more draws the control chain card inside it
    expect(kindsIn(turns[1]!)).toEqual(['chain_card', 'cypher_block']);
    const view = turns[1]!.byAttr('data-genui', 'composed');
    expect(view).toHaveLength(1);
    expect(view[0]!.text).not.toContain(ANSWER_TEXT);
    expect(view[0]!.byClass('gu-cv-lead')[0]?.text).toContain('Brindle Mill Foods Ltd');
    expect(r.root.byAttr('data-relate')).toEqual([]);
    expect(r.root.byAttr('data-chat', 'caption')).toEqual([]);
    // the graph is lit with what the tool found
    const lit = r.graph.applied().at(-1)!;
    expect(lit.highlight.nodes).toContain('c:ZZ000501');
    expect(lit.focus).toBe('c:ZZ000501');
  });

  it('shows a refusal for text-only data, keeps the session open, and answers a greeting without tools', async () => {
    const { r, ask, told } = await live([ok([text(ANSWER_TEXT)], 'end_turn', 10, 's')]);
    await ask('Who owns Quill Ltd?');
    const refusal = r.turns()[1]!;
    expect(kindsIn(refusal)).toEqual(['notice']);
    expect(refusal.byClass('refusal-line')[0]!.text).toBe('I can only answer data questions after checking the ownership graph on this page with Relate.');
    expect(refusal.text).not.toContain(ANSWER_TEXT);
    expect(told()).toBeNull();
    expect(fieldDisabled(r)).toBe(false);
    await ask('Hi!');
    const greeting = r.turns()[3]!;
    expect(kindsIn(greeting)).toEqual(['answer']);
    expect(greeting.text).toContain(GREETING);
    expect(greeting.text).not.toContain(RELATE_LINE);
  });
});

describe('a question that fails', () => {
  const codes = [...DOOR_CODES, 'unreachable', 'bad_response'] as AgentErrorCode[];

  it('each code shows its notice card; a hard one flips the panel to the worked examples (chips, the field gone) and the thread stays; a soft one keeps the AI', async () => {
    const examples = (await createFixtureBackend().replays()).items.map((i) => i.question);
    const tryAsking = (await createFixtureBackend().tryAsking()).items.filter((i) => i.show_chip).map((i) => i.chip);
    for (const code of codes) {
      const { r, ask, told } = await live([{ ok: false, code }]);
      expect([code, chips(r)]).toEqual([code, tryAsking]);
      await ask('Who owns Quill Ltd?');
      const turns = r.turns();
      expect([code, turns.map((t) => t.getAttribute('data-role'))]).toEqual([code, ['user', 'answer']]);
      expect([code, notices(turns[1]!)]).toEqual([code, [noticeText(code)]]);
      const hard = HARD_CODES.has(code);
      expect([code, told()?.agent ?? null]).toEqual([code, hard ? 'replay_only' : null]);
      // after a turn in the thread the try-asking row folds to its first two chips (ChatPanel CHIPS_FOLDED); the two examples need no fold
      // a 429 is soft but locks the field for its cooldown (AI-T1; its own describe below), so the field is shut for it too, with the AI kept
      expect([code, chips(r)]).toEqual([code, hard ? examples : tryAsking.slice(0, 2)]);
      if (hard) expect([code, fieldGone(r)]).toEqual([code, true]);
      else expect([code, fieldDisabled(r)]).toEqual([code, code === 'rate_limited']);
      expect(turns[0]!.text).toContain('Who owns Quill Ltd?');
      await current!.dispose();
      current = null;
    }
  });

  it('a soft end of the loop (no answer) shows its notice and the next question still goes to the AI', async () => {
    const { r, ask } = await live([ok([text('  ')], 'end_turn', 10, 's'), ...answers()]);
    await ask('Who owns Quill Ltd?');
    expect(notices(r.root)).toEqual([noticeText('no_answer')]);
    await ask('Who controls Brindle Mill Foods Ltd?');
    expect(r.explore).toHaveBeenCalledTimes(2);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer', 'user', 'answer']);
  });
});

const BUSY_AT = (n: number) => `Busy. Ask again in ${n} ${n === 1 ? 'second' : 'seconds'}.`;
const chipsOff = (r: Rig) => r.root.byAttr('data-chat', 'chip').map((c) => c.getAttribute('disabled') !== null);

describe('a 429 cools the panel down, then unlocks it (AI-T1)', () => {
  it('the field is locked with a countdown in plain words, the thread stays, and it unlocks by itself with no reload', async () => {
    const { r, ask, told } = await live([{ ok: false, code: 'rate_limited', retryAfter: 7 }]);
    await ask('Who owns Quill Ltd?');
    expect(notices(r.root)).toEqual([noticeText('rate_limited')]);
    expect(fieldDisabled(r)).toBe(true);
    expect(r.field().getAttribute('placeholder')).toMatch(/^Busy\. Ask again in \d seconds\.$/);
    expect(chipsOff(r).every(Boolean)).toBe(true);
    // the countdown moves one second at a time
    const shown = r.field().getAttribute('placeholder');
    await r.advance(1000);
    expect(r.field().getAttribute('placeholder')).not.toBe(shown);
    await r.advance(1000);
    expect(fieldDisabled(r)).toBe(true);
    await r.advance(10_000);
    // unlocked: the field, the chips, the placeholder; nothing was asked again; the thread and the AI are as they were
    expect(fieldDisabled(r)).toBe(false);
    expect(r.field().getAttribute('placeholder')).toBe(S.placeholder);
    expect(chipsOff(r).some(Boolean)).toBe(false);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(told()).toBeNull();
  });

  it('the countdown reads the door\'s retry-after: 7 seconds locks for 7 and not 6 or 8', async () => {
    const { r, ask } = await live([{ ok: false, code: 'rate_limited', retryAfter: 7 }]);
    await ask('Who owns Quill Ltd?');
    // ask() has let 2050 ms pass since the notice landed
    const now = r.field().getAttribute('placeholder')!;
    const left = Number(/in (\d+) second/.exec(now)![1]);
    expect(left).toBeGreaterThanOrEqual(4);
    expect(left).toBeLessThanOrEqual(5);
    await r.advance(left * 1000 - 100);
    expect(fieldDisabled(r)).toBe(true);
    await r.advance(200);
    expect(fieldDisabled(r)).toBe(false);
  });

  it('a 429 never sends anything by itself: no turn goes out on unlock, however long the panel sits', async () => {
    const { r, backend, ask } = await live([{ ok: false, code: 'rate_limited', retryAfter: 3 }, ...answers()]);
    await ask('Who owns Quill Ltd?');
    await r.advance(5 * 60_000);
    expect(fieldDisabled(r)).toBe(false);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.turns()).toHaveLength(2);
    expect((await backend.health()).agent).toBe('hosted');
  });

  it('after the unlock the next question is the visitor\'s own: it goes, and an answer lands in the same thread', async () => {
    const { r, ask } = await live([{ ok: false, code: 'rate_limited', retryAfter: 3 }, ...answers()]);
    await ask('Who owns Quill Ltd?');
    await r.advance(5000);
    await ask('Who controls Brindle Mill Foods Ltd?');
    expect(r.explore).toHaveBeenCalledTimes(2);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer', 'user', 'answer']);
    expect(fieldDisabled(r)).toBe(false);
  });

  it('a second 429 in a session does not end the AI: it cools down again and unlocks again', async () => {
    const { r, ask, told } = await live([{ ok: false, code: 'rate_limited', retryAfter: 4 }]);
    await ask('Who owns Quill Ltd?');
    await r.advance(5000);
    await ask('Who owns Quill Ltd?');
    expect([told(), fieldDisabled(r)]).toEqual([null, true]);
    expect(r.field().getAttribute('placeholder')).toMatch(/^Busy\. Ask again in \d seconds?\.$/);
    expect(notices(r.root)).toEqual([noticeText('rate_limited'), noticeText('rate_limited')]);
    await r.advance(5000);
    expect([fieldDisabled(r), r.explore.mock.calls.length]).toEqual([false, 2]);
  });

  it('with no retry-after the lock is 60 seconds; a long one is held to 120', async () => {
    const a = await live([{ ok: false, code: 'rate_limited' }]);
    await a.ask('Who owns Quill Ltd?');
    expect(a.r.field().getAttribute('placeholder')).toBe(BUSY_AT(58));
    await a.r.advance(58_000);
    expect(fieldDisabled(a.r)).toBe(false);
    await current!.dispose();
    current = null;
    const b = await live([{ ok: false, code: 'rate_limited', retryAfter: 3600 }]);
    await b.ask('Who owns Quill Ltd?');
    expect(b.r.field().getAttribute('placeholder')).toBe(BUSY_AT(118));
    await b.r.advance(117_000);
    expect(fieldDisabled(b.r)).toBe(true);
    await b.r.advance(2000);
    expect(fieldDisabled(b.r)).toBe(false);
  });

  it('a hard code keeps its behaviour: the panel flips to the worked examples and stays flipped, with no countdown', async () => {
    for (const code of ['daily_cap', 'upstream_auth', 'budget_exhausted', 'closed'] as AgentErrorCode[]) {
      const { r, ask, told } = await live([{ ok: false, code, retryAfter: 5 }]);
      await ask('Who owns Quill Ltd?');
      expect([code, told()?.agent, fieldGone(r)]).toEqual([code, 'replay_only', true]);
      await r.advance(10 * 60_000);
      expect([code, fieldGone(r)]).toEqual([code, true]);
      await current!.dispose();
      current = null;
    }
  });

  it('closing the panel mid-countdown leaves no timer behind', async () => {
    const { r, ask } = await live([{ ok: false, code: 'rate_limited', retryAfter: 30 }]);
    await ask('Who owns Quill Ltd?');
    await r.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('typed Cypher on the live panel', () => {
  it('goes as a Cypher command and gets the not-sent notice, never a question to the AI', async () => {
    const backend: Backend = hostedOn(fakeDoor(OPEN, answers()));
    const r = (current = await rig({ backend, props: { examplesOnly: false } }));
    await r.type('MATCH (c:Company) RETURN c.name LIMIT 5');
    await r.enter();
    await r.advance(2000);
    expect(r.explore).toHaveBeenCalledWith({ command: { op: 'cypher', statement: 'MATCH (c:Company) RETURN c.name LIMIT 5', why: 'typed by you' } });
    expect(notices(r.root)).toEqual([noticeText('cypher')]);
  });
});
