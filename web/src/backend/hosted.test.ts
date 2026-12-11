// The hosted door (STEP3 S4, design sec 1 steps 2-6, sec 3 hosted.ts, sec 4, sec 6). Health: the base door's Health plus agent 'hosted'
// only when the door says ok (open, a key, budget left, this build's hashes) AND the tool policy allows the engine (O1: the page engine
// only on the dev server with the flag); 'byok' for a local door with its own key; anything else 'replay_only'. explore({text}) runs the
// loop and answers with the answer step, or a notice; a hard failure drops the page session to replay_only and tells subscribers. The
// truth table runs over the real door Worker handler in this process (worker/src/index.ts) and the mock Anthropic: no key, no network.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DOOR, doorFetch, type DoorHit } from '../../worker/e2ekit';
import { MOCK_ANSWER, mockFetch, type Play } from '../../worker/mock-anthropic';
import { memLedger } from '../../worker/src/ledger';
import { ORIGIN, deps, env } from '../../worker/src/testkit';
import { noticeText } from '../agent/notice';
import { RELATE_LINE } from '../agent/strings';
import { TAB_WAIT_MS, createTabEngine } from '../relate/tabEngine';
import { RESULT_TEXT } from '../relate/templates';
import { createTurnClient, type DoorClient, type DoorReading } from '../agent/client';
import { DOOR_CODES, HARD_CODES, hashes, type AgentErrorCode, type TurnReply } from '../agent/contract';
import { FIXTURE, fixtureRelateEngine } from '../agent/testkit';
import { RelateTabError, type FixedRef, type RunResult, type TabRuntime, type TabState } from '../core/relate';
import type { JsonObject } from '../contracts/common';

import { createFixtureBackend } from './fixture';
import { QUESTION_DEADLINE_MS, TAB_SETTLE_MS, hostedDoor } from './hosted';
import { ANSWER_TEXT, OPEN, answers as ANSWERS, fakeDoor as fake, hostedOn as hosted, ok, pageEngine, text, use } from './hostedkit';
import type { Backend, Health } from './types';

beforeAll(async () => { await hashes(); });

const tabEngine = fixtureRelateEngine;

type Over = Parameters<typeof env>[0];
/** A client over the real door handler and the mock; every request carries the page's Origin, as a browser sends it cross-origin. */
function realDoor(over: Over = {}, o: { play?: Play; dev?: boolean; editHealth?: (b: Record<string, unknown>) => Record<string, unknown> } = {}) {
  const mock = mockFetch(o.play ?? 'tool-then-answer');
  const hits: DoorHit[] = [];
  const door = doorFetch(env(over), deps({ fetch: mock.fetch, ledger: memLedger(), dev: o.dev === true }), hits);
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set('origin', ORIGIN);
    const res = await door(input, { ...init, headers });
    if (!o.editHealth || !String(input).endsWith('/v1/health')) return res;
    return new Response(JSON.stringify(o.editHealth((await res.json()) as Record<string, unknown>)), { status: res.status });
  }) as typeof fetch;
  return { client: createTurnClient(DOOR, { fetch: f }), hits, mock };
}

const noticeOf = (s: { ui: { components: unknown[] } }) => s.ui.components[0] as { kind: string; code: string; text: string };
const agentOf = async (b: Backend) => (await b.health()).agent;

function tabFixture(initial: TabState = { s: 'off' }, fixed?: (ref: FixedRef, params: JsonObject) => Promise<RunResult>) {
  let current = initial;
  const listeners = new Set<(s: TabState) => void>();
  const tab = {
    dataset: 'demo', state: () => current,
    subscribe(fn: (s: TabState) => void) { listeners.add(fn); return () => listeners.delete(fn); },
    ...(fixed ? { fixed } : {}),
  } as unknown as TabRuntime;
  return {
    tab, listeners,
    set(state: TabState) { current = state; for (const fn of [...listeners]) fn(state); },
  };
}

const READY_TAB = {
  s: 'ready', store: {
    dataset: 'demo', mode: 'ro_cached', key: null, relate: '1.0.1', manifest_sha256: '11bdf577c7fc8ac941c0e0f35599ab07155457809ddc2ed03b49bd7e8c2c00ee',
    counts: { nodes: { Company: 6, Entity: 1, Person: 3 }, rels: { CONTROLS: 8, MAYBE_SAME: 0, OFFICER_OF: 0 } },
  }, ms: { wasm: 1, fetch: null, build: null, open: 1, total: 2 },
} as Extract<TabState, { s: 'ready' }>;

describe('health(): the truth table (design sec 9 S4)', () => {
  it('worker ok: an open, current door with a key and budget, and a Relate engine: hosted; the rest of Health is the base door\'s', async () => {
    const base = createFixtureBackend();
    const b = hosted(realDoor().client, { base, engine: async () => tabEngine(), allowPageTools: false });
    expect(await b.health()).toEqual({ ...(await base.health()), agent: 'hosted' });
  });

  it('closed, no key, budget exhausted, a hash mismatch, unreachable: replay_only (the With AI tab keeps its worked examples)', async () => {
    const cases: [string, DoorClient][] = [
      ['closed', realDoor({ LIVE: 'off' }).client],
      ['closed outside the window', realDoor({ LIVE_UNTIL: '2026-11-21' }).client],
      ['no_key', realDoor({ ANTHROPIC_API_KEY: undefined }).client],
      ['budget exhausted', realDoor({ DAILY_BUDGET_MICRO: '0' }).client],
      ['hash mismatch (prompt)', realDoor({}, { editHealth: (h) => ({ ...h, prompt_version: 'ffffffffffffffff' }) }).client],
      ['hash mismatch (tools)', realDoor({}, { editHealth: (h) => ({ ...h, tool_schema: '0000000000000000' }) }).client],
      ['unreachable', createTurnClient(DOOR, { fetch: (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch })],
      ['no answer in time', createTurnClient(DOOR, { fetch: ((_i: unknown, init?: RequestInit) => new Promise((_, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))))) as typeof fetch, healthTimeoutMs: 30 })],
    ];
    for (const [what, client] of cases) {
      expect([what, await agentOf(hosted(client, { engine: async () => tabEngine(), allowPageTools: false }))]).toEqual([what, 'replay_only']);
    }
  });

  it('the page engine in a production build (no page tools): replay_only on an ok door; on the dev server with the flag: hosted', async () => {
    expect(await agentOf(hosted(realDoor().client, { engine: async () => pageEngine(), allowPageTools: false }))).toBe('replay_only');
    expect(await agentOf(hosted(realDoor().client, { engine: async () => pageEngine(), allowPageTools: true }))).toBe('hosted');
  });

  it('a local door with its own key (health key "own", make ai-dev): byok (design sec 7)', async () => {
    expect(await agentOf(hosted(realDoor({}, { dev: true }).client, { engine: async () => tabEngine() }))).toBe('byok');
  });

  it('read once per page: one GET /v1/health and one engine however often health() is asked; each answer is a fresh copy', async () => {
    const door = realDoor();
    const engine = vi.fn(async () => pageEngine());
    const b = hosted(door.client, { engine });
    const [a, c] = await Promise.all([b.health(), b.health()]);
    (a as { agent: string }).agent = 'byok';
    a.store.counts['Company'] = -1;
    const d = await b.health();
    expect([c.agent, d.agent, d.store.counts['Company']]).toEqual(['hosted', 'hosted', 6]);
    expect(door.hits.filter((h) => h.path === '/v1/health')).toHaveLength(1);
    expect(engine).toHaveBeenCalledTimes(1);
  });

  it('never a throw: a client whose health throws, an engine that fails or has no graph: replay_only', async () => {
    const throwing = Object.assign(fake(OPEN), { health: async () => { throw new Error('boom'); } }) as unknown as DoorClient;
    expect(await agentOf(hosted(throwing))).toBe('replay_only');
    expect(await agentOf(hosted(fake(OPEN), { engine: async () => { throw new Error('no graph'); } }))).toBe('replay_only');
    expect(await agentOf(hosted(fake(OPEN), { engine: async () => null }))).toBe('replay_only');
  });

  it('the wiring main.tsx loads (hostedDoor): GET {url}/v1/health with the page\'s fetch; on the page engine without the dev flag it stays replay_only', async () => {
    const real = doorFetch(env(), deps({ ledger: memLedger() }));
    const seen: string[] = [];
    vi.stubGlobal('fetch', (async (input: RequestInfo | URL, init?: RequestInit) => { seen.push(String(input)); return real(input, init); }) as typeof fetch);
    try {
      const b = hostedDoor(createFixtureBackend(), 'https://door.test/');
      expect(await agentOf(b)).toBe('replay_only');
      expect(seen).toEqual(['https://door.test/v1/health']);
      expect(typeof b.subscribe).toBe('function');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('B2 hosted pin (RELATE-DESIGN sec 4.3)', () => {
  it('(a) production page engine stays replay_only', async () => {
    const client = fake(OPEN, ANSWERS());
    const b = hosted(client, { engine: async () => pageEngine(), allowPageTools: false });
    expect(await agentOf(b)).toBe('replay_only');
    await b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
    expect(client.requests).toEqual([]);
  });

  it('(b) a starting tab may be claimed, but no turn is sent until it is ready and the question pins its Relate engine', async () => {
    const t = tabFixture({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
    const client = fake(OPEN, ANSWERS());
    let engines = 0;
    const b = hosted(client, { tab: () => t.tab, autoStartAllowed: true, engine: async () => { engines++; return tabEngine(); }, allowPageTools: false });
    expect(await agentOf(b)).toBe('hosted');
    const pending = b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(client.requests).toEqual([]);
    t.set(READY_TAB);
    const step = await pending;
    expect(client.requests).toHaveLength(2);
    expect((step.ui.components[0] as { measure_text: string }).measure_text).toBe(RELATE_LINE);
    expect(engines).toBe(1);
  });

  it('keeps the loading-time question while the cold store reports progress', async () => {
    vi.useFakeTimers();
    try {
      const t = tabFixture({ s: 'loading', phase: 'nodes', done: 0, total: 2 });
      const client = fake(OPEN, ANSWERS());
      const b = hosted(client, { tab: () => t.tab, engine: async (tab) => tab ? tabEngine() : pageEngine(), allowPageTools: false });
      const pending = b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
      await vi.advanceTimersByTimeAsync(TAB_SETTLE_MS - 1);
      t.set({ s: 'loading', phase: 'nodes', done: 1, total: 2 });
      await vi.advanceTimersByTimeAsync(TAB_SETTLE_MS - 1);
      expect(client.requests).toHaveLength(0);
      t.set(READY_TAB);
      const step = await pending;
      expect(step.ui.components[0]?.kind).toBe('answer');
      expect(client.requests).toHaveLength(2);
      expect(t.listeners.size).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('(c) a tab failure while waiting returns relate_down without a door turn', async () => {
    const t = tabFixture({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
    const client = fake(OPEN, ANSWERS());
    const b = hosted(client, { tab: () => t.tab, autoStartAllowed: true, engine: async () => tabEngine(), allowPageTools: false });
    const pending = b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    t.set({ s: 'failed', code: 'unsupported' });
    expect(noticeOf(await pending)).toMatchObject({ code: 'relate_down', text: noticeText('relate_down') });
    expect(client.requests).toEqual([]);
  });

  it('(d) becoming ready after the first health read notifies subscribers and enables the hosted agent', async () => {
    const t = tabFixture({ s: 'off' });
    const b = hosted(fake(OPEN), { tab: () => t.tab, autoStartAllowed: true, engine: async () => tabEngine(), allowPageTools: false });
    const updates: Health[] = [];
    b.subscribe!((h) => updates.push(h));
    expect(await agentOf(b)).toBe('hosted');
    t.set(READY_TAB);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updates.at(-1)?.agent).toBe('hosted');
    expect(await agentOf(b)).toBe('hosted');
  });

  it('(e) a tab failing after readiness drops to replay_only and reports relate_down', async () => {
    const t = tabFixture(READY_TAB);
    const b = hosted(fake(OPEN, ANSWERS()), { tab: () => t.tab, autoStartAllowed: true, engine: async () => tabEngine(), allowPageTools: false });
    expect(await agentOf(b)).toBe('hosted');
    const updates: Health[] = [];
    b.subscribe!((h) => updates.push(h));
    t.set({ s: 'failed', code: 'trap' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updates.at(-1)?.agent).toBe('replay_only');
    expect(noticeOf(await b.explore({ text: 'Who owns Quill Ltd?' })).code).toBe('relate_down');
  });

  // (f), B2 FIX-1 SHOULD-4: the REAL tab engine over the fixture tab (its `fixed` stubbed), restarted in the middle of a question.
  const SHA = READY_TAB.store.manifest_sha256;
  const ownersRows = (): JsonObject[] => {
    const e = FIXTURE.edges.find((x) => x.type === 'CONTROLS' && x.dst === 'c:ZZ000501')!;
    return [{ nodes: [e.src, 'c:ZZ000501'], edges: [e.id] }];
  };
  const ran = (rows: JsonObject[], params: JsonObject): RunResult =>
    ({ columns: Object.keys(rows[0] ?? {}), rows, truncated: false, ms: 3, wall_ms: 9, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_cached', text: 'x', params });
  const twoCalls = () => fake(OPEN, [
    ok([use('tu_1', 'cycles_of', { id: 'c:ZZ000511' }), use('tu_2', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 300, 's1'),
    ok([text(ANSWER_TEXT)], 'end_turn', 650, 's2'),
  ]);
  const measureOf = (step: { ui: { components: unknown[] } }) => (step.ui.components[0] as { measure_text: string | null }).measure_text;

  it('(f1) one real tab engine for the whole question; the tab restarts and one call fails: that call is the tool error `failed`, the next waits for Relate and Relate answers it', async () => {
    const calls: string[] = [];
    let builds = 0;
    const t: ReturnType<typeof tabFixture> = tabFixture(READY_TAB, async (ref, params) => {
      calls.push(ref.id);
      if (calls.length === 1) {
        t.set({ s: 'restarting', reason: 'crash' });
        setTimeout(() => t.set(READY_TAB), 0);
        throw new RelateTabError('trap', null, 'x');
      }
      return ran(ref.source === 'template' ? ownersRows() : [], params);
    });
    const client = twoCalls();
    const b = hosted(client, { tab: () => t.tab, autoStartAllowed: true, allowPageTools: false, engine: async () => { builds++; return createTabEngine(t.tab, FIXTURE, { sha: SHA, page: pageEngine() }); } });
    const step = await b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
    // the question's own calls come first and are exactly these; after the answer the page reads the fixed reads of the paragraph that opens it (OWNER-1068: the company's view, its owners, the flag ranking)
    expect(calls.slice(0, 4)).toEqual(['loops', 'owners', 'graph_nodes', 'graph_links']);
    expect(calls.slice(4)).toEqual(expect.arrayContaining(['company_profile', 'insight_chains']));
    expect([builds, client.requests.length]).toEqual([1, 2]);
    expect(JSON.stringify(client.requests[1]!.messages)).toContain(RESULT_TEXT.failed);
    expect(measureOf(step)).toBe(RELATE_LINE);   // the failed call is no result; the one that ran was Relate's
  });

  it('(f2) one real tab engine; the tab restarts and Relate does not come back in time: that call is the page\'s, so the answer carries no Relate line', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      let builds = 0;
      const t: ReturnType<typeof tabFixture> = tabFixture(READY_TAB, async (ref, params) => {
        calls++;
        t.set({ s: 'restarting', reason: 'crash' });
        return ran(ownersRows(), params);
      });
      const client = fake(OPEN, [
        ok([use('tu_1', 'owners_of', { id: 'c:ZZ000501' }), use('tu_2', 'cycles_of', { id: 'c:ZZ000511' })], 'tool_use', 300, 's1'),
        ok([text(ANSWER_TEXT)], 'end_turn', 650, 's2'),
      ]);
      const b = hosted(client, { tab: () => t.tab, autoStartAllowed: true, allowPageTools: false, engine: async () => { builds++; return createTabEngine(t.tab, FIXTURE, { sha: SHA, page: pageEngine() }); } });
      const pending = b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
      await vi.advanceTimersByTimeAsync(TAB_WAIT_MS);
      const step = await pending;
      expect([builds, calls, client.requests.length]).toEqual([1, 1, 2]);
      expect(measureOf(step)).toBeNull();   // the page ran it: no Relate line (owner #1046)
    } finally {
      vi.useRealTimers();
    }
  });

  it('(g) B2 FIX-1 SHOULD-2: the ten-second wait runs out in a production build: its own soft line, never "switched off"; no turn; health still hosted; the next question after ready is answered', async () => {
    vi.useFakeTimers();
    try {
      const t = tabFixture({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
      const client = fake(OPEN, ANSWERS());
      const b = hosted(client, { tab: () => t.tab, autoStartAllowed: true, engine: async (tab) => (tab ? tabEngine() : pageEngine()), allowPageTools: false });
      expect(await agentOf(b)).toBe('hosted');
      const pending = b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
      await vi.advanceTimersByTimeAsync(TAB_SETTLE_MS - 1);
      t.set({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
      await vi.advanceTimersByTimeAsync(1);
      const n = noticeOf(await pending);
      expect(n).toEqual({ ...n, kind: 'notice', code: 'tab_not_ready', text: 'Relate is still loading in this tab. Ask again in a few seconds.' });
      expect(n.text).not.toMatch(/switched off/i);
      expect(client.requests).toEqual([]);
      expect(await agentOf(b)).toBe('hosted');
      expect(t.listeners.size).toBe(1);   // only the health watcher is left: the wait took its listener off
      t.set(READY_TAB);
      const next = await b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
      expect(next.ui.components[0]).toMatchObject({ kind: 'answer', text: ANSWER_TEXT });
    } finally {
      vi.useRealTimers();
    }
  });

  it('(d2) B2 FIX-1 SHOULD-5: a visitor who starts Relate by hand (auto-start off): replay_only while off and while loading, hosted when ready, and subscribers are told', async () => {
    const t = tabFixture({ s: 'off' });
    const b = hosted(fake(OPEN), { tab: () => t.tab, autoStartAllowed: false, engine: async () => tabEngine(), allowPageTools: false });
    const updates: Health[] = [];
    b.subscribe!((h) => updates.push(h));
    expect(await agentOf(b)).toBe('replay_only');
    t.set({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updates.at(-1)?.agent).toBe('replay_only');
    expect(await agentOf(b)).toBe('replay_only');
    t.set(READY_TAB);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updates.at(-1)?.agent).toBe('hosted');
    expect(await agentOf(b)).toBe('hosted');
  });

  it('(h) B2 FIX-1 SHOULD-5: a tab that is off with auto-start not allowed is not waited on: the question ends at once, no door turn, and it never reads as a slow start', async () => {
    vi.useFakeTimers();
    try {
      const t = tabFixture({ s: 'off' });
      const client = fake(OPEN, ANSWERS());
      const b = hosted(client, { tab: () => t.tab, autoStartAllowed: false, engine: async (tab) => (tab ? tabEngine() : pageEngine()), allowPageTools: false });
      let settled = false;
      const pending = b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' }).then((step) => { settled = true; return step; });
      await vi.advanceTimersByTimeAsync(0);   // no ten seconds pass
      expect(settled).toBe(true);
      expect(noticeOf(await pending).code).not.toBe('tab_not_ready');
      expect(client.requests).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('(i) B2 FIX-1 SHOULD-5: health claims hosted only for the page\'s own snapshot: a ready tab on another store sha, or another dataset, is replay_only', async () => {
    for (const store of [{ ...READY_TAB.store, manifest_sha256: 'b'.repeat(64) }, { ...READY_TAB.store, dataset: 'uk' }]) {
      const t = tabFixture({ ...READY_TAB, store } as TabState);
      expect(await agentOf(hosted(fake(OPEN), { tab: () => t.tab, autoStartAllowed: true, engine: async () => tabEngine(), allowPageTools: false }))).toBe('replay_only');
    }
    const t = tabFixture(READY_TAB);
    expect(await agentOf(hosted(fake(OPEN), { tab: () => t.tab, autoStartAllowed: true, engine: async () => tabEngine(), allowPageTools: false }))).toBe('hosted');
  });

  it('(j) B2 FIX-1 SHOULD-5: a starting tab is claimed hosted only when auto-start is allowed here (a function is read each time)', async () => {
    for (const state of [{ s: 'off' }, { s: 'loading', phase: 'wasm', done: 0, total: 1 }, { s: 'restarting', reason: 'crash' }] as TabState[]) {
      const t = tabFixture(state);
      let allowed = false;
      const b = hosted(fake(OPEN), { tab: () => t.tab, autoStartAllowed: () => allowed, engine: async () => tabEngine(), allowPageTools: false });
      expect([state.s, await agentOf(b)]).toEqual([state.s, 'replay_only']);
      allowed = true;
      expect([state.s, await agentOf(b)]).toEqual([state.s, 'hosted']);
    }
  });

  it('the S5-GATE policy and reviewed bundle script match their pinned versions', () => {
    const files = ['src/agent/policy.ts', 'src/agent/policy.test.ts', 'src/agent/hostedGate.test.ts', 'scripts/check-bundle.mjs'];
    const expected = [
      '9730a810f8b6137a367fed9747d6a817f9127aeeb4a63b780355f5081db5eda3',
      '980f59a5697dee036b8318cfe964f9956215b86086b76bc9c4b374669c0a705d',
      'd020500f47f6a6fd58fdaf5dd8c210586e2cedb69fcd7bc9dfd7fe9ad3f16ac8',
      // check-bundle.mjs: R1 S6 (useHomeRun.ts alone may reach Relate through the index), AI-KEY-954 (owner #954, #955: check 7 lets the one byok chunk
      // name the Anthropic host and x-api-key and shows its tool rule off; check 8, the hosted build, is unchanged; SECURITY-AI-KEY-954: every HTML page of
      // the build counts as an entry) and TESTS-LOAD-PORT-1203 (--no-compression, default unchanged). Re-pinned to the merged file in TRAIN-B-INTEGRATE-1203.
      // OWNER-974-LOGO (owner #995): the brand half lets the one Neo4j logo file through by name and bytes (assets/neo4j-logo-<hash>.svg); no other rule changed.
      // PAGES-1095: --pages (check 7 plus: no byok chunk, no Anthropic host or x-api-key in any file); default and --hosted unchanged.
      '65f46eacb158ebfb69e6d20b8f062573fe03adc4dbfb1a000ccf33332e24ba39',
    ];
    expect(files.map((f) => createHash('sha256').update(readFileSync(new URL(`../../${f}`, import.meta.url))).digest('hex'))).toEqual(expected);
  });
});

describe('explore(): a live question', () => {
  it('runs the loop on the engine through the client and answers with the answer step: the answer card, the Without AI card, one Cypher block, no envelopes', async () => {
    const client = fake(OPEN, ANSWERS());
    const step = await hosted(client).explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
    expect(step.envelopes).toEqual([]);
    expect(step.ui.components.map((c) => c.kind)).toEqual(['answer', 'table', 'cypher_block']);
    expect(step.ui.components[0]).toMatchObject({ kind: 'answer', text: ANSWER_TEXT, claims: [] });
    expect(client.requests.map((r) => r.messages.length)).toEqual([1, 3]);
    expect(client.requests[0]!.messages[0]).toEqual({ role: 'user', content: [{ type: 'text', text: 'who controls brindle mill foods ltd?' }] });
  });

  it('end to end over the real door handler and the mock Anthropic: tool then answer, the owners card drawn from the page graph', async () => {
    const door = realDoor({}, { play: 'tool-then-answer' });
    const step = await hosted(door.client, { engine: async () => tabEngine() }).explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
    expect(step.ui.components.map((c) => c.kind)).toEqual(['answer', 'table', 'cypher_block']);
    expect(step.ui.components[0]).toMatchObject({ text: MOCK_ANSWER });
    expect(door.hits.map((h) => `${h.method} ${h.path}`)).toEqual(['GET /v1/health', 'POST /v1/agent/turn', 'POST /v1/agent/turn']);
    expect(door.mock.calls).toHaveLength(2);
  });

  it('typed Cypher and a card\'s command are never sent to the door: their notices, no request, the session unchanged', async () => {
    const client = fake(OPEN, ANSWERS());
    const b = hosted(client);
    const told = vi.fn();
    b.subscribe!(told);
    const cy = await b.explore({ command: { op: 'cypher', statement: 'MATCH (n) RETURN n', why: 'typed by you' } });
    expect(noticeOf(cy)).toMatchObject({ kind: 'notice', code: 'cypher', text: noticeText('cypher') });
    const cmd = await b.explore({ command: { op: 'focus', id: 'c:ZZ000501' } });
    expect(noticeOf(cmd)).toMatchObject({ kind: 'notice', code: 'command', text: noticeText('command') });
    expect(client.requests).toEqual([]);
    expect([told.mock.calls.length, await agentOf(b)]).toEqual([0, 'hosted']);
  });

  it('while the door is not offered nothing is sent: the notice says why (switched off, out of date, unreachable, budget)', async () => {
    const cases: [DoorReading, AgentErrorCode][] = [
      [{ ok: false, code: 'closed' }, 'closed'], [{ ok: false, code: 'no_key' }, 'no_key'], [{ ok: false, code: 'key_bad' }, 'upstream_auth'],
      [{ ok: false, code: 'door_locked' }, 'closed'], [{ ok: false, code: 'budget_exhausted' }, 'budget_exhausted'],
      [{ ok: false, code: 'stale_client' }, 'stale_client'], [{ ok: false, code: 'unreachable' }, 'unreachable'], [{ ok: false, code: 'bad_response' }, 'bad_response'],
    ];
    for (const [reading, code] of cases) {
      const client = fake(reading, ANSWERS());
      const step = await hosted(client).explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
      expect([reading, noticeOf(step).text]).toEqual([reading, noticeText(code)]);
      expect(client.requests).toEqual([]);
    }
    const blocked = fake(OPEN, ANSWERS());                               // O1: an ok door, the page engine, no page tools
    expect(noticeOf(await hosted(blocked, { engine: async () => pageEngine(), allowPageTools: false }).explore({ text: 'Who controls Brindle Mill Foods Ltd?' })).text).toBe(noticeText('closed'));
    expect(blocked.requests).toEqual([]);
  });
});

describe('explore(): failures (design sec 4)', () => {
  it('every code a turn can end on gives its notice; a hard one drops the session to replay_only and tells each subscriber once; a soft one does not', async () => {
    for (const code of [...DOOR_CODES, 'unreachable', 'bad_response'] as AgentErrorCode[]) {
      const b = hosted(fake(OPEN, [{ ok: false, code }]));
      const told: Health[] = [];
      b.subscribe!((h) => told.push(h));
      expect(await agentOf(b)).toBe('hosted');
      const step = await b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
      expect([code, noticeOf(step).code, noticeOf(step).text]).toEqual([code, code, noticeText(code)]);
      const hard = HARD_CODES.has(code);
      expect([code, told.map((h) => h.agent), await agentOf(b)]).toEqual([code, hard ? ['replay_only'] : [], hard ? 'replay_only' : 'hosted']);
    }
  });

  it('the loop\'s own ends are soft notices: no_answer (blank text, a cut at max_tokens), turn_limit, bad_question (over 300 characters)', async () => {
    const cases: [string, TurnReply[], string][] = [
      ['no_answer', [ok([text('  ')], 'end_turn', 10, 's')], 'Who controls Brindle Mill Foods Ltd?'],
      ['no_answer', [ok([text('Hollow'), use('tu', 'owners_of', { id: 'c:ZZ000501' })], 'max_tokens', 10, 's')], 'Who controls Brindle Mill Foods Ltd?'],
      ['turn_limit', [ok([use('tu', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 10, 's')], 'Who controls Brindle Mill Foods Ltd?'],
      ['bad_question', ANSWERS(), 'x'.repeat(301)],
    ];
    for (const [code, script, q] of cases) {
      const b = hosted(fake(OPEN, script));
      const told = vi.fn();
      b.subscribe!(told);
      expect([code, noticeOf(await b.explore({ text: q })).text]).toEqual([code, noticeText(code as AgentErrorCode)]);
      expect([told.mock.calls.length, await agentOf(b)]).toEqual([0, 'hosted']);
    }
  });

  it('429 is always soft (AI-T1): the busy line, the AI stays offered, a cooldown of the door\'s retry-after, and each question is a request of its own', async () => {
    const client = fake(OPEN, [{ ok: false, code: 'rate_limited', retryAfter: 7 }]);
    const b = hosted(client);
    const told: Health[] = [];
    b.subscribe!((h) => told.push(h));
    for (let i = 1; i <= 3; i++) {
      const step = await b.explore({ text: 'Who owns Quill Ltd?' });
      expect(noticeOf(step).text).toBe(noticeText('rate_limited'));
      expect(step.cooldown).toBe(7);
      expect([told.length, await agentOf(b), client.requests.length]).toEqual([0, 'hosted', i]);
    }
  });

  it('429 cooldown: the door\'s retry-after, 60 s when it gives none, at most 120 s (AI-T1)', async () => {
    const cases: [string, TurnReply, number][] = [
      ['given', { ok: false, code: 'rate_limited', retryAfter: 30 }, 30],
      ['absent', { ok: false, code: 'rate_limited' }, 60],
      ['zero', { ok: false, code: 'rate_limited', retryAfter: 0 }, 1],
      ['at the cap', { ok: false, code: 'rate_limited', retryAfter: 120 }, 120],
      ['over the cap', { ok: false, code: 'rate_limited', retryAfter: 3600 }, 120],
    ];
    for (const [what, reply, secs] of cases) {
      expect([what, (await hosted(fake(OPEN, [reply])).explore({ text: 'Who owns Quill Ltd?' })).cooldown]).toEqual([what, secs]);
    }
  });

  it('only a 429 carries a cooldown: a hard code, a soft one and an answer carry none (AI-T1)', async () => {
    for (const code of ['daily_cap', 'upstream_auth', 'budget_exhausted', 'closed', 'upstream_timeout', 'upstream_error'] as AgentErrorCode[]) {
      const step = await hosted(fake(OPEN, [{ ok: false, code, retryAfter: 9 }])).explore({ text: 'Who owns Quill Ltd?' });
      expect([code, step.cooldown]).toEqual([code, undefined]);
    }
    expect((await hosted(fake(OPEN, ANSWERS())).explore({ text: 'Who controls Brindle Mill Foods Ltd?' })).cooldown).toBeUndefined();
  });

  it('after a hard failure no question reaches the door again in this page session: explore gives that notice with no request', async () => {
    const client = fake(OPEN, [{ ok: false, code: 'daily_cap', retryAfter: 600 }, ...ANSWERS()]);
    const b = hosted(client);
    await b.explore({ text: 'Who owns Quill Ltd?' });
    const again = await b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
    expect(noticeOf(again)).toMatchObject({ code: 'daily_cap', text: noticeText('daily_cap') });
    expect(client.requests).toHaveLength(1);
  });

  it('subscribe hands back its off switch; a turn client or an engine that throws mid-question is a notice, never a throw', async () => {
    const b = hosted(fake(OPEN, [{ ok: false, code: 'closed' }]));
    const told = vi.fn();
    b.subscribe!(told)();
    await b.explore({ text: 'Who owns Quill Ltd?' });
    expect([told.mock.calls.length, await agentOf(b)]).toEqual([0, 'replay_only']);
    const throwing = Object.assign(fake(OPEN), { turn: async () => { throw new Error('boom'); } }) as unknown as DoorClient;
    expect(noticeOf(await hosted(throwing).explore({ text: 'Who owns Quill Ltd?' })).text).toBe(noticeText('unreachable'));
    let calls = 0;
    const flaky = async () => { calls += 1; if (calls > 1) throw new Error('graph gone'); return tabEngine(); };
    const step = await hosted(fake(OPEN, ANSWERS()), { engine: flaky }).explore({ text: 'Who owns Quill Ltd?' });
    expect(step.ui.components.map((c) => c.kind)).toEqual(['answer', 'table', 'cypher_block']);   // the engine is built once per page
    const broken = { ...createFixtureBackend(), health: async () => { throw new Error('base door down'); } } as Backend;
    const b2 = hosted(fake(OPEN, ANSWERS()), { base: broken });
    await expect(b2.health()).rejects.toThrow();                           // the page treats a failed Health as none (demo.tsx)
    expect(noticeOf(await b2.explore({ text: 'Who owns Quill Ltd?' })).code).toBe('upstream_error');
  });
});

// OWNER-1065 A (owner #1065: "What does Bruno O. hold?" stalled with no result, then "the AI cannot be reached"): two things the notice said that were not true, and one wait that had no end.
describe('OWNER-1065 A: a failure says what happened', () => {
  const noticeFor = async (turn: () => Promise<Response>) => {
    const client = fake(OPEN);
    client.turn = createTurnClient('http://door.test', { fetch: (async () => turn()) as unknown as typeof fetch }).turn;
    const b = hosted(client);
    const n = noticeOf(await b.explore({ text: 'What does Bruno O. hold?' }));
    return { n, agent: await agentOf(b) };
  };

  it('a door that answered with a body the page cannot read is "could not read", not "cannot be reached": a page of html, JSON that is not a turn, a 502 page, a code the page does not know', async () => {
    const bodies: [number, string][] = [[200, '<html>hello</html>'], [200, '{"ok":true}'], [502, '<html>bad gateway</html>'], [503, '{"error":{"code":"nope","message":"x"}}']];
    for (const [status, body] of bodies) {
      const { n, agent } = await noticeFor(async () => new Response(body, { status }));
      expect([status, n.code], body).toEqual([status, 'bad_response']);
      expect(n.text, body).toMatch(/could not read/);
      expect(n.text, body).not.toMatch(/cannot be reached/);
      expect([status, agent], body).toEqual([status, 'hosted']);   // REVIEW-1205-G O1: the door answered, so the AI stays offered (soft)
    }
  });

  it('a door that gave no answer at all (the connection failed) is still "cannot be reached", and that is true', async () => {
    const { n } = await noticeFor(async () => { throw new TypeError('network down'); });
    expect([n.code, n.text]).toEqual(['unreachable', noticeText('unreachable')]);
    expect(n.text).toMatch(/cannot be reached/);
  });
});

describe('OWNER-1065 A: a question ends on its own', () => {
  const ASK = 'What does Bruno O. hold?';
  const TOOK_TOO_LONG = 'That took too long. Try again, or use Trace.';

  it('a turn that never answers: at the question deadline the notice is "took too long" (soft), the turn is told to stop, and the AI stays offered', async () => {
    vi.useFakeTimers();
    try {
      const client = fake(OPEN);
      let seen: AbortSignal | undefined;
      client.turn = (_req, signal) => { seen = signal; return new Promise<TurnReply>(() => {}); };   // not even an abort ends it: the worst case
      const b = hosted(client);
      expect(await agentOf(b)).toBe('hosted');
      let settled = false;
      const pending = b.explore({ text: ASK });
      void pending.then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(QUESTION_DEADLINE_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const n = noticeOf(await pending);
      expect([n.code, n.text]).toEqual(['upstream_timeout', TOOK_TOO_LONG]);
      expect(seen?.aborted).toBe(true);
      expect(await agentOf(b)).toBe('hosted');
    } finally { vi.useRealTimers(); }
  });

  it('a wait before the first turn (the first-question proof that never comes) ends the same way, and no turn was sent', async () => {
    vi.useFakeTimers();
    try {
      const client = fake(OPEN, ANSWERS());
      const b = hosted(client, { firstProof: () => new Promise<string | null>(() => {}) });
      const pending = b.explore({ text: ASK });
      await vi.advanceTimersByTimeAsync(QUESTION_DEADLINE_MS);
      const n = noticeOf(await pending);
      expect([n.code, n.text]).toEqual(['upstream_timeout', TOOK_TOO_LONG]);
      expect(client.requests).toEqual([]);
      expect(await agentOf(b)).toBe('hosted');
    } finally { vi.useRealTimers(); }
  });

  it('a turn that comes back late with a hard failure after the deadline does not take the AI away: the visitor was already told it took too long', async () => {
    vi.useFakeTimers();
    try {
      const client = fake(OPEN);
      let late!: (r: TurnReply) => void;
      client.turn = () => new Promise<TurnReply>((resolve) => { late = resolve; });
      const b = hosted(client);
      const pending = b.explore({ text: ASK });
      await vi.advanceTimersByTimeAsync(QUESTION_DEADLINE_MS);
      expect(noticeOf(await pending).code).toBe('upstream_timeout');
      late({ ok: false, code: 'unreachable' });
      await vi.advanceTimersByTimeAsync(10);
      expect(await agentOf(b)).toBe('hosted');
    } finally { vi.useRealTimers(); }
  });

  it('a question that answers in time is untouched by the deadline: its answer, and no timer left running', async () => {
    vi.useFakeTimers();
    try {
      const b = hosted(fake(OPEN, ANSWERS()));
      const step = await b.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
      expect(step.ui.components[0]).toMatchObject({ kind: 'answer', text: ANSWER_TEXT });
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('the deadline is longer than one turn can take (30 s) and shorter than a minute and a half', () => {
    expect(QUESTION_DEADLINE_MS).toBeGreaterThan(30_000);
    expect(QUESTION_DEADLINE_MS).toBeLessThanOrEqual(90_000);
  });
});

it('Undo restores the previous recall context even if a cleared question answers late', async () => {
  const first = 'Who controls Brindle Mill Foods Ltd?';
  const late = 'Which companies control Brindle Mill Foods Ltd?';
  const client = fake(OPEN, [
    ...ANSWERS(), ...ANSWERS(),
    ok([use('recall', 'recall_previous', {})], 'tool_use', 300, 's3'),
    ok([text(ANSWER_TEXT)], 'end_turn', 650, 's4'),
  ]);
  const send = client.turn.bind(client);
  let reached!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { reached = resolve; });
  const held = new Promise<void>((resolve) => { release = resolve; });
  client.turn = async (req, signal) => {
    const reply = await send(req, signal);
    if (client.requests.length === 4) { reached(); await held; }
    return reply;
  };
  const b = hosted(client);
  await b.explore({ text: first });
  const pending = b.explore({ text: late });
  await waiting;
  const undo = b.resetChat!();
  undo();
  release();
  await pending;
  await b.explore({ text: 'What did you find earlier?' });
  expect(JSON.stringify(client.requests.at(-1)?.messages)).toContain(`The earlier question was: ${first.toLowerCase()}`);
});

describe('the rest is the base door\'s', () => {
  it('graph, tool, ask, replays, replay and tryAsking delegate to the base, unchanged', async () => {
    const base = createFixtureBackend();
    const b = hosted(fake(OPEN), { base });
    expect(await b.graph()).toEqual(await base.graph());
    expect(await b.tool('owners_of', { id: 'c:ZZ000501' })).toEqual(await base.tool('owners_of', { id: 'c:ZZ000501' }));
    expect(await b.ask('Who controls Brindle Mill Foods Ltd?')).toEqual(await base.ask('Who controls Brindle Mill Foods Ltd?'));
    expect(await b.replays()).toEqual(await base.replays());
    expect(await b.replay('fixture-owners-1')).toEqual(await base.replay('fixture-owners-1'));
    expect(await b.tryAsking()).toEqual(await base.tryAsking());
  });
});

describe('first-question verification', () => {
  it('does not post until a proof is available, allows a retry, and sends it only on the first turn', async () => {
    const client = fake(OPEN, ANSWERS());
    const firstProof = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('synthetic-proof');
    const b = hosted(client, { firstProof });
    expect(noticeOf(await b.explore({ text: 'count the nodes' }))).toMatchObject({ code: 'verification_failed', text: 'Verification failed. Ask again to retry.' });
    expect(client.requests).toHaveLength(0);
    expect(await agentOf(b)).toBe('hosted');
    await b.explore({ text: 'count the nodes' });
    expect(client.requests.map((r) => r.human)).toEqual(['synthetic-proof', null]);
    expect(firstProof).toHaveBeenCalledTimes(2);
  });

  it.each([{ ok: true, key: 'own' }, { ok: false, code: 'no_key' }, { ok: false, code: 'unreachable' }] as const)(
    'skips the widget for %j', async (reading) => {
      const client = fake(reading, ANSWERS());
      const firstProof = vi.fn();
      await hosted(client, { firstProof }).explore({ text: 'count the nodes' });
      expect(firstProof).not.toHaveBeenCalled();
      expect(client.requests.map((r) => r.human)).toEqual(reading.ok ? [null, null] : []);
    });
});
