// ask.ts, the step 3 runner (STEP3 S3, design sec 3 ask.ts): health first, and it asks only when ok is true and the door's hashes equal
// this build's, else one line with the code and exit 1 (closed, door_locked and budget_exhausted included). One line per question
// (question, answer, turns, spent_micro, unseen_micro, ms, code), written as each question ends, and a closing done line with all it
// counted. One runQuestion per question: a failed question is never asked again (N10). --max-micro (default 2,000,000) is a true maximum
// (S3 review SHOULD-2): a question is asked only while the most one question can cost still fits under it. The canary never shows in the
// JSONL, stdout or stderr. The door here is the real handler called in-process; no key, no network.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALLOWANCE, ARM, TURN_FORMAT, hashes, type TurnRequest } from '../src/agent/contract';
import { GREETING } from '../src/agent/strings';
import { FIXTURE } from '../src/agent/testkit';
import { DEFAULT_MAX_MICRO, WORST_QUESTION_MICRO, jsonLine, main, parseArgs, readHealth, type Line } from './ask';
import { DOOR, canaryHits, doorFetch, netGuard, scratch, type DoorHit } from './e2ekit';
import { MOCK_ANSWER, SCENARIOS, mockFetch, type Play } from './mock-anthropic';
import { DOOR_LOCKED_MS, memLedger } from './src/ledger';
import { worstCaseMicro } from './src/cost';
import { buildUpstream } from './src/upstream';
import { MAX_BODY_BYTES } from './src/validate';
import { turnReserve } from './turnClient';
import { NOW, deps, env } from './src/testkit';

const guard = { off: [] as string[], restore: () => undefined as void };
const tmp = scratch();
const GRAPH = tmp.file('graph.json', JSON.stringify(FIXTURE));
const PER_TURN = 405;                                                // MOCK_USAGE at the allowance prices (e2e.test.ts computes it)
let outs = 0;
beforeAll(() => { Object.assign(guard, netGuard()); });
afterAll(() => { guard.restore(); tmp.remove(); expect(guard.off).toEqual([]); });

type Over = Parameters<typeof env>[0];

/** One door (real handler) over one mock; run() is ask.ts main on it with these questions, and returns all it wrote and said. */
function rig(play: Play, over: Over = {}, ledger = memLedger()) {
  const mock = mockFetch(play);
  const d = deps({ fetch: mock.fetch, ledger, dev: true });           // the local door's mode (dev.ts): the runner sends no Origin
  const hits: DoorHit[] = [];
  const door = doorFetch(env(over), d, hits);
  return {
    mock, d, hits, ledger, door,
    turnHits: () => hits.filter((h) => h.path === '/v1/agent/turn'),
    run: async (questions: string[], extra: string[] = [], f: typeof fetch = door) => {
      const qs = tmp.file(`q${++outs}.txt`, `${questions.join('\n')}\n`);
      const out = tmp.path(`out${outs}.jsonl`);
      const stdout: string[] = [];
      const stderr: string[] = [];
      const rc = await main([DOOR, GRAPH, qs, out, ...extra], { fetch: f, out: (s) => stdout.push(s), err: (s) => stderr.push(s) });
      let text = '';
      try { text = readFileSync(out, 'utf8'); } catch { text = ''; }
      const lines = text.split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Line);
      return { rc, lines, text, stdout, stderr, out };
    },
  };
}

const healthLine = (code: string) => ({ kind: 'health', question: null, answer: null, turns: 0, spent_micro: 0, unseen_micro: 0, ms: expect.any(Number), code });
/** The closing line of a run that asked every question: everything it counted (the door's counts plus any unseen reservation). */
const doneLine = (counted: number) => ({ kind: 'done', question: null, answer: null, turns: 0, spent_micro: counted, unseen_micro: 0, ms: expect.any(Number), code: 'done' });
const W = WORST_QUESTION_MICRO;

describe('health first: ask.ts asks only when ok is true and the hashes are this build\'s', () => {
  it('closed, door_locked and budget_exhausted: one line with the code, exit 1, and no turn request ever reaches the door', async () => {
    const locked = memLedger();
    await locked.kv.put({ 'latch:door_locked': NOW + DOOR_LOCKED_MS });
    const cases: [string, ReturnType<typeof rig>][] = [
      ['closed', rig('answer', { LIVE: 'off' })],
      ['door_locked', rig('answer', {}, locked)],
      ['budget_exhausted', rig('answer', { DAILY_BUDGET_MICRO: '0' })],
    ];
    for (const [code, w] of cases) {
      const r = await w.run(['Who controls Brindle Mill Foods Ltd?', 'Who owns Quill Ltd?']);
      expect([code, r.rc, r.lines]).toEqual([code, 1, [healthLine(code)]]);
      expect(w.hits.map((h) => `${h.method} ${h.path}`)).toEqual(['GET /v1/health']);
      expect(w.mock.calls).toEqual([]);
      expect(r.stdout.join('\n')).toContain(code);
    }
  });

  it('no_key and key_bad the same way: the line names the code, nothing is asked', async () => {
    const w = rig('answer', { ANTHROPIC_API_KEY: undefined });
    expect((await w.run(['Who owns Quill Ltd?'])).lines).toEqual([healthLine('no_key')]);
    expect(w.turnHits()).toEqual([]);
    const bad = rig('401');
    expect((await bad.run(['Who owns Quill Ltd?'])).lines.map((l) => l.code)).toEqual(['upstream_auth', 'done']);   // the 401 latches key_bad
    const again = await bad.run(['Who owns Quill Ltd?']);
    expect([again.rc, again.lines]).toEqual([1, [healthLine('key_bad')]]);
    expect(bad.turnHits()).toHaveLength(1);
  });

  it('a door whose hashes are not this build\'s (ok true) is stale_client; a body that is not the contract, a non-200 or no answer at all is bad_response or unreachable; none is asked a question', async () => {
    const w = rig('answer');
    const real = (await (await w.door(`${DOOR}/v1/health`)).json()) as Record<string, unknown>;
    const h = await hashes();
    expect(real).toMatchObject({ ok: true, prompt_version: h.prompt_version, tool_schema: h.tool_schema });
    const answering = (status: number, body: unknown): typeof fetch => (async (input: RequestInfo | URL, init?: RequestInit) =>
      (String(input).endsWith('/v1/health') ? new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }) : w.door(input, init))) as typeof fetch;
    const cases: [string, typeof fetch][] = [
      ['stale_client', answering(200, { ...real, prompt_version: 'ffffffffffffffff' })],
      ['stale_client', answering(200, { ...real, tool_schema: '0000000000000000' })],
      ['bad_response', answering(200, { ...real, format: 'other/1' })],
      ['bad_response', answering(200, { ...real, ok: 'true' })],
      ['bad_response', answering(200, '<html>not json</html>')],
      ['bad_response', answering(503, real)],
      ['bad_response', answering(200, { ...real, ok: false, code: 'Your key canary-x is bad' })],
      ['unreachable', (async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:8787'); }) as typeof fetch],
    ];
    for (const [code, f] of cases) {
      const r = await w.run(['Who owns Quill Ltd?'], [], f);
      expect([code, r.rc, r.lines]).toEqual([code, 1, [healthLine(code)]]);
    }
    expect(w.turnHits()).toEqual([]);
    expect(await readHealth(DOOR, w.door)).toEqual({ ok: true });
  });
});

describe('one line per question, one runQuestion per question', () => {
  it('an ok, current door: one line per question, in order, with question, answer, turns, spent_micro, unseen_micro, ms and code, then the done line; exit 0; stdout holds counts and codes only', async () => {
    const w = rig('tool-then-answer');
    const qs = ['Who controls Brindle Mill Foods Ltd?', 'Who owns Quill Ltd?', '  Who OWNS   Brindle Mill Foods Ltd? '];
    const r = await w.run(qs);
    expect(r.rc).toBe(0);
    expect(r.lines).toEqual([
      ...qs.map((q) => ({ kind: 'question', question: q.trim(), answer: null, turns: 2, spent_micro: 2 * PER_TURN, unseen_micro: 0, ms: expect.any(Number), code: 'relate_required' })),
      doneLine(6 * PER_TURN),
    ]);
    expect(Object.keys(r.lines[0]!)).toEqual(['kind', 'question', 'answer', 'turns', 'spent_micro', 'unseen_micro', 'ms', 'code']);
    expect(Object.keys(r.lines[3]!)).toEqual(Object.keys(r.lines[0]!));
    expect(w.turnHits()).toHaveLength(6);
    expect(r.stdout.join('\n')).not.toMatch(/Brindle|Quill|Hollow Oak/i);
    expect(r.stderr).toEqual([]);
  });

  it('blank lines in the questions file are skipped; each line is written as its question ends (a crash keeps the lines so far)', async () => {
    let seenAtSecond = -1;
    let out = '';
    const w = rig((n) => {
      if (n === 1) seenAtSecond = readFileSync(out, 'utf8').split('\n').filter(Boolean).length;
      return { status: 200, text: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text: MOCK_ANSWER }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }) };
    });
    const qs = tmp.file('blanks.txt', '\n\nWho owns Quill Ltd?\n   \nWho controls Brindle Mill Foods Ltd?\n\n');
    out = tmp.path('blanks.jsonl');
    expect(await main([DOOR, GRAPH, qs, out], { fetch: w.door, out: () => undefined, err: () => undefined })).toBe(0);
    expect(seenAtSecond).toBe(1);
    expect(readFileSync(out, 'utf8').trimEnd().split('\n').map((l) => (JSON.parse(l) as Line).question)).toEqual(['Who owns Quill Ltd?', 'Who controls Brindle Mill Foods Ltd?', null]);
  });

  it('N10: a failed question is never asked again and the run goes on: one door request per question here, each the first step of its own question', async () => {
    const w = rig('529-twice');
    const r = await w.run(['Who controls Brindle Mill Foods Ltd?', 'Hello!']);
    expect([r.rc, r.lines.map((l) => [l.code, l.turns])]).toEqual([0, [['upstream_error', 1], ['answered', 1], ['done', 0]]]);
    expect(w.turnHits().map((h) => JSON.stringify(h.body!.messages))).toEqual([
      JSON.stringify([{ role: 'user', content: [{ type: 'text', text: 'who controls brindle mill foods ltd?' }] }]),
      JSON.stringify([{ role: 'user', content: [{ type: 'text', text: 'hello!' }] }]),
    ]);
    expect(w.mock.calls).toHaveLength(3);                             // 529, the door's own retry 529, then the answer
  });
});

describe('--max-micro, a true maximum (S3 review SHOULD-2)', () => {
  it('one question can cost at most 19,538 micro-USD, including the reservation for the largest turn the door accepts', async () => {
    const overhead = new TextEncoder().encode(JSON.stringify(buildUpstream([], { model: ALLOWANCE.model, maxTokens: ALLOWANCE.max_tokens }))).length;
    const largest = worstCaseMicro(overhead + MAX_BODY_BYTES, ALLOWANCE.max_tokens, ALLOWANCE.price_micro_per_mtok);
    expect(W).toBe(ALLOWANCE.question_ceiling_micro - 1 + largest);
    expect(overhead).toBe(26_005);
    expect(W).toBe(19_538);
    // a turn whose request fills the door's 64 KB body limit reserves no more than that largest turn
    const h = await hashes();
    const base: TurnRequest = { format: TURN_FORMAT, arm: ARM, prompt_version: h.prompt_version, tool_schema: h.tool_schema, messages: [], sig: null, spent_micro: 0, human: null };
    const empty = new TextEncoder().encode(JSON.stringify({ ...base, messages: [{ role: 'user', content: [{ type: 'text', text: '' }] }] })).length;
    const full: TurnRequest = { ...base, messages: [{ role: 'user', content: [{ type: 'text', text: 'x'.repeat(MAX_BODY_BYTES - empty) }] }] };
    expect(new TextEncoder().encode(JSON.stringify(full)).length).toBe(MAX_BODY_BYTES);
    expect(turnReserve(full)).toBeLessThanOrEqual(largest);
    expect(turnReserve(full)).toBeGreaterThan(largest - 50);                // the request's own fields are a few hundred bytes
  });

  it('calls the current and historical upper bounds estimates', () => {
    const root = new URL('../../', import.meta.url);
    const current = W.toLocaleString('en-US');
    const changelog = readFileSync(new URL('CHANGELOG.md', root), 'utf8').split('\n').filter((l) => l.includes('17,761'));
    const local = readFileSync(new URL('docs/AI-LOCAL-RUN.md', root), 'utf8').split('\n').filter((l) => l.includes(current));
    const door = readFileSync(new URL('web/worker/turnClient.ts', root), 'utf8').split('\n').filter((l) => l.includes(current));
    expect([changelog.length, local.length, door.length]).toEqual([1, 1, 1]);
    for (const l of [...changelog, ...local, ...door]) expect(l).toMatch(/\bestimate\b/i);
  });

  it('asks a question only while its worst case still fits: one stop line with the count, exit 3, the rest never asked; the count never passes the cap', async () => {
    const w = rig('answer');
    const cap = 2 * PER_TURN + W;
    const r = await w.run(['Who owns firm 1 Ltd?', 'Who owns firm 2 Ltd?', 'Who owns firm 3 Ltd?', 'Who owns firm 4 Ltd?'], ['--max-micro', String(cap)]);
    expect(r.rc).toBe(3);
    expect(r.lines.map((l) => [l.kind, l.code, l.spent_micro])).toEqual([['question', 'relate_required', PER_TURN], ['question', 'relate_required', PER_TURN], ['question', 'relate_required', PER_TURN], ['stop', 'max_micro', 3 * PER_TURN]]);
    expect(r.lines[3]).toEqual({ kind: 'stop', question: null, answer: null, turns: 0, spent_micro: 3 * PER_TURN, unseen_micro: 0, ms: 0, code: 'max_micro' });
    expect(w.turnHits()).toHaveLength(3);
    expect(3 * PER_TURN).toBeLessThanOrEqual(cap);
  });

  it('--max-micro=0, or anything under one question\'s worst case, asks nothing after health; at exactly the count plus the worst case the question is asked, one micro-USD less and it is not', async () => {
    for (const cap of ['0', String(W - 1)]) {
      const none = rig('answer');
      const r0 = await none.run(['Who owns Quill Ltd?'], [`--max-micro=${cap}`]);
      expect([cap, r0.rc, r0.lines.map((l) => l.code), none.turnHits().length]).toEqual([cap, 3, ['max_micro'], 0]);
    }
    const fits = rig('answer');
    const r1 = await fits.run(['Hello!', 'Good morning'], ['--max-micro', String(PER_TURN + W)]);
    expect([r1.rc, r1.lines.map((l) => l.code)]).toEqual([0, ['answered', 'answered', 'done']]);
    expect(r1.lines[0]!.answer).toBe(GREETING);
    const short = rig('answer');
    const r2 = await short.run(['Hello!', 'Good morning'], ['--max-micro', String(PER_TURN + W - 1)]);
    expect([r2.rc, r2.lines.map((l) => l.code), short.turnHits().length]).toEqual([3, ['answered', 'max_micro'], 1]);
  });

  it('a question the door may have charged without saying so (a timeout) shows that reservation as unseen_micro and counts it toward the cap; a 401, never charged, does not (SHOULD-1)', async () => {
    const hang = rig('hang', { UPSTREAM_TIMEOUT_MS: '200' });
    const r = await hang.run(['Who owns firm 1 Ltd?', 'Who owns firm 2 Ltd?'], ['--max-micro', String(W)]);
    const charged = (hang.ledger.kv.dump().spent as number | undefined) ?? 0;
    expect(charged).toBeGreaterThan(0);
    expect([r.rc, r.lines.map((l) => [l.code, l.spent_micro, l.unseen_micro])]).toEqual([3, [['upstream_timeout', 0, charged], ['max_micro', charged, 0]]]);
    const auth = rig('401');
    const r2 = await auth.run(['Who owns firm 1 Ltd?', 'Who owns firm 2 Ltd?'], ['--max-micro', String(W)]);
    expect([r2.rc, r2.lines.map((l) => [l.code, l.unseen_micro])]).toEqual([0, [['upstream_auth', 0], ['upstream_auth', 0], ['done', 0]]]);
  });

  it('the done line carries everything counted, unseen reservations included, as the stop line does (SHOULD-1)', async () => {
    const hang = rig('hang', { UPSTREAM_TIMEOUT_MS: '200' });
    const r = await hang.run(['Who owns firm 1 Ltd?'], []);
    const charged = (hang.ledger.kv.dump().spent as number | undefined) ?? 0;
    expect([r.rc, r.lines]).toEqual([0, [
      { kind: 'question', question: 'Who owns firm 1 Ltd?', answer: null, turns: 1, spent_micro: 0, unseen_micro: charged, ms: expect.any(Number), code: 'upstream_timeout' },
      doneLine(charged),
    ]]);
    expect(r.stdout.at(-1)).toBe(`ask: done, 1 asked, ${charged} micro-USD counted`);
  });

  it('the default is 2,000,000 micro-USD; a value that is not a whole number of micro-USD is refused', () => {
    expect(DEFAULT_MAX_MICRO).toBe(2_000_000);
    expect(parseArgs(['http://127.0.0.1:8787', 'g.json', 'q.txt', 'o.jsonl'])).toEqual({ door: 'http://127.0.0.1:8787', graph: 'g.json', questions: 'q.txt', out: 'o.jsonl', maxMicro: 2_000_000 });
    expect(parseArgs(['http://127.0.0.1:8787/', 'g.json', 'q.txt', 'o.jsonl', '--max-micro', '5'])).toMatchObject({ door: 'http://127.0.0.1:8787', maxMicro: 5 });
    for (const bad of [['--max-micro', '-1'], ['--max-micro', '1.5'], ['--max-micro', 'lots'], ['--max-micro'], ['--other', '1'], ['extra']]) {
      expect(parseArgs(['http://127.0.0.1:8787', 'g.json', 'q.txt', 'o.jsonl', ...bad])).toBeNull();
    }
    expect(parseArgs(['ftp://door', 'g.json', 'q.txt', 'o.jsonl'])).toBeNull();
    expect(parseArgs(['http://127.0.0.1:8787', 'g.json', 'q.txt'])).toBeNull();
  });
});

describe('bad arguments and files', () => {
  it('usage on stderr and exit 2, the door never asked: missing arguments, a graph that is not GraphData, no questions, an out file that exists (never overwritten)', async () => {
    const w = rig('answer');
    const qs = tmp.file('one.txt', 'Who owns Quill Ltd?\n');
    const kept = tmp.file('kept.jsonl', 'earlier run\n');
    const cases: string[][] = [
      [DOOR, GRAPH, qs],
      [DOOR, tmp.path('no-such-graph.json'), qs, tmp.path('o1.jsonl')],
      [DOOR, tmp.file('notgraph.json', '{"nodes": 1}'), qs, tmp.path('o2.jsonl')],
      [DOOR, GRAPH, tmp.file('empty.txt', '\n  \n'), tmp.path('o3.jsonl')],
      [DOOR, GRAPH, qs, kept],
    ];
    for (const argv of cases) {
      const stderr: string[] = [];
      expect(await main(argv, { fetch: w.door, out: () => undefined, err: (s) => stderr.push(s) })).toBe(2);
      expect(stderr.length).toBeGreaterThan(0);
    }
    expect(readFileSync(kept, 'utf8')).toBe('earlier run\n');
    expect(w.hits).toEqual([]);
  });
});

describe('the canary', () => {
  it('never shows in the JSONL, stdout or stderr, over every scenario and every health refusal (mock error bodies repeat the key)', async () => {
    const seen: string[] = [];
    for (const s of SCENARIOS) {
      const r = await rig(s, { UPSTREAM_TIMEOUT_MS: '200' }).run(['Who controls Brindle Mill Foods Ltd?', 'Who owns Quill Ltd?']);
      seen.push(r.text, ...r.stdout, ...r.stderr);
    }
    for (const over of [{ ANTHROPIC_API_KEY: undefined }, { LIVE: 'off' }, { DAILY_BUDGET_MICRO: '0' }, { SIG_KEY: 'short' }] as Over[]) {
      const r = await rig('answer', over).run(['Who owns Quill Ltd?']);
      seen.push(r.text, ...r.stdout, ...r.stderr);
    }
    expect(seen.join('\n').length).toBeGreaterThan(1000);
    expect(canaryHits(seen.join('\n'))).toEqual([]);
  });

  it('a line is one line even when the answer holds line or paragraph separators', () => {
    const odd = `one\ntwo${String.fromCharCode(0x2028)}three${String.fromCharCode(0x2029)}four`;
    const question: Line = { kind: 'question', question: 'Who owns Quill Ltd?', answer: odd, turns: 2, spent_micro: PER_TURN, unseen_micro: 0, ms: 5, code: 'answered' };
    const done: Line = { kind: 'done', question: null, answer: null, turns: 0, spent_micro: PER_TURN, unseen_micro: 0, ms: 6, code: 'done' };
    const lines = [jsonLine(question), jsonLine(done)].join('\n').split(/\r\n|\r|\n|\u2028|\u2029/);
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!)).toEqual(question);
    expect(JSON.parse(lines[1]!)).toEqual(done);
  });
});

