// AI-BRAIN-PREP (tier 2, D-31): the page side of the free lane, through the REAL client on a fake worker (as runtime.test.ts).
// NOT FOR MERGE UNTIL IMPLEMENTED: red today because TabRuntime.free() throws guard_not_built before anything is posted.
// Pins D-31 "time/row caps" (5 s page watchdog, restart, the next question answers) and AI-BRAIN-DESIGN sec 3.1 wall 2 (the page gates too and
// posts the canonical print, never the model's string) and sec 3.4 (two doors: a free message is its own kind).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect } from './client';
import { DESCRIPTOR, FakeHub } from './fakeWorker.testutil';
import { LIMITS } from './protocol';
import { createTabRuntime, type ClientModule } from './runtime';
import { RelateTabError } from './runner';

let hub: FakeHub;
const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const mod = (): ClientModule => ({
  connect: (ds, onState) => connect(ds, onState, { spawn: hub.spawn, now: () => Date.now(), fetchJson: async () => DESCRIPTOR, dataBase: 'http://127.0.0.1:4990/data/' }),
});
async function ready(mode: 'ro_built' | 'rw_memory' = 'ro_built') {
  const rt = createTabRuntime('demo', { load: async () => mod(), supported: () => true });
  rt.start();
  await settle();
  hub.last.ready(mode);
  return rt;
}
function track<T>(p: Promise<T>) {
  let out: { ok: true; v: T } | { ok: false; e: RelateTabError } | null = null;
  p.then((v) => { out = { ok: true, v }; }, (e: RelateTabError) => { out = { ok: false, e }; });
  return { out: () => out };
}
const Q = 'MATCH (c:Company) RETURN c.id AS id LIMIT 3';

beforeEach(() => { vi.useFakeTimers(); hub = new FakeHub(); });
afterEach(() => { vi.useRealTimers(); });

describe('free() on a ready read-only store', () => {
  it('posts one query of kind free and resolves its rows, the engine ms and the text that ran', async () => {
    const rt = await ready();
    const p = track(rt.free(Q));
    await settle();
    const sent = hub.last.queries();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'free', params: {} });
    hub.last.rows([{ id: 'c:A' }, { id: 'c:B' }], 3.25);
    await settle();
    const out = p.out();
    expect(out?.ok).toBe(true);
    if (out?.ok) expect(out.v).toMatchObject({ rows: [{ id: 'c:A' }, { id: 'c:B' }], ms: 3.25, where: 'tab', text: sent[0]!.text });
  });

  it('posts the canonical print of what it parsed, never the model\'s own string (sec 3.1 wall 3)', async () => {
    const rt = await ready();
    void rt.free('MATCH   (c:Company)\n RETURN  c.id AS id  LIMIT 3').catch(() => {});
    await settle();
    const first = hub.last.queries()[0]?.text;
    expect(first, 'a messy but valid read must still run').toBeDefined();
    expect(first).not.toMatch(/\s{2}|\n/);
    // canonical means a fixed point: sending the canonical text again posts the same text
    hub.last.rows([{ id: 'c:A' }]); // one query in flight: answer the first so the second is posted (ruling D-42)
    await settle();
    void rt.free(first!).catch(() => {});
    await settle();
    expect(hub.last.queries()[1]?.text).toBe(first);
  });

  it('a write form is refused on the page with its gate code and nothing is posted (wall 2 holds alone)', async () => {
    const rt = await ready();
    for (const [text, code] of [['CREATE (:Z)', 'gate_parse'], ['MATCH (c:Company) DETACH DELETE c', 'gate_parse'], ['MATCH (c:Company) RETURN c.id AS id;', 'gate_lex']] as const) {
      await expect(rt.free(text)).rejects.toMatchObject({ code: 'refused', refusal: code });
    }
    expect(hub.last.queries()).toEqual([]);
  });

  it('the free query is killed by the page after the free watchdog (5 s, shorter than a fixed query), the worker restarts, and the next query answers', async () => {
    expect(LIMITS.freeTimeoutMs).toBeLessThan(LIMITS.fixedTimeoutMs);
    const rt = await ready();
    const first = hub.last;
    const slow = track(rt.free('MATCH (c:Company) RETURN c.id AS id LIMIT 3'));
    await settle();
    vi.advanceTimersByTime(LIMITS.freeTimeoutMs - 1);
    await settle();
    expect(slow.out()).toBeNull();
    vi.advanceTimersByTime(1);
    await settle();
    const out = slow.out();
    expect(out?.ok).toBe(false);
    if (out && !out.ok) expect(out.e.code).toBe('timeout');
    expect(first.terminated).toBe(true);
    expect(hub.workers.length).toBe(2);
    hub.last.ready('ro_built');
    const next = track(rt.free('MATCH (c:Company) RETURN c.id AS id LIMIT 1'));
    await settle();
    hub.last.rows([{ id: 'c:A' }]);
    await settle();
    expect(next.out()?.ok).toBe(true);
  });

  it('on an in-memory store free text is refused read_only_unavailable and nothing is posted (CREATE would succeed there, B0-7)', async () => {
    const rt = await ready('rw_memory');
    await expect(rt.free(Q)).rejects.toMatchObject({ code: 'refused', refusal: 'read_only_unavailable' });
    expect(hub.last.queries()).toEqual([]);
  });
});
