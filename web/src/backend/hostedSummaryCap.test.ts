// @vitest-environment node
// REVIEW-1205-G P2-2, P3-1 (OWNER-1068): the paragraph that opens a live answer "never delays or breaks an answer". Its 5 s cap, its skip when the tab is no longer ready, a throw while
// it is being planned, and a question that ends just before its own deadline each leave the finished answer whole. The paragraph's reads are replaced here (a read that never ends,
// a planner that throws); the question, the door and the hosted backend are the real ones.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { hashes } from '../agent/contract';
import { fixtureRelateEngine } from '../agent/testkit';
import type { TabRuntime, TabState } from '../core/relate';
import { summaryOf, summarySubjects } from '../agent/summary';
import { SUMMARY_DEADLINE_MS } from './deadline';
import { QUESTION_DEADLINE_MS } from './hosted';
import { OPEN, answers, fakeDoor, hostedOn } from './hostedkit';

vi.mock('../agent/summary', async (orig) => {
  const real = await orig<typeof import('../agent/summary')>();
  return { ...real, summaryOf: vi.fn(real.summaryOf), summarySubjects: vi.fn(real.summarySubjects) };
});

beforeAll(async () => { await hashes(); });

const ASK = 'Who controls Brindle Mill Foods Ltd?';
const kindOf = (s: { ui: { components: unknown[] } }) => (s.ui.components[0] as { kind: string; code?: string }).kind;
const codeOf = (s: { ui: { components: unknown[] } }) => (s.ui.components[0] as { code?: string }).code;
const never = () => new Promise<string | null>(() => {});

function tabFixture(initial: TabState) {
  let current = initial;
  const tab = { dataset: 'demo', state: () => current, subscribe: () => () => {} } as unknown as TabRuntime;
  return { tab, set(state: TabState) { current = state; } };
}
const READY = { s: 'ready', store: { dataset: 'demo', mode: 'ro_cached', key: null, relate: '1.0.1', manifest_sha256: 'x', counts: {} }, ms: { wasm: 1, fetch: null, build: null, open: 1, total: 2 } } as unknown as TabState;

describe('the paragraph never delays or breaks a finished answer', () => {
  it('a paragraph whose reads never end is let go at its cap: the answer comes, with no paragraph, and no timer is left', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(summaryOf).mockImplementationOnce(never);
      const b = hostedOn(fakeDoor(OPEN, answers()));
      let settled = false;
      const pending = b.explore({ text: ASK });
      void pending.then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(SUMMARY_DEADLINE_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const step = await pending;
      expect(kindOf(step)).toBe('answer');
      expect(step.summary).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('a question that ran on the tab, whose tab is no longer ready when it ends, gives its answer at once and reads nothing for a paragraph', async () => {
    const t = tabFixture(READY);
    const client = fakeDoor(OPEN, answers());
    const send = client.turn.bind(client);
    let turns = 0;
    client.turn = async (req, signal) => { const r = await send(req, signal); if (++turns === 2) t.set({ s: 'restarting', reason: 'trap' }); return r; };   // the tab restarts as the last turn lands
    vi.mocked(summaryOf).mockClear();
    const step = await hostedOn(client, { tab: () => t.tab, engine: async () => fixtureRelateEngine() }).explore({ text: ASK });
    expect(kindOf(step)).toBe('answer');
    expect(step.summary).toBeUndefined();
    expect(summaryOf).not.toHaveBeenCalled();
  });

  it('a throw while the paragraph is planned does not turn the answer into "The AI had a problem"', async () => {
    vi.mocked(summarySubjects).mockImplementationOnce(() => { throw new TypeError('a result with no args'); });
    const step = await hostedOn(fakeDoor(OPEN, answers())).explore({ text: ASK });
    expect(kindOf(step)).toBe('answer');
    expect(step.summary).toBeUndefined();
  });

  it('a question that ends just before its deadline keeps its answer when the paragraph is still being read: the deadline is the question\'s, the paragraph has its own cap', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(summaryOf).mockImplementationOnce(never);
      const client = fakeDoor(OPEN, answers());
      const send = client.turn.bind(client);
      let turns = 0;
      client.turn = async (req, signal) => { if (++turns === 2) await new Promise((resolve) => setTimeout(resolve, QUESTION_DEADLINE_MS - 1_000)); return send(req, signal); };   // the last turn lands 1 s before the deadline
      const pending = hostedOn(client).explore({ text: ASK });
      await vi.advanceTimersByTimeAsync(QUESTION_DEADLINE_MS - 1_000 + SUMMARY_DEADLINE_MS);
      const step = await pending;
      expect([kindOf(step), codeOf(step)]).toEqual(['answer', undefined]);
      expect(step.summary).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
});
