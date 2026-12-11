// STEP3 S3 in-process e2e (design sec 9 S3, sec 4): the tab's loop (runQuestion over a fixture engine) through the
// runner's small HTTP TurnClient (ask.ts askQuestion, turnClient.ts), into the real door handler (worker/src/index.ts handle), out to the
// in-process mock Anthropic (mock-anthropic.ts). One test per Worker-side row of design sec 4 (row 1, a build with no VITE_AGENT_URL, is
// S4's). Each asserts the end code, hard or soft, the spent_micro the runner's line reports, what the door charged, how many door
// requests and upstream calls were made, and that no answer text follows an error. No key, no network: the door runs in this process.
import { describe, expect, it, vi } from 'vitest';
import { ALLOWANCE, type Message } from '../src/agent/contract';
import { createTurnClient } from '../src/agent/client';
import { normalizeQuestion } from '../src/agent/question';
import { fixtureRelateEngine } from '../src/agent/testkit';
import { createHostedBackend } from '../src/backend/hosted';
import { createFixtureBackend } from '../src/backend/fixture';
import { askQuestion, jsonLine } from './ask';
import { DOOR, canaryHits, doorFetch, type DoorHit } from './e2ekit';
import { MOCK_ANSWER, MOCK_USAGE, SCENARIOS, message, mockFetch, startMock, type Play } from './mock-anthropic';
import { costMicro, worstCaseMicro } from './src/cost';
import { memLedger, type LedgerPort } from './src/ledger';
import { buildUpstream } from './src/upstream';
import { CANARIES, CANARY_KEY, CANARY_SALT, CANARY_SIG, deps, env } from './src/testkit';
import { GREETING, NOTICE, RELATE_LINE } from '../src/agent/strings';
import { devEnv, startDev } from './dev';
import { chromiumPath, runHostedTabQuestion } from './hostedTab';

const P = ALLOWANCE.price_micro_per_mtok;
const usageOf = (u: { input_tokens: number; output_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number }) =>
  ({ input_tokens: u.input_tokens, output_tokens: u.output_tokens, cache_write_tokens: u.cache_creation_input_tokens, cache_read_tokens: u.cache_read_input_tokens });
/** What the door charges for one mock 200 (MOCK_USAGE at the allowance prices). */
const PER_TURN = costMicro(usageOf(MOCK_USAGE), P);
const Q = 'Who controls Brindle Mill Foods Ltd?';
const Q2 = 'Who owns Quill Ltd?';

/** The door's reservation for a turn with these messages (index.ts: worstCaseMicro of the upstream body it builds): what a turn it may
 * have billed without knowing is charged. An oracle of its own here, not the runner's turnReserve. */
const reserveOf = (messages: Message[]): number =>
  worstCaseMicro(new TextEncoder().encode(JSON.stringify(buildUpstream(messages, { model: ALLOWANCE.model, maxTokens: ALLOWANCE.max_tokens }))).length, ALLOWANCE.max_tokens, P);
const firstTurn = (q: string): Message[] => [{ role: 'user', content: [{ type: 'text', text: normalizeQuestion(q) }] }];

type Over = Parameters<typeof env>[0];

/** One door (real handler, its own ledger) over one mock, and the runner asking it through the HTTP TurnClient. */
function rig(play: Play, over: Over = {}, ledger: LedgerPort = memLedger()) {
  const mock = mockFetch(play);
  const d = deps({ fetch: mock.fetch, ledger, dev: true });           // the local door's mode (dev.ts): the runner sends no Origin
  const e = env(over);
  const hits: DoorHit[] = [];
  const door = doorFetch(e, d, hits);
  const engine = fixtureRelateEngine();
  return {
    mock, d, hits, door,
    ask: (q = Q, wrap: (f: typeof fetch) => typeof fetch = (f) => f) => askQuestion(q, { engine, door: DOOR, fetch: wrap(door) }),
    health: async () => (await (await door(`${DOOR}/v1/health`)).json()) as Record<string, unknown>,
    spent: () => ('kv' in ledger ? ((ledger as ReturnType<typeof memLedger>).kv.dump().spent as number | undefined) ?? 0 : NaN),
    turnHits: () => hits.filter((h) => h.path === '/v1/agent/turn'),
  };
}
type Asked = Awaited<ReturnType<ReturnType<typeof rig>['ask']>>;

/** The failure as the runner reports it: the code and its hard flag, no answer text anywhere, and the door's spend as last reported. */
function expectFailed(r: Asked, code: string, hard: boolean, spent: number): void {
  expect(r.outcome).toMatchObject({ kind: 'failed', code, hard });
  expect('text' in r.outcome).toBe(false);
  expect(r.line).toMatchObject({ kind: 'question', answer: null, code, spent_micro: spent });
  expect(jsonLine(r.line)).not.toContain(MOCK_ANSWER);
}

/** A fetch wrapper that rewrites the JSON body of the n-th turn request (1-based): a stale or meddling tab, as bytes on the wire. */
const tamper = (n: number, fn: (b: Record<string, unknown>) => Record<string, unknown>) => (f: typeof fetch): typeof fetch => {
  let i = 0;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method !== 'POST') return f(input, init);
    i += 1;
    return f(input, i === n ? { ...init, body: JSON.stringify(fn(JSON.parse(String(init.body)) as Record<string, unknown>)) } : init);
  }) as typeof fetch;
};
const toolTurn = (n: number, usage: unknown = MOCK_USAGE) =>
  message([{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: `toolu_t_${n}`, name: 'owners_of', input: { id: 'c:ZZ000501' } }], 'tool_use', usage, n);

describe('answers through the whole path', () => {
  it('tool-then-answer: owners_of sends its rendered result, and the loop answers in 2 turns with the door\'s spend', async () => {
    const w = rig('tool-then-answer');
    const r = await w.ask();
    expect(r.outcome).toMatchObject({ kind: 'answered', text: MOCK_ANSWER, turns: 2, spent_micro: 2 * PER_TURN });
    expect(r.outcome.kind === 'answered' && r.outcome.tools.map((t) => [t.name, t.ok])).toEqual([['owners_of', true]]);
    expect(r.line).toEqual({ kind: 'question', question: Q, answer: MOCK_ANSWER, turns: 2, spent_micro: 2 * PER_TURN, unseen_micro: 0, ms: expect.any(Number), code: 'answered' });
    expect(Number.isSafeInteger(r.line.ms) && r.line.ms >= 0).toBe(true);
    expect([r.unseen, w.spent(), w.mock.calls.length, w.turnHits().length]).toEqual([0, 2 * PER_TURN, 2, 2]);
    const sent = (w.mock.calls[1]!.body as { messages: Message[] }).messages;
    expect(sent).toHaveLength(3);
    expect((sent[2]!.content[0] as { content: string }).content.startsWith('<untrusted_data tool="owners_of">\n')).toBe(true);
  });

  it('ai-mock hosted pin: a Relate-run result reaches the answer card with the browser-tab claim', async () => {
    const w = rig('tool-then-answer');
    const client = createTurnClient(DOOR, { fetch: w.door });
    const engine = fixtureRelateEngine();
    const b = createHostedBackend(createFixtureBackend(), { client, engine: async () => engine, allowPageTools: false });
    const step = await b.explore({ text: Q });
    expect(step.ui.components[0]).toMatchObject({ kind: 'answer', text: MOCK_ANSWER, measure_text: RELATE_LINE });
    expect([w.mock.calls.length, w.turnHits().length]).toEqual([2, 2]);
  });

  it('AI-T2: the owners_of result the model gets names the whole chain in order, each link with its band, and an answer built from it names the middle company', async () => {
    // A model that answers only from what it was sent: it reads the tool result off the wire and names Jane D.'s chain, top first.
    const fromWire = (n: number, body: Record<string, unknown>) => {
      if (n === 0) return toolTurn(0);
      const msgs = body.messages as Message[];
      const res = (msgs.at(-1)!.content[0] as { content: string }).content;
      const doc = JSON.parse(res.slice(res.indexOf('\n') + 1, res.lastIndexOf('\n'))) as { items: { nodes: [string, string, string | null][]; links: { band: string | null }[] }[] };
      const jane = doc.items.find((i) => i.nodes[0]![2] === 'Jane D.')!;
      const said = jane.nodes.map((nd, i) => (i < jane.links.length ? `${nd[2]} (${jane.links[i]!.band})` : nd[2])).join(' holds ');
      return message([{ type: 'text', text: `${said}.` }], 'end_turn', MOCK_USAGE, n);
    };
    const w = rig(fromWire);
    const r = await w.ask();
    const want = 'Jane D. (75 percent or more) holds Hollow Oak Group Ltd (75 percent or more) holds Brindle Mill Foods Ltd.';
    expect(r.outcome).toMatchObject({ kind: 'answered', text: want, turns: 2 });
    expect(r.line).toMatchObject({ answer: want, code: 'answered' });
    const sent = (w.mock.calls[1]!.body as { messages: Message[] }).messages;
    const result = (sent[2]!.content[0] as { content: string }).content;
    expect(result).toContain('"nodes":[["p:P501","Person","Jane D."],["c:ZZ000502","Company","Hollow Oak Group Ltd"],["c:ZZ000501","Company","Brindle Mill Foods Ltd"]]');
    // AI-T2d: with the holder; AI-T2f (Orbit [1]): one explicit record per link, with its one fixed sentence
    expect(result).toContain('"links":[{"band":"75 percent or more","held_id":"c:ZZ000502","held_name":"Hollow Oak Group Ltd","holder_id":"p:P501","holder_name":"Jane D.","id":"r:501","says":"Jane D. holds 75 percent or more of Hollow Oak Group Ltd"},{"band":"75 percent or more","held_id":"c:ZZ000501","held_name":"Brindle Mill Foods Ltd","holder_id":"c:ZZ000502","holder_name":"Hollow Oak Group Ltd","id":"r:503","says":"Hollow Oak Group Ltd holds 75 percent or more of Brindle Mill Foods Ltd"}]');
    expect(result).not.toContain('"edges"');
  });

  it('AI-T2b and AI-T2c: a chain of two links reaches the model as what every link holds and the register\'s test, never a bare worked-through range or "controls each link"', async () => {
    // A model that answers only from the row it was sent: who, the register's test and the stake as the tool gives them.
    const fromWire = (n: number, body: Record<string, unknown>) => {
      if (n === 0) return toolTurn(0);
      const msgs = body.messages as Message[];
      const res = (msgs.at(-1)!.content[0] as { content: string }).content;
      const doc = JSON.parse(res.slice(res.indexOf('\n') + 1, res.lastIndexOf('\n'))) as { items: { layers: number; row: { who: string; stake: string; test: string } }[] };
      const jane = doc.items.find((i) => i.row.who === 'Jane D.')!;
      return message([{ type: 'text', text: `${jane.row.who}, through a ${jane.layers}-link chain: ${jane.row.test}, ${jane.row.stake}.` }], 'end_turn', MOCK_USAGE, n);
    };
    const w = rig(fromWire);
    const r = await w.ask();
    const want = "Jane D., through a 2-link chain: beneficial owner (by the register's test), Each link: 75 percent or more."; // AI-T2d: S1 wording; AI-T2e Q5: the page engine's data is demo, never "as filed"
    expect(r.outcome).toMatchObject({ kind: 'answered', text: want, turns: 2 });
    expect(r.line).toMatchObject({ answer: want, code: 'answered' });
    const body = w.mock.calls[1]!.body as { messages: Message[] };
    const result = (body.messages[2]!.content[0] as { content: string }).content;
    expect(result).toContain('"row":{"stake":"Each link: 75 percent or more","test":"beneficial owner (by the register\'s test)","who":"Jane D."}');
    expect(result).not.toMatch(/as filed/); // AI-T2e Q5: keyed on the data source, and this page engine draws demo data
    expect(result).not.toMatch(/between \d+ and \d+ percent/);
    expect(result).not.toMatch(/\bcontrols\b/);
    // the prompt the door sends upstream carries the register's test and no longer tells the model to say "controls each link"
    const sent = JSON.stringify(body);
    expect(sent).toMatch(/register's test/);
    expect(sent).toMatch(/right to appoint directors/); // AI-T2e Q3; Q5: the prompt itself never says "filed"
    expect(sent).not.toMatch(/filed/);
    expect(sent).not.toMatch(/controls each link/);
  });

  it('AI-T2d, AI-T2f: a group_of link that runs against the node order reaches the model as one record in the fixed sentence, so an answer that copies it says who holds whom the right way', async () => {
    // group_of walks control links either way. In the fixture, Hollow Oak Group Ltd holds Brindle Mill Foods Ltd (r:503), but Brindle's
    // group row runs Brindle -> Hollow Oak. A model that copies the record's sentence off the wire, never the node order, says it the right way.
    const groupTurn = message([{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'toolu_g_0', name: 'group_of', input: { id: 'c:ZZ000501' } }], 'tool_use', MOCK_USAGE, 0);
    const fromWire = (n: number, body: Record<string, unknown>) => {
      if (n === 0) return groupTurn;
      const msgs = body.messages as Message[];
      const res = (msgs.at(-1)!.content[0] as { content: string }).content;
      const doc = JSON.parse(res.slice(res.indexOf('\n') + 1, res.lastIndexOf('\n'))) as { items: { nodes: [string, string, string | null][]; links: { id: string; says: string }[] }[] };
      const row = doc.items.find((i) => i.nodes.at(-1)![2] === 'Hollow Oak Group Ltd')!;
      const { id, says } = row.links[0]!;
      return message([{ type: 'text', text: `${says} (link ${id}).` }], 'end_turn', MOCK_USAGE, n);
    };
    const w = rig(fromWire);
    const r = await w.ask('Which companies are in the same group as Brindle Mill Foods Ltd?');
    const want = 'Hollow Oak Group Ltd holds 75 percent or more of Brindle Mill Foods Ltd (link r:503).';
    expect(r.outcome).toMatchObject({ kind: 'answered', text: want, turns: 2 });
    const body = w.mock.calls[1]!.body as { messages: Message[] };
    const result = (body.messages[2]!.content[0] as { content: string }).content;
    // the node order says Brindle first; the record says Hollow Oak holds Brindle
    expect(result).toContain('"layers":1,"links":[{"band":"75 percent or more","held_id":"c:ZZ000501","held_name":"Brindle Mill Foods Ltd","holder_id":"c:ZZ000502","holder_name":"Hollow Oak Group Ltd","id":"r:503","says":"Hollow Oak Group Ltd holds 75 percent or more of Brindle Mill Foods Ltd"}],"nodes":[["c:ZZ000501","Company","Brindle Mill Foods Ltd"],["c:ZZ000502","Company","Hollow Oak Group Ltd"]]');
    expect(JSON.stringify(body)).toMatch(/links has one record per link/);
  });

  it('text-only data: one turn, no tools, a stated refusal in the hosted backend', async () => {
    const w = rig('answer');
    const r = await w.ask();
    expectFailed(r, 'relate_required', false, PER_TURN);
    expect(r.line.turns).toBe(1);
    expect([w.mock.calls.length, w.turnHits().length, w.spent()]).toEqual([1, 1, PER_TURN]);
    const engine = fixtureRelateEngine();
    const run = vi.spyOn(engine, 'run');
    const hosted = createHostedBackend(createFixtureBackend(), {
      client: createTurnClient(DOOR, { fetch: w.door }), engine: async () => engine, allowPageTools: false,
    });
    const step = await hosted.explore({ text: Q });
    expect(step.ui.components).toEqual([expect.objectContaining({
      kind: 'notice', level: 'refused', code: 'relate_required', text: NOTICE.relateRequired,
    })]);
    expect(step.ui.source.tools).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    expect(JSON.stringify(step.ui)).not.toContain(MOCK_ANSWER);
  });

  it('greeting: one mock turn, no tools, no query claim', async () => {
    const w = rig((n) => message([{ type: 'text', text: 'Hi!' }], 'end_turn', MOCK_USAGE, n));
    const r = await w.ask('Hello!');
    expect(r.outcome).toMatchObject({ kind: 'answered', text: GREETING, tools: [], results: [], turns: 1 });
    expect(r.line).toMatchObject({ answer: GREETING, turns: 1, spent_micro: PER_TURN, code: 'answered' });
    expect([w.mock.calls.length, w.turnHits().length, w.spent()]).toEqual([1, 1, PER_TURN]);
  });
});

describe('design sec 4, the Worker-side rows, through runQuestion, the TurnClient, the real door and the mock', () => {
  it('row 2, no key on the Worker: health ok false no_key; a question gets 503 no_key, hard, nothing spent, Anthropic never called', async () => {
    const w = rig('answer', { ANTHROPIC_API_KEY: undefined });
    expect(await w.health()).toMatchObject({ ok: false, code: 'no_key' });
    const r = await w.ask();
    expectFailed(r, 'no_key', true, 0);
    expect([r.line.turns, w.turnHits().length, w.mock.calls.length, w.spent(), r.unseen]).toEqual([1, 1, 0, 0, 0]);
  });

  it('row 3, bad key: Anthropic 401 is 502 upstream_auth, hard, sent once, nothing spent; health then says key_bad and the next question gets no call', async () => {
    const w = rig('401');
    const r = await w.ask();
    expectFailed(r, 'upstream_auth', true, 0);
    expect([r.line.turns, w.mock.calls.length, w.spent(), r.unseen]).toEqual([1, 1, 0, 0]);
    expect(await w.health()).toMatchObject({ ok: false, code: 'key_bad' });
    expectFailed(await w.ask(Q2), 'upstream_auth', true, 0);
    expect(w.mock.calls).toHaveLength(1);
  });

  it('row 4, 429: rate_limited with retry_after 7, soft, sent once with no retry, nothing spent; a second 429 is soft here too (and soft on the page: S4\'s hosted.ts gives it a cooldown, AI-T1)', async () => {
    const w = rig('429');
    for (const q of [Q, Q2]) {
      const r = await w.ask(q);
      expectFailed(r, 'rate_limited', false, 0);
      expect(r.outcome).toMatchObject({ retryAfter: 7 });
    }
    expect([w.mock.calls.length, w.turnHits().length, w.spent(), w.d.sleeps]).toEqual([2, 2, 0, []]);
  });

  it('row 5, credit 400: 503 budget_exhausted, hard, nothing spent; latched: health says budget_exhausted and the next question makes no call', async () => {
    const w = rig('credit-400');
    expectFailed(await w.ask(), 'budget_exhausted', true, 0);
    expect(await w.health()).toMatchObject({ ok: false, code: 'budget_exhausted', budget: 'exhausted' });
    expectFailed(await w.ask(Q2), 'budget_exhausted', true, 0);
    expect([w.mock.calls.length, w.spent()]).toEqual([1, 0]);
  });

  it('row 6, daily budget spent: once the budget cannot hold the next turn\'s worst case, 503 budget_exhausted before any call, hard; health says exhausted', async () => {
    const w = rig('answer', { DAILY_BUDGET_MICRO: String(reserveOf(firstTurn(Q)) + 100) });
    expect((await w.ask()).line).toMatchObject({ code: 'relate_required', spent_micro: PER_TURN });
    expectFailed(await w.ask(Q2), 'budget_exhausted', true, 0);
    expect([w.mock.calls.length, w.spent()]).toEqual([1, PER_TURN]);
    expect(await w.health()).toMatchObject({ ok: false, code: 'budget_exhausted', budget: 'exhausted' });
  });

  it('row 7, the visitor\'s 50 used: question 51 gets 429 daily_cap with retry_after to UTC midnight, hard, no call', async () => {
    const w = rig('answer');
    for (let i = 0; i < 50; i++) expect((await w.ask(`Who owns firm ${i} Ltd?`)).line.code).toBe('relate_required');
    const r = await w.ask('Who owns firm 50 Ltd?');
    expectFailed(r, 'daily_cap', true, 0);
    expect(r.outcome).toMatchObject({ retryAfter: 43_200 });            // testkit NOW is noon UTC
    expect([w.mock.calls.length, w.spent()]).toEqual([50, 50 * PER_TURN]);
  }, 30_000);

  it('row 8, timeout: the mock hangs, the door cuts it at UPSTREAM_TIMEOUT_MS (200 ms) with 504 upstream_timeout, soft; the door charged its worst case, which the runner counts as unseen', async () => {
    const w = rig('hang', { UPSTREAM_TIMEOUT_MS: '200' });
    const r = await w.ask();
    expectFailed(r, 'upstream_timeout', false, 0);
    expect([r.line.turns, w.mock.calls.length]).toEqual([1, 1]);
    expect(w.spent()).toBe(reserveOf(firstTurn(Q)));
    expect(r.unseen).toBe(w.spent());
    expect(r.line.unseen_micro).toBe(w.spent());                        // S3 review SHOULD-1: the JSONL line shows it
  });

  it('row 9, the Worker unreachable mid-question: a network error on step 2 is unreachable, hard; that step is not sent again; the lost step counts its reservation as unseen', async () => {
    const w = rig('tool-then-answer');
    let n = 0;
    let lost: Message[] = [];
    const r = await w.ask(Q, (f) => (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST' && ++n === 2) {
        lost = (JSON.parse(String(init.body)) as { messages: Message[] }).messages;
        throw new Error('socket hang up');
      }
      return f(input, init);
    }) as typeof fetch);
    expectFailed(r, 'unreachable', true, PER_TURN);
    expect([n, r.line.turns, w.turnHits().length, w.mock.calls.length, w.spent()]).toEqual([2, 2, 1, 1, PER_TURN]);
    expect(lost).toHaveLength(3);
    expect(r.unseen).toBe(reserveOf(lost));
  });

  it('row 10, upstream 5xx/529: the door retries once, then 502 upstream_error, soft, nothing spent; nothing is latched, so the next question is answered', async () => {
    const w = rig('529-twice');
    const r = await w.ask();
    expectFailed(r, 'upstream_error', false, 0);
    expect([r.line.turns, w.mock.calls.length, w.spent(), w.d.sleeps]).toEqual([1, 2, 0, [800]]);
    expect(r.unseen).toBe(reserveOf(firstTurn(Q)));                     // counted: the runner cannot tell it from a billed network error
    expect((await w.ask('Hello')).line).toMatchObject({ code: 'answered', spent_micro: PER_TURN });
  });

  it('row 11, a stale tab after a redeploy: a tab whose prompt_version is not the door\'s gets 409 stale_client, hard, no call', async () => {
    const w = rig('answer');
    const r = await w.ask(Q, tamper(1, (b) => ({ ...b, prompt_version: '0000000000000000' })));
    expectFailed(r, 'stale_client', true, 0);
    expect([r.line.turns, w.mock.calls.length, w.spent()]).toEqual([1, 0, 0]);
  });

  it('row 12a, turn limit: a model that only calls tools stops after 6 turns, turn_limit, soft; each turn charged and the line reports the door\'s count', async () => {
    const w = rig((n) => toolTurn(n));
    const r = await w.ask();
    expectFailed(r, 'turn_limit', false, 6 * PER_TURN);
    expect([r.line.turns, w.mock.calls.length, w.spent()]).toEqual([6, 6, 6 * PER_TURN]);
  });

  it('row 12b, no answer: an end_turn with only blank text, or an answer cut at max_tokens, is no_answer, soft', async () => {
    for (const play of [(n: number) => message([{ type: 'text', text: '   ' }], 'end_turn', MOCK_USAGE, n), (n: number) => message([{ type: 'text', text: 'Hollow Oak Gro' }], 'max_tokens', MOCK_USAGE, n)]) {
      const w = rig(play);
      expectFailed(await w.ask(), 'no_answer', false, PER_TURN);
      expect([w.mock.calls.length, w.spent()]).toEqual([1, PER_TURN]);
    }
  });

  it('row 12c, question ceiling: once a question has spent the ceiling, its next step gets 422 question_ceiling before any call, soft', async () => {
    const big = { ...MOCK_USAGE, input_tokens: 100_000 };
    const turn1 = costMicro(usageOf(big), P);
    expect(turn1).toBeGreaterThanOrEqual(ALLOWANCE.question_ceiling_micro);
    const w = rig((n) => toolTurn(n, big));
    const r = await w.ask();
    expectFailed(r, 'question_ceiling', false, turn1);
    expect([r.line.turns, w.mock.calls.length, w.spent()]).toEqual([2, 1, turn1]);
  });

  it('row 13a, bad_sig: a step whose signature was changed gets 403 bad_sig, hard; that step is not sent again', async () => {
    const w = rig('tool-then-answer');
    const flip = (s: string) => (s[0] === '0' ? '1' : '0') + s.slice(1);
    const r = await w.ask(Q, tamper(2, (b) => ({ ...b, sig: flip(String(b.sig)) })));
    expectFailed(r, 'bad_sig', true, PER_TURN);
    expect([r.line.turns, w.turnHits().length, w.mock.calls.length, w.spent()]).toEqual([2, 2, 1, PER_TURN]);
  });

  it('row 13b, bad_request: a first message that is not its own normalised form gets 400 bad_request, hard, no call', async () => {
    const w = rig('answer');
    const r = await w.ask(Q, tamper(1, (b) => ({ ...b, messages: [{ role: 'user', content: [{ type: 'text', text: 'Who Controls Brindle?' }] }] })));
    expectFailed(r, 'bad_request', true, 0);
    expect([w.mock.calls.length, w.spent()]).toEqual([0, 0]);
  });

  it('row 13c, door_error: a Budget object that does not answer gives 503 door_error, soft, no call, nothing spent', async () => {
    const l = memLedger();
    const broken: LedgerPort = { begin: () => Promise.reject(new Error('Durable Object is overloaded')), spend: (op) => l.spend(op), state: (op) => l.state(op), latch: (op) => l.latch(op) };
    const w = rig('answer', {}, broken);
    const r = await w.ask();
    expectFailed(r, 'door_error', false, 0);
    expect([w.mock.calls.length, l.kv.dump().spent ?? 0]).toEqual([0, 0]);
    expect(r.unseen).toBe(reserveOf(firstTurn(Q)));                     // counted: a begin that threw may have been applied
  });
});

describe('the canary detector bites (S3 review SHOULD-5b): every leak test above leans on it', () => {
  it('finds each canary whole, by its first 12 and its last 12 characters, and the word itself; clean text gives nothing', () => {
    expect(CANARIES).toHaveLength(3);
    CANARIES.forEach((secret, i) => {
      expect(canaryHits(`x ${secret} y`)).toEqual(expect.arrayContaining([`canary ${i} whole`]));
      expect(canaryHits(`x ${secret.slice(0, 12)} y`)).toContain(`canary ${i} head`);
      expect(canaryHits(`x ${secret.slice(-12)} y`)).toContain(`canary ${i} tail`);
    });
    expect(canaryHits('the Canary word alone')).toEqual(['the word canary']);
    expect(canaryHits('Hollow Oak Group Ltd holds 75 percent or more. door turn 200 ok')).toEqual([]);
  });
});

describe('N10 and the canary', () => {
  it('N10: a step that fails is sent once: a timeout on step 2 makes 2 door requests (step 1, then step 2 with 3 messages) and 2 upstream calls, never a resend', async () => {
    const w = rig((n) => (n === 0 ? toolTurn(n) : 'hang'), { UPSTREAM_TIMEOUT_MS: '200' });
    const r = await w.ask();
    expectFailed(r, 'upstream_timeout', false, PER_TURN);
    expect([r.line.turns, w.turnHits().length, w.mock.calls.length]).toEqual([2, 2, 2]);
    expect(w.turnHits().map((h) => (h.body!.messages as unknown[]).length)).toEqual([1, 3]);
  });

  it('across every scenario and the failure rows, no line, outcome, door log, health body or console call holds a secret; positive control: the mock got the key in x-api-key and its error bodies echoed it', async () => {
    const logs: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
      logs.push(`console.${m} ${args.map(String).join(' ')}`);
    }));
    const seen: string[] = [];
    const take = async (w: ReturnType<typeof rig>, r: Asked) => {
      seen.push(jsonLine(r.line), JSON.stringify(r.outcome), JSON.stringify(await w.health()), ...w.d.logs);
    };
    let keyCame = 0;
    try {
      for (const s of SCENARIOS) {
        const w = rig(s, { UPSTREAM_TIMEOUT_MS: '200' });
        await take(w, await w.ask());
        keyCame += w.mock.calls.filter((c) => c.key).length;
      }
      for (const over of [{ ANTHROPIC_API_KEY: undefined }, { LIVE: 'off' }, { DAILY_BUDGET_MICRO: '0' }] as Over[]) {
        const w = rig('answer', over);
        await take(w, await w.ask());
      }
      const w = rig('tool-then-answer');
      await take(w, await w.ask(Q, tamper(2, (b) => ({ ...b, sig: 'f'.repeat(64) }))));
    } finally {
      spies.forEach((sp) => sp.mockRestore());
    }
    expect(keyCame).toBeGreaterThan(SCENARIOS.length);
    expect(seen.length).toBeGreaterThan(40);
    expect(canaryHits([...seen, ...logs].join('\n'))).toEqual([]);
    const echo = mockFetch('401');
    const res = await echo.fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': CANARY_KEY }, body: '{"messages":[]}' });
    expect(await res.text()).toContain(CANARY_KEY);
  });
});

// B2 FIX-1 SHOULD-1 (RELATE-DESIGN sec 4.3, last bullet): one question through the REAL hostedDoor wiring in Chromium, with the real tab runtime
// (tabRuntime('demo'), engineFor over the tab, the store-sha check against the fixture's Health) and production switches (no page tools), on
// the local door (dev.ts) and the mock Anthropic, both on 127.0.0.1. The mock asks for owners_of on a company of the demo world, then answers.
describe('ai-mock in Chromium: the hosted door over the real tab runtime', () => {
  const chrome = chromiumPath();
  if (chrome.path === null) console.log(`ai-mock skip (hosted tab case): ${chrome.why}`);
  it.skipIf(chrome.path === null)('a question asked while Relate loads: no door turn before ready, the tool call reaches the Relate worker, and the answer card says Relate ran it in your browser tab', async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const play: Play = (n) => n === 0
      ? message([{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'toolu_tab_0', name: 'owners_of', input: { id: 'c:ZZ030004' } }], 'tool_use', MOCK_USAGE, n)
      : message([{ type: 'text', text: MOCK_ANSWER }], 'end_turn', MOCK_USAGE, n);
    const mock = await startMock(play);
    let door: Awaited<ReturnType<typeof startDev>> | null = null;
    try {
      door = await startDev({
        env: devEnv({ LIVE: 'on', LIVE_FROM: day(0), LIVE_UNTIL: day(1), SIG_KEY: CANARY_SIG, IP_SALT: CANARY_SALT, ANTHROPIC_API_KEY: CANARY_KEY }),
        port: 0, mock: mock.url, log: () => undefined,
      });
      const run = await runHostedTabQuestion(door.url, Q);
      expect(run.pageErrors).toEqual([]);
      expect(run.foreign).toEqual([]);
      expect(['off', 'loading']).toContain(run.stateAtAsk);    // asked while Relate was starting, so the pin had to wait
      expect(run.turnStates).toEqual(['ready', 'ready']);      // both door turns left after Relate was ready, none before
      expect(run.finalState).toBe('ready');
      expect(run.workerQueries).toBeGreaterThan(0);            // the tool call went to the Relate worker in the tab
      expect(run.kinds[0]).toBe('answer');
      expect(run.answer).toMatchObject({ text: MOCK_ANSWER, measure_text: RELATE_LINE });
      expect(RELATE_LINE).toBe('Relate runs the queries, right in your browser.');
      expect(['hosted', 'byok']).toContain(run.healthAfter);   // the local door's own-key claim reads byok
      expect(mock.calls).toHaveLength(2);
    } finally {
      if (door) await door.close();
      await mock.close();
    }
  }, 120_000);
});
